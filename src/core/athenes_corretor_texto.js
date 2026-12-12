// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Texto para o corretor: separa as palavras (com o hífen silencioso da hifenização dentro delas) e diz quais o corretor
 * deve ignorar (siglas, números, endereços de internet e e-mails). Sem dependências: usado no editor e nos testes.
 */
const SHY = '­';
const RE_PALAVRA = /[\p{L}\p{M}­]+(?:['’-][\p{L}\p{M}­]+)*/gu;
const RE_IGNORAR = /\b(?:https?:\/\/|www\.)\S+|\S+@\S+\.\S+|\bdoi:\s*\S+/giu;

// citação autor-data: "(Bistafa, 2018; Ermann et al., 2015)" e "Bistafa (2018)" — os sobrenomes não vão ao corretor
const ANO = '(?:1[5-9]|20)\\d{2}[a-z]?';
const RE_CITACAO = new RegExp(`\\([^()]*\\b${ANO}\\b[^()]*\\)|[\\p{Lu}][\\p{L}\\u00AD'’-]*(?:\\s+(?:e|and|&)\\s+[\\p{Lu}][\\p{L}\\u00AD'’-]*)?(?:\\s+et\\s+al\\.?)?\\s*\\(${ANO}`, 'gu');
// termos latinos das citações e referências
const LATIM = new Set(['et', 'al', 'apud', 'ibid', 'ibidem', 'idem', 'op', 'cit', 'passim', 'sic', 'cf', 'ca', 'supra', 'infra', 'loc']);

/** Palavras do texto: [{ palavra (sem hífen silencioso), inicio, fim }] com posições no texto original. */
export function palavrasDoTexto(texto) {
  const s = String(texto ?? '');
  const fora = [...s.matchAll(RE_IGNORAR)].map(m => [m.index, m.index + m[0].length]);
  const citacoes = [...s.matchAll(RE_CITACAO)].map(m => [m.index, m.index + m[0].length]);
  const out = [];
  for (const m of s.matchAll(RE_PALAVRA)) {
    const inicio = m.index; const fim = inicio + m[0].length;
    if (fora.some(([a, b]) => inicio < b && fim > a)) continue;
    const palavra = m[0].split(SHY).join('');
    if (!deveVerificar(palavra)) continue;
    if (/^\p{Lu}/u.test(palavra) && citacoes.some(([a, b]) => inicio >= a && fim <= b)) continue; // sobrenome dentro de uma citação
    out.push({ palavra, inicio, fim });
  }
  return out;
}

/** Siglas (ABNT, NBR), letras soltas e palavras com maiúscula no meio (iPhone, MATLAB) ficam de fora. */
export function deveVerificar(palavra) {
  if (palavra.length < 2) return false;
  if (LATIM.has(palavra.toLowerCase())) return false;
  if (palavra === palavra.toUpperCase()) return false;
  if (/\p{Ll}\p{Lu}/u.test(palavra)) return false;
  return true;
}

/** Junta as palavras de um texto inteiro numa lista sem repetição (para perguntar ao corretor de uma vez). */
export const palavrasUnicas = (itens) => [...new Set(itens.map(i => i.palavra))];
