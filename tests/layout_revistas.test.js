// SPDX-License-Identifier: GPL-3.0-or-later
// Recursos para diagramar artigos no padrão das revistas (Elsevier e afins): folha personalizada,
// fios, numeração "1.", legenda embaixo da figura, links coloridos e versalete.
import test from 'node:test';
import assert from 'node:assert/strict';
import { criarDocumento, criarNovoBloco, repaginarDocumento } from '../src/core/athenes_documento.js';
import { gerarDocumentoHtmlPdf } from '../src/core/athenes_export_pdf.js';
import { chaveFormatoPapel, dimensoesPapelMm } from '../src/core/athenes_grid.js';
import { normalizarDivisor, cssDivisor, docxDivisor } from '../src/core/athenes_divisor.js';
import { calcularNumeracaoSecoes, normalizarNumeracaoSecoes } from '../src/core/athenes_sumario.js';
import { cssCorLinks, normalizarCorLinks } from '../src/core/athenes_cor_links.js';
import { estiloParaCss } from '../src/core/athenes_estilos.js';
import { exportarPacoteEstilo, validarPacoteEstilo, aplicarPacoteEstilo, obterPromptIaParaExtracaoDeLayout } from '../src/core/athenes_pacote_estilo.js';

test('formatos de papel: apelidos em minúsculas e tamanho personalizado de revista', () => {
  assert.equal(chaveFormatoPapel('a4'), 'A4');
  assert.equal(chaveFormatoPapel('carta'), 'Letter');
  assert.equal(chaveFormatoPapel('a3'), 'A3');
  assert.equal(chaveFormatoPapel('???'), 'A4');
  assert.deepEqual(dimensoesPapelMm('carta'), { largura_mm: 215.9, altura_mm: 279.4 }, 'Carta não cai mais em A4');
  assert.deepEqual(dimensoesPapelMm('Personalizado', 'retrato', { w_mm: 165, h_mm: 240 }), { largura_mm: 165, altura_mm: 240 });
});

test('PDF sai no tamanho da folha da mestra (revista 165 × 240 mm)', () => {
  const doc = criarDocumento({ titulo: 'Artigo' });
  for (const m of doc.mestras || doc.modelosPagina || []) { m.formato = 'Personalizado'; m.dimensoes_personalizadas = { w_mm: 165, h_mm: 240 }; }
  const html = gerarDocumentoHtmlPdf(doc);
  assert.match(html, /size: 165mm 240mm/);
  assert.match(html, /@page ath-folha-1650x2400 \{ size: 165mm 240mm; margin: 0; \}/);
  assert.match(html, /class="ath-pagina" style="page:ath-folha-1650x2400; position:relative; width:165mm; height:240mm;/);
});

test('divisor: fio fino/grosso aparece no PDF e no Word com espessura, cor e espaços', () => {
  const d = normalizarDivisor({});
  assert.equal(d.estilo, 'solida'); assert.equal(d.espessura_pt, 0.75);
  assert.match(cssDivisor({ espessura_pt: 2.5, cor: '#000000' }), /border-top:2\.5pt solid #000000/);
  assert.match(docxDivisor({ espessura_pt: 0.5, cor: '#000000', estilo_linha: 'tracejada' }), /<w:bottom w:val="dashed" w:sz="4" w:space="1" w:color="000000"\/>/);
  const doc = criarDocumento({ titulo: 'Fios' });
  doc.secoes[1].blocos.push(criarNovoBloco('divisor', { espessura_pt: 3, cor: '#111111' }));
  repaginarDocumento(doc);
  assert.match(gerarDocumentoHtmlPdf(doc), /<hr class="ath-divisor" style="border:0; border-top:3pt solid #111111;/);
});

test('numeração de seções com ponto final: 1., 1.1., 1.1.1.', () => {
  const doc = criarDocumento({ titulo: 'Num' });
  doc.numeracao_secoes = { ativa: true, separador: '.', ponto_final: true };
  doc.secoes = [{ id: 's', mestraId: 'corpo', blocos: [
    criarNovoBloco('titulo', { texto: 'Introdução', nivel: 1 }),
    criarNovoBloco('titulo', { texto: 'Contexto', nivel: 2 }),
    criarNovoBloco('titulo', { texto: 'Detalhe', nivel: 3 })
  ] }];
  assert.deepEqual([...calcularNumeracaoSecoes(doc).values()].map(v => v.prefixo), ['1.', '1.1.', '1.1.1.']);
  assert.equal(normalizarNumeracaoSecoes({ ativa: true }).ponto_final, false, 'padrão ABNT continua sem ponto');
});

test('legenda da figura embaixo da imagem quando posicao_titulo = base', () => {
  const doc = criarDocumento({ titulo: 'Fig' });
  const fig = criarNovoBloco('figura', { titulo: 'Escopo do estudo', posicao_titulo: 'base' });
  doc.secoes[1].blocos.push(fig);
  repaginarDocumento(doc);
  const html = gerarDocumentoHtmlPdf(doc);
  const ini = html.indexOf(`data-id="${fig.id}"`);
  const trecho = html.slice(ini, html.indexOf('</figure>', ini));
  assert.ok(trecho.indexOf('ath-legenda') > trecho.indexOf('<img'), 'o título vem depois da imagem');
});

test('cor dos links: CSS só quando escolhida; tema leva cor_links, ponto_final e versalete', () => {
  assert.equal(cssCorLinks({}), '');
  assert.equal(normalizarCorLinks('vermelho'), '');
  assert.match(cssCorLinks({ cor_links: '#1f6fb2' }), /a\.ath-citacao-link.*color: #1F6FB2 !important/);
  assert.match(estiloParaCss({ versalete: true }), /font-variant: small-caps/);

  const origem = criarDocumento({ titulo: 'Tema revista' });
  origem.cor_links = '#1F6FB2';
  origem.numeracao_secoes = { ativa: true, separador: '.', ponto_final: true };
  origem.estilos.find(e => e.id === 'subtitulo').versalete = true;
  const r = validarPacoteEstilo(JSON.stringify(exportarPacoteEstilo(origem, { nome: 'Revista' })));
  assert.equal(r.valido, true);
  assert.equal(r.pacote.configuracaoGlobal.cor_links, '#1F6FB2');
  const destino = criarDocumento({ titulo: 'Destino' });
  aplicarPacoteEstilo(destino, r.pacote);
  assert.equal(destino.cor_links, '#1F6FB2');
  assert.equal(destino.numeracao_secoes.ponto_final, true);
  assert.equal(destino.estilos.find(e => e.id === 'subtitulo').versalete, true);

  const prompt = obterPromptIaParaExtracaoDeLayout();
  for (const chave of ['cor_links', 'ponto_final', 'versalete', 'espessura_pt', 'dimensoes_personalizadas', 'posicao_titulo": "base"']) assert.ok(prompt.includes(chave), chave);
});
