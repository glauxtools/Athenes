// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Corretor do editor: ortografia (Hunspell no navegador, pt-BR + inglês) e concordância/gramática (LanguageTool no servidor).
 * - Sublinha os erros com a CSS Custom Highlight API (onda vermelha = ortografia; azul = gramática), sem mexer no HTML do texto.
 * - No botão direito, o topo do menu traz as sugestões, "Adicionar ao dicionário" e "Ignorar".
 * - Dicionário pessoal no aparelho (localStorage); "Ignorar" vale até fechar o documento.
 * Sem suporte a Highlight API, o sublinhado volta a ser o do navegador e as sugestões continuam no botão direito.
 */
import { palavrasDoTexto, palavrasUnicas } from '../core/athenes_corretor_texto.js';
import { tokenSupabaseValido } from '../core/athenes_supabase_auth.js';
import { obterConfigSupabase } from '../core/athenes_colaboracao.js';
import { escapeHtml } from '../core/athenes_seguranca.js';

const CHAVE_PESSOAL = 'athenes_dicionario_pessoal';
const SEL_CAMPO = '.ath-folha-a4 [contenteditable="true"]';
const SEL_PULAR = '[contenteditable="false"], sup, del, code, script, style, .ath-citacao-ref';
const SHY = /­/g;

const suportaDestaque = () => typeof CSS !== 'undefined' && CSS.highlights && typeof Highlight === 'function';
const suportaWorker = () => typeof Worker === 'function' && typeof DecompressionStream === 'function';

export function lerDicionarioPessoal() {
  try { const v = JSON.parse(localStorage.getItem(CHAVE_PESSOAL) || '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : []; }
  catch (_) { return []; }
}
function gravarDicionarioPessoal(lista) {
  try { localStorage.setItem(CHAVE_PESSOAL, JSON.stringify([...new Set(lista)].sort().slice(0, 5000))); } catch (_) {}
}

/** Texto do campo (parágrafos separados por \n) e onde cada nó de texto começa nele. */
export function mapaDoCampo(campo) {
  const segs = []; let texto = '';
  const w = document.createTreeWalker(campo, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: n => (n.nodeType === 1 && n.matches(SEL_PULAR) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)
  });
  let n;
  while ((n = w.nextNode())) {
    if (n.nodeType === 1) { if (/^(BR|DIV|P|LI|TD|TH)$/.test(n.tagName) && texto && !texto.endsWith('\n')) texto += '\n'; continue; }
    segs.push({ no: n, inicio: texto.length });
    texto += n.data;
  }
  return { texto, segs };
}

function pontoNoMapa(mapa, pos, noFim = false) {
  const { segs } = mapa;
  for (let i = segs.length - 1; i >= 0; i--) {
    const s = segs[i];
    if (pos > s.inicio || (pos === s.inicio && !noFim) || (pos === s.inicio && i === 0)) {
      return { no: s.no, off: Math.min(s.no.data.length, pos - s.inicio) };
    }
  }
  return null;
}
function rangeNoMapa(mapa, inicio, fim) {
  const a = pontoNoMapa(mapa, inicio); const b = pontoNoMapa(mapa, fim, true);
  if (!a || !b) return null;
  try { const r = document.createRange(); r.setStart(a.no, a.off); r.setEnd(b.no, b.off); return r; } catch (_) { return null; }
}
/** Posição (no texto do campo) de um ponto do DOM. */
function posicaoNoMapa(mapa, no, off) {
  const s = mapa.segs.find(x => x.no === no);
  return s ? s.inicio + off : -1;
}
/** Texto sem os hífens silenciosos, e de onde veio cada caractere (para levar as posições do servidor de volta). */
function semHifenSilencioso(texto) {
  let limpo = ''; const origem = [];
  for (let i = 0; i < texto.length; i++) { if (texto[i] !== '­') { limpo += texto[i]; origem.push(i); } }
  origem.push(texto.length);
  return { limpo, origem };
}

function pontoDoClique(x, y) {
  if (document.caretPositionFromPoint) { const p = document.caretPositionFromPoint(x, y); return p ? { no: p.offsetNode, off: p.offset } : null; }
  if (document.caretRangeFromPoint) { const r = document.caretRangeFromPoint(x, y); return r ? { no: r.startContainer, off: r.startOffset } : null; }
  return null;
}

class ClienteOrtografia {
  constructor() { this.w = null; this.seq = 0; this.esperando = new Map(); this.cache = new Map(); this.falhou = false; }
  iniciar() {
    if (this.w || this.falhou || !suportaWorker()) return;
    try {
      this.w = new Worker(new URL('./athenes_corretor_worker.js', import.meta.url), { type: 'module' });
      this.w.onmessage = ({ data }) => { const p = this.esperando.get(data?.id); if (!p) return; this.esperando.delete(data.id); if (data.ok) p.res(data); else p.rej(new Error(data.erro)); };
      this.w.onerror = () => { this.falhou = true; this.esperando.forEach(p => p.rej(new Error('corretor indisponível'))); this.esperando.clear(); };
    } catch (_) { this.falhou = true; }
  }
  pedir(msg) {
    this.iniciar();
    if (!this.w) return Promise.reject(new Error('corretor indisponível'));
    const id = ++this.seq;
    return new Promise((res, rej) => { this.esperando.set(id, { res, rej }); this.w.postMessage({ ...msg, id }); });
  }
  /** Quais destas palavras estão erradas (com cache: cada palavra vai ao worker uma vez só). */
  async erradas(palavras) {
    const falta = palavras.filter(p => !this.cache.has(p));
    if (falta.length) {
      const { erradas } = await this.pedir({ tipo: 'verificar', palavras: falta });
      const s = new Set(erradas);
      falta.forEach(p => this.cache.set(p, s.has(p)));
    }
    return new Set(palavras.filter(p => this.cache.get(p)));
  }
  destruir() { this.w?.terminate(); this.w = null; }
}

export class CorretorDoEditor {
  constructor(ed) {
    this.ed = ed;
    this.orto = new ClienteOrtografia();
    this.pessoal = new Set(lerDicionarioPessoal());
    this.ignoradas = new Set();
    this.campos = new Map(); // campo -> { texto, orto: [{inicio,fim,palavra,range}], gram: [{...,range}] }
    this.cacheGram = new Map(); // texto -> erros
    this.gramaticaAtiva = true; // desliga sozinha se o servidor não tiver LanguageTool
    this.pendentes = new Set();
    this.destaque = suportaDestaque();
    if (this.destaque) {
      this.hlOrto = new Highlight(); this.hlGram = new Highlight();
      CSS.highlights.set('ath-orto', this.hlOrto); CSS.highlights.set('ath-gram', this.hlGram);
    }
    this.ligado = Boolean(this.destaque && suportaWorker());
  }

  /** Começa a observar o editor: confere os campos que aparecem e os que mudam. */
  montar(container) {
    this.container = container;
    this.observador?.disconnect();
    if (!this.ligado || !container) return;
    if (this.pessoal.size) this.orto.pedir({ tipo: 'adicionar', palavras: [...this.pessoal] }).catch(() => {});
    this.observador = new MutationObserver((muts) => {
      for (const m of muts) {
        const el = m.target.nodeType === 1 ? m.target : m.target.parentElement;
        const campo = el?.closest?.('[contenteditable="true"]');
        if (campo && campo.closest('.ath-folha-a4')) this.agendar(campo);
        m.addedNodes?.forEach(n => { if (n.nodeType === 1) { if (n.matches?.(SEL_CAMPO)) this.agendar(n); n.querySelectorAll?.(SEL_CAMPO).forEach(c => this.agendar(c)); } });
      }
    });
    this.observador.observe(container, { childList: true, subtree: true, characterData: true });
    // espera o editor assentar antes de baixar o dicionário e conferir tudo
    clearTimeout(this._tInicio);
    this._tInicio = setTimeout(() => container.querySelectorAll(SEL_CAMPO).forEach(c => this.agendar(c)), 1500);
  }

  agendar(campo) {
    if (!this.ligado) return;
    campo.spellcheck = false; // o sublinhado é o nosso (com o dicionário pessoal e o inglês)
    this.pendentes.add(campo);
    clearTimeout(this._tFila);
    this._tFila = setTimeout(() => this.processarFila(), 450);
  }

  async processarFila() {
    const lote = [...this.pendentes]; this.pendentes.clear();
    for (const campo of lote) { if (campo.isConnected) await this.verificarCampo(campo).catch(() => {}); }
    this.redesenhar();
  }

  async verificarCampo(campo) {
    const mapa = mapaDoCampo(campo);
    const reg = this.campos.get(campo) || { texto: null, orto: [], gram: [] };
    this.campos.set(campo, reg);
    // ortografia
    const itens = palavrasDoTexto(mapa.texto);
    const erradas = await this.orto.erradas(palavrasUnicas(itens));
    // a palavra que está sendo digitada (cursor encostado no fim dela) só é conferida depois
    const sel = getSelection();
    let posCursor = -1;
    if (sel?.isCollapsed && sel.anchorNode && campo.contains(sel.anchorNode) && document.activeElement === campo) posCursor = posicaoNoMapa(mapa, sel.anchorNode, sel.anchorOffset);
    reg.orto = itens
      .filter(i => erradas.has(i.palavra) && !this.pessoal.has(i.palavra) && !this.pessoal.has(i.palavra.toLowerCase()) && !this.ignoradas.has(i.palavra) && i.fim !== posCursor)
      .map(i => ({ ...i, range: rangeNoMapa(mapa, i.inicio, i.fim) }))
      .filter(i => i.range);
    // gramática (servidor): só quando o texto mudou e tem frase de verdade
    reg.texto = mapa.texto;
    if (this.gramaticaAtiva && itens.length >= 3) this.agendarGramatica(campo);
    else reg.gram = [];
  }

  agendarGramatica(campo) {
    const reg = this.campos.get(campo);
    const { limpo, origem } = semHifenSilencioso(reg.texto);
    const emCache = this.cacheGram.get(limpo);
    if (emCache) { reg.gramErros = emCache.map(e => ({ ...e, inicio: origem[e.inicio], fim: origem[e.fim] })); reg.gram = this.posicionarGram(mapaDoCampo(campo), reg.gramErros); return; }
    reg.gram = []; reg.gramErros = []; // texto novo: os avisos antigos sairiam no lugar errado até o servidor responder
    clearTimeout(reg._tGram);
    reg._tGram = setTimeout(async () => {
      if (!campo.isConnected || !this.gramaticaAtiva) return;
      const erros = await this.pedirGramatica(limpo);
      if (!erros) return;
      this.cacheGram.set(limpo, erros);
      if (this.cacheGram.size > 400) this.cacheGram.delete(this.cacheGram.keys().next().value);
      const mapa = mapaDoCampo(campo);
      const agora = semHifenSilencioso(mapa.texto);
      if (agora.limpo !== limpo) return; // o texto mudou enquanto o servidor respondia: a próxima rodada confere
      reg.gramErros = erros.map(e => ({ ...e, inicio: agora.origem[e.inicio], fim: agora.origem[e.fim] }));
      reg.gram = this.posicionarGram(mapa, reg.gramErros);
      this.redesenhar();
    }, 1200);
  }

  posicionarGram(mapa, erros) {
    return erros.filter(e => !this.ignoradas.has(`g:${e.regra}:${mapa.texto.slice(e.inicio, e.fim)}`))
      .map(e => ({ ...e, range: rangeNoMapa(mapa, e.inicio, e.fim) })).filter(e => e.range);
  }

  async pedirGramatica(texto) {
    if (this._gramEmUso >= 2) { await new Promise(r => setTimeout(r, 400)); return this.pedirGramatica(texto); }
    this._gramEmUso = (this._gramEmUso || 0) + 1;
    try {
      const jwt = await tokenSupabaseValido(obterConfigSupabase()).catch(() => null);
      if (!jwt) return null; // sem conta: só a ortografia (local)
      const r = await fetch('/api/gramatica', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt}` }, body: JSON.stringify({ texto, lingua: 'auto' }) });
      if (r.status === 503 || r.status === 404) { this.gramaticaAtiva = false; return null; } // servidor sem LanguageTool
      if (!r.ok) return null;
      return (await r.json()).erros || [];
    } catch (_) { return null; }
    finally { this._gramEmUso--; }
  }

  redesenhar() {
    if (!this.destaque) return;
    this.hlOrto.clear(); this.hlGram.clear();
    for (const [campo, reg] of this.campos) {
      if (!campo.isConnected) { this.campos.delete(campo); continue; }
      reg.orto.forEach(i => { if (i.range.startContainer.isConnected) this.hlOrto.add(i.range); });
      reg.gram.forEach(i => { if (i.range.startContainer.isConnected) this.hlGram.add(i.range); });
    }
  }

  /** O que há de errado no ponto clicado: { tipo: 'orto' | 'gram', ... } ou null. */
  async erroNoPonto(x, y) {
    const p = pontoDoClique(x, y);
    const campo = (p?.no?.nodeType === 3 ? p.no.parentElement : p?.no)?.closest?.('[contenteditable="true"]');
    if (!campo || !campo.closest('.ath-folha-a4')) return null;
    const mapa = mapaDoCampo(campo);
    const pos = posicaoNoMapa(mapa, p.no, p.off);
    if (pos < 0) return null;
    const reg = this.campos.get(campo);
    const g = reg?.gram?.find(e => e.inicio <= pos && pos <= e.fim);
    if (g) return { tipo: 'gram', campo, erro: g, range: rangeNoMapa(mapa, g.inicio, g.fim), trecho: mapa.texto.slice(g.inicio, g.fim).replace(SHY, '') };
    const item = palavrasDoTexto(mapa.texto).find(i => i.inicio <= pos && pos <= i.fim);
    if (!item || this.pessoal.has(item.palavra) || this.ignoradas.has(item.palavra)) return null;
    const erradas = await this.orto.erradas([item.palavra]).catch(() => new Set());
    if (!erradas.has(item.palavra)) return null;
    return { tipo: 'orto', campo, palavra: item.palavra, range: rangeNoMapa(mapa, item.inicio, item.fim), contexto: palavrasDoTexto(mapa.texto).slice(0, 40).map(i => i.palavra) };
  }

  /**
   * Põe as correções no topo do menu do botão direito (chamado pelo menu de contexto do editor).
   * `fechar`: fecha o menu. `podeEditar`: falso no modo leitura (mostra só o aviso).
   */
  completarMenu(menu, e, { fechar, podeEditar }) {
    if (!this.ligado && !suportaWorker()) return;
    const secao = document.createElement('div');
    secao.className = 'ath-corretor-menu';
    secao.hidden = true;
    menu.prepend(secao);
    const x = e.clientX, y = e.clientY;
    this.erroNoPonto(x, y).then(async (info) => {
      if (!info || !menu.isConnected) return;
      let sugestoes = [];
      let titulo = '';
      if (info.tipo === 'orto') {
        const { lingua } = await this.orto.pedir({ tipo: 'lingua', palavras: info.contexto }).catch(() => ({ lingua: 'pt' }));
        sugestoes = (await this.orto.pedir({ tipo: 'sugerir', palavra: info.palavra, lingua }).catch(() => ({ sugestoes: [] }))).sugestoes;
        titulo = `<span class="ath-corretor-tit ath-corretor-orto">Ortografia: <b>${escapeHtml(info.palavra)}</b></span>`;
      } else {
        sugestoes = info.erro.sugestoes || [];
        titulo = `<span class="ath-corretor-tit ath-corretor-gram">${escapeHtml(info.erro.curta || 'Concordância / gramática')}</span><span class="ath-corretor-msg">${escapeHtml(info.erro.mensagem)}</span>`;
      }
      if (!menu.isConnected) return;
      const dis = podeEditar ? '' : 'disabled';
      secao.innerHTML = `${titulo}
        ${sugestoes.length ? sugestoes.map((s, i) => `<button type="button" role="menuitem" class="ath-corretor-sug" data-cor-sug="${i}" ${dis}>${escapeHtml(s) || '<i>(apagar)</i>'}</button>`).join('') : '<span class="ath-corretor-msg">Sem sugestões.</span>'}
        ${info.tipo === 'orto' ? `<button type="button" role="menuitem" data-cor="adicionar">Adicionar ao dicionário</button>` : ''}
        <button type="button" role="menuitem" data-cor="ignorar">Ignorar</button>
        <hr>`;
      secao.hidden = false;
      // o menu cresceu: mantém dentro da tela
      const r = menu.getBoundingClientRect();
      if (r.bottom > innerHeight - 8) menu.style.top = `${Math.max(8, innerHeight - r.height - 8)}px`;
      secao.addEventListener('click', (ev) => {
        const b = ev.target.closest('button'); if (!b || b.disabled) return;
        ev.stopPropagation();
        fechar();
        if (b.dataset.corSug != null) this.trocar(info, sugestoes[Number(b.dataset.corSug)]);
        else if (b.dataset.cor === 'adicionar') this.adicionarAoDicionario(info.palavra);
        else if (b.dataset.cor === 'ignorar') this.ignorar(info);
      });
    }).catch(() => {});
  }

  /** Troca o trecho pela sugestão do jeito que a digitação faz (desfazer, modo Sugestão e salvamento funcionam igual). */
  trocar(info, texto) {
    const { campo, range } = info;
    if (!range || !campo.isConnected) return;
    campo.focus({ preventScroll: true });
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
    if (texto) document.execCommand('insertText', false, texto);
    else document.execCommand('delete');
    this.agendar(campo);
  }

  adicionarAoDicionario(palavra) {
    this.pessoal.add(palavra);
    gravarDicionarioPessoal([...this.pessoal]);
    this.orto.pedir({ tipo: 'adicionar', palavras: [palavra] }).catch(() => {});
    this.retirarDosDestaques(i => i.palavra === palavra);
  }

  ignorar(info) {
    if (info.tipo === 'orto') { this.ignoradas.add(info.palavra); this.retirarDosDestaques(i => i.palavra === info.palavra); }
    else {
      this.ignoradas.add(`g:${info.erro.regra}:${info.trecho}`);
      const reg = this.campos.get(info.campo);
      if (reg) reg.gram = reg.gram.filter(e => e !== info.erro && !(e.regra === info.erro.regra && e.inicio === info.erro.inicio));
      this.redesenhar();
    }
  }

  retirarDosDestaques(filtro) {
    for (const reg of this.campos.values()) reg.orto = reg.orto.filter(i => !filtro(i));
    this.redesenhar();
  }

  destruir() {
    this.observador?.disconnect();
    clearTimeout(this._tInicio); clearTimeout(this._tFila);
    for (const reg of this.campos.values()) clearTimeout(reg._tGram);
    this.campos.clear();
    if (this.destaque) { CSS.highlights.delete('ath-orto'); CSS.highlights.delete('ath-gram'); }
    this.orto.destruir();
  }
}
