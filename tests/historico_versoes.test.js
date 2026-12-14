// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  registrarVersaoDocumento,
  listarVersoesDocumento,
  resumirDiferencaVersoes,
  restaurarConteudoDaVersao,
  contarPalavrasDoc,
  INTERVALO_AUTO_MS,
  MAX_VERSOES_POR_DOC,
  _limparMemoriaHistoricoVersoes
} from '../src/core/athenes_historico_versoes.js';

const docBase = (texto = 'Primeiro parágrafo acadêmico.') => ({
  id: 'doc_hist_1',
  titulo: 'Artigo de Teste',
  driveFileId: 'drv_123',
  versaoServidor: 'v5',
  secoes: [{ id: 's1', nome: 'Introdução', blocos: [{ id: 'b1', tipo: 'paragrafo', texto }] }]
});

test('registra snapshots respeitando intervalo automático, deduplicação e limite máximo', async () => {
  _limparMemoriaHistoricoVersoes();
  const t0 = 1_700_000_000_000;
  const v1 = await registrarVersaoDocumento('u1', docBase('Texto inicial aqui.'), { agora: t0 });
  assert.ok(v1);
  assert.equal(v1.palavras, 3);

  // Mesmo conteúdo: ignorado no automático
  const dup = await registrarVersaoDocumento('u1', docBase('Texto inicial aqui.'), { agora: t0 + INTERVALO_AUTO_MS + 1000 });
  assert.equal(dup, null);

  // Conteúdo diferente mas dentro da janela de 2 min: ignorado no automático
  const cedo = await registrarVersaoDocumento('u1', docBase('Texto modificado cedo.'), { agora: t0 + 30_000 });
  assert.equal(cedo, null);

  // Manual (forcar: true): grava imediatamente mesmo dentro da janela
  const manual = await registrarVersaoDocumento('u1', docBase('Texto salvo manualmente agora.'), { origem: 'manual', rotulo: 'Marco 1', forcar: true, agora: t0 + 40_000 });
  assert.ok(manual);
  assert.equal(manual.origem, 'manual');

  // Após janela de 2 min com alteração: grava automático
  const v3 = await registrarVersaoDocumento('u1', docBase('Texto final revisado na seção.'), { agora: t0 + 40_000 + INTERVALO_AUTO_MS + 100 });
  assert.ok(v3);

  const lista = await listarVersoesDocumento('u1', 'doc_hist_1');
  assert.equal(lista.length, 3);
  assert.equal(lista[0].id, v3.id);

  // Respeita teto MAX_VERSOES_POR_DOC
  for (let i = 0; i < MAX_VERSOES_POR_DOC + 5; i++) {
    await registrarVersaoDocumento('u1', docBase(`Versão número ${i}`), { forcar: true, agora: t0 + 500_000 + i * 1000 });
  }
  assert.equal((await listarVersoesDocumento('u1', 'doc_hist_1')).length, MAX_VERSOES_POR_DOC);
});

test('resumirDiferencaVersoes identifica blocos adicionados, alterados e removidos e restaurar preserva metadados locais', async () => {
  _limparMemoriaHistoricoVersoes();
  const antigo = docBase('Texto original.');
  antigo.secoes[0].blocos.push({ id: 'b_rem', tipo: 'paragrafo', texto: 'Bloco que vai sair.' });
  const novo = docBase('Texto atualizado com mais palavras.');
  novo.secoes[0].blocos.push({ id: 'b_add', tipo: 'paragrafo', texto: 'Bloco novo adicionado.' });

  const diff = resumirDiferencaVersoes(antigo, novo);
  assert.equal(diff.alterados, 1);
  assert.equal(diff.adicionados, 1);
  assert.equal(diff.removidos, 1);
  assert.equal(diff.deltaPalavras, contarPalavrasDoc(novo) - contarPalavrasDoc(antigo));

  const versao = await registrarVersaoDocumento('u1', antigo, { forcar: true });
  const atual = { ...novo, driveFileId: 'drv_novo', versaoServidor: 'v9' };
  const restaurado = restaurarConteudoDaVersao(atual, versao);
  assert.equal(restaurado.secoes[0].blocos[0].texto, 'Texto original.');
  assert.equal(restaurado.driveFileId, 'drv_novo');
  assert.equal(restaurado.versaoServidor, 'v9');
});
