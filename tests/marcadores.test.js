// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import { criarDocumento, criarNovoBloco, repaginarDocumento } from '../src/core/athenes_documento.js';
import { marcadorEfetivo, rotuloMarcador, formatarNumeroMarcador, mapaMarcadores, sanearCamposMarcador, chaveMarcador } from '../src/core/athenes_marcadores.js';
import { gerarDocumentoHtmlPdf } from '../src/core/athenes_export_pdf.js';
import { exportarParaDocx } from '../src/core/athenes_export_docx.js';
import { sanitizarEstiloAvancado } from '../src/core/athenes_estilo_avancado.js';

test('rótulos: números, letras, romanos e pontuação', () => {
  assert.equal(formatarNumeroMarcador(3, 'decimal_zero'), '03');
  assert.equal(formatarNumeroMarcador(28, 'lower_alpha'), 'ab');
  assert.equal(formatarNumeroMarcador(4, 'upper_roman'), 'IV');
  assert.equal(formatarNumeroMarcador(14, 'lower_roman'), 'xiv');
  const cfg = (extra) => ({ tipo: 'numero', estiloNum: 'lower_alpha', separador: 'parentese', ...extra });
  assert.equal(rotuloMarcador(cfg({}), 2), 'b)');
  assert.equal(rotuloMarcador(cfg({ separador: 'entre_parenteses' }), 1), '(a)');
  assert.equal(rotuloMarcador(cfg({ separador: 'travessao', estiloNum: 'decimal' }), 5), '5 –');
  assert.equal(rotuloMarcador({ tipo: 'traco' }), '–');
});

test('só o estilo define o marcador: o bloco não sobrescreve nada', () => {
  const estilo = { marcador_tipo: 'numero', marcador_estilo_num: 'upper_roman', marcador_tab_mm: 9 };
  assert.equal(marcadorEfetivo({}, estilo).estiloNum, 'upper_roman');
  assert.equal(marcadorEfetivo({}, estilo).tabMm, 9);
  assert.equal(marcadorEfetivo({ marcador_tipo: 'circulo' }, estilo).tipo, 'numero', 'campo solto no bloco é ignorado');
  assert.equal(marcadorEfetivo({ marcador_tipo: 'nenhum' }, estilo).tipo, 'numero');
  assert.equal(marcadorEfetivo({ marcador_tipo: 'circulo' }, {}), null);
  assert.equal(marcadorEfetivo({}, {}), null);
});

function docComMarcadores() {
  const doc = criarDocumento();
  const corpo = doc.secoes[1] || doc.secoes[0];
  corpo.blocos.length = 0;
  // marcador e numeração são propriedades de ESTILOS (como no painel de estilos): um para o título e um para a lista numerada
  const base = doc.estilos.find(e => e.id === 'corpo');
  doc.estilos.push({ ...base, id: 'lista_num', nome: 'Lista numerada', marcador_tipo: 'numero' });
  const baseT = doc.estilos.find(e => e.id === 'titulo2');
  doc.estilos.push({ ...baseT, id: 'titulo2_alfa', nome: 'Título 2 alfa', marcador_tipo: 'numero', marcador_estilo_num: 'lower_alpha', marcador_separador: 'parentese' });
  const t1 = criarNovoBloco('titulo', { texto: 'Objetivos', nivel: 2, estiloId: 'titulo2_alfa' });
  const p1 = criarNovoBloco('paragrafo', { texto: 'Primeiro', estiloId: 'lista_num' });
  const p2 = criarNovoBloco('paragrafo', { texto: 'Segundo', estiloId: 'lista_num' });
  const livre = criarNovoBloco('paragrafo', { texto: 'Sem marcador' });
  const p3 = criarNovoBloco('paragrafo', { texto: 'Recomeça', estiloId: 'lista_num' });
  corpo.blocos.push(t1, p1, p2, livre, p3);
  repaginarDocumento(doc);
  return { doc, t1, p1, p2, livre, p3 };
}

test('numeração corrida entre blocos seguidos e reinício depois de um bloco sem marcador', () => {
  const { doc, t1, p1, p2, livre, p3 } = docComMarcadores();
  const mapa = mapaMarcadores(doc);
  assert.equal(mapa.get(chaveMarcador(t1)).rotulo, 'a)');
  assert.equal(mapa.get(chaveMarcador(p1)).rotulo, '2.'); // a contagem continua; só a forma do rótulo é de cada bloco
  assert.equal(mapa.get(chaveMarcador(p2)).rotulo, '3.');
  assert.equal(mapa.has(chaveMarcador(livre)), false);
  assert.equal(mapa.get(chaveMarcador(p3)).rotulo, '1.');
});

test('estilo de texto com marcador vale para os blocos que o usam', () => {
  const { doc, p1 } = docComMarcadores();
  doc.estilos.find(e => e.id === p1.estiloId).marcador_tipo = 'quadrado'; // editar o estilo reflete nos blocos que o usam
  assert.equal(mapaMarcadores(doc).get(chaveMarcador(p1)).rotulo, '▪');
});

test('PDF: título e parágrafo saem com o rótulo e recuo suspenso; DOCX gera sem erro', async () => {
  const { doc } = docComMarcadores();
  const html = gerarDocumentoHtmlPdf(doc);
  assert.match(html, /<span class="ath-marc"[^>]*>a\)<\/span>/);
  assert.match(html, /<span class="ath-marc"[^>]*>2\.<\/span>/);
  assert.match(html, /<span class="ath-marc"[^>]*>1\.<\/span>/);
  assert.match(html, /padding-left:\s*(?:\d+(?:\.\d+)?)mm;position:relative;/);
  const docx = await exportarParaDocx(doc);
  assert.ok(docx instanceof Uint8Array && docx.length > 1000);
});

test('pacote de tema: campos de marcador saneados', () => {
  const ok = sanitizarEstiloAvancado({ id: 'a', marcador_tipo: 'numero', marcador_estilo_num: 'zzz', marcador_nivel: 99, marcador_tab_mm: 1, marcador_alinhamento: 'x' });
  assert.equal(ok.marcador_estilo_num, undefined);
  assert.equal(ok.marcador_nivel, 5);
  assert.equal(ok.marcador_tab_mm, 3);
  assert.equal(ok.marcador_alinhamento, undefined);
  assert.equal(sanearCamposMarcador({ id: 'b', marcador_tipo: 'lixo', marcador_nivel: 2 }).marcador_nivel, undefined);
});

test('linhas marcadas com Enter: cada item tem o seu rótulo, listas têm tipo próprio e o texto solto continua normal', async () => {
  const { segmentosDeLista, configListaDoBloco } = await import('../src/core/athenes_marcadores.js');
  const cfg = configListaDoBloco({}, {});
  const html = 'Intro<ul data-marcador="traco"><li>um</li><li>dois</li></ul>meio<ol data-num-estilo="lower_alpha" data-num-sep="parentese"><li>x</li><li>y</li></ol>';
  const seg = segmentosDeLista(html, cfg, 1);
  assert.deepEqual(seg.map(s => s.tipo === 'item' ? s.rotulo : s.html), ['Intro', '–', '–', 'meio', 'a)', 'b)']);
  assert.equal(segmentosDeLista('<ol><li>a</li></ol>', cfg, 4)[0].rotulo, '4.');
});

test('PDF e Word: bloco com linhas marcadas não vira <ul> dentro de <p> e sai um item por linha', async () => {
  const { doc, p1 } = docComMarcadores();
  p1.estiloId = 'corpo';
  p1.texto = 'Antes<ul><li>linha um</li><li>linha dois</li></ul>';
  repaginarDocumento(doc);
  const html = gerarDocumentoHtmlPdf(doc).replace(/­/g, ''); // sem os hífens opcionais
  assert.match(html, /<span class="ath-marc"[^>]*>•<\/span>linha um/);
  assert.match(html, /<span class="ath-marc"[^>]*>•<\/span>linha dois/);
  assert.ok(!/<p[^>]*data-id="[^"]*"[^>]*>Antes<ul/.test(html));
  const docx = await exportarParaDocx(doc);
  assert.ok(docx.length > 1000);
});

test('cor do marcador: PDF pinta o rótulo e o Word põe w:color na corrida do rótulo', async () => {
  const { doc } = docComMarcadores();
  doc.estilos.find(e => e.id === 'lista_num').marcador_cor = '#B91C1C';
  const html = gerarDocumentoHtmlPdf(doc);
  assert.match(html, /<span class="ath-marc"[^>]*color:#B91C1C;[^>]*>2\.<\/span>/);
  assert.match(html, /<span class="ath-marc"(?:(?!color:)[^>])*>a\)<\/span>/, 'o título sem cor fica como antes');
  const xml = new TextDecoder('utf-8').decode(await exportarParaDocx(doc));
  assert.match(xml, /<w:r><w:rPr><w:color w:val="B91C1C"\/><\/w:rPr><w:t xml:space="preserve">2\.<\/w:t>/);
});

test('Word: negrito, itálico, sublinhado, sobrescrito e subscrito do trecho viram propriedades da corrida', async () => {
  const { doc, livre } = docComMarcadores();
  livre.texto = 'A <b>forte</b> <i>sp.</i> <u>sub</u> m<sup>2</sup> CO<sub>2</sub>';
  const xml = new TextDecoder('utf-8').decode(await exportarParaDocx(doc));
  assert.match(xml, /<w:b\/>(?:(?!<\/w:r>).)*>forte</);
  assert.match(xml, /<w:i\/>(?:(?!<\/w:r>).)*>sp\.</);
  assert.match(xml, /<w:u w:val="single"\/>(?:(?!<\/w:r>).)*>sub</);
  assert.match(xml, /<w:vertAlign w:val="superscript"\/><\/w:rPr><w:t xml:space="preserve">2</);
  assert.match(xml, /<w:vertAlign w:val="subscript"\/><\/w:rPr><w:t xml:space="preserve">2</);
  assert.match(xml, /<w:t xml:space="preserve"> CO<\/w:t>/, 'o texto depois do </sup> não fica sobrescrito nem sumido');
});
