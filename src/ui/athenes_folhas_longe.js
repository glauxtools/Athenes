// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Folhas longe da tela não entram na conta do navegador (`content-visibility: auto`): num documento de 30 páginas, aplicar o
 * zoom refazia o texto das 30; assim refaz só o das que estão perto. Vale apenas para as que estão a mais de uma tela de distância,
 * porque a propriedade recorta o que passa da borda da folha (alças, menus), e na folha à vista nada pode ser recortado.
 * Uma folha poupada mede só o tamanho do papel. Por isso a que cresceu além dele nunca é poupada (a rolagem pularia), e quem precisa
 * saber se o texto passou da folha mede com `comFolhasInteiras`.
 */

/** Avisa o palco que alguma folha chegou perto da tela (quem desenha por cima dela, como as setas entre blocos, se atualiza). */
export const FOLHAS_PERTO = 'ath-folhas-perto';

export const folhaLonge = (folha) => folha.style.contentVisibility === 'auto';

/** A folha do editor passou do papel (bloco maior que a página, texto ainda por repaginar)? */
function passouDoPapel(folha, caixa) {
  const alt = Number(folha.dataset?.altMm); const larg = Number(folha.dataset?.largMm);
  if (!(alt > 0 && larg > 0)) return false; // página de PDF: tamanho fixo
  const r = caixa || folha.getBoundingClientRect();
  return r.height > r.width * alt / larg + 1;
}

/** Roda `medir` com todas as folhas inteiras e depois volta a poupar as que estavam poupadas. */
export function comFolhasInteiras(folhas, medir) {
  const poupadas = [...folhas].filter(folhaLonge);
  poupadas.forEach(f => { f.style.contentVisibility = ''; });
  try { return medir(); } finally {
    poupadas.filter(f => f.isConnected && !passouDoPapel(f)).forEach(f => { f.style.contentVisibility = 'auto'; });
  }
}

export function pouparFolhasLonge(palco) {
  if (typeof IntersectionObserver === 'undefined' || !palco) return { observar() {}, parar() {} };
  const obs = new IntersectionObserver((entradas) => {
    let chegou = false;
    entradas.forEach(({ target, isIntersecting, boundingClientRect }) => {
      if (isIntersecting === !folhaLonge(target)) return;
      if (!isIntersecting && passouDoPapel(target, boundingClientRect)) return;
      target.style.contentVisibility = isIntersecting ? '' : 'auto';
      if (isIntersecting) chegou = true;
    });
    if (chegou) palco.dispatchEvent(new Event(FOLHAS_PERTO));
  }, { root: palco, rootMargin: '100% 0px' });
  return { observar(folhas) { folhas.forEach(f => obs.observe(f)); }, parar() { obs.disconnect(); } };
}

/** O mesmo, para um palco em que as folhas são filhas diretas e podem ser refeitas a qualquer momento (editor). */
export function pouparFolhasDoEditor(palco, seletor = '.ath-folha-a4') {
  if (typeof MutationObserver === 'undefined' || !palco || palco._folhasLonge) return;
  const longe = palco._folhasLonge = pouparFolhasLonge(palco);
  const observar = () => longe.observar([...palco.children].filter(f => f.matches(seletor)));
  new MutationObserver(observar).observe(palco, { childList: true });
  observar();
}
