// SPDX-License-Identifier: GPL-3.0-or-later
// Comentários presos a um trecho: marca no texto, conversa, junção entre colaboradores e exportação sem a marca.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  criarComentario, responderComentario, resolverComentario, excluirComentario, comentariosAbertos,
  mesclarComentarios, removerMarcaComentarioDoHtml, removerTodasMarcasComentario
} from '../src/core/athenes_comentarios.js';
import { sanearHtmlTexto } from '../src/core/athenes_estilo_exclusivo.js';
import { documentoComSugestoesResolvidas } from '../src/core/athenes_diff.js';
import { podeEnviar } from '../src/server/athenes_tempo_real.js';

const marca = (id, t) => `<span class="ath-coment-mark" data-comentario-id="${id}">${t}</span>`;

test('a marca do comentário sobrevive à limpeza do texto (sem atributos estranhos)', () => {
  const html = `a <span class="ath-coment-mark" data-comentario-id="com_1" onclick="x()">b <b>c</b></span> d`;
  assert.equal(sanearHtmlTexto(html), `a ${marca('com_1', 'b <b>c</b>')} d`);
  assert.equal(sanearHtmlTexto('<span class="ath-coment-mark" data-comentario-id="x y!">t</span>'), 't');
});

test('tirar a marca mantém o texto, inclusive com marcas aninhadas e spans de estilo', () => {
  const html = `x ${marca('a', `um ${marca('b', 'dois')} <span class="ath-estilo-span" data-estilo-id="e">tres</span>`)} y`;
  assert.equal(removerMarcaComentarioDoHtml(html, 'a'), `x um ${marca('b', 'dois')} <span class="ath-estilo-span" data-estilo-id="e">tres</span> y`);
  assert.equal(removerMarcaComentarioDoHtml(html, 'b'), `x ${marca('a', 'um dois <span class="ath-estilo-span" data-estilo-id="e">tres</span>')} y`);
  assert.equal(removerTodasMarcasComentario(html), 'x um dois <span class="ath-estilo-span" data-estilo-id="e">tres</span> y');
});

test('conversa: responder, resolver tira a marca, excluir some da lista', () => {
  const doc = { secoes: [{ blocos: [{ id: 'b1', tipo: 'paragrafo', texto: `Oi ${marca('c1', 'mundo')}` }, { id: 'b2', tipo: 'paragrafo', texto: marca('c2', 'outro') }] }] };
  criarComentario(doc, { id: 'c1', blocoId: 'b1', trecho: 'mun­do', texto: 'Cite a fonte', autor: 'Ana', autorId: 'p1', corAutor: '#123456' });
  criarComentario(doc, { id: 'c2', blocoId: 'b2', trecho: 'outro', texto: 'ok?', autor: 'Bia', corAutor: 'red; x' });
  assert.equal(doc.comentarios[0].trecho, 'mundo');
  assert.equal(doc.comentarios[1].corAutor, '#F59E0B');
  assert.ok(responderComentario(doc, 'c1', { texto: '  Feito  ', autor: 'Bia' }));
  assert.equal(responderComentario(doc, 'c1', { texto: '   ' }), null);
  assert.equal(doc.comentarios[0].respostas[0].texto, 'Feito');

  const alterados = resolverComentario(doc, 'c1', { autor: 'Ana' });
  assert.deepEqual(alterados.map(b => b.id), ['b1']);
  assert.equal(doc.secoes[0].blocos[0].texto, 'Oi mundo');
  excluirComentario(doc, 'c2');
  assert.equal(doc.secoes[0].blocos[1].texto, 'outro');
  assert.equal(comentariosAbertos(doc).length, 0);
  assert.equal(doc.comentarios.length, 2); // ficam registrados (resolvido / excluído) para a junção não ressuscitar
});

test('junção entre colaboradores une respostas e não ressuscita comentário excluído ou resolvido', () => {
  const base = { id: 'c1', texto: 'a', criadoEm: '2026-01-01T00:00:00Z', respostas: [] };
  const local = [{ ...base, respostas: [{ id: 'r1', texto: 'minha', criadoEm: '2026-01-01T00:01:00Z' }] }, { id: 'c9', texto: 'só aqui', criadoEm: '2026-01-02T00:00:00Z', respostas: [] }];
  const remoto = [{ ...base, respostas: [{ id: 'r2', texto: 'dele', criadoEm: '2026-01-01T00:00:30Z' }] }, { id: 'c5', texto: 'novo dele', criadoEm: '2026-01-01T12:00:00Z', respostas: [] }];
  const junto = mesclarComentarios(local, remoto);
  assert.deepEqual(junto.map(c => c.id), ['c1', 'c5', 'c9']);
  assert.deepEqual(junto[0].respostas.map(r => r.id), ['r2', 'r1']);

  const resolvidoLa = mesclarComentarios(junto, [{ ...base, resolvido: true, resolvidoPor: 'Bia' }]);
  assert.equal(resolvidoLa[0].resolvido, true);
  const excluidoLa = mesclarComentarios(resolvidoLa, [{ id: 'c5', excluido: true, criadoEm: '2026-01-01T12:00:00Z' }]);
  assert.equal(excluidoLa.find(c => c.id === 'c5').excluido, true);
  const velho = mesclarComentarios(excluidoLa, remoto); // lista antiga de outro aparelho chega depois
  assert.equal(velho.find(c => c.id === 'c5').excluido, true);
  assert.equal(velho.find(c => c.id === 'c1').resolvido, true);
});

test('exportação (PDF/DOCX) sai sem a marca do comentário e sem mexer no documento aberto', () => {
  const doc = { titulo: 't', estilos: [], secoes: [{ id: 's', blocos: [{ id: 'b1', tipo: 'paragrafo', texto: `Oi ${marca('c1', 'mundo')}` }] }] };
  const exp = documentoComSugestoesResolvidas(doc, 'aceitar');
  assert.notEqual(exp, doc);
  assert.equal(exp.secoes[0].blocos[0].texto, 'Oi mundo');
  assert.ok(doc.secoes[0].blocos[0].texto.includes('ath-coment-mark'));
});

test('servidor ao vivo: quem edita ou sugere manda comentários; leitor não', () => {
  for (const papel of ['dono', 'edicao', 'sugestao']) assert.equal(podeEnviar(papel, 'comentarios'), true);
  for (const papel of ['leitura', 'visitante']) assert.equal(podeEnviar(papel, 'comentarios'), false);
});
