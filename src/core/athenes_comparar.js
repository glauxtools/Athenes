// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Comparação e cópia de dados grandes sem passar por texto. A biblioteca inteira virava JSON a cada pausa da caneta, só para
 * saber se algo mudou; aqui o mesmo objeto é igual sem olhar dentro, e a primeira diferença encerra a conta.
 */
const vazio = (v) => v === undefined || typeof v === 'function';
const simples = (v) => (vazio(v) || (typeof v === 'number' && !Number.isFinite(v)) ? null : v);

/** Os dois viram o mesmo JSON, em qualquer ordem de chaves (o banco as reordena)? */
export function mesmoJson(a, b) {
  if (a === b) return true;
  if (typeof a?.toJSON === 'function') a = a.toJSON();
  if (typeof b?.toJSON === 'function') b = b.toJSON();
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return simples(a) === simples(b);
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!mesmoJson(a[i], b[i])) return false;
    return true;
  }
  let n = 0;
  for (const k of Object.keys(a)) {
    if (vazio(a[k])) continue;
    if (vazio(b[k]) || !mesmoJson(a[k], b[k])) return false;
    n++;
  }
  for (const k of Object.keys(b)) if (!vazio(b[k])) n--;
  return n === 0;
}

/** Cópia de um dado simples; os textos são os mesmos (não ocupam memória de novo). */
export function copiarDado(v) {
  if (Array.isArray(v)) return v.map(copiarDado);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copiarDado(x)]));
  return v;
}

/**
 * Para trabalho longo que não pode travar a tela: `await respiro()` devolve a vez ao navegador quando a fatia passou de `fatiaMs`.
 * Com a aba escondida segue direto: ali o relógio do navegador anda devagar e o envio precisa terminar logo.
 */
export function criarRespiro(fatiaMs = 8) {
  let inicio = performance.now();
  return async () => {
    if (performance.now() - inicio < fatiaMs || globalThis.document?.visibilityState === 'hidden') return;
    await new Promise(r => setTimeout(r));
    inicio = performance.now();
  };
}
