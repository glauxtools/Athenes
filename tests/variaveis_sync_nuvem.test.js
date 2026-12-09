// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import { mesclarLista } from '../src/core/athenes_lista_sincronizada.js';
import {
  definirVariavelNoArtigo,
  removerVariavelDoArtigo,
  mesclarCatalogoVariaveis
} from '../src/core/athenes_variaveis_referencia.js';

test('mesclarLista preserva variaveisPersonalizadas mesmo quando o servidor vence atualizadoEm', () => {
  const artLocal = {
    id: 'zot_1',
    titulo: 'Artigo HBIM',
    atualizadoEm: '2026-12-06T10:00:00Z'
  };
  definirVariavelNoArtigo(artLocal, 'Triagem', 'Incluído');
  definirVariavelNoArtigo(artLocal, 'Método', 'Laser Scan');
  // Simula outro PC sincronizando Zotero depois, sem conhecer as variáveis ainda
  const artServidor = {
    id: 'zot_1',
    titulo: 'Artigo HBIM (título Zotero)',
    atualizadoEm: '2999-01-01T00:00:00Z', // data futura: o servidor vence o título não importa o dia em que o teste roda
    variaveisPersonalizadas: {}
  };

  const r = mesclarLista({ itens: [artServidor], excluidos: {} }, { itens: [artLocal], excluidos: {} });
  assert.equal(r.valor.itens.length, 1);
  assert.equal(r.valor.itens[0].titulo, 'Artigo HBIM (título Zotero)');
  assert.deepEqual(r.valor.itens[0].variaveisPersonalizadas, { Triagem: 'Incluído', 'Método': 'Laser Scan' });
  assert.ok(r.valor.itens[0].variaveisAtualizadoEm);
});

test('mesclarLista respeita remocao explicita de variavel quando variaveisAtualizadoEm e mais novo', () => {
  const artServidor = {
    id: 'zot_2',
    titulo: 'Artigo 2',
    atualizadoEm: '2026-12-06T12:00:00Z',
    variaveisPersonalizadas: { Triagem: 'Talvez' },
    variaveisAtualizadoEm: '2026-12-06T10:00:00Z'
  };
  const artLocal = {
    id: 'zot_2',
    titulo: 'Artigo 2',
    atualizadoEm: '2026-12-06T11:00:00Z',
    variaveisPersonalizadas: { Triagem: 'Talvez' },
    variaveisAtualizadoEm: '2026-12-06T10:00:00Z'
  };
  removerVariavelDoArtigo(artLocal, 'Triagem');
  // Garante timestamp posterior ao do servidor
  artLocal.variaveisAtualizadoEm = '2026-12-06T13:00:00Z';

  const r = mesclarLista({ itens: [artServidor], excluidos: {} }, { itens: [artLocal], excluidos: {} });
  assert.deepEqual(r.valor.itens[0].variaveisPersonalizadas, {});
  assert.equal(r.valor.itens[0].variaveisAtualizadoEm, '2026-12-06T13:00:00Z');
});

test('mesclarCatalogoVariaveis une variaveis e opcoes criadas em dois dispositivos sem perder nenhuma', () => {
  const srv = {
    itens: [
      { id: 'triagem', nome: 'Triagem', tipo: 'selecao', opcoes: ['Incluído', 'Excluído'] },
      { id: 'software', nome: 'Software', tipo: 'selecao', opcoes: ['Revit'] }
    ]
  };
  const loc = {
    itens: [
      { id: 'triagem', nome: 'Triagem', tipo: 'selecao', opcoes: ['Incluído', 'Talvez'] },
      { id: 'escala', nome: 'Escala', tipo: 'selecao', opcoes: ['Urbana', 'Edifício'] }
    ]
  };
  const r = mesclarCatalogoVariaveis(srv, loc);
  assert.equal(r.mudouServidor, true);
  assert.equal(r.valor.itens.length, 3);
  const triagem = r.valor.itens.find(v => v.id === 'triagem');
  assert.deepEqual(triagem.opcoes, ['Incluído', 'Excluído', 'Talvez']);
  assert.ok(r.valor.itens.some(v => v.id === 'software'));
  assert.ok(r.valor.itens.some(v => v.id === 'escala'));
});
