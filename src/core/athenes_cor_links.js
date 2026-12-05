// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — cor dos links do documento (citações linkadas, endereços web, sumário).
 * Revistas como as da Elsevier pintam as citações [1] e os links de azul; a ABNT costuma deixá-los pretos.
 * `doc.cor_links`: '' (sem destaque, padrão: como antes) ou uma cor hex ('#1F6FB2').
 */

export const COR_LINKS_SUGERIDAS = Object.freeze([
  ['', 'Sem destaque (cor do texto)'],
  ['#1F6FB2', 'Azul Elsevier'],
  ['#0B5394', 'Azul escuro'],
  ['#314F79', 'Azul Athenes'],
  ['#B03A2E', 'Vermelho (Springer)']
]);

export function normalizarCorLinks(v) {
  const s = String(v || '').trim();
  return /^#[0-9a-f]{6}$/i.test(s) ? s.toUpperCase() : '';
}

export const corLinksDoDoc = (doc) => normalizarCorLinks(doc?.cor_links);

/** Regras de CSS (com escopo opcional, ex.: '#rmPrevPalco '). Vazio quando o documento não pinta os links. */
export function cssCorLinks(doc, escopo = '') {
  const cor = corLinksDoDoc(doc);
  if (!cor) return '';
  const e = escopo;
  return `${e}a.ath-citacao-link, ${e}a[href^="http"], ${e}a[href^="mailto:"], ${e}a[href^="doi:"] { color: ${cor} !important; text-decoration: none; }`;
}
