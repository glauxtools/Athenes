// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Módulo de Estante 3D, Livros Esquemáticos e Folha de Fichamento (R3/R4).
 * 
 * Re-exporta e integra funções de pastas, breadcrumbs, seleção e movimentação
 * do Milestone 2 (M2) e implementa a estante com prateleiras em perspectiva 3D,
 * livros esquemáticos com lombada e miolo, cinemática de abertura com rotateY/translateZ,
 * folha interna de fichamento e Citation Tracker.
 *
 * Módulo puro: Vanilla ES Modules sem dependências externas de runtime.
 */

import {
  renderizarPastasCronos,
  renderizarFaixaDePastas,
  renderizarBreadcrumb,
  selecionarPasta,
  restaurarPastaAtiva,
  coletarPastasBibliografia,
  CORES_PASTAS_CRONOS,
  STORAGE_KEY_BIB_PASTA_ATIVA
} from './athenes_estudo_artigos_pastas.js';

import {
  normalizarHexCor,
  calcularLuminanciaRelativa,
  calcularRazaoContraste,
  obterCorTextoAcessivel,
  calcularCoresPasta,
  calcularContadoresPastas,
  filtrarReferenciasPorPasta,
  moverReferenciaEntrePastas,
  CORES_CAPA_PADRAO,
  RAIZ_BIBLIOGRAFIA
} from '../core/athenes_referencias.js';

import { artigoTemPdf } from './athenes_estudo_artigos_dados.js';
import { svgIcone } from './athenes_icones.js';
import {
  PRESETS_VARIAVEIS_REFERENCIA,
  normalizarMapaVariaveis,
  obterCatalogoVariaveis,
  registrarVariavelNoCatalogo,
  definirVariavelNoArtigo,
  removerVariavelDoArtigo,
  slugVariavel
} from '../core/athenes_variaveis_referencia.js';

function limparFilhosElemento(el) {
  if (!el) return;
  while (el.firstChild || (el.children && el.children.length > 0)) {
    const alvo = el.firstChild || el.children[0];
    if (typeof el.removeChild === 'function') {
      el.removeChild(alvo);
    } else if (Array.isArray(el.children)) {
      el.children.shift();
    } else {
      break;
    }
  }
}

function elementoVisivelNaFolha(el, raiz) {
  let cur = el;
  while (cur && cur !== raiz) {
    if (cur.style?.display === 'none') return false;
    cur = cur.parentNode;
  }
  return Boolean(el && el.style?.display !== 'none');
}

export const CORES_CAPA_SELECAO = Object.freeze([
  { cor: CORES_CAPA_PADRAO[0], nome: 'Azul' },
  { cor: CORES_CAPA_PADRAO[1], nome: 'Laranja' },
  { cor: CORES_CAPA_PADRAO[2], nome: 'Verde' },
  { cor: CORES_CAPA_PADRAO[3], nome: 'Roxo' },
  { cor: CORES_CAPA_PADRAO[4], nome: 'Âmbar' },
  { cor: CORES_CAPA_PADRAO[6], nome: 'Grafite' }
]);

export function calcularLivrosPorPrateleira(larguraDisponivel, espaco = 24) {
  const largura = Number(larguraDisponivel);
  if (!Number.isFinite(largura) || largura <= 0) return 6;
  const larguraLivro = 190;
  const recuo = 8;
  // Celular: três livros pequenos por prateleira (versão mini da capa, ver athenes_tema_caneta.css).
  if (largura < 650) return Math.max(1, Math.min(3, Math.floor((Math.max(0, largura - recuo) + espaco) / (72 + espaco))));
  return Math.max(1, Math.floor((Math.max(0, largura - recuo) + espaco) / (larguraLivro + espaco)));
}

export {
  renderizarPastasCronos,
  renderizarFaixaDePastas,
  renderizarBreadcrumb,
  selecionarPasta,
  restaurarPastaAtiva,
  coletarPastasBibliografia,
  CORES_PASTAS_CRONOS,
  STORAGE_KEY_BIB_PASTA_ATIVA,
  normalizarHexCor,
  calcularLuminanciaRelativa,
  calcularRazaoContraste,
  obterCorTextoAcessivel,
  calcularCoresPasta,
  calcularContadoresPastas,
  filtrarReferenciasPorPasta,
  moverReferenciaEntrePastas,
  RAIZ_BIBLIOGRAFIA
};

// ─────────────────────────────────────────────────────────────────────────────
// Suporte universal e determinístico para criação de elementos (Browser & Mock)
// ─────────────────────────────────────────────────────────────────────────────

class SimpleMockClassList {
  constructor(classes = '') {
    this._set = new Set(String(classes || '').split(/\s+/).filter(Boolean));
  }
  add(...tokens) {
    for (const t of tokens) if (t) this._set.add(String(t));
  }
  remove(...tokens) {
    for (const t of tokens) if (t) this._set.delete(String(t));
  }
  toggle(token, force) {
    if (force !== undefined) {
      if (force) this._set.add(token);
      else this._set.delete(token);
      return Boolean(force);
    }
    if (this._set.has(token)) {
      this._set.delete(token);
      return false;
    }
    this._set.add(token);
    return true;
  }
  contains(token) {
    return this._set.has(token);
  }
  has(token) {
    return this._set.has(token);
  }
  toString() {
    return Array.from(this._set).join(' ');
  }
  [Symbol.iterator]() {
    return this._set.values();
  }
}

class SimpleMockStyle {
  constructor() {
    this._props = {};
  }
  setProperty(prop, val) {
    this._props[prop] = String(val);
    this[prop] = String(val);
  }
  getPropertyValue(prop) {
    return this._props[prop] || this[prop] || '';
  }
  removeProperty(prop) {
    delete this._props[prop];
    delete this[prop];
  }
}

class SimpleMockElement {
  constructor(tag = 'div', classes = '') {
    this.tagName = String(tag || 'div').toUpperCase();
    this.classList = new SimpleMockClassList(classes);
    this.attributes = new Map();
    this.style = new SimpleMockStyle();
    this.children = [];
    this.parentNode = null;
    this.listeners = new Map();
    this._textContent = '';
  }
  get className() {
    return this.classList.toString();
  }
  set className(v) {
    this.classList = new SimpleMockClassList(v);
  }
  get textContent() {
    return this._textContent;
  }
  set textContent(v) {
    this._textContent = String(v ?? '');
  }
  setAttribute(k, v) {
    this.attributes.set(String(k), String(v));
  }
  getAttribute(k) {
    return this.attributes.has(k) ? this.attributes.get(k) : null;
  }
  removeAttribute(k) {
    this.attributes.delete(k);
  }
  appendChild(child) {
    if (child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
    }
    return child;
  }
  removeChild(child) {
    const idx = this.children.indexOf(child);
    if (idx >= 0) {
      this.children.splice(idx, 1);
      child.parentNode = null;
    }
    return child;
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  removeEventListener(type, fn) {
    const arr = this.listeners.get(type);
    if (!arr) return;
    const idx = arr.indexOf(fn);
    if (idx >= 0) arr.splice(idx, 1);
  }
  dispatchEvent(ev) {
    const t = ev?.type || 'click';
    const arr = this.listeners.get(t) || [];
    for (const fn of arr) fn.call(this, ev);
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null;
  }
  querySelectorAll(sel) {
    if (!sel) return [];
    const parts = sel.trim().split(/\s+/);
    if (parts.length > 1) {
      const first = parts[0];
      const rest = parts.slice(1).join(' ');
      const parents = this.querySelectorAll(first);
      const out = [];
      for (const p of parents) {
        out.push(...p.querySelectorAll(rest));
      }
      return out;
    }
    const cleanSel = parts[0];
    const results = [];
    const check = (el) => {
      let matches = false;
      if (cleanSel.startsWith('#')) {
        matches = el.getAttribute('id') === cleanSel.slice(1);
      } else if (cleanSel.includes('.')) {
        const [tag, ...classes] = cleanSel.split('.');
        if (!tag || el.tagName?.toLowerCase() === tag.toLowerCase()) {
          matches = classes.every(c => el.classList && (el.classList.contains?.(c) || el.classList.has?.(c)));
        }
      } else if (cleanSel.includes('[')) {
        const match = cleanSel.match(/([a-zA-Z0-9-_]+)?\[([a-zA-Z0-9-_]+)(?:=["']?([^"']*)["']?)?\]/);
        if (match) {
          const tag = match[1];
          const attr = match[2];
          const val = match[3];
          if (!tag || el.tagName?.toLowerCase() === tag.toLowerCase()) {
            matches = val !== undefined ? el.getAttribute(attr) === val : (el.attributes && el.attributes.has(attr));
          }
        }
      } else {
        matches = el.tagName?.toLowerCase() === cleanSel.toLowerCase();
      }
      if (matches) results.push(el);
      for (const ch of el.children || []) check(ch);
    };
    for (const ch of this.children || []) check(ch);
    return results;
  }
  closest(sel) {
    let cur = this;
    while (cur) {
      if (sel.startsWith('.') && cur.classList && (cur.classList.contains?.(sel.slice(1)) || cur.classList.has?.(sel.slice(1)))) {
        return cur;
      }
      cur = cur.parentNode;
    }
    return null;
  }
}

function criarElemento(tag = 'div', classes = '') {
  let el;
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    el = document.createElement(tag);
  } else {
    el = new SimpleMockElement(tag);
  }
  if (classes) {
    if (el.classList && typeof el.classList.add === 'function') {
      const tokens = String(classes).split(/\s+/).filter(Boolean);
      for (const t of tokens) el.classList.add(t);
    } else {
      el.className = classes;
    }
  }
  return el;
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Movimentação de Referências entre Pastas (M2)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Move uma obra para outra pasta, alterando pastaId no livro alvo e retornando status estruturado.
 * Compatível com chamadas diretas de testes E2E e fluxos da estante.
 * 
 * @param {string} livroId
 * @param {string} pastaDestinoId
 * @param {Array<object>} [livros=[]]
 * @param {Array<object>} [pastas=[]]
 * @returns {{ sucesso: boolean, motivo?: string, semMudanca?: boolean, livro?: object, pastaDestinoId?: string, erro?: string }}
 */
export function moverLivroParaPasta(livroId, pastaDestinoId, livros = [], pastas = []) {
  const listaLivros = Array.isArray(livros) ? livros : [];
  const livro = listaLivros.find(l => l && (String(l.id) === String(livroId) || String(l.chaveZotero) === String(livroId)));
  if (!livro) {
    return { sucesso: false, motivo: 'livro_nao_encontrado', erro: 'Livro não encontrado' };
  }

  const pDestino = String(pastaDestinoId || '').trim();
  if (pDestino !== 'todas' && Array.isArray(pastas) && pastas.length > 0 && !pastas.some(p => p && p.id === pDestino)) {
    return { sucesso: false, motivo: 'pasta_destino_inexistente', erro: 'Pasta destino inexistente' };
  }

  if (livro.pastaId === pDestino) {
    return { sucesso: true, semMudanca: true, livro, mensagem: 'O livro já está nesta pasta.' };
  }

  livro.pastaId = pDestino;
  livro.pastasIds = [pDestino];
  livro.atualizadoEm = new Date().toISOString();
  return { sucesso: true, livro, pastaDestinoId: pDestino };
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Estante com Prateleiras Horizontais em CSS 3D (R3 / F5)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Renderiza a estante completa com perspectiva tridimensional e prateleiras horizontais chanfradas.
 *
 * @param {Array<object>} [livros=[]] - Lista de itens BookReferenceItem
 * @param {object} [opcoes={}] - Configurações { maxPorPrateleira, callbacks }
 * @returns {HTMLElement} Elemento .ath-estante-3d
 */
export function renderizarEstante3D(livros = [], { maxPorPrateleira = 6, callbacks = {}, secoes = null } = {}) {
  const estanteEl = criarElemento('div', 'ath-estante-3d ath-estante-container');
  if (!estanteEl.style) estanteEl.style = {};

  const listaLivros = Array.isArray(livros) ? livros : [];

  // Estante dividida por pasta: cada seção tem as suas próprias prateleiras e cada prateleira leva, na madeira da frente,
  // uma plaquinha (porta-etiqueta) com o nome da pasta.
  const listaSecoes = Array.isArray(secoes) ? secoes.filter(s => Array.isArray(s?.livros) && s.livros.length) : [];
  if (listaSecoes.length) {
    const limiteSec = (!maxPorPrateleira || maxPorPrateleira <= 0) ? 6 : Math.max(1, Math.floor(maxPorPrateleira));
    estanteEl.style?.setProperty?.('--ath-livros-por-prateleira', String(limiteSec));
    estanteEl.classList?.add?.('ath-estante-com-secoes');
    listaSecoes.forEach((secao, idx) => {
      const sub = renderizarEstante3D(secao.livros, { maxPorPrateleira: limiteSec, callbacks });
      const prateleiras = Array.from(sub.children || []);
      prateleiras.forEach((prat, i) => {
        prat.classList?.add?.('ath-prateleira-de-secao');
        if (i === 0 && idx > 0) prat.classList?.add?.('ath-prateleira-inicio-secao');
        prat.setAttribute?.('data-secao-pasta', secao.id || '');
        const placa = criarElemento('span', `ath-prateleira-etiqueta${secao.principal ? ' ath-prateleira-etiqueta--principal' : ''}`);
        placa.setAttribute?.('title', `${secao.caminho ? secao.caminho + ' › ' : ''}${secao.titulo || 'Pasta'} · ${secao.livros.length} obra(s)`);
        if (secao.caminho) {
          const cam = criarElemento('span', 'ath-prateleira-etiqueta-caminho');
          cam.textContent = secao.caminho;
          placa.appendChild(cam);
        }
        const nome = criarElemento('span', 'ath-prateleira-etiqueta-nome');
        nome.textContent = secao.titulo || 'Pasta';
        placa.appendChild(nome);
        if (i === 0) {
          const qtd = criarElemento('span', 'ath-prateleira-etiqueta-qtd');
          qtd.textContent = String(secao.livros.length);
          placa.appendChild(qtd);
        }
        const base = prat.querySelector?.('.ath-prateleira-base');
        (base || prat).appendChild(placa);
      });
      while (sub.firstChild) estanteEl.appendChild(sub.firstChild);
    });
    return estanteEl;
  }

  // Estado Vazio: Prateleira com card explicativo e base chanfrada
  if (listaLivros.length === 0) {
    const prateleiraVazia = criarElemento('div', 'ath-estante-prateleira');
    const vazioCard = criarElemento('div', 'ath-estante-vazia-card');
    vazioCard.textContent = 'Nenhuma obra cadastrada nesta estante.';
    prateleiraVazia.appendChild(vazioCard);

    const base = criarElemento('div', 'ath-prateleira-base');
    const sup = criarElemento('div', 'ath-prateleira-superficie');
    const chanfro = criarElemento('div', 'ath-prateleira-chanfro');
    base.appendChild(sup);
    base.appendChild(chanfro);
    prateleiraVazia.appendChild(base);

    const sombra = criarElemento('div', 'ath-prateleira-sombra ath-prateleira-sombra-inferior');
    prateleiraVazia.appendChild(sombra);

    estanteEl.appendChild(prateleiraVazia);
    return estanteEl;
  }

  // Distribuição em Prateleiras Horizontais (lotes de maxPorPrateleira)
  const limite = (!maxPorPrateleira || maxPorPrateleira <= 0) ? 6 : Math.max(1, Math.floor(maxPorPrateleira));
  estanteEl.style?.setProperty?.('--ath-livros-por-prateleira', String(limite));
  const totalPrateleiras = Math.ceil(listaLivros.length / limite);

  for (let i = 0; i < totalPrateleiras; i++) {
    const prateleira = criarElemento('div', 'ath-estante-prateleira');
    const livrosLinha = criarElemento('div', 'ath-prateleira-livros');
    const lote = listaLivros.slice(i * limite, (i + 1) * limite);

    for (const item of lote) {
      const livroEl = renderizarLivro3D(item, { callbacks });
      livrosLinha.appendChild(livroEl);
    }
    prateleira.appendChild(livrosLinha);

    const base = criarElemento('div', 'ath-prateleira-base');
    const sup = criarElemento('div', 'ath-prateleira-superficie');
    const chanfro = criarElemento('div', 'ath-prateleira-chanfro');
    base.appendChild(sup);
    base.appendChild(chanfro);
    prateleira.appendChild(base);

    const sombra = criarElemento('div', 'ath-prateleira-sombra ath-prateleira-sombra-inferior');
    prateleira.appendChild(sombra);

    estanteEl.appendChild(prateleira);
  }

  return estanteEl;
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. Livro Esquemático em CSS 3D com Perspectiva e Capa (R3 / F6)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Renderiza um exemplar de livro em 3D com 5 faces anatômicas: lombada, miolo, capas e badges.
 *
 * @param {object} ref - BookReferenceItem
 * @param {object} [opcoes={}] - { callbacks }
 * @returns {HTMLElement} Elemento .ath-livro-3d
 */
export function renderizarLivro3D(ref = {}, { callbacks = {} } = {}) {
  const livroEl = criarElemento('div', 'ath-livro-3d ath-livro-3d-wrap');
  if (!livroEl.style) livroEl.style = {};
  livroEl.setAttribute('data-livro-id', ref?.id || '');
  livroEl.setAttribute('role', 'button');
  livroEl.setAttribute('tabindex', '0');
  livroEl.setAttribute('aria-haspopup', 'dialog');
  livroEl.setAttribute('aria-expanded', 'false');
  livroEl.setAttribute('aria-label', `Livro: ${ref?.titulo || 'Sem Título'}`);

  const corLivro = ref?.corCapa || '#314F79';
  livroEl.style.setProperty?.('--ath-livro-cor', corLivro);

  // 1. Lombada Lateral Esquerda
  const lombada = criarElemento('div', 'ath-livro-lombada');
  if (!lombada.style) lombada.style = {};
  lombada.style.backgroundColor = corLivro;
  const lombadaTexto = criarElemento('span', 'ath-livro-lombada-texto');
  const primeiroAutor = Array.isArray(ref?.autores) && ref.autores.length > 0
    ? (ref.autores[0]?.sobrenome || ref.autores[0]?.prenome || '')
    : '';
  lombadaTexto.textContent = primeiroAutor ? `${primeiroAutor} · ${ref?.ano || ''}`.trim() : (ref?.titulo || 'Athenes');
  lombada.appendChild(lombadaTexto);
  livroEl.appendChild(lombada);

  // 2. Bloco de Páginas (lateral direita e borda inferior)
  const paginas = criarElemento('div', 'ath-livro-paginas ath-livro-paginas-dir');
  livroEl.appendChild(paginas);

  const paginasBaixo = criarElemento('div', 'ath-livro-paginas-baixo');
  livroEl.appendChild(paginasBaixo);

  // 3. Capa Traseira
  const capaTras = criarElemento('div', 'ath-livro-capa-tras');
  if (!capaTras.style) capaTras.style = {};
  capaTras.style.backgroundColor = corLivro;
  livroEl.appendChild(capaTras);

  // 4. Sombra Basal de Contato na Prateleira
  const sombraBase = criarElemento('div', 'ath-livro-sombra-base');
  livroEl.appendChild(sombraBase);

  // 5. Capa Frontal Interativa
  const capa = criarElemento('div', 'ath-livro-capa ath-livro-capa-frente');
  if (!capa.style) capa.style = {};
  capa.style.backgroundColor = corLivro;
  capa.style.color = obterCorTextoAcessivel(corLivro);

  // Face interna da capa (verso visível quando aberto a -140deg)
  const capaVerso = criarElemento('div', 'ath-livro-capa-verso ath-livro-capa-interna');
  if (!capaVerso.style) capaVerso.style = {};
  capaVerso.style.backgroundColor = corLivro;
  const versoRotulo = criarElemento('span', 'ath-livro-verso-rotulo');
  versoRotulo.textContent = 'SOBRE A OBRA';
  capaVerso.appendChild(versoRotulo);
  const versoTitulo = criarElemento('strong', 'ath-livro-verso-titulo');
  versoTitulo.textContent = ref?.titulo || 'Sem título';
  capaVerso.appendChild(versoTitulo);
  const versoResumoRotulo = criarElemento('span', 'ath-livro-verso-resumo-rotulo');
  versoResumoRotulo.textContent = 'RESUMO';
  capaVerso.appendChild(versoResumoRotulo);
  const versoResumo = criarElemento('p', 'ath-livro-verso-resumo');
  versoResumo.textContent = String(ref?.resumoOriginal || ref?.resumo || ref?.camposZotero?.abstractNote || '').trim()
    || 'Esta obra ainda não tem resumo cadastrado.';
  capaVerso.appendChild(versoResumo);
  const versoFonte = criarElemento('small', 'ath-livro-verso-fonte');
  versoFonte.textContent = [ref?.publicacao || ref?.camposZotero?.publicationTitle || ref?.editora, ref?.ano]
    .filter(Boolean).join(' · ') || 'Dados bibliográficos da obra';
  capaVerso.appendChild(versoFonte);
  capa.appendChild(capaVerso);

  const vinco = criarElemento('div', 'ath-livro-capa-vinco-esq');
  capa.appendChild(vinco);

  const headerCapa = criarElemento('div', 'ath-livro-capa-header');

  const badge = criarElemento('div', 'ath-livro-badge-tipo');
  badge.textContent = `${ref?.ano || 's.d.'} · ${ref?.tipo || 'artigo'}`;
  headerCapa.appendChild(badge);

  const citacoes = criarElemento('div', 'ath-livro-citacoes ath-livro-badge-citacoes');
  const totalCit = Math.max(0, Number(ref?.totalCitationsCount) || 0);
  citacoes.textContent = totalCit >= 1000 ? `❝ ${Math.floor(totalCit / 1000)}k` : `❝ ${totalCit}`;
  headerCapa.appendChild(citacoes);
  capa.appendChild(headerCapa);

  const titulo = criarElemento('h3', 'ath-livro-titulo');
  titulo.textContent = ref?.titulo || 'Sem Título';
  titulo.setAttribute('title', ref?.titulo || 'Sem Título');
  capa.appendChild(titulo);

  const autores = criarElemento('p', 'ath-livro-autores');
  if (Array.isArray(ref?.autores) && ref.autores.length > 0) {
    autores.textContent = ref.autores.map(a => a?.sobrenome || a?.prenome || (typeof a === 'string' ? a : '')).filter(Boolean).join(', ') || 'Autor não informado';
  } else {
    autores.textContent = 'Autor não informado';
  }
  capa.appendChild(autores);

  const footerCapa = criarElemento('div', 'ath-livro-capa-footer');
  const rotulosStatus = { nao_lido: 'Não lido', lendo: 'Lendo', fichado: 'Fichado' };
  const statusAtual = rotulosStatus[ref?.statusLeitura] ? ref.statusLeitura : 'nao_lido';
  const statusCapa = criarElemento('span', 'ath-livro-status-pill');
  statusCapa.setAttribute('data-status', statusAtual);
  statusCapa.textContent = rotulosStatus[statusAtual];
  footerCapa.appendChild(statusCapa);
  if (ref?.pdfUrl || ref?.pdfCaminho || (typeof artigoTemPdf === 'function' && artigoTemPdf(ref))) {
    const pdfPill = criarElemento('span', 'ath-livro-pdf-pill');
    pdfPill.textContent = 'PDF';
    footerCapa.appendChild(pdfPill);
  }
  capa.appendChild(footerCapa);
  livroEl.appendChild(capa);

  // No toque, a prévia acompanha o dedo sem interferir na rolagem da estante.
  let ignorarCliqueAte = 0;
  livroEl.addEventListener('pointerdown', ev => {
    if (ev.pointerType !== 'touch' || typeof document === 'undefined') return;
    const estante = livroEl.closest?.('.ath-estante-3d');
    const inicioX = ev.clientX;
    const inicioY = ev.clientY;
    const pointerId = ev.pointerId;
    let alvoAtivo = null;
    let arrastou = false;
    const atualizarPrevia = evento => {
      if (evento.pointerId !== pointerId) return;
      const sobDedo = document.elementFromPoint?.(evento.clientX, evento.clientY)?.closest?.('.ath-livro-3d');
      const proximo = sobDedo && estante && sobDedo.closest?.('.ath-estante-3d') === estante && !sobDedo.classList.contains('aberto') ? sobDedo : null;
      if (proximo !== alvoAtivo) {
        alvoAtivo?.classList.remove('ath-livro-previa');
        proximo?.classList.add('ath-livro-previa');
        alvoAtivo = proximo;
      }
    };
    const aoMover = evento => {
      if (evento.pointerId !== pointerId) return;
      if (Math.hypot(evento.clientX - inicioX, evento.clientY - inicioY) > 12) arrastou = true;
      atualizarPrevia(evento);
    };
    const aoTerminar = evento => {
      if (evento.pointerId !== pointerId) return;
      alvoAtivo?.classList.remove('ath-livro-previa');
      if (arrastou) ignorarCliqueAte = Date.now() + 500;
      document.removeEventListener('pointermove', aoMover);
      document.removeEventListener('pointerup', aoTerminar);
      document.removeEventListener('pointercancel', aoTerminar);
    };
    atualizarPrevia(ev);
    document.addEventListener('pointermove', aoMover, { passive: true });
    document.addEventListener('pointerup', aoTerminar);
    document.addEventListener('pointercancel', aoTerminar);
  });

  // Microinterações de Clique e Acessibilidade por Teclado
  livroEl.addEventListener('click', (ev) => {
    if (ev.detail && Date.now() < ignorarCliqueAte) return;
    if (ev?.target && typeof ev.target.closest === 'function' && ev.target.closest('.ath-livro-folha-interna')) {
      return;
    }
    const isAberto = livroEl.classList && (livroEl.classList.contains?.('aberto') || livroEl.classList.has?.('aberto'));
    if (!isAberto) {
      abrirLivro3D(livroEl, ref, { callbacks });
    }
  });

  livroEl.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' || ev.key === ' ') {
      const isAberto = livroEl.classList && (livroEl.classList.contains?.('aberto') || livroEl.classList.has?.('aberto'));
      if (!isAberto) {
        if (ev.preventDefault) ev.preventDefault();
        abrirLivro3D(livroEl, ref, { callbacks });
      }
    }
  });

  return livroEl;
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. Cinemática de Abertura e Fechamento 3D (R4 / F7)
// ─────────────────────────────────────────────────────────────────────────────

const sequenciasEstante = new WeakMap();

function containerDoLivro(livro) {
  return livro.closest?.('.ath-estante-3d') || livro.closest?.('.ath-estante-container') || livro.parentNode || livro;
}

/**
 * Abre o livro na prateleira com elevação no eixo Z e rotação da capa frontal.
 * Fecha automaticamente qualquer outro exemplar aberto na estante.
 *
 * @param {HTMLElement} livroEl - Elemento .ath-livro-3d
 * @param {object} ref - BookReferenceItem
 * @param {object} [opcoes={}] - { callbacks, scrim } (scrim: fundo escurecido próprio; sem ele vale o da estante)
 */
export function abrirLivro3D(livroEl, ref, { callbacks = {}, scrim: scrimProprio = null } = {}) {
  if (!livroEl) return;
  const container = containerDoLivro(livroEl);
  const atual = sequenciasEstante.get(container);
  if (atual) {
    if (atual.livro === livroEl && !atual.fechando) return;
    atual.proximo = { livroEl, ref, callbacks, scrim: scrimProprio };
    if (!atual.fechando) fecharLivro3D(atual.livro);
    return;
  }
  const scrim = scrimProprio || globalThis.document?.getElementById?.('athEstanteScrim');
  sequenciasEstante.set(container, { livro: livroEl, scrim });
  // Centraliza o livro apenas no contêiner rolável da estante, sem deslocar a barra superior nem a viewport
  let rolavel = livroEl.parentElement;
  while (rolavel && rolavel !== globalThis.document?.body) {
    const oy = typeof globalThis.getComputedStyle === 'function' ? globalThis.getComputedStyle(rolavel).overflowY : '';
    if ((oy === 'auto' || oy === 'scroll') && rolavel.scrollHeight > rolavel.clientHeight + 2) break;
    rolavel = rolavel.parentElement;
  }
  if (rolavel && rolavel !== globalThis.document?.body && typeof rolavel.getBoundingClientRect === 'function' && typeof livroEl.getBoundingClientRect === 'function') {
    const rCont = rolavel.getBoundingClientRect();
    const rLiv = livroEl.getBoundingClientRect();
    const alvoTop = rolavel.scrollTop + (rLiv.top - rCont.top) - (rCont.height - rLiv.height) / 2;
    rolavel.scrollTop = Math.max(0, Math.min(rolavel.scrollHeight - rolavel.clientHeight, alvoTop));
  } else {
    livroEl.scrollIntoView?.({ behavior: 'instant', block: 'center', inline: 'nearest' });
  }
  const rectLivro = livroEl.getBoundingClientRect?.();
  const larguraCapaFechada = livroEl.offsetWidth || rectLivro?.width;
  if (larguraCapaFechada > 0) {
    livroEl.style?.setProperty?.('--ath-capa-escala-aberta', String(290 / larguraCapaFechada));
  }
  livroEl.classList?.remove?.('ath-livro-previa');
  if (livroEl.classList) livroEl.classList.add('aberto');
  container?.classList?.add('ath-estante-com-livro-aberto');
  livroEl.closest?.('.ath-estante-prateleira')?.classList?.add('ath-prateleira-com-livro-aberto');
  if (!livroEl.style) livroEl.style = {};

  // Redefine eventuais transformações dinâmicas prévias
  if (livroEl.style.removeProperty) {
    livroEl.style.removeProperty('--ath-open-shift-x');
    livroEl.style.removeProperty('--ath-open-scale');
    livroEl.style.removeProperty('--ath-open-page-width');
  } else if (livroEl.style) {
    delete livroEl.style['--ath-open-shift-x'];
    delete livroEl.style['--ath-open-scale'];
    delete livroEl.style['--ath-open-page-width'];
  }

  // Ajuste lateral e de escala dinâmico: impede que a capa (à esquerda) ou folha (à direita) sejam cortadas ou sobrepostas
  const containerRef = (typeof livroEl.closest === 'function')
    ? (livroEl.closest('.ath-estante-container') || livroEl.closest('.ath-estante-3d') || livroEl.closest('.ath-estante-prateleira') || livroEl.parentElement)
    : null;

  if (rectLivro && typeof containerRef?.getBoundingClientRect === 'function') {
    const rectCont = containerRef.getBoundingClientRect();

    if (rectLivro && rectCont && (rectCont.width > 0 || (typeof window !== 'undefined' && window.innerWidth > 0))) {
      // O livro aberto tem sempre o mesmo formato (capa 290px + folha 295px); em telas estreitas ele só é reduzido.
      const telaEstreita = globalThis.matchMedia?.('(max-width: 520px)').matches;
      const margemSeguranca = telaEstreita ? 6 : 20;
      const viewportDir = (typeof window !== 'undefined' && window.innerWidth) ? window.innerWidth : 99999;
      const limiteEsq = Math.max(0, rectCont.left || 0) + margemSeguranca;
      const limiteDir = Math.min(viewportDir, (rectCont.right || viewportDir)) - margemSeguranca;

      const larguraDisponivel = limiteDir - limiteEsq;
      const larguraAbertoEsq = 290;
      const larguraAbertoDir = 295;
      const larguraTotalLivro = larguraAbertoEsq + larguraAbertoDir; // ~575px

      let escala = 1;

      // Em telas tipo tablet onde o espaço livre para a estante é menor que a envergadura completa (575px),
      // escala suavemente o livro aberto para manter a proporção exata entre capa e folha sem sobreposição
      if (larguraDisponivel > 0 && larguraDisponivel < larguraTotalLivro) {
        escala = Math.max(0.4, Math.min(1, Math.floor((larguraDisponivel / larguraTotalLivro) * 100) / 100));
      }

      if (escala < 1) {
        if (typeof livroEl.style.setProperty === 'function') {
          livroEl.style.setProperty('--ath-open-scale', String(escala));
        } else if (livroEl.style) {
          livroEl.style['--ath-open-scale'] = String(escala);
        }
      }

      const larguraEsqEfetiva = larguraAbertoEsq * escala;
      const larguraDirEfetiva = larguraAbertoDir * escala;

      let shiftX = 0;

      // 1. Se a capa aberta ultrapassa a lateral esquerda visível
      const bordaEsq = rectLivro.left - larguraEsqEfetiva;
      if (bordaEsq < limiteEsq) {
        shiftX = Math.round(limiteEsq - bordaEsq);
      }

      // 2. Se a folha interna ultrapassa a lateral direita visível
      const bordaDir = rectLivro.left + shiftX + larguraDirEfetiva;
      if (bordaDir > limiteDir) {
        shiftX -= Math.round(bordaDir - limiteDir);
      }

      // 3. Centralização em contêineres/telas no limite da largura disponível
      const larguraEfetivaTotal = larguraEsqEfetiva + larguraDirEfetiva;
      if (larguraDisponivel < larguraEfetivaTotal && larguraDisponivel > 0) {
        const centroDisponivel = (limiteEsq + limiteDir) / 2;
        const centroLivro = rectLivro.left + (larguraDirEfetiva - larguraEsqEfetiva) / 2;
        shiftX = Math.round(centroDisponivel - centroLivro);
      }

      if (shiftX !== 0) {
        if (typeof livroEl.style.setProperty === 'function') {
          livroEl.style.setProperty('--ath-open-shift-x', `${shiftX}px`);
        } else if (livroEl.style) {
          livroEl.style['--ath-open-shift-x'] = `${shiftX}px`;
        }
      }
    }
  }

  livroEl.style.transform = 'translateZ(60px)';
  if (typeof livroEl.setAttribute === 'function') {
    livroEl.setAttribute('aria-expanded', 'true');
    // Transiciona o container de button para region/container neutro para evitar role="dialog" dentro de role="button"
    livroEl.setAttribute('role', 'region');
    livroEl.setAttribute('tabindex', '-1');
  }

  // Backdrop / Scrim de Foco
  scrim?.classList.add('ativo');

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function' && !livroEl._fecharAoClicarFora) {
    livroEl._pointerDownDentro = false;
    livroEl._pointerDownPos = null;
    livroEl._marcarPointerDown = (ev) => {
      livroEl._pointerDownDentro = typeof livroEl.contains === 'function'
        ? livroEl.contains(ev.target)
        : ev.target?.closest?.('.ath-livro-3d') === livroEl;
      livroEl._pointerDownPos = Number.isFinite(ev?.clientX) && Number.isFinite(ev?.clientY)
        ? { x: ev.clientX, y: ev.clientY }
        : null;
    };
    livroEl._fecharAoClicarFora = (ev) => {
      const iniciouDentro = livroEl._pointerDownDentro;
      const posInicio = livroEl._pointerDownPos;
      livroEl._pointerDownDentro = false;
      livroEl._pointerDownPos = null;
      if (iniciouDentro) return;
      if (posInicio && Number.isFinite(ev?.clientX) && Number.isFinite(ev?.clientY)
        && Math.hypot(ev.clientX - posInicio.x, ev.clientY - posInicio.y) > 6) {
        return;
      }
      const dentro = typeof livroEl.contains === 'function'
        ? livroEl.contains(ev.target)
        : ev.target?.closest?.('.ath-livro-3d') === livroEl;
      if (!dentro && !ev.target?.closest?.('.ath-livro-3d')) fecharLivro3D(livroEl);
    };
    document.addEventListener('pointerdown', livroEl._marcarPointerDown, true);
    document.addEventListener('click', livroEl._fecharAoClicarFora, true);
  }

  // Instancia ou exibe a folha interna sem duplicar nós no DOM
  let folha = (typeof livroEl.querySelector === 'function') ? livroEl.querySelector('.ath-livro-folha-interna') : null;
  if (!folha) {
    folha = renderizarFolhaInterna(ref, callbacks);
    livroEl.appendChild(folha);
  } else {
    if (folha.style) folha.style.display = 'flex';
  }
  if (folha && typeof folha.setAttribute === 'function') {
    folha.inert = false;
    folha.setAttribute('aria-hidden', 'false');
  }

  // Foco acessível no cabeçalho ou primeiro controle
  livroEl._focoAnterior = (typeof document !== 'undefined' && document.activeElement) ? document.activeElement : null;
  const tituloFolha = (folha && typeof folha.querySelector === 'function') ? folha.querySelector('.ath-folha-titulo') : null;
  if (tituloFolha && typeof tituloFolha.setAttribute === 'function') {
    tituloFolha.setAttribute('tabindex', '-1');
  }
  const alvoFoco = tituloFolha || (folha && typeof folha.querySelector === 'function' ? folha.querySelector('.ath-status-btn.ativo, .ath-status-btn, .ath-btn-abrir-leitor') : null) || folha;

  setTimeout(() => {
    if (livroEl.isConnected === false || (!livroEl.classList?.contains?.('aberto') && !livroEl.classList?.has?.('aberto'))) return;
    // O foco no controle não deve antecipar a rolagem para a folha.
    if (alvoFoco && typeof alvoFoco.focus === 'function') {
      try { alvoFoco.focus({ preventScroll: true }); } catch (_) {}
    }
  }, 50);
}

/**
 * Fecha suavemente o livro aberto, revertendo o transform para a inclinação de repouso.
 *
 * @param {HTMLElement} livroEl - Elemento .ath-livro-3d
 */
export function fecharLivro3D(livroEl) {
  if (!livroEl) return;
  const container = containerDoLivro(livroEl);
  const atual = sequenciasEstante.get(container);
  const estado = atual?.livro === livroEl ? atual : null;
  if (estado?.fechando || (!estado && !livroEl.classList?.contains?.('aberto'))) return;
  if (estado) estado.fechando = true;

  if (livroEl._marcarPointerDown && typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
    document.removeEventListener('pointerdown', livroEl._marcarPointerDown, true);
    delete livroEl._marcarPointerDown;
    delete livroEl._pointerDownDentro;
  }
  if (livroEl._fecharAoClicarFora && typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
    document.removeEventListener('click', livroEl._fecharAoClicarFora, true);
    delete livroEl._fecharAoClicarFora;
  }

  livroEl.classList?.add('ath-livro-fechando');
  livroEl.classList?.remove('aberto');
  if (!livroEl.style) livroEl.style = {};
  if (livroEl.style.removeProperty) {
    livroEl.style.removeProperty('--ath-open-shift-x');
    livroEl.style.removeProperty('--ath-open-scale');
  } else if (livroEl.style) {
    delete livroEl.style['--ath-open-shift-x'];
    delete livroEl.style['--ath-open-scale'];
  }
  livroEl.style.transform = 'rotateY(0deg) translateZ(0)';
  if (typeof livroEl.setAttribute === 'function') {
    livroEl.setAttribute('aria-expanded', 'false');
    // Restaura o papel canônico de botão de disparo no exemplar fechado
    livroEl.setAttribute('role', 'button');
    livroEl.setAttribute('tabindex', '0');
  }

  const folha = (typeof livroEl.querySelector === 'function') ? livroEl.querySelector('.ath-livro-folha-interna') : null;
  if (folha) {
    folha.inert = true;
    if (typeof folha.setAttribute === 'function') folha.setAttribute('aria-hidden', 'true');
  }

  const concluir = () => {
    livroEl.classList?.remove('ath-livro-fechando');
    if (folha?.style) folha.style.display = 'none';
    if (estado) {
      livroEl.closest?.('.ath-estante-prateleira')?.classList?.remove('ath-prateleira-com-livro-aberto');
      container.classList?.remove('ath-estante-com-livro-aberto');
      sequenciasEstante.delete(container);
    }
    const proximo = estado?.proximo;
    if (proximo && proximo.livroEl.isConnected !== false) {
      abrirLivro3D(proximo.livroEl, proximo.ref, { callbacks: proximo.callbacks, scrim: proximo.scrim });
    } else {
      estado?.scrim?.classList.remove('ativo');
      if (livroEl.isConnected !== false) (livroEl._focoAnterior || livroEl).focus?.({ preventScroll: true });
    }
    delete livroEl._focoAnterior;
    if (typeof CustomEvent === 'function') livroEl.dispatchEvent?.(new CustomEvent('athenes:livro-3d-fechado', { bubbles: true }));
  };
  // O fechamento termina quando as peças voltam ao lugar, inclusive se a transição for cancelada.
  const pecas = [livroEl, folha, ...Array.from(livroEl.children || []).filter(el =>
    el.matches?.('.ath-livro-capa, .ath-livro-capa-tras, .ath-livro-paginas-dir'))];
  const transicoes = pecas.flatMap(el => el?.getAnimations?.() || []).filter(animacao => 'transitionProperty' in animacao);
  if (transicoes.length) Promise.allSettled(transicoes.map(animacao => animacao.finished)).then(concluir);
  else concluir();
}

/**
 * Fecha todos os livros que estejam abertos no container fornecido.
 *
 * @param {HTMLElement|Document} container
 */
export function fecharTodosLivros3D(container) {
  if (!container || typeof container.querySelectorAll !== 'function') return;
  const abertos = [...container.querySelectorAll('.ath-livro-3d.aberto'), ...container.querySelectorAll('.ath-livro-fechando')];
  for (const el of abertos) {
    const estado = sequenciasEstante.get(containerDoLivro(el));
    if (estado) estado.proximo = null;
    fecharLivro3D(el);
  }
}

/**
 * Trata eventos de teclado, fechando o livro aberto exclusivamente ao detectar Escape
 * e contendo a navegação Tab no ciclo da folha.
 *
 * @param {KeyboardEvent} evento
 * @param {HTMLElement} livroAbertoEl
 */
export function tratarTecladoLivro3D(evento, livroAbertoEl) {
  if (!evento || !livroAbertoEl) return;
  const key = evento.key;
  const code = evento.keyCode;
  if (key === 'Escape' || code === 27) {
    fecharLivro3D(livroAbertoEl);
    return;
  }
  if (key === 'Tab' || code === 9) {
    const folha = (typeof livroAbertoEl.querySelector === 'function')
      ? livroAbertoEl.querySelector('.ath-livro-folha-interna')
      : null;
    if (folha && typeof folha.querySelectorAll === 'function') {
      const seletores = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
      const focaveis = Array.from(folha.querySelectorAll(seletores)).filter(el => elementoVisivelNaFolha(el, folha));
      if (focaveis.length > 0) {
        const primeiro = focaveis[0];
        const ultimo = focaveis[focaveis.length - 1];
        const ativo = (typeof document !== 'undefined') ? document.activeElement : null;
        if (evento.shiftKey) {
          if (ativo === primeiro || ativo === folha) {
            if (typeof evento.preventDefault === 'function') evento.preventDefault();
            try { ultimo.focus(); } catch (_) {}
          }
        } else {
          if (ativo === ultimo) {
            if (typeof evento.preventDefault === 'function') evento.preventDefault();
            try { primeiro.focus(); } catch (_) {}
          }
        }
      }
    }
  }
}

/**
 * Copia texto para a área de transferência com suporte assíncrono à Clipboard API
 * e fallback clássico via document.execCommand('copy') em caso de rejeição ou indisponibilidade.
 *
 * @param {string} texto - Texto a ser copiado
 * @returns {Promise<boolean>} Retorna true se a cópia foi realizada com sucesso
 */
export async function copiarTextoParaClipboard(texto) {
  const str = String(texto ?? '');
  if (!str) return false;

  // Tentativa 1: Clipboard API moderna (requer contexto seguro e permissão concedida)
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(str);
      return true;
    } catch (_) {
      // Rejeição da Promise tratada com segurança
    }
  }

  // Tentativa 2: Fallback clássico via document.execCommand('copy')
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    try {
      const ta = document.createElement('textarea');
      ta.value = str;
      if (typeof ta.setAttribute === 'function') ta.setAttribute('readonly', '');
      if (ta.style) {
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        ta.style.top = '-9999px';
        ta.style.opacity = '0';
      }
      if (document.body && typeof document.body.appendChild === 'function') {
        document.body.appendChild(ta);
      }
      if (typeof ta.select === 'function') {
        ta.select();
      }
      let copiou = false;
      if (typeof document.execCommand === 'function') {
        copiou = Boolean(document.execCommand('copy'));
      }
      if (ta.parentNode && typeof ta.parentNode.removeChild === 'function') {
        ta.parentNode.removeChild(ta);
      }
      return copiou;
    } catch (_) {
      return false;
    }
  }

  return false;
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. Folha Interna de Fichamento e Citation Tracker (R4 / F8)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Renderiza o DOM da Folha Interna de Fichamento com todas as seções e microinterações.
 *
 * @param {object} ref - BookReferenceItem
 * @param {object} [opcoes={}] - { onAbrirLeitor, onStatusChange, onSalvarNota, onEditarMeta, onMoverPasta, onMudarCor }
 * @returns {HTMLElement} Elemento .ath-livro-folha-interna
 */
export function renderizarFolhaInterna(ref = {}, {
  onAbrirLeitor = null,
  onStatusChange = null,
  onSalvarNota = null,
  onEditarMeta = null,
  onMoverPasta = null,
  onMudarCor = null,
  onEditarMetadados = null,
  onAlterarCorCapa = null,
  onAtualizarVariaveis = null,
  obterCatalogoVariaveisFn = null,
  obterPastasFn = null,
  pastaAtualId = 'todas'
} = {}) {
  const fnEditarMeta = onEditarMetadados || onEditarMeta;
  const fnMudarCor = onAlterarCorCapa || onMudarCor;

  const folha = criarElemento('div', 'ath-livro-folha-interna');
  folha.setAttribute('role', 'dialog');
  folha.setAttribute('aria-modal', 'true');
  folha.setAttribute('aria-label', `Ficha rápida de ${ref?.titulo || 'referência'}`);
  folha.addEventListener('click', (ev) => {
    if (ev?.stopPropagation) ev.stopPropagation();
  });

  const palcoPaginas = criarElemento('div', 'ath-folha-paginas-palco');
  const pagFicha = criarElemento('div', 'ath-folha-pagina ath-folha-pagina-ficha ativa');
  pagFicha.setAttribute('data-folha-pagina', 'ficha');
  const pagVars = criarElemento('div', 'ath-folha-pagina ath-folha-pagina-variaveis');
  pagVars.setAttribute('data-folha-pagina', 'variaveis');
  pagVars.style.display = 'none';

  // Normalização de dados seguros
  const tituloStr = String(ref?.titulo || 'Sem Título').trim() || 'Sem Título';
  const autoresFmt = Array.isArray(ref?.autores) && ref.autores.length > 0
    ? ref.autores.map(a => a?.sobrenome || a?.prenome || (typeof a === 'string' ? a : '')).filter(Boolean).join(', ')
    : 'Autor';
  const anoFmt = String(ref?.ano || 's.d.').trim() || 's.d.';
  const totalCitacoes = Math.max(0, Number(ref?.totalCitationsCount) || 0);
  const totalGrifos = Math.max(0, Number(ref?.highlightsCount) || 0);
  const chaveCitacao = ref?.formattedCitationKey || `(${autoresFmt.split(',')[0].trim().toUpperCase()}, ${anoFmt})`;

  // 1. Cabeçalho Editorial
  const cabecalho = criarElemento('div', 'ath-folha-cabecalho ath-folha-header');

  const topRow = criarElemento('div', 'ath-folha-top-row');
  const badgeTipo = criarElemento('span', 'ath-folha-tipo-badge');
  badgeTipo.textContent = (ref?.tipo || 'artigo').replace(/_/g, ' ').toUpperCase();
  topRow.appendChild(badgeTipo);

  // Seletor de Status de Leitura (Toggle)
  const statusBox = criarElemento('div', 'ath-status-toggle ath-folha-status-selector');
  statusBox.setAttribute('role', 'radiogroup');
  statusBox.setAttribute('aria-label', 'Status de Leitura');

  const opcoesStatus = [
    { id: 'nao_lido', label: 'Não lido' },
    { id: 'lendo', label: 'Lendo' },
    { id: 'fichado', label: 'Fichado' }
  ];

  for (const st of opcoesStatus) {
    const isAtivo = ref?.statusLeitura === st.id;
    const btnSt = criarElemento('button', `ath-status-btn ath-status-opt ${isAtivo ? 'ativo' : ''}`);
    btnSt.setAttribute('type', 'button');
    btnSt.setAttribute('data-status', st.id);
    btnSt.setAttribute('role', 'radio');
    btnSt.setAttribute('aria-checked', String(isAtivo));
    btnSt.textContent = st.label;

    btnSt.addEventListener('click', (ev) => {
      if (ev?.stopPropagation) ev.stopPropagation();
      if (ref) ref.statusLeitura = st.id;
      const statusCapa = folha.closest?.('.ath-livro-3d')?.querySelector?.('.ath-livro-status-pill');
      if (statusCapa) {
        statusCapa.setAttribute('data-status', st.id);
        statusCapa.textContent = st.label;
      }
      const todos = statusBox.querySelectorAll('.ath-status-btn');
      for (const b of todos) {
        const ativo = b.getAttribute('data-status') === st.id;
        if (b.classList) {
          if (ativo) b.classList.add('ativo');
          else b.classList.remove('ativo');
        }
        if (typeof b.setAttribute === 'function') b.setAttribute('aria-checked', String(ativo));
      }
      if (typeof onStatusChange === 'function') {
        onStatusChange(st.id);
      }
    });

    statusBox.appendChild(btnSt);
  }
  topRow.appendChild(statusBox);
  cabecalho.appendChild(topRow);

  const h2 = criarElemento('h2', 'ath-folha-titulo');
  h2.textContent = tituloStr;
  if (typeof h2.setAttribute === 'function') h2.setAttribute('tabindex', '-1');
  cabecalho.appendChild(h2);

  const meta = criarElemento('p', 'ath-folha-meta ath-folha-autores-completos');
  meta.textContent = `${autoresFmt} (${anoFmt})`;
  if (ref?.publicacao) {
    meta.textContent += ` · ${ref.publicacao}`;
  }
  cabecalho.appendChild(meta);
  pagFicha.appendChild(cabecalho);

  {
    const seletorCor = criarElemento('div', 'ath-folha-cores-capa');
    seletorCor.setAttribute('role', 'group');
    seletorCor.setAttribute('aria-label', 'Cor da capa');
    const rotuloCor = criarElemento('span', 'ath-folha-cores-rotulo');
    rotuloCor.textContent = 'Cor da capa';
    seletorCor.appendChild(rotuloCor);
    const amostras = criarElemento('div', 'ath-folha-cores-amostras');
    for (const opcao of CORES_CAPA_SELECAO) {
      const amostra = criarElemento('button', 'ath-folha-cor-amostra');
      amostra.setAttribute('type', 'button');
      amostra.setAttribute('aria-label', opcao.nome);
      amostra.setAttribute('title', opcao.nome);
      amostra.setAttribute('data-cor-capa', opcao.cor);
      amostra.setAttribute('aria-pressed', String((ref?.corCapa || CORES_CAPA_PADRAO[0]).toLowerCase() === opcao.cor.toLowerCase()));
      amostra.style.backgroundColor = opcao.cor;
      amostra.addEventListener('click', (ev) => {
        if (ev?.stopPropagation) ev.stopPropagation();
        ref.corCapa = opcao.cor;
        for (const botao of amostras.querySelectorAll('.ath-folha-cor-amostra')) {
          botao.setAttribute('aria-pressed', String(botao === amostra));
        }
        const livro = folha.closest?.('.ath-livro-3d') || folha.parentNode;
        if (livro?.querySelector) {
          livro.style?.setProperty?.('--ath-livro-cor', opcao.cor);
          for (const seletor of ['.ath-livro-lombada', '.ath-livro-capa-tras', '.ath-livro-capa-frente', '.ath-livro-capa-verso']) {
            const parte = livro.querySelector(seletor);
            if (parte?.style) parte.style.backgroundColor = opcao.cor;
          }
          const capa = livro.querySelector('.ath-livro-capa-frente');
          if (capa?.style) capa.style.color = obterCorTextoAcessivel(opcao.cor);
        }
        if (fnMudarCor) fnMudarCor(ref, opcao.cor);
      });
      amostras.appendChild(amostra);
    }
    seletorCor.appendChild(amostras);
    pagFicha.appendChild(seletorCor);
  }

  // 2. Citation Tracker
  const tracker = criarElemento('div', 'ath-citation-tracker ath-folha-citation-tracker');
  const trackerHead = criarElemento('div', 'ath-citation-head');

  const total = criarElemento('span', 'ath-citacoes-total ath-citation-metric-num');
  total.textContent = `Citações no projeto: ${totalCitacoes}`;
  trackerHead.appendChild(total);

  const btnCopiar = criarElemento('button', 'ath-btn ath-btn-copiar-citacao ath-btn-copiar-chave');
  btnCopiar.setAttribute('type', 'button');
  btnCopiar.setAttribute('data-chave', chaveCitacao);
  btnCopiar.textContent = 'Copiar Citação Formatada';

  btnCopiar.addEventListener('click', (ev) => {
    if (ev?.stopPropagation) ev.stopPropagation();
    copiarTextoParaClipboard(chaveCitacao);
    if (btnCopiar.classList) btnCopiar.classList.add('copiado');
    btnCopiar.textContent = 'Copiado! ✓';
    if (typeof btnCopiar.setAttribute === 'function') {
      btnCopiar.setAttribute('aria-label', 'Citação formatada copiada para a área de transferência');
    }
    setTimeout(() => {
      if (btnCopiar.classList) btnCopiar.classList.remove('copiado');
      btnCopiar.textContent = 'Copiar Citação Formatada';
      if (typeof btnCopiar.setAttribute === 'function') {
        btnCopiar.setAttribute('aria-label', 'Copiar citação formatada');
      }
    }, 2000);
  });
  trackerHead.appendChild(btnCopiar);
  tracker.appendChild(trackerHead);

  if (Array.isArray(ref?.citedInSections) && ref.citedInSections.length > 0) {
    const secoesLista = criarElemento('div', 'ath-citation-secoes-lista');
    for (const sec of ref.citedInSections) {
      const secBadge = criarElemento('span', 'ath-citation-secao-badge');
      secBadge.textContent = `${sec.secaoTitulo || 'Seção'} (${sec.docTitulo || 'Doc'})`;
      secoesLista.appendChild(secBadge);
    }
    tracker.appendChild(secoesLista);
  }
  pagFicha.appendChild(tracker);

  // 3. Preview de Fichamento & Anotação Rápida
  const preview = criarElemento('div', 'ath-fichamento-preview ath-folha-fichamento');
  const fichHead = criarElemento('div', 'ath-folha-subtit');
  const subTitSpan = criarElemento('span');
  subTitSpan.textContent = 'Notas & Destaques';
  fichHead.appendChild(subTitSpan);

  const grifos = criarElemento('p', 'ath-grifos-contador ath-folha-grifos-badge');
  grifos.textContent = `Grifos no PDF: ${totalGrifos}`;
  fichHead.appendChild(grifos);
  preview.appendChild(fichHead);

  const fich = ref?.fichamento || {};
  const trecho = (Array.isArray(fich.citacoesMarcadas) && fich.citacoesMarcadas[0]?.texto) || ref?.quickSummary || '';
  if (trecho) {
    const pDestaque = criarElemento('p', 'ath-folha-trecho-destaque');
    pDestaque.textContent = `“${trecho}”`;
    preview.appendChild(pDestaque);
  }

  const inputNota = criarElemento('textarea', 'ath-anotacao-rapida-input ath-folha-textarea');
  inputNota.setAttribute('placeholder', 'Digite uma nota para este artigo (salva automaticamente)...');
  const ultimasNotas = Array.isArray(ref?.pinnedNotes) && ref.pinnedNotes.length > 0 ? ref.pinnedNotes[ref.pinnedNotes.length - 1] : '';
  const textoInicial = (typeof ultimasNotas === 'string' ? ultimasNotas : (fich.resumoPessoal || '')).trim();
  inputNota.value = typeof ultimasNotas === 'string' ? ultimasNotas : (fich.resumoPessoal || '');
  inputNota.textContent = inputNota.value;
  preview.appendChild(inputNota);

  const btnSalvarNota = criarElemento('button', 'ath-btn ath-btn-sm ath-btn-salvar-anotacao');
  btnSalvarNota.setAttribute('type', 'button');
  btnSalvarNota.textContent = 'Salvar Anotação';

  // Guarda de estado para deduplicação e idempotência estrita
  let ultimaNotaSalva = textoInicial;

  const executarSalvarNota = () => {
    const txt = (inputNota.value || inputNota.textContent || '').trim();

    // 1. Rejeição de strings vazias ou compostas exclusivamente por espaços
    if (!txt) return;

    // 2. Guarda de idempotência: se o texto não foi alterado em relação à última nota salva, ignora
    if (txt === ultimaNotaSalva) return;

    // 3. Atualiza tracking antes de persistir
    ultimaNotaSalva = txt;

    // 4. Guarda estrutural em pinnedNotes: evita duplicata consecutiva no array
    if (!Array.isArray(ref.pinnedNotes)) ref.pinnedNotes = [];
    if (ref.pinnedNotes.length === 0 || ref.pinnedNotes[ref.pinnedNotes.length - 1] !== txt) {
      ref.pinnedNotes.push(txt);
    }

    // 5. Atualiza o fichamento pessoal
    if (!ref.fichamento || typeof ref.fichamento !== 'object') ref.fichamento = {};
    ref.fichamento.resumoPessoal = txt;

    // 6. Notifica o callback externo apenas quando há conteúdo novo
    if (typeof onSalvarNota === 'function') {
      onSalvarNota(txt);
    }
  };

  // Previne perda de foco prematura no mousedown do botão em navegadores
  btnSalvarNota.addEventListener('mousedown', (ev) => {
    if (ev?.preventDefault) ev.preventDefault();
  });

  btnSalvarNota.addEventListener('click', (ev) => {
    if (ev?.stopPropagation) ev.stopPropagation();
    executarSalvarNota();
  });
  preview.appendChild(btnSalvarNota);

  // Salva também ao sair do campo (blur)
  inputNota.addEventListener('blur', () => {
    executarSalvarNota();
  });

  pagFicha.appendChild(preview);

  // 4. Ações da Folha
  const acoes = criarElemento('div', 'ath-folha-acoes');

  // Botão Primário: Estúdio de Leitura
  const btnAbrir = criarElemento('button', 'ath-btn ath-btn-primary ath-btn-abrir-leitor');
  btnAbrir.setAttribute('type', 'button');
  btnAbrir.textContent = 'Abrir Arquivo / Ler Referência';
  btnAbrir.insertAdjacentHTML?.('afterbegin', svgIcone('livro', 14));
  btnAbrir.addEventListener('click', (ev) => {
    if (ev?.stopPropagation) ev.stopPropagation();
    if (typeof onAbrirLeitor === 'function') {
      onAbrirLeitor(ref);
    }
  });
  acoes.appendChild(btnAbrir);

  // Botões Secundários
  const secBox = criarElemento('div', 'ath-folha-acoes-secundarias');

  if (fnEditarMeta) {
    const btnEditMeta = criarElemento('button', 'ath-btn ath-btn-sm ath-btn-soft');
    btnEditMeta.setAttribute('type', 'button');
    btnEditMeta.textContent = 'Metadados';
    btnEditMeta.insertAdjacentHTML?.('afterbegin', svgIcone('lapis', 12));
    btnEditMeta.setAttribute('title', 'Editar metadados da obra');
    btnEditMeta.addEventListener('click', (ev) => {
      if (ev?.stopPropagation) ev.stopPropagation();
      fnEditarMeta(ref);
    });
    secBox.appendChild(btnEditMeta);
  }

  if (onMoverPasta) {
    const btnMover = criarElemento('button', 'ath-btn ath-btn-sm ath-btn-soft');
    btnMover.setAttribute('type', 'button');
    btnMover.textContent = 'Mover';
    btnMover.setAttribute('title', 'Mover para outra pasta');
    btnMover.addEventListener('click', (ev) => {
      if (ev?.stopPropagation) ev.stopPropagation();
      onMoverPasta(ref);
    });
    secBox.appendChild(btnMover);
  }

  if (secBox.children && secBox.children.length > 0) {
    acoes.appendChild(secBox);
  }

  pagFicha.appendChild(acoes);

  // ─────────────────────────────────────────────────────────────────────────
  // Página 2: Variáveis Personalizadas da Referência (ex.: Inclusão/Exclusão)
  // Construída 100% com criarElemento/appendChild (compatível com mock DOM).
  // ─────────────────────────────────────────────────────────────────────────
  const varHeader = criarElemento('div', 'ath-folha-var-header');
  const varTitulo = criarElemento('h3', 'ath-folha-var-titulo');
  varTitulo.textContent = 'Variáveis da Referência';
  const varSub = criarElemento('p', 'ath-folha-var-sub');
  varSub.textContent = tituloStr;
  varHeader.appendChild(varTitulo);
  varHeader.appendChild(varSub);
  pagVars.appendChild(varHeader);

  const varListaEl = criarElemento('div', 'ath-folha-var-lista');
  pagVars.appendChild(varListaEl);

  const varAddBox = criarElemento('div', 'ath-folha-var-add');
  const varAddTitulo = criarElemento('div', 'ath-folha-var-add-tit');
  varAddTitulo.textContent = 'Adicionar variável';
  varAddBox.appendChild(varAddTitulo);

  const presetsRow = criarElemento('div', 'ath-folha-var-presets');
  const inNomeVar = criarElemento('input', 'ath-folha-var-input');
  inNomeVar.setAttribute('type', 'text');
  inNomeVar.setAttribute('placeholder', 'Nome (ex.: Triagem, Critério)');
  const inValVar = criarElemento('input', 'ath-folha-var-input');
  inValVar.setAttribute('type', 'text');
  inValVar.setAttribute('placeholder', 'Valor (ex.: Incluído, Excluído)');
  const inOpsVar = criarElemento('input', 'ath-folha-var-input');
  inOpsVar.setAttribute('type', 'text');
  inOpsVar.setAttribute('placeholder', 'Opções (ex.: Incluído, Excluído, Talvez)');

  const escopoBox = criarElemento('div', 'ath-folha-var-escopo-box');
  const escopoLbl = criarElemento('label', 'ath-folha-var-escopo-lbl');
  escopoLbl.textContent = 'Aplicar em';
  const selEscopo = criarElemento('select', 'ath-folha-var-input ath-folha-var-escopo');
  selEscopo.setAttribute('aria-label', 'Aplicar variável em');
  const opcoesEscopo = [
    ['artigo', 'Somente este artigo'],
    ['pasta_atual', 'Todos os artigos desta pasta'],
    ['pastas', 'Escolher pastas...'],
    ['todas', 'Todos os artigos da biblioteca']
  ];
  for (const [valOp, txtOp] of opcoesEscopo) {
    const opt = criarElemento('option');
    opt.value = valOp;
    opt.textContent = txtOp;
    selEscopo.appendChild(opt);
  }
  const pastasBox = criarElemento('div', 'ath-folha-var-pastas');
  pastasBox.style.display = 'none';
  const pastasChecks = [];

  const renderizarPastasEscopo = () => {
    limparFilhosElemento(pastasBox);
    pastasChecks.length = 0;
    const pastas = typeof obterPastasFn === 'function' ? (obterPastasFn() || []) : [];
    if (!pastas.length) {
      const semPastas = criarElemento('span', 'ath-folha-var-pastas-vazio');
      semPastas.textContent = 'Nenhuma pasta disponível.';
      pastasBox.appendChild(semPastas);
      return;
    }
    for (const p of pastas) {
      const item = criarElemento('label', 'ath-folha-var-pasta-item');
      item.style.paddingLeft = `${6 + (p.nivel || 0) * 10}px`;
      const cb = criarElemento('input');
      cb.setAttribute('type', 'checkbox');
      cb.value = String(p.id || '');
      if (pastaAtualId && pastaAtualId !== 'todas' && String(p.id) === String(pastaAtualId)) {
        cb.checked = true;
      }
      const txt = criarElemento('span', 'ath-folha-var-pasta-nome');
      txt.textContent = p.nome || 'Pasta';
      const qtd = criarElemento('small', 'ath-folha-var-pasta-qtd');
      qtd.textContent = String(p.count ?? '');
      item.appendChild(cb);
      item.appendChild(txt);
      if (p.count !== undefined) item.appendChild(qtd);
      pastasBox.appendChild(item);
      pastasChecks.push(cb);
    }
  };

  selEscopo.addEventListener('change', () => {
    if (selEscopo.value === 'pastas') {
      renderizarPastasEscopo();
      pastasBox.style.display = '';
    } else {
      pastasBox.style.display = 'none';
    }
  });
  escopoBox.appendChild(escopoLbl);
  escopoBox.appendChild(selEscopo);
  escopoBox.appendChild(pastasBox);

  const btnCriarVar = criarElemento('button', 'ath-btn ath-btn-sm ath-btn-primary ath-folha-var-btn-add');
  btnCriarVar.setAttribute('type', 'button');
  btnCriarVar.textContent = '+ Salvar variável';

  const lerEscopoSelecionado = () => {
    const escopo = selEscopo.value || 'artigo';
    const pastaIds = escopo === 'pastas'
      ? pastasChecks.filter(cb => cb.checked).map(cb => cb.value).filter(Boolean)
      : (escopo === 'pasta_atual' && pastaAtualId && pastaAtualId !== 'todas' ? [String(pastaAtualId)] : []);
    return { escopo, pastaIds };
  };

  const notificarVar = (meta = null) => {
    if (typeof onAtualizarVariaveis === 'function') onAtualizarVariaveis(ref, meta || { escopo: 'artigo' });
    if (meta?.escopo && meta.escopo !== 'artigo') renderizarListaVariaveis();
    atualizarPaginacaoUI();
  };

  for (const preset of PRESETS_VARIAVEIS_REFERENCIA.slice(0, 3)) {
    const bPreset = criarElemento('button', 'ath-folha-var-preset-btn');
    bPreset.setAttribute('type', 'button');
    bPreset.textContent = `+ ${preset.nome.split(' (')[0]}`;
    bPreset.addEventListener('click', (ev) => {
      if (ev?.stopPropagation) ev.stopPropagation();
      registrarVariavelNoCatalogo(preset, [ref]);
      renderizarListaVariaveis();
      atualizarPaginacaoUI();
    });
    presetsRow.appendChild(bPreset);
  }
  varAddBox.appendChild(presetsRow);
  varAddBox.appendChild(inNomeVar);
  varAddBox.appendChild(inValVar);
  varAddBox.appendChild(inOpsVar);
  varAddBox.appendChild(escopoBox);
  varAddBox.appendChild(btnCriarVar);
  pagVars.appendChild(varAddBox);

  const listaCatalogo = () => {
    const base = typeof obterCatalogoVariaveisFn === 'function' ? obterCatalogoVariaveisFn() : obterCatalogoVariaveis([ref]);
    const porId = new Map();
    for (const v of base) {
      if (v?.id) porId.set(v.id, { ...v, opcoes: [...(v.opcoes || [])] });
    }
    const doRef = normalizarMapaVariaveis(ref?.variaveisPersonalizadas);
    for (const [nome, valor] of Object.entries(doRef)) {
      const id = slugVariavel(nome);
      if (!id) continue;
      const vals = Array.isArray(valor) ? valor : [valor];
      if (!porId.has(id)) {
        porId.set(id, { id, nome, tipo: vals.length ? 'selecao' : 'texto', opcoes: [...vals] });
      } else {
        const def = porId.get(id);
        for (const v of vals) {
          if (!def.opcoes.some(o => o.toLocaleLowerCase('pt-BR') === v.toLocaleLowerCase('pt-BR'))) def.opcoes.push(v);
        }
      }
    }
    return [...porId.values()];
  };

  const valorAtualDaVar = (nomeVar) => {
    const mapa = normalizarMapaVariaveis(ref?.variaveisPersonalizadas);
    const idAlvo = slugVariavel(nomeVar);
    for (const [k, v] of Object.entries(mapa)) {
      if (slugVariavel(k) === idAlvo) return Array.isArray(v) ? v[0] || '' : String(v || '');
    }
    return '';
  };

  function renderizarListaVariaveis() {
    limparFilhosElemento(varListaEl);
    const itens = listaCatalogo();
    if (!itens.length) {
      const vazio = criarElemento('p', 'ath-folha-var-vazio');
      vazio.textContent = 'Nenhuma variável criada ainda. Use os botões rápidos ou adicione abaixo.';
      varListaEl.appendChild(vazio);
      return;
    }

    for (const def of itens) {
      const card = criarElemento('div', 'ath-folha-var-item');
      const topo = criarElemento('div', 'ath-folha-var-item-topo');
      const lbl = criarElemento('strong', 'ath-folha-var-nome');
      lbl.textContent = def.nome;
      topo.appendChild(lbl);

      const valorAtual = valorAtualDaVar(def.nome);
      if (valorAtual) {
        const btnLimpar = criarElemento('button', 'ath-folha-var-limpar');
        btnLimpar.setAttribute('type', 'button');
        btnLimpar.setAttribute('title', 'Limpar valor');
        btnLimpar.setAttribute('aria-label', `Limpar valor de ${def.nome}`);
        btnLimpar.innerHTML = svgIcone('fechar', 12);
        btnLimpar.addEventListener('click', (ev) => {
          if (ev?.stopPropagation) ev.stopPropagation();
          removerVariavelDoArtigo(ref, def.nome);
          renderizarListaVariaveis();
          notificarVar();
        });
        topo.appendChild(btnLimpar);
      }
      card.appendChild(topo);

      if (def.opcoes && def.opcoes.length > 0) {
        const chipsBox = criarElemento('div', 'ath-folha-var-chips');
        for (const op of def.opcoes) {
          const ativo = valorAtual && valorAtual.toLocaleLowerCase('pt-BR') === op.toLocaleLowerCase('pt-BR');
          const chip = criarElemento('button', `ath-folha-var-chip ${ativo ? 'ativo' : ''}`);
          chip.setAttribute('type', 'button');
          chip.setAttribute('aria-pressed', String(Boolean(ativo)));
          chip.textContent = op;
          chip.addEventListener('click', (ev) => {
            if (ev?.stopPropagation) ev.stopPropagation();
            const { escopo, pastaIds } = lerEscopoSelecionado();
            if (ativo) removerVariavelDoArtigo(ref, def.nome);
            else definirVariavelNoArtigo(ref, def.nome, op);
            renderizarListaVariaveis();
            notificarVar({ escopo, pastaIds, nome: def.nome, valor: ativo ? '' : op, remover: Boolean(ativo) });
          });
          chipsBox.appendChild(chip);
        }
        card.appendChild(chipsBox);
      } else {
        const inputLivre = criarElemento('input', 'ath-folha-var-input-val');
        inputLivre.setAttribute('type', 'text');
        inputLivre.setAttribute('placeholder', 'Digite um valor...');
        inputLivre.value = valorAtual;
        const salvarLivre = () => {
          const novo = String(inputLivre.value || '').trim();
          if (novo === valorAtual) return;
          if (!novo) removerVariavelDoArtigo(ref, def.nome);
          else definirVariavelNoArtigo(ref, def.nome, novo);
          renderizarListaVariaveis();
          notificarVar();
        };
        inputLivre.addEventListener('change', salvarLivre);
        inputLivre.addEventListener('blur', salvarLivre);
        card.appendChild(inputLivre);
      }
      varListaEl.appendChild(card);
    }
  }

  btnCriarVar.addEventListener('click', (ev) => {
    if (ev?.stopPropagation) ev.stopPropagation();
    const nome = String(inNomeVar.value || '').trim();
    if (!nome) return;
    const val = String(inValVar.value || '').trim();
    const opsRaw = String(inOpsVar.value || '').trim();
    const opcoes = opsRaw ? opsRaw.split(/[,\n;]+/).map(s => s.trim()).filter(Boolean) : [];
    if (val && !opcoes.some(o => o.toLocaleLowerCase('pt-BR') === val.toLocaleLowerCase('pt-BR')) && opcoes.length) {
      opcoes.push(val);
    }
    const { escopo, pastaIds } = lerEscopoSelecionado();
    registrarVariavelNoCatalogo({ nome, opcoes }, [ref]);
    if (val && escopo === 'artigo') definirVariavelNoArtigo(ref, nome, val);
    inNomeVar.value = '';
    inValVar.value = '';
    inOpsVar.value = '';
    renderizarListaVariaveis();
    notificarVar({ escopo, pastaIds, nome, valor: val, opcoes });
  });

  palcoPaginas.appendChild(pagFicha);
  palcoPaginas.appendChild(pagVars);
  folha.appendChild(palcoPaginas);

  // Barra de paginação fixa na base da folha ("passar a página")
  let paginaAtualFolha = 'ficha';
  const paginacao = criarElemento('div', 'ath-folha-paginacao');
  const btnPagAnt = criarElemento('button', 'ath-folha-pag-btn ath-folha-pag-btn-ant');
  btnPagAnt.setAttribute('type', 'button');
  btnPagAnt.setAttribute('data-pag-alvo', 'ficha');
  btnPagAnt.innerHTML = `${svgIcone('chevron_esq', 11)}Ficha`;

  const indPag = criarElemento('span', 'ath-folha-pag-ind');
  const btnPagProx = criarElemento('button', 'ath-folha-pag-btn ath-folha-pag-btn-prox');
  btnPagProx.setAttribute('type', 'button');
  btnPagProx.setAttribute('data-pag-alvo', 'variaveis');

  const atualizarPaginacaoUI = () => {
    const totalVarsPreenchidas = Object.keys(normalizarMapaVariaveis(ref?.variaveisPersonalizadas)).length;
    btnPagProx.innerHTML = `Variáveis (${totalVarsPreenchidas})${svgIcone('chevron_dir', 11)}`;
    indPag.textContent = paginaAtualFolha === 'ficha' ? '1 / 2 · Ficha' : `2 / 2 · Variáveis (${totalVarsPreenchidas})`;
    btnPagAnt.setAttribute('aria-pressed', String(paginaAtualFolha === 'ficha'));
    btnPagProx.setAttribute('aria-pressed', String(paginaAtualFolha === 'variaveis'));
  };

  const irParaPagina = (alvo) => {
    paginaAtualFolha = alvo === 'variaveis' ? 'variaveis' : 'ficha';
    if (paginaAtualFolha === 'ficha') {
      pagFicha.style.display = '';
      pagVars.style.display = 'none';
      pagFicha.classList?.add('ativa');
      pagVars.classList?.remove('ativa');
    } else {
      pagFicha.style.display = 'none';
      pagVars.style.display = '';
      pagVars.classList?.add('ativa');
      pagFicha.classList?.remove('ativa');
      renderizarListaVariaveis();
    }
    atualizarPaginacaoUI();
  };

  btnPagAnt.addEventListener('click', (ev) => {
    if (ev?.stopPropagation) ev.stopPropagation();
    irParaPagina('ficha');
  });
  btnPagProx.addEventListener('click', (ev) => {
    if (ev?.stopPropagation) ev.stopPropagation();
    irParaPagina('variaveis');
  });

  atualizarPaginacaoUI();
  paginacao.appendChild(btnPagAnt);
  paginacao.appendChild(indPag);
  paginacao.appendChild(btnPagProx);
  folha.appendChild(paginacao);

  // Gerenciamento de teclado dentro da folha modal (Escape para fechar e Focus Trap no Tab)
  folha.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' || ev.keyCode === 27) {
      if (ev.stopPropagation) ev.stopPropagation();
      let pai = folha.parentNode;
      while (pai && pai.classList && !pai.classList.contains('ath-livro-3d')) {
        pai = pai.parentNode;
      }
      if (pai) fecharLivro3D(pai);
      return;
    }
    if (ev.key === 'Tab' || ev.keyCode === 9) {
      const seletores = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
      const focaveis = typeof folha.querySelectorAll === 'function'
        ? Array.from(folha.querySelectorAll(seletores)).filter(el => elementoVisivelNaFolha(el, folha))
        : [];
      if (focaveis.length > 0) {
        const primeiro = focaveis[0];
        const ultimo = focaveis[focaveis.length - 1];
        const ativo = (typeof document !== 'undefined') ? document.activeElement : null;
        if (ev.shiftKey) {
          if (ativo === primeiro || ativo === folha || ativo === h2) {
            if (ev.preventDefault) ev.preventDefault();
            try { ultimo.focus(); } catch (_) {}
          }
        } else {
          if (ativo === ultimo) {
            if (ev.preventDefault) ev.preventDefault();
            try { primeiro.focus(); } catch (_) {}
          }
        }
      }
    }
  });

  return folha;
}
