// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Painel de Integração com Zotero e Biblioteca de Leitura.
 * Pesquisa em tempo real, filtros avançados (tipo, período, ordenação),
 * inserção de citações e fichamento/resumos pessoais.
 */

import { lerConta, gravarConta } from '../core/athenes_conta.js';
import { gravarConfigZotero } from '../core/athenes_zotero_config.js';
import { ZoteroClient } from '../core/athenes_zotero.js';
import * as bib from '../core/athenes_biblioteca_artigos.js';
import { svgIcone } from './athenes_icones.js';
import { ESTILOS_CITACAO, ESTILOS_CSL, eEstiloNumerico, estiloDoDocumento, destinoLinkCitacao, urlExternaDaReferencia, referenciaDoArtigo, chaveDoZoteroDe, formatarCitacaoTexto, montarCitacaoMultipla, reformatarCitacoesDoDocumento, indiceNaLista, intervaloDePaginas, validarPaginas } from '../core/athenes_citacao.js';

export function classificarTipoRef(ref) {
  if (!ref) return { id: 'outro', label: 'Outro', bg: '#F1F5F9', cor: '#475569' };
  const t = String(ref.tipo || ref.itemTypeZotero || '').toLowerCase();
  if (t.includes('artigo') || t === 'journalarticle' || t === 'article' || ref.publicacao) {
    return { id: 'artigo', label: 'Artigo', bg: '#EFF6FF', cor: '#1D4ED8' };
  }
  if (t.includes('livro') || t.includes('capitulo') || t === 'book' || t === 'booksection' || ref.editora) {
    return { id: 'livro', label: 'Livro', bg: '#ECFDF5', cor: '#047857' };
  }
  if (t.includes('tese') || t.includes('dissertacao') || t === 'thesis') {
    return { id: 'tese', label: 'Tese/Dissertação', bg: '#FAF5FF', cor: '#7E22CE' };
  }
  if (t.includes('conferencia') || t.includes('congresso') || t === 'conferencepaper') {
    return { id: 'conferencia', label: 'Conferência', bg: '#FFFBEB', cor: '#B45309' };
  }
  return { id: 'outro', label: 'Referência', bg: '#F1F5F9', cor: '#475569' };
}

const escaparAttr = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

const CHAVE_CACHE_ZOTERO = 'athenes_zotero_itens_cache';
const TTL_CACHE_ZOTERO_MS = 10 * 60 * 1000;
const LOTE_RENDER_ZOTERO = 40;
let cacheMemoriaZotero = { userId: '', salvoEm: 0, itens: [] };

function compactarRefCache(r) {
  if (!r || typeof r !== 'object') return null;
  return {
    id: r.id || r.chaveZotero || '',
    chaveZotero: r.chaveZotero || '',
    titulo: r.titulo || '',
    autores: Array.isArray(r.autores) ? r.autores : [],
    ano: r.ano || '',
    tipo: r.tipo || '',
    itemTypeZotero: r.itemTypeZotero || '',
    publicacao: r.publicacao || '',
    editora: r.editora || '',
    volume: r.volume || '',
    numero: r.numero || '',
    paginas: r.paginas || '',
    doi: r.doi || '',
    url: r.url || '',
    pdfUrl: r.pdfUrl || '',
    temPdf: Boolean(r.temPdf),
    palavrasChave: Array.isArray(r.palavrasChave) ? r.palavrasChave : [],
    resumo: typeof r.resumo === 'string' ? r.resumo.slice(0, 400) : ''
  };
}

function lerCacheZotero(userId) {
  if (!userId) return null;
  if (cacheMemoriaZotero.userId === userId && cacheMemoriaZotero.itens.length > 0) {
    return cacheMemoriaZotero;
  }
  try {
    const bruto = lerConta(CHAVE_CACHE_ZOTERO);
    if (!bruto) return null;
    const parsed = JSON.parse(bruto);
    if (parsed?.userId === userId && Array.isArray(parsed.itens) && parsed.itens.length > 0) {
      cacheMemoriaZotero = parsed;
      return parsed;
    }
  } catch (_) {}
  return null;
}

function salvarCacheZotero(userId, itens) {
  if (!userId || !Array.isArray(itens) || !itens.length) return;
  const compactos = itens.map(compactarRefCache).filter(Boolean);
  cacheMemoriaZotero = { userId, salvoEm: Date.now(), itens: compactos };
  try {
    gravarConta(CHAVE_CACHE_ZOTERO, JSON.stringify(cacheMemoriaZotero));
  } catch (_) {}
}

export class PainelZotero {
  constructor(containerEl, documento, opcoes = {}) {
    this.container = containerEl;
    this.doc = documento;
    this.client = new ZoteroClient();
    this.referenciasCache = [];
    this.itemSelecionado = null;
    this.selecionadasMultiplas = [];
    this.conectado = false;
    this._jaSincronizouZotero = false;
    this.filtroTermo = '';
    this.filtroTipo = 'todos'; // todos | artigo | livro | tese | conferencia
    this.filtroOrdenacao = 'ano_desc'; // ano_desc | ano_asc | autor_asc | titulo_asc
    this.filtroPeriodo = 'todos'; // todos | ultimos_5 | ultimos_10 | anteriores
    this.onInserirCitacao = opcoes.onInserirCitacao || (() => {});
    this.onAlterado = opcoes.onAlterado || (() => {});
    this.onInserirCitacaoLonga = opcoes.onInserirCitacaoLonga || (() => {});

    // Carrega credenciais salvas do localStorage e cache instantâneo de referências
    this.carregarCredenciais();
    const cache = lerCacheZotero(this.client.userId);
    if (cache?.itens?.length) {
      this.referenciasCache = [...cache.itens];
      this.conectado = true;
      this._cacheSalvoEm = cache.salvoEm || 0;
    } else {
      this._cacheSalvoEm = 0;
    }
    this._timerBusca = null;
    this.renderizar();
  }

  carregarCredenciais() {
    try {
      const salvo = lerConta('athenes_zotero_cfg');
      if (salvo) {
        const cfg = JSON.parse(salvo);
        this.client.userId = cfg.userId || '';
        this.client.apiKey = cfg.apiKey || '';
        this.client.isGroup = Boolean(cfg.isGroup);
      }
    } catch (_) {}
  }

  salvarCredenciais() {
    gravarConfigZotero({ userId: this.client.userId, apiKey: this.client.apiKey, isGroup: this.client.isGroup });
  }

  setDocumento(doc) {
    this.doc = doc;
    this.renderizar();
  }

  mesclarReferenciasLocais() {
    const refsMap = new Map();
    const porZotero = new Map();
    const porDoi = new Map();
    const porAssinatura = new Map();
    const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
    const enriquecer = (existente, novo) => {
      if (!existente || !novo) return;
      if (!existente.doi && novo.doi) existente.doi = novo.doi;
      if (!existente.url && novo.url) existente.url = novo.url;
      if (!existente.chaveZotero && chaveDoZoteroDe(novo)) existente.chaveZotero = chaveDoZoteroDe(novo);
    };
    const adicionar = (r) => {
      if (!r) return;
      const zKey = chaveDoZoteroDe(r);
      const chave = String(r.id || zKey || '').trim();
      if (!chave) return;
      const doiNorm = norm(r.doi || r.DOI || r.camposZotero?.DOI)
        .replace(/^https?:\/\/(?:dx\.)?doi\.org\//, '')
        .replace(/^doi:\s*/, '');
      const titNorm = norm(r.titulo);
      const assinatura = titNorm ? `${titNorm}|${String(r.ano || '').trim()}` : '';

      const jaExiste = refsMap.get(chave)
        || (zKey && porZotero.get(zKey))
        || (doiNorm && porDoi.get(doiNorm))
        || (assinatura && porAssinatura.get(assinatura));
      if (jaExiste) {
        enriquecer(jaExiste, r);
        return;
      }

      refsMap.set(chave, r);
      if (zKey) porZotero.set(zKey, r);
      if (doiNorm) porDoi.set(doiNorm, r);
      if (assinatura) porAssinatura.set(assinatura, r);
    };
    (this.doc?.referencias || []).forEach(adicionar);
    // Cada artigo é convertido sozinho: um registro estranho não pode esconder a biblioteca inteira
    for (const a of (bib.obterArtigos() || [])) {
      try {
        adicionar(referenciaDoArtigo(a));
      } catch (e) { console.warn('[Athenes] artigo ignorado na lista de citação:', e.message); }
    }
    // Preserva itens já carregados do Zotero ou importados via BibTeX
    (this.referenciasCache || []).forEach(adicionar);
    this.referenciasCache = Array.from(refsMap.values());
  }

  renderizar() {
    if (!this.container) return;
    this.container.innerHTML = '';
    this.mesclarReferenciasLocais();

    const root = document.createElement('div');
    root.className = 'ath-zotero-painel';
    root.style.display = 'flex';
    root.style.flexDirection = 'column';
    root.style.flex = '1 1 auto'; root.style.minHeight = '0'; // a janela acompanha o conteúdo (até 85% da tela)
    root.style.boxSizing = 'border-box';
    root.style.padding = '12px 16px';
    root.style.overflowY = 'hidden';
    root.style.gap = '8px';

    // Calcula contagens para as badges das abas
    const est = estiloDoDocumento(this.doc);
    const totalRef = this.referenciasCache.length;
    let nArt = 0;
    let nLiv = 0;
    let nTese = 0;
    let nConf = 0;
    let nEstudo = 0;
    for (const r of this.referenciasCache) {
      const cat = classificarTipoRef(r).id;
      if (cat === 'artigo') nArt++;
      else if (cat === 'livro') nLiv++;
      else if (cat === 'tese') nTese++;
      else if (cat === 'conferencia') nConf++;
      if (r.fichamento || r.temPdf || r.pdfUrl || r.citacoesMarcadas?.length) nEstudo++;
    }

    root.innerHTML = `
      <!-- Topo: Status Zotero + Botão Importar BibTeX -->
      <div class="ath-zotero-status-box" style="display:flex; justify-content:space-between; align-items:center; padding:6px 10px; background:#F8FAFC; border:1px solid #E2E8F0; border-radius:8px;">
        <div class="ath-zotero-status-indicador" style="display:flex; align-items:center; gap:8px;">
          <span class="ath-status-dot ${this.conectado ? 'conectado' : ''}" style="width:8px; height:8px; border-radius:50%; background:${this.conectado ? '#10B981' : '#94A3B8'}; display:inline-block;"></span>
          <span style="font-size:11.5px; font-weight:700; color:#334155;">${this.conectado ? 'Zotero Conectado' : 'Zotero Offline / Local'}</span>
        </div>
        <div style="display:flex; align-items:center; gap:6px;">
          <label class="glx-btn glx-btn-xs glx-btn-soft" style="cursor:pointer; display:inline-flex; align-items:center; gap:4px; font-size:11px;" title="Importar arquivo .bib exportado do Zotero ou Mendeley">
            ${svgIcone('mais', 11)} Importar BibTeX
            <input type="file" accept=".bib,.txt" id="athInputBibtex" style="display:none;">
          </label>
          <button type="button" class="ath-btn ath-btn-sm" id="athBtnSyncZoteroRapido" title="Atualizar lista do Zotero agora" style="width:28px; height:28px; padding:0; display:grid; place-items:center;">
            ${svgIcone('sincronizar', 13)}
          </button>
          <button type="button" class="ath-btn ath-btn-sm" id="athBtnCfgZotero" title="Configurar Conexão Zotero" style="width:28px; height:28px; padding:0; display:grid; place-items:center;">
            ${svgIcone('config', 13)}
          </button>
        </div>
      </div>

      <!-- Estilo de citação no texto -->
      <div id="athZoteroEstilo" style="display:flex; flex-wrap:wrap; align-items:center; gap:8px; padding:6px 10px; background:#F8FAFC; border:1px solid #E2E8F0; border-radius:8px; font-size:11.5px; color:#334155;">
        <label style="display:flex; align-items:center; gap:6px; font-weight:700;">Estilo
          <select id="athCitEstilo" class="glx-select" style="height:26px; font-size:11px;" title="Estilo da citação no texto">
            ${ESTILOS_CITACAO.map(e => `<option value="${e.id}" ${est.estilo === e.id ? 'selected' : ''}>${e.rotulo}</option>`).join('')}
          </select>
        </label>
        <label id="athCitCslBox" style="display:${est.estilo === 'zotero' ? 'flex' : 'none'}; align-items:center; gap:6px; font-weight:700;" title="Estilo CSL pedido ao Zotero (precisa da conexão com a sua conta)">CSL
          <select id="athCitCsl" class="glx-select" style="height:26px; font-size:11px;">
            ${ESTILOS_CSL.map(e => `<option value="${e.id}" ${est.csl === e.id ? 'selected' : ''}>${e.rotulo}</option>`).join('')}
          </select>
        </label>
        <label style="display:flex; align-items:center; gap:4px; cursor:pointer;" title="A citação vira um link clicável no editor, no PDF e no Word">
          <input type="checkbox" id="athCitLinkar" ${est.linkar ? 'checked' : ''}> Linkar citação
        </label>
        <label id="athCitDestinoBox" style="display:${est.linkar ? 'flex' : 'none'}; align-items:center; gap:5px; font-weight:700;" title="Para onde a citação aponta ao clicar (ou no PDF/Word)">Destino
          <select id="athCitDestinoLink" class="glx-select" style="height:26px; font-size:11px;">
            <option value="externo" ${destinoLinkCitacao(this.doc) === 'externo' ? 'selected' : ''}>DOI / Link da obra</option>
            <option value="referencia" ${destinoLinkCitacao(this.doc) === 'referencia' ? 'selected' : ''}>Lista de referências</option>
          </select>
        </label>
      </div>

      <!-- Duas colunas: obras à esquerda; resumo, fichamento e citação longa à direita (uma só em tela estreita) -->
      <div class="ath-zotero-colunas">
      <div class="ath-zotero-col-esq">
      <!-- Barra de Pesquisa Rápida -->
      <div style="position:relative; width:100%; box-sizing:border-box;">
        <input type="text" class="ath-input" id="athZoteroBusca" value="${this.filtroTermo}" placeholder="Pesquisar referências (autor, título, ano, resumo)..." style="width:100%; box-sizing:border-box; padding-right:34px; height:32px; font-size:12px;">
        ${this.filtroTermo ? `<button type="button" id="athZoteroLimparBusca" style="position:absolute; right:3px; top:50%; transform:translateY(-50%); border:none; background:transparent; cursor:pointer; width:28px; height:28px; padding:0; display:inline-grid; place-items:center; color:var(--pen-ink-soft);" title="Limpar busca" aria-label="Limpar busca">${svgIcone('fechar', 12)}</button>` : ''}
      </div>

      <!-- Filtros por Categoria / Tipo de Obra (Abas / Pills) -->
      <div style="display:flex; gap:4px; overflow-x:auto; padding-bottom:2px;" id="athZoteroTabsTipo">
        <button type="button" class="glx-btn glx-btn-xs ${this.filtroTipo === 'todos' ? 'glx-btn-primary' : 'glx-btn-soft'}" data-tipo="todos" style="border-radius:12px; font-size:11px; white-space:nowrap; padding:2px 8px;">
          Todos (${totalRef})
        </button>
        <button type="button" class="glx-btn glx-btn-xs ${this.filtroTipo === 'artigo' ? 'glx-btn-primary' : 'glx-btn-soft'}" data-tipo="artigo" style="border-radius:12px; font-size:11px; white-space:nowrap; padding:2px 8px;">
          Artigos (${nArt})
        </button>
        <button type="button" class="glx-btn glx-btn-xs ${this.filtroTipo === 'livro' ? 'glx-btn-primary' : 'glx-btn-soft'}" data-tipo="livro" style="border-radius:12px; font-size:11px; white-space:nowrap; padding:2px 8px;">
          Livros (${nLiv})
        </button>
        <button type="button" class="glx-btn glx-btn-xs ${this.filtroTipo === 'tese' ? 'glx-btn-primary' : 'glx-btn-soft'}" data-tipo="tese" style="border-radius:12px; font-size:11px; white-space:nowrap; padding:2px 8px;">
          Teses (${nTese})
        </button>
        <button type="button" class="glx-btn glx-btn-xs ${this.filtroTipo === 'conferencia' ? 'glx-btn-primary' : 'glx-btn-soft'}" data-tipo="conferencia" style="border-radius:12px; font-size:11px; white-space:nowrap; padding:2px 8px;">
          Conferências (${nConf})
        </button>
        <button type="button" class="glx-btn glx-btn-xs ${this.filtroTipo === 'fichados' ? 'glx-btn-primary' : 'glx-btn-soft'}" data-tipo="fichados" style="border-radius:12px; font-size:11px; white-space:nowrap; padding:2px 8px;">
          Fichados / PDF (${nEstudo})
        </button>
      </div>

      <!-- Barra Secundária: Ordenação e Período -->
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:4px 0;">
        <div style="display:flex; gap:6px; align-items:center;">
          <select id="athZoteroOrdem" class="glx-select" style="height:26px; font-size:11px; padding:0 18px 0 6px;" title="Critério de ordenação da lista">
            <option value="ano_desc" ${this.filtroOrdenacao === 'ano_desc' ? 'selected' : ''}>Mais Recentes (Ano ↓)</option>
            <option value="ano_asc" ${this.filtroOrdenacao === 'ano_asc' ? 'selected' : ''}>Mais Antigos (Ano ↑)</option>
            <option value="autor_asc" ${this.filtroOrdenacao === 'autor_asc' ? 'selected' : ''}>Autor (A → Z)</option>
            <option value="titulo_asc" ${this.filtroOrdenacao === 'titulo_asc' ? 'selected' : ''}>Título (A → Z)</option>
          </select>

          <select id="athZoteroPeriodo" class="glx-select" style="height:26px; font-size:11px; padding:0 18px 0 6px;" title="Filtrar por período de publicação">
            <option value="todos" ${this.filtroPeriodo === 'todos' ? 'selected' : ''}>Todos os anos</option>
            <option value="ultimos_5" ${this.filtroPeriodo === 'ultimos_5' ? 'selected' : ''}>Últimos 5 anos (2021+)</option>
            <option value="ultimos_10" ${this.filtroPeriodo === 'ultimos_10' ? 'selected' : ''}>Últimos 10 anos (2016+)</option>
            <option value="anteriores" ${this.filtroPeriodo === 'anteriores' ? 'selected' : ''}>Anteriores a 2016</option>
          </select>
        </div>
        <span id="athZoteroContador" style="font-size:11px; color:var(--pen-ink-soft); font-weight:600; white-space:nowrap;"></span>
      </div>

      <!-- Barra de Citação Múltipla (aparece ao marcar 1+ obras) -->
      <div id="athZoteroBarraMultipla" style="display:none; flex-direction:column; gap:6px; padding:8px 10px; background:#EEF4FA; border:1px solid #B8CDE4; border-radius:9px;"></div>

      <!-- Lista de Referências Filtradas e Ordenadas -->
      <div class="ath-zotero-lista" id="athZoteroLista" style="display:flex; flex-direction:column; gap:8px;">
        <!-- Itens da biblioteca injetados dinamicamente -->
      </div>
      </div>

      <!-- Fichamento e Notas de Leitura -->
      <div class="ath-zotero-col-dir"><div id="athZoteroDetalhesBox"><div class="ath-zotero-vazio">Escolha uma obra na lista para ver o resumo, escrever o fichamento ou montar uma citação longa.</div></div></div>
      </div>
    `;

    // Eventos de Filtro e Busca
    const btnSync = root.querySelector('#athBtnSyncZoteroRapido');
    btnSync?.addEventListener('click', () => this.sincronizarZotero({ forcar: true }));

    const btnCfg = root.querySelector('#athBtnCfgZotero');
    btnCfg?.addEventListener('click', () => this.abrirModalConfig());

    const inputBusca = root.querySelector('#athZoteroBusca');
    inputBusca?.addEventListener('input', () => {
      this.filtroTermo = inputBusca.value;
      clearTimeout(this._timerBusca);
      this._timerBusca = setTimeout(() => this.atualizarListaItens(), 120);
    });

    const btnLimparBusca = root.querySelector('#athZoteroLimparBusca');
    btnLimparBusca?.addEventListener('click', () => {
      this.filtroTermo = '';
      if (inputBusca) inputBusca.value = '';
      this.renderizar();
    });

    root.querySelectorAll('#athZoteroTabsTipo [data-tipo]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.filtroTipo = btn.dataset.tipo;
        root.querySelectorAll('#athZoteroTabsTipo [data-tipo]').forEach(b => {
          b.className = `glx-btn glx-btn-xs ${b.dataset.tipo === this.filtroTipo ? 'glx-btn-primary' : 'glx-btn-soft'}`;
        });
        this.atualizarListaItens();
      });
    });

    const selOrdem = root.querySelector('#athZoteroOrdem');
    selOrdem?.addEventListener('change', e => {
      this.filtroOrdenacao = e.target.value;
      this.atualizarListaItens();
    });

    const selPeriodo = root.querySelector('#athZoteroPeriodo');
    selPeriodo?.addEventListener('change', e => {
      this.filtroPeriodo = e.target.value;
      this.atualizarListaItens();
    });

    const guardarEstilo = () => {
      const linkar = root.querySelector('#athCitLinkar').checked;
      this.doc.estiloCitacao = {
        estilo: root.querySelector('#athCitEstilo').value,
        linkar,
        csl: root.querySelector('#athCitCsl').value,
        destinoLink: root.querySelector('#athCitDestinoLink')?.value || 'externo'
      };
      root.querySelector('#athCitCslBox').style.display = this.doc.estiloCitacao.estilo === 'zotero' ? 'flex' : 'none';
      const boxDest = root.querySelector('#athCitDestinoBox');
      if (boxDest) boxDest.style.display = linkar ? 'flex' : 'none';
      // Atualiza todas as citações do documento para o novo estilo/link global do arquivo
      reformatarCitacoesDoDocumento(this.doc, { atualizarLinks: true });
      this.onAlterado();
      this.atualizarBarraMultipla();
      this.atualizarListaItens();
    };
    ['#athCitEstilo', '#athCitCsl', '#athCitLinkar', '#athCitDestinoLink'].forEach(q => root.querySelector(q)?.addEventListener('change', guardarEstilo));
    const inputBib = root.querySelector('#athInputBibtex');
    inputBib?.addEventListener('change', e => this.processarArquivoBibtex(e.target.files[0]));

    [...root.children].forEach(c => { if (!c.classList.contains('ath-zotero-colunas')) c.style.flexShrink = '0'; }); // a área de colunas é a que rola
    this.container.appendChild(root);

    const cacheExpirado = !this._cacheSalvoEm || (Date.now() - this._cacheSalvoEm) > TTL_CACHE_ZOTERO_MS;
    this.atualizarBarraMultipla();
    this.atualizarListaItens();
    if (!this._jaSincronizouZotero && this.client.userId && this.client.apiKey && (this.referenciasCache.length === 0 || cacheExpirado)) {
      this._jaSincronizouZotero = true;
      this.sincronizarZotero();
    }
  }

  async sincronizarZotero({ forcar = false } = {}) {
    this._jaSincronizouZotero = true;
    try {
      const itens = await this.client.buscarItens();
      this.conectado = true;
      if (Array.isArray(itens) && itens.length > 0) {
        salvarCacheZotero(this.client.userId, itens);
        this._cacheSalvoEm = Date.now();
        this.referenciasCache = [...(forcar ? [] : (this.referenciasCache || [])), ...itens];
      }
      this.renderizar();
    } catch (_) {
      this.conectado = false;
      this.atualizarListaItens();
    }
  }

  processarArquivoBibtex(arquivo) {
    if (!arquivo) return;
    const reader = new FileReader();
    reader.onload = ev => {
      const conteudo = ev.target.result;
      const novos = this.client.importarBibTeX(conteudo);
      this.referenciasCache = [...this.referenciasCache, ...novos];

      for (const n of novos) {
        if (!this.doc.referencias.some(r => r.id === n.id)) {
          this.doc.referencias.push(n);
        }
      }
      this.onAlterado();
      this.renderizar();
    };
    reader.readAsText(arquivo);
  }

  obterListaFiltradaEOrdenada() {
    let lista = [...this.referenciasCache];

    // 1. Filtro por Termo de Busca
    const q = (this.filtroTermo || '').toLowerCase().trim();
    if (q) {
      lista = lista.filter(r => {
        const autores = (r.autores || []).map(a => `${a.sobrenome} ${a.prenome || ''}`).join(' ');
        const tags = (r.palavrasChave || []).join(' ');
        const textoComp = `${r.titulo || ''} ${r.ano || ''} ${autores} ${tags} ${r.publicacao || ''} ${r.editora || ''} ${r.resumo || ''}`.toLowerCase();
        return textoComp.includes(q);
      });
    }

    // 2. Filtro por Categoria / Tipo
    if (this.filtroTipo === 'fichados') {
      lista = lista.filter(r => r.fichamento || r.temPdf || r.pdfUrl || r.citacoesMarcadas?.length);
    } else if (this.filtroTipo !== 'todos') {
      lista = lista.filter(r => classificarTipoRef(r).id === this.filtroTipo);
    }

    // 3. Filtro por Período
    const anoAtual = new Date().getFullYear();
    if (this.filtroPeriodo === 'ultimos_5') {
      lista = lista.filter(r => {
        const ano = parseInt(r.ano, 10);
        return !isNaN(ano) && ano >= (anoAtual - 5);
      });
    } else if (this.filtroPeriodo === 'ultimos_10') {
      lista = lista.filter(r => {
        const ano = parseInt(r.ano, 10);
        return !isNaN(ano) && ano >= (anoAtual - 10);
      });
    } else if (this.filtroPeriodo === 'anteriores') {
      lista = lista.filter(r => {
        const ano = parseInt(r.ano, 10);
        return !isNaN(ano) && ano < (anoAtual - 10);
      });
    }

    // 4. Ordenação
    lista.sort((a, b) => {
      if (this.filtroOrdenacao === 'ano_desc') {
        const anoA = parseInt(a.ano, 10) || 0;
        const anoB = parseInt(b.ano, 10) || 0;
        return anoB - anoA;
      }
      if (this.filtroOrdenacao === 'ano_asc') {
        const anoA = parseInt(a.ano, 10) || 9999;
        const anoB = parseInt(b.ano, 10) || 9999;
        return anoA - anoB;
      }
      if (this.filtroOrdenacao === 'autor_asc') {
        const sobA = (a.autores?.[0]?.sobrenome || '').toLowerCase();
        const sobB = (b.autores?.[0]?.sobrenome || '').toLowerCase();
        return sobA.localeCompare(sobB, 'pt-BR');
      }
      if (this.filtroOrdenacao === 'titulo_asc') {
        return (a.titulo || '').localeCompare(b.titulo || '', 'pt-BR');
      }
      return 0;
    });

    return lista;
  }

  atualizarListaItens() {
    const listaEl = this.container.querySelector('#athZoteroLista');
    const contadorEl = this.container.querySelector('#athZoteroContador');
    if (!listaEl) return;

    const lista = this.obterListaFiltradaEOrdenada();
    listaEl.innerHTML = '';

    if (contadorEl) {
      contadorEl.textContent = `Exibindo ${lista.length} de ${this.referenciasCache.length}`;
    }

    if (lista.length === 0) {
      listaEl.innerHTML = `
        <div style="padding:28px 12px; text-align:center; color:var(--pen-ink-soft); font-size:12px; background:#F8FAFC; border:1px dashed #CBD5E1; border-radius:8px;">
          Nenhuma referência encontrada com os filtros selecionados.<br>
          <small style="color:var(--pen-ink-soft);">Tente mudar os filtros de tipo/ano ou importar novas referências.</small>
        </div>
      `;
      return;
    }

    const idDeRef = (r) => String(r?.id || chaveDoZoteroDe(r) || '');
    const estaMarcada = (r) => {
      const rid = idDeRef(r);
      return Boolean(rid && this.selecionadasMultiplas.some(x => idDeRef(x) === rid));
    };
    const criarCardRef = (ref) => {
      const marcada = estaMarcada(ref);
      const card = document.createElement('div');
      card.className = `ath-ref-card ${this.itemSelecionado?.id === ref.id ? 'selecionado' : ''}${marcada ? ' selecionada-multipla' : ''}`;
      card.style.position = 'relative';
      card.style.transition = 'all 0.15s ease';
      if (marcada) {
        card.style.borderColor = '#314F79';
        card.style.background = '#F4F8FC';
      }

      const cat = classificarTipoRef(ref);
      const botoesCitar = this.botoesDeCitacao(ref);
      const autoresTxt = (ref.autores || []).map(a => a.sobrenome).slice(0, 3).join(', ') + ((ref.autores?.length || 0) > 3 ? ' et al.' : '');

      card.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; margin-bottom:4px;">
          <label style="display:inline-flex; align-items:center; gap:6px; cursor:pointer;" title="Marcar para citar várias obras juntas">
            <input type="checkbox" class="ath-ref-check" ${marcada ? 'checked' : ''} style="width:14px; height:14px; accent-color:#314F79; cursor:pointer; margin:0;">
            <span style="font-size:11px; font-weight:800; text-transform:uppercase; background:${cat.bg}; color:${cat.cor}; padding:2px 6px; border-radius:4px; letter-spacing:0.04em;">
              ${cat.label}
            </span>
          </label>
          <span style="font-size:11px; font-weight:800; color:#314F79;">${ref.ano || 's.d.'}</span>
        </div>
        <div class="ath-ref-card-titulo" style="font-size:12.5px; font-weight:700; color:#0F172A; line-height:1.35; margin-bottom:4px;">${ref.titulo}</div>
        <div class="ath-ref-card-autores" style="font-size:11.5px; color:#475569; margin-bottom:6px;">${autoresTxt || 'Autoria não informada'}</div>
        <div class="ath-ref-card-meta" style="display:flex; justify-content:space-between; align-items:center; border-top:1px solid #F1F5F9; padding-top:6px; margin-top:4px; gap:8px;">
          <span style="font-size:11px; color:var(--pen-ink-soft); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:240px;" title="${ref.publicacao || ref.editora || ''}">
            ${ref.publicacao || ref.editora || 'Biblioteca Geral'}
          </span>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-top:6px;">
          <label style="display:flex; align-items:center; gap:4px; font-size:11px; color:#475569; font-weight:700;" title="${escaparAttr(this.dicaPagina(ref))}">Pág.
            <input type="text" class="ath-cit-pag" value="${escaparAttr(this.paginas[ref.id] || '')}" placeholder="${escaparAttr(intervaloDePaginas(ref)?.texto || '—')}" style="width:64px; height:26px; font-size:11px; padding:0 6px; border:1px solid #CBD5E1; border-radius:6px;">
            <small class="ath-cit-pag-dica" style="font-weight:600; color:var(--pen-ink-soft);">${escaparAttr(this.dicaCurta(ref))}</small>
          </label>
          <div class="ath-cit-botoes" style="display:flex; gap:4px; align-items:center; flex-wrap:wrap; width:100%; margin-top:6px;">${botoesCitar}</div>
        </div>
      `;

      const campoPag = card.querySelector('.ath-cit-pag');
      campoPag.addEventListener('input', () => {
        this.paginas[ref.id] = campoPag.value;
        const v = validarPaginas(campoPag.value, intervaloDePaginas(ref));
        campoPag.style.borderColor = v.ok ? '#CBD5E1' : '#DC2626';
        card.querySelector('.ath-cit-pag-dica').textContent = v.ok ? this.dicaCurta(ref) : v.mensagem;
        card.querySelector('.ath-cit-pag-dica').style.color = v.ok ? 'var(--pen-ink-soft)' : 'var(--pen-danger)';
        card.querySelector('.ath-cit-botoes').innerHTML = this.botoesDeCitacao(ref);
      });

      const chkMulti = card.querySelector('.ath-ref-check');
      chkMulti?.addEventListener('click', ev => ev.stopPropagation());
      chkMulti?.addEventListener('change', () => {
        const rid = idDeRef(ref);
        if (chkMulti.checked) {
          if (!this.selecionadasMultiplas.some(x => idDeRef(x) === rid)) this.selecionadasMultiplas.push(ref);
          card.classList.add('selecionada-multipla');
          card.style.borderColor = '#314F79';
          card.style.background = '#F4F8FC';
        } else {
          this.selecionadasMultiplas = this.selecionadasMultiplas.filter(x => idDeRef(x) !== rid);
          card.classList.remove('selecionada-multipla');
          card.style.borderColor = '';
          card.style.background = '';
        }
        this.atualizarBarraMultipla();
      });

      card.addEventListener('click', ev => {
        if (ev.target.closest('.ath-cit-pag') || ev.target.closest('.ath-ref-check') || ev.target.closest('label:has(.ath-ref-check)')) { ev.stopPropagation(); return; }
        if (ev.target.closest('.ath-btn-longa')) {
          ev.stopPropagation();
          ev.preventDefault();
          this.selecionarItem(ref);
          const longaBox = this.container.querySelector('#athZoteroLongaBox');
          if (longaBox) {
            const scroller = this.container.closest?.('.rm-col-dir') || this.container;
            if (scroller) {
              const sRect = scroller.getBoundingClientRect();
              const bRect = longaBox.getBoundingClientRect();
              const delta = bRect.top - sRect.top - 12;
              if (Math.abs(delta) > 1) scroller.scrollBy({ top: delta, behavior: 'smooth' });
            }
          }
          return;
        }
        const btnCitar = ev.target.closest('.ath-btn-citar');
        if (btnCitar) {
          ev.stopPropagation();
          const formato = btnCitar.dataset.formato || 'parentese';
          this.inserirCitacaoNoDocumento(ref, formato);
          return;
        }
        this.selecionarItem(ref);
      });
      return card;
    };

    let renderizados = 0;
    let btnMais = null;
    const renderizarProximoLote = () => {
      if (btnMais) { btnMais.remove(); btnMais = null; }
      const fim = Math.min(renderizados + LOTE_RENDER_ZOTERO, lista.length);
      const frag = document.createDocumentFragment();
      for (let i = renderizados; i < fim; i++) frag.appendChild(criarCardRef(lista[i]));
      renderizados = fim;
      listaEl.appendChild(frag);
      if (renderizados < lista.length) {
        btnMais = document.createElement('button');
        btnMais.type = 'button';
        btnMais.className = 'glx-btn glx-btn-soft';
        btnMais.style.cssText = 'width:100%; padding:8px; font-size:11.5px; margin-top:4px;';
        btnMais.textContent = `Carregar mais referências (restam ${lista.length - renderizados})`;
        btnMais.addEventListener('click', renderizarProximoLote);
        listaEl.appendChild(btnMais);
      }
    };

    renderizarProximoLote();

    if (listaEl._onScrollLote) {
      listaEl.removeEventListener('scroll', listaEl._onScrollLote);
      listaEl._onScrollLote = null;
    }
    if (renderizados < lista.length) {
      listaEl._onScrollLote = () => {
        if (renderizados >= lista.length) return;
        if (listaEl.scrollTop + listaEl.clientHeight >= listaEl.scrollHeight - 240) {
          renderizarProximoLote();
        }
      };
      listaEl.addEventListener('scroll', listaEl._onScrollLote, { passive: true });
    }
  }

  get paginas() { return (this._paginas ||= {}); }

  /** Página digitada para a obra, já conferida contra o intervalo dela ({ ok, valor, mensagem }). */
  paginaDaObra(ref) { return validarPaginas(this.paginas[ref.id], intervaloDePaginas(ref)); }

  dicaCurta(ref) {
    const iv = intervaloDePaginas(ref);
    return iv ? `${iv.origem === 'pdf' ? 'PDF: ' : 'disp.: '}${iv.texto}` : '';
  }

  dicaPagina(ref) {
    const iv = intervaloDePaginas(ref);
    if (!iv) return 'Página ou intervalo (opcional), ex.: 15 ou 15-17';
    return iv.origem === 'pdf'
      ? `Opcional. O PDF vinculado tem ${iv.texto} página(s); informe a página da publicação, se souber.`
      : `Opcional. Páginas da publicação: ${iv.texto}.`;
  }

  /** Botões de inserir, com o texto exato que será colocado no documento (conforme estilo e página). */
  botoesDeCitacao(ref) {
    const est = estiloDoDocumento(this.doc);
    const pag = this.paginaDaObra(ref);
    const base = { estilo: est.estilo, pagina: pag.ok ? pag.valor : '', indice: indiceNaLista(this.doc, ref) };
    const rotulo = (formato) => escaparAttr(est.estilo === 'zotero' ? (formato === 'narrativa' ? 'Narrativa' : 'Citar') : formatarCitacaoTexto(ref, { ...base, formato }));
    const lim = pag.ok ? '' : ' disabled';
    const botao = (formato, classe, extra) => `<button type="button" class="glx-btn glx-btn-xs ${classe} ath-btn-citar" data-formato="${formato}"${lim} style="padding:2px 8px; font-weight:700; border-radius:6px; font-size:11px; ${pag.ok ? '' : 'opacity:.45; cursor:not-allowed;'}${extra}" title="${pag.ok ? 'Inserir no texto: ' + rotulo(formato) : escaparAttr(pag.mensagem)}">${rotulo(formato)}</button>`;
    const unico = eEstiloNumerico(est.estilo) || est.estilo === 'zotero';
    const longa = `<button type="button" class="glx-btn glx-btn-xs glx-btn-soft ath-btn-longa" style="padding:2px 8px; font-weight:700; border-radius:6px; font-size:11px; border:1px solid #CBD5E1;" title="Citação direta longa (mais de 3 linhas): bloco recuado com a referência">Longa</button>`;
    return botao('parentese', 'glx-btn-primary', '') + (unico ? '' : botao('narrativa', 'glx-btn-soft', 'border:1px solid #CBD5E1;')) + longa;
  }

  /** Texto da citação no estilo do documento; no modo Zotero pede ao serviço e, sem resposta, cai no ABNT local. */
  async textoDaCitacao(ref, pagina, formato = 'parentese') {
    const est = estiloDoDocumento(this.doc);
    const base = { estilo: est.estilo, pagina, formato, indice: indiceNaLista(this.doc, ref) };
    if (est.estilo === 'zotero') {
      const t = await this.client.obterCitacaoFormatada(chaveDoZoteroDe(ref), est.csl);
      if (t) return pagina ? t.replace(/\)$/, `, p. ${pagina})`) : t;
      base.estilo = 'abnt';
    }
    return formatarCitacaoTexto(ref, base);
  }

  selecionarItem(ref) {
    this.itemSelecionado = ref;
    this.atualizarListaItens();

    const detalhesBox = this.container.querySelector('#athZoteroDetalhesBox');
    if (!detalhesBox) return;

    // Busca nota de leitura / fichamento pessoal do documento
    let nota = this.doc.notasLeitura?.find(n => n.referenciaId === ref.id);
    if (!nota) {
      nota = { referenciaId: ref.id, texto: '', tags: [] };
      if (!this.doc.notasLeitura) this.doc.notasLeitura = [];
      this.doc.notasLeitura.push(nota);
    }

    detalhesBox.innerHTML = `
      <div class="ath-leitura-detalhes" style="margin-top:10px; padding-top:10px; border-top:1px dashed #CBD5E1;">
        <strong style="display:block; font-size:11.5px; margin-bottom:4px; color:#314F79;">Resumo Oficial da Obra:</strong>
        <div class="ath-leitura-resumo-box" style="font-size:11.5px; line-height:1.4; max-height:80px; overflow-y:auto; background:#F8FAFC; border:1px solid #E2E8F0; padding:8px; border-radius:6px; color:#334155;">
          ${ref.resumo || 'Nenhum resumo informado pelo registro.'}
        </div>

        <div class="ath-leitura-fichamento-label" style="font-size:11.5px; font-weight:700; margin-top:8px; color:#1E293B;">Meu Fichamento / Notas Pessoais:</div>
        <textarea class="ath-leitura-fichamento-input" id="athFichamentoTxt" placeholder="Escreva aqui suas sínteses, citações favoritas e reflexões sobre a obra..." style="width:100%; box-sizing:border-box; height:60px; font-size:11.5px; border-radius:6px; margin-top:4px; padding:6px 8px; border:1px solid #CBD5E1;">${nota.texto || ''}</textarea>
        <span style="font-size:11px; color:var(--pen-ink-soft); display:block; margin-top:2px;">Suas notas pessoais não sobrescrevem os dados originais do Zotero.</span>
      </div>
    `;

    this.montarCitacaoLonga(detalhesBox, ref);

    const txtArea = detalhesBox.querySelector('#athFichamentoTxt');
    txtArea?.addEventListener('input', () => {
      nota.texto = txtArea.value;
      this.onAlterado();
    });
  }

  /** Seção "Citação direta longa": trecho (de um destaque do fichamento ou colado) vira bloco recuado com a referência. */
  montarCitacaoLonga(detalhesBox, ref) {
    const iv = intervaloDePaginas(ref);
    const marcadas = (ref.citacoesMarcadas || []).filter(c => c?.texto);
    const caixa = document.createElement('div');
    caixa.id = 'athZoteroLongaBox';
    caixa.style.cssText = 'margin-top:10px; padding-top:10px; border-top:1px dashed #CBD5E1;';
    caixa.innerHTML = `
      <strong style="display:block; font-size:11.5px; margin-bottom:4px; color:#314F79;">Citação direta longa (mais de 3 linhas)</strong>
      ${marcadas.length ? `<div style="font-size:11px; color:var(--pen-ink-soft); margin-bottom:4px;">Destaques marcados na leitura deste artigo (${marcadas.length}):</div>
      <div id="athLongaLista" style="max-height:170px; overflow-y:auto; display:flex; flex-direction:column; gap:6px; margin-bottom:8px;">
        ${marcadas.map((c, i) => `<div class="ath-longa-item" data-i="${i}" style="border:1px solid #E2E8F0; border-left:4px solid ${escaparAttr(c.cor || '#314F79')}; border-radius:6px; padding:6px 8px; background:#fff;">
          <div style="font-size:11px; line-height:1.35; color:#334155; display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; overflow:hidden;">${escaparAttr(c.texto)}</div>
          <div style="display:flex; align-items:center; gap:6px; margin-top:4px;">
            <span style="font-size:11px; font-weight:700; color:var(--pen-ink-soft); flex:1;">${c.paginaCitacao ? 'p. ' + escaparAttr(c.paginaCitacao) : (c.pagina ? 'PDF p. ' + escaparAttr(c.pagina) : 'sem página')}</span>
            <button type="button" class="glx-btn glx-btn-xs glx-btn-soft" data-longa-editar style="padding:1px 8px;">Editar antes</button>
            <button type="button" class="glx-btn glx-btn-xs glx-btn-primary" data-longa-inserir style="padding:1px 8px; font-weight:700;">Inserir como citação longa</button>
          </div>
        </div>`).join('')}
      </div>` : ''}
      <textarea id="athLongaTexto" placeholder="Ou cole aqui outro trecho da obra, sem aspas: entra como bloco recuado, em fonte menor, com a referência no fim." style="width:100%; box-sizing:border-box; height:70px; font-size:11.5px; border-radius:6px; padding:6px 8px; border:1px solid #CBD5E1;"></textarea>
      <div style="display:flex; align-items:center; gap:8px; margin-top:6px; flex-wrap:wrap;">
        <label style="display:flex; align-items:center; gap:4px; font-size:11px; font-weight:700; color:#475569;">Pág.
          <input type="text" id="athLongaPag" placeholder="${escaparAttr(iv?.texto || '—')}" style="width:72px; height:24px; font-size:11px; padding:0 6px; border:1px solid #CBD5E1; border-radius:6px;">
        </label>
        <small id="athLongaDica" style="font-size:11px; color:var(--pen-ink-soft); flex:1;">${escaparAttr(this.dicaPagina(ref))}</small>
        <button type="button" class="glx-btn glx-btn-xs glx-btn-primary" id="athBtnInserirLonga" style="padding:3px 10px; font-weight:700; border-radius:6px;">Inserir citação longa</button>
      </div>`;
    detalhesBox.appendChild(caixa);

    const txt = caixa.querySelector('#athLongaTexto');
    const pag = caixa.querySelector('#athLongaPag');
    const dica = caixa.querySelector('#athLongaDica');
    const btn = caixa.querySelector('#athBtnInserirLonga');
    const conferir = () => {
      const v = validarPaginas(pag.value, iv);
      pag.style.borderColor = v.ok ? '#CBD5E1' : '#DC2626';
      dica.textContent = v.ok ? this.dicaPagina(ref) : v.mensagem;
      dica.style.color = v.ok ? 'var(--pen-ink-soft)' : 'var(--pen-danger)';
      btn.disabled = !v.ok || !txt.value.trim();
      btn.style.opacity = btn.disabled ? '.5' : '1';
      return v;
    };
    const paginaDoDestaque = (c) => c.paginaCitacao || (iv?.origem === 'pdf' ? (c.pagina || '') : '');
    const inserir = async (texto, pagina) => {
      const v = validarPaginas(pagina, iv);
      if (!v.ok) { dica.textContent = v.mensagem; dica.style.color = 'var(--pen-danger)'; return; }
      if (!String(texto).trim()) return;
      const est = estiloDoDocumento(this.doc);
      const refTexto = await this.textoDaCitacao(ref, v.valor);
      const refUrl = destinoLinkCitacao(this.doc) === 'referencia' ? '' : urlExternaDaReferencia(ref);
      this.onInserirCitacaoLonga(ref, { texto, pagina: v.valor, refTexto, linkar: est.linkar, refUrl });
    };
    caixa.querySelectorAll('.ath-longa-item').forEach(item => {
      const c = marcadas[Number(item.dataset.i)];
      const bruto = paginaDoDestaque(c);
      const ok = validarPaginas(bruto, iv).ok;
      const botao = item.querySelector('[data-longa-inserir]');
      if (!ok) { botao.disabled = true; botao.style.opacity = '.5'; botao.title = `A página ${bruto} está fora do intervalo da obra (${iv?.texto}). Use "Editar antes" para corrigir.`; }
      botao.addEventListener('click', () => inserir(c.texto, bruto));
      item.querySelector('[data-longa-editar]').addEventListener('click', () => {
        txt.value = c.texto;
        pag.value = bruto;
        conferir();
        txt.focus();
      });
    });
    txt.addEventListener('input', conferir);
    pag.addEventListener('input', conferir);
    conferir();

    btn.addEventListener('click', async () => {
      const v = conferir();
      if (!v.ok || !txt.value.trim()) return;
      if (!this.doc.referencias) this.doc.referencias = [];
      const est = estiloDoDocumento(this.doc);
      const refTexto = await this.textoDaCitacao(ref, v.valor);
      const refUrl = destinoLinkCitacao(this.doc) === 'referencia' ? '' : urlExternaDaReferencia(ref);
      this.onInserirCitacaoLonga(ref, { texto: txt.value, pagina: v.valor, refTexto, linkar: est.linkar, refUrl });
    });
  }

  atualizarBarraMultipla() {
    const box = this.container?.querySelector('#athZoteroBarraMultipla');
    if (!box) return;
    const lista = this.selecionadasMultiplas || [];
    if (!lista.length) {
      box.style.display = 'none';
      box.innerHTML = '';
      return;
    }
    const est = estiloDoDocumento(this.doc);
    const numerico = eEstiloNumerico(est.estilo);
    const itens = lista.map(ref => ({ ref, pagina: this.paginaDaObra(ref).valor || '' }));
    const previa = montarCitacaoMultipla(itens, { estilo: est.estilo === 'zotero' ? 'abnt' : est.estilo, formato: 'parentese', doc: this.doc }).texto;
    box.style.display = 'flex';
    const chipsHtml = lista.map((r, i) => {
      const sob = r.autores?.[0]?.sobrenome || r.titulo?.slice(0, 14) || 'Obra';
      const rot = `${sob}${r.ano ? ', ' + r.ano : ''}`;
      return `<span style="display:inline-flex; align-items:center; gap:4px; padding:2px 7px; border-radius:999px; background:#fff; border:1px solid #C8D7E6; font-size:11px; font-weight:700; color:#314F79;">${escaparAttr(rot)}<button type="button" data-remover-multi="${i}" style="border:0; background:transparent; color:var(--pen-ink-soft); cursor:pointer; width:22px; height:22px; margin-right:-5px; display:inline-grid; place-items:center; padding:0;" title="Remover" aria-label="Remover ${escaparAttr(rot)}">${svgIcone('fechar', 11)}</button></span>`;
    }).join('');
    box.innerHTML = `
      <div style="display:flex; flex-wrap:wrap; gap:4px; align-items:center;">${chipsHtml}</div>
      <div style="font-size:11px; color:#334155; background:#fff; border-radius:6px; padding:4px 8px; border:1px dashed #CBD5E1; overflow-wrap:anywhere;">${escaparAttr(previa)}</div>
      <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
        <button type="button" id="athBtnCitarMultiPar" class="glx-btn glx-btn-xs glx-btn-primary" style="font-size:11px; padding:4px 10px;">Citar ${lista.length === 1 ? 'selecionada' : `juntas (${lista.length})`}</button>
        ${numerico ? '' : `<button type="button" id="athBtnCitarMultiNar" class="glx-btn glx-btn-xs glx-btn-soft" style="font-size:11px; padding:4px 10px;">Narrativa (${lista.length})</button>`}
        <button type="button" id="athBtnLimparMulti" class="glx-btn glx-btn-xs glx-btn-soft" style="font-size:11px; padding:4px 8px; margin-left:auto;">Limpar</button>
      </div>
    `;
    box.querySelectorAll('[data-remover-multi]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.removerMulti);
        this.selecionadasMultiplas.splice(idx, 1);
        this.atualizarBarraMultipla();
        this.atualizarListaItens();
      });
    });
    box.querySelector('#athBtnCitarMultiPar')?.addEventListener('click', () => this.inserirCitacoesMultiplas('parentese'));
    box.querySelector('#athBtnCitarMultiNar')?.addEventListener('click', () => this.inserirCitacoesMultiplas('narrativa'));
    box.querySelector('#athBtnLimparMulti')?.addEventListener('click', () => {
      this.selecionadasMultiplas = [];
      this.atualizarBarraMultipla();
      this.atualizarListaItens();
    });
  }

  inserirCitacoesMultiplas(formato = 'parentese') {
    const lista = this.selecionadasMultiplas || [];
    if (!lista.length) return;
    if (lista.length === 1) {
      this.inserirCitacaoNoDocumento(lista[0], formato);
      return;
    }
    if (!this.doc.referencias) this.doc.referencias = [];
    let mudou = false;
    const itens = [];
    for (const ref of lista) {
      const pag = this.paginaDaObra(ref);
      if (!pag.ok) return;
      if (!this.doc.referencias.some(r => (r.id && r.id === ref.id) || (r.chaveZotero && r.chaveZotero === ref.chaveZotero))) {
        this.doc.referencias.push(ref);
        mudou = true;
      }
      itens.push({ ref, pagina: pag.valor });
    }
    if (mudou) this.onAlterado();
    const est = estiloDoDocumento(this.doc);
    const opcoes = {
      estilo: est.estilo === 'zotero' ? 'abnt' : est.estilo,
      linkar: est.linkar,
      destinoLink: destinoLinkCitacao(this.doc)
    };
    this.selecionadasMultiplas = [];
    this.onInserirCitacao(itens, formato, opcoes);
  }

  async inserirCitacaoNoDocumento(ref, formato = 'parentese') {
    if (!this.doc.referencias) this.doc.referencias = [];
    if (!this.doc.referencias.some(r => r.id === ref.id)) {
      this.doc.referencias.push(ref);
      this.onAlterado();
    }
    const est = estiloDoDocumento(this.doc);
    const pag = this.paginaDaObra(ref);
    if (!pag.ok) return;
    const opcoes = { estilo: est.estilo, linkar: est.linkar, destinoLink: destinoLinkCitacao(this.doc), pagina: pag.valor };
    if (est.estilo === 'zotero') {
      // O Zotero formata (CSL); sem conexão ou sem a obra lá, cai no formato ABNT local
      const texto = await this.client.obterCitacaoFormatada(chaveDoZoteroDe(ref), est.csl);
      if (texto) opcoes.textoPronto = pag.valor ? texto.replace(/\)$/, `, p. ${pag.valor})`) : texto;
      else opcoes.estilo = 'abnt';
    }
    this.onInserirCitacao(ref, formato, opcoes);
  }

  abrirModalConfig() {
    const modal = document.createElement('div');
    modal.className = 'ath-modal-backdrop';
    modal.innerHTML = `
      <div class="ath-modal">
        <div class="ath-modal-head">
          <h2>Conectar Biblioteca Zotero</h2>
          <button type="button" class="ath-btn ath-btn-icon" id="athModalFechar" aria-label="Fechar">${svgIcone('fechar', 16)}</button>
        </div>
        <div class="ath-modal-corpo">
          <p style="font-size:13px; color:var(--ath-text-secondary); margin-top:0;">
            Acesse seus artigos e coleções diretamente no Athenes utilizando a Zotero Web API oficial.
          </p>

          <div class="ath-prop-grupo">
            <label>ID de Usuário Zotero (User ID)</label>
            <input type="text" class="ath-input" id="athZoteroUserId" value="${this.client.userId}" placeholder="Ex.: 1234567">
            <small style="color:var(--ath-muted);">Encontrado em zotero.org/settings/keys</small>
          </div>

          <div class="ath-prop-grupo">
            <label>Chave de API (API Key)</label>
            <input type="password" class="ath-input" id="athZoteroApiKey" value="${this.client.apiKey}" placeholder="Chave de leitura (ex.: aBcDeF123456...)">
            <small style="color:var(--ath-muted);">Gere uma chave com permissão de leitura em zotero.org</small>
          </div>

          <div id="athZoteroMsgStatus" style="font-size:12.5px; margin-top:10px;"></div>
        </div>
        <div class="ath-modal-foot">
          <button type="button" class="ath-btn" id="athBtnTestarZotero">Testar Conexão</button>
          <button type="button" class="ath-btn ath-btn-primary" id="athBtnSalvarZotero">Salvar e Sincronizar</button>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    const fechar = () => modal.remove();
    modal.querySelector('#athModalFechar').addEventListener('click', fechar);
    let clicouNoFundoCfg = false;
    modal.addEventListener('pointerdown', e => { clicouNoFundoCfg = e.target === modal; });
    modal.addEventListener('click', e => { if (clicouNoFundoCfg && e.target === modal) fechar(); clicouNoFundoCfg = false; });

    const msgStatus = modal.querySelector('#athZoteroMsgStatus');

    modal.querySelector('#athBtnTestarZotero').addEventListener('click', async () => {
      this.client.userId = modal.querySelector('#athZoteroUserId').value.trim();
      this.client.apiKey = modal.querySelector('#athZoteroApiKey').value.trim();
      msgStatus.innerHTML = '<span style="color:var(--ath-muted);">Testando autenticação...</span>';

      const res = await this.client.testarConexao();
      if (res.ok) {
        msgStatus.innerHTML = `<span style="color:var(--ath-ok); font-weight:700;">Conectado com sucesso como: ${res.nomeUsuario}</span>`;
      } else {
        msgStatus.innerHTML = `<span style="color:var(--ath-danger); font-weight:700;">${res.mensagem}</span>`;
      }
    });

    modal.querySelector('#athBtnSalvarZotero').addEventListener('click', async () => {
      this.client.userId = modal.querySelector('#athZoteroUserId').value.trim();
      this.client.apiKey = modal.querySelector('#athZoteroApiKey').value.trim();
      this.salvarCredenciais();
      fechar();
      await this.sincronizarZotero();
      this.renderizar();
    });
  }
}
