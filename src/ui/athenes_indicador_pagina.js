// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Indicador de página ao rolar (como no Google Docs): enquanto o palco das folhas rola, aparece uma etiqueta
 * "3 de 12" ao lado da barra de rolagem, na altura do marcador, e some pouco depois de parar.
 * A página atual é a folha que está no meio da área visível (ou a mais próxima dele).
 */
const SEL_FOLHA = '.ath-folha-a4';

/** Índice (0-based) da folha que cobre o meio da área visível; sem nenhuma cobrindo, a de centro mais próximo. */
export function paginaNoMeio(retangulos, meioY) {
  const cobre = retangulos.findIndex(r => r.top <= meioY && r.bottom >= meioY);
  if (cobre >= 0) return cobre;
  let melhor = 0; let dist = Infinity;
  retangulos.forEach((r, i) => {
    const d = Math.min(Math.abs(r.top - meioY), Math.abs(r.bottom - meioY));
    if (d < dist) { dist = d; melhor = i; }
  });
  return melhor;
}

export function ligarIndicadorPagina(palco) {
  if (!palco) return { destruir() {} };
  const etiqueta = document.createElement('div');
  etiqueta.className = 'ath-indicador-pagina';
  etiqueta.setAttribute('aria-live', 'polite');
  etiqueta.hidden = true;
  document.body.appendChild(etiqueta);
  let tSumir = 0; let quadro = 0;

  const atualizar = () => {
    const folhas = [...palco.querySelectorAll(SEL_FOLHA)];
    const rp = palco.getBoundingClientRect();
    if (folhas.length < 2 || palco.scrollHeight <= palco.clientHeight + 4 || rp.height < 80) { etiqueta.hidden = true; return; }
    const meio = rp.top + rp.height / 2;
    const atual = paginaNoMeio(folhas.map(f => f.getBoundingClientRect()), meio);
    etiqueta.textContent = `${atual + 1} de ${folhas.length}`;
    // altura do marcador da barra de rolagem
    const util = palco.scrollHeight - palco.clientHeight;
    const altMarcador = Math.max(24, palco.clientHeight * palco.clientHeight / palco.scrollHeight);
    const y = rp.top + (util > 0 ? palco.scrollTop / util : 0) * (palco.clientHeight - altMarcador) + altMarcador / 2;
    const larguraBarra = palco.offsetWidth - palco.clientWidth; // 0 em barras sobrepostas (celular, macOS)
    etiqueta.hidden = false;
    etiqueta.style.top = `${Math.max(rp.top + 14, Math.min(rp.bottom - 14, y))}px`;
    etiqueta.style.left = `${rp.right - Math.max(larguraBarra, 4) - 6}px`;
    etiqueta.classList.add('visivel');
    clearTimeout(tSumir);
    tSumir = setTimeout(() => etiqueta.classList.remove('visivel'), 1100);
  };
  const aoRolar = () => { cancelAnimationFrame(quadro); quadro = requestAnimationFrame(atualizar); };
  palco.addEventListener('scroll', aoRolar, { passive: true });
  return {
    atualizar,
    destruir() {
      palco.removeEventListener('scroll', aoRolar);
      clearTimeout(tSumir); cancelAnimationFrame(quadro);
      etiqueta.remove();
    }
  };
}
