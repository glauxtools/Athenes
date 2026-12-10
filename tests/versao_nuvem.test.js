// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import { escolherVersaoMaisNova, baixarVersaoMaisNova } from '../src/core/athenes_versao_nuvem.js';

test('escolhe a cópia com data mais recente; empate fica com o Drive', () => {
  const drive = { dataModificacao: '2026-12-01T10:00:00Z', x: 'd' };
  const nuvem = { dataModificacao: '2026-12-02T10:00:00Z', x: 'n' };
  assert.equal(escolherVersaoMaisNova({ drive, nuvem }).origem, 'nuvem');
  assert.equal(escolherVersaoMaisNova({ drive: nuvem, nuvem: drive }).origem, 'drive');
  assert.equal(escolherVersaoMaisNova({ drive, nuvem: { ...drive } }).origem, 'drive');
  assert.equal(escolherVersaoMaisNova({}), null);
});

test('Drive desatualizado: abre a nuvem e marca o Drive para reenviar', async () => {
  const doc = { id: 'doc1', driveFileId: 'f1', pastaId: 'p1' };
  const r = await baixarVersaoMaisNova(doc, {
    obterToken: async () => 'tok', temNuvem: () => true,
    baixarDrive: async () => ({ id: 'doc1', texto: 'velho', dataModificacao: '2026-12-01T10:00:00Z', driveFileId: 'f1', driveSincronizadoEm: '2026-12-09T00:00:00Z' }),
    baixarNuvem: async () => ({ id: 'doc1', texto: 'novo', dataModificacao: '2026-12-05T10:00:00Z' })
  });
  assert.equal(r.texto, 'novo');
  assert.equal(r.driveFileId, 'f1');
  assert.equal(r.pastaId, 'p1');
  assert.equal(r.driveSincronizadoEm, '');
  assert.equal(r.salvoNuvem, true);
});

test('Drive fora do ar: ainda abre pela nuvem; sem nada, propaga o erro', async () => {
  const doc = { id: 'doc1', driveFileId: 'f1' };
  const r = await baixarVersaoMaisNova(doc, { obterToken: async () => null, temNuvem: () => true, baixarNuvem: async () => ({ id: 'doc1', dataModificacao: '2026-12-05T10:00:00Z' }) });
  assert.equal(r.salvoNuvem, true);
  await assert.rejects(baixarVersaoMaisNova(doc, { obterToken: async () => null, temNuvem: () => false }), /expirou/);
});
