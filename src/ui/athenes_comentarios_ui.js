// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Comentários no texto: caixa para escrever (com o trecho realçado) e cartão da conversa
 * (respostas, Resolver, Excluir). O registro fica em `documento.comentarios` (ver core/athenes_comentarios.js).
 */
import {
  CLASSE_MARCA_COMENTARIO, SEL_MARCA_COMENTARIO, gerarIdComentario, criarComentario, buscarComentario,
  responderComentario, resolverComentario, excluirComentario, comentariosAbertos
} from '../core/athenes_comentarios.js';
import { modoSomenteLeitura } from '../core/athenes_colaboracao.js';
import { svgIcone } from './athenes_icones.js';
import { mostrarAviso } from './athenes_aviso.js';
import { corLetraAvatar } from './athenes_dashboard_modais.js';

export { SEL_MARCA_COMENTARIO };

const SEL_EDITAVEL = '.ath-texto-editable, .ath-titulo-editable';
const NOME_REALCE = 'ath-comentario-novo';

let cardAtivo = null;
let removerOuvintes = null;

export function fecharCardComentario() {
  if (removerOuvintes) { removerOuvintes(); removerOuvintes = null; }
  cardAtivo?.remove();
  cardAtivo = null;
  try { globalThis.CSS?.highlights?.delete(NOME_REALCE); } catch (_) { /* sem suporte */ }
}

const quemSou = (editor) => {
  const p = editor.perfilColaborador || {};
  return { autor: p.nome || 'Você', autorId: p.id || '', corAutor: p.cor };
};

function quando(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function el(tag, classe, texto) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto != null) e.textContent = texto;
  return e;
}

function linhaAutor(item) {
  const topo = el('div', 'ath-com-autor');
  const av = el('span', 'ath-com-avatar', (item.autor || '?').trim().charAt(0).toUpperCase());
  const cor = /^#[0-9a-f]{3,8}$/i.test(item.corAutor || '') ? item.corAutor : '#F59E0B';
  av.style.background = cor;
  av.style.color = corLetraAvatar(cor);
  const quem = el('div', 'ath-com-quem');
  quem.append(el('strong', '', item.autor || 'Colaborador'), el('span', '', quando(item.criadoEm)));
  topo.append(av, quem);
  return topo;
}

function botao(rotulo, classe, icone) {
  const b = el('button', classe);
  b.type = 'button';
  if (icone) b.innerHTML = svgIcone(icone, 13);
  b.appendChild(document.createTextNode(rotulo));
  return b;
}

/** Abre o cartão perto do retângulo dado, dentro da janela, e liga Esc / clique fora. */
function mostrarCard(card, obterRect, aoFechar, folha = null) {
  fecharCardComentario();
  document.body.appendChild(card);
  cardAtivo = card;
  const posicionar = () => {
    const rect = obterRect();
    if (!rect) return;
    const w = card.offsetWidth || 300;
    const h = card.offsetHeight || 160;
    // fora da folha, ao lado dela, na altura do trecho (como na margem do Docs); sem espaço dos lados, abaixo do trecho
    const f = folha?.isConnected ? folha.getBoundingClientRect() : null;
    const direita = f && f.right + 12 + w <= window.innerWidth - 8 ? f.right + 12 : null;
    const esquerda = f && f.left - 12 - w >= 8 ? f.left - 12 - w : null;
    const lado = direita ?? esquerda;
    card.classList.toggle('ath-card-com-direita', direita != null);
    card.classList.toggle('ath-card-com-esquerda', direita == null && esquerda != null);
    if (lado != null) {
      card.style.left = `${lado}px`;
      card.style.top = `${Math.max(8, Math.min(rect.top - 10, window.innerHeight - h - 8))}px`;
    } else {
      card.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - w - 8))}px`;
      const abaixo = rect.bottom + 8;
      card.style.top = `${abaixo + h > window.innerHeight - 8 ? Math.max(8, rect.top - h - 8) : abaixo}px`;
    }
  };
  posicionar();
  let quadro = null;
  const aoRolar = (e) => {
    if (card.contains(e.target)) return;
    if (quadro === null) quadro = requestAnimationFrame(() => { quadro = null; posicionar(); });
  };
  window.addEventListener('scroll', aoRolar, true);
  window.addEventListener('resize', aoRolar);
  const fora = (e) => {
    if (card.contains(e.target) || e.target.closest?.(SEL_MARCA_COMENTARIO)) return;
    aoFechar?.();
    fecharCardComentario();
  };
  const esc = (e) => { if (e.key === 'Escape') { aoFechar?.(); fecharCardComentario(); } };
  document.addEventListener('pointerdown', fora, true);
  document.addEventListener('keydown', esc, true);
  removerOuvintes = () => {
    document.removeEventListener('pointerdown', fora, true);
    document.removeEventListener('keydown', esc, true);
    window.removeEventListener('scroll', aoRolar, true);
    window.removeEventListener('resize', aoRolar);
    if (quadro !== null) cancelAnimationFrame(quadro);
  };
}

function caixaTexto(placeholder, aoEnviar) {
  const ta = el('textarea', 'ath-com-texto');
  ta.rows = 2;
  ta.placeholder = placeholder;
  ta.addEventListener('keydown', e => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); aoEnviar(); }
  });
  ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = `${Math.min(160, ta.scrollHeight)}px`; });
  return ta;
}

/** Trecho selecionado dentro de um só campo de texto da folha. */
function selecaoComentavel(editor) {
  const sel = window.getSelection?.();
  if (!sel?.rangeCount || sel.isCollapsed) return null;
  const range = sel.getRangeAt(0);
  const no = (n) => (n.nodeType === Node.ELEMENT_NODE ? n : n.parentElement);
  const editavel = no(range.startContainer)?.closest?.(SEL_EDITAVEL);
  if (!editavel || editavel !== no(range.endContainer)?.closest?.(SEL_EDITAVEL)) return null;
  if (!editor.container?.contains(editavel) || !range.toString().trim()) return null;
  const bloco = editor.buscarBlocoPorId?.(editavel.closest('[data-bloco-id]')?.dataset.blocoId);
  return bloco ? { range: range.cloneRange(), editavel, bloco } : null;
}

/** Grava o que mudou: documento, histórico e quem está junto ao vivo. */
function publicar(editor, blocos = []) {
  editor.notificarMudanca?.();
  const sessao = editor.sessaoRealtime;
  if (!sessao) return;
  if (blocos.length) blocos.forEach(b => sessao.transmitirAtualizacaoBloco(b));
  else sessao.transmitirComentarios?.();
}

/**
 * Comentar o trecho selecionado: realça o trecho, abre a caixa e só marca o texto quando o comentário é enviado.
 * Devolve false quando não há trecho válido.
 */
export function comentarSelecao(editor) {
  if (modoSomenteLeitura(editor.modoTrabalho)) return false;
  const alvo = selecaoComentavel(editor);
  if (!alvo) {
    mostrarAviso('Selecione um trecho do texto para comentar.', { tipo: 'info', ms: 3500 });
    return false;
  }
  const { range, editavel, bloco } = alvo;

  const card = el('div', 'ath-card-comentario ath-card-comentario-novo');
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', 'Novo comentário');
  card.appendChild(linhaAutor({ ...quemSou(editor), criadoEm: new Date().toISOString() }));
  const enviar = () => {
    const texto = ta.value.trim();
    if (!texto) { ta.focus(); return; }
    if (!editavel.isConnected || !range.startContainer.isConnected || !range.endContainer.isConnected || !range.toString().trim()) {
      fecharCardComentario();
      mostrarAviso('O texto mudou enquanto você escrevia. Selecione o trecho de novo.', { tipo: 'info', ms: 5000 });
      return;
    }
    const id = gerarIdComentario();
    const span = document.createElement('span');
    span.className = CLASSE_MARCA_COMENTARIO;
    span.dataset.comentarioId = id;
    span.appendChild(range.extractContents());
    range.insertNode(span);
    criarComentario(editor.doc, { id, blocoId: bloco.id, trecho: span.textContent, texto, ...quemSou(editor) });
    // mesma via da marcação IMRaD: o bloco relê o HTML, sem virar sugestão nem repaginar
    editavel.dataset.alteracaoSemanticaPendente = '1';
    try { editavel.dispatchEvent(new Event('input', { bubbles: true })); }
    finally { delete editavel.dataset.alteracaoSemanticaPendente; }
    editor._edicaoNativa = false;
    editor.salvarSnapshot?.();
    window.getSelection?.()?.removeAllRanges();
    fecharCardComentario();
    publicar(editor, [bloco]);
    editor.aoMudarComentarios?.();
  };
  const ta = caixaTexto('Escreva um comentário…', enviar);
  card.appendChild(ta);
  const acoes = el('div', 'ath-com-acoes');
  const cancelar = botao('Cancelar', 'ath-com-btn');
  cancelar.addEventListener('click', () => fecharCardComentario());
  const ok = botao('Comentar', 'ath-com-btn ath-com-btn-primario');
  ok.addEventListener('click', enviar);
  acoes.append(cancelar, ok);
  card.appendChild(acoes);
  mostrarCard(card, () => (range.startContainer.isConnected ? range.getBoundingClientRect() : null), null, editavel.closest('.ath-folha-a4'));
  try { if (globalThis.Highlight && globalThis.CSS?.highlights) CSS.highlights.set(NOME_REALCE, new Highlight(range)); } catch (_) { /* sem suporte */ }
  ta.focus({ preventScroll: true });
  return true;
}

/** Cartão da conversa de um comentário (ver, responder, resolver, excluir). Se houver vários sobrepostos, mostra abas para alternar. */
export function abrirCardComentario(editor, id, ancora, idsSobrepostos = null) {
  const c = buscarComentario(editor.doc, id);
  if (!c || c.resolvido || c.excluido) return null;
  const listaIds = (Array.isArray(idsSobrepostos) ? idsSobrepostos : [id])
    .filter((cid, i, arr) => cid && arr.indexOf(cid) === i)
    .filter(cid => { const x = buscarComentario(editor.doc, cid); return x && !x.resolvido && !x.excluido; });
  const podeAgir = !modoSomenteLeitura(editor.modoTrabalho);
  const eu = quemSou(editor);

  const card = el('div', 'ath-card-comentario');
  card.dataset.comentarioId = id;
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', `Comentário de ${c.autor || 'colaborador'}`);

  if (listaIds.length > 1) {
    const abas = el('div', 'ath-com-sobrepostos');
    listaIds.forEach((cid, idx) => {
      const item = buscarComentario(editor.doc, cid);
      const bt = el('button', `ath-com-sobreposto-bt${cid === id ? ' ativo' : ''}`, `${idx + 1}. ${(item?.autor || 'Comentário').split(' ')[0]}`);
      bt.type = 'button';
      bt.title = item?.texto || '';
      bt.addEventListener('click', () => abrirCardComentario(editor, cid, ancora, listaIds));
      abas.appendChild(bt);
    });
    card.appendChild(abas);
  }

  const topo = el('div', 'ath-com-topo');
  topo.appendChild(linhaAutor(c));
  if (podeAgir) {
    const resolver = el('button', 'ath-com-ic');
    resolver.type = 'button';
    resolver.title = 'Resolver (tira a marca e fecha o comentário)';
    resolver.setAttribute('aria-label', 'Resolver');
    resolver.innerHTML = svgIcone('check', 15);
    resolver.addEventListener('click', () => {
      const alterados = resolverComentario(editor.doc, id, eu);
      fecharCardComentario();
      publicar(editor, alterados);
      editor.aoMudarComentarios?.({ redesenhar: true });
    });
    topo.appendChild(resolver);
    if (!c.autorId || c.autorId === eu.autorId || editor.modoTrabalho === 'edicao') {
      const excluir = el('button', 'ath-com-ic ath-com-ic-perigo');
      excluir.type = 'button';
      excluir.title = 'Excluir comentário';
      excluir.setAttribute('aria-label', 'Excluir comentário');
      excluir.innerHTML = svgIcone('lixeira', 14);
      excluir.addEventListener('click', () => {
        const alterados = excluirComentario(editor.doc, id);
        fecharCardComentario();
        publicar(editor, alterados);
        editor.aoMudarComentarios?.({ redesenhar: true });
      });
      topo.appendChild(excluir);
    }
  }
  card.appendChild(topo);
  if (c.trecho) card.appendChild(el('div', 'ath-com-trecho', c.trecho.length > 140 ? `${c.trecho.slice(0, 139)}…` : c.trecho));
  card.appendChild(el('div', 'ath-com-corpo', c.texto));

  (c.respostas || []).forEach(r => {
    const resp = el('div', 'ath-com-resposta');
    resp.append(linhaAutor(r), el('div', 'ath-com-corpo', r.texto));
    card.appendChild(resp);
  });

  if (podeAgir) {
    const enviar = () => {
      if (!responderComentario(editor.doc, id, { texto: ta.value, ...eu })) { ta.focus(); return; }
      publicar(editor);
      editor.aoMudarComentarios?.();
      abrirCardComentario(editor, id, ancora); // redesenha a conversa com a resposta nova
      cardAtivo?.querySelector('textarea')?.focus({ preventScroll: true });
    };
    const ta = caixaTexto('Responder…', enviar);
    const acoes = el('div', 'ath-com-acoes');
    const ok = botao('Responder', 'ath-com-btn ath-com-btn-primario');
    ok.addEventListener('click', enviar);
    acoes.appendChild(ok);
    card.append(ta, acoes);
  }

  const marca = ancora?.isConnected ? ancora : document.querySelector(`${SEL_MARCA_COMENTARIO}[data-comentario-id="${id}"]`);
  marca?.classList.add('ath-coment-ativo');
  const alvoEl = marca || ancora;
  mostrarCard(card, () => (alvoEl?.isConnected ? alvoEl.getBoundingClientRect() : { left: window.innerWidth / 2 - 150, top: 120, bottom: 120 }), null, alvoEl?.closest?.('.ath-folha-a4'));
  const desmarcar = removerOuvintes;
  removerOuvintes = () => { desmarcar?.(); document.querySelectorAll('.ath-coment-ativo').forEach(m => m.classList.remove('ath-coment-ativo')); };
  return card;
}

/** Cartão aberto deste comentário é redesenhado (resposta chegou de outro colaborador); some se foi resolvido. */
export function atualizarCardComentarioAberto(editor) {
  const id = cardAtivo?.dataset.comentarioId;
  if (!id || cardAtivo.classList.contains('ath-card-comentario-novo')) return;
  if (cardAtivo.contains(document.activeElement) && document.activeElement?.value) return; // não apaga o que a pessoa está digitando
  const c = buscarComentario(editor.doc, id);
  if (!c || c.resolvido || c.excluido) { fecharCardComentario(); return; }
  abrirCardComentario(editor, id, document.querySelector(`${SEL_MARCA_COMENTARIO}[data-comentario-id="${id}"]`));
}

/** Leva até o trecho do comentário e abre a conversa. */
export function irParaComentario(editor, id) {
  const marca = editor.container?.querySelector(`${SEL_MARCA_COMENTARIO}[data-comentario-id="${id}"]`);
  if (marca) {
    marca.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setTimeout(() => abrirCardComentario(editor, id, marca), 350);
  } else {
    abrirCardComentario(editor, id, null);
  }
}

export { comentariosAbertos };
