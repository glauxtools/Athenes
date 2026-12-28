// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Zoom do canvas (palco de páginas) com Ctrl/Cmd + roda do mouse e pinch-to-zoom em tablets/touchscreen.
 *
 * - Disparado com `ctrlKey || metaKey` (roda / trackpad) ou gesto de pinça touch com 2 dedos.
 * - Escala exponencial suave, limitada a 25%–400%.
 * - Âncora no cursor / ponto central do toque.
 * - Durante o gesto as folhas só recebem `transform`; o zoom de verdade entra uma vez, no fim (`athenes_gesto_zoom.js`).
 */
import { criarGestoZoom, ligarPinca, ligarRodaZoom } from './athenes_gesto_zoom.js';
import { pouparFolhasDoEditor } from './athenes_folhas_longe.js';

export const ZOOM_MIN = 0.25;
export const ZOOM_MAX = 4;
const SENSIBILIDADE = 0.0015; // fator por pixel de deltaY

export function limitarZoom(z) {
  if (Number.isNaN(z)) return 1;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z * 1000) / 1000));
}

/** Zoom resultante de um evento de roda (puro, testável). */
export function calcularNovoZoom(zoomAtual, deltaY, deltaMode = 0) {
  const px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  return limitarZoom(zoomAtual * Math.exp(-px * SENSIBILIDADE));
}

/**
 * Novo scroll que mantém o ponto sob o cursor fixo ao mudar a escala.
 * @param {number} scroll   scrollLeft/scrollTop atual
 * @param {number} offset   posição do cursor relativa ao viewport do palco (px)
 */
export function scrollAncorado(scroll, offset, zoomAntigo, zoomNovo) {
  const pontoNoConteudo = (scroll + offset) / zoomAntigo;
  return pontoNoConteudo * zoomNovo - offset;
}

/**
 * Localiza a folha (`.ath-folha-a4`) mais próxima do ponto vertical `clientY` e mede a fração
 * `(fracX, fracY)` do ponto dentro dessa folha. Assim, espaços/gaps fixos entre folhas e padding
 * do palco (que não escalam com `zoom`) nunca deslocam a página em foco.
 */
export function capturarAncoraFolha(palco, clientX, clientY) {
  const folhas = palco?.querySelectorAll?.('.ath-folha-a4');
  if (!folhas || !folhas.length) return null;
  let melhor = null;
  let melhorDist = Infinity;
  for (const f of folhas) {
    const r = f.getBoundingClientRect();
    if (!r || r.height <= 0 || r.width <= 0) continue;
    const dist = clientY < r.top ? (r.top - clientY) : (clientY > r.bottom ? (clientY - r.bottom) : 0);
    if (dist < melhorDist) {
      melhorDist = dist;
      melhor = { folha: f, r };
      if (dist === 0) break;
    }
  }
  if (!melhor) return null;
  const { folha, r } = melhor;
  const fracY = Math.max(0, Math.min(1, (clientY - r.top) / r.height));
  return {
    folha,
    fracX: (clientX - r.left) / r.width,
    fracY,
    folgaY: clientY - (r.top + fracY * r.height) // ponto no vão entre folhas: distância em px, porque o vão não amplia
  };
}

/**
 * Aplica um novo zoom mantendo o ponto `(clientX, clientY)` (ou o centro do palco) fixo
 * exatamente na mesma posição da mesma folha.
 */
export function aplicarZoomAncorado(palco, novoZoom, { obter, definir, clientX = null, clientY = null }) {
  const antigo = obter();
  const novo = limitarZoom(novoZoom);
  if (novo === antigo) return novo;

  const caixa = palco.getBoundingClientRect();
  const cx = clientX ?? (caixa.left + (palco.clientWidth || caixa.width || 0) / 2);
  const cy = clientY ?? (caixa.top + (palco.clientHeight || caixa.height || 0) / 2);
  const ox = cx - caixa.left;
  const oy = cy - caixa.top;

  const scrollLeftAntes = palco.scrollLeft;
  const scrollTopAntes = palco.scrollTop;
  const ancora = capturarAncoraFolha(palco, cx, cy);

  palco.style.setProperty('--ath-zoom', String(novo));
  definir(novo);

  if (rolarParaAncora(palco, ancora, cx, cy)) return novo;

  palco.scrollLeft = Math.max(0, scrollAncorado(scrollLeftAntes, ox, antigo, novo));
  palco.scrollTop = Math.max(0, scrollAncorado(scrollTopAntes, oy, antigo, novo));
  return novo;
}

/** Rola o palco para o ponto guardado da folha (`capturarAncoraFolha`) ficar em `(clientX, clientY)`. */
export function rolarParaAncora(palco, ancora, clientX, clientY) {
  if (!ancora || ancora.folha.isConnected === false) return false;
  const r = ancora.folha.getBoundingClientRect();
  if (!(r.height > 0 && r.width > 0)) return false;
  palco.scrollLeft = Math.max(0, palco.scrollLeft + (r.left + ancora.fracX * r.width - clientX));
  palco.scrollTop = Math.max(0, palco.scrollTop + (r.top + ancora.fracY * r.height + ancora.folgaY - clientY));
  return true;
}

/**
 * Liga Ctrl + roda e pinça no palco. `obter`/`definir` isolam o estado (vive no EditorView); `definir` refaz as folhas e por isso
 * só é chamado quando o gesto termina. `mostrar(z)` recebe o zoom do momento, para o indicador de %.
 * Retorna função de desinstalação.
 */
export function instalarZoomCanvas(palco, { obter, definir, mostrar }) {
  palco.style.setProperty('--ath-zoom', String(obter()));
  definir(obter());
  pouparFolhasDoEditor(palco);

  const linhasDoFluxo = () => palco.querySelector('.ath-fluxo-blocos');
  const gesto = criarGestoZoom(palco, {
    pecas: () => (palco.querySelector(':scope > .ath-folha-a4') ? [...palco.children] : []).filter(el => el !== linhasDoFluxo()).map(el => ({ el, amplia: el.classList.contains('ath-folha-a4') })),
    obter,
    limitar: limitarZoom,
    mostrar,
    comecar(x, y) {
      const linhas = linhasDoFluxo(); if (linhas) linhas.style.display = 'none'; // redesenhadas no fim, na posição nova
      return capturarAncoraFolha(palco, x, y);
    },
    aplicar(zoom, x, y, ancora) {
      const linhas = linhasDoFluxo(); if (linhas) linhas.style.display = '';
      if (zoom !== obter()) { palco.style.setProperty('--ath-zoom', String(zoom)); definir(zoom); }
      rolarParaAncora(palco, ancora, x, y);
    }
  });

  palco.style.touchAction = 'pan-x pan-y';
  const soltarRoda = ligarRodaZoom(palco, gesto, (atual, e) => calcularNovoZoom(atual, e.deltaY, e.deltaMode));
  const soltarPinca = ligarPinca(palco, gesto);
  return () => { soltarRoda(); soltarPinca(); gesto.concluir(); };
}
