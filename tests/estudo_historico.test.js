// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HistoricoLinear,
  clonarEstadoArtigo,
  aplicarEstadoArtigo,
  HistoricoCatalogo,
  deveIgnorarAtalhoHistoricoEmElemento,
  classificarAtalhoHistorico
} from '../src/core/athenes_estudo_historico.js';

test('HistoricoLinear registra estados, deduplica repetidos, desfaz e refaz', () => {
  const hist = new HistoricoLinear({ limite: 4, estadoInicial: { v: 1 } });
  assert.equal(hist.podeDesfazer(), false);
  assert.equal(hist.podeRefazer(), false);

  assert.equal(hist.registrar({ v: 1 }), false);
  assert.equal(hist.registrar({ v: 2 }), true);
  assert.equal(hist.registrar({ v: 3 }), true);

  assert.equal(hist.podeDesfazer(), true);
  assert.deepEqual(hist.desfazer(), { v: 2 });
  assert.equal(hist.podeRefazer(), true);
  assert.deepEqual(hist.desfazer(), { v: 1 });
  assert.equal(hist.podeDesfazer(), false);
  assert.equal(hist.desfazer(), null);

  assert.deepEqual(hist.refazer(), { v: 2 });
  assert.deepEqual(hist.refazer(), { v: 3 });
  assert.equal(hist.podeRefazer(), false);
  assert.equal(hist.refazer(), null);
});

test('HistoricoLinear trunca ramo futuro ao editar apos desfazer e respeita limite', () => {
  const hist = new HistoricoLinear({ limite: 3, estadoInicial: { v: 1 } });
  hist.registrar({ v: 2 });
  hist.registrar({ v: 3 });
  assert.deepEqual(hist.desfazer(), { v: 2 });
  assert.equal(hist.podeRefazer(), true);

  hist.registrar({ v: 99 });
  assert.equal(hist.podeRefazer(), false);
  assert.deepEqual(hist.atual(), { v: 99 });

  hist.registrar({ v: 100 });
  hist.registrar({ v: 101 });
  assert.equal(hist.pilha.length, 3);
  assert.deepEqual(hist.desfazer(), { v: 100 });
  assert.deepEqual(hist.desfazer(), { v: 99 });
  assert.equal(hist.desfazer(), null);
});

test('clonarEstadoArtigo e aplicarEstadoArtigo preservam tracos, grifos, notas, citacoes e blob ativo', () => {
  const art = {
    id: 'art_1',
    titulo: 'Acustica em Teatros',
    autores: [{ sobrenome: 'Ribeiro', prenome: 'J.' }],
    ano: 2026,
    pdfBlobUrl: 'blob:vivo-123',
    temPdfLocal: true,
    conteudoPaginasPdf: [
      { numero: 1, real: true, htmlGrifado: '' }
    ],
    fichamento: {
      resumoPessoal: 'Inicial',
      metodologiaNotas: '',
      tracosPorPagina: { 1: [] },
      grifosPorPagina: { 1: [] },
      notasPagina: { 1: [] },
      citacoesMarcadas: []
    }
  };

  const snap0 = clonarEstadoArtigo(art);

  art.fichamento.tracosPorPagina[1].push({ tipo: 'caneta', pontos: [{ x: 10, y: 10 }, { x: 40, y: 40 }] });
  art.fichamento.grifosPorPagina[1].push({ xPct: 10, yPct: 20, wPct: 30, hPct: 3, cor: '#FDE047' });
  art.fichamento.notasPagina[1].push({ id: 'pin_1', titulo: 'Nota', texto: 'Obs', xPct: 50, yPct: 30 });
  art.fichamento.citacoesMarcadas.push({ id: 'cit_1', pagina: 1, texto: 'Trecho citado' });
  art.conteudoPaginasPdf[0].htmlGrifado = '<p><mark>Trecho</mark></p>';
  art.conteudoPaginasPdf.push({ numero: 2, extra: true, titulo: 'Folha 2' });
  art.fichamento.resumoPessoal = 'Atualizado';
  art.palavrasChave = ['acustica', 'teatro'];

  const snap1 = clonarEstadoArtigo(art);

  aplicarEstadoArtigo(art, snap0);
  assert.equal(art.pdfBlobUrl, 'blob:vivo-123');
  assert.equal(art.temPdfLocal, true);
  assert.equal(art.fichamento.tracosPorPagina[1].length, 0);
  assert.equal(art.fichamento.grifosPorPagina[1].length, 0);
  assert.equal(art.fichamento.notasPagina[1].length, 0);
  assert.equal(art.fichamento.citacoesMarcadas.length, 0);
  assert.equal(art.conteudoPaginasPdf.length, 1);
  assert.equal(art.conteudoPaginasPdf[0].htmlGrifado, '');
  assert.equal(art.fichamento.resumoPessoal, 'Inicial');

  aplicarEstadoArtigo(art, snap1);
  assert.equal(art.fichamento.tracosPorPagina[1].length, 1);
  assert.equal(art.fichamento.grifosPorPagina[1].length, 1);
  assert.equal(art.fichamento.notasPagina[1].length, 1);
  assert.equal(art.fichamento.citacoesMarcadas.length, 1);
  assert.equal(art.conteudoPaginasPdf.length, 2);
  assert.equal(art.conteudoPaginasPdf[0].htmlGrifado, '<p><mark>Trecho</mark></p>');
  assert.equal(art.fichamento.resumoPessoal, 'Atualizado');
  assert.deepEqual(art.palavrasChave, ['acustica', 'teatro']);
});

const obra = (id, extra = {}) => ({ id, titulo: `Obra ${id}`, pastaId: 'raiz', pastasIds: ['raiz'], ...extra });
const pasta = (id, subpastas = [], extra = {}) => ({ id, nome: id, subpastas, ...extra });

test('HistoricoCatalogo desfaz e refaz movimento, cor e nome de pasta sem trocar os objetos nem perder o PDF aberto', () => {
  const artigos = [obra('a1', { corCapa: '#1E3A5F', pdfBlobUrl: 'blob:pdf-a1', temPdfLocal: true })];
  const pastas = [pasta('raiz', [pasta('nova', [], { nome: 'Metodologia', cor: '#314F79' })])];
  const hist = new HistoricoCatalogo({ artigos, pastas });
  assert.equal(hist.podeDesfazer(), false, 'o estado inicial não é um passo');

  Object.assign(artigos[0], { pastaId: 'nova', pastasIds: ['nova'], pastaEscolhidaNoAthenes: true, pastaEscolhidaEm: '2026-01-01T00:00:00.000Z' });
  assert.equal(hist.registrar(artigos, pastas, { campos: ['pasta'], obras: ['a1'] }), true);
  artigos[0].corCapa = '#D97706';
  hist.registrar(artigos, pastas, { campos: ['cor'], obras: ['a1'] });
  pastas[0].subpastas[0].nome = 'Métodos';
  hist.registrar(artigos, pastas, { camposPasta: { id: 'nova', campos: ['nome'] } });
  assert.equal(hist.registrar(artigos, pastas, { campos: ['cor'], obras: ['a1'] }), false, 'ação que não mudou nada não vira passo');

  const mesma = artigos[0], T = '2026-02-02T00:00:00.000Z';
  assert.deepEqual(hist.desfazer(artigos, pastas, T), { mudou: true, pastasMudaram: true, mantidas: 0 });
  assert.deepEqual([pastas[0].subpastas[0].nome, pastas[0].subpastas[0].nomeEm], ['Metodologia', T]);
  hist.desfazer(artigos, pastas, T);
  assert.equal(artigos[0].corCapa, '#1E3A5F');
  hist.desfazer(artigos, pastas, T);
  assert.deepEqual([artigos[0].pastaId, artigos[0].pastasIds, 'pastaEscolhidaNoAthenes' in artigos[0], artigos[0].pastaEscolhidaEm], ['raiz', ['raiz'], false, T]);
  assert.equal(hist.desfazer(artigos, pastas), null);

  for (let i = 0; i < 3; i++) hist.refazer(artigos, pastas, T);
  assert.deepEqual([artigos[0].pastaId, artigos[0].corCapa, pastas[0].subpastas[0].nome], ['nova', '#D97706', 'Métodos']);
  assert.equal(hist.refazer(artigos, pastas), null);
  assert.equal(artigos[0], mesma);
  assert.equal(artigos[0].pdfBlobUrl, 'blob:pdf-a1');
});

test('HistoricoCatalogo só tira a obra que o passo criou, e nem ela se já ganhou conteúdo', () => {
  const artigos = [obra('a')], pastas = [pasta('raiz')];
  const hist = new HistoricoCatalogo({ artigos, pastas });
  artigos.push(obra('criada'));
  hist.registrar(artigos, pastas, { criadas: ['criada'] });
  artigos.push(obra('do_zotero')); // chegou sem passar pelo histórico
  hist.desfazer(artigos, pastas);
  assert.deepEqual(artigos.map(a => a.id), ['a', 'do_zotero']);
  hist.refazer(artigos, pastas);
  assert.deepEqual(artigos.map(a => a.id).sort(), ['a', 'criada', 'do_zotero']);
  artigos.find(a => a.id === 'criada').fichamento = { resumoPessoal: 'já anotei' };
  assert.deepEqual(hist.desfazer(artigos, pastas), { mudou: false, pastasMudaram: false, mantidas: 1 });
  assert.equal(artigos.length, 3);
});

test('HistoricoCatalogo devolve a obra excluída, mesmo havendo outra com a mesma chave do Zotero, e não a duplica se o Zotero já a trouxe', () => {
  const artigos = [obra('x1', { chaveZotero: 'silva2020' }), obra('x2', { chaveZotero: 'silva2020' })], pastas = [pasta('raiz')];
  const hist = new HistoricoCatalogo({ artigos, pastas });
  const [tirada] = artigos.splice(1, 1);
  hist.registrar(artigos, pastas, { removidas: [tirada] });
  hist.desfazer(artigos, pastas);
  assert.deepEqual(artigos.map(a => a.id), ['x1', 'x2']);
  hist.refazer(artigos, pastas);
  assert.deepEqual(artigos.map(a => a.id), ['x1'], 'refazer a exclusão tira só ela');
  artigos.push(obra('zot_novo', { chaveZotero: 'silva2020' }));
  assert.equal(hist.desfazer(artigos, pastas).mudou, false);
  assert.deepEqual(artigos.map(a => a.id), ['x1', 'zot_novo']);
});

test('HistoricoCatalogo respeita o que mudou depois do passo e não apaga pasta que já tem obra', () => {
  const artigos = [obra('a'), obra('b')], pastas = [pasta('raiz')];
  const hist = new HistoricoCatalogo({ artigos, pastas });
  pastas[0].subpastas.push(pasta('p'), pasta('q'));
  hist.registrar(artigos, pastas, { pastasCriadas: ['p'] });
  Object.assign(artigos[0], { pastaId: 'p', pastasIds: ['p'] });
  hist.registrar(artigos, pastas, { campos: ['pasta'], obras: ['a'] });
  Object.assign(artigos[0], { pastaId: 'q', pastasIds: ['q'] }); // outro aparelho a levou para q
  Object.assign(artigos[1], { pastaId: 'p', pastasIds: ['p'] }); // e pôs b na pasta nova
  hist.acolher(artigos, pastas);
  assert.equal(hist.desfazer(artigos, pastas).mudou, false, 'a pasta de agora não é a que o passo deixou');
  assert.equal(artigos[0].pastaId, 'q');
  assert.equal(hist.desfazer(artigos, pastas).mantidas, 1);
  assert.deepEqual(pastas[0].subpastas.map(p => p.id), ['p', 'q']);
});

test('Ctrl+Z na leitura não mexe na pasta da obra', () => {
  const art = obra('a', { fichamento: { resumoPessoal: '' } });
  const antes = clonarEstadoArtigo(art);
  Object.assign(art, { pastaId: 'm', pastasIds: ['m'] });
  art.fichamento.resumoPessoal = 'nota';
  aplicarEstadoArtigo(art, antes);
  assert.deepEqual([art.pastaId, art.pastasIds, art.fichamento.resumoPessoal], ['m', ['m'], '']);
});

test('classificarAtalhoHistorico reconhece Ctrl+Z, Ctrl+Shift+Z, Ctrl+Y e ignora campos editaveis', () => {
  const divLivre = { tagName: 'DIV', isContentEditable: false };
  const inputEl = { tagName: 'INPUT', isContentEditable: false };
  const textareaEl = { tagName: 'TEXTAREA', isContentEditable: false };
  const editavelEl = { tagName: 'P', isContentEditable: true };

  assert.equal(deveIgnorarAtalhoHistoricoEmElemento(divLivre), false);
  assert.equal(deveIgnorarAtalhoHistoricoEmElemento(inputEl), true);
  assert.equal(deveIgnorarAtalhoHistoricoEmElemento(textareaEl), true);
  assert.equal(deveIgnorarAtalhoHistoricoEmElemento(editavelEl), true);

  assert.equal(
    classificarAtalhoHistorico({ key: 'z', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false, target: divLivre }, false),
    'desfazer'
  );
  assert.equal(
    classificarAtalhoHistorico({ key: 'Z', ctrlKey: true, shiftKey: true, altKey: false, metaKey: false, target: divLivre }, false),
    'refazer'
  );
  assert.equal(
    classificarAtalhoHistorico({ key: 'y', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false, target: divLivre }, false),
    'refazer'
  );
  assert.equal(
    classificarAtalhoHistorico({ key: 'z', metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, target: divLivre }, true),
    'desfazer'
  );
  assert.equal(
    classificarAtalhoHistorico({ key: 'z', metaKey: true, ctrlKey: false, shiftKey: true, altKey: false, target: divLivre }, true),
    'refazer'
  );
  assert.equal(
    classificarAtalhoHistorico({ key: 'z', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false, target: inputEl }, false),
    null
  );
});
