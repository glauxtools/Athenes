// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — conversa com o servidor do Athenes para manter o Google Drive conectado sem abrir janela.
 *
 * O servidor guarda (cifrada) a autorização duradoura do Google e devolve um token novo do Drive quando o
 * do navegador vence. Aqui só ficam as chamadas HTTP: nenhuma abre janela, e nenhuma vê o refresh token
 * (o navegador só carrega o "selado", cifrado pelo servidor, entre o login e a gravação).
 * Onde não há esse servidor (versão estática, app Android), `/api/drive/disponivel` falha e o Athenes
 * segue com o login de sempre (token de 1 h).
 */

const BASE = '/api/drive';
const VALIDADE_CONSULTA_MS = 10 * 60 * 1000;
let consulta = null; // { valor: { ativo, clientId }, em }

const tempoLimite = (ms) => (typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined);

async function postar(caminho, corpo, { fetchImpl = globalThis.fetch, jwt = '' } = {}) {
  const resp = await fetchImpl(`${BASE}/${caminho}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}) },
    body: JSON.stringify(corpo || {}),
    signal: tempoLimite(20000)
  });
  const dados = await resp.json().catch(() => ({}));
  return { ok: resp.ok, status: resp.status, dados: dados || {} };
}

/** O servidor sabe renovar o Drive para este client ID? (consulta guardada por 10 min; falha = não) */
export async function servidorRenovaDrive({ clientId = '', fetchImpl = globalThis.fetch, agora = Date.now() } = {}) {
  if (!consulta || agora - consulta.em > VALIDADE_CONSULTA_MS) {
    let valor = { ativo: false };
    try {
      const resp = await fetchImpl(`${BASE}/disponivel`, { signal: tempoLimite(4000) });
      if (resp.ok) valor = (await resp.json()) || valor;
    } catch { /* sem servidor: segue o login de sempre */ }
    consulta = { valor, em: agora };
  }
  return Boolean(consulta.valor?.ativo) && (!clientId || consulta.valor.clientId === clientId);
}

/** Depois de uma falha do servidor no login, usa o fluxo antigo por um tempo (evita repetir o erro). */
export const marcarServidorIndisponivel = (agora = Date.now()) => { consulta = { valor: { ativo: false }, em: agora }; };
export const esquecerConsultaServidor = () => { consulta = null; };

/** Troca o código do login (fluxo PKCE) por { accessToken, idToken, expiresIn, selado }. Lança com a explicação. */
export async function trocarCodigoNoServidor({ codigo, verificador, redirectUri }, opcoes = {}) {
  const r = await postar('conectar', { codigo, verificador, redirectUri }, opcoes);
  if (!r.ok || !r.dados.accessToken || !r.dados.idToken) throw new Error(r.dados.erro || `Não foi possível concluir o login do Google pelo servidor (${r.status}).`);
  return { accessToken: r.dados.accessToken, idToken: r.dados.idToken, expiresIn: Number(r.dados.expiresIn) || 3600, selado: r.dados.selado || '' };
}

/** Guarda no servidor a autorização duradoura (precisa da sessão da nuvem). true quando ficou guardada. */
export async function guardarRenovacaoNoServidor(selado, jwt, opcoes = {}) {
  if (!selado || !jwt) return false;
  try { return (await postar('guardar', { selado }, { ...opcoes, jwt })).ok; } catch { return false; }
}

/**
 * Pede um token novo do Drive. Devolve { accessToken, expiresIn } quando deu certo, { reconectar: true } quando o
 * servidor não tem (ou perdeu) a autorização e só um novo login resolve, ou null para falhas passageiras.
 */
export async function pedirTokenAoServidor(jwt, opcoes = {}) {
  if (!jwt) return null;
  let r;
  try { r = await postar('token', {}, { ...opcoes, jwt }); } catch { return null; }
  if (r.ok && r.dados.accessToken) return { accessToken: r.dados.accessToken, expiresIn: Number(r.dados.expiresIn) || 3600 };
  if (r.dados.reconectar) return { reconectar: true };
  return null;
}

/** Revoga no Google e apaga do servidor a autorização duradoura. */
export async function desconectarRenovacaoNoServidor(jwt, opcoes = {}) {
  if (!jwt) return false;
  try { return (await postar('desconectar', {}, { ...opcoes, jwt })).ok; } catch { return false; }
}
