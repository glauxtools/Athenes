// SPDX-License-Identifier: GPL-3.0-or-later
// Renovação do token do Google Drive pelo servidor do Athenes: troca do código, guarda cifrada por usuário,
// renovação, revogação e o lado do navegador (que nunca abre janela em segundo plano).
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { criarRotasDrive, abrirSelado, selar } from '../src/server/athenes_drive_tokens.js';

const CID = 'cliente-teste.apps.googleusercontent.com';
const ESCOPO_OK = 'openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/drive.file';
const jwt = (payload) => `h.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.s`;
const env = (extra = {}) => ({
  ATHENES_GOOGLE_CLIENT_ID: CID, ATHENES_GOOGLE_CLIENT_SECRET: 'segredo', ATHENES_DRIVE_TOKEN_KEY: randomBytes(32).toString('base64'),
  ATHENES_SUPABASE_URL: 'https://db.exemplo', ATHENES_SUPABASE_ANON_KEY: 'anon', APP_PUBLIC_URL: 'https://athenes.exemplo', ...extra
});
const REDIRECT = 'https://athenes.exemplo/oauth_callback.html';

/** Google + GoTrue + PostgREST (com RLS por dono) em memória. */
function mundo({ escopo = ESCOPO_OK, refreshToken = 'RT-ana', sub = 'g-ana', email = 'ana@x.com' } = {}) {
  const linhas = new Map();
  const validos = new Set([refreshToken]);
  const usuarios = {
    'jwt-ana': { id: 'u-ana', email: 'ana@x.com', identities: [{ provider: 'google', identity_data: { sub: 'g-ana', email: 'ana@x.com' } }] },
    'jwt-bia': { id: 'u-bia', email: 'bia@x.com', identities: [{ provider: 'google', identity_data: { sub: 'g-bia', email: 'bia@x.com' } }] }
  };
  const log = { google: [], revogados: [], rest: [] };
  let falhaGoogle = 0;
  const resp = (corpo, status = 200) => ({ ok: status < 400, status, json: async () => corpo });
  const fetchImpl = async (url, op = {}) => {
    const u = new URL(url);
    if (url === 'https://oauth2.googleapis.com/token') {
      const f = Object.fromEntries(new URLSearchParams(op.body));
      log.google.push(f);
      if (f.client_secret !== 'segredo') return resp({ error: 'invalid_client' }, 401);
      if (falhaGoogle) return resp({ error: 'backend' }, falhaGoogle);
      if (f.grant_type === 'authorization_code') {
        if (f.code !== 'CODIGO' || !f.code_verifier) return resp({ error: 'invalid_grant' }, 400);
        return resp({ access_token: 'AT-login', expires_in: 3599, scope: escopo, ...(refreshToken ? { refresh_token: refreshToken } : {}),
          id_token: jwt({ iss: 'https://accounts.google.com', aud: CID, sub, email, email_verified: true, nonce: 'NH' }) });
      }
      if (f.grant_type === 'refresh_token') {
        if (!validos.has(f.refresh_token)) return resp({ error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }, 400);
        return resp({ access_token: `AT-${log.google.length}`, expires_in: 3599, scope: escopo });
      }
    }
    if (url === 'https://oauth2.googleapis.com/revoke') { const t = new URLSearchParams(op.body).get('token'); log.revogados.push(t); validos.delete(t); return resp({}); }
    const usuario = usuarios[String(op.headers?.Authorization || '').replace(/^Bearer /, '')];
    if (u.pathname === '/auth/v1/user') return usuario ? resp(usuario) : resp({ msg: 'invalid JWT' }, 401);
    if (u.pathname === '/rest/v1/drive_tokens_athenes') {
      log.rest.push(op.method || 'GET');
      if (!usuario) return resp({}, 401);
      const alvo = /^eq\.(.+)$/.exec(u.searchParams.get('user_id') || '')?.[1];
      if ((op.method || 'GET') === 'GET') return resp(alvo === usuario.id && linhas.has(alvo) ? [linhas.get(alvo)] : []);
      if (op.method === 'DELETE') { if (alvo === usuario.id) linhas.delete(alvo); return resp(null, 204); }
      if (op.method === 'POST') {
        const linha = JSON.parse(op.body);
        if (linha.user_id !== usuario.id) return resp({ message: 'RLS' }, 403);
        linhas.set(linha.user_id, linha); return resp(null, 201);
      }
    }
    return resp({ erro: 'rota desconhecida' }, 404);
  };
  return { fetchImpl, linhas, validos, log, usuarios, falharGoogle: (s) => { falhaGoogle = s; } };
}

function chamar(rotas, caminho, { metodo = 'POST', corpo = {}, jwtUsuario = '' } = {}) {
  const res = { statusCode: 200, body: undefined, status(n) { this.statusCode = n; return this; }, json(b) { this.body = b; return this; }, setHeader() {} };
  const req = { method: metodo, url: caminho, headers: { host: 'athenes.exemplo', ...(jwtUsuario ? { authorization: `Bearer ${jwtUsuario}` } : {}) }, body: corpo };
  return Promise.resolve(rotas[caminho](req, res)).then(() => res);
}
const VERIFICADOR = 'v'.repeat(64);
const conectar = (rotas, extra = {}) => chamar(rotas, '/api/drive/conectar', { corpo: { codigo: 'CODIGO', verificador: VERIFICADOR, redirectUri: REDIRECT, ...extra } });

test('sem client secret ou chave de cifra a renovação fica desligada e não toca no Google', async () => {
  const m = mundo();
  const rotas = criarRotasDrive({ env: env({ ATHENES_GOOGLE_CLIENT_SECRET: '' }), fetchImpl: m.fetchImpl });
  assert.deepEqual((await chamar(rotas, '/api/drive/disponivel', { metodo: 'GET' })).body, { ativo: false });
  assert.equal((await conectar(rotas)).statusCode, 503);
  assert.equal((await chamar(rotas, '/api/drive/token', { jwtUsuario: 'jwt-ana' })).statusCode, 503);
  const curta = criarRotasDrive({ env: env({ ATHENES_DRIVE_TOKEN_KEY: Buffer.from('curta').toString('base64') }), fetchImpl: m.fetchImpl });
  assert.equal((await chamar(curta, '/api/drive/disponivel', { metodo: 'GET' })).body.ativo, false, 'chave que não tem 32 bytes não vale');
  assert.equal(m.log.google.length, 0);
  const ativa = criarRotasDrive({ env: env(), fetchImpl: m.fetchImpl });
  assert.deepEqual((await chamar(ativa, '/api/drive/disponivel', { metodo: 'GET' })).body, { ativo: true, clientId: CID });
});

test('login único: troca o código, guarda o refresh token cifrado do usuário e depois renova sem janela', async () => {
  const m = mundo(); let agora = 1_000_000;
  const rotas = criarRotasDrive({ env: env(), fetchImpl: m.fetchImpl, agora: () => agora });
  const r = await conectar(rotas);
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.accessToken, 'AT-login');
  assert.ok(r.body.idToken && r.body.selado);
  assert.equal(m.log.google[0].code_verifier, VERIFICADOR, 'PKCE: o verificador vai junto com o código');
  assert.ok(!JSON.stringify(r.body).includes('RT-ana'), 'o refresh token não volta em claro para o navegador');

  assert.equal((await chamar(rotas, '/api/drive/guardar', { corpo: { selado: r.body.selado } })).statusCode, 401, 'sem a sessão da nuvem não guarda');
  const g = await chamar(rotas, '/api/drive/guardar', { corpo: { selado: r.body.selado }, jwtUsuario: 'jwt-ana' });
  assert.equal(g.statusCode, 200);
  const linha = m.linhas.get('u-ana');
  assert.ok(linha && !linha.token_cifrado.includes('RT-ana'), 'no banco fica só o texto cifrado');
  assert.equal(linha.google_sub, 'g-ana');

  const t1 = await chamar(rotas, '/api/drive/token', { jwtUsuario: 'jwt-ana' });
  assert.equal(t1.statusCode, 200);
  assert.match(t1.body.accessToken, /^AT-/);
  assert.equal(m.log.google.at(-1).grant_type, 'refresh_token');
  const chamadasGoogle = m.log.google.length;
  const t2 = await chamar(rotas, '/api/drive/token', { jwtUsuario: 'jwt-ana' });
  assert.equal(t2.body.accessToken, t1.body.accessToken, 'outro aparelho logo depois recebe o mesmo token');
  assert.equal(m.log.google.length, chamadasGoogle, 'sem nova ida ao Google enquanto o token vale');
  agora += 56 * 60 * 1000; // a 5 min do fim: renova
  const t3 = await chamar(rotas, '/api/drive/token', { jwtUsuario: 'jwt-ana' });
  assert.notEqual(t3.body.accessToken, t1.body.accessToken);
  assert.equal(m.log.google.length, chamadasGoogle + 1);

  // a linha cifrada da Ana copiada para a Bia (ex.: alguém com acesso ao banco) não abre para a Bia
  m.linhas.set('u-bia', { ...m.linhas.get('u-ana'), user_id: 'u-bia' });
  const roubo = await chamar(rotas, '/api/drive/token', { jwtUsuario: 'jwt-bia' });
  assert.equal(roubo.statusCode, 404);
  assert.equal(m.log.google.length, chamadasGoogle + 1, 'nada foi pedido ao Google com o token da Ana');
});

test('pedidos simultâneos do mesmo usuário viram uma única renovação no Google', async () => {
  const m = mundo();
  const rotas = criarRotasDrive({ env: env(), fetchImpl: m.fetchImpl });
  const { body } = await conectar(rotas);
  await chamar(rotas, '/api/drive/guardar', { corpo: { selado: body.selado }, jwtUsuario: 'jwt-ana' });
  const antes = m.log.google.length;
  const rs = await Promise.all([1, 2, 3].map(() => chamar(rotas, '/api/drive/token', { jwtUsuario: 'jwt-ana' })));
  assert.deepEqual(rs.map(r => r.statusCode), [200, 200, 200]);
  assert.equal(new Set(rs.map(r => r.body.accessToken)).size, 1);
  assert.equal(m.log.google.length, antes + 1);
});

test('falha: sem refresh token guardado o servidor pede para reconectar', async () => {
  const m = mundo();
  const rotas = criarRotasDrive({ env: env(), fetchImpl: m.fetchImpl });
  const r = await chamar(rotas, '/api/drive/token', { jwtUsuario: 'jwt-ana' });
  assert.equal(r.statusCode, 404);
  assert.equal(r.body.reconectar, true);
  assert.equal((await chamar(rotas, '/api/drive/token', { jwtUsuario: 'jwt-falso' })).statusCode, 401, 'JWT que o Supabase não reconhece');
  assert.equal((await chamar(rotas, '/api/drive/token')).statusCode, 401, 'sem JWT');
  assert.equal(m.log.google.length, 0);
});

test('falha: refresh token revogado no Google apaga a linha e pede para reconectar; erro passageiro mantém', async () => {
  const m = mundo();
  const rotas = criarRotasDrive({ env: env(), fetchImpl: m.fetchImpl });
  const { body } = await conectar(rotas);
  await chamar(rotas, '/api/drive/guardar', { corpo: { selado: body.selado }, jwtUsuario: 'jwt-ana' });

  m.falharGoogle(503);
  const passageiro = await chamar(rotas, '/api/drive/token', { jwtUsuario: 'jwt-ana' });
  assert.equal(passageiro.statusCode, 502);
  assert.ok(m.linhas.has('u-ana'), 'Google fora do ar não apaga a autorização');
  m.falharGoogle(0);

  m.validos.clear(); // a pessoa removeu o acesso do Athenes na conta Google
  const r = await chamar(rotas, '/api/drive/token', { jwtUsuario: 'jwt-ana' });
  assert.equal(r.statusCode, 410);
  assert.equal(r.body.reconectar, true);
  assert.equal(m.linhas.has('u-ana'), false);
  assert.equal((await chamar(rotas, '/api/drive/token', { jwtUsuario: 'jwt-ana' })).statusCode, 404);
});

test('o selado só serve para a mesma conta Google, vence em 10 min e não vale como token guardado de outro usuário', async () => {
  const m = mundo(); let agora = 5_000_000;
  const e = env();
  const rotas = criarRotasDrive({ env: e, fetchImpl: m.fetchImpl, agora: () => agora });
  const { body } = await conectar(rotas);
  const outra = await chamar(rotas, '/api/drive/guardar', { corpo: { selado: body.selado }, jwtUsuario: 'jwt-bia' });
  assert.equal(outra.statusCode, 403, 'a Bia não guarda a autorização da conta Google da Ana');
  assert.equal((await chamar(rotas, '/api/drive/guardar', { corpo: { selado: body.selado.slice(0, -4) + 'AAAA' }, jwtUsuario: 'jwt-ana' })).statusCode, 400, 'selado adulterado');
  agora += 11 * 60 * 1000;
  assert.equal((await chamar(rotas, '/api/drive/guardar', { corpo: { selado: body.selado }, jwtUsuario: 'jwt-ana' })).statusCode, 400, 'selado vencido');
  assert.equal(m.linhas.size, 0);

  // a cifra amarra o texto ao dono: a linha da Ana copiada para a Bia não abre
  const chave = Buffer.from(e.ATHENES_DRIVE_TOKEN_KEY, 'base64');
  const daAna = selar(chave, { rt: 'RT-ana' }, 'athenes-drive-token-v1:u-ana');
  assert.equal(abrirSelado(chave, daAna, 'athenes-drive-token-v1:u-bia'), null);
  assert.deepEqual(abrirSelado(chave, daAna, 'athenes-drive-token-v1:u-ana'), { rt: 'RT-ana' });
});

test('pedido de login inválido, código recusado e escopo amplo demais não geram autorização guardada', async () => {
  const m = mundo();
  const rotas = criarRotasDrive({ env: env(), fetchImpl: m.fetchImpl });
  assert.equal((await conectar(rotas, { redirectUri: 'https://malicioso.exemplo/oauth_callback.html' })).statusCode, 400);
  assert.equal((await conectar(rotas, { verificador: 'curto' })).statusCode, 400);
  assert.equal(m.log.google.length, 0, 'nada vai ao Google com pedido inválido');
  assert.equal((await conectar(rotas, { codigo: 'OUTRO' })).statusCode, 400);

  const amplo = mundo({ escopo: `${ESCOPO_OK} https://www.googleapis.com/auth/gmail.send` });
  const r = await conectar(criarRotasDrive({ env: env(), fetchImpl: amplo.fetchImpl }));
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.selado, '', 'com Gmail no escopo o refresh token não é guardado');

  const semRefresh = mundo({ refreshToken: '' });
  const r2 = await conectar(criarRotasDrive({ env: env(), fetchImpl: semRefresh.fetchImpl }));
  assert.equal(r2.statusCode, 200);
  assert.equal(r2.body.selado, '', 'o Google só manda refresh token no primeiro consentimento');
});

test('desconectar revoga no Google e apaga a autorização guardada', async () => {
  const m = mundo();
  const rotas = criarRotasDrive({ env: env(), fetchImpl: m.fetchImpl });
  const { body } = await conectar(rotas);
  await chamar(rotas, '/api/drive/guardar', { corpo: { selado: body.selado }, jwtUsuario: 'jwt-ana' });
  const r = await chamar(rotas, '/api/drive/desconectar', { jwtUsuario: 'jwt-ana' });
  assert.equal(r.statusCode, 200);
  assert.deepEqual(m.log.revogados, ['RT-ana']);
  assert.equal(m.linhas.has('u-ana'), false);
});

// ───────────── lado do navegador ─────────────

const storageFalso = () => { const mapa = new Map(); globalThis.localStorage = { getItem: k => mapa.get(k) ?? null, setItem: (k, v) => mapa.set(k, String(v)), removeItem: k => mapa.delete(k) }; };

/** O navegador fala com as rotas reais do servidor (sem rede). */
function ponte(rotas) {
  const chamadas = [];
  const fetchImpl = async (url, op = {}) => {
    chamadas.push(url);
    const rota = rotas[url];
    if (!rota) return { ok: false, status: 404, json: async () => ({}) };
    const res = { statusCode: 200, body: undefined, status(n) { this.statusCode = n; return this; }, json(b) { this.body = b; return this; }, setHeader() {} };
    await rota({ method: op.method || 'GET', url, headers: { host: 'athenes.exemplo', authorization: op.headers?.Authorization }, body: op.body ? JSON.parse(op.body) : {} }, res);
    return { ok: res.statusCode < 400, status: res.statusCode, json: async () => res.body };
  };
  return { fetchImpl, chamadas };
}

function semJanela(t) {
  const abrir = t.mock.fn(() => null);
  const initTokenClient = t.mock.fn();
  const anterior = globalThis.window;
  globalThis.window = { open: abrir, google: { accounts: { oauth2: { initTokenClient } } }, addEventListener() {}, removeEventListener() {}, dispatchEvent() {} };
  t.after(() => { if (anterior === undefined) delete globalThis.window; else globalThis.window = anterior; });
  return () => abrir.mock.callCount() + initTokenClient.mock.callCount();
}

test('obterTokenDrive renova pelo servidor quando o token vence, guarda o novo e não abre janela', async (t) => {
  const { obterTokenDrive, driveConectado } = await import('../src/core/athenes_drive_sync.js');
  const { obterConfigGoogleDrive, salvarConfigGoogleDrive } = await import('../src/core/athenes_colaboracao.js');
  storageFalso();
  const janelas = semJanela(t);
  const m = mundo();
  const rotas = criarRotasDrive({ env: env(), fetchImpl: m.fetchImpl });
  const { body } = await conectar(rotas);
  await chamar(rotas, '/api/drive/guardar', { corpo: { selado: body.selado }, jwtUsuario: 'jwt-ana' });
  const p = ponte(rotas);

  salvarConfigGoogleDrive({ ...obterConfigGoogleDrive(), accessToken: '', accessTokenExpiraEm: 0, renovacaoServidor: true });
  assert.equal(driveConectado(), true, 'sem token no aparelho, mas o servidor renova: continua conectado');
  const tokens = await Promise.all([1, 2].map(() => obterTokenDrive({ fetchImpl: p.fetchImpl, obterJwt: async () => 'jwt-ana' })));
  assert.match(tokens[0], /^AT-/);
  assert.equal(tokens[0], tokens[1]);
  assert.equal(p.chamadas.filter(u => u === '/api/drive/token').length, 1, 'chamadas simultâneas viram um pedido só');
  const cfg = obterConfigGoogleDrive();
  assert.equal(cfg.accessToken, tokens[0]);
  assert.ok(cfg.accessTokenExpiraEm > Date.now() + 50 * 60 * 1000, 'validade gravada (com a margem de 2 min)');
  assert.equal(await obterTokenDrive({ fetchImpl: p.fetchImpl, obterJwt: async () => 'jwt-ana' }), tokens[0]);
  assert.equal(p.chamadas.length, 1, 'token ainda válido: nem pergunta ao servidor');
  assert.equal(janelas(), 0, 'nada em segundo plano abre janela');
});

test('obterTokenDrive: servidor sem a autorização (ou revogada) pausa e pede consentimento no próximo login', async (t) => {
  const { obterTokenDrive } = await import('../src/core/athenes_drive_sync.js');
  const { obterConfigGoogleDrive, salvarConfigGoogleDrive } = await import('../src/core/athenes_colaboracao.js');
  storageFalso();
  const janelas = semJanela(t);
  const p = ponte(criarRotasDrive({ env: env(), fetchImpl: mundo().fetchImpl }));
  const vencido = { ...obterConfigGoogleDrive(), accessToken: 'velho', accessTokenExpiraEm: 1, renovacaoServidor: true };
  salvarConfigGoogleDrive(vencido);
  assert.equal(await obterTokenDrive({ cfg: vencido, fetchImpl: p.fetchImpl, obterJwt: async () => 'jwt-ana' }), null);
  const cfg = obterConfigGoogleDrive();
  assert.equal(cfg.renovacaoServidor, undefined, 'deixa de tentar o servidor');
  assert.equal(cfg.pedirConsentimento, true, 'o próximo "Reconectar Drive" pede a autorização duradoura de novo');
  assert.equal(await obterTokenDrive({ cfg, fetchImpl: p.fetchImpl, obterJwt: async () => 'jwt-ana' }), null);
  assert.equal(p.chamadas.length, 1, 'sem a marca, não pergunta mais ao servidor');
  assert.equal(janelas(), 0);
});

test('obterTokenDrive: sem sessão da nuvem ou com a rede fora, devolve null e tenta de novo depois', async (t) => {
  const { obterTokenDrive } = await import('../src/core/athenes_drive_sync.js');
  const { obterConfigGoogleDrive, salvarConfigGoogleDrive } = await import('../src/core/athenes_colaboracao.js');
  storageFalso();
  const janelas = semJanela(t);
  const vencido = { ...obterConfigGoogleDrive(), accessToken: 'velho', accessTokenExpiraEm: 1, renovacaoServidor: true };
  salvarConfigGoogleDrive(vencido);
  let chamadas = 0;
  const fora = async () => { chamadas++; throw new TypeError('Failed to fetch'); };
  assert.equal(await obterTokenDrive({ cfg: vencido, fetchImpl: fora, obterJwt: async () => null }), null);
  assert.equal(chamadas, 0, 'sem JWT não há o que pedir');
  assert.equal(await obterTokenDrive({ cfg: vencido, fetchImpl: fora, obterJwt: async () => 'jwt-ana' }), null);
  assert.equal(chamadas, 1);
  assert.equal(obterConfigGoogleDrive().renovacaoServidor, true, 'falha de rede não desliga a renovação');
  assert.equal(janelas(), 0);
});

// ───────────── login pelo fluxo de código ─────────────

function janelaFalsa() {
  const ouvintes = new Set();
  const popup = { closed: false, close() { this.closed = true; }, location: { href: '' } };
  return {
    popup, open: () => popup,
    addEventListener: (_, f) => ouvintes.add(f), removeEventListener: (_, f) => ouvintes.delete(f),
    responder: (dados) => ouvintes.forEach(f => f({ origin: 'https://athenes.exemplo', data: { athenesOAuth: dados } }))
  };
}
const esperarUrl = async (j) => { for (let i = 0; i < 50 && !j.popup.location.href; i++) await new Promise(r => setTimeout(r, 5)); return new URL(j.popup.location.href); };

test('fluxo de código: PKCE S256, acesso offline, sem escopos antigos e consentimento só quando pedido', async () => {
  const { loginGoogleCompleto } = await import('../src/core/athenes_colaboracao.js');
  globalThis.location = { origin: 'https://athenes.exemplo' };
  const j = janelaFalsa();
  const p = loginGoogleCompleto('C', { janela: j, hint: 'ana@x.com', modoCodigo: async () => true, consentir: true });
  const url = await esperarUrl(j);
  const q = url.searchParams;
  assert.equal(q.get('response_type'), 'code');
  assert.equal(q.get('access_type'), 'offline');
  assert.equal(q.get('include_granted_scopes'), 'false');
  assert.equal(q.get('code_challenge_method'), 'S256');
  assert.equal(q.get('prompt'), 'consent');
  j.responder(`code=CODIGO&state=${q.get('state')}`);
  const r = await p;
  assert.equal(r.codigo, 'CODIGO');
  assert.equal(r.redirectUri, 'https://athenes.exemplo/oauth_callback.html');
  const desafio = (await import('node:crypto')).createHash('sha256').update(r.verificador).digest('base64url');
  assert.equal(q.get('code_challenge'), desafio, 'o desafio é o SHA-256 do verificador');
  assert.equal(q.get('nonce'), r.nonceHash);

  const j2 = janelaFalsa();
  const p2 = loginGoogleCompleto('C', { janela: j2, hint: 'ana@x.com', modoCodigo: async () => false, consentir: true });
  const q2 = (await esperarUrl(j2)).searchParams;
  assert.equal(q2.get('response_type'), 'token id_token', 'servidor indisponível: login de sempre');
  assert.equal(q2.get('prompt'), null);
  j2.responder('error=access_denied');
  await assert.rejects(p2, /recusado/);
});

test('loginGoogleComRenovacao troca o código no servidor, confere o nonce e guarda a autorização após entrar', async (t) => {
  const { loginGoogleComRenovacao, concluirRenovacaoDrive, obterConfigGoogleDrive } = await import('../src/core/athenes_colaboracao.js');
  const { esquecerConsultaServidor } = await import('../src/core/athenes_drive_renovacao.js');
  storageFalso();
  globalThis.location = { origin: 'https://athenes.exemplo' };
  esquecerConsultaServidor(); t.after(esquecerConsultaServidor);
  const m = mundo();
  const rotas = criarRotasDrive({ env: env(), fetchImpl: m.fetchImpl });
  const p = ponte(rotas);
  // o Google do mundo falso devolve nonce 'NH': o login usa o nonce gerado, então a troca precisa recusar
  const j = janelaFalsa();
  const tentativa = loginGoogleComRenovacao(CID, { janela: j, hint: 'ana@x.com' }, { fetchImpl: p.fetchImpl });
  const q = (await esperarUrl(j)).searchParams;
  assert.equal(q.get('response_type'), 'code');
  j.responder(`code=CODIGO&state=${q.get('state')}`);
  await assert.rejects(tentativa, /nonce diferente/);

  // login completo de verdade: o id_token carrega o nonce pedido
  const login = { selado: (await conectar(rotas)).body.selado, accessToken: 'AT', idToken: 'x', expiresIn: 3599 };
  globalThis.localStorage.setItem('athenes_sb_sessao', JSON.stringify({ access_token: 'jwt-ana', expira_em: Date.now() + 3600_000 }));
  assert.equal(await concluirRenovacaoDrive(login, { fetchImpl: p.fetchImpl }), true);
  assert.ok(m.linhas.has('u-ana'));
  assert.equal(obterConfigGoogleDrive().renovacaoServidor, true);

  // com escopo de e-mail extra o fluxo de código não é usado (a autorização guardada nunca leva Gmail)
  const j2 = janelaFalsa();
  const p2 = loginGoogleComRenovacao(CID, { janela: j2, hint: 'ana@x.com', escopos: 'openid https://www.googleapis.com/auth/gmail.send' }, { fetchImpl: p.fetchImpl });
  assert.equal((await esperarUrl(j2)).searchParams.get('response_type'), 'token id_token');
  j2.responder('error=access_denied');
  await assert.rejects(p2);
});
