// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import { criarNovoBloco, repaginarDocumento } from '../src/core/athenes_documento.js';
import { criarDocumentoEmBranco } from '../src/core/athenes_templates.js';
import { simularColunas, alturaEquilibradaPt, faixasDoFluxoContinuo, colunasDoFluxoContinuo, normalizarGradeMestra } from '../src/core/athenes_fluxo_continuo.js';
import { gerarDocumentoHtmlPdf } from '../src/core/athenes_export_pdf.js';
import { exportarParaDocx } from '../src/core/athenes_export_docx.js';
import { abrirZip } from '../src/core/athenes_zip_leitor.js';
import { exportarPacoteEstilo, validarPacoteEstilo, aplicarPacoteEstilo, obterPromptIaParaExtracaoDeLayout } from '../src/core/athenes_pacote_estilo.js';

const docEmColunas = (blocos) => {
  const doc = criarDocumentoEmBranco();
  const sec = doc.secoes.find(s => doc.mestras.find(m => m.id === s.mestraId)?.modo_aplicacao !== 'fixa') || doc.secoes[0];
  const mestra = doc.mestras.find(m => m.id === sec.mestraId);
  mestra.modo_aplicacao = 'progressiva';
  mestra.grade = { colunas: 2, gap_mm: 5 };
  doc.secoes = [sec];
  sec.blocos = blocos;
  return { doc, mestra };
};
const paragrafo = (n, vezes = 40) => criarNovoBloco('paragrafo', { texto: `Texto corrido da revista ${n}. `.repeat(vezes) });
const figuraLarga = () => Object.assign(criarNovoBloco('figura'), { atravessa_colunas: true });

test('simulação enche a coluna esquerda e depois a direita; equilíbrio divide a altura', () => {
  assert.equal(simularColunas([{ h: 150, divisivel: true }], 2, 100).cabe, true);
  assert.equal(simularColunas([{ h: 250, divisivel: true }], 2, 100).cabe, false);
  assert.equal(simularColunas([{ h: 60 }, { h: 60 }], 2, 100).coluna, 1, 'figura que não cabe pula para a coluna seguinte');
  assert.ok(Math.abs(alturaEquilibradaPt([{ h: 200, divisivel: true }], 2) - 100) < 1);
  assert.equal(colunasDoFluxoContinuo({ grade: { colunas: 2 } }), 2);
  assert.equal(colunasDoFluxoContinuo({ grade: { colunas: 2 }, modo_aplicacao: 'fixa' }), 0);
});

test('mestra de 2 colunas: o texto corre sozinho e a página leva o dobro de uma coluna', () => {
  const blocos = Array.from({ length: 30 }, (_, i) => paragrafo(i));
  const { doc } = docEmColunas(blocos);
  repaginarDocumento(doc);
  const um = docEmColunas(Array.from({ length: 30 }, (_, i) => paragrafo(i)));
  um.mestra.grade = { colunas: 1, gap_mm: 0 };
  repaginarDocumento(um.doc);
  assert.ok(doc.paginas.length > 1);
  // em 2 colunas cada linha é mais curta, mas a página tem duas colunas: o número de páginas fica parecido (não o dobro)
  assert.ok(doc.paginas.length <= um.doc.paginas.length + 1, `${doc.paginas.length} × ${um.doc.paginas.length}`);
  // nenhum texto se perde e a ordem é mantida
  const ids = doc.paginas.flatMap(p => p.blocos).map(b => b._frag?.origemId || b.id);
  assert.deepEqual([...new Set(ids)], blocos.map(b => b.id));
});

test('figura com atravessa_colunas corta as colunas no meio da página (PDF em faixas)', () => {
  const fig = figuraLarga();
  const { doc } = docEmColunas([paragrafo(1, 8), paragrafo(2, 8), fig, paragrafo(3, 8)]);
  repaginarDocumento(doc);
  assert.equal(doc.paginas.length, 1);
  assert.deepEqual(faixasDoFluxoContinuo(doc.paginas[0].blocos).map(f => f.atravessa), [false, true, false]);
  const html = gerarDocumentoHtmlPdf(doc);
  assert.match(html, /class="ath-colunas-fluxo" style="column-count:2; column-gap:5mm; column-fill:balance;"/);
  assert.equal((html.match(/class="ath-colunas-largura"/g) || []).length, 1);
});

test('pacote de estilo: grade da mestra normalizada e figura larga padrão vão e voltam', () => {
  assert.deepEqual(normalizarGradeMestra({ colunas: '2', gap_mm: 99 }), { colunas: 2, gap_mm: 30 });
  const fig = figuraLarga();
  const { doc } = docEmColunas([paragrafo(1), fig]);
  const pacote = exportarPacoteEstilo(doc);
  assert.equal(pacote.layout_padrao_figuras.figura.atravessa_colunas, true);
  const v = validarPacoteEstilo(JSON.stringify(pacote));
  assert.equal(v.valido, true);
  assert.ok(v.pacote.mestras.some(m => m.grade?.colunas === 2 && m.grade.gap_mm === 5));
  const outro = docEmColunas([criarNovoBloco('figura')]);
  aplicarPacoteEstilo(outro.doc, v.pacote, true);
  assert.equal(outro.doc.secoes[0].blocos[0].atravessa_colunas, true);
  assert.match(obterPromptIaParaExtracaoDeLayout(), /atravessa_colunas/);
});

test('figura larga que não cabe flutua para o topo da página seguinte e o texto depois dela enche a página atual', () => {
  let resultado = null;
  for (let n = 4; n <= 40 && !resultado; n++) {
    const antes = Array.from({ length: n }, (_, i) => paragrafo(`a${i}`, 6));
    const fig = figuraLarga();
    const depois = Array.from({ length: 12 }, (_, i) => paragrafo(`d${i}`, 6));
    const { doc } = docEmColunas([...antes, fig, ...depois]);
    repaginarDocumento(doc);
    const pagDaFigura = doc.paginas.findIndex(p => p.blocos.includes(fig));
    if (pagDaFigura > 0) resultado = { doc, fig, depois, pagDaFigura };
  }
  assert.ok(resultado, 'em algum tamanho a figura deixa de caber na 1ª página');
  const { doc, fig, depois, pagDaFigura } = resultado;
  const anterior = doc.paginas[pagDaFigura - 1].blocos.map(b => b._frag?.origemId || b.id);
  assert.ok(depois.some(b => anterior.includes(b.id)), 'o texto que vem depois da figura sobe e ocupa a página onde ela não coube');
  assert.equal(doc.paginas[pagDaFigura].blocos[0], fig, 'a figura abre a página seguinte');
  // nada se perde nem se repete
  const ids = doc.paginas.flatMap(p => p.blocos).map(b => b._frag?.origemId || b.id);
  assert.equal(new Set(ids).size, doc.secoes[0].blocos.length);
});

test('figura adiada no fim da seção ganha página própria; duas figuras adiadas mantêm a ordem', () => {
  const f1 = figuraLarga(); const f2 = figuraLarga();
  const { doc } = docEmColunas([...Array.from({ length: 40 }, (_, i) => paragrafo(i, 6)), f1, f2]);
  repaginarDocumento(doc);
  const ordem = doc.paginas.flatMap(p => p.blocos).filter(b => b === f1 || b === f2);
  assert.deepEqual(ordem, [f1, f2]);
});

test('DOCX: corpo em 2 colunas com seções contínuas e a figura larga numa parte de 1 coluna', async () => {
  const fig = figuraLarga();
  const { doc } = docEmColunas([paragrafo(1, 8), fig, paragrafo(2, 8)]);
  repaginarDocumento(doc);
  const zip = abrirZip(await exportarParaDocx(doc));
  const xml = new TextDecoder('utf-8').decode(await zip.ler('word/document.xml'));
  const secoes = [...xml.matchAll(/<w:sectPr>([\s\S]*?)<\/w:sectPr>/g)].map(m => m[1]);
  assert.equal(secoes.length, 3, 'texto | figura larga | texto');
  const cols = secoes.map(x => Number(/<w:cols w:num="(\d+)"/.exec(x)?.[1]));
  assert.deepEqual(cols, [2, 1, 2]);
  assert.match(secoes[0], /w:space="284"/, 'espaço entre colunas vem de gap_mm (5 mm)');
  assert.doesNotMatch(secoes[0], /w:type w:val="continuous"/, 'a 1ª parte começa em página nova');
  assert.match(secoes[1], /<w:type w:val="continuous"\/>/);
  assert.match(secoes[2], /<w:type w:val="continuous"\/>/);
  assert.ok(secoes.every(x => x.indexOf('<w:type') < x.indexOf('<w:pgSz')), 'ordem do OOXML: w:type antes de w:pgSz');
});
