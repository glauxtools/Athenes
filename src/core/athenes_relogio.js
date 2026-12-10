// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Relógio comum a todos os aparelhos. Cada computador/celular tem o próprio relógio, às vezes minutos fora;
 * as datas de alteração são comparadas entre aparelhos, então carimbamos com a hora do servidor do Athenes
 * (deslocamento medido em /api/hora, descontando metade do tempo de ida e volta).
 */
let deslocamentoMs = 0;
let medido = false;

/** Aplica a hora devolvida pelo servidor (função pura de cálculo exposta para teste). */
export function calcularDeslocamento(horaServidorMs, enviadoMs, recebidoMs) {
  if (!Number.isFinite(horaServidorMs) || !Number.isFinite(enviadoMs) || !Number.isFinite(recebidoMs)) return 0;
  const meio = enviadoMs + (recebidoMs - enviadoMs) / 2;
  const d = Math.round(horaServidorMs - meio);
  return Math.abs(d) < 1500 ? 0 : d; // diferença pequena é ruído de rede
}

export async function sincronizarRelogio(fetchImpl = globalThis.fetch) {
  if (typeof fetchImpl !== 'function') return deslocamentoMs;
  try {
    const t0 = Date.now();
    const resp = await fetchImpl('/api/hora', { cache: 'no-store' });
    const t1 = Date.now();
    if (!resp.ok) return deslocamentoMs;
    const { agora } = await resp.json();
    deslocamentoMs = calcularDeslocamento(Number(agora), t0, t1);
    medido = true;
  } catch (_) { /* sem rede: segue com o relógio do aparelho */ }
  return deslocamentoMs;
}

export const relogioMedido = () => medido;
export const definirDeslocamento = (ms) => { deslocamentoMs = Number(ms) || 0; medido = true; };
export const agoraMs = () => Date.now() + deslocamentoMs;
export const agoraISO = () => new Date(agoraMs()).toISOString();
