// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Canvas de folhas mestras (estilo Affinity/InDesign): seleção com caixa de 8 alças e rotação,
 * arraste com guias magnéticas, réguas com guias puxáveis, inspetor numérico bidirecional (mm/cm/pt/px),
 * alinhar/distribuir, camadas, bloqueio, quadro de texto principal e atribuição de mestras por páginas.
 * Edita diretamente o `rascunho` da mestra (o chamador decide se confirma ou descarta).
 */

import {
  ANCORAS, normalizarElemento, criarElementoLivre, redimensionar, redimensionarComSnap, anguloPeloPonteiro, calcularSnap, alvosDeSnap, criarGuia,
  alinharElementos, distribuirElementos, mudarOrdemZ, reordenarCamadaParaIndice, ordemDeEmpilhamento, converterUnidade, pontoDeAncora, posicionarPorAncora,
  paraReferencia, deReferencia, normalizarMestraCanvas, normalizarGradeGuia, linhasDeGrade, normalizarRegrasMestra, quadroTextoPrimario, caixaEnvolvente
} from '../core/athenes_mestra_canvas.js';
import { elementosMestraHtml, renderizadoPeloCanvas, contextoVariaveisPagina } from '../core/athenes_mestra_render.js';
import { FONTES_SISTEMA } from '../core/athenes_estilos.js';
import { dimensoesPapelMm } from '../core/athenes_grid.js';
import { svgIcone } from './athenes_icones.js';
import { lerImagemComprimida } from './athenes_imagem_util.js';
import { mostrarAviso } from './athenes_aviso.js';

const PX_MM = 96 / 25.4;
let AREA_TRANSF = null; // elementos copiados (sobrevive entre mestras durante a sessão)
const novoIdElem = () => 'elem_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const VARIAVEIS = [['{pagina}', 'Nº da página'], ['{total}', 'Total de páginas'], ['{secao}', 'Seção'], ['{documento.titulo}', 'Título'], ['{data}', 'Data']];
const CSS = `
.ath-mc{position:fixed;inset:0;z-index:100000;background:#F4F7FB;display:flex;flex-direction:column;gap:12px;padding:12px;font:600 13px var(--glx-font,'Nunito',system-ui);color:#22344F}
.ath-mc *{box-sizing:border-box}
.ath-mc-top{display:flex;align-items:center;gap:6px;flex-wrap:nowrap;overflow-x:auto;padding:10px 12px;background:#FFD3AD;border:1.5px solid #22344F;border-radius:12px;scrollbar-width:thin}
.ath-mc-top [data-status]{color:#22344F!important;font-weight:800}
@media (max-width:1700px){.ath-mc-top [data-status]{display:none}}
.ath-mc-top>*{flex:none}
.ath-mc-top .sep{width:1.5px;height:26px;background:rgba(34,52,79,.3);margin:0 5px;border-radius:1px}
.ath-mc-b{height:36px;min-width:36px;padding:0 9px;white-space:nowrap;border:1.5px solid #22344F;border-radius:6px;background:#fff;cursor:pointer;font:700 13px var(--glx-font,inherit);color:#22344F;display:inline-flex;align-items:center;justify-content:center;gap:6px}
.ath-mc-b svg{width:17px;height:17px}
.ath-mc-b:hover:not(:disabled){background:#FFEBD9}.ath-mc-b:active:not(:disabled){transform:translateY(1px)}.ath-mc-b:disabled{opacity:.35;cursor:default}.ath-mc-b.on{background:#314F79;color:#fff;border-color:#22344F}
.ath-mc-b.pri{background:#314F79;color:#fff;border-color:#22344F}
.ath-mc-corpo{flex:1;min-height:0;display:grid;grid-template-columns:1fr 340px;gap:12px}
@media (max-width:760px){.ath-mc-corpo{grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,3fr) minmax(0,2fr)}}
.ath-mc-area{position:relative;overflow:hidden;background:#E8EEF6;border:1.5px solid #22344F;border-radius:12px}
.ath-mc-regua-h,.ath-mc-regua-v{position:absolute;background:#fff;z-index:5;color:#4A5A74;font:700 11px var(--glx-font,'Nunito',sans-serif);user-select:none;overflow:hidden}
.ath-mc-regua-h{left:26px;top:0;right:0;height:26px;border-bottom:1.5px solid #D5DEEA;cursor:s-resize}
.ath-mc-regua-v{left:0;top:26px;bottom:0;width:26px;border-right:1.5px solid #D5DEEA;cursor:e-resize}
.ath-mc-regua-h .zona,.ath-mc-regua-v .zona{position:absolute;background:#E6EFFA}
.ath-mc-regua-h .zona{top:0;bottom:0}.ath-mc-regua-v .zona{left:0;right:0}
.ath-mc-regua-h .t{position:absolute;bottom:0;width:0;border-left:1px solid #8C99AE}.ath-mc-regua-v .t{position:absolute;right:0;height:0;border-top:1px solid #8C99AE}
.ath-mc-regua-h .n{position:absolute;top:3px;transform:translateX(-50%);line-height:1}.ath-mc-regua-v .n{position:absolute;left:2px;transform:translateY(-50%) rotate(-90deg);transform-origin:center;line-height:1;width:22px;text-align:center}
.ath-mc-cant{position:absolute;left:0;top:0;width:26px;height:26px;background:#fff;z-index:6;border-right:1.5px solid #D5DEEA;border-bottom:1.5px solid #D5DEEA}
.ath-mc-cena{position:absolute;left:26px;top:26px;right:0;bottom:0;overflow:auto;display:flex;padding:40px}
.ath-mc-mesa{position:relative;margin:auto;flex:none}
.ath-mc-folha{position:relative;background:#fff;box-shadow:0 6px 20px rgba(0,0,0,.18);transform-origin:0 0;overflow:visible;user-select:none;touch-action:none}
.ath-mc-folha .ath-mc-margem{position:absolute;border:0.2mm dashed #6AA0D8;pointer-events:none;z-index:2}
.ath-mc-folha .ath-mc-guia{position:absolute;background:#E5484D;z-index:7;pointer-events:none}
.ath-mc-folha .ath-mc-guia.v{top:0;bottom:0;width:0.18mm}.ath-mc-folha .ath-mc-guia.h{left:0;right:0;height:0.18mm}
.ath-mc-folha .ath-mc-guia.smart{background:#E11D74}
.ath-mc-sel{position:absolute;z-index:9;border:0.3mm solid #2F7BD0;pointer-events:none}
.ath-mc-sel.multi{border-style:dashed}
.ath-mc-h{position:absolute;background:#fff;border:0.3mm solid #2F7BD0;pointer-events:auto;z-index:10}
.ath-mc-hrot{position:absolute;border-radius:50%;background:#2F7BD0;pointer-events:auto;cursor:grab;z-index:10}
.ath-mc-lateral{background:#E8EEF6;border:1.5px solid #22344F;border-radius:12px;padding:10px;gap:10px;overflow:auto;display:flex;flex-direction:column;scrollbar-width:thin;scrollbar-color:#C3CEDB transparent}
.ath-mc-sec{flex:none;padding:12px 14px;background:#fff;border:1.5px solid #22344F;border-radius:10px;display:flex;flex-direction:column;gap:9px}
.ath-mc-sec h4{margin:0;align-self:flex-start;padding-bottom:3px;border-bottom:2.5px solid #F5A15F;font:800 12px var(--glx-font,inherit);letter-spacing:.06em;text-transform:uppercase;color:#314F79}
.ath-mc-g2{display:grid;grid-template-columns:1fr 1fr;gap:8px}.ath-mc-g3{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.ath-mc label{display:flex;flex-direction:column;gap:4px;font:700 11.5px var(--glx-font,inherit);color:#4A5A74}
.ath-mc input[type=number],.ath-mc input[type=text],.ath-mc select,.ath-mc textarea{height:34px;width:100%;padding:0 9px;border:1.5px solid #C8D7E6;border-radius:8px;font:600 13px var(--glx-font,inherit);background:#fff;color:#22344F}
.ath-mc input:focus,.ath-mc select:focus,.ath-mc textarea:focus{outline:none;border-color:#314F79;box-shadow:0 0 0 3px rgba(49,79,121,.14)}
.ath-mc textarea{height:64px;padding:7px 9px;resize:vertical}.ath-mc input[type=color]{height:34px;width:100%;padding:2px;border:1.5px solid #C8D7E6;border-radius:8px}
.ath-mc-chk{flex-direction:row!important;align-items:center;gap:8px!important;font:600 13px var(--glx-font,inherit)!important;color:#22344F!important}.ath-mc-chk input{width:16px!important;height:16px!important;accent-color:#314F79}
.ath-mc-anc{display:grid;grid-template-columns:repeat(3,14px);gap:3px}.ath-mc-anc button{width:14px;height:14px;border:1px solid #9AB0C8;background:#fff;border-radius:3px;padding:0;cursor:pointer}.ath-mc-anc button.on{background:#314F79;border-color:#314F79}
.ath-mc-cam{display:flex;align-items:center;padding:4px 6px;border:1px solid transparent;border-radius:7px;cursor:grab}.ath-mc-cam:hover{background:#F1F5F9}.ath-mc-cam.on{background:#EAF1FA;border-color:#9DB9DA}.ath-mc-cam.arrastando{opacity:.45}.ath-mc-cam.alvo-cima{border-top:2px solid #314F79}.ath-mc-cam.alvo-baixo{border-bottom:2px solid #314F79}
.ath-mc-cam .n{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ath-mc-cam .t{flex:0 1 auto;min-width:0;margin:0 4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#4A5A74;font-size:11px}
.ath-mc-cam button{flex:none;width:28px;height:28px;display:grid;place-items:center;padding:0;border:0;border-radius:6px;background:none;cursor:pointer;color:#4A5A74}.ath-mc-cam button svg{width:14px;height:14px}.ath-mc-cam button:hover:not(:disabled){background:#FFEBD9;color:#22344F}.ath-mc-cam button:disabled{opacity:.3;cursor:default}
.ath-mc-regra{display:grid;grid-template-columns:minmax(0,1fr) 46px 46px 28px;gap:4px;align-items:center}
.ath-mc-regra .ath-mc-b{min-width:28px;height:28px;padding:0}
.ath-mc-zoom{position:absolute;right:22px;bottom:16px;z-index:7;display:flex;align-items:center;gap:2px;padding:3px;background:#fff;border:1.5px solid #22344F;border-radius:10px}
.ath-mc-zoom button{height:30px;min-width:30px;display:grid;place-items:center;border:0;border-radius:8px;background:transparent;color:#22344F;font:700 13px/1 var(--glx-font,'Nunito',sans-serif);cursor:pointer}
.ath-mc-zoom button[data-zoom]{min-width:52px}
.ath-mc-zoom button:hover{background:#FFEBD9}
@media (pointer:coarse){
.ath-mc-zoom{gap:0;padding:0}
.ath-mc-zoom button{position:relative;height:34px;min-width:44px}
.ath-mc-zoom button::before{content:'';position:absolute;inset:-5px 0}
.ath-mc-cam{flex-wrap:wrap}.ath-mc-cam .n{flex:1 1 100%}.ath-mc-cam .t{flex:1 1 0;margin-left:0}.ath-mc-cam button{width:44px;height:44px}
.ath-mc-regra{grid-template-columns:minmax(0,1fr) 46px 46px 44px}.ath-mc-regra .ath-mc-b{min-width:44px;height:44px}
}
.ath-mc-estilos{display:flex;gap:6px}
.ath-mc-tg{position:relative;width:38px;height:34px;display:inline-grid!important;place-items:center;border:1.5px solid #22344F;border-radius:6px;background:#fff;cursor:pointer;font:800 14px Georgia,serif;color:#22344F}
.ath-mc-tg input{position:absolute;opacity:0;pointer-events:none}
.ath-mc-tg:has(input:checked){background:#314F79;color:#fff}
.ath-mc-tg:hover{background:#FFEBD9}.ath-mc-tg:has(input:checked):hover{background:#22344F}
.ath-mc-previa{position:absolute;pointer-events:none;overflow:hidden;color:#22344F;opacity:.42;font:11pt/1.5 Georgia,'Times New Roman',serif;text-align:justify}
.ath-mc-previa h1,.ath-mc-previa h2{font-size:13pt;margin:0 0 3mm;font-weight:800}
.ath-mc-previa p{margin:0 0 2.5mm}
.ath-mc-vars{display:flex;flex-direction:column;border:1.5px solid #22344F;border-radius:8px;overflow:hidden}
.ath-mc-vars-tit{padding:6px 10px;background:#E8EEF6;border-bottom:1.5px solid #22344F;font:800 11px var(--glx-font,inherit);letter-spacing:.05em;text-transform:uppercase;color:#314F79}
.ath-mc-vars button{display:flex;align-items:center;gap:8px;height:32px;padding:0 10px;border:0;border-top:1px solid #E6EDF5;background:#fff;cursor:pointer;text-align:left;font:700 13px var(--glx-font,inherit);color:#22344F}
.ath-mc-vars button:first-of-type{border-top:0}
.ath-mc-vars button .mais{width:18px;height:18px;display:grid;place-items:center;border:1.5px solid #22344F;border-radius:5px;flex:none}.ath-mc-vars button .mais svg{width:11px;height:11px}
.ath-mc-vars button .r{flex:1}
.ath-mc-vars button code{font:600 11.5px ui-monospace,Consolas,monospace;color:#64748B}
.ath-mc-vars button:hover{background:#FFEBD9}.ath-mc-vars button:hover code{color:#22344F}
.ath-mc-menu{position:fixed;z-index:20;min-width:300px;background:#fff;border:1.5px solid #22344F;border-radius:8px;box-shadow:0 10px 30px rgba(34,52,79,.18);padding:6px;display:flex;flex-direction:column;gap:2px}
.ath-mc-menu button{text-align:left;padding:9px 11px;border:0;border-radius:6px;background:none;cursor:pointer;font:700 13px var(--glx-font,inherit);color:#22344F}
.ath-mc-menu button:hover{background:#FFEBD9}
.ath-mc-dica{font:600 12px var(--glx-font,inherit);color:#64748B;line-height:1.45}
`;

const IC = {"olho": "<svg viewBox=\"0 0 24 24\" width=\"14\" height=\"14\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/></svg>", "olho_off": "<svg viewBox=\"0 0 24 24\" width=\"14\" height=\"14\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M17.9 17.9A10.9 10.9 0 0 1 12 19C5 19 1 12 1 12a18.5 18.5 0 0 1 5.1-5.9M9.9 4.2A9.1 9.1 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.2 3.2M1 1l22 22\"/></svg>", "trancado": "<svg viewBox=\"0 0 24 24\" width=\"14\" height=\"14\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"4\" y=\"11\" width=\"16\" height=\"10\" rx=\"2\"/><path d=\"M8 11V7a4 4 0 0 1 8 0v4\"/></svg>", "aberto": "<svg viewBox=\"0 0 24 24\" width=\"14\" height=\"14\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"4\" y=\"11\" width=\"16\" height=\"10\" rx=\"2\"/><path d=\"M8 11V7a4 4 0 0 1 7.5-2\"/></svg>", "lixo": "<svg viewBox=\"0 0 24 24\" width=\"14\" height=\"14\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14\"/></svg>", "copiar": "<svg viewBox=\"0 0 24 24\" width=\"14\" height=\"14\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"9\" y=\"9\" width=\"12\" height=\"12\" rx=\"2\"/><path d=\"M5 15V5a2 2 0 0 1 2-2h8\"/></svg>", "ima": "<svg viewBox=\"0 0 24 24\" width=\"14\" height=\"14\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M6 3v8a6 6 0 0 0 12 0V3M6 7h4M14 7h4\"/></svg>"};
const sv = (d) => `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONES = {
  esquerda: sv('<path d="M4 3v18"/><rect x="8" y="6" width="12" height="4" rx="1"/><rect x="8" y="14" width="7" height="4" rx="1"/>'),
  centro: sv('<path d="M12 3v18"/><rect x="5" y="6" width="14" height="4" rx="1"/><rect x="8" y="14" width="8" height="4" rx="1"/>'),
  direita: sv('<path d="M20 3v18"/><rect x="4" y="6" width="12" height="4" rx="1"/><rect x="9" y="14" width="7" height="4" rx="1"/>'),
  topo: sv('<path d="M3 4h18"/><rect x="6" y="8" width="4" height="12" rx="1"/><rect x="14" y="8" width="4" height="7" rx="1"/>'),
  meio: sv('<path d="M3 12h18"/><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="8" width="4" height="8" rx="1"/>'),
  base: sv('<path d="M3 20h18"/><rect x="6" y="4" width="4" height="12" rx="1"/><rect x="14" y="9" width="4" height="7" rx="1"/>')
};
const ICO = {
  agrupar: sv('<rect x="3" y="3" width="8" height="8" rx="1"/><rect x="13" y="13" width="8" height="8" rx="1"/><path d="M2 2h3M2 2v3M22 22h-3M22 22v-3M22 2h-3M22 2v3M2 22h3M2 22v-3"/>'),
  desagrupar: sv('<rect x="3" y="3" width="8" height="8" rx="1"/><rect x="13" y="13" width="8" height="8" rx="1"/><path d="M15 5h4v4M9 19H5v-4"/>'),
  conteudo: sv('<rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M8 7h8M8 10h8M8 13h8M8 16h5"/>'),
  desfazer: sv('<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'), refazer: sv('<path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>'),
  imagem: sv('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>'),
  modelos: sv('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>'),
  forma: sv('<rect x="4" y="6" width="16" height="12" rx="1.5"/>'), elipse: sv('<circle cx="12" cy="12" r="8"/>'), filete: sv('<path d="M3 12h18"/>'),
  texto: sv('<path d="M5 6V4h14v2M12 4v16M9 20h6"/>'), quadro: sv('<rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M8 8h8M8 12h8M8 16h5"/>'),
  distH: sv('<path d="M3 4v16M21 4v16"/><rect x="9.5" y="7" width="5" height="10" rx="1"/>'), distV: sv('<path d="M4 3h16M4 21h16"/><rect x="7" y="9.5" width="10" height="5" rx="1"/>'),
  frente: sv('<rect x="3" y="3" width="11" height="11" rx="1" fill="currentColor" fill-opacity=".25"/><rect x="10" y="10" width="11" height="11" rx="1"/>'),
  tras: sv('<rect x="10" y="10" width="11" height="11" rx="1" fill="currentColor" fill-opacity=".25"/><rect x="3" y="3" width="11" height="11" rx="1"/>'),
  sobe: sv('<path d="M12 19V5M6 11l6-6 6 6"/>'), desce: sv('<path d="M12 5v14M6 13l6 6 6-6"/>'),
  zmenos: sv('<path d="M5 12h14"/>'), zmais: sv('<path d="M12 5v14M5 12h14"/>'), ajustar: sv('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>')
};
const rotulosAnc = { nw: 'Topo-esquerda', n: 'Topo', ne: 'Topo-direita', w: 'Esquerda', c: 'Centro', e: 'Direita', sw: 'Base-esquerda', s: 'Base', se: 'Base-direita' };

export class CanvasMestra {
  /**
   * @param {object} doc documento (para a lista de mestras e `atribuicoes_mestra`)
   * @param {object} rascunho mestra em edição (mutada diretamente)
   * @param {{onFechar?:Function}} opcoes
   */
  constructor(doc, rascunho, opcoes = {}) {
    this.doc = doc;
    this.r = normalizarMestraCanvas(rascunho);
    this.onFechar = opcoes.onFechar || (() => {});
    this.sel = new Set();
    this.unidade = 'mm';
    this.referencia = 'folha';
    this.ancora = 'nw';
    this.zoom = 1;
    this.verso = false;
    this.snap = true;
    this.guiasInteligentes = [];
    this.inserido = false;
    const dim = dimensoesPapelMm(this.r.formato, this.r.orientacao, this.r.dimensoes_personalizadas);
    this.W = dim.largura_mm; this.H = dim.altura_mm;
    this.montar();
  }

  // ───────────── geometria e coordenadas ─────────────
  get esc() { return this.zoom * 2.4; } // px por mm no ecrã (≈ 2,4 px/mm no zoom 100%)
  margens() { return this.r.margens_mm || { t: 25, r: 20, b: 20, l: 25 }; }
  geo() { return { larguraMm: this.W, alturaMm: this.H, margens: this.margens() }; }
  elementos() { return this.r.elementos_recorrentes; }
  porId(id) { return this.elementos().find(e => e.id === id); }
  selecionados() { return [...this.sel].map(id => this.porId(id)).filter(Boolean); }
  primario() { const s = this.selecionados(); return s.length === 1 ? s[0] : null; }
  paraMm(ev) {
    const r = this.folha.getBoundingClientRect();
    return { x: (ev.clientX - r.left) / (r.width / this.W), y: (ev.clientY - r.top) / (r.height / this.H) };
  }

  // ───────────── montagem ─────────────
  montar() {
    if (!document.getElementById('ath-mc-css')) {
      const st = document.createElement('style'); st.id = 'ath-mc-css'; st.textContent = CSS; document.head.appendChild(st);
    }
    const raiz = document.createElement('div');
    raiz.className = 'ath-mc'; raiz.tabIndex = -1;
    raiz.innerHTML = `
      <div class="ath-mc-top" data-top></div>
      <div class="ath-mc-corpo">
        <div class="ath-mc-area">
          <div class="ath-mc-cant"></div><div class="ath-mc-regua-h" data-regua="h"></div><div class="ath-mc-regua-v" data-regua="v"></div>
          <div class="ath-mc-cena" data-cena><div class="ath-mc-mesa" data-mesa><div class="ath-mc-folha" data-folha></div></div></div>
          <div class="ath-mc-zoom" role="group" aria-label="Zoom da folha">
            <button type="button" data-acao="zoom-menos" title="Reduzir zoom" aria-label="Reduzir zoom">${svgIcone('minimizar', 16)}</button>
            <button type="button" data-acao="zoom-ajustar" data-zoom title="Ajustar à tela (Ctrl + roda do mouse também dá zoom)">100%</button>
            <button type="button" data-acao="zoom-mais" title="Ampliar zoom" aria-label="Ampliar zoom">${svgIcone('mais', 16)}</button>
          </div>
        </div>
        <aside class="ath-mc-lateral" data-lateral></aside>
      </div>`;
    document.body.appendChild(raiz);
    this.raiz = raiz;
    this.folha = raiz.querySelector('[data-folha]');
    this.mesa = raiz.querySelector('[data-mesa]');
    this.cena = raiz.querySelector('[data-cena]');
    this.top = raiz.querySelector('[data-top]');
    this.lateral = raiz.querySelector('[data-lateral]');
    this.reguaH = raiz.querySelector('[data-regua="h"]');
    this.reguaV = raiz.querySelector('[data-regua="v"]');
    this.vincular();
    this.montarBarra();
    this.atualizarTudo();
    raiz.focus();
  }

  fechar() {
    document.removeEventListener('keydown', this.teclado, true);
    window.removeEventListener('resize', this.aoRedimensionar);
    this.raiz.remove();
    this.onFechar();
  }

  montarBarra() {
    const b = (acao, rot, tit, extra = '') => `<button type="button" class="ath-mc-b ${extra}" data-acao="${acao}" title="${tit}" aria-label="${tit}">${rot}</button>`;
    this.top.innerHTML = `
      ${b('fechar', `${svgIcone('voltar', 16)} Voltar`, 'Voltar ao editor da mestra (as alterações ficam no rascunho até salvar)', 'pri')}
      ${b('desfazer', ICO.desfazer, 'Desfazer (Ctrl+Z)')}${b('refazer', ICO.refazer, 'Refazer (Ctrl+Shift+Z)')}
      <span class="sep"></span>
      ${b('add-forma', ICO.forma, 'Adicionar retângulo')}${b('add-elipse', ICO.elipse, 'Adicionar elipse')}${b('add-linha', ICO.filete, 'Adicionar filete (linha)')}
      ${b('add-texto', ICO.texto, 'Adicionar texto com variáveis ({pagina}, {total}, {secao}, {data})')}${b('add-quadro', ICO.quadro, 'Quadro de texto principal (fluxo do corpo do documento)')}
      ${b('add-imagem', ICO.imagem, 'Adicionar imagem / logotipo')}
      ${b('modelos', ICO.modelos + ' Prontos', 'Cabeçalhos, rodapés e números de página prontos')}
      <span class="sep"></span>
      ${Object.entries(ICONES).map(([k, i]) => b('al-' + k, i, 'Alinhar: ' + k)).join('')}
      ${b('dist-h', ICO.distH, 'Distribuir horizontalmente (3 ou mais)')}${b('dist-v', ICO.distV, 'Distribuir verticalmente (3 ou mais)')}
      <span class="sep"></span>
      ${b('z-frente', ICO.frente, 'Trazer para frente')}${b('z-avancar', ICO.sobe, 'Avançar um nível')}${b('z-recuar', ICO.desce, 'Recuar um nível')}${b('z-tras', ICO.tras, 'Enviar para trás')}
      <span class="sep"></span>
      ${b('agrupar', ICO.agrupar, 'Agrupar (Ctrl+G)')}${b('desagrupar', ICO.desagrupar, 'Desagrupar (Ctrl+Shift+G)')}
      <span class="sep"></span>
      ${b('bloquear', IC.trancado, 'Bloquear/desbloquear elemento')}${b('duplicar', svgIcone('copiar', 15), 'Duplicar (Ctrl+D)')}${b('excluir', svgIcone('lixeira', 15), 'Excluir (Delete)')}
      <span class="sep"></span>
      ${b('conteudo', ICO.conteudo, 'Mostrar o texto do documento por trás da mestra', this.verConteudo ? 'on' : '')}${b('snap', IC.ima, 'Ímã: guias magnéticas (segure Alt para ignorar)', this.snap ? 'on' : '')}${b('grade', svgIcone('guia_grade', 15), 'Mostrar grade guia', this.r.grade_guia?.visivel ? 'on' : '')}
      <span style="flex:1"></span>
      <span style="color:#64748B;white-space:nowrap" data-status></span>`;
  }

  // ───────────── desenho ─────────────
  atualizarTudo() { this.desenhar(); this.painel(); this.atualizarBarra(); this.registrar(); }

  // ───────────── desfazer / refazer ─────────────
  /** Guarda um retrato da mestra quando algo mudou (chamado após cada ação, arraste ou edição confirmada). */
  registrar() {
    const atual = JSON.stringify(this.r);
    if (this._ultimo === undefined) { this._ultimo = atual; this.pilhaDesfazer = []; this.pilhaRefazer = []; return; }
    if (atual === this._ultimo) return;
    this.pilhaDesfazer.push(this._ultimo); if (this.pilhaDesfazer.length > 100) this.pilhaDesfazer.shift();
    this.pilhaRefazer = []; this._ultimo = atual; this.atualizarBarra();
  }

  restaurar(json) {
    const novo = JSON.parse(json);
    Object.keys(this.r).forEach(k => delete this.r[k]); Object.assign(this.r, novo); // mesmo objeto: o chamador mantém a referência
    this._ultimo = json;
    this.sel = new Set([...this.sel].filter(id => this.porId(id)));
    this.desenhar(); this.painel(); this.atualizarBarra();
  }

  desfazer() { this.registrar(); if (!this.pilhaDesfazer?.length) return; this.pilhaRefazer.push(this._ultimo); this.restaurar(this.pilhaDesfazer.pop()); }
  refazer() { if (!this.pilhaRefazer?.length) return; this.pilhaDesfazer.push(this._ultimo); this.restaurar(this.pilhaRefazer.pop()); }

  // ───────────── copiar / colar ─────────────
  copiar() { const s = this.selecionados(); if (s.length) AREA_TRANSF = JSON.parse(JSON.stringify(s)); }
  colar() {
    if (!AREA_TRANSF?.length) return;
    const mesmaPosicao = AREA_TRANSF.some(c => !this.porId(c.id)); // vindo de outra mestra: cola no mesmo lugar
    const novos = this.remapearGrupos(AREA_TRANSF.map(c => ({ ...JSON.parse(JSON.stringify(c)), id: novoIdElem(), bloqueado: false, x_mm: c.x_mm + (mesmaPosicao ? 0 : 5), y_mm: c.y_mm + (mesmaPosicao ? 0 : 5) })));
    AREA_TRANSF = novos.map(c => JSON.parse(JSON.stringify(c))); // colar de novo desloca mais 5 mm
    novos.forEach(c => { this.elementos().push(c); mudarOrdemZ(this.elementos(), c.id, 'frente'); });
    this.sel = new Set(novos.map(c => c.id)); this.atualizarTudo();
  }

  atualizarBarra() {
    const sels = this.selecionados();
    const tem = sels.length > 0; const um = sels.length === 1;
    const set = (a, on) => { const x = this.top.querySelector(`[data-acao="${a}"]`); if (x) x.disabled = !on; };
    ['excluir', 'duplicar', 'bloquear', 'z-frente', 'z-avancar', 'z-recuar', 'z-tras'].forEach(a => set(a, tem));
    Object.keys(ICONES).forEach(k => set('al-' + k, tem));
    set('desfazer', !!this.pilhaDesfazer?.length || (this._ultimo !== undefined && JSON.stringify(this.r) !== this._ultimo)); set('refazer', !!this.pilhaRefazer?.length);
    set('agrupar', sels.length >= 2); set('desagrupar', sels.some(e => e.grupo));
    const ct = this.top.querySelector('[data-acao="conteudo"]'); if (ct) ct.classList.toggle('on', !!this.verConteudo);
    set('dist-h', sels.length >= 3); set('dist-v', sels.length >= 3);
    const sn = this.top.querySelector('[data-acao="snap"]'); if (sn) sn.classList.toggle('on', this.snap);
    const bl = this.top.querySelector('[data-acao="bloquear"]');
    if (bl) { bl.innerHTML = um && sels[0].bloqueado ? IC.aberto : IC.trancado; bl.title = um && sels[0].bloqueado ? 'Desbloquear elemento' : 'Bloquear elemento'; }
    const gr = this.top.querySelector('[data-acao="grade"]'); if (gr) gr.classList.toggle('on', !!this.r.grade_guia?.visivel);
    this.raiz.querySelector('[data-zoom]').textContent = `${Math.round(this.zoom * 100)}%`;
  }

  desenhar() {
    const s = this.esc / PX_MM; // CSS mm → escala
    const f = this.folha;
    f.style.width = `${this.W}mm`; f.style.height = `${this.H}mm`;
    f.style.transform = `scale(${s})`;
    this.mesa.style.width = `${this.W * this.esc}px`; this.mesa.style.height = `${this.H * this.esc}px`;
    const m = this.margens();
    const q = quadroTextoPrimario(this.r);
    const guias = (this.r.guias || []).map((g, i) => `<div class="ath-mc-guia ${g.eixo}" style="${g.eixo === 'v' ? `left:${g.pos_mm}mm` : `top:${g.pos_mm}mm`}" data-guia="${i}"></div>`).join('');
    const smart = this.guiasInteligentes.map(g => `<div class="ath-mc-guia smart ${g.eixo}" style="${g.eixo === 'v' ? `left:${g.pos_mm}mm` : `top:${g.pos_mm}mm`}"></div>`).join('');
    const margem = q ? '' : `<div class="ath-mc-margem" style="left:${m.l}mm;top:${m.t}mm;right:${m.r}mm;bottom:${m.b}mm"></div>`;
    const html = elementosMestraHtml(this.r, { numero: this.verso ? 2 : 1 }, this.geo(), this.contextoVariaveis(), { editor: true });
    f.innerHTML = `${this.gradeHtml()}${margem}${this.legadosHtml()}${this.verConteudo ? this.previaConteudoHtml() : ''}<div data-els style="position:absolute;inset:0">${html}</div>${guias}${smart}${this.selecaoHtml()}`;
    this.desenharReguas();
    const st = this.top.querySelector('[data-status]');
    if (st) st.textContent = this.verso ? 'Verso (somente leitura)' : `${this.W} × ${this.H} mm`;
  }

  /** Variáveis com os dados reais do documento (cai para exemplos quando falta algo). */
  contextoVariaveis() {
    const d = this.doc || {};
    const sec = (d.secoes || [])[0];
    const ctx = contextoVariaveisPagina(d, { numero: this.verso ? 2 : 1, secaoId: sec?.id }, (d.paginas || []).length || 10);
    ctx.secao = ctx.secao || sec?.nome || sec?.titulo || 'Seção';
    ctx.documento.titulo = ctx.documento.titulo || 'Título do documento';
    return ctx;
  }

  /** Texto do próprio documento, esmaecido, na área do corpo (quadro de texto ou margens) — só referência visual. */
  previaConteudoHtml() {
    const limpar = (h) => String(h || '').replace(/<br\s*\/?>/gi, ' ').replace(/<\/(p|div|li)>/gi, ' ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
    const escH = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    let partes = []; let chars = 0;
    for (const sec of (this.doc?.secoes || [])) {
      for (const b of (sec.blocos || [])) {
        const t = limpar(b.texto ?? b.conteudo ?? b.html ?? '');
        if (!t) continue;
        partes.push(b.tipo === 'titulo' ? `<h2>${escH(t)}</h2>` : `<p>${escH(t)}</p>`);
        chars += t.length; if (chars > 6000) break;
      }
      if (chars > 6000) break;
    }
    if (!partes.length) {
      const lorem = 'O corpo do documento aparece aqui. Este texto de exemplo mostra como os parágrafos ocupam a área definida pelas margens ou pelo quadro de texto principal da mestra, para você conferir cabeçalhos, rodapés e elementos decorativos em relação ao conteúdo. ';
      partes = ['<h2>Título da seção</h2>', ...Array.from({ length: 8 }, () => `<p>${lorem}${lorem}</p>`)];
    }
    const q = quadroTextoPrimario(this.r); const m = this.margens();
    const caixa = q ? `left:${q.x_mm}mm;top:${q.y_mm}mm;width:${q.largura_mm}mm;height:${q.altura_mm}mm;column-count:${q.colunas || 1};column-gap:${q.gap_mm ?? 4.5}mm;`
      : `left:${m.l}mm;top:${m.t}mm;right:${m.r}mm;bottom:${m.b}mm;`;
    return `<div class="ath-mc-previa" style="${caixa}">${partes.join('')}</div>`;
  }

  /** Malha regular (gradiente em mm) e colunas/linhas de layout; fica atrás dos elementos. */
  gradeHtml() {
    const g = this.r.grade_guia;
    if (!g?.visivel) return '';
    let h = '';
    if (g.passo_mm >= 1) {
      const c = 'rgba(47,123,208,.38)';
      h += `<div style="position:absolute;inset:0;pointer-events:none;background-image:linear-gradient(to right,${c} 0.22mm,transparent 0.22mm),linear-gradient(to bottom,${c} 0.22mm,transparent 0.22mm);background-size:${g.passo_mm}mm ${g.passo_mm}mm"></div>`;
    }
    const m = this.margens();
    const l = linhasDeGrade({ ...g, passo_mm: 0 }, this.W, this.H, m);
    const faixas = (arr, eixo) => {
      let o = '';
      for (let i = 0; i + 1 < arr.length; i += 2) {
        const pos = eixo === 'v'
          ? `left:${arr[i]}mm;width:${arr[i + 1] - arr[i]}mm;top:${m.t}mm;bottom:${m.b}mm`
          : `top:${arr[i]}mm;height:${arr[i + 1] - arr[i]}mm;left:${m.l}mm;right:${m.r}mm`;
        o += `<div style="position:absolute;pointer-events:none;background:rgba(225,29,116,.07);border:0.12mm solid rgba(225,29,116,.35);${pos}"></div>`;
      }
      return o;
    };
    return h + faixas(l.v, 'v') + faixas(l.h, 'h');
  }

  /** Elementos legados (tarja, rótulo, marca d'água): só referência visual; editados no painel clássico. */
  legadosHtml() {
    return this.elementos().filter(e => !renderizadoPeloCanvas(e)).map(e => {
      const cor = e.cor || '#314F79';
      if (e.tipo === 'tarja') {
        const a = e.altura_mm || 8;
        const pos = e.posicao === 'topo' ? `top:0;left:0;right:0;height:${a}mm` : e.posicao === 'base' ? `bottom:0;left:0;right:0;height:${a}mm` : `top:0;bottom:0;left:0;width:${a}mm`;
        return `<div style="position:absolute;${pos};background:${cor};opacity:.55;pointer-events:none" title="Tarja (editar no painel clássico)"></div>`;
      }
      if (e.tipo === 'rotulo_estatico') return `<div style="position:absolute;top:${e.y_mm || 12}mm;left:${this.margens().l}mm;right:${this.margens().r}mm;text-align:center;font:800 ${e.tamanho_pt || 10}pt sans-serif;color:${cor};opacity:.6;pointer-events:none">${(e.texto || '').replace(/</g, '&lt;')}</div>`;
      return `<div style="position:absolute;top:50%;left:50%;transform:translate(-50%,-50%) rotate(-35deg);font:900 32pt sans-serif;color:${cor};opacity:${e.opacidade || 0.12};pointer-events:none;white-space:nowrap">${(e.texto || '').replace(/</g, '&lt;')}</div>`;
    }).join('');
  }

  selecaoHtml() {
    if (this.verso) return '';
    const sels = this.selecionados().filter(e => e.visivel !== false);
    if (!sels.length) return '';
    const hpx = 7 / this.esc; // 7px em mm
    const caixa = (e, cls) => {
      const rot = e.rotacao_graus ? `transform:rotate(${e.rotacao_graus}deg);transform-origin:50% 50%;` : '';
      return `<div class="ath-mc-sel ${cls}" style="left:${e.x_mm}mm;top:${e.y_mm}mm;width:${e.largura_mm}mm;height:${e.altura_mm}mm;${rot}">`;
    };
    if (sels.length > 1) return sels.map(e => `${caixa(e, 'multi')}</div>`).join('');
    const e = sels[0];
    let h = '';
    if (!e.bloqueado) {
      const pos = { nw: [0, 0], n: [50, 0], ne: [100, 0], e: [100, 50], se: [100, 100], s: [50, 100], sw: [0, 100], w: [0, 50] };
      const cur = { nw: 'nwse', n: 'ns', ne: 'nesw', e: 'ew', se: 'nwse', s: 'ns', sw: 'nesw', w: 'ew' };
      h = Object.entries(pos).map(([k, [px, py]]) => `<div class="ath-mc-h" data-alca="${k}" style="left:calc(${px}% - ${hpx / 2}mm);top:calc(${py}% - ${hpx / 2}mm);width:${hpx}mm;height:${hpx}mm;cursor:${cur[k]}-resize"></div>`).join('');
      h += `<div class="ath-mc-hrot" data-alca="rot" title="Girar (Shift = 90°)" style="left:calc(50% - ${hpx / 1.5}mm);top:${-hpx * 3.4}mm;width:${hpx * 1.3}mm;height:${hpx * 1.3}mm"></div>`;
      h += `<div style="position:absolute;left:calc(50% - 0.1mm);top:${-hpx * 2.2}mm;width:0.2mm;height:${hpx * 2.2}mm;background:#2F7BD0"></div>`;
    }
    return `${caixa(e, '')}${h}</div>`;
  }

  desenharReguas() {
    // como a régua do editor: faixa das margens destacada, traço curto a cada passo e número só nos traços longos
    const esc = this.esc;
    const passo = esc * 5 >= 14 ? 5 : esc * 10 >= 14 ? 10 : 20; // traço a cada passo; número a cada 2 passos (nunca colados)
    const ox = this.mesa.offsetLeft - this.cena.scrollLeft; const oy = this.mesa.offsetTop - this.cena.scrollTop;
    const m = this.margens();
    let h = `<div class="zona" style="left:${ox + m.l * esc}px;width:${(this.W - m.l - m.r) * esc}px"></div>`;
    let v = `<div class="zona" style="top:${oy + m.t * esc}px;height:${(this.H - m.t - m.b) * esc}px"></div>`;
    for (let mm = 0; mm <= this.W; mm += passo) {
      const longo = mm % (passo * 2) === 0;
      h += `<span class="t" style="left:${ox + mm * esc}px;height:${longo ? 9 : 5}px"></span>${longo ? `<span class="n" style="left:${ox + mm * esc}px">${mm}</span>` : ''}`;
    }
    for (let mm = 0; mm <= this.H; mm += passo) {
      const longo = mm % (passo * 2) === 0;
      v += `<span class="t" style="top:${oy + mm * esc}px;width:${longo ? 9 : 5}px"></span>${longo ? `<span class="n" style="top:${oy + mm * esc}px">${mm}</span>` : ''}`;
    }
    this.reguaH.innerHTML = h; this.reguaV.innerHTML = v;
  }

  // ───────────── painel lateral ─────────────
  numeroDe(mm) { return Math.round(converterUnidade(mm, 'mm', this.unidade) * 100) / 100; }
  paraMmDe(v) { return converterUnidade(v, this.unidade, 'mm'); }

  painel() {
    const e = this.primario();
    const sels = this.selecionados();
    const un = this.unidade;
    const num = (id, rot, val, extra = '') => `<label>${rot}<input type="number" step="any" data-f="${id}" value="${val}" ${extra}></label>`;
    let insp = '';
    if (e) {
      const ref = paraReferencia(e, this.referencia, this.margens());
      const ap = pontoDeAncora({ ...e, x_mm: ref.x, y_mm: ref.y }, this.ancora);
      insp = `
        <div class="ath-mc-sec"><h4>Transformar</h4>
          <div class="ath-mc-g2">
            <label>Unidade<select data-f="unidade">${['mm', 'cm', 'pt', 'px'].map(u => `<option ${u === un ? 'selected' : ''}>${u}</option>`).join('')}</select></label>
            <label>Origem<select data-f="referencia"><option value="folha" ${this.referencia === 'folha' ? 'selected' : ''}>Folha</option><option value="margem" ${this.referencia === 'margem' ? 'selected' : ''}>Margem</option></select></label>
          </div>
          <div style="display:flex;gap:10px;align-items:center">
            <div class="ath-mc-anc" title="Ponto de referência de X/Y">${ANCORAS.map(a => `<button type="button" data-anc="${a}" class="${a === this.ancora ? 'on' : ''}" title="${rotulosAnc[a]}"></button>`).join('')}</div>
            <div class="ath-mc-g2" style="flex:1">${num('x', 'X (' + un + ')', this.numeroDe(ap.x))}${num('y', 'Y (' + un + ')', this.numeroDe(ap.y))}</div>
          </div>
          <div class="ath-mc-g2">${num('w', 'Largura', this.numeroDe(e.largura_mm), 'min="0"')}${num('h', 'Altura', this.numeroDe(e.altura_mm), 'min="0"')}</div>
          <div class="ath-mc-g2">${num('rot', 'Rotação (°)', e.rotacao_graus)}
            <label class="ath-mc-chk" style="margin-top:14px"><input type="checkbox" data-f="prop" ${e.travar_proporcao ? 'checked' : ''}> Travar proporção</label></div>
          <div style="display:flex;gap:4px">${[0, 90, 180, 270].map(g => `<button type="button" class="ath-mc-b" data-rot="${g}" style="flex:1;padding:0">${g}°</button>`).join('')}</div>
          <label class="ath-mc-chk"><input type="checkbox" data-f="bloq" ${e.bloqueado ? 'checked' : ''}> Bloquear (evita seleção acidental)</label>
        </div>
        ${this.painelTipo(e)}`;
    } else if (sels.length > 1) {
      const grupo = sels[0].grupo && sels.every(x => x.grupo === sels[0].grupo);
      insp = `<div class="ath-mc-sec"><h4>${grupo ? 'Grupo · ' : ''}${sels.length} elementos</h4>${grupo ? '<div class="ath-mc-dica">Clique move o grupo inteiro; segure Alt para pegar só um item. Ctrl+Shift+G desagrupa.</div>' : '<div class="ath-mc-dica">Ctrl+G agrupa estes elementos.</div>'}<div class="ath-mc-dica">Use a barra superior para alinhar/distribuir. Segure Shift ao clicar para somar à seleção.</div></div>`;
    } else {
      insp = `<div class="ath-mc-sec"><h4>Nada selecionado</h4><div class="ath-mc-dica">Clique num elemento para editar. Arraste das réguas para criar guias; arraste de volta para remover. Ctrl+roda = zoom.</div></div>`;
    }
    const q = quadroTextoPrimario(this.r);
    const gd = normalizarGradeGuia(this.r.grade_guia);
    this.lateral.innerHTML = `${insp}
      <div class="ath-mc-sec"><h4>Camadas</h4><div data-camadas style="display:flex;flex-direction:column;gap:2px;max-height:190px;overflow:auto">${this.camadasHtml()}</div></div>
      <div class="ath-mc-sec"><h4>Grade guia</h4>
        <label class="ath-mc-chk"><input type="checkbox" data-gd="visivel" ${gd.visivel ? 'checked' : ''}> Mostrar grade na folha</label>
        <label class="ath-mc-chk"><input type="checkbox" data-gd="snap" ${gd.snap ? 'checked' : ''}> Ímã na grade</label>
        <div class="ath-mc-g2"><label>Malha (mm, 0 = sem)<input type="number" min="0" max="100" step="1" data-gd="passo_mm" value="${gd.passo_mm}"></label>
          <label>Calha (mm)<input type="number" min="0" max="30" step="0.5" data-gd="calha_mm" value="${gd.calha_mm}"></label></div>
        <div class="ath-mc-g2"><label>Colunas<input type="number" min="0" max="24" data-gd="colunas" value="${gd.colunas}"></label>
          <label>Linhas<input type="number" min="0" max="24" data-gd="linhas" value="${gd.linhas}"></label></div>
        <div class="ath-mc-dica">Colunas e linhas dividem a área das margens; os elementos encaixam nas bordas.</div></div>
      <div class="ath-mc-sec"><h4>Páginas frente e verso</h4>
        <label class="ath-mc-chk"><input type="checkbox" data-f="espelhada" ${this.r.espelhada ? 'checked' : ''}> Mestra espelhada (verso invertido)</label>
        <div style="display:flex;gap:4px"><button type="button" class="ath-mc-b ${!this.verso ? 'on' : ''}" data-verso="0" style="flex:1">Reto</button><button type="button" class="ath-mc-b ${this.verso ? 'on' : ''}" data-verso="1" style="flex:1" ${this.r.espelhada ? '' : 'disabled'}>Verso</button></div>
      </div>
      <div class="ath-mc-sec"><h4>Aplicar mestras às páginas</h4>${this.regrasHtml()}</div>
      <div class="ath-mc-sec"><div class="ath-mc-dica">${q ? 'O corpo do texto flui dentro do quadro de texto (margens definidas por ele).' : 'Sem quadro de texto: o corpo usa as margens da mestra.'}</div></div>`;
  }

  painelTipo(e) {
    const cor = (c, d) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : d);
    if (e.tipo === 'texto') {
      const pesoAtual = Number(e.peso) || (e.negrito ? 700 : 400);
      const pesos = [[300, 'Fino (300)'], [400, 'Regular (400)'], [500, 'Médio (500)'], [600, 'Seminegrito (600)'], [700, 'Negrito (700)'], [800, 'Extranegrito (800)'], [900, 'Preto (900)']];
      const alins = [['esquerda', 'Esquerda'], ['centro', 'Centro'], ['direita', 'Direita'], ['justificado', 'Justificado']];
      return `<div class="ath-mc-sec"><h4>Texto</h4>
        <label>Conteúdo<textarea data-p="texto">${(e.texto || '').replace(/</g, '&lt;')}</textarea></label>
        <div class="ath-mc-vars"><div class="ath-mc-vars-tit">Inserir variável</div>${VARIAVEIS.map(([v, r]) => `<button type="button" data-var="${v}" title="Inserir ${v} no texto"><span class="mais">${svgIcone('mais', 11)}</span><span class="r">${r}</span><code>${v}</code></button>`).join('')}</div>
        <div class="ath-mc-g2"><label>Tamanho (pt)<input type="number" step="0.5" data-p="tamanho_pt" value="${e.tamanho_pt || 10}"></label>
          <label>Cor<input type="color" data-p="cor" value="${cor(e.cor, '#314F79')}"></label></div>
        <label>Fonte<select data-p="fonte"><option value="">Padrão do documento</option>${Object.values(FONTES_SISTEMA).map(f => `<option value="${f.id}" ${f.id === e.fonte ? 'selected' : ''}>${f.rotulo}</option>`).join('')}</select></label>
        <div class="ath-mc-g2"><label>Peso<select data-p="peso">${pesos.map(([v, r]) => `<option value="${v}" ${v === pesoAtual ? 'selected' : ''}>${r}</option>`).join('')}</select></label>
          <label>Alinhar<select data-p="alinhamento">${alins.map(([v, r]) => `<option value="${v}" ${v === (e.alinhamento || 'esquerda') ? 'selected' : ''}>${r}</option>`).join('')}</select></label></div>
        <div class="ath-mc-g2"><label>Espaço entre letras (pt)<input type="number" step="0.1" data-p="espacamento_pt" value="${e.espacamento_pt || 0}"></label>
          <label>Entrelinha<input type="number" min="0.8" max="3" step="0.05" data-p="entrelinha" value="${e.entrelinha || 1.25}"></label></div>
        <div class="ath-mc-estilos">
          <label class="ath-mc-tg" title="Negrito"><input type="checkbox" data-pc="negrito" ${pesoAtual >= 700 ? 'checked' : ''}><b>N</b></label>
          <label class="ath-mc-tg" title="Itálico"><input type="checkbox" data-pc="italico" ${e.italico ? 'checked' : ''}><i>I</i></label>
          <label class="ath-mc-tg" title="Sublinhado"><input type="checkbox" data-pc="sublinhado" ${e.sublinhado ? 'checked' : ''}><u>S</u></label>
          <label class="ath-mc-tg" title="Tudo em maiúsculas"><input type="checkbox" data-pc="maiusculas" ${e.maiusculas ? 'checked' : ''}>AA</label>
        </div></div>`;
    }
    if (e.tipo === 'forma') {
      return `<div class="ath-mc-sec"><h4>Forma</h4>
        <div class="ath-mc-g2"><label>Tipo<select data-p="forma">${['retangulo', 'elipse', 'linha'].map(a => `<option ${a === e.forma ? 'selected' : ''}>${a}</option>`).join('')}</select></label>
        <label>Opacidade<input type="number" min="0" max="1" step="0.05" data-p="opacidade" value="${e.opacidade ?? 1}"></label></div>
        <div class="ath-mc-g3"><label>Borda<input type="color" data-p="borda_cor" value="${cor(e.borda_cor, '#314F79')}"></label>
        <label>Espessura (mm)<input type="number" min="0" step="0.1" data-p="borda_mm" value="${e.borda_mm ?? 0.3}"></label>
        <label>Raio (mm)<input type="number" min="0" step="0.5" data-p="raio_mm" value="${e.raio_mm ?? 0}"></label></div>
        <label>Preenchimento<input type="color" data-p="fundo" value="${cor(e.fundo, '#E8EEF6')}"></label>
        <label class="ath-mc-chk"><input type="checkbox" data-sem-fundo ${e.fundo === 'transparent' ? 'checked' : ''}> Sem preenchimento</label></div>`;
    }
    if (e.tipo === 'quadro_texto') {
      const primario = quadroTextoPrimario(this.r)?.id === e.id;
      return `<div class="ath-mc-sec"><h4>Quadro de texto</h4>
        <label class="ath-mc-chk"><input type="checkbox" data-f="primario" ${primario ? 'checked' : ''}> Fluxo principal do corpo</label>
        <div class="ath-mc-g2"><label>Colunas<input type="number" min="1" max="4" data-p="colunas" value="${e.colunas || 1}"></label><label>Espaço (mm)<input type="number" min="0" step="0.5" data-p="gap_mm" value="${e.gap_mm ?? 4.5}"></label></div></div>`;
    }
    if (e.tipo === 'foto_capa') {
      const incorporada = (e.url || '').startsWith('data:');
      return `<div class="ath-mc-sec"><h4>Imagem</h4>
        <div class="ath-mc-dica">${incorporada ? 'Imagem incorporada ao documento.' : (e.url ? 'Endereço: ' + String(e.url).replace(/</g, '&lt;') : 'Nenhuma imagem escolhida.')}</div>
        <div style="display:flex;gap:6px"><button type="button" class="ath-mc-b" data-up-foto style="flex:1">Escolher imagem…</button>${e.url ? '<button type="button" class="ath-mc-b" data-rm-foto>Remover</button>' : ''}</div>
        <div class="ath-mc-g2"><label>Ajuste<select data-p="ajuste">${[['cover', 'Preencher (corta)'], ['contain', 'Caber inteira']].map(([v, r]) => `<option value="${v}" ${v === (e.ajuste || 'cover') ? 'selected' : ''}>${r}</option>`).join('')}</select></label>
        <label>Opacidade<input type="number" min="0" max="1" step="0.05" data-p="opacidade" value="${e.opacidade ?? 1}"></label></div></div>`;
    }
    return `<div class="ath-mc-sec"><h4>${(e.titulo || e.tipo).replace(/</g, '&lt;')}</h4><div class="ath-mc-dica">Transformação disponível; demais propriedades no painel clássico.</div></div>`;
  }

  camadasHtml() {
    const lista = ordemDeEmpilhamento(this.elementos()).reverse();
    if (!lista.length) return '<div class="ath-mc-dica">Sem elementos. Use a barra superior para adicionar.</div>';
    return lista.map((e, idx) => {
      const resumoTxt = e.tipo === 'texto' && (!e.titulo || e.titulo === 'Texto') && e.texto
        ? e.texto.replace(/\s+/g, ' ').trim().slice(0, 22) : '';
      const rotulo = resumoTxt || e.titulo || e.tipo;
      return `<div class="ath-mc-cam ${this.sel.has(e.id) ? 'on' : ''}" data-cam="${e.id}" data-cam-idx="${idx}" draggable="true">
      <span class="n" title="${String(rotulo).replace(/"/g, '&quot;')}">${String(rotulo).replace(/</g, '&lt;')}</span><span class="t">${e.camada === 'fundo' ? 'fundo' : e.tipo}${e.grupo ? ' · grupo' : ''}</span>
      <button type="button" data-cam-up="${e.id}" title="Subir camada (trazer para frente)" aria-label="Subir camada" ${idx === 0 ? 'disabled' : ''}>${svgIcone('cima', 14)}</button>
      <button type="button" data-cam-down="${e.id}" title="Descer camada (enviar para trás)" aria-label="Descer camada" ${idx === lista.length - 1 ? 'disabled' : ''}>${svgIcone('baixo', 14)}</button>
      <button type="button" data-vis="${e.id}" title="Mostrar/ocultar">${e.visivel === false ? IC.olho_off : IC.olho}</button>
      <button type="button" data-lock="${e.id}" title="Bloquear">${e.bloqueado ? IC.trancado : IC.aberto}</button></div>`;
    }).join('');
  }

  regrasHtml() {
    const regras = this.doc.atribuicoes_mestra = Array.isArray(this.doc.atribuicoes_mestra) ? this.doc.atribuicoes_mestra : [];
    const opcoes = (sel) => (this.doc.mestras || []).map(m => `<option value="${m.id}" ${m.id === sel ? 'selected' : ''}>${String(m.nome || m.id).replace(/</g, '&lt;')}</option>`).join('');
    return `${regras.map((g, i) => `<div class="ath-mc-regra" data-regra="${i}">
        <select data-rf="mestraId">${opcoes(g.mestraId)}</select>
        <input type="number" min="1" data-rf="de" value="${g.de ?? 1}" title="Da página">
        <input type="number" min="1" data-rf="ate" value="${g.ate ?? ''}" placeholder="fim" title="Até a página (vazio = fim)">
        <button type="button" class="ath-mc-b" data-rdel="${i}" title="Remover regra" aria-label="Remover regra">${svgIcone('fechar', 16)}</button></div>`).join('')}
      <button type="button" class="ath-mc-b" data-radd>${svgIcone('mais', 16)} Regra (mestra → páginas)</button>
      <div class="ath-mc-dica">Ex.: Capa nas páginas 1–1; Corpo da 2 em diante. Vence a regra mais específica.</div>`;
  }

  // ───────────── interação ─────────────
  vincular() {
    const raiz = this.raiz;
    raiz.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-acao]'); if (b && !b.disabled) this.acao(b.dataset.acao);
    });
    this.teclado = (ev) => this.aoTeclar(ev);
    document.addEventListener('keydown', this.teclado, true);
    this.cena.addEventListener('scroll', () => this.desenharReguas());
    this.aoRedimensionar = () => this.desenharReguas();
    window.addEventListener('resize', this.aoRedimensionar);
    this.cena.addEventListener('wheel', (ev) => {
      if (!ev.ctrlKey) return; ev.preventDefault();
      this.ajustarZoom(this.zoom * (ev.deltaY < 0 ? 1.1 : 1 / 1.1));
    }, { passive: false });
    this.folha.addEventListener('pointerdown', (ev) => this.aoPressionar(ev));
    for (const rg of [this.reguaH, this.reguaV]) {
      rg.addEventListener('pointerdown', (ev) => {
        const guia = criarGuia(rg.dataset.regua === 'h' ? 'h' : 'v', 0);
        // régua horizontal (topo) gera guia horizontal; régua lateral gera guia vertical
        guia.eixo = rg.dataset.regua === 'h' ? 'h' : 'v';
        this.r.guias.push(guia);
        this.iniciarArrasteGuia(ev, guia);
      });
    }
    // painel lateral (delegação)
    this.lateral.addEventListener('input', (ev) => this.aoEditarPainel(ev));
    this.lateral.addEventListener('change', (ev) => this.aoEditarPainel(ev));
    this.lateral.addEventListener('click', (ev) => this.aoClicarPainel(ev));
    this.lateral.addEventListener('focusout', (ev) => { this._taFocada = ev.target.matches?.('textarea[data-p="texto"]') ? ev.target : null; });
    this._camArrastada = null;
    this.lateral.addEventListener('dragstart', (ev) => {
      const item = ev.target.closest?.('[data-cam]');
      if (!item) return;
      this._camArrastada = item.dataset.cam;
      item.classList.add('arrastando');
      if (ev.dataTransfer) { ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', item.dataset.cam); }
    });
    this.lateral.addEventListener('dragover', (ev) => {
      if (!this._camArrastada) return;
      const item = ev.target.closest?.('[data-cam]');
      if (!item || item.dataset.cam === this._camArrastada) return;
      ev.preventDefault();
      if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move';
      const r = item.getBoundingClientRect();
      const acima = ev.clientY < r.top + r.height / 2;
      this.lateral.querySelectorAll('.ath-mc-cam').forEach(el => el.classList.remove('alvo-cima', 'alvo-baixo'));
      item.classList.add(acima ? 'alvo-cima' : 'alvo-baixo');
    });
    this.lateral.addEventListener('drop', (ev) => {
      if (!this._camArrastada) return;
      const item = ev.target.closest?.('[data-cam]');
      const origemId = this._camArrastada;
      this._camArrastada = null;
      this.lateral.querySelectorAll('.ath-mc-cam').forEach(el => el.classList.remove('arrastando', 'alvo-cima', 'alvo-baixo'));
      if (!item || item.dataset.cam === origemId) return;
      ev.preventDefault();
      const r = item.getBoundingClientRect();
      const acima = ev.clientY < r.top + r.height / 2;
      const visual = ordemDeEmpilhamento(this.elementos()).reverse();
      const idxOrig = visual.findIndex(e => e.id === origemId);
      const idxAlvo = visual.findIndex(e => e.id === item.dataset.cam);
      if (idxOrig < 0 || idxAlvo < 0) return;
      let dest = acima ? idxAlvo : idxAlvo + 1;
      if (idxOrig < dest) dest -= 1;
      reordenarCamadaParaIndice(this.elementos(), origemId, dest);
      this.atualizarTudo();
    });
    this.lateral.addEventListener('dragend', () => {
      this._camArrastada = null;
      this.lateral.querySelectorAll('.ath-mc-cam').forEach(el => el.classList.remove('arrastando', 'alvo-cima', 'alvo-baixo'));
    });
  }

  aoTeclar(ev) {
    if (!this.raiz.isConnected) return;
    const alvo = ev.target;
    const digitando = alvo && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA' || alvo.tagName === 'SELECT');
    if (ev.key === 'Escape' && !digitando) { ev.stopPropagation(); this.sel.clear(); this.atualizarTudo(); return; }
    if (digitando) return;
    const sels = this.selecionados().filter(e => !e.bloqueado);
    if ((ev.key === 'Delete' || ev.key === 'Backspace') && sels.length) { ev.preventDefault(); this.excluir(); return; }
    const mod = ev.ctrlKey || ev.metaKey; const tecla = ev.key.toLowerCase();
    if (mod && tecla === 'd') { ev.preventDefault(); this.duplicar(); return; }
    if (mod && tecla === 'z') { ev.preventDefault(); ev.stopPropagation(); if (ev.shiftKey) this.refazer(); else this.desfazer(); return; }
    if (mod && tecla === 'g') { ev.preventDefault(); ev.stopPropagation(); if (ev.shiftKey) this.desagrupar(); else this.agrupar(); return; }
    if (mod && tecla === 'y') { ev.preventDefault(); ev.stopPropagation(); this.refazer(); return; }
    if (mod && tecla === 'c') { ev.preventDefault(); ev.stopPropagation(); this.copiar(); return; }
    if (mod && tecla === 'x') { ev.preventDefault(); ev.stopPropagation(); this.copiar(); this.excluir(); return; }
    if (mod && tecla === 'v') { ev.preventDefault(); ev.stopPropagation(); this.colar(); return; }
    if (mod && tecla === 'a') { ev.preventDefault(); ev.stopPropagation(); this.sel = new Set(this.elementos().filter(e => e.visivel !== false).map(e => e.id)); this.atualizarTudo(); return; }
    const passo = ev.shiftKey ? 5 : 0.5;
    const d = { ArrowLeft: [-passo, 0], ArrowRight: [passo, 0], ArrowUp: [0, -passo], ArrowDown: [0, passo] }[ev.key];
    if (d && sels.length) {
      ev.preventDefault(); sels.forEach(e => { e.x_mm = +(e.x_mm + d[0]).toFixed(3); e.y_mm = +(e.y_mm + d[1]).toFixed(3); });
      this.atualizarTudo();
    }
    ev.stopPropagation();
  }

  aoPressionar(ev) {
    if (ev.button !== 0 || this.verso) return;
    const alca = ev.target.closest('[data-alca]');
    const alvoEl = ev.target.closest('[data-elem-id]');
    this.raiz.focus();
    if (alca) { ev.preventDefault(); this.iniciarAlca(ev, alca.dataset.alca); return; }
    if (alvoEl) {
      const e = this.porId(alvoEl.dataset.elemId);
      if (!e) return;
      if (e.bloqueado) { this.sel = new Set([e.id]); this.atualizarTudo(); return; }
      const ids = (e.grupo && !ev.altKey) ? this.elementos().filter(x => x.grupo === e.grupo).map(x => x.id) : [e.id]; // Alt: só o item dentro do grupo
      if (ev.shiftKey) { const tem = this.sel.has(e.id); ids.forEach(id => tem ? this.sel.delete(id) : this.sel.add(id)); }
      else if (!this.sel.has(e.id)) this.sel = new Set(ids);
      this.atualizarTudo();
      ev.preventDefault();
      this.iniciarArraste(ev);
      return;
    }
    const m = this.paraMm(ev);
    const tol = 4 / this.esc;
    const guia = (this.r.guias || []).find(g => Math.abs((g.eixo === 'v' ? m.x : m.y) - g.pos_mm) <= tol);
    if (guia) { this.iniciarArrasteGuia(ev, guia); return; }
    if (!ev.shiftKey) { this.sel.clear(); this.atualizarTudo(); }
  }

  /** Arraste com requestAnimationFrame (~60 fps) e imã nas guias/margens/centro/outros elementos. */
  rastrear(ev, aoMover, aoSoltar) {
    let quadro = null; let ultimo = ev;
    const mover = (e) => { ultimo = e; if (quadro !== null) return; quadro = requestAnimationFrame(() => { quadro = null; aoMover(ultimo); }); };
    const soltar = (e) => {
      window.removeEventListener('pointermove', mover); window.removeEventListener('pointerup', soltar);
      if (quadro !== null) cancelAnimationFrame(quadro);
      aoMover(e); aoSoltar?.(e); this.registrar();
    };
    window.addEventListener('pointermove', mover); window.addEventListener('pointerup', soltar);
  }

  iniciarArraste(ev) {
    const ini = this.paraMm(ev);
    const alvos = this.selecionados().filter(e => !e.bloqueado);
    if (!alvos.length) return;
    const origem = alvos.map(e => ({ e, x: e.x_mm, y: e.y_mm }));
    const outros = this.elementos().filter(e => !this.sel.has(e.id));
    const alvosSnap = alvosDeSnap({ larguraMm: this.W, alturaMm: this.H, margens: this.margens(), guias: this.r.guias, elementos: outros, grade: this.r.grade_guia?.visivel ? this.r.grade_guia : null });
    const caixaIni = alvos.length === 1 ? caixaEnvolvente(alvos[0]) : this.caixaDe(alvos);
    let moveu = false;
    this.rastrear(ev, (e) => {
      const p = this.paraMm(e);
      let dx = p.x - ini.x; let dy = p.y - ini.y;
      if (!moveu && Math.hypot(dx, dy) * this.esc < 3) return;
      moveu = true;
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      this.guiasInteligentes = [];
      if (this.snap && !e.altKey) {
        const s = calcularSnap({ x: caixaIni.x + dx, y: caixaIni.y + dy, w: caixaIni.w, h: caixaIni.h }, alvosSnap, 6 / this.esc);
        dx += s.dx; dy += s.dy; this.guiasInteligentes = s.guias;
      }
      origem.forEach(o => { o.e.x_mm = +(o.x + dx).toFixed(3); o.e.y_mm = +(o.y + dy).toFixed(3); });
      this.desenhar(); this.sincronizarCampos();
    }, () => { this.guiasInteligentes = []; this.atualizarTudo(); });
  }

  caixaDe(els) {
    const cs = els.map(caixaEnvolvente);
    const x = Math.min(...cs.map(c => c.x)); const y = Math.min(...cs.map(c => c.y));
    return { x, y, w: Math.max(...cs.map(c => c.x + c.w)) - x, h: Math.max(...cs.map(c => c.y + c.h)) - y };
  }

  iniciarAlca(ev, alca) {
    const e = this.primario(); if (!e || e.bloqueado) return;
    const ini = { x_mm: e.x_mm, y_mm: e.y_mm, largura_mm: e.largura_mm, altura_mm: e.altura_mm, rotacao_graus: e.rotacao_graus };
    const p0 = this.paraMm(ev);
    const outros = this.elementos().filter(item => item.id !== e.id);
    const alvosSnap = alvosDeSnap({ larguraMm: this.W, alturaMm: this.H, margens: this.margens(), guias: this.r.guias, elementos: outros, grade: this.r.grade_guia?.visivel ? this.r.grade_guia : null });
    this.rastrear(ev, (m) => {
      const p = this.paraMm(m);
      this.guiasInteligentes = [];
      if (alca === 'rot') {
        e.rotacao_graus = anguloPeloPonteiro(e, p.x, p.y, { travar: m.shiftKey });
      } else {
        const opcoes = { proporcional: m.shiftKey || e.travar_proporcao, centro: m.altKey };
        if (this.snap) {
          const { geometria, guias } = redimensionarComSnap(ini, alca, p.x - p0.x, p.y - p0.y, alvosSnap, 6 / this.esc, opcoes);
          Object.assign(e, geometria); this.guiasInteligentes = guias;
        } else Object.assign(e, redimensionar(ini, alca, p.x - p0.x, p.y - p0.y, opcoes));
      }
      this.desenhar(); this.sincronizarCampos();
    }, () => { this.guiasInteligentes = []; this.atualizarTudo(); });
  }

  iniciarArrasteGuia(ev, guia) {
    ev.preventDefault();
    this.rastrear(ev, (m) => {
      const p = this.paraMm(m);
      guia.pos_mm = +(guia.eixo === 'v' ? p.x : p.y).toFixed(2);
      if (m.shiftKey === false && this.snap) guia.pos_mm = Math.round(guia.pos_mm * 2) / 2;
      this.desenhar();
    }, () => {
      const dentro = guia.eixo === 'v' ? guia.pos_mm >= 0 && guia.pos_mm <= this.W : guia.pos_mm >= 0 && guia.pos_mm <= this.H;
      if (!dentro) this.r.guias = this.r.guias.filter(g => g !== guia);
      this.atualizarTudo();
    });
  }

  /** Atualiza só os números do inspetor durante o arraste (não recria o painel). */
  sincronizarCampos() {
    const e = this.primario(); if (!e) return;
    const ref = paraReferencia(e, this.referencia, this.margens());
    const ap = pontoDeAncora({ ...e, x_mm: ref.x, y_mm: ref.y }, this.ancora);
    const set = (f, v) => { const i = this.lateral.querySelector(`[data-f="${f}"]`); if (i && document.activeElement !== i) i.value = v; };
    set('x', this.numeroDe(ap.x)); set('y', this.numeroDe(ap.y)); set('w', this.numeroDe(e.largura_mm)); set('h', this.numeroDe(e.altura_mm)); set('rot', e.rotacao_graus);
  }

  aoEditarPainel(ev) {
    const t = ev.target;
    const e = this.primario();
    if (t.dataset.rf !== undefined) {
      const i = Number(t.closest('[data-regra]').dataset.regra);
      const g = this.doc.atribuicoes_mestra[i];
      if (t.dataset.rf === 'mestraId') g.mestraId = t.value;
      else g[t.dataset.rf] = t.value === '' ? null : Math.max(1, parseInt(t.value, 10) || 1);
      return;
    }
    if (t.dataset.gd) {
      const k = t.dataset.gd;
      const g = this.r.grade_guia = normalizarGradeGuia({ ...(this.r.grade_guia || {}), [k]: t.type === 'checkbox' ? t.checked : (parseFloat(t.value) || 0) });
      if (k === 'passo_mm' || k === 'colunas' || k === 'linhas') g.visivel = true;
      this.desenhar(); this.atualizarBarra();
      if (t.type === 'checkbox' || ev.type === 'change') this.painel();
      return;
    }
    const f = t.dataset.f;
    if (f === 'unidade') { this.unidade = t.value; this.painel(); return; }
    if (f === 'referencia') { this.referencia = t.value; this.painel(); return; }
    if (f === 'espelhada') { this.r.espelhada = t.checked; if (!t.checked) this.verso = false; this.atualizarTudo(); return; }
    if (!e) return;
    if (f === 'x' || f === 'y') {
      const ref = paraReferencia(e, this.referencia, this.margens());
      const ap = pontoDeAncora({ ...e, x_mm: ref.x, y_mm: ref.y }, this.ancora);
      const alvo = { x: f === 'x' ? this.paraMmDe(parseFloat(t.value) || 0) : ap.x, y: f === 'y' ? this.paraMmDe(parseFloat(t.value) || 0) : ap.y };
      const tmp = { ...e, x_mm: ref.x, y_mm: ref.y };
      posicionarPorAncora(tmp, this.ancora, alvo.x, alvo.y);
      const abs = deReferencia(tmp.x_mm, tmp.y_mm, this.referencia, this.margens());
      e.x_mm = abs.x; e.y_mm = abs.y;
    } else if (f === 'w' || f === 'h') {
      const v = Math.max(1, this.paraMmDe(parseFloat(t.value) || 0));
      const ponto = pontoDeAncora(e, this.ancora);
      const razao = e.largura_mm / (e.altura_mm || 1);
      if (f === 'w') { e.largura_mm = v; if (e.travar_proporcao) e.altura_mm = v / razao; } else { e.altura_mm = v; if (e.travar_proporcao) e.largura_mm = v * razao; }
      posicionarPorAncora(e, this.ancora, ponto.x, ponto.y); // a âncora fica parada ao redimensionar
    } else if (f === 'rot') { e.rotacao_graus = ((parseFloat(t.value) || 0) % 360 + 360) % 360; }
    else if (f === 'prop') { e.travar_proporcao = t.checked; }
    else if (f === 'bloq') { e.bloqueado = t.checked; this.atualizarTudo(); return; }
    else if (f === 'primario') { if (t.checked) this.r.quadro_texto_id = e.id; else if (this.r.quadro_texto_id === e.id) delete this.r.quadro_texto_id; this.atualizarTudo(); return; }
    else if (t.dataset.p) {
      const k = t.dataset.p;
      e[k] = (t.type === 'number' || k === 'peso') ? (parseFloat(t.value) || 0) : t.value;
      if (k === 'fundo') delete e._semFundo;
      if (k === 'peso') {
        e.negrito = e.peso >= 700;
        const chkNeg = this.painel.querySelector('input[data-pc="negrito"]');
        if (chkNeg) chkNeg.checked = e.negrito;
      }
    }
    else if (t.dataset.pc) {
      e[t.dataset.pc] = t.checked;
      if (t.dataset.pc === 'negrito') {
        e.peso = t.checked ? 700 : 400;
        const selPeso = this.painel.querySelector('select[data-p="peso"]');
        if (selPeso) selPeso.value = String(e.peso);
      }
    }
    else if (t.hasAttribute('data-sem-fundo')) { e.fundo = t.checked ? 'transparent' : '#E8EEF6'; this.atualizarTudo(); return; }
    this.desenhar(); this.atualizarBarra();
    if (ev.type === 'change') { this.sincronizarCampos(); this.registrar(); }
  }

  aoClicarPainel(ev) {
    const t = ev.target;
    if (t.closest('[data-up-foto]')) {
      const e = this.primario(); if (!e) return;
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
      inp.addEventListener('change', async () => {
        try { e.url = await lerImagemComprimida(inp.files[0]); this.atualizarTudo(); } catch (err) { mostrarAviso(err.message); }
      });
      inp.click(); return;
    }
    const vr = t.closest('[data-var]');
    if (vr) {
      const ta = this.lateral.querySelector('textarea[data-p="texto"]'); if (!ta) return;
      const focado = this._taFocada === ta; const i = focado ? ta.selectionStart : ta.value.length; const f = focado ? ta.selectionEnd : i;
      const ins = (i > 0 && !/\s$/.test(ta.value.slice(0, i)) ? ' ' : '') + vr.dataset.var;
      ta.value = ta.value.slice(0, i) + ins + ta.value.slice(f);
      ta.focus(); ta.selectionStart = ta.selectionEnd = i + ins.length;
      ta.dispatchEvent(new Event('input', { bubbles: true })); ta.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    if (t.closest('[data-rm-foto]')) { const e = this.primario(); if (e) { e.url = ''; this.atualizarTudo(); } return; }
    const anc = t.closest('[data-anc]'); if (anc) { this.ancora = anc.dataset.anc; this.painel(); return; }
    const rot = t.closest('[data-rot]'); if (rot) { const e = this.primario(); if (e && !e.bloqueado) { e.rotacao_graus = Number(rot.dataset.rot); this.atualizarTudo(); } return; }
    const camUp = t.closest('[data-cam-up]');
    if (camUp) {
      const id = camUp.dataset.camUp;
      const idx = ordemDeEmpilhamento(this.elementos()).reverse().findIndex(e => e.id === id);
      if (idx > 0) { reordenarCamadaParaIndice(this.elementos(), id, idx - 1); this.atualizarTudo(); }
      return;
    }
    const camDown = t.closest('[data-cam-down]');
    if (camDown) {
      const id = camDown.dataset.camDown;
      const visual = ordemDeEmpilhamento(this.elementos()).reverse();
      const idx = visual.findIndex(e => e.id === id);
      if (idx >= 0 && idx < visual.length - 1) { reordenarCamadaParaIndice(this.elementos(), id, idx + 1); this.atualizarTudo(); }
      return;
    }
    const cam = t.closest('[data-cam]');
    const vis = t.closest('[data-vis]'); if (vis) { const e = this.porId(vis.dataset.vis); e.visivel = e.visivel === false; this.atualizarTudo(); return; }
    const lock = t.closest('[data-lock]'); if (lock) { const e = this.porId(lock.dataset.lock); e.bloqueado = !e.bloqueado; this.atualizarTudo(); return; }
    if (cam) { this.sel = new Set([cam.dataset.cam]); this.atualizarTudo(); return; }
    const verso = t.closest('[data-verso]'); if (verso) { this.verso = verso.dataset.verso === '1'; this.atualizarTudo(); return; }
    if (t.closest('[data-radd]')) {
      const m = (this.doc.mestras || [])[0];
      this.doc.atribuicoes_mestra.push({ mestraId: this.r.id || m?.id, de: 1, ate: null });
      this.painel(); return;
    }
    const del = t.closest('[data-rdel]'); if (del) { this.doc.atribuicoes_mestra.splice(Number(del.dataset.rdel), 1); this.painel(); }
  }

  // ───────────── ações da barra ─────────────
  acao(a) {
    const sels = this.selecionados();
    if (a === 'fechar') { this.doc.atribuicoes_mestra = normalizarRegrasMestra(this.doc.atribuicoes_mestra); this.fechar(); return; }
    if (a === 'desfazer') { this.desfazer(); return; }
    if (a === 'refazer') { this.refazer(); return; }
    if (a === 'modelos') { this.abrirModelos(); return; }
    if (a === 'agrupar') { this.agrupar(); return; }
    if (a === 'desagrupar') { this.desagrupar(); return; }
    if (a === 'conteudo') { this.verConteudo = !this.verConteudo; this.desenhar(); this.atualizarBarra(); return; }
    if (a === 'add-imagem') { this.adicionarImagem(); return; }
    if (a.startsWith('add-')) { this.adicionar(a.slice(4)); return; }
    if (a.startsWith('al-')) { alinharElementos(sels, a.slice(3), sels.length === 1 ? this.areaAlinhamento() : null); this.atualizarTudo(); return; }
    if (a === 'dist-h') { distribuirElementos(sels, 'h'); this.atualizarTudo(); return; }
    if (a === 'dist-v') { distribuirElementos(sels, 'v'); this.atualizarTudo(); return; }
    if (a.startsWith('z-')) { sels.forEach(e => mudarOrdemZ(this.elementos(), e.id, a.slice(2))); this.atualizarTudo(); return; }
    if (a === 'bloquear') { const novo = !(sels[0] && sels[0].bloqueado); sels.forEach(e => { e.bloqueado = novo; }); this.atualizarTudo(); return; }
    if (a === 'duplicar') { this.duplicar(); return; }
    if (a === 'excluir') { this.excluir(); return; }
    if (a === 'grade') {
      const g = this.r.grade_guia = normalizarGradeGuia({ ...(this.r.grade_guia || {}), visivel: !this.r.grade_guia?.visivel });
      if (g.visivel && !g.passo_mm && !g.colunas && !g.linhas) g.passo_mm = 10;
      this.atualizarTudo(); return;
    }
    if (a === 'snap') { this.snap = !this.snap; this.atualizarBarra(); return; }
    if (a === 'zoom-mais') this.ajustarZoom(this.zoom * 1.2);
    if (a === 'zoom-menos') this.ajustarZoom(this.zoom / 1.2);
    if (a === 'zoom-ajustar') this.ajustarZoom(Math.max(0.3, (this.cena.clientHeight - 80) / (this.H * 2.4)));
  }

  areaAlinhamento() { return { x: 0, y: 0, w: this.W, h: this.H }; }

  /** Refaz a folha uma vez por quadro: a roda e o touchpad mandam vários passos no mesmo quadro. */
  ajustarZoom(z) {
    this.zoom = Math.min(4, Math.max(0.25, z));
    if (this._quadroZoom) return;
    this._quadroZoom = requestAnimationFrame(() => { this._quadroZoom = 0; if (this.folha?.isConnected === false) return; this.desenhar(); this.atualizarBarra(); });
  }

  adicionar(tipo) {
    const c = { x_mm: this.W / 2 - 30, y_mm: this.H / 2 - 15 };
    let e;
    if (tipo === 'forma') e = criarElementoLivre('forma', { ...c, largura_mm: 60, altura_mm: 30 });
    else if (tipo === 'elipse') e = criarElementoLivre('forma', { ...c, forma: 'elipse', largura_mm: 40, altura_mm: 40, titulo: 'Elipse' });
    else if (tipo === 'linha') e = criarElementoLivre('forma', { ...c, forma: 'linha', largura_mm: 80, altura_mm: 2, titulo: 'Filete', borda_mm: 0.5 });
    else if (tipo === 'texto') e = criarElementoLivre('texto', { ...c, largura_mm: 70, altura_mm: 12, texto: 'Texto' });
    else if (tipo === 'quadro') {
      const m = this.margens();
      e = criarElementoLivre('quadro_texto', { x_mm: m.l, y_mm: m.t, largura_mm: this.W - m.l - m.r, altura_mm: this.H - m.t - m.b });
      this.r.quadro_texto_id = e.id;
    }
    if (!e) return;
    this.elementos().push(e); mudarOrdemZ(this.elementos(), e.id, 'frente');
    this.sel = new Set([e.id]); this.atualizarTudo();
  }

  adicionarImagem() {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
    inp.addEventListener('change', async () => {
      if (!inp.files?.[0]) return;
      try {
        const url = await lerImagemComprimida(inp.files[0]);
        const proporcao = await new Promise(res => { const im = new Image(); im.onload = () => res((im.naturalHeight || 1) / (im.naturalWidth || 1)); im.onerror = () => res(0.5); im.src = url; });
        const w = 50; const h = Math.max(5, Math.min(this.H - 20, w * proporcao));
        const e = { ...normalizarElemento({ id: novoIdElem(), tipo: 'foto_capa', posicionamento_modo: 'coordenadas', camada: 'frente',
          x_mm: (this.W - w) / 2, y_mm: (this.H - h) / 2, largura_mm: w, altura_mm: h, rotacao_graus: 0, titulo: 'Imagem' }),
          tipo: 'foto_capa', titulo: 'Imagem', url, ajuste: 'contain', opacidade: 1, sangria: false, travar_proporcao: true };
        this.elementos().push(e); mudarOrdemZ(this.elementos(), e.id, 'frente');
        this.sel = new Set([e.id]); this.atualizarTudo();
      } catch (err) { mostrarAviso(err.message); }
    });
    inp.click();
  }

  /** Conjuntos prontos posicionados nas margens da mestra. */
  modelosProntos() {
    const m = this.margens(); const W = this.W; const H = this.H;
    const larg = W - m.l - m.r;
    const yCab = Math.max(4, m.t - 14); const yRod = H - m.b + 6;
    const txt = (dados) => criarElementoLivre('texto', { largura_mm: larg, altura_mm: 7, tamanho_pt: 9, x_mm: m.l, ...dados });
    const filete = (y, titulo) => criarElementoLivre('forma', { forma: 'linha', x_mm: m.l, y_mm: y, largura_mm: larg, altura_mm: 0.6, borda_mm: 0.3, titulo });
    return [
      { id: 'num-centro', nome: 'Nº da página no rodapé (centro)', criar: () => [txt({ y_mm: yRod, texto: '{pagina}', alinhamento: 'centro', titulo: 'Nº da página' })] },
      { id: 'num-direita', nome: 'Nº da página no canto superior direito', criar: () => [txt({ y_mm: yCab + 4, texto: '{pagina}', alinhamento: 'direita', titulo: 'Nº da página' })] },
      { id: 'rod-pag-total', nome: 'Rodapé “Página X de Y” com filete', criar: () => [filete(yRod - 2, 'Filete do rodapé'), txt({ y_mm: yRod, texto: 'Página {pagina} de {total}', alinhamento: 'direita', titulo: 'Rodapé' })] },
      { id: 'cab-titulo', nome: 'Cabeçalho com título do documento e filete', criar: () => [txt({ y_mm: yCab, texto: '{documento.titulo}', alinhamento: 'esquerda', titulo: 'Cabeçalho' }), filete(yCab + 8, 'Filete do cabeçalho')] },
      { id: 'cab-titulo-secao', nome: 'Cabeçalho: título à esquerda, seção à direita', criar: () => [
        txt({ y_mm: yCab, largura_mm: larg / 2, texto: '{documento.titulo}', alinhamento: 'esquerda', titulo: 'Cabeçalho (título)' }),
        txt({ y_mm: yCab, x_mm: m.l + larg / 2, largura_mm: larg / 2, texto: '{secao}', alinhamento: 'direita', titulo: 'Cabeçalho (seção)' }),
        filete(yCab + 8, 'Filete do cabeçalho')] },
      { id: 'faixa-topo', nome: 'Faixa colorida no topo da folha', criar: () => [criarElementoLivre('forma', { x_mm: 0, y_mm: 0, largura_mm: W, altura_mm: 8, borda_mm: 0, fundo: '#314F79', titulo: 'Faixa do topo' })] }
    ];
  }

  abrirModelos() {
    const bt = this.top.querySelector('[data-acao="modelos"]');
    let menu = this.raiz.querySelector('.ath-mc-menu');
    if (menu) { menu.remove(); return; }
    menu = document.createElement('div'); menu.className = 'ath-mc-menu';
    menu.innerHTML = this.modelosProntos().map(md => `<button type="button" data-modelo="${md.id}">${md.nome}</button>`).join('');
    const r = bt.getBoundingClientRect();
    menu.style.left = Math.min(r.left, window.innerWidth - 330) + 'px'; menu.style.top = (r.bottom + 6) + 'px';
    this.raiz.appendChild(menu);
    const fechar = (ev) => { if (ev && menu.contains(ev.target)) return; menu.remove(); document.removeEventListener('pointerdown', fechar, true); };
    setTimeout(() => document.addEventListener('pointerdown', fechar, true), 0);
    menu.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-modelo]'); if (!b) return;
      const md = this.modelosProntos().find(x => x.id === b.dataset.modelo);
      const novos = md.criar();
      novos.forEach(e => { this.elementos().push(e); mudarOrdemZ(this.elementos(), e.id, 'frente'); });
      this.sel = new Set(novos.map(e => e.id)); fechar(); this.atualizarTudo();
    });
  }

  /** Cópias ganham grupos novos (mantendo quem estava junto, junto). */
  remapearGrupos(lista) {
    const mapa = {};
    lista.forEach(c => { if (c.grupo) c.grupo = mapa[c.grupo] || (mapa[c.grupo] = 'grp_' + Math.random().toString(36).slice(2, 8)); });
    return lista;
  }

  agrupar() {
    const sels = this.selecionados(); if (sels.length < 2) return;
    const g = 'grp_' + Math.random().toString(36).slice(2, 8);
    sels.forEach(e => { e.grupo = g; }); this.atualizarTudo();
  }

  desagrupar() {
    const sels = this.selecionados(); if (!sels.some(e => e.grupo)) return;
    sels.forEach(e => { delete e.grupo; }); this.atualizarTudo();
  }

  duplicar() {
    const novos = this.remapearGrupos(this.selecionados().map(e => {
      const c = JSON.parse(JSON.stringify(e));
      c.id = novoIdElem();
      c.x_mm += 5; c.y_mm += 5; c.bloqueado = false;
      return c;
    }));
    novos.forEach(c => this.elementos().push(c));
    this.sel = new Set(novos.map(c => c.id)); this.atualizarTudo();
  }

  excluir() {
    const ids = new Set(this.selecionados().filter(e => !e.bloqueado).map(e => e.id));
    if (!ids.size) return;
    this.r.elementos_recorrentes = this.elementos().filter(e => !ids.has(e.id));
    if (ids.has(this.r.quadro_texto_id)) delete this.r.quadro_texto_id;
    this.sel = new Set(); this.atualizarTudo();
  }
}

export function abrirCanvasMestra(doc, rascunho, opcoes) {
  return new CanvasMestra(doc, rascunho, opcoes);
}
