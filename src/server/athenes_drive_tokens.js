// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — renovação do token do Google Drive pelo servidor (sem abrir janela no navegador).
 *
 * Fluxo:
 *  1. O navegador faz o login do Google com o fluxo de código (PKCE, acesso offline) e manda o código para
 *     `POST /api/drive/conectar`. O servidor troca o código usando o client secret e devolve o token de acesso,
 *     o ID token e, quando o Google entregou um refresh token, um "selado": o refresh token cifrado, que vence em
 *     10 minutos e só serve para o passo seguinte.
 *  2. Com a sessão da nuvem aberta, o navegador manda o selado para `POST /api/drive/guardar` (JWT do Supabase).
 *     O servidor confere que a conta Google do selado é a mesma do usuário e guarda o refresh token cifrado
 *     (AES-256-GCM, amarrado ao id do usuário) na tabela `drive_tokens_athenes`, usando o JWT do próprio usuário
 *     (RLS: cada um só enxerga a própria linha). O servidor não usa a chave de serviço do banco.
 *  3. Quando o token do navegador vence, `POST /api/drive/token` (JWT do Supabase) devolve um token novo.
 *     Refresh token revogado → apaga a linha e responde 410 { reconectar: true }.
 *  4. `POST /api/drive/desconectar` revoga no Google e apaga a linha.
 *
 * O refresh token nunca sai do servidor em claro e nunca é registrado em log. Tudo recebe `fetchImpl`/`env`
 * por parâmetro (testável sem rede).
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const GOOGLE_REVOKE = 'https://oauth2.googleapis.com/revoke';
const TABELA = 'drive_tokens_athenes';
const CLIENTE_PADRAO = '948015162542-j898e50a80pf0a9fo69belsar291fh41.apps.googleusercontent.com';
const VALIDADE_SELADO_MS = 10 * 60 * 1000;
const MARGEM_CACHE_MS = 5 * 60 * 1000;
const CONTEXTO_SELADO = 'athenes-drive-selado-v1';
const contextoGuardado = (userId) => `athenes-drive-token-v1:${userId}`;
// Só estes escopos podem ficar num refresh token guardado (nunca Gmail ou o Drive inteiro).
const ESCOPOS_PERMITIDOS = new Set(['openid', 'email', 'profile',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile']);

export function configDriveTokens(env = process.env) {
  const chave = Buffer.from(String(env.ATHENES_DRIVE_TOKEN_KEY || '').trim(), 'base64');
  return {
    clientId: String(env.ATHENES_GOOGLE_CLIENT_ID || CLIENTE_PADRAO).trim(),
    clientSecret: String(env.ATHENES_GOOGLE_CLIENT_SECRET || '').trim(),
    chave: chave.length === 32 ? chave : null,
    supabaseUrl: String(env.ATHENES_SUPABASE_URL || '').trim().replace(/\/+$/, ''),
    anonKey: String(env.ATHENES_SUPABASE_ANON_KEY || '').trim(),
    origem: String(env.APP_PUBLIC_URL || '').trim().replace(/\/+$/, '')
  };
}
const configurado = (c) => Boolean(c.clientSecret && c.chave && c.supabaseUrl && c.anonKey);

// ───────────── cifra ─────────────

export function selar(chave, dados, contexto) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', chave, iv);
  c.setAAD(Buffer.from(contexto, 'utf8'));
  const ct = Buffer.concat([c.update(JSON.stringify(dados), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), ct.toString('base64url')].join('.');
}

export function abrirSelado(chave, texto, contexto) {
  try {
    const [v, iv, tag, ct] = String(texto || '').split('.');
    if (v !== 'v1' || !iv || !tag || !ct) return null;
    const d = createDecipheriv('aes-256-gcm', chave, Buffer.from(iv, 'base64url'));
    d.setAAD(Buffer.from(contexto, 'utf8'));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8'));
  } catch { return null; }
}

function payloadJwt(jwt) {
  try { return JSON.parse(Buffer.from(String(jwt).split('.')[1], 'base64url').toString('utf8')); } catch { return null; }
}

// ───────────── Google e Supabase ─────────────

async function chamarGoogleToken(c, campos, fetchImpl) {
  const resp = await fetchImpl(GOOGLE_TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, ...campos }).toString(),
    signal: AbortSignal.timeout(15000)
  });
  const dados = await resp.json().catch(() => ({}));
  return { ok: resp.ok && !!dados.access_token, status: resp.status, dados };
}

/** Usuário dono do JWT (o GoTrue confere assinatura e validade). Null quando o JWT não vale. */
async function usuarioDoJwt(c, req, fetchImpl) {
  const m = /^Bearer\s+(\S+)$/i.exec(String(req.headers?.authorization || ''));
  if (!m) return null;
  const resp = await fetchImpl(`${c.supabaseUrl}/auth/v1/user`, {
    headers: { apikey: c.anonKey, Authorization: `Bearer ${m[1]}` }, signal: AbortSignal.timeout(10000)
  });
  if (!resp.ok) return null;
  const u = await resp.json().catch(() => null);
  return u?.id ? { ...u, jwt: m[1] } : null;
}

/** A conta Google (sub/e-mail confirmado) pertence a este usuário do Supabase? */
export function contaGoogleDoUsuario(usuario, { sub, email, emailVerificado }) {
  const ids = (usuario.identities || []).filter(i => i.provider === 'google');
  if (sub && ids.some(i => [i.identity_data?.sub, i.identity_data?.provider_id, i.provider_id, i.id].includes(sub))) return true;
  const mail = String(email || '').toLowerCase();
  return Boolean(emailVerificado && mail && String(usuario.email || '').toLowerCase() === mail);
}

function rest(c, usuario, caminho, opcoes = {}, fetchImpl) {
  return fetchImpl(`${c.supabaseUrl}/rest/v1/${caminho}`, {
    ...opcoes,
    headers: { apikey: c.anonKey, Authorization: `Bearer ${usuario.jwt}`, ...(opcoes.headers || {}) },
    signal: AbortSignal.timeout(10000)
  });
}
const filtroUsuario = (usuario) => `user_id=eq.${encodeURIComponent(usuario.id)}`;

async function lerGuardado(c, usuario, fetchImpl) {
  const resp = await rest(c, usuario, `${TABELA}?select=token_cifrado&${filtroUsuario(usuario)}`, {}, fetchImpl);
  if (!resp.ok) throw Object.assign(new Error('banco'), { status: 502 });
  const linhas = await resp.json().catch(() => []);
  return linhas?.[0]?.token_cifrado || '';
}

async function gravarGuardado(c, usuario, refreshToken, sub, fetchImpl) {
  const resp = await rest(c, usuario, `${TABELA}?on_conflict=user_id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({
      user_id: usuario.id, google_sub: sub || null,
      token_cifrado: selar(c.chave, { rt: refreshToken }, contextoGuardado(usuario.id)),
      atualizado_em: new Date().toISOString()
    })
  }, fetchImpl);
  return resp.ok;
}

const apagarGuardado = (c, usuario, fetchImpl) =>
  rest(c, usuario, `${TABELA}?${filtroUsuario(usuario)}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }, fetchImpl).catch(() => null);

const escoposSeguros = (escopo) => String(escopo || '').split(/\s+/).filter(Boolean).every(e => ESCOPOS_PERMITIDOS.has(e));

// ───────────── rotas ─────────────

/**
 * Rotas `/api/drive/*`. Opções: `env`, `fetchImpl`, `agora` (relógio, para testes).
 * Sem client secret, chave de cifra ou Supabase configurados, só `/api/drive/disponivel` responde ({ ativo: false }).
 */
export function criarRotasDrive({ env = process.env, fetchImpl = globalThis.fetch, agora = () => Date.now() } = {}) {
  const c = configDriveTokens(env);
  const cache = new Map();   // userId → { accessToken, expiraEm }: vários aparelhos não pedem ao Google toda hora
  const emCurso = new Map(); // userId → Promise: pedidos simultâneos do mesmo usuário viram uma renovação só

  const exigir = (metodo, fn) => async (req, res) => {
    if (req.method !== metodo) return res.status(405).json({ erro: 'Método não permitido.' });
    if (metodo !== 'GET' && !configurado(c)) return res.status(503).json({ erro: 'Renovação do Drive não está configurada neste servidor.' });
    try { return await fn(req, res); }
    catch (e) {
      console.error('drive_token_falhou', JSON.stringify({ rota: req.url?.split('?')[0], status: e.status || 0 }));
      return res.status(502).json({ erro: 'Não foi possível falar com o Google agora. Tente de novo em instantes.' });
    }
  };

  const redirectPermitido = (req, uri) => {
    try {
      const u = new URL(uri);
      if (c.origem) return u.href === `${c.origem}/oauth_callback.html`;
      return u.pathname === '/oauth_callback.html' && u.host === req.headers?.host && !u.search && !u.hash;
    } catch { return false; }
  };

  const disponivel = async (req, res) => {
    if (!['GET', 'HEAD'].includes(req.method)) return res.status(405).json({ erro: 'Método não permitido.' });
    return res.status(200).json(configurado(c) ? { ativo: true, clientId: c.clientId } : { ativo: false });
  };

  const conectar = exigir('POST', async (req, res) => {
    const { codigo, verificador, redirectUri } = req.body || {};
    if (typeof codigo !== 'string' || !codigo || codigo.length > 2048 ||
        typeof verificador !== 'string' || !/^[A-Za-z0-9._~-]{43,128}$/.test(verificador) ||
        typeof redirectUri !== 'string' || !redirectPermitido(req, redirectUri)) {
      return res.status(400).json({ erro: 'Pedido de login inválido.' });
    }
    const r = await chamarGoogleToken(c, { grant_type: 'authorization_code', code: codigo, code_verifier: verificador, redirect_uri: redirectUri }, fetchImpl);
    if (!r.ok) {
      const motivo = /^[a-z_]{1,40}$/.test(String(r.dados?.error || '')) ? r.dados.error : `http_${r.status}`;
      console.error('drive_conectar_recusado', JSON.stringify({ motivo, status: r.status }));
      return res.status(400).json({ erro: `O Google recusou o login (${motivo}). Tente de novo.`, motivo });
    }
    const claims = payloadJwt(r.dados.id_token); // veio direto do Google (TLS + client secret): não precisa conferir assinatura
    const emissorOk = ['accounts.google.com', 'https://accounts.google.com'].includes(claims?.iss);
    const audOk = Array.isArray(claims?.aud) ? claims.aud.includes(c.clientId) : claims?.aud === c.clientId;
    if (!claims?.sub || !emissorOk || !audOk) return res.status(400).json({ erro: 'O Google não devolveu uma conta válida.' });
    const selado = r.dados.refresh_token && escoposSeguros(r.dados.scope)
      ? selar(c.chave, { rt: r.dados.refresh_token, sub: claims.sub, email: claims.email || '', emailVerificado: claims.email_verified === true || claims.email_verified === 'true', criadoEm: agora() }, CONTEXTO_SELADO)
      : '';
    return res.status(200).json({ accessToken: r.dados.access_token, idToken: r.dados.id_token, expiresIn: Number(r.dados.expires_in) || 3600, selado });
  });

  const guardar = exigir('POST', async (req, res) => {
    const usuario = await usuarioDoJwt(c, req, fetchImpl);
    if (!usuario) return res.status(401).json({ erro: 'Entre de novo na sua conta.' });
    const dados = abrirSelado(c.chave, req.body?.selado, CONTEXTO_SELADO);
    if (!dados?.rt || !(agora() - Number(dados.criadoEm) < VALIDADE_SELADO_MS)) return res.status(400).json({ erro: 'A autorização do Drive venceu. Conecte de novo.' });
    if (!contaGoogleDoUsuario(usuario, dados)) return res.status(403).json({ erro: 'A conta Google autorizada não é a mesma da sua conta do Athenes.' });
    if (!(await gravarGuardado(c, usuario, dados.rt, dados.sub, fetchImpl))) return res.status(502).json({ erro: 'Não foi possível guardar a autorização do Drive.' });
    cache.delete(usuario.id);
    return res.status(200).json({ ok: true });
  });

  async function renovar(usuario) {
    const guardado = await lerGuardado(c, usuario, fetchImpl);
    const dados = guardado ? abrirSelado(c.chave, guardado, contextoGuardado(usuario.id)) : null;
    if (!dados?.rt) return { status: 404, corpo: { erro: 'O Drive não está autorizado neste servidor. Reconecte o Drive.', reconectar: true } };
    const r = await chamarGoogleToken(c, { grant_type: 'refresh_token', refresh_token: dados.rt }, fetchImpl);
    if (!r.ok) {
      if (r.dados?.error === 'invalid_grant' || r.status === 401) {
        await apagarGuardado(c, usuario, fetchImpl);
        return { status: 410, corpo: { erro: 'A autorização do Drive foi revogada. Reconecte o Drive.', reconectar: true } };
      }
      throw Object.assign(new Error('google'), { status: r.status });
    }
    if (r.dados.refresh_token && r.dados.refresh_token !== dados.rt) await gravarGuardado(c, usuario, r.dados.refresh_token, null, fetchImpl);
    const item = { accessToken: r.dados.access_token, expiraEm: agora() + (Number(r.dados.expires_in) || 3600) * 1000 };
    cache.set(usuario.id, item);
    return { status: 200, item };
  }

  const token = exigir('POST', async (req, res) => {
    const usuario = await usuarioDoJwt(c, req, fetchImpl);
    if (!usuario) return res.status(401).json({ erro: 'Entre de novo na sua conta.' });
    let item = cache.get(usuario.id);
    if (!item || item.expiraEm - MARGEM_CACHE_MS <= agora()) {
      let p = emCurso.get(usuario.id);
      if (!p) { p = renovar(usuario).finally(() => emCurso.delete(usuario.id)); emCurso.set(usuario.id, p); }
      const r = await p;
      if (r.status !== 200) return res.status(r.status).json(r.corpo);
      item = r.item;
    }
    return res.status(200).json({ accessToken: item.accessToken, expiresIn: Math.max(60, Math.floor((item.expiraEm - agora()) / 1000)) });
  });

  const desconectar = exigir('POST', async (req, res) => {
    const usuario = await usuarioDoJwt(c, req, fetchImpl);
    if (!usuario) return res.status(401).json({ erro: 'Entre de novo na sua conta.' });
    cache.delete(usuario.id);
    const guardado = await lerGuardado(c, usuario, fetchImpl).catch(() => '');
    const dados = guardado ? abrirSelado(c.chave, guardado, contextoGuardado(usuario.id)) : null;
    if (dados?.rt) {
      await fetchImpl(GOOGLE_REVOKE, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: dados.rt }).toString(), signal: AbortSignal.timeout(10000) }).catch(() => null);
    }
    await apagarGuardado(c, usuario, fetchImpl);
    return res.status(200).json({ ok: true });
  });

  return {
    '/api/drive/disponivel': disponivel,
    '/api/drive/conectar': conectar,
    '/api/drive/guardar': guardar,
    '/api/drive/token': token,
    '/api/drive/desconectar': desconectar
  };
}
