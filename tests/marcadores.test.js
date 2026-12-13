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

test('numeração corrida entre parágrafos seguidos e reinício depois de um bloco sem marcador (títulos têm sequência própria)', () => {
  const { doc, t1, p1, p2, livre, p3 } = docComMarcadores();
  const mapa = mapaMarcadores(doc);
  assert.equal(mapa.get(chaveMarcador(t1)).rotulo, 'a)');
  assert.equal(mapa.get(chaveMarcador(p1)).rotulo, '1.'); // listas de parágrafo não herdam contagem de título
  assert.equal(mapa.get(chaveMarcador(p2)).rotulo, '2.');
  assert.equal(mapa.has(chaveMarcador(livre)), false);
  assert.equal(mapa.get(chaveMarcador(p3)).rotulo, '1.');
});

test('títulos com sequência no estilo mantêm numeração global por nível mesmo com parágrafos no meio e aparecem no sumário', async () => {
  const { extrairItensSumario } = await import('../src/core/athenes_sumario.js');
  const doc = criarDocumento({ titulo: 'Pesquisa' });
  const corpo = doc.secoes.find(s => s.mestraId === 'corpo');
  corpo.blocos = [];
  const estT1 = doc.estilos.find(e => e.id === 'titulo1');
  estT1.marcador_tipo = 'numero';
  estT1.marcador_estilo_num = 'decimal';
  estT1.marcador_separador = 'ponto';
  const estT2 = doc.estilos.find(e => e.id === 'titulo2');
  estT2.marcador_tipo = 'numero';
  estT2.marcador_estilo_num = 'decimal';
  estT2.marcador_separador = 'ponto';
  const estSemNum = { ...doc.estilos.find(e => e.id === 'titulo3'), id: 'titulo_sem_num', nome: 'Sem número' };
  delete estSemNum.marcador_tipo;
  doc.estilos.push(estSemNum);

  const tIntro = criarNovoBloco('titulo', { nivel: 1, texto: 'Introdução', estiloId: 'titulo1' });
  const par1 = criarNovoBloco('paragrafo', { texto: 'Texto da introdução.' });
  const tPerg = criarNovoBloco('titulo', { nivel: 1, texto: 'Pergunta de pesquisa', estiloId: 'titulo1' });
  const par2 = criarNovoBloco('paragrafo', { texto: 'Texto da pergunta.' });
  const tObj = criarNovoBloco('titulo', { nivel: 1, texto: 'Objetivos', estiloId: 'titulo1' });
  const tObjGer = criarNovoBloco('titulo', { nivel: 2, texto: 'Objetivo geral', estiloId: 'titulo_sem_num' });
  const tObjEsp = criarNovoBloco('titulo', { nivel: 2, texto: 'Objetivos específicos', estiloId: 'titulo2' });
  corpo.blocos.push(tIntro, par1, tPerg, par2, tObj, tObjGer, tObjEsp);
  doc.secoes = [corpo];
  repaginarDocumento(doc);

  const mapa = mapaMarcadores(doc);
  assert.equal(mapa.get(chaveMarcador(tIntro)).rotulo, '1.');
  assert.equal(mapa.get(chaveMarcador(tPerg)).rotulo, '2.');
  assert.equal(mapa.get(chaveMarcador(tObj)).rotulo, '3.');
  assert.equal(mapa.has(chaveMarcador(tObjGer)), false, 'título cujo estilo não tem sequência fica sem número');
  assert.equal(mapa.get(chaveMarcador(tObjEsp)).rotulo, '3.1.', 'nível 2 compõe com nível 1 sem ser afetado por título sem sequência');

  const itens = extrairItensSumario(doc);
  assert.deepEqual(
    itens.map(i => ({ nivel: i.nivel, prefixo: i.prefixo, texto: i.texto })),
    [
      { nivel: 1, prefixo: '1.', texto: 'Introdução' },
      { nivel: 1, prefixo: '2.', texto: 'Pergunta de pesquisa' },
      { nivel: 1, prefixo: '3.', texto: 'Objetivos' },
      { nivel: 2, prefixo: '', texto: 'Objetivo geral' },
      { nivel: 2, prefixo: '3.1.', texto: 'Objetivos específicos' }
    ]
  );
});

test('famílias de sequência independentes: Texto e Etapas mantêm contagens separadas sem interferir entre si', () => {
  const doc = criarDocumento({ titulo: 'Plano' });
  const corpo = doc.secoes.find(s => s.mestraId === 'corpo');
  corpo.blocos = [];
  const estT1 = doc.estilos.find(e => e.id === 'titulo1');
  estT1.marcador_tipo = 'numero'; estT1.marcador_estilo_num = 'decimal'; estT1.marcador_separador = 'ponto';
  const estT2 = doc.estilos.find(e => e.id === 'titulo2');
  estT2.marcador_tipo = 'numero'; estT2.marcador_estilo_num = 'decimal'; estT2.marcador_separador = 'ponto';
  const estEtapa = { ...estT2, id: 'estilo_etapa', nome: 'Etapa', marcador_familia: 'Etapas' };
  doc.estilos.push(estEtapa);

  const t1 = criarNovoBloco('titulo', { nivel: 1, texto: 'Introdução', estiloId: 'titulo1' });
  const t2 = criarNovoBloco('titulo', { nivel: 1, texto: 'Metodologia', estiloId: 'titulo1' });
  const e1 = criarNovoBloco('titulo', { nivel: 1, texto: 'Fundamentação', estiloId: 'estilo_etapa' });
  const e11 = criarNovoBloco('titulo', { nivel: 2, texto: 'Revisão', estiloId: 'titulo2', familia_sequencia: 'Etapas' });
  const e2 = criarNovoBloco('titulo', { nivel: 1, texto: 'Modelagem', estiloId: 'estilo_etapa' });
  const t3 = criarNovoBloco('titulo', { nivel: 1, texto: 'Resultados', estiloId: 'titulo1' });
  corpo.blocos.push(t1, t2, e1, e11, e2, t3);
  doc.secoes = [corpo];
  repaginarDocumento(doc);

  const mapa = mapaMarcadores(doc);
  assert.equal(mapa.get(chaveMarcador(t1)).rotulo, '1.');
  assert.equal(mapa.get(chaveMarcador(t2)).rotulo, '2.');
  assert.equal(mapa.get(chaveMarcador(e1)).rotulo, '1.', 'família Etapas começa em 1 independente de Texto');
  assert.equal(mapa.get(chaveMarcador(e11)).rotulo, '1.1.', 'nível 2 na família Etapas herda de Etapas');
  assert.equal(mapa.get(chaveMarcador(e2)).rotulo, '2.', 'família Etapas avança para 2');
  assert.equal(mapa.get(chaveMarcador(t3)).rotulo, '3.', 'família Texto continua em 3 sem ser afetada por Etapas');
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
