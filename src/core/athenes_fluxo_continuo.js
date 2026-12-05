// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Fluxo contínuo em colunas (estilo das revistas Elsevier/IEEE).
 *
 * Numa mestra progressiva com `grade.colunas` ≥ 2, o texto corre sozinho: desce a coluna esquerda, sobe para a
 * direita e continua na página seguinte. Ninguém escolhe a coluna de cada bloco. Um bloco com
 * `atravessa_colunas: true` (figura ou tabela larga) corta todas as colunas: o texto anterior é equilibrado acima
 * dele e o texto seguinte recomeça, também em colunas, abaixo.
 *
 * Módulo puro: a paginação usa a simulação para decidir o que cabe na página; editor, PDF e DOCX usam as faixas
 * para desenhar (CSS `column-count` com `column-fill: balance`; no Word, seções contínuas com `w:cols`).
 */

export const PT_POR_MM_FLUXO = 72 / 25.4;
const EPS = 0.5;
/** Espaço mínimo (pt) abaixo de um título "manter com o próximo" na mesma coluna (~2 linhas de texto de revista). */
export const RESERVA_MANTER_COM_PROXIMO_PT = 30;

/** Nº de colunas do fluxo contínuo da mestra (0 = desligado: mestra fixa ou de uma coluna). */
export function colunasDoFluxoContinuo(mestra) {
  if (!mestra || mestra.modo_aplicacao === 'fixa') return 0;
  const n = Math.trunc(Number(mestra.grade?.colunas) || 1);
  return n >= 2 ? Math.min(4, n) : 0;
}

/** Espaço entre colunas (mm) da mestra; 4,5 mm quando não definido. */
export function espacoEntreColunasMm(mestra) {
  const g = Number(mestra?.grade?.gap_mm);
  return Number.isFinite(g) && g >= 0 ? Math.min(30, g) : 4.5;
}

/** `grade` de uma mestra vinda de tema/JSON externo: colunas inteiras 1–12 e espaço entre colunas 0–30 mm. */
export function normalizarGradeMestra(grade) {
  const base = grade && typeof grade === 'object' && !Array.isArray(grade) ? grade : {};
  const n = Math.trunc(Number(base.colunas));
  const colunas = Number.isFinite(n) ? Math.min(12, Math.max(1, n)) : 1;
  const g = Number(base.gap_mm);
  return { ...base, colunas, gap_mm: Number.isFinite(g) ? Math.min(30, Math.max(0, g)) : (colunas > 1 ? 4.5 : 0) };
}

/** O bloco corta todas as colunas (figura/tabela larga)? A posição na grade de 12 (`col`/`span`) não decide isso. */
export const atravessaColunas = (bloco) => bloco?.atravessa_colunas === true;

/** Largura (pt) de UMA coluna, dada a largura útil da página. */
export function larguraDaColunaPt(larguraUtilPt, n, gapMm) {
  if (!n || n < 2) return larguraUtilPt;
  return Math.max(20, (larguraUtilPt - (n - 1) * gapMm * PT_POR_MM_FLUXO) / n);
}

/**
 * Faixas de uma página: sequências de blocos que correm nas colunas e blocos que atravessam todas.
 * [{ atravessa: false, blocos: [...] }, { atravessa: true, blocos: [figura] }, { atravessa: false, blocos: [...] }]
 */
export function faixasDoFluxoContinuo(blocos) {
  const faixas = [];
  for (const b of blocos || []) {
    if (b?.tipo === 'quebra_pagina') continue;
    if (atravessaColunas(b)) faixas.push({ atravessa: true, blocos: [b] });
    else if (faixas.at(-1)?.atravessa === false) faixas.at(-1).blocos.push(b);
    else faixas.push({ atravessa: false, blocos: [b] });
  }
  return faixas;
}

/**
 * Enche as colunas na ordem (esquerda → direita) com altura `C` por coluna.
 * `itens`: [{ h, divisivel, reserva }] — texto (divisível) continua na coluna seguinte; os demais pulam inteiros
 * para a próxima coluna. `reserva` é o espaço que precisa sobrar abaixo do item (título que não fica sozinho no pé
 * da coluna); vale só quando há um item depois dele.
 * Retorna { cabe, coluna, usado, livrePt } — `livrePt` é o que ainda cabe de texto (soma das sobras das colunas).
 */
export function simularColunas(itens, n, C) {
  let col = 0; let usado = 0;
  for (let i = 0; i < itens.length; i++) {
    const it = itens[i];
    const h = Math.max(0, it.h || 0);
    if (it.divisivel) {
      let resta = h;
      while (usado + resta > C + EPS) {
        resta -= Math.max(0, C - usado);
        col++; usado = 0;
        if (col >= n) return { cabe: false, coluna: col, usado: 0, livrePt: 0 };
      }
      usado += resta;
    } else {
      const precisa = h + (i < itens.length - 1 ? (it.reserva || 0) : 0);
      if (usado > EPS && usado + precisa > C + EPS) { col++; usado = 0; }
      if (col >= n || h > C + EPS) return { cabe: false, coluna: col, usado, livrePt: 0 };
      usado += h;
    }
  }
  return { cabe: true, coluna: col, usado, livrePt: Math.max(0, C - usado) + Math.max(0, n - 1 - col) * C };
}

/**
 * Altura (pt) das colunas equilibradas: a menor altura em que todos os itens cabem nas `n` colunas.
 * É o que o CSS (`column-fill: balance`) e o Word (quebra de seção contínua) fazem antes de uma figura larga
 * e no fim da seção.
 */
export function alturaEquilibradaPt(itens, n) {
  if (!itens?.length) return 0;
  const total = itens.reduce((t, x) => t + Math.max(0, x.h || 0), 0);
  if (n < 2) return total;
  let lo = Math.max(total / n, ...itens.filter(x => !x.divisivel).map(x => x.h || 0));
  let hi = Math.max(lo, total);
  if (simularColunas(itens, n, lo).cabe) return lo;
  for (let k = 0; k < 30 && hi - lo > 0.25; k++) {
    const meio = (lo + hi) / 2;
    if (simularColunas(itens, n, meio).cabe) hi = meio; else lo = meio;
  }
  return hi;
}

/** CSS da região em colunas (o mesmo no editor e no PDF). `gap` já com unidade. */
export function cssRegiaoColunas(n, gap) {
  return `column-count:${n}; column-gap:${gap}; column-fill:balance;`;
}

/** Blocos que nunca se partem entre duas colunas (o texto parte; figura, tabela, fórmula… não). */
const TIPOS_DE_TEXTO_CORRIDO = new Set(['paragrafo', 'texto', 'citacao', 'lista', 'referencias']);
export const quebraEntreColunas = (bloco) => TIPOS_DE_TEXTO_CORRIDO.has(bloco?.tipo);
