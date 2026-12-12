// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Link para IA (lado do app): criar e desligar o link secreto de um documento e buscar as propostas pendentes.
 * A chave nasce aqui e só o hash dela vai para o banco; o link fica guardado neste aparelho para copiar de novo.
 */
import { obterConfigSupabase } from './athenes_colaboracao.js';
import { cabecalhosSupabase } from './athenes_supabase_auth.js';

const CHAVE_LOCAL = (docId) => `athenes_link_ia:${docId}`;

export function gerarChaveIA() {
  const b = new Uint8Array(32);
  globalThis.crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function hashChaveIA(chave) {
  const dig = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(chave));
  return [...new Uint8Array(dig)].map(x => x.toString(16).padStart(2, '0')).join('');
}

export const montarLinkIA = (chave, origem = globalThis.location?.origin || '') => `${origem}/api/ia?k=${chave}`;

export function lerLinkIASalvo(docId) {
  try { return localStorage.getItem(CHAVE_LOCAL(docId)) || ''; } catch { return ''; }
}

async function pedir(caminho, opcoes, fetchImpl) {
  const cfg = obterConfigSupabase();
  const headers = { ...(await cabecalhosSupabase(cfg, { fetchImpl })), ...(opcoes.headers || {}) };
  const r = await fetchImpl(`${cfg.url}/rest/v1/${caminho}`, { ...opcoes, headers });
  if (!r.ok) {
    let msg = '';
    try { msg = (await r.json())?.message || ''; } catch { /* sem corpo */ }
    throw Object.assign(new Error(msg || `Erro ${r.status} no servidor.`), { status: r.status });
  }
  return r.status === 204 ? null : r.json().catch(() => null);
}

/** Cria um link novo (os antigos continuam valendo até serem desligados). Só o dono do documento consegue. */
export async function criarLinkIA(docId, fetchImpl = globalThis.fetch) {
  const chave = gerarChaveIA();
  await pedir('ia_acessos_athenes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify({ token_hash: await hashChaveIA(chave), doc_id: String(docId) })
  }, fetchImpl);
  const link = montarLinkIA(chave);
  try { localStorage.setItem(CHAVE_LOCAL(docId), link); } catch { /* sem armazenamento */ }
  return link;
}

/** Desliga todos os links de IA do documento. */
export async function desligarLinksIA(docId, fetchImpl = globalThis.fetch) {
  await pedir(`ia_acessos_athenes?doc_id=eq.${encodeURIComponent(docId)}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }, fetchImpl);
  try { localStorage.removeItem(CHAVE_LOCAL(docId)); } catch { /* sem armazenamento */ }
}

/**
 * Pega (e tira da fila) as propostas pendentes do documento. Apagar e devolver na mesma chamada garante que, com duas
 * pessoas com o documento aberto, só uma aplica cada proposta.
 */
export async function pegarPropostasPendentes(docId, fetchImpl = globalThis.fetch) {
  const linhas = await pedir(`ia_propostas_athenes?doc_id=eq.${encodeURIComponent(docId)}`, { method: 'DELETE', headers: { Prefer: 'return=representation' } }, fetchImpl);
  return (Array.isArray(linhas) ? linhas : [])
    .sort((a, b) => Number(a.id) - Number(b.id))
    .map(l => l.proposta)
    .filter(p => p && typeof p === 'object');
}
