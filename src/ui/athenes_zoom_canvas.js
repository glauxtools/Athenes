// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Zoom do canvas (palco de páginas) com Ctrl/Cmd + roda do mouse e pinch-to-zoom em tablets/touchscreen.
 *
 * - Disparado com `ctrlKey || metaKey` (roda / trackpad) ou gesto de pinça touch com 2 dedos.
 * - Escala exponencial suave, limitada a 25%–400%.
 * - Âncora no cursor / ponto central do toque.
 * - `preventDefault()` exige listener não passivo, por isso `{ passive: false }`.
 */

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
  return {
    folha: melhor.folha,
    fracX: (clientX - melhor.r.left) / melhor.r.width,
    fracY: (clientY - melhor.r.top) / melhor.r.height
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

  if (ancora) {
    const rDepois = ancora.folha.getBoundingClientRect();
    if (rDepois && rDepois.height > 0 && rDepois.width > 0) {
      const alvoX = rDepois.left + ancora.fracX * rDepois.width;
      const alvoY = rDepois.top + ancora.fracY * rDepois.height;
      palco.scrollLeft = Math.max(0, palco.scrollLeft + (alvoX - cx));
      palco.scrollTop = Math.max(0, palco.scrollTop + (alvoY - cy));
      return novo;
    }
  }

  palco.scrollLeft = Math.max(0, scrollAncorado(scrollLeftAntes, ox, antigo, novo));
  palco.scrollTop = Math.max(0, scrollAncorado(scrollTopAntes, oy, antigo, novo));
  return novo;
}

/**
 * Instala o listener no palco. `obter`/`definir` isolam o estado (vive no EditorView).
 * Retorna função de desinstalação.
 */
export function instalarZoomCanvas(palco, { obter, definir }) {
  const aplicar = (z) => {
    palco.style.setProperty('--ath-zoom', String(z));
    definir(z);
  };
  aplicar(obter());

  const aoRoda = (e) => {
    if (!(e.ctrlKey || e.metaKey)) return; // sem modificador: rolagem normal
    e.preventDefault();
    const antigo = obter();
    const novo = calcularNovoZoom(antigo, e.deltaY, e.deltaMode);
    if (novo === antigo) return;
    aplicarZoomAncorado(palco, novo, { obter, definir, clientX: e.clientX, clientY: e.clientY });
  };

  // Suporte a Pinch-to-Zoom touch com 2 dedos em tablets
  palco.style.touchAction = 'pan-x pan-y';
  let distIni = 0;
  let zoomBaseTouch = 1;
  let centroClientX = 0;
  let centroClientY = 0;
  const aoTouchStart = (e) => {
    if (e.touches && e.touches.length >= 2) {
      distIni = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      zoomBaseTouch = obter();
      centroClientX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
      centroClientY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
    }
  };
  const aoTouchMove = (e) => {
    if (e.touches && e.touches.length >= 2 && distIni > 8) {
      if (e.cancelable) e.preventDefault();
      const distAtual = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      const ratio = distAtual / distIni;
      const antigo = obter();
      const novo = limitarZoom(zoomBaseTouch * ratio);
      if (novo !== antigo) {
        aplicarZoomAncorado(palco, novo, { obter, definir, clientX: centroClientX, clientY: centroClientY });
      }
    }
  };
  const aoTouchEnd = (e) => {
    if (!e.touches || e.touches.length < 2) distIni = 0;
  };

  palco.addEventListener('wheel', aoRoda, { passive: false });
  palco.addEventListener('touchstart', aoTouchStart, { passive: true });
  palco.addEventListener('touchmove', aoTouchMove, { passive: false });
  palco.addEventListener('touchend', aoTouchEnd, { passive: true });

  return () => {
    palco.removeEventListener('wheel', aoRoda);
    palco.removeEventListener('touchstart', aoTouchStart);
    palco.removeEventListener('touchmove', aoTouchMove);
    palco.removeEventListener('touchend', aoTouchEnd);
  };
}
