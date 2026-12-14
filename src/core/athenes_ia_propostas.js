// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Transforma as propostas da IA em sugestões (inserção/exclusão/substituição) e comentários do Athenes.
 * O trecho indicado pela IA é procurado no texto do bloco (ignorando marcações e diferenças de espaço). Se não for achado
 * com segurança, a proposta vira um comentário com o que foi pedido: nada se perde e nada muda o texto direto.
 */
import { registrarSugestao, gerarHtmlMarcacaoSugestao } from './athenes_colaboracao.js';
import { criarComentario, gerarIdComentario, CLASSE_MARCA_COMENTARIO } from './athenes_comentarios.js';

export const AUTOR_IA = Object.freeze({ autor: 'IA', autorId: 'ia', corAutor: '#7C3AED' });

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: '\u00A0', shy: '\u00AD' };
const ehEspaco = (c) => /\s| /.test(c);
const normalizar = (s) => String(s || '').replace(/­/g, '').replace(/[\s ]+/g, ' ').trim();

/**
 * Texto visível do HTML com o mapa de cada letra para a posição no HTML. Inserções sugeridas ainda pendentes ficam de
 * fora (a IA leu o texto sem elas); espaços seguidos contam como um só.
 */
function mapearTexto(html) {
  let texto = '';
  const ini = [];
  const fim = [];
  let i = 0;
  while (i < html.length) {
    const c = html[i];
    if (c === '<') {
      const f = html.indexOf('>', i);
      if (f < 0) break;
      const tag = html.slice(i, f + 1);
      if (/^<ins\b[^>]*\bath-sug-mark\b/i.test(tag)) {
        const fecha = html.indexOf('</ins>', f);
        i = fecha < 0 ? html.length : fecha + 6;
        continue;
      }
      if (/^<br\b/i.test(tag) || /^<\/(div|p)>/i.test(tag)) {
        if (texto && texto[texto.length - 1] !== ' ') { texto += ' '; ini.push(i); fim.push(f + 1); }
      }
      i = f + 1;
      continue;
    }
    let ch = c;
    let prox = i + 1;
    if (c === '&') {
      const m = /^&(#\d+|#x[0-9a-f]+|[a-z0-9]+);/i.exec(html.slice(i, i + 12));
      if (m) {
        const e = m[1];
        const dec = ENT[e.toLowerCase()] ?? (/^#x/i.test(e) ? String.fromCodePoint(parseInt(e.slice(2), 16)) : /^#\d/.test(e) ? String.fromCodePoint(parseInt(e.slice(1), 10)) : null);
        if (dec != null) { ch = dec; prox = i + m[0].length; } // entidade desconhecida: fica como texto, letra a letra
      }
    }
    if (ch === '­') { i = prox; continue; }
    if (ehEspaco(ch)) {
      if (!texto || texto[texto.length - 1] === ' ') { i = prox; continue; }
      ch = ' ';
    }
    texto += ch;
    ini.push(i);
    fim.push(prox);
    i = prox;
  }
  return { texto, ini, fim };
}

/** As tags do pedaço abrem e fecham dentro dele (dá para envolver sem quebrar o HTML). */
function tagsEquilibradas(pedaco) {
  const pilha = [];
  const re = /<\/?([a-z][a-z0-9]*)\b[^>]*>/gi;
  let m;
  while ((m = re.exec(pedaco))) {
    const nome = m[1].toLowerCase();
    if (/^(br|img|wbr)$/.test(nome) || m[0].endsWith('/>')) continue;
    if (m[0][1] === '/') { if (pilha.pop() !== nome) return false; } else pilha.push(nome);
  }
  return pilha.length === 0;
}

const ehAberturaComentario = (tag) => new RegExp(`^<span\\b[^>]*\\b${CLASSE_MARCA_COMENTARIO}\\b[^>]*>$`, 'i').test(tag);

/**
 * Analisa se `pedaco` (slice [inicio, fim] de `html`) contém apenas texto e tags de comentário (`ath-coment-mark`).
 * Devolve `{ ok, fechadasAntes, abertasDentro, internas, textoLimpo }` ou `{ ok: false }` se houver outra tag (citação, link, sugestão, estilo).
 */
function analisarComentariosNoTrecho(html, inicio, fim) {
  const pedaco = html.slice(inicio, fim);
  const pilhaAntes = [];
  const reTag = /<\/?([a-z][a-z0-9]*)\b[^>]*>/gi;
  let m;
  const antes = html.slice(0, inicio);
  while ((m = reTag.exec(antes))) {
    const nome = m[1].toLowerCase();
    if (/^(br|img|wbr)$/.test(nome) || m[0].endsWith('/>')) continue;
    if (m[0][1] === '/') { pilhaAntes.pop(); }
    else { pilhaAntes.push({ nome, ehComent: nome === 'span' && ehAberturaComentario(m[0]), tag: m[0] }); }
  }

  const pilhaLocal = [];
  const fechadasAntes = [];
  const internas = [];
  reTag.lastIndex = 0;
  while ((m = reTag.exec(pedaco))) {
    const tag = m[0];
    const nome = m[1].toLowerCase();
    if (tag[1] !== '/') {
      if (nome !== 'span' || !ehAberturaComentario(tag)) return { ok: false };
      pilhaLocal.push(tag);
    } else {
      if (nome !== 'span') return { ok: false };
      if (pilhaLocal.length) {
        internas.push(pilhaLocal.pop());
      } else {
        const topo = pilhaAntes.pop();
        if (!topo || !topo.ehComent) return { ok: false };
        fechadasAntes.push(topo.tag);
      }
    }
  }
  const abertasDentro = pilhaLocal;
  const textoLimpo = pedaco
    .replace(/<\/?span\b[^>]*>/gi, '')
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z0-9]+);/gi, (ent, e) => ENT[e.toLowerCase()] ?? ent)
    .replace(/\u00AD/g, '');
  return { ok: true, fechadasAntes, abertasDentro, internas, textoLimpo };
}

/** Envolve cada segmento de texto dentro de `pedaco` com uma marca de comentário (quando cruza fronteira de outro comentário). */
function envolverSegmentosComComentario(pedaco, id) {
  return pedaco.split(/(<\/?span\b[^>]*>)/gi).map((parte) => {
    if (!parte || /^<\/?span\b/i.test(parte)) return parte;
    return `<span class="${CLASSE_MARCA_COMENTARIO}" data-comentario-id="${id}">${parte}</span>`;
  }).join('');
}

/** Posição do trecho no HTML do bloco: { inicio, fim, texto } ou null (não achou, ou achou mais de uma vez). */
export function acharTrechoNoHtml(html, trecho) {
  const alvo = normalizar(trecho);
  if (!alvo || typeof html !== 'string') return null;
  const { texto, ini, fim } = mapearTexto(html);
  let pos = texto.indexOf(alvo);
  if (pos < 0) return null;
  if (texto.indexOf(alvo, pos + 1) >= 0 && alvo.length < 12) return null; // curto e repetido: não dá para saber qual
  const inicio = ini[pos];
  const final = fim[pos + alvo.length - 1];
  return { inicio, fim: final, texto: alvo };
}

function buscarBloco(doc, id) {
  for (const s of doc?.secoes || []) for (const b of s.blocos || []) if (b?.id === id) return b;
  return null;
}

function resumo(p) {
  const aspas = (t) => `“${String(t).slice(0, 300)}”`;
  const o = p.tipo === 'substituir' ? `trocar ${aspas(p.trecho)} por ${aspas(p.novo)}`
    : p.tipo === 'excluir' ? `remover ${aspas(p.trecho)}`
      : p.tipo === 'inserir' ? `inserir ${aspas(p.novo)}${p.depois_de ? ` depois de ${aspas(p.depois_de)}` : ' no fim do bloco'}`
        : String(p.texto || '');
  return o + (p.motivo ? `\nMotivo: ${p.motivo}` : '');
}

/**
 * Aplica as propostas no documento (como sugestões/comentários). Devolve { blocos: [blocos alterados], sugestoes, comentarios, semTrecho }.
 */
export function aplicarPropostasNoDocumento(doc, propostas, autoria = AUTOR_IA) {
  const alterados = new Set();
  const out = { sugestoes: 0, comentarios: 0, semTrecho: 0 };
  const comoComentarioSolto = (p, bloco) => {
    criarComentario(doc, { blocoId: bloco?.id || p.bloco, trecho: p.trecho || p.depois_de || '', texto: `Proposta (não achei o trecho exato no texto atual): ${resumo(p)}`, ...autoria });
    out.semTrecho += 1;
  };
  for (const p of propostas || []) {
    const bloco = buscarBloco(doc, p.bloco);
    const html = typeof bloco?.texto === 'string' ? bloco.texto : null;
    if (!bloco || html == null) { comoComentarioSolto(p, bloco); continue; }

    if (p.tipo === 'comentar') {
      const achou = acharTrechoNoHtml(html, p.trecho);
      if (!achou) { comoComentarioSolto(p, bloco); continue; }
      const pedaco = html.slice(achou.inicio, achou.fim);
      const id = gerarIdComentario();
      if (tagsEquilibradas(pedaco)) {
        bloco.texto = `${html.slice(0, achou.inicio)}<span class="${CLASSE_MARCA_COMENTARIO}" data-comentario-id="${id}">${pedaco}</span>${html.slice(achou.fim)}`;
      } else if (analisarComentariosNoTrecho(html, achou.inicio, achou.fim).ok) {
        bloco.texto = `${html.slice(0, achou.inicio)}${envolverSegmentosComComentario(pedaco, id)}${html.slice(achou.fim)}`;
      } else {
        comoComentarioSolto(p, bloco);
        continue;
      }
      criarComentario(doc, { id, blocoId: bloco.id, trecho: achou.texto, texto: p.texto + (p.motivo ? `\n${p.motivo}` : ''), ...autoria });
      out.comentarios += 1;
      alterados.add(bloco);
      continue;
    }

    if (p.tipo === 'inserir') {
      let pos;
      if (p.depois_de) {
        const achou = acharTrechoNoHtml(html, p.depois_de);
        if (!achou) { comoComentarioSolto(p, bloco); continue; }
        pos = achou.fim;
      } else {
        const fecho = /<\/(div|p)>\s*$/i.exec(html);
        pos = fecho ? fecho.index : html.length;
      }
      const sug = registrarSugestao(doc, { blocoId: bloco.id, tipo: 'insercao', textoNovo: p.novo, comentario: p.motivo || '', ...autoria });
      bloco.texto = html.slice(0, pos) + gerarHtmlMarcacaoSugestao(sug) + html.slice(pos);
      out.sugestoes += 1;
      alterados.add(bloco);
      continue;
    }

    // substituir / excluir: aceita texto puro ou texto com marcas de comentário (mantendo os comentários válidos),
    // mas recusa cruzar citações, links ou outras sugestões (para não perdê-los ao rejeitar).
    const achou = acharTrechoNoHtml(html, p.trecho);
    if (!achou) { comoComentarioSolto(p, bloco); continue; }
    const pedaco = html.slice(achou.inicio, achou.fim);
    const temTag = /</.test(pedaco);
    const analise = temTag ? analisarComentariosNoTrecho(html, achou.inicio, achou.fim) : null;
    if (temTag && !analise.ok) { comoComentarioSolto(p, bloco); continue; }
    const original = temTag
      ? analise.textoLimpo
      : pedaco.replace(/&(#\d+|#x[0-9a-f]+|[a-z0-9]+);/gi, (m, e) => ENT[e.toLowerCase()] ?? m).replace(/\u00AD/g, '');
    const sug = registrarSugestao(doc, {
      blocoId: bloco.id,
      tipo: p.tipo === 'excluir' ? 'exclusao' : 'substituicao',
      textoOriginal: original,
      textoNovo: p.tipo === 'excluir' ? '' : p.novo,
      comentario: p.motivo || '',
      ...autoria
    });
    let sugHtml = gerarHtmlMarcacaoSugestao(sug);
    if (temTag) {
      // Preserva comentários totalmente internos envolvendo a sugestão e mantém o HTML balanceado nas fronteiras
      for (const tagInterna of analise.internas) {
        sugHtml = `${tagInterna}${sugHtml}</span>`;
      }
      const fechosAntes = '</span>'.repeat(analise.fechadasAntes.length);
      const aberturasDepois = analise.abertasDentro.join('');
      sugHtml = `${sugHtml}${fechosAntes}${aberturasDepois}`;
    }
    bloco.texto = html.slice(0, achou.inicio) + sugHtml + html.slice(achou.fim);
    out.sugestoes += 1;
    alterados.add(bloco);
  }
  return { blocos: [...alterados], ...out };
}
