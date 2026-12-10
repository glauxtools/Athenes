// SPDX-License-Identifier: GPL-3.0-or-later
// Gravação com conferência de versão: dois aparelhos editando o mesmo documento não se sobrescrevem.
import test from 'node:test';
import assert from 'node:assert/strict';
import { salvarDocumentoNoSupabase, lerVersaoNoServidor, mesmaVersao } from '../src/core/athenes_colaboracao.js';
import { calcularDeslocamento } from '../src/core/athenes_relogio.js';
import { temAlteracaoPendente, enviadoEm } from '../src/core/athenes_perfil_servidor.js';

/** Banco falso com a semântica do PostgREST usada pelo app (GET/PATCH condicional/POST/upsert). */
function servidorFalso() {
  const linhas = new Map();
  const fetchImpl = async (url, op = {}) => {
    const u = new URL(url);
    const q = Object.fromEntries(u.searchParams);
    const id = q.id?.replace(/^eq\./, '');
    const json = (status, corpo) => ({ ok: status < 300, status, json: async () => corpo, text: async () => JSON.stringify(corpo) });
    const metodo = op.method || 'GET';
    if (metodo === 'GET') {
      const l = linhas.get(id);
      if (!l) return json(200, []);
      if (/dm:/.test(q.select)) return json(200, [{ atualizado_em: l.atualizado_em, dm: l.conteudo_json.dataModificacao ?? null, vs: l.conteudo_json.versaoServidor ?? null }]);
      return json(200, [structuredClone(l)]);
    }
    const corpo = JSON.parse(op.body);
    if (metodo === 'PATCH') {
      const l = linhas.get(id);
      const v = q.atualizado_em?.replace(/^eq\./, '');
      if (!l || !mesmaVersao(l.atualizado_em, v)) return json(200, []);
      linhas.set(id, { ...l, ...corpo });
      return json(200, [{ id }]);
    }
    if (metodo === 'POST') {
      if (linhas.has(corpo.id) && !q.on_conflict) return json(409, { message: 'duplicate' });
      linhas.set(corpo.id, { ...(linhas.get(corpo.id) || {}), ...corpo });
      return json(201, null);
    }
    return json(405, {});
  };
  return { linhas, fetchImpl };
}

const novoDoc = () => ({ id: 'd1', titulo: 'Relatório', dataModificacao: '2026-12-10T10:00:00.000Z', secoes: [{ blocos: [{ texto: 'original' }] }] });

test('cria, e cada gravação passa a se basear na versão anterior', async () => {
  const srv = servidorFalso();
  const doc = novoDoc();
  const r1 = await salvarDocumentoNoSupabase(doc, { nome: 'A' }, srv.fetchImpl, { preservarData: true, versionado: true });
  assert.ok(r1 && !r1.conflito);
  assert.ok(doc.versaoServidor);
  assert.equal(srv.linhas.get('d1').conteudo_json.versaoServidor, doc.versaoServidor);
  doc.secoes[0].blocos[0].texto = 'segunda';
  const r2 = await salvarDocumentoNoSupabase(doc, { nome: 'A' }, srv.fetchImpl, { versionado: true });
  assert.ok(r2 && !r2.conflito);
  assert.equal(srv.linhas.get('d1').conteudo_json.secoes[0].blocos[0].texto, 'segunda');
});

test('aparelho com versão velha NÃO sobrescreve: devolve conflito', async () => {
  const srv = servidorFalso();
  const pcA = novoDoc();
  await salvarDocumentoNoSupabase(pcA, { nome: 'A' }, srv.fetchImpl, { preservarData: true, versionado: true });
  const pcB = structuredClone(pcA); // o PC B abriu a mesma versão
  pcA.secoes[0].blocos[0].texto = 'trabalho do PC A';
  await salvarDocumentoNoSupabase(pcA, { nome: 'A' }, srv.fetchImpl, { versionado: true });
  pcB.secoes[0].blocos[0].texto = 'edição do PC B';
  const rB = await salvarDocumentoNoSupabase(pcB, { nome: 'B' }, srv.fetchImpl, { versionado: true });
  assert.equal(rB.conflito, true);
  assert.equal(srv.linhas.get('d1').conteudo_json.secoes[0].blocos[0].texto, 'trabalho do PC A');
  // "manter a deste aparelho": grava por cima de propósito
  const rF = await salvarDocumentoNoSupabase(pcB, { nome: 'B' }, srv.fetchImpl, { preservarData: true, forcar: true });
  assert.ok(rF && !rF.conflito);
  assert.equal(srv.linhas.get('d1').conteudo_json.secoes[0].blocos[0].texto, 'edição do PC B');
  // e o PC A, agora desatualizado, também é barrado
  pcA.secoes[0].blocos[0].texto = 'A de novo';
  assert.equal((await salvarDocumentoNoSupabase(pcA, { nome: 'A' }, srv.fetchImpl, { versionado: true })).conflito, true);
});

test('documento de antes do controle de versão: aceita se o servidor não for mais novo', async () => {
  const srv = servidorFalso();
  srv.linhas.set('d1', { id: 'd1', atualizado_em: '2026-12-01T00:00:00+00:00', conteudo_json: { id: 'd1', dataModificacao: '2026-12-01T00:00:00.000Z' } });
  const doc = novoDoc(); // editado depois (10/12)
  const r = await salvarDocumentoNoSupabase(doc, { nome: 'A' }, srv.fetchImpl, { preservarData: true, versionado: true });
  assert.ok(r && !r.conflito);
  const velho = { ...novoDoc(), dataModificacao: '2026-11-01T00:00:00.000Z' };
  delete velho.versaoServidor;
  assert.equal((await salvarDocumentoNoSupabase(velho, { nome: 'B' }, srv.fetchImpl, { preservarData: true, versionado: true })).conflito, true);
});

test('lerVersaoNoServidor e mesmaVersao entendem os dois formatos de data', async () => {
  const srv = servidorFalso();
  const doc = novoDoc();
  await salvarDocumentoNoSupabase(doc, {}, srv.fetchImpl, { preservarData: true, versionado: true });
  srv.linhas.get('d1').atualizado_em = doc.versaoServidor.replace('Z', '+00:00');
  const v = await lerVersaoNoServidor('d1', srv.fetchImpl);
  assert.ok(mesmaVersao(v.versao, doc.versaoServidor));
  assert.equal(await lerVersaoNoServidor('nao-existe', srv.fetchImpl), null);
});

test('versões com microssegundos: formatos do banco e do app comparam certo', () => {
  assert.ok(mesmaVersao('2026-12-10T10:00:00.123456Z', '2026-12-10T10:00:00.123456+00:00'));
  assert.ok(!mesmaVersao('2026-12-10T10:00:00.123456Z', '2026-12-10T10:00:00.123457Z'));
  assert.ok(mesmaVersao('2026-12-10T10:00:00.12Z', '2026-12-10T10:00:00.120000+00:00'));
  assert.ok(mesmaVersao('2026-12-10T07:00:00.5-03:00', '2026-12-10T10:00:00.500+00:00'));
  assert.ok(!mesmaVersao('', ''));
});

test('relógio: só corrige diferença real (descontando a rede)', () => {
  assert.equal(calcularDeslocamento(100_000, 9_000, 9_400), 100_000 - 9_200);
  assert.equal(calcularDeslocamento(9_300, 9_000, 9_400), 0); // ruído
  assert.equal(calcularDeslocamento(NaN, 1, 2), 0);
});

test('documento só no servidor (sem Drive) deixa de parecer "sempre pendente"', () => {
  const d = { id: 'x', salvoNuvem: true, dataModificacao: '2026-12-10T10:00:00Z', nuvemSincronizadoEm: '2026-12-10T10:00:05Z' };
  assert.equal(enviadoEm(d), '2026-12-10T10:00:05Z');
  assert.equal(temAlteracaoPendente(d), false);
  assert.equal(temAlteracaoPendente({ ...d, dataModificacao: '2026-12-10T10:01:00Z' }), true);
  assert.equal(temAlteracaoPendente({ id: 'y', dataModificacao: '2026' }), true);
});

test('colaborador ao vivo gravou antes: adota a versão anunciada e regrava sem janela de conflito', async () => {
  const { metodosAppSincronia } = await import('../src/ui/athenes_app_sincronia.js');
  const doc = { id: 'dv', versaoServidor: '2026-12-10T10:00:00.000100Z', dataModificacao: '2026-12-10T10:00:00.000Z' };
  const app = Object.assign({ editorView: { doc, sessaoRealtime: { conectadoNuvem: true } }, documentoAtivo: doc, temEnvioPendente: () => false }, metodosAppSincronia);
  const vOutro = '2026-12-10T10:00:05.000200Z';
  assert.equal(await app.conflitoAoVivo(doc, '2026-12-10T10:00:09.000000+00:00'), false, 'versão que não veio ao vivo: pergunta à pessoa');
  app.aoSalvoRemoto({ versaoServidor: vOutro, dataModificacao: '2026-12-10T10:00:05.000Z' }, doc);
  assert.equal(doc.versaoServidor, vOutro);
  assert.equal(doc.dataModificacao, '2026-12-10T10:00:05.000Z');
  doc.versaoServidor = 'antiga';
  assert.equal(await app.conflitoAoVivo(doc, '2026-12-10T10:00:05.000200+00:00'), true, 'mesmo instante no formato do banco');
  assert.equal(doc.versaoServidor, '2026-12-10T10:00:05.000200+00:00');
  app.editorView.sessaoRealtime.conectadoNuvem = false;
  assert.equal(await app.conflitoAoVivo(doc, vOutro), false, 'sem canal ao vivo: pergunta à pessoa');
});
