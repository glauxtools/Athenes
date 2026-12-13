import { obterTagsSemanticas } from '../core/athenes_semantica.js';
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Editor: barra flutuante do texto (estilo, lista, alinhamento, dividir/unir, citar) e aplicação de estilo ao trecho.
 * Métodos do EditorView (usam `this`); são acrescentados ao prototype em athenes_editor.js.
 */
import { FONTES_SISTEMA, criarEstilosPadrao } from '../core/athenes_estilos.js';
import { svgIcone } from './athenes_icones.js';
import { unirBlocosTexto, removerBlocoDaSecao, duplicarBlocoNaSecao, buscarSecaoDoBloco } from '../core/athenes_documento.js';
import { modoSomenteLeitura } from '../core/athenes_colaboracao.js';
import { removerPalavrasIniciais } from '../core/athenes_estilo_avancado.js';
import { sanearHtmlTexto } from '../core/athenes_estilo_exclusivo.js';
import { removerHifensCondicionais } from '../core/athenes_hifenizacao.js';

/**
 * Delimita geometricamente as coordenadas (left, top) da pílula ao redor do retângulo do bloco
 * e dentro dos limites da área visível (viewport/palco), respeitando a margem máxima razoável.
 */
export function clampPosicaoPilula(pos, rectBloco, areaVisivel, dimPill, margem = 80) {
  if (!rectBloco || !pos) return pos || { left: 0, top: 0 };
  const w = Number(dimPill?.width) || 220;
  const h = Number(dimPill?.height) || 36;
  const m = Math.max(0, Number(margem) >= 0 ? Number(margem) : 80);

  const bMinX = rectBloco.left - m;
  const bMaxX = rectBloco.right + m - w;
  const bMinY = rectBloco.top - m;
  const bMaxY = rectBloco.bottom + m - h;

  const vMinX = (areaVisivel?.left !== undefined ? areaVisivel.left : 0) + 8;
  const vMaxX = (areaVisivel?.right !== undefined ? areaVisivel.right : (typeof window !== 'undefined' ? window.innerWidth : 1200)) - w - 8;
  const vMinY = (areaVisivel?.top !== undefined ? areaVisivel.top : 0) + 8;
  const vMaxY = (areaVisivel?.bottom !== undefined ? areaVisivel.bottom : (typeof window !== 'undefined' ? window.innerHeight : 800)) - h - 8;

  const minX = Math.max(bMinX, vMinX);
  const maxX = Math.min(bMaxX, vMaxX);
  const minY = Math.max(bMinY, vMinY);
  const maxY = Math.min(bMaxY, vMaxY);

  const clamp = (val, min, max) => (min <= max ? Math.min(Math.max(val, min), max) : min);

  return {
    left: Math.round(clamp(pos.left, minX, Math.max(minX, maxX))),
    top: Math.round(clamp(pos.top, minY, Math.max(minY, maxY)))
  };
}

export const metodosBarraContextual = {
  aplicarMarcadorSemanticoAoTrecho(tagId, barraEl = null) {
    const anterior = this._ultimaSelecaoAtiva;
    if (anterior?.range && !anterior.range.collapsed && anterior.editable?.isConnected) {
      const selecao = window.getSelection();
      selecao.removeAllRanges();
      selecao.addRange(anterior.range.cloneRange());
    }
    const selecionado = this.semanticaUI?.aplicarNoTextoSelecionado(tagId);
    if (!selecionado) return;
    if (barraEl) barraEl.style.display = 'none';
  },
  inicializarBarraContextualTexto() {
    // A barra e as pílulas ficam no <body> e sobrevivem ao editor que as criou. Ao abrir outro documento, o editor novo
    // desliga os ouvintes do anterior e recria tudo ligado a si — senão "Dividir", "Citar" e "Unir" agiriam no documento velho.
    const anterior = document.getElementById('athBarraContextualTexto');
    if (anterior && anterior._dono === this) return;
    anterior?._desligar?.();
    anterior?.remove();
    document.getElementById('athPillAcoesCursor')?.remove();
    document.getElementById('athPillUnirBlocos')?.remove();
    const ctrl = new AbortController();
    const sinal = { signal: ctrl.signal };
    const sinalCaptura = { capture: true, signal: ctrl.signal };

    this._pillOffsetPorBloco = this._pillOffsetPorBloco || {};
    this._ultimoBlocoPillId = this._ultimoBlocoPillId || null;
    let ultimoBlocoSel = null;
    let ultimoBlocoCaret = null;

    const barra = document.createElement('div');
    barra.id = 'athBarraContextualTexto';
    barra.className = 'ath-barra-contextual';
    barra.style.display = 'none';
    barra.style.position = 'fixed';
    barra.style.zIndex = '9000';
    barra.style.background = 'var(--ath-surface, #fff)';
    barra.style.borderRadius = '999px';
    barra.style.boxShadow = '0 6px 22px rgba(49, 79, 121, 0.22)';
    barra.style.border = '1px solid var(--ath-primary-line, #C8D7E6)';
    barra.style.padding = '3px 6px'; // mesma medida da pílula do cursor
    barra.style.gap = '3px';
    barra.style.alignItems = 'center';
    barra.style.transform = 'translate(-50%, -100%)';
    barra.style.marginTop = '-8px';
    barra.style.userSelect = 'none';

    barra.innerHTML = `
      <div class="ath-pill-drag-handle" title="Arrastar controle de ações" aria-label="Arrastar">
        ${svgIcone('alca', 12)}
      </div>
      <span class="ath-pill-sep"></span>
      <!-- Dropdown de Estilo de Texto na Barra Flutuante -->
      <div class="ath-ctx-dropdown-wrap" id="athWrapCtxEstilo">
        <button type="button" class="ath-ctx-dropdown-btn" id="athBtnContextEstiloMenu" title="Aplicar Estilo de Texto ao Bloco" style="height:26px; padding:0 10px; font-weight:700;">
          <span id="athRotuloCtxEstilo" style="font-size:11px; font-weight:700; max-width:115px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">Estilo</span>
          <span style="font-size:10px; opacity:0.8;">▾</span>
        </button>
        <div class="ath-ctx-dropdown-menu" id="athMenuContextEstilo" hidden style="width:240px; overflow:hidden; padding:4px;">
          <div style="font:800 10.5px var(--glx-font); color:var(--ath-primary, #314F79); text-transform:uppercase; letter-spacing:.04em; padding:4px 8px; border-bottom:1px solid #EEF2F6; margin-bottom:4px;">
            Estilos de Texto
          </div>
          <div id="athListaItensCtxEstilos" class="ath-rolagem-interna" style="display:flex; flex-direction:column; gap:2px; max-height:236px; overflow-y:auto; padding-right:4px;"></div>
        </div>
      </div>
      <span class="ath-pill-sep"></span>
      <button type="button" class="ath-pill-btn-circulo" id="athBtnContextNegrito" data-fmt-acao="negrito" aria-pressed="false" title="Negrito (Ctrl+B)" aria-label="Negrito">${svgIcone('negrito', 14)}</button>
      <button type="button" class="ath-pill-btn-circulo" id="athBtnContextItalico" data-fmt-acao="italico" aria-pressed="false" title="Itálico (Ctrl+I)" aria-label="Itálico">${svgIcone('italico', 14)}</button>
      <button type="button" class="ath-pill-btn-circulo" id="athBtnContextSublinhado" data-fmt-acao="sublinhado" aria-pressed="false" title="Sublinhado (Ctrl+U)" aria-label="Sublinhado">${svgIcone('sublinhado', 14)}</button>
      <button type="button" class="ath-pill-btn-circulo" id="athBtnContextSubscrito" data-fmt-acao="subscrito" aria-pressed="false" title="Subscrito (ex.: CO₂)" aria-label="Subscrito"><span class="ath-pill-btn-fmt-txt">x<sub>2</sub></span></button>
      <button type="button" class="ath-pill-btn-circulo" id="athBtnContextSobrescrito" data-fmt-acao="sobrescrito" aria-pressed="false" title="Sobrescrito (ex.: m²)" aria-label="Sobrescrito"><span class="ath-pill-btn-fmt-txt">x<sup>2</sup></span></button>
      <span class="ath-pill-sep"></span>
      <div class="ath-ctx-dropdown-wrap" id="athWrapCtxSemantica">
        <button type="button" class="ath-pill-btn-circulo" id="athBtnContextSemanticaMenu" title="Estrutura de texto" aria-label="Estrutura de texto">${svgIcone('olho', 15)}</button>
        <div class="ath-ctx-dropdown-menu" id="athMenuContextSemantica" hidden style="width:250px; overflow:hidden; padding:4px;">
          <div style="font:800 10.5px var(--glx-font); color:var(--ath-primary, #314F79); padding:4px 8px; border-bottom:1px solid #EEF2F6;">Estrutura de texto</div>
          <div id="athListaItensCtxSemantica" class="ath-rolagem-interna" style="max-height:236px; overflow-y:auto;"></div>
        </div>
      </div>
      <span class="ath-pill-sep"></span>
      <button type="button" class="ath-pill-btn-circulo" id="athBtnContextDividir" title="Dividir este bloco de texto em dois no cursor" aria-label="Dividir bloco aqui">${svgIcone('tesoura', 15)}</button>
      <span class="ath-pill-sep"></span>
      <button type="button" class="ath-pill-btn-circulo" id="athBtnContextComentar" title="Comentar este trecho (Ctrl+Alt+M)" aria-label="Comentar">${svgIcone('comentario', 15)}</button>
      <span class="ath-pill-sep"></span>
      <button type="button" class="ath-pill-btn-circulo" id="athBtnContextCitar" title="Inserir citação bibliográfica do Zotero" aria-label="Citar Zotero"><svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" stroke="none" aria-hidden="true"><path d="M4.583 17.321C3.553 16.227 3 15 3 13.011c0-3.5 2.457-6.637 6.03-8.188l.893 1.378c-3.335 1.804-3.987 4.145-4.247 5.621.537-.278 1.24-.375 1.929-.311 1.804.167 3.226 1.648 3.226 3.489a3.5 3.5 0 01-3.5 3.5c-1.073 0-2.099-.49-2.748-1.179zm10 0C13.553 16.227 13 15 13 13.011c0-3.5 2.457-6.637 6.03-8.188l.893 1.378c-3.335 1.804-3.987 4.145-4.247 5.621.537-.278 1.24-.375 1.929-.311 1.804.167 3.226 1.648 3.226 3.489a3.5 3.5 0 01-3.5 3.5c-1.073 0-2.099-.49-2.748-1.179z"/></svg></button>
    `;

    // Pill flutuante para quando o cursor está posicionado no texto (sem seleção prévia)
    let pillCaret = document.getElementById('athPillAcoesCursor');
    if (!pillCaret) {
      pillCaret = document.createElement('div');
      pillCaret.id = 'athPillAcoesCursor';
      pillCaret.className = 'ath-pill-cursor-acoes';
      pillCaret.style.display = 'none';
      pillCaret.style.position = 'fixed';
      pillCaret.style.zIndex = '9100';
      pillCaret.innerHTML = `
        <div class="ath-pill-drag-handle" title="Arrastar controle de ações" aria-label="Arrastar">
          ${svgIcone('alca', 12)}
        </div>
        <div class="ath-ctx-dropdown-wrap" id="athWrapPillEstilo">
          <button type="button" class="ath-ctx-dropdown-btn" id="athBtnPillEstilo" title="Estilo de texto deste bloco" aria-label="Estilo de texto deste bloco" style="height:26px; padding:0 9px;">
            <span id="athRotuloPillEstilo" style="font-size:11px; font-weight:700; max-width:110px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">Estilo</span>
            <span style="font-size:10px; opacity:0.8;">▾</span>
          </button>
          <div class="ath-ctx-dropdown-menu" id="athMenuPillEstilo" hidden style="width:240px; overflow:hidden; padding:4px;">
            <div style="font:800 10.5px var(--glx-font); color:var(--ath-primary, #314F79); text-transform:uppercase; letter-spacing:.04em; padding:4px 8px; border-bottom:1px solid #EEF2F6; margin-bottom:4px;">Estilos de Texto</div>
            <div id="athListaItensPillEstilos" class="ath-rolagem-interna" style="display:flex; flex-direction:column; gap:2px; max-height:236px; overflow-y:auto; padding-right:4px;"></div>
          </div>
        </div>
        <button type="button" class="ath-pill-btn-circulo ath-pill-bt-citar" id="athBtnPillCitar" title="Inserir citação bibliográfica do Zotero (Citar)">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" stroke="none" aria-hidden="true">
            <path d="M4.583 17.321C3.553 16.227 3 15 3 13.011c0-3.5 2.457-6.637 6.03-8.188l.893 1.378c-3.335 1.804-3.987 4.145-4.247 5.621.537-.278 1.24-.375 1.929-.311 1.804.167 3.226 1.648 3.226 3.489a3.5 3.5 0 01-3.5 3.5c-1.073 0-2.099-.49-2.748-1.179zm10 0C13.553 16.227 13 15 13 13.011c0-3.5 2.457-6.637 6.03-8.188l.893 1.378c-3.335 1.804-3.987 4.145-4.247 5.621.537-.278 1.24-.375 1.929-.311 1.804.167 3.226 1.648 3.226 3.489a3.5 3.5 0 01-3.5 3.5c-1.073 0-2.099-.49-2.748-1.179z"/>
          </svg>
        </button>
        <button type="button" class="ath-pill-btn-circulo ath-pill-bt-dividir" id="athBtnPillDividir" title="Dividir este bloco de texto em dois no cursor">
          ${svgIcone('tesoura', 15)}
        </button>
      `;
      document.body.appendChild(pillCaret);
    }

    // Pílula "Unir blocos": aparece quando a seleção atravessa dois ou mais blocos de texto
    let pillUnir = document.getElementById('athPillUnirBlocos');
    if (!pillUnir) {
      pillUnir = document.createElement('div');
      pillUnir.id = 'athPillUnirBlocos';
      pillUnir.className = 'ath-pill-cursor-acoes';
      Object.assign(pillUnir.style, { display: 'none', position: 'fixed', zIndex: '9100' });
      pillUnir.innerHTML = `
        <button type="button" class="ath-pill-bt" id="athBtnUnirContinuo" title="Juntar os blocos selecionados em um só texto corrido">
          ${svgIcone('divisor', 13)} <span id="athRotuloUnir">Unir blocos</span>
        </button>
        <span class="ath-pill-sep"></span>
        <button type="button" class="ath-pill-bt" id="athBtnUnirLinhas" title="Juntar em um só bloco, cada bloco em uma linha">
          <span>Unir em linhas</span>
        </button>
        <span class="ath-pill-sep" data-sep-unir></span>
        <button type="button" class="ath-pill-bt" id="athBtnVariosDuplicar" title="Duplicar os blocos selecionados">${svgIcone('copiar', 13)} <span>Duplicar</span></button>
        <button type="button" class="ath-pill-bt ath-pill-bt-perigo" id="athBtnVariosExcluir" title="Excluir os blocos selecionados (Delete)">${svgIcone('lixeira', 13)} <span>Excluir</span></button>
        <span class="ath-pill-sep"></span>
        <button type="button" class="ath-pill-bt" id="athBtnVariosLimpar" title="Desfazer a seleção (Esc)" aria-label="Desfazer a seleção">${svgIcone('fechar', 12)}</button>`;
      document.body.appendChild(pillUnir);
    }

    document.body.appendChild(barra);
    barra._dono = this;

    // Blocos de parágrafo atingidos pela seleção (ids dos blocos de origem, na ordem do documento)
    const blocosDaSelecao = (range) => {
      const els = [...(this.container?.querySelectorAll('.ath-texto-editable') || [])].filter(el => range.intersectsNode(el));
      const ids = [];
      for (const el of els) {
        const idDom = el.closest('[data-bloco-id]')?.dataset.blocoId;
        const fb = (this.doc.paginas || []).flatMap(p => p.blocos || []).find(x => x.id === idDom);
        const id = fb?._frag?.origemId || idDom;
        const b = id ? this.buscarBlocoPorId(id) : null;
        if (b && b.tipo === 'paragrafo' && !ids.includes(id)) ids.push(id);
      }
      return ids;
    };
    const unir = (modo) => {
      const ids = this._idsParaUnir || [];
      pillUnir.style.display = 'none';
      const r = unirBlocosTexto(this.doc, ids, modo);
      this._idsParaUnir = [];
      this.container?.querySelectorAll('.ath-bloco-uniao-selecionado').forEach(el => el.classList.remove('ath-bloco-uniao-selecionado'));
      if (r) this.aposEstrutura(r.bloco);
      else alert('Só dá para unir parágrafos em sequência, na mesma seção.');
    };
    pillUnir.querySelector('#athBtnUnirContinuo').addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation(); unir('continuo'); });
    pillUnir.querySelector('#athBtnUnirLinhas').addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation(); unir('linhas'); });

    // Seleção de vários blocos (Ctrl/Shift + clique): ações em todos de uma vez
    const idsSelecionados = () => (this._idsParaUnir || []).filter(id => this.buscarBlocoPorId(id));
    const excluirVarios = () => {
      const ids = idsSelecionados();
      if (ids.length < 2 || modoSomenteLeitura(this.modoTrabalho)) return;
      if (!window.confirm(`Excluir ${ids.length} blocos?`)) return;
      let vizinho = null;
      for (const id of ids) {
        const sec = buscarSecaoDoBloco(this.doc, id);
        if (!sec) continue;
        const idx = sec.blocos.findIndex(b => b.id === id);
        removerBlocoDaSecao(this.doc, sec.id, id);
        vizinho = sec.blocos[Math.min(Math.max(0, idx), sec.blocos.length - 1)] || vizinho;
      }
      this.limparSelecaoUniao();
      this.aposEstrutura(vizinho);
    };
    const duplicarVarios = () => {
      const ids = idsSelecionados();
      if (ids.length < 2 || modoSomenteLeitura(this.modoTrabalho)) return;
      const copias = [];
      for (const id of [...ids].reverse()) { this.sincronizarBlocoNoDom?.(id); const c = duplicarBlocoNaSecao(this.doc, id); if (c) copias.unshift(c); } // de trás para frente: as cópias ficam logo depois de cada original
      this.limparSelecaoUniao();
      this.aposEstrutura(copias[0] || null);
    };
    pillUnir.querySelector('#athBtnVariosExcluir').addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation(); excluirVarios(); });
    pillUnir.querySelector('#athBtnVariosDuplicar').addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation(); duplicarVarios(); });
    pillUnir.querySelector('#athBtnVariosLimpar').addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation(); this.limparSelecaoUniao(); });
    if (!this._teclasVariosLigadas) {
      this._teclasVariosLigadas = true;
      document.addEventListener('keydown', (e) => {
        if (!(this._idsParaUnir?.length >= 2) || !this.container?.isConnected) return;
        if (e.key === 'Escape') { this.limparSelecaoUniao(); return; }
        const ativo = document.activeElement;
        const escrevendo = ativo?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(ativo?.tagName || '');
        if ((e.key === 'Delete' || e.key === 'Backspace') && !escrevendo) { e.preventDefault(); excluirVarios(); }
      });
    }
    /** Mostra a pílula com o total e só as ações que valem para os blocos escolhidos (unir: só parágrafos). */
    this.mostrarPilulaVarios = (x, y) => {
      const ids = idsSelecionados();
      if (ids.length < 2) { pillUnir.style.display = 'none'; return; }
      const soParagrafos = ids.every(id => this.buscarBlocoPorId(id)?.tipo === 'paragrafo');
      pillUnir.querySelector('#athBtnUnirContinuo').hidden = !soParagrafos;
      pillUnir.querySelector('#athBtnUnirLinhas').hidden = !soParagrafos;
      pillUnir.querySelectorAll('[data-sep-unir], #athBtnUnirLinhas + .ath-pill-sep').forEach(el => { el.hidden = !soParagrafos; });
      pillUnir.querySelector('#athRotuloUnir').textContent = soParagrafos ? `Unir ${ids.length} blocos` : '';
      pillUnir.dataset.total = `${ids.length} blocos`;
      pillUnir.style.display = 'flex';
      if (x !== undefined) {
        // não deixa a pílula sair da tela (clique na lista lateral fica perto da borda)
        const meia = (pillUnir.offsetWidth || 0) / 2;
        x = Math.min(Math.max(x, meia + 8), window.innerWidth - meia - 8);
        y = Math.max(y, (pillUnir.offsetHeight || 0) + 8);
        pillUnir.style.left = `${x}px`;
        pillUnir.style.top = `${y}px`;
        pillUnir.style.transform = 'translate(-50%, -100%)';
      }
    };

    this.limparSelecaoUniao = () => {
      this._idsParaUnir = [];
      this._ultimoBlocoUniaoId = null;
      pillUnir.style.display = 'none';
      this.container?.querySelectorAll('.ath-bloco-uniao-selecionado').forEach(el => el.classList.remove('ath-bloco-uniao-selecionado'));
    };

    // Ctrl/⌘ + clique: põe ou tira o bloco da seleção; Shift + clique: seleciona do último escolhido até este (qualquer tipo de bloco)
    this.alternarBlocoParaUniao = (bloco, elemento, evento) => {
      if (!this.buscarBlocoPorId(bloco.id) || modoSomenteLeitura(this.modoTrabalho)) return false;
      evento.preventDefault();
      const ordem = (this.doc.secoes || []).flatMap(s => (s.blocos || []).map(b => b.id));
      const ids = new Set(this._idsParaUnir || []);
      // o bloco que já estava selecionado (clique simples) entra junto no 1º Ctrl + clique
      if (!ids.size && this.blocoSelecionado?.id && this.blocoSelecionado.id !== bloco.id && ordem.includes(this.blocoSelecionado.id)) { ids.add(this.blocoSelecionado.id); this._ultimoBlocoUniaoId = this.blocoSelecionado.id; }
      if (evento.shiftKey && this._ultimoBlocoUniaoId) {
        const a = ordem.indexOf(this._ultimoBlocoUniaoId);
        const b = ordem.indexOf(bloco.id);
        if (a >= 0 && b >= 0) ordem.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(id => ids.add(id));
      } else if (ids.has(bloco.id)) ids.delete(bloco.id);
      else ids.add(bloco.id);
      this._ultimoBlocoUniaoId = bloco.id;
      this._idsParaUnir = ordem.filter(id => ids.has(id));
      this.marcarBlocosSelecionados();
      this.mostrarPilulaVarios(evento.clientX, evento.clientY - 12);
      return true;
    };
    /** Pinta os blocos escolhidos (também depois de redesenhar a folha). */
    this.marcarBlocosSelecionados = () => {
      this.container?.querySelectorAll('.ath-bloco-uniao-selecionado').forEach(el => el.classList.remove('ath-bloco-uniao-selecionado'));
      (this._idsParaUnir || []).forEach(id => this.container?.querySelectorAll(`[data-bloco-id="${id}"], [data-origem-id="${id}"]`).forEach(el => el.classList.add('ath-bloco-uniao-selecionado')));
    };

    const menuEstilo = barra.querySelector('#athMenuContextEstilo');
    const btnEstiloMenu = barra.querySelector('#athBtnContextEstiloMenu');
    const menuSemantica = barra.querySelector('#athMenuContextSemantica');
    const btnSemanticaMenu = barra.querySelector('#athBtnContextSemanticaMenu');
    const listaSemanticaEl = barra.querySelector('#athListaItensCtxSemantica');

    const menuPillEstilo = pillCaret.querySelector('#athMenuPillEstilo');
    const fecharDropdownsCtx = () => {
      if (menuPillEstilo) menuPillEstilo.hidden = true;
      if (menuEstilo) menuEstilo.hidden = true;
      if (menuSemantica) menuSemantica.hidden = true;
    };

    const renderizarListaSemanticaContextual = () => {
      if (!listaSemanticaEl) return;
      listaSemanticaEl.innerHTML = '';

      // Opção de Desmarcar
      const btnLimpar = document.createElement('button');
      btnLimpar.type = 'button';
      btnLimpar.style.cssText = 'display:flex; align-items:center; gap:6px; width:100%; border:none; background:#FFF5F5; color:#DC2626; padding:5px 8px; border-radius:6px; font:700 11px var(--glx-font); cursor:pointer; text-align:left; margin-bottom:4px;';
      btnLimpar.innerHTML = '<span>✕</span> <span>Remover Marcação Retórica</span>';
      btnLimpar.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        fecharDropdownsCtx();
        this.aplicarMarcadorSemanticoAoTrecho(null, barra);
      });
      listaSemanticaEl.appendChild(btnLimpar);

      const tags = obterTagsSemanticas(this.doc);
      tags.forEach(t => {
        const itemBtn = document.createElement('button');
        itemBtn.type = 'button';
        itemBtn.className = 'ath-ctx-estilo-opcao';
        itemBtn.style.cssText = 'display:flex; align-items:center; gap:8px; width:100%; border:none; background:#F8FAFC; padding:5px 8px; border-radius:6px; font:600 11.5px var(--glx-font); cursor:pointer; text-align:left; box-sizing:border-box; margin-bottom:2px;';
        const bg = t.backgroundColor || 'transparent';
        const txt = t.textColor || '#1F2733';
        itemBtn.innerHTML = `
          <span style="width:16px; height:16px; border-radius:3px; background:${bg}; color:${txt}; border:1px solid rgba(0,0,0,0.1); font-size:9px; font-weight:800; display:inline-flex; align-items:center; justify-content:center; flex:none;">Aa</span>
          <span style="flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:#1F2733;">${t.label.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</span>
        `;
        itemBtn.addEventListener('mousedown', (e) => {
          e.preventDefault();
          e.stopPropagation();
          fecharDropdownsCtx();
          this.aplicarMarcadorSemanticoAoTrecho(t.id, barra);
        });
        listaSemanticaEl.appendChild(itemBtn);
      });
    };

    menuSemantica?.addEventListener('mousedown', e => e.stopPropagation());
    menuSemantica?.addEventListener('click', e => e.stopPropagation());

    btnSemanticaMenu?.addEventListener('mousedown', e => {
      e.preventDefault();
      e.stopPropagation();
      const abrir = menuSemantica.hidden;
      fecharDropdownsCtx();
      if (abrir) {
        renderizarListaSemanticaContextual();
      }
      menuSemantica.hidden = !abrir;
    });

    const renderizarListaEstilosContextuais = (containerItens = barra.querySelector('#athListaItensCtxEstilos'), aoEscolher = (estiloId) => this.aplicarEstiloNoTextoSelecionado(estiloId, barra), estiloAtivoId = this.blocoSelecionado?.estiloId) => {
      if (!containerItens) return;
      if (!Array.isArray(this.doc.estilos) || this.doc.estilos.length === 0) {
        this.doc.estilos = criarEstilosPadrao('abnt');
      }
      const estilos = this.doc.estilos;

      containerItens.innerHTML = estilos.map(est => {
        const ativo = est.id === estiloAtivoId;
        return `
          <button type="button" class="ath-ctx-menu-item ${ativo ? 'on' : ''}" data-ctx-estilo-id="${est.id}" style="display:flex; justify-content:space-between; align-items:center; padding:6px 10px; cursor:pointer; width:100%; border:none; background:${ativo ? 'var(--ath-primary-soft, #EEF4FA)' : 'transparent'}; border-radius:6px; text-align:left;">
            <span style="font-weight:${est.peso || 600}; font-size:12px; color:#1E293B;">${est.nome}</span>
            <small style="color:#64748B; font-size:10.5px;">${est.tamanho_pt || 12}pt</small>
          </button>
        `;
      }).join('');

      containerItens.querySelectorAll('[data-ctx-estilo-id]').forEach(btn => {
        const acao = (e) => {
          e.preventDefault();
          e.stopPropagation();
          const estiloId = btn.dataset.ctxEstiloId;
          fecharDropdownsCtx();
          aoEscolher(estiloId);
        };
        btn.addEventListener('mousedown', acao);
        btn.addEventListener('click', acao);
      });
    };

    menuEstilo?.addEventListener('mousedown', e => e.stopPropagation());
    menuEstilo?.addEventListener('click', e => e.stopPropagation());

    btnEstiloMenu?.addEventListener('mousedown', e => {
      e.preventDefault();
      e.stopPropagation();
      const abrir = menuEstilo.hidden;
      fecharDropdownsCtx();
      if (abrir) {
        renderizarListaEstilosContextuais();
      }
      menuEstilo.hidden = !abrir;
    });

    const acaoDividirRange = (range, editable) => {
      if (!range || !editable) return;
      const rangeAntes = range.cloneRange();
      rangeAntes.selectNodeContents(editable);
      rangeAntes.setEnd(range.startContainer, range.startOffset);
      const divAntes = document.createElement('div');
      divAntes.appendChild(rangeAntes.cloneContents());

      const rangeDepois = range.cloneRange();
      rangeDepois.selectNodeContents(editable);
      rangeDepois.setStart(range.startContainer, range.startOffset);
      const divDepois = document.createElement('div');
      divDepois.appendChild(rangeDepois.cloneContents());

      // o bloco a dividir é o que contém o cursor (o selecionado no painel pode ser outro, se o foco veio por teclado ou por outro caminho)
      const bId = editable.closest('[data-bloco-id]')?.dataset.blocoId || this.blocoSelecionado?.id;
      if (bId) {
        this.dividirBlocoAtual(bId, { textoAntes: removerPalavrasIniciais(removerHifensCondicionais(divAntes.innerHTML)), textoDepois: removerPalavrasIniciais(removerHifensCondicionais(divDepois.innerHTML)) });
      }
    };

    barra.querySelector('#athBtnContextDividir')?.addEventListener('mousedown', e => {
      e.preventDefault();
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);
      const comum = range.commonAncestorContainer;
      const elPai = comum.nodeType === Node.ELEMENT_NODE ? comum : comum.parentElement;
      const editable = elPai?.closest('.ath-texto-editable, .ath-titulo-editable, [contenteditable="true"]');
      acaoDividirRange(range, editable);
    });

    pillCaret.querySelector('#athBtnPillDividir')?.addEventListener('mousedown', e => {
      e.preventDefault();
      e.stopPropagation();
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);
      const comum = range.commonAncestorContainer;
      const elPai = comum.nodeType === Node.ELEMENT_NODE ? comum : comum.parentElement;
      const editable = elPai?.closest('.ath-texto-editable, .ath-titulo-editable, [contenteditable="true"]');
      pillCaret.style.display = 'none';
      acaoDividirRange(range, editable);
    });

    // Estilo na pílula do cursor: sem trecho selecionado, o estilo vale para o bloco inteiro onde está o cursor
    const blocoDoCursor = () => {
      const sel = window.getSelection();
      const no = sel?.rangeCount ? sel.getRangeAt(0).startContainer : null;
      const el = no ? (no.nodeType === Node.ELEMENT_NODE ? no : no.parentElement) : null;
      const id = el?.closest?.('[data-bloco-id]')?.dataset.blocoId || ultimoBlocoCaret?.dataset?.blocoId;
      return (id && this.buscarBlocoPorId(id)) || this.blocoSelecionado;
    };
    menuPillEstilo?.addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation(); });
    menuPillEstilo?.addEventListener('click', e => e.stopPropagation());
    pillCaret.querySelector('#athBtnPillEstilo')?.addEventListener('mousedown', e => {
      e.preventDefault();
      e.stopPropagation();
      const abrir = menuPillEstilo.hidden;
      fecharDropdownsCtx();
      if (!abrir) return;
      const bloco = blocoDoCursor();
      renderizarListaEstilosContextuais(pillCaret.querySelector('#athListaItensPillEstilos'), (estiloId) => {
        const alvo = blocoDoCursor() || bloco;
        if (!alvo) return;
        this.blocoSelecionado = alvo;
        this._ultimaSelecaoAtiva = null; // nada selecionado: não reaplica num trecho escolhido antes
        this._idsParaUnir = [];
        pillCaret.style.display = 'none';
        this.aplicarEstiloNoTextoSelecionado(estiloId, barra);
      }, bloco?.estiloId);
      // abre para baixo; se não couber abaixo da pílula, abre para cima
      const r = pillCaret.getBoundingClientRect();
      const paraCima = r.bottom + 290 > window.innerHeight && r.top > 290;
      menuPillEstilo.style.top = paraCima ? 'auto' : '';
      menuPillEstilo.style.bottom = paraCima ? 'calc(100% + 8px)' : '';
      menuPillEstilo.hidden = false;
    });

    pillCaret.querySelector('#athBtnPillCitar')?.addEventListener('mousedown', e => {
      e.preventDefault();
      e.stopPropagation();
      pillCaret.style.display = 'none';
      this.abrirPainelZotero();
    });

    // Offsets de caracteres dentro de um bloco contenteditable (para manter a seleção após aplicar formatação e após repaginação)
    const obterOffsetsSelecao = (editable, range) => {
      if (!editable || !range) return null;
      try {
        const pre = document.createRange();
        pre.selectNodeContents(editable);
        pre.setEnd(range.startContainer, range.startOffset);
        const inicio = pre.toString().length;
        const tam = range.toString().length;
        return tam > 0 ? { inicio, fim: inicio + tam } : null;
      } catch (_) { return null; }
    };
    const aplicarOffsetsSelecao = (editable, inicio, fim) => {
      if (!editable || typeof inicio !== 'number' || typeof fim !== 'number' || fim <= inicio) return null;
      const walker = document.createTreeWalker(editable, NodeFilter.SHOW_TEXT);
      let pos = 0;
      let startNode = null, startOff = 0, endNode = null, endOff = 0;
      let node;
      while ((node = walker.nextNode())) {
        const len = node.nodeValue?.length || 0;
        if (!startNode && pos + len >= inicio) {
          startNode = node;
          startOff = Math.max(0, inicio - pos);
        }
        if (pos + len >= fim) {
          endNode = node;
          endOff = Math.max(0, fim - pos);
          break;
        }
        pos += len;
      }
      if (!startNode || !endNode) return null;
      const r = document.createRange();
      r.setStart(startNode, startOff);
      r.setEnd(endNode, endOff);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(r);
      return r;
    };
    const acharWrapperFmt = (no, acao) => {
      const el = no?.nodeType === Node.ELEMENT_NODE ? no : no?.parentElement;
      if (!el) return null;
      if (acao === 'subscrito') return el.closest('sub');
      if (acao === 'sobrescrito') return el.closest('sup:not(.ath-nota-ref)');
      return el.closest(`.ath-fmt-span[data-fmt="${acao}"]`);
    };
    const atualizarEstadoBotoesFmt = (noRef) => {
      for (const acao of ['negrito', 'italico', 'sublinhado', 'subscrito', 'sobrescrito']) {
        const btn = barra.querySelector(`[data-fmt-acao="${acao}"]`);
        if (!btn) continue;
        const ativo = Boolean(acharWrapperFmt(noRef, acao));
        btn.classList.toggle('ativo', ativo);
        btn.setAttribute('aria-pressed', String(ativo));
      }
    };
    const desembrulharElemento = (el) => {
      const pai = el?.parentNode;
      if (!pai) return;
      while (el.firstChild) pai.insertBefore(el.firstChild, el);
      pai.removeChild(el);
    };

    this.aplicarFormatacaoInlineNoTrecho = (acao) => {
      if (modoSomenteLeitura(this.modoTrabalho)) return false;
      const sel = window.getSelection();
      let range = sel?.rangeCount ? sel.getRangeAt(0) : null;
      let editable = null;
      if (range && !range.collapsed) {
        const anc = range.commonAncestorContainer;
        editable = (anc.nodeType === Node.ELEMENT_NODE ? anc : anc.parentElement)?.closest('.ath-texto-editable, .ath-titulo-editable, [contenteditable="true"]');
      }
      if ((!range || range.collapsed || !editable) && this._ultimaSelecaoAtiva?.range && this._ultimaSelecaoAtiva.editable?.isConnected) {
        editable = this._ultimaSelecaoAtiva.editable;
        range = this._ultimaSelecaoAtiva.range.cloneRange();
        sel?.removeAllRanges();
        sel?.addRange(range);
      }
      if (!range || range.collapsed || !editable) return false;
      const blocoEl = editable.closest('[data-bloco-id]');
      const blocoId = blocoEl?.dataset?.blocoId || this.blocoSelecionado?.id;
      const offs = obterOffsetsSelecao(editable, range);
      if (!offs) return false;

      const wrapperAtual = acharWrapperFmt(range.commonAncestorContainer, acao);
      if (wrapperAtual && editable.contains(wrapperAtual)) {
        desembrulharElemento(wrapperAtual);
      } else {
        if (acao === 'subscrito') {
          const supExist = acharWrapperFmt(range.commonAncestorContainer, 'sobrescrito');
          if (supExist && editable.contains(supExist)) desembrulharElemento(supExist);
        } else if (acao === 'sobrescrito') {
          const subExist = acharWrapperFmt(range.commonAncestorContainer, 'subscrito');
          if (subExist && editable.contains(subExist)) desembrulharElemento(subExist);
        }
        const novoEl = acao === 'subscrito'
          ? document.createElement('sub')
          : (acao === 'sobrescrito' ? document.createElement('sup') : document.createElement('span'));
        if (novoEl.tagName === 'SPAN') {
          novoEl.className = 'ath-fmt-span';
          novoEl.setAttribute('data-fmt', acao);
        }
        const frag = range.extractContents();
        novoEl.appendChild(frag);
        range.insertNode(novoEl);
      }

      editable.normalize();
      const rangeRestaurado = aplicarOffsetsSelecao(editable, offs.inicio, offs.fim);
      if (rangeRestaurado) {
        this._ultimaSelecaoAtiva = {
          range: rangeRestaurado.cloneRange(),
          texto: rangeRestaurado.toString(),
          blocoId,
          editable
        };
        atualizarEstadoBotoesFmt(rangeRestaurado.commonAncestorContainer);
      }
      if (blocoId) {
        this._selecaoPreservada = { blocoId, inicio: offs.inicio, fim: offs.fim, expiraEm: Date.now() + 4000 };
      }
      this.gravarHtmlDoEditavel?.(editable);
      editable.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    };

    this.restaurarSelecaoPreservada = (palco = this.container) => {
      const pres = this._selecaoPreservada;
      if (!pres) return;
      if (Date.now() > pres.expiraEm) { this._selecaoPreservada = null; return; }
      const blocoEl = palco?.querySelector?.(`[data-bloco-id="${CSS.escape(String(pres.blocoId))}"]`);
      const editable = blocoEl?.querySelector?.('.ath-texto-editable, .ath-titulo-editable, [contenteditable="true"]') ||
        (blocoEl?.isContentEditable ? blocoEl : null);
      if (!editable) return;
      editable.focus?.({ preventScroll: true });
      const r = aplicarOffsetsSelecao(editable, pres.inicio, pres.fim);
      if (r) {
        this._ultimaSelecaoAtiva = { range: r.cloneRange(), texto: r.toString(), blocoId: pres.blocoId, editable };
        atualizarEstadoBotoesFmt(r.commonAncestorContainer);
        const rect = r.getBoundingClientRect();
        if (rect && rect.width > 0 && rect.height > 0) posicionarBarra(rect, blocoEl);
      }
    };

    barra.querySelectorAll('[data-fmt-acao]').forEach(btn => {
      btn.addEventListener('mousedown', e => {
        e.preventDefault();
        e.stopPropagation();
        this.aplicarFormatacaoInlineNoTrecho(btn.dataset.fmtAcao);
      });
    });

    document.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || !this.container?.isConnected) return;
      const k = String(e.key || '').toLowerCase();
      const mapa = { b: 'negrito', i: 'italico', u: 'sublinhado' };
      const acao = mapa[k];
      if (!acao) return;
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) return;
      const anc = sel.getRangeAt(0).commonAncestorContainer;
      const ed = (anc.nodeType === Node.ELEMENT_NODE ? anc : anc.parentElement)?.closest('.ath-texto-editable, .ath-titulo-editable, [contenteditable="true"]');
      if (!ed || !this.container.contains(ed)) return;
      e.preventDefault();
      this.aplicarFormatacaoInlineNoTrecho(acao);
    }, sinal);

    barra.querySelector('#athBtnContextComentar')?.addEventListener('mousedown', e => {
      e.preventDefault();
      e.stopPropagation();
      if (this.comentarSelecao()) barra.style.display = 'none';
    });

    barra.querySelector('#athBtnContextCitar').addEventListener('mousedown', e => {
      e.preventDefault();
      this.abrirPainelZotero();
    });

    // Área em que o texto está visível: a barra e a pílula só aparecem quando a seleção está à vista (nunca por cima da faixa de ferramentas)
    const areaVisivel = () => {
      const r = this.container?.querySelector('#rmPrevPalco')?.getBoundingClientRect();
      return r && r.width ? { top: r.top, bottom: r.bottom, left: r.left, right: r.right } : { top: 56, bottom: window.innerHeight, left: 0, right: window.innerWidth };
    };
    const estaVisivel = (rect) => { const a = areaVisivel(); return rect.bottom > a.top + 4 && rect.top < a.bottom - 4; };

    // Arraste livre via Pointer Events na alça da pílula/barra com clamp ao bloco ativo
    const habilitarArrastePill = (el, obterBlocoAtivo) => {
      const handle = el.querySelector('.ath-pill-drag-handle');
      if (!handle) return;
      let arrastando = false;
      let startX = 0, startY = 0;
      let initLeft = 0, initTop = 0;
      let blocoElAtual = null;
      let blocoIdAtual = null;

      const aoPointerDown = (e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        blocoElAtual = obterBlocoAtivo?.();
        blocoIdAtual = blocoElAtual?.dataset?.blocoId || this.blocoSelecionado?.id;
        if (!blocoElAtual) return;

        arrastando = true;
        startX = e.clientX;
        startY = e.clientY;

        const rectEl = el.getBoundingClientRect();
        initLeft = rectEl.left;
        initTop = rectEl.top;

        el.style.transform = 'none';
        el.style.marginTop = '0';
        el.style.left = `${initLeft}px`;
        el.style.top = `${initTop}px`;

        try {
          handle.setPointerCapture(e.pointerId);
        } catch (_) {}

        e.preventDefault();
        e.stopPropagation();
      };

      const aoPointerMove = (e) => {
        if (!arrastando || !blocoElAtual) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;

        const targetPos = { left: initLeft + dx, top: initTop + dy };
        const rectBloco = blocoElAtual.getBoundingClientRect();
        const dim = { width: el.offsetWidth || 220, height: el.offsetHeight || 36 };
        const area = areaVisivel();

        const clamped = clampPosicaoPilula(targetPos, rectBloco, area, dim, 80);
        el.style.left = `${clamped.left}px`;
        el.style.top = `${clamped.top}px`;

        if (blocoIdAtual) {
          this._pillOffsetPorBloco = this._pillOffsetPorBloco || {};
          this._pillOffsetPorBloco[blocoIdAtual] = {
            relX: clamped.left - rectBloco.left,
            relY: clamped.top - rectBloco.top
          };
          this._ultimoBlocoPillId = blocoIdAtual;
        }

        e.preventDefault();
        e.stopPropagation();
      };

      const aoPointerUp = (e) => {
        if (!arrastando) return;
        arrastando = false;
        try {
          handle.releasePointerCapture(e.pointerId);
        } catch (_) {}
        e.preventDefault();
        e.stopPropagation();
      };

      handle.addEventListener('pointerdown', aoPointerDown);
      handle.addEventListener('pointermove', aoPointerMove);
      handle.addEventListener('pointerup', aoPointerUp);
      handle.addEventListener('pointercancel', aoPointerUp);
    };

    habilitarArrastePill(barra, () => ultimoBlocoSel);
    habilitarArrastePill(pillCaret, () => ultimoBlocoCaret);

    // Posiciona a barra junto da seleção: no celular (<=640px) ancora limpa no rodapé acima do teclado; no desktop flutua sobre a seleção.
    const posicionarBarra = (rect, blocoEl = null) => {
      const ehCelular = typeof window !== 'undefined' && window.matchMedia?.('(max-width: 640px)')?.matches;
      if (ehCelular) {
        barra.classList.add('ath-barra-sel-celular');
        barra.style.display = 'flex';
        const vv = window.visualViewport;
        const coberto = vv ? Math.max(0, window.innerHeight - (vv.height + vv.offsetTop)) : 0;
        const barraTeclado = document.querySelector('.rm-editor.ath-barra-no-teclado #athBarraRolagem');
        const altTecladoBar = barraTeclado ? Math.round(barraTeclado.getBoundingClientRect().height || 0) : 0;
        const baseBottom = Math.round(coberto + (altTecladoBar > 0 ? altTecladoBar + 6 : 10));
        barra.style.left = '8px';
        barra.style.right = '8px';
        barra.style.top = 'auto';
        barra.style.bottom = `${baseBottom}px`;
        barra.style.transform = 'none';
        barra.style.marginTop = '0';
        barra.style.setProperty('--ath-sel-cel-bottom', `${baseBottom + 46}px`);
        return true;
      }
      barra.classList.remove('ath-barra-sel-celular');
      barra.style.right = '';
      barra.style.bottom = '';
      if (!estaVisivel(rect)) { barra.style.display = 'none'; return false; }
      const area = areaVisivel();
      barra.style.display = 'flex';

      const bId = blocoEl?.dataset?.blocoId || this.blocoSelecionado?.id;
      const off = bId && this._pillOffsetPorBloco ? this._pillOffsetPorBloco[bId] : null;
      const rectBloco = blocoEl?.getBoundingClientRect();

      if (off && rectBloco) {
        const dim = { width: barra.offsetWidth || 420, height: barra.offsetHeight || 36 };
        const targetPos = { left: rectBloco.left + off.relX, top: rectBloco.top + off.relY };
        const clamped = clampPosicaoPilula(targetPos, rectBloco, area, dim, 80);
        barra.style.left = `${clamped.left}px`;
        barra.style.top = `${clamped.top}px`;
        barra.style.transform = 'none';
        barra.style.marginTop = '0';
        return true;
      }

      const larg = barra.offsetWidth || 420;
      const centro = rect.left + rect.width / 2;
      barra.style.left = `${Math.max(area.left + larg / 2 + 8, Math.min(area.right - larg / 2 - 8, centro))}px`;
      if (rect.top - (barra.offsetHeight || 40) - 12 < area.top) {
        barra.style.top = `${Math.min(rect.bottom, area.bottom - 50)}px`;
        barra.style.transform = 'translate(-50%, 0)';
        barra.style.marginTop = '8px';
      } else {
        barra.style.top = `${rect.top}px`;
        barra.style.transform = 'translate(-50%, -100%)';
        barra.style.marginTop = '-8px';
      }
      return true;
    };

    // Monitora seleção de texto e posição do cursor
    const atualizarPosicaoBarra = () => {
      if (this._idsParaUnir?.length >= 2 && pillUnir.style.display !== 'none') return;
      // Se houver qualquer modal aberto na tela, oculta barra contextual e pill flutuante
      if (document.querySelector('.ath-modal-backdrop') || document.querySelector('.ath-modal')) {
        barra.style.display = 'none';
        fecharDropdownsCtx();
        if (pillCaret) pillCaret.style.display = 'none';
        return;
      }
      // Com um menu da barra aberto ela não some, mas continua junto do texto (rolagem, redimensionamento, repaginação)
      if ((menuEstilo && !menuEstilo.hidden) || (menuSemantica && !menuSemantica.hidden)) {
        const r = this._ultimaSelecaoAtiva?.range;
        const rectSel = r && r.commonAncestorContainer?.isConnected ? r.getBoundingClientRect() : null;
        if (rectSel && rectSel.height > 0 && !posicionarBarra(rectSel, this._ultimaSelecaoAtiva?.editable?.closest('[data-bloco-id]'))) fecharDropdownsCtx(); // saiu da área visível: fecha o menu junto
        return;
      }

      // Menu de estilo da pílula do cursor aberto: a pílula fica onde está até escolher ou clicar fora
      if (menuPillEstilo && !menuPillEstilo.hidden && pillCaret?.style.display !== 'none') return;

      // Se o foco está dentro de um elemento interativo da própria barra, mantém aberta
      if (document.activeElement && barra.contains(document.activeElement)) {
        return;
      }

      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) {
        barra.style.display = 'none';
        fecharDropdownsCtx();
        if (pillCaret) pillCaret.style.display = 'none';
        return;
      }

      const range = sel.getRangeAt(0);
      const comum = range.commonAncestorContainer;
      const elPai = comum.nodeType === Node.ELEMENT_NODE ? comum : comum.parentElement;
      const editable = elPai?.closest('.ath-texto-editable, .ath-titulo-editable, [contenteditable="true"]');

      // Seleção que atravessa vários blocos de texto: oferece unir
      if (!sel.isCollapsed && !editable && this.container?.contains(comum)) {
        const ids = blocosDaSelecao(range);
        const rectU = range.getBoundingClientRect();
        if (ids.length >= 2 && rectU.height > 0 && estaVisivel(rectU)) {
          barra.style.display = 'none';
          if (pillCaret) pillCaret.style.display = 'none';
          this._idsParaUnir = ids;
          const area = areaVisivel();
          pillUnir.querySelector('#athRotuloUnir').textContent = `Unir ${ids.length} blocos`;
          pillUnir.style.display = 'flex';
          pillUnir.style.left = `${Math.max(area.left + 150, Math.min(area.right - 150, rectU.left + rectU.width / 2))}px`;
          pillUnir.style.top = `${rectU.top}px`;
          pillUnir.style.transform = 'translate(-50%, -100%)';
          pillUnir.style.marginTop = '-10px';
          return;
        }
      }
      pillUnir.style.display = 'none';

      if (!editable) {
        barra.style.display = 'none';
        fecharDropdownsCtx();
        if (pillCaret) pillCaret.style.display = 'none';
        return;
      }

      // Se há texto selecionado, exibe a barra completa com formatação e botão de dividir
      if (!sel.isCollapsed && sel.toString().trim()) {
        if (pillCaret) pillCaret.style.display = 'none';
        const rect = range.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const blocoEl = editable?.closest('[data-bloco-id]');
          const blocoId = blocoEl?.dataset?.blocoId || this.blocoSelecionado?.id;
          ultimoBlocoSel = blocoEl;
          if (blocoId && this._ultimoBlocoPillId && this._ultimoBlocoPillId !== blocoId) {
            this._pillOffsetPorBloco = {};
          }
          if (blocoId) this._ultimoBlocoPillId = blocoId;

          if (!posicionarBarra(rect, blocoEl)) return; // seleção rolada para fora da área do texto

          // Salva última seleção ativa para aplicar estilos pontuais mesmo com perda temporária de foco
          this._ultimaSelecaoAtiva = {
            range: range.cloneRange(),
            texto: sel.toString(),
            blocoId: blocoId,
            editable: editable
          };
          const blocoAtual = (blocoId && this.buscarBlocoPorId(blocoId)) || this.blocoSelecionado || null;
          if (blocoAtual) this.blocoSelecionado = blocoAtual;

          // Reflete o estilo ativo do trecho ou do bloco
          const rotuloEstiloEl = barra.querySelector('#athRotuloCtxEstilo');
          if (rotuloEstiloEl) {
            const spanEst = elPai.closest('.ath-estilo-span');
            const idAtivo = spanEst?.dataset.estiloId || blocoAtual?.estiloId;
            const estAtual = (this.doc.estilos || []).find(x => x.id === idAtivo) || this.estiloDoBloco?.(blocoAtual);
            rotuloEstiloEl.textContent = estAtual?.nome || 'Estilo';
          }
          atualizarEstadoBotoesFmt(range.commonAncestorContainer);

          return;
        }
      }

      // Se é apenas o cursor posicionado no texto (sem seleção), exibe a pílula [Dividir Bloco Aqui] [Citar Zotero]
      barra.style.display = 'none';
      if (sel.isCollapsed && editable) {
        let r = null;
        const rects = range.getClientRects();
        if (rects.length > 0 && rects[0].height > 0) {
          r = rects[0];
        } else {
          const b = range.getBoundingClientRect();
          if (b && b.height > 0 && (b.top > 0 || b.left > 0)) {
            r = b;
          } else {
            r = editable.getBoundingClientRect();
          }
        }
        const blocoEl = editable?.closest('[data-bloco-id]');
        const blocoId = blocoEl?.dataset?.blocoId || this.blocoSelecionado?.id;
        ultimoBlocoCaret = blocoEl;
        const blocoTrocou = Boolean(blocoId && this._ultimoBlocoPillId && this._ultimoBlocoPillId !== blocoId);
        if (blocoTrocou) {
          this._pillOffsetPorBloco = {};
        }
        if (blocoId) this._ultimoBlocoPillId = blocoId;

        if (r && !estaVisivel(r)) { if (pillCaret) pillCaret.style.display = 'none'; return; }
        if (r && pillCaret) {
          const rotuloPill = pillCaret.querySelector('#athRotuloPillEstilo');
          const blocoAtual = (blocoId && this.buscarBlocoPorId(blocoId)) || this.blocoSelecionado || null;
          const estPill = (this.doc.estilos || []).find(x => x.id === blocoAtual?.estiloId) || this.estiloDoBloco?.(blocoAtual);
          if (rotuloPill) rotuloPill.textContent = estPill?.nome || 'Estilo';
          if ((pillCaret.style.display === 'none' || blocoTrocou) && menuPillEstilo) {
            menuPillEstilo.hidden = true;
          }
          pillCaret.style.display = 'flex';
          const area = areaVisivel();
          const off = blocoId && this._pillOffsetPorBloco ? this._pillOffsetPorBloco[blocoId] : null;
          const rectBloco = blocoEl?.getBoundingClientRect();

          if (off && rectBloco) {
            const dim = { width: pillCaret.offsetWidth || 104, height: pillCaret.offsetHeight || 38 };
            const targetPos = { left: rectBloco.left + off.relX, top: rectBloco.top + off.relY };
            const clamped = clampPosicaoPilula(targetPos, rectBloco, area, dim, 80);
            pillCaret.style.left = `${clamped.left}px`;
            pillCaret.style.top = `${clamped.top}px`;
            pillCaret.style.transform = 'none';
            pillCaret.style.marginTop = '0';
          } else {
            const left = Math.max(area.left + 140, Math.min(area.right - 140, r.left + (r.width || 0) / 2));
            pillCaret.style.left = `${left}px`;
            if (r.top - 50 < area.top) {
              pillCaret.style.top = `${r.bottom}px`;
              pillCaret.style.transform = 'translate(-50%, 0)';
              pillCaret.style.marginTop = '8px';
            } else {
              pillCaret.style.top = `${r.top}px`;
              pillCaret.style.transform = 'translate(-50%, -100%)';
              pillCaret.style.marginTop = '-10px';
            }
          }
        }
      } else if (pillCaret) {
        pillCaret.style.display = 'none';
      }
    };

    document.addEventListener('selectionchange', atualizarPosicaoBarra, sinal);

    // Selecionar texto de VÁRIOS blocos arrastando o mouse: cada bloco é um campo editável à parte e o navegador não deixa a seleção
    // sair do campo onde o arrasto começou. Quando o ponteiro passa para outro bloco, os campos deixam de ser editáveis até soltar o
    // mouse; a seleção então atravessa os blocos e aparece a pílula "Unir blocos".
    let arrasto = null;
    document.addEventListener('mousedown', (e) => {
      const campo = e.button === 0 && this.container?.contains(e.target) ? e.target.closest?.('.ath-texto-editable') : null;
      arrasto = campo && !modoSomenteLeitura(this.modoTrabalho) ? { bloco: campo.closest('[data-bloco-id]'), liberado: false } : null;
    }, sinalCaptura);
    document.addEventListener('mousemove', (e) => {
      if (!arrasto || arrasto.liberado || !(e.buttons & 1)) return;
      const outro = e.target.closest?.('[data-bloco-id]');
      if (!outro || outro === arrasto.bloco) return;
      arrasto.liberado = true;
      this.container.querySelectorAll('.ath-texto-editable[contenteditable="true"]').forEach(x => { x.contentEditable = 'false'; x.dataset.arrastoRestaurar = '1'; });
    }, sinalCaptura);
    const fimDoArrasto = () => {
      if (arrasto?.liberado) {
        this.container?.querySelectorAll('[data-arrasto-restaurar]').forEach(x => { x.contentEditable = 'true'; delete x.dataset.arrastoRestaurar; });
        setTimeout(atualizarPosicaoBarra, 0);
      }
      arrasto = null;
    };
    document.addEventListener('mouseup', fimDoArrasto, sinalCaptura);
    window.addEventListener('blur', fimDoArrasto, sinal);
    // apertar o mouse (ou tocar) em qualquer lugar fora da pílula fecha o menu de estilo dela na hora — mesmo onde o clique
    // não chega ao documento (blocos que param a propagação) — e a pílula volta a acompanhar o cursor
    document.addEventListener('pointerdown', (e) => {
      if (menuPillEstilo && !menuPillEstilo.hidden && !pillCaret?.contains(e.target)) {
        menuPillEstilo.hidden = true;
        setTimeout(atualizarPosicaoBarra, 60);
      }
      // o mesmo para os menus da barra de seleção (estilo, IMRaD): clicar fora deles fecha na hora
      if (((menuEstilo && !menuEstilo.hidden) || (menuSemantica && !menuSemantica.hidden)) && !barra.contains(e.target)) {
        fecharDropdownsCtx();
        setTimeout(atualizarPosicaoBarra, 60);
      }
    }, sinalCaptura);
    document.addEventListener('click', (e) => {
      if (barra && !barra.contains(e.target) && !pillCaret?.contains(e.target)) { // clique na própria barra ou na pílula do cursor não fecha o menu que ela abriu
        fecharDropdownsCtx();
      }
      setTimeout(atualizarPosicaoBarra, 50);
    }, sinal);
    document.addEventListener('keyup', (e) => {
      // Esc ou a seleção desfeita pelo teclado (setas etc.) com um menu da barra aberto: fecha o menu e a barra segue a regra normal
      if ((menuEstilo && !menuEstilo.hidden) || (menuSemantica && !menuSemantica.hidden)) {
        const sel = window.getSelection();
        if (e.key === 'Escape' || (!barra.contains(e.target) && (!sel || sel.rangeCount === 0 || sel.isCollapsed))) fecharDropdownsCtx();
      }
      setTimeout(atualizarPosicaoBarra, 50);
    }, sinal);
    window.addEventListener('scroll', atualizarPosicaoBarra, sinalCaptura);
    window.addEventListener('resize', atualizarPosicaoBarra, sinal);
    // a folha é redesenhada (marcadores, estilos, repaginação, zoom): a barra reencontra a seleção e segue o texto
    let quadro = 0;
    const seguirTexto = () => { cancelAnimationFrame(quadro); quadro = requestAnimationFrame(atualizarPosicaoBarra); };
    const observador = typeof MutationObserver !== 'undefined' && this.container ? new MutationObserver(seguirTexto) : null;
    observador?.observe(this.container, { childList: true, subtree: true });
    barra._desligar = () => { ctrl.abort(); observador?.disconnect(); cancelAnimationFrame(quadro); };
  },

  aplicarEstiloNoTextoSelecionado(estiloId, barraEl = null) {
    if (!estiloId) return;
    const estilo = (this.doc.estilos || []).find(x => x.id === estiloId);
    if (!estilo) return;

    // vários blocos escolhidos (Ctrl/Shift + clique): o estilo vai para todos os blocos de texto da seleção
    const varios = (this._idsParaUnir || []).map(id => this.buscarBlocoPorId(id)).filter(b => b && ['paragrafo', 'titulo', 'subtitulo', 'texto', 'citacao'].includes(b.tipo));
    if ((this._idsParaUnir || []).length >= 2 && varios.length) {
      for (const b of varios) {
        b.estiloId = estilo.id;
        if (estilo.tipo === 'titulo' || estilo.id.startsWith('titulo')) {
          b.tipo = 'titulo';
          b.nivel = (estilo.id === 'titulo1' || estilo.id === 'titulo_1') ? 1 : (estilo.id === 'titulo2' || estilo.id === 'titulo_2') ? 2 : 3;
        }
        this.sessaoRealtime?.transmitirAtualizacaoBloco(b);
      }
      this.notificarMudanca();
      this.renderizar();
      return;
    }

    // Recupera a seleção ativa
    const sel = typeof window !== 'undefined' ? window.getSelection?.() : null;
    let range = null;
    if (sel && sel.rangeCount > 0 && !sel.isCollapsed && sel.toString().trim()) {
      range = sel.getRangeAt(0);
    } else if (this._ultimaSelecaoAtiva?.range && !this._ultimaSelecaoAtiva.range.collapsed && this._ultimaSelecaoAtiva.texto?.trim()) {
      range = this._ultimaSelecaoAtiva.range;
    }

    // Localiza o bloco correspondente
    let blocoId = this._ultimaSelecaoAtiva?.blocoId || this.blocoSelecionado?.id;
    let editable = this._ultimaSelecaoAtiva?.editable;

    if (range && !editable && typeof Node !== 'undefined') {
      const comum = range.commonAncestorContainer;
      const elPai = comum?.nodeType === Node.ELEMENT_NODE ? comum : comum?.parentElement;
      editable = elPai?.closest?.('.ath-texto-editable, .ath-titulo-editable, [contenteditable="true"]');
      const blocoEl = editable?.closest?.('[data-bloco-id]');
      if (blocoEl?.dataset?.blocoId) blocoId = blocoEl.dataset.blocoId;
    }

    let bloco = (this.doc.secoes || []).flatMap(s => s.blocos || []).find(b => b.id === blocoId) || this.blocoSelecionado;
    if (!this.blocoSelecionado && bloco) {
      this.blocoSelecionado = bloco;
    }

    // Propriedades tipográficas do estilo para aplicação inline
    const f = FONTES_SISTEMA[estilo.fonte] || FONTES_SISTEMA.nunito;
    const familiaCss = f.familia || 'sans-serif';
    const inlineProps = [
      `font-family: ${familiaCss}`,
      `font-size: ${estilo.tamanho_pt || 12}pt`,
      `font-weight: ${estilo.peso || 400}`,
      `color: ${estilo.cor || '#1F2733'}`
    ];
    if (estilo.italico) inlineProps.push('font-style: italic');
    else inlineProps.push('font-style: normal');
    if (estilo.sublinhado) inlineProps.push('text-decoration: underline');
    if (estilo.caixa_alta) inlineProps.push('text-transform: uppercase');
    if (estilo.versalete) inlineProps.push('font-variant: small-caps');
    if (estilo.espacamento_letras_em) inlineProps.push(`letter-spacing: ${estilo.espacamento_letras_em}em`);
    if (estilo.entrelinha) inlineProps.push(`line-height: ${estilo.entrelinha}`);
    const inlineCss = inlineProps.join('; ');

    // Se temos um trecho específico selecionado
    if (range && editable && !range.collapsed && range.toString().trim()) {
      try {
        const textoSel = range.toString().trim();
        const textoBloco = (editable.textContent || '').trim();

        // Se a seleção cobrir o bloco inteiro, aplica ao bloco todo
        if (textoSel.length > 0 && textoSel === textoBloco && bloco) {
          bloco.estiloId = estilo.id;
          if (estilo.tipo === 'titulo' || estilo.id.startsWith('titulo')) {
            bloco.tipo = 'titulo';
            bloco.nivel = (estilo.id === 'titulo1' || estilo.id === 'titulo_1') ? 1 : (estilo.id === 'titulo2' || estilo.id === 'titulo_2') ? 2 : 3;
          }
          this.notificarMudanca();
          this.renderizar();
        } else {
          // Aplica na parte selecionada (inline)
          const comum = range.commonAncestorContainer;
          const elPai = comum?.nodeType === Node.ELEMENT_NODE ? comum : comum?.parentElement;
          const spanExistente = elPai?.closest?.('.ath-estilo-span');

          if (spanExistente && spanExistente.textContent.trim() === textoSel) {
            spanExistente.dataset.estiloId = estilo.id;
            spanExistente.dataset.estiloNome = estilo.nome;
            spanExistente.style.cssText = inlineCss; // só exibição: ao salvar, o HTML guarda apenas o id do estilo
          } else {
            const fragment = range.extractContents();
            const span = document.createElement('span');
            span.className = 'ath-estilo-span';
            span.dataset.estiloId = estilo.id;
            span.dataset.estiloNome = estilo.nome;
            span.style.cssText = inlineCss;
            span.appendChild(fragment);
            range.insertNode(span);

            if (sel && typeof document !== 'undefined') {
              sel.removeAllRanges();
              const novoRange = document.createRange();
              novoRange.selectNodeContents(span);
              sel.addRange(novoRange);
            }
          }

          if (bloco && editable) {
            if (typeof this.gravarHtmlDoEditavel === 'function') this.gravarHtmlDoEditavel(editable);
            else bloco.texto = sanearHtmlTexto(editable.innerHTML);
            try { this.onSelecionarBloco(bloco, null); } catch (_) {} // o painel passa a listar os estilos do texto
          }
        }
      } catch (err) {
        console.warn('[Athenes] Falha ao envelopar trecho com estilo:', err);
        if (bloco) bloco.estiloId = estilo.id;
      }
    } else if (bloco) {
      // Sem seleção de trecho, aplica ao bloco inteiro
      bloco.estiloId = estilo.id;
      if (estilo.tipo === 'titulo' || estilo.id.startsWith('titulo')) {
        bloco.tipo = 'titulo';
        bloco.nivel = (estilo.id === 'titulo1' || estilo.id === 'titulo_1') ? 1 : (estilo.id === 'titulo2' || estilo.id === 'titulo_2') ? 2 : 3;
      }
      this.renderizar();
    }

    const barra = barraEl || (typeof document !== 'undefined' ? document.getElementById('athBarraContextoTexto') : null);
    if (barra) {
      const rotuloEl = barra.querySelector('#athRotuloCtxEstilo');
      if (rotuloEl) rotuloEl.textContent = estilo.nome;
      const menuEst = barra.querySelector('#athMenuContextEstilo');
      if (menuEst) menuEst.hidden = true;
    }
    const rotuloPill = typeof document !== 'undefined' ? document.getElementById('athRotuloPillEstilo') : null;
    if (rotuloPill) rotuloPill.textContent = estilo.nome;

    if (bloco) {
      this.sessaoRealtime?.transmitirAtualizacaoBloco(bloco);
      this.notificarMudanca();
      this.notificarMudancaRapida();
    }
  }
};
