// Colaboração ao vivo pelo servidor do Athenes: acesso conferido no banco, edições só de quem pode editar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAppHost } from '../src/server/athenes_http_host.js';
import { criarTempoReal, papelNoDocumento, podeEnviar } from '../src/server/athenes_tempo_real.js';

const ANON = 'chave-anon';
const USUARIOS = { 'tok-dono': { id: 'u1', email: 'dono@x.com' }, 'tok-editor': { id: 'u2', email: 'ed@x.com' }, 'tok-leitor': { id: 'u3', email: 'le@x.com' }, 'tok-estranho': { id: 'u4', email: 'zz@x.com' } };
const DOCS = {
  d1: { id: 'd1', user_id: 'u1', proprietario_email: 'dono@x.com', permissoes: { 'ed@x.com': 'edicao', 'le@x.com': 'leitura' }, compartilhado_com: ['ed@x.com', 'le@x.com'], publico_leitura: true },
  d2: { id: 'd2', user_id: 'u1', proprietario_email: 'dono@x.com', permissoes: {}, compartilhado_com: [], publico_leitura: false }
};
// banco falso: aplica as mesmas regras de leitura do RLS
async function bancoFalso(url, { headers }) {
  const tok = headers.Authorization.replace('Bearer ', '');
  const u = new URL(url);
  const json = (status, corpo) => new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });
  if (u.pathname === '/auth/v1/user') return USUARIOS[tok] ? json(200, USUARIOS[tok]) : json(401, {});
  const id = u.searchParams.get('id').replace('eq.', '');
  const d = DOCS[id]; const usr = USUARIOS[tok];
  if (tok !== ANON && !usr) return json(401, {});
  const ve = d && (d.publico_leitura || (usr && (d.user_id === usr.id || d.compartilhado_com.includes(usr.email))));
  return json(200, ve ? [d] : []);
}

async function subir() {
  const tr = criarTempoReal({ env: { ATHENES_SUPABASE_URL: 'http://banco', ATHENES_SUPABASE_ANON_KEY: ANON }, fetchImpl: bancoFalso });
  const srv = createAppHost({ root: process.cwd(), route: (url) => tr.rotas[url.pathname], isPublicPath: () => false, maxBodyBytes: 30000 });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  return { base, tr, fechar: () => { tr.encerrar(); srv.closeAllConnections?.(); return new Promise(r => srv.close(r)); } };
}

/** Abre o fluxo e devolve uma fila de eventos recebidos. */
async function escutar(base, doc, perfil, token) {
  const ctl = new AbortController();
  const resp = await fetch(`${base}/api/tempo-real/escutar?doc=${doc}&perfil=${perfil}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: ctl.signal });
  if (!resp.ok) return { status: resp.status };
  const eventos = []; let buf = ''; const dec = new TextDecoder();
  (async () => {
    try {
      for await (const parte of resp.body) {
        buf += dec.decode(parte, { stream: true });
        let k;
        while ((k = buf.indexOf('\n\n')) >= 0) {
          const linha = buf.slice(0, k); buf = buf.slice(k + 2);
          if (linha.startsWith('data: ')) eventos.push(JSON.parse(linha.slice(6)));
        }
      }
    } catch (_) {}
  })();
  const esperar = async (cond, ms = 1500) => { const t = Date.now(); while (Date.now() - t < ms) { const e = eventos.find(cond); if (e) return e; await new Promise(r => setTimeout(r, 20)); } return null; };
  const ola = await esperar(e => e.tipo === 'conectado');
  const enviar = (evento) => fetch(`${base}/api/tempo-real/enviar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ conexao: ola.conexao, evento }) }).then(r => r.status);
  return { status: resp.status, ola, eventos, esperar, enviar, fechar: () => ctl.abort() };
}

test('papéis: dono, editor, leitor, visitante e quem não enxerga', () => {
  assert.equal(papelNoDocumento(DOCS.d1, USUARIOS['tok-dono']), 'dono');
  assert.equal(papelNoDocumento(DOCS.d1, USUARIOS['tok-editor']), 'edicao');
  assert.equal(papelNoDocumento(DOCS.d1, USUARIOS['tok-leitor']), 'leitura');
  assert.equal(papelNoDocumento(DOCS.d1, null), 'visitante');
  assert.equal(papelNoDocumento(undefined, USUARIOS['tok-dono']), null);
  assert.ok(podeEnviar('edicao', 'bloco_editado'));
  assert.ok(!podeEnviar('leitura', 'bloco_editado'));
  assert.ok(podeEnviar('leitura', 'cursor'));
  assert.ok(!podeEnviar('visitante', 'cursor'));
});

test('dono e editor trocam edições ao vivo; leitor vê mas não altera; visitante só recebe', async () => {
  const s = await subir();
  try {
    const dono = await escutar(s.base, 'd1', 'pA', 'tok-dono');
    const ed = await escutar(s.base, 'd1', 'pB', 'tok-editor');
    const le = await escutar(s.base, 'd1', 'pC', 'tok-leitor');
    const vis = await escutar(s.base, 'd1', 'pD', null);
    assert.equal(dono.ola.papel, 'dono'); assert.equal(ed.ola.podeEditar, true);
    assert.equal(le.ola.podeEditar, false); assert.equal(vis.ola.papel, 'visitante');

    assert.equal(await ed.enviar({ tipo: 'bloco_editado', blocoId: 'b1', blocoSnapshot: { id: 'b1', texto: 'oi' }, remetente: { id: 'falso', nome: '<b>Ed</b>', cor: 'red;x' } }), 204);
    const recebido = await dono.esperar(e => e.tipo === 'bloco_editado');
    assert.equal(recebido.blocoSnapshot.texto, 'oi');
    assert.equal(recebido.remetente.id, 'pB', 'o servidor carimba quem enviou');
    assert.equal(recebido.remetente.cor, '', 'cor inválida é descartada');
    assert.equal(recebido.papelVerificado, 'edicao');
    assert.ok(await vis.esperar(e => e.tipo === 'bloco_editado'), 'visitante do link público vê a edição ao vivo');
    assert.equal(ed.eventos.filter(e => e.tipo === 'bloco_editado').length, 0, 'não volta para quem enviou');

    assert.equal(await le.enviar({ tipo: 'bloco_editado', blocoId: 'b1', blocoSnapshot: { id: 'b1', texto: 'hack' } }), 403);
    assert.equal(await le.enviar({ tipo: 'cursor', blocoId: 'b1' }), 204);
    assert.equal(await vis.enviar({ tipo: 'cursor', blocoId: 'b1' }), 403);
    assert.ok(await dono.esperar(e => e.tipo === 'cursor' && e.remetente.id === 'pC'));
    assert.ok(!dono.eventos.some(e => e.blocoSnapshot?.texto === 'hack'));

    ed.fechar();
    assert.ok(await dono.esperar(e => e.tipo === 'saiu' && e.remetente.id === 'pB'), 'quem fecha o documento sai da presença');
    dono.fechar(); le.fechar(); vis.fechar();
  } finally { await s.fechar(); }
});

test('sem acesso: documento privado de outra pessoa, token inválido e conexão desconhecida', async () => {
  const s = await subir();
  try {
    assert.equal((await escutar(s.base, 'd2', 'pX', 'tok-estranho')).status, 404);
    assert.equal((await escutar(s.base, 'd2', 'pY', null)).status, 404);
    assert.equal((await escutar(s.base, 'd1', 'pZ', 'tok-inventado')).status, 401);
    assert.equal((await escutar(s.base, 'd1/../x', 'pZ', 'tok-dono')).status, 400);
    const r = await fetch(`${s.base}/api/tempo-real/enviar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ conexao: 'nada', evento: { tipo: 'cursor' } }) });
    assert.equal(r.status, 410);
  } finally { await s.fechar(); }
});

test('documento grande (acima do limite comum de 30 kB) passa pelo canal', async () => {
  const s = await subir();
  try {
    const a = await escutar(s.base, 'd1', 'pA', 'tok-dono');
    const b = await escutar(s.base, 'd1', 'pB', 'tok-editor');
    const grande = 'x'.repeat(500_000);
    assert.equal(await a.enviar({ tipo: 'doc_sincronizado', docSnapshot: { id: 'd1', texto: grande } }), 204);
    const e = await b.esperar(x => x.tipo === 'doc_sincronizado');
    assert.equal(e.docSnapshot.texto.length, 500_000);
    a.fechar(); b.fechar();
  } finally { await s.fechar(); }
});
