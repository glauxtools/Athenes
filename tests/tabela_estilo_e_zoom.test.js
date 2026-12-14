// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import { criarDocumento, criarNovoBloco, gerarCssMolduraBloco, bordaAtivaEfetiva, repaginarDocumento } from '../src/core/athenes_documento.js';
import { definirAlturasLinhasTabela } from '../src/core/athenes_fragmentos.js';
import {
  obterEstiloTabela, garantirEstiloTabela, dimensoesTabela, resolverCelula,
  aplicarPresetBorda, aplicarCamadaSelecao, sanitizarEstiloTabela, celulaParaCss, celulaParaDocx,
  lerNumeroPtBr, ajustarCasasDecimais, formatarNumeroPtBr,
  obterLargurasColunas, ajustarLarguraColuna, igualarLargurasColunas, sincronizarLargurasComColunas,
  larguraMinimaColunaPct, destacarPrimeiraColuna
} from '../src/core/athenes_tabela_estilo.js';
import { renderizarBlocoHtml } from '../src/core/athenes_export_pdf.js';
import {
  exportarPacoteEstilo, validarPacoteEstilo, aplicarPacoteEstilo, obterPromptIaParaExtracaoDeLayout
} from '../src/core/athenes_pacote_estilo.js';
import { calcularNovoZoom, scrollAncorado, limitarZoom, aplicarZoomAncorado, ZOOM_MIN, ZOOM_MAX } from '../src/ui/athenes_zoom_canvas.js';

const pincel = { largura_pt: 2, estilo: 'tracejada', cor: '#FF0000' };
const novaTabela = (extra = {}) => criarNovoBloco('tabela', {
  colunas: ['A', 'B', 'C'],
  linhas: [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['10', '11', '12']],
  ...extra
});

test('Estilo de tabela — padrão preserva o visual ABNT legado', () => {
  const b = novaTabela();
  const est = obterEstiloTabela(b);
  const dim = dimensoesTabela(b);
  assert.equal(dim.nLinhas, 5);
  const cab = resolverCelula(est, dim, 0, 0);
  assert.ok(cab.bordas.t && cab.bordas.b, 'cabeçalho com topo e divisória inferior');
  assert.equal(cab.bordas.l, null, 'laterais abertas (ABNT/IBGE)');
  assert.equal(cab.negrito, true);
  const meio = resolverCelula(est, dim, 2, 1);
  assert.equal(meio.bordas.t.cor, '#E2E8F0');
  assert.equal(meio.bordas.l, null);
  const ultima = resolverCelula(est, dim, 4, 1);
  assert.equal(ultima.bordas.b.largura_pt, 1.1);
});

test('Presets de contorno na tabela inteira gravam nos campos globais (sem explodir por célula)', () => {
  const b = novaTabela();
  aplicarPresetBorda(b, 'todas', null, pincel);
  assert.deepEqual(b.estilo_tabela.bordas_celulas, {});
  const dim = dimensoesTabela(b);
  const est = obterEstiloTabela(b);
  const c = resolverCelula(est, dim, 2, 1);
  for (const lado of ['t', 'r', 'b', 'l']) assert.equal(c.bordas[lado].cor, '#FF0000', `lado ${lado}`);

  aplicarPresetBorda(b, 'nenhuma', null, pincel);
  const sem = resolverCelula(obterEstiloTabela(b), dim, 2, 1);
  assert.deepEqual(sem.bordas, { t: null, b: null, l: null, r: null });
  const cab = resolverCelula(obterEstiloTabela(b), dim, 0, 0);
  assert.deepEqual(cab.bordas, { t: null, b: null, l: null, r: null }, 'sem bordas zera inclusive a divisória do cabeçalho');
});

test('Presets: externas, internas, horizontais e verticais internas', () => {
  const b = novaTabela();
  const dim = dimensoesTabela(b);
  aplicarPresetBorda(b, 'nenhuma', null, pincel);
  aplicarPresetBorda(b, 'externas', null, pincel);
  let e = obterEstiloTabela(b);
  assert.ok(resolverCelula(e, dim, 0, 0).bordas.l && resolverCelula(e, dim, 0, 0).bordas.t);
  assert.equal(resolverCelula(e, dim, 2, 1).bordas.t, null, 'interior sem borda');

  aplicarPresetBorda(b, 'verticais_internas', null, pincel);
  e = obterEstiloTabela(b);
  assert.ok(resolverCelula(e, dim, 2, 1).bordas.l, 'divisória vertical interna');
  assert.equal(resolverCelula(e, dim, 2, 1).bordas.t, null);

  aplicarPresetBorda(b, 'horizontais_internas', null, pincel);
  e = obterEstiloTabela(b);
  assert.ok(resolverCelula(e, dim, 2, 1).bordas.t, 'divisória horizontal interna');
});

test('Presets em seleção parcial gravam por aresta e mantêm a aresta compartilhada coerente', () => {
  const b = novaTabela();
  const dim = dimensoesTabela(b);
  aplicarPresetBorda(b, 'nenhuma', null, pincel);
  aplicarPresetBorda(b, 'externas', { r0: 1, c0: 1, r1: 2, c1: 2 }, pincel);
  const e = obterEstiloTabela(b);
  // topo da seleção = base da linha acima
  assert.equal(resolverCelula(e, dim, 1, 1).bordas.t.cor, '#FF0000');
  assert.equal(resolverCelula(e, dim, 0, 1).bordas.b.cor, '#FF0000');
  // fora da seleção, sem borda
  assert.equal(resolverCelula(e, dim, 3, 0).bordas.t, null);
  assert.equal(resolverCelula(e, dim, 1, 0).bordas.r.cor, '#FF0000');
});

test('Cabeçalho e rodapé têm contorno independente das células comuns', () => {
  const b = novaTabela();
  const e = garantirEstiloTabela(b);
  e.rodape.ativo = true;
  e.rodape.borda_superior = { largura_pt: 3, estilo: 'dupla', cor: '#00AA00' };
  e.cabecalho.borda_inferior = { largura_pt: 2, estilo: 'solida', cor: '#0000FF' };
  const dim = dimensoesTabela(b);
  assert.equal(resolverCelula(e, dim, 4, 0).bordas.t.cor, '#00AA00');
  assert.equal(resolverCelula(e, dim, 3, 0).bordas.b.cor, '#00AA00', 'aresta compartilhada com a linha acima');
  assert.equal(resolverCelula(e, dim, 0, 0).bordas.b.cor, '#0000FF');
  assert.equal(resolverCelula(e, dim, 2, 0).bordas.t.cor, '#E2E8F0', 'células comuns inalteradas');
  assert.equal(resolverCelula(e, dim, 4, 0).tipo, 'rodape');
});

test('Zebra alterna linhas de dados; cabeçalho e coluna-chave têm fundo próprio; camadas têm precedência', () => {
  const b = novaTabela();
  const e = garantirEstiloTabela(b);
  e.zebra = { ativo: true, cor_impar: '#FFFFFF', cor_par: '#EEEEEE' };
  e.cabecalho.fundo = '#314F79';
  e.coluna_cabecalho = { ativo: true, fundo: '#DDDDDD', negrito: true, borda_direita: { largura_pt: 2, estilo: 'solida', cor: '#000000' } };
  const dim = dimensoesTabela(b);
  assert.equal(resolverCelula(e, dim, 0, 1).fundo, '#314F79');
  assert.equal(resolverCelula(e, dim, 1, 1).fundo, '#FFFFFF');
  assert.equal(resolverCelula(e, dim, 2, 1).fundo, '#EEEEEE');
  assert.equal(resolverCelula(e, dim, 3, 1).fundo, '#FFFFFF');
  assert.equal(resolverCelula(e, dim, 2, 0).fundo, '#DDDDDD');
  assert.equal(resolverCelula(e, dim, 2, 0).bordas.r.largura_pt, 2);
  assert.equal(resolverCelula(e, dim, 2, 1).bordas.l.largura_pt, 2, 'mesma aresta vista pela coluna vizinha');

  aplicarCamadaSelecao(b, { r0: 2, c0: 0, r1: 2, c1: 2 }, { fundo: '#FFEEAA' });
  assert.deepEqual(Object.keys(e.camadas.linhas), ['2'], 'linha inteira vira camada de linha');
  assert.equal(resolverCelula(e, dim, 2, 1).fundo, '#FFEEAA');
  aplicarCamadaSelecao(b, { r0: 2, c0: 1, r1: 2, c1: 1 }, { fundo: '#112233' });
  assert.equal(resolverCelula(e, dim, 2, 1).fundo, '#112233', 'célula vence linha');
  aplicarCamadaSelecao(b, { r0: 2, c0: 1, r1: 2, c1: 1 }, { fundo: null });
  assert.equal(resolverCelula(e, dim, 2, 1).fundo, '#FFEEAA', 'remover fundo da célula devolve o da linha');
});

test('Alinhamento horizontal/vertical por tabela, coluna e célula; tabela inteira limpa overrides', () => {
  const b = novaTabela();
  const dim = dimensoesTabela(b);
  aplicarCamadaSelecao(b, { r0: 0, c0: 2, r1: 4, c1: 2 }, { h: 'direita' });
  aplicarCamadaSelecao(b, { r0: 1, c0: 2, r1: 1, c1: 2 }, { v: 'centro' });
  let e = obterEstiloTabela(b);
  const c = resolverCelula(e, dim, 1, 2);
  assert.equal(c.h, 'direita'); assert.equal(c.v, 'centro');
  assert.match(celulaParaCss(c, e), /text-align:right;vertical-align:middle/);
  aplicarCamadaSelecao(b, null, { h: 'justificado' });
  e = obterEstiloTabela(b);
  assert.equal(resolverCelula(e, dim, 1, 2).h, 'justificado');
  assert.equal(e.camadas.colunas['2'], undefined);
});

test('Padding e quebra forçada geram CSS; sanitização rejeita cores/enums inválidos', () => {
  const e = sanitizarEstiloTabela({
    padding: 'expandido', quebra: 'forcada',
    zebra: { ativo: true, cor_par: 'javascript:alert(1)', cor_impar: '#abc' },
    bordas: { internas: { h: { largura_pt: 999, estilo: 'xyz', cor: 'red; background:url(x)' } } },
    camadas: { tabela: { h: 'diagonal', fundo: 'nope' }, celulas: { 'x:y': { fundo: '#fff' } } }
  });
  assert.equal(e.padding, 'expandido');
  assert.equal(e.zebra.cor_par, '#F1F5F9', 'cor inválida cai no padrão');
  assert.equal(e.zebra.cor_impar, '#ABC');
  assert.equal(e.bordas.internas.h.largura_pt, 6, 'largura limitada');
  assert.equal(e.bordas.internas.h.estilo, 'solida');
  assert.equal(e.bordas.internas.h.cor, '#1F2733', 'sem injeção de CSS');
  assert.equal(e.camadas.tabela.h, 'esquerda');
  assert.deepEqual(e.camadas.celulas, {});
  const css = celulaParaCss(resolverCelula(e, { nLinhas: 3, nCols: 2, temCab: true }, 1, 0), e);
  assert.match(css, /padding:8pt 16pt/);
  assert.match(css, /overflow-wrap:anywhere/);
});

test('Exportação PDF aplica bordas, zebra e alinhamento por célula e mantém colunas proporcionais', () => {
  const b = novaTabela({ larguras_relativas: [0.5, 0.25, 0.25] });
  const e = garantirEstiloTabela(b);
  e.zebra = { ativo: true, cor_impar: '#FFFFFF', cor_par: '#E5E5E5' };
  aplicarPresetBorda(b, 'todas', null, pincel);
  aplicarCamadaSelecao(b, { r0: 0, c0: 2, r1: 4, c1: 2 }, { h: 'direita' });
  const html = renderizarBlocoHtml(b, {}, criarDocumento({ titulo: 'T' }));
  assert.match(html, /<colgroup><col style="width:50\.00%"/);
  assert.match(html, /border-top:2pt dashed #FF0000/);
  assert.match(html, /background-color:#E5E5E5/);
  assert.match(html, /text-align:right/);
  assert.match(html, /table-layout:fixed/);

  const q = criarNovoBloco('quadro', {});
  const htmlQ = renderizarBlocoHtml(q, {}, criarDocumento({ titulo: 'T' }));
  assert.match(htmlQ, /<table class="ath-quadro"[^>]*>/);
  assert.match(htmlQ, /border-left:1\.1pt solid #1F2733/, 'quadro mantém caixa fechada por padrão');
});

test('Exportação DOCX: OOXML de célula com bordas, sombreamento e alinhamento', () => {
  const b = novaTabela();
  aplicarPresetBorda(b, 'todas', null, { largura_pt: 1, estilo: 'dupla', cor: '#123456' });
  aplicarCamadaSelecao(b, null, { fundo: '#ABCDEF', v: 'base', h: 'centro' });
  const dim = dimensoesTabela(b);
  const { tcPr, jc } = celulaParaDocx(resolverCelula(obterEstiloTabela(b), dim, 2, 1));
  assert.match(tcPr, /<w:top w:val="double" w:sz="8" w:space="0" w:color="123456"\/>/);
  assert.match(tcPr, /w:fill="ABCDEF"/);
  assert.match(tcPr, /<w:vAlign w:val="bottom"\/>/);
  assert.equal(jc, 'center');
});

test('Pacote de tema (athenes-tema-v1): exporta, valida, sanitiza e reaplica o estilo de tabela', () => {
  const doc = criarDocumento({ titulo: 'Doc' });
  const b = novaTabela();
  aplicarPresetBorda(b, 'todas', null, pincel);
  const e = garantirEstiloTabela(b);
  e.zebra = { ativo: true, cor_impar: '#FFFFFF', cor_par: '#EFEFEF' };
  aplicarCamadaSelecao(b, { r0: 2, c0: 1, r1: 2, c1: 1 }, { fundo: '#999999' }); // pontual: não vai ao tema
  doc.secoes[0].blocos.push(b);

  const pacote = exportarPacoteEstilo(doc, { nome: 'Tema Tabelas' });
  const tab = pacote.layout_padrao_figuras.tabela.estilo_tabela;
  assert.equal(tab.zebra.ativo, true);
  assert.equal(tab.bordas.externas.t.cor, '#FF0000');
  assert.deepEqual(tab.camadas.celulas, {}, 'ajustes por célula não são portáveis');
  assert.ok(pacote.layout_padrao_figuras.quadro.estilo_tabela.bordas.externas.l, 'quadro exportado com caixa fechada');

  // JSON externo malicioso é sanitizado
  const suspeito = JSON.parse(JSON.stringify(pacote));
  suspeito.layout_padrao_figuras.tabela.estilo_tabela.zebra.cor_par = 'url(http://x)';
  const val = validarPacoteEstilo(suspeito);
  assert.equal(val.valido, true);
  assert.equal(val.pacote.layout_padrao_figuras.tabela.estilo_tabela.zebra.cor_par, '#F1F5F9');

  // reaplicação em outro documento preserva conteúdo e ajustes pontuais
  const doc2 = criarDocumento({ titulo: 'Outro' });
  const t2 = novaTabela();
  aplicarCamadaSelecao(t2, { r0: 1, c0: 0, r1: 1, c1: 0 }, { fundo: '#ABABAB' });
  doc2.secoes[0].blocos.push(t2);
  aplicarPacoteEstilo(doc2, pacote);
  assert.equal(t2.estilo_tabela.zebra.ativo, true);
  assert.equal(t2.estilo_tabela.camadas.celulas['1:0'].fundo, '#ABABAB');
  assert.equal(t2.linhas[0][0], '1', 'conteúdo intacto');

  const prompt = obterPromptIaParaExtracaoDeLayout();
  for (const chave of ['estilo_tabela', 'zebra', 'coluna_cabecalho', 'bordas.externas', 'quebra']) {
    assert.ok(prompt.includes(chave), `prompt de IA deve documentar "${chave}"`);
  }
});

test('Zoom do canvas: clamp 25%–400%, suavidade e ancoragem no cursor', () => {
  assert.equal(limitarZoom(0.01), ZOOM_MIN);
  assert.equal(limitarZoom(99), ZOOM_MAX);
  assert.equal(calcularNovoZoom(1, -1e9), ZOOM_MAX);
  assert.equal(calcularNovoZoom(1, 1e9), ZOOM_MIN);
  const subiu = calcularNovoZoom(1, -100);
  assert.ok(subiu > 1 && subiu < 1.3, 'um tick de roda é um passo suave');
  assert.ok(calcularNovoZoom(1, 100) < 1);
  assert.ok(calcularNovoZoom(1, -3, 1) > calcularNovoZoom(1, -3, 0), 'deltaMode=linhas é amplificado');

  // O ponto do conteúdo sob o cursor não se move
  const scroll = 300, offset = 200, z0 = 1, z1 = 2;
  const novoScroll = scrollAncorado(scroll, offset, z0, z1);
  assert.equal((novoScroll + offset) / z1, (scroll + offset) / z0);
});

test('Zoom ancorado na folha mantém a mesma página e linha visíveis mesmo com gaps fixos entre folhas', () => {
  let z = 1;
  const gapFixo = 40; // não escala com o zoom
  const hBase = 1000;
  const wBase = 700;
  const palco = {
    scrollTop: 4500, // visualizando a página 5 (índice 4)
    scrollLeft: 0,
    clientWidth: 900,
    clientHeight: 800,
    style: { setProperty() {} },
    getBoundingClientRect: () => ({ left: 100, top: 60, width: 900, height: 800 }),
    querySelectorAll: () => Array.from({ length: 6 }, (_, i) => ({
      indice: i,
      getBoundingClientRect: () => {
        const h = hBase * z;
        const w = wBase * z;
        const topConteudo = 30 + i * (h + gapFixo);
        return { left: 100 + Math.max(0, (900 - w) / 2) - palco.scrollLeft, top: 60 + topConteudo - palco.scrollTop, width: w, height: h, bottom: 60 + topConteudo - palco.scrollTop + h };
      }
    }))
  };
  const centroY = 60 + 400; // centro vertical do palco
  const folhaAntes = palco.querySelectorAll()[4];
  const rAntes = folhaAntes.getBoundingClientRect();
  const fracAntes = (centroY - rAntes.top) / rAntes.height;

  aplicarZoomAncorado(palco, 1.5, { obter: () => z, definir: (nz) => { z = nz; } });
  const rDepois = folhaAntes.getBoundingClientRect();
  const fracDepois = (centroY - rDepois.top) / rDepois.height;
  assert.ok(Math.abs(fracDepois - fracAntes) < 0.001, `esperava mesma posição na página 5 (${fracAntes} vs ${fracDepois})`);

  // E ao diminuir zoom de volta para 0.75, continua na mesma página e linha
  aplicarZoomAncorado(palco, 0.75, { obter: () => z, definir: (nz) => { z = nz; } });
  const rMenor = folhaAntes.getBoundingClientRect();
  const fracMenor = (centroY - rMenor.top) / rMenor.height;
  assert.ok(Math.abs(fracMenor - fracAntes) < 0.001, `esperava mesma posição ao diminuir zoom (${fracAntes} vs ${fracMenor})`);
});

test('Formatação de texto por célula: fonte, tamanho, B/I/S, cor, quebra e rotação (CSS, PDF e DOCX)', () => {
  const b = novaTabela();
  const dim = dimensoesTabela(b);
  aplicarCamadaSelecao(b, { r0: 1, c0: 1, r1: 2, c1: 2 }, {
    fonte: 'times', tamanho_pt: 12, negrito: true, italico: true, riscado: true,
    cor_texto: '#c00000', wrap: 'nao_quebrar', rotacao: 'cima'
  });
  const e = obterEstiloTabela(b);
  const dentro = resolverCelula(e, dim, 1, 1);
  const fora = resolverCelula(e, dim, 1, 0);
  assert.equal(dentro.fonte, 'times'); assert.equal(dentro.tamanho_pt, 12);
  assert.equal(fora.fonte, null, 'fora da seleção não muda');
  const css = celulaParaCss(dentro, e);
  assert.match(css, /font-family:'Times New Roman'/);
  assert.match(css, /font-size:12pt/);
  assert.match(css, /font-style:italic/);
  assert.match(css, /text-decoration:line-through/);
  assert.match(css, /color:#C00000/);
  assert.match(css, /white-space:nowrap/);
  assert.match(css, /writing-mode:sideways-lr/);

  // negrito explícito vence o padrão do cabeçalho; desligar na seleção remove o negrito
  aplicarCamadaSelecao(b, { r0: 0, c0: 0, r1: 0, c1: 2 }, { negrito: false });
  assert.equal(resolverCelula(obterEstiloTabela(b), dim, 0, 1).negrito, false);

  const docx = celulaParaDocx(dentro);
  assert.match(docx.rPr, /<w:rFonts w:ascii="Times New Roman"/);
  assert.match(docx.rPr, /<w:i\/>/); assert.match(docx.rPr, /<w:strike\/>/);
  assert.match(docx.rPr, /<w:color w:val="C00000"\/>/);
  assert.match(docx.rPr, /<w:sz w:val="24"\/>/);
  assert.match(docx.tcPr, /<w:noWrap\/>/);
  assert.match(docx.tcPr, /<w:textDirection w:val="btLr"\/>/);

  const html = renderizarBlocoHtml(b, {}, criarDocumento({ titulo: 'T' }));
  assert.match(html, /font-size:12pt/);
  assert.match(html, /line-through/);
});

test('Formato numérico pt-BR: leitura, casas decimais, moeda e porcentagem', () => {
  assert.equal(lerNumeroPtBr('R$ 1.234,56'), 1234.56);
  assert.equal(lerNumeroPtBr('12,5%'), 12.5);
  assert.equal(lerNumeroPtBr('1.234'), 1234);
  assert.equal(lerNumeroPtBr('Amostra A'), null);
  assert.equal(ajustarCasasDecimais('12,5', 1), '12,50');
  assert.equal(ajustarCasasDecimais('12,50', -1), '12,5');
  assert.equal(ajustarCasasDecimais('7', 1), '7,0');
  assert.equal(ajustarCasasDecimais('7', -1), '7', 'não vai abaixo de 0 casas');
  assert.equal(ajustarCasasDecimais('1.234,5', 1), '1.234,50');
  assert.equal(ajustarCasasDecimais('15,2%', 1), '15,20%');
  assert.equal(ajustarCasasDecimais('texto', 1), 'texto');
  assert.equal(formatarNumeroPtBr('1234,5', { formato: 'moeda' }), 'R$ 1.234,50');
  assert.equal(formatarNumeroPtBr('12', { formato: 'porcentagem' }), '12%');
  assert.equal(formatarNumeroPtBr('R$ 1.234,50', { formato: 'automatico' }), '1234,5');
  assert.equal(formatarNumeroPtBr('abc', { formato: 'moeda' }), 'abc');
});

test('Sanitização rejeita fonte, tamanho e rotação inválidos nas camadas', () => {
  const e = sanitizarEstiloTabela({ camadas: { tabela: { fonte: 'comic', tamanho_pt: 900, rotacao: 'diagonal', wrap: 'x', cor_texto: 'red', negrito: 'sim' } } });
  assert.deepEqual(e.camadas.tabela, { h: 'esquerda', v: 'topo' });
  const ok = sanitizarEstiloTabela({ camadas: { tabela: { fonte: 'arial', tamanho_pt: 11.3, rotacao: 'baixo' } } });
  assert.equal(ok.camadas.tabela.fonte, 'arial'); assert.equal(ok.camadas.tabela.tamanho_pt, 11.5); assert.equal(ok.camadas.tabela.rotacao, 'baixo');
});

test('"Linha de borda" funciona em todas as molduras (ligada, desligada e indefinida)', () => {
  const temLinha = (css) => ['border', 'borderLeft', 'borderTop', 'borderBottom'].some(k => css[k] && css[k] !== 'none');
  const tipos = ['limpo', 'linha_esquerda', 'linhas_topo_base', 'cartao_suave', 'caixa_borda', 'moldura_tecnica', 'personalizado'];
  for (const moldura_tipo of tipos) {
    assert.equal(temLinha(gerarCssMolduraBloco({ moldura_tipo, borda_ativa: false })), false, `${moldura_tipo}: desligada não desenha`);
    assert.equal(temLinha(gerarCssMolduraBloco({ moldura_tipo, borda_ativa: true })), true, `${moldura_tipo}: ligada desenha`);
    // o checkbox do modal e o CSS concordam também quando o valor está indefinido
    const b = { moldura_tipo };
    assert.equal(temLinha(gerarCssMolduraBloco(b)), bordaAtivaEfetiva(b), `${moldura_tipo}: indefinida coerente com o checkbox`);
  }
  assert.equal(bordaAtivaEfetiva({ moldura_tipo: 'limpo' }), false);
  assert.equal(bordaAtivaEfetiva({ moldura_tipo: 'caixa_borda' }), true);
});

test('"Sem linha": o preset remove só a linha das arestas que atinge, na tabela inteira e na seleção', () => {
  const semLinha = { largura_pt: 1, estilo: 'nenhuma', cor: '#000000' };
  const b = novaTabela();
  const dim = dimensoesTabela(b);
  aplicarPresetBorda(b, 'todas', null, pincel);
  aplicarPresetBorda(b, 'horizontais_internas', null, semLinha);
  const c = resolverCelula(obterEstiloTabela(b), dim, 2, 1);
  assert.equal(c.bordas.t, null, 'horizontais internas removidas');
  assert.equal(c.bordas.l.cor, '#FF0000', 'verticais continuam');

  const p = novaTabela();
  aplicarPresetBorda(p, 'todas', null, pincel);
  aplicarPresetBorda(p, 'topo', { r0: 2, c0: 1, r1: 2, c1: 1 }, semLinha);
  const alvo = resolverCelula(obterEstiloTabela(p), dim, 2, 1);
  assert.equal(alvo.bordas.t, null, 'topo da célula selecionada sem linha');
  assert.equal(alvo.bordas.b.cor, '#FF0000', 'as outras arestas ficam');
  assert.equal(resolverCelula(obterEstiloTabela(p), dim, 1, 1).bordas.b, null, 'a aresta compartilhada some também na célula de cima');
});

test('Largura personalizada por coluna (proporcional, arraste entre vizinhas, igualar e sincronizar)', () => {
  const b = novaTabela({ larguras_relativas: [0.4, 0.3, 0.3] });
  assert.deepEqual(obterLargurasColunas(b), [40, 30, 30]);

  // Ajuste proporcional no painel: coluna 0 vai para 60%, colunas 1 e 2 ficam com 20% cada
  const aposPainel = ajustarLarguraColuna(b, 0, 60);
  assert.equal(Math.round(aposPainel[0]), 60);
  assert.equal(Math.round(aposPainel[1]), 20);
  assert.equal(Math.round(aposPainel[2]), 20);
  assert.ok(Math.abs(aposPainel.reduce((a, x) => a + x, 0) - 100) < 0.05);

  // Arraste na divisória entre col 0 e col 1: só mexe nas duas, col 2 permanece 20%
  const aposArraste = ajustarLarguraColuna(b, 0, 50, { vizinha: 1 });
  assert.equal(Math.round(aposArraste[0]), 50);
  assert.equal(Math.round(aposArraste[1]), 30);
  assert.equal(Math.round(aposArraste[2]), 20);

  // Adicionar 4ª coluna mantém soma = 100%
  b.colunas.push('D');
  const apos4 = sincronizarLargurasComColunas(b, 4);
  assert.equal(apos4.length, 4);
  assert.ok(Math.abs(apos4.reduce((a, x) => a + x, 0) - 100) < 0.05);

  // Igualar colunas volta para 25% cada
  const iguais = igualarLargurasColunas(b);
  assert.deepEqual(iguais, [25, 25, 25, 25]);

  // Quadro largo (25 colunas = 1 atividade + 24 meses): permite ampliar a 1ª coluna e manter as 24 uniformes
  const cron = criarNovoBloco('quadro', {
    colunas: ['Atividade', ...Array.from({ length: 24 }, (_, i) => String(i + 1))],
    linhas: [['Etapa 1', ...Array(24).fill('')]]
  });
  assert.ok(larguraMinimaColunaPct(25) < 2.5, 'mínimo dinâmico para 25 colunas permite colunas estreitas');
  const aposCron = ajustarLarguraColuna(cron, 0, 28);
  assert.equal(Math.round(aposCron[0]), 28, '1ª coluna amplia para 28% mesmo com 25 colunas');
  assert.ok(Math.abs(aposCron.reduce((a, x) => a + x, 0) - 100) < 0.1);
  const dest = destacarPrimeiraColuna(cron, 28);
  assert.equal(dest[0], 28);
  assert.equal(dest[1], 3, '24 colunas restantes ficam uniformes em 3% cada');
});

test('Tabela/Quadro alto com alturas reais medidas por linha quebra entre páginas sem estourar a folha', () => {
  const doc = criarDocumento({ titulo: 'Tabela longa' });
  const sec = doc.secoes.find(s => s.mestraId !== 'capa');
  const mestra = doc.mestras.find(m => m.id === sec.mestraId);
  mestra.orientacao = 'paisagem'; // altura útil ~450pt
  const tab = criarNovoBloco('quadro', {
    colunas: ['Etapa', 'M1', 'M2', 'M3'],
    linhas: Array.from({ length: 6 }, (_, i) => [`Linha longa ${i + 1}`, 'x', 'y', 'z'])
  });
  sec.blocos = [tab];
  // Cada linha tem 110pt reais (6 × 110 = 660pt > altura útil da folha paisagem)
  definirAlturasLinhasTabela(tab, { cab: 30, linhas: [110, 110, 110, 110, 110, 110] });
  repaginarDocumento(doc);
  const pags = doc.paginas.filter(p => p.secaoId === sec.id);
  assert.ok(pags.length >= 2, `quadro de 660pt em folha paisagem deve quebrar em 2+ páginas (deu ${pags.length})`);
  const totalLinhas = pags.reduce((s, p) => s + p.blocos.reduce((a, b) => a + (b.linhas?.length || 0), 0), 0);
  assert.equal(totalLinhas, 6, 'todas as 6 linhas devem ser preservadas sem perda');
});

test('Continuação de tabela/quadro dividido preserva cores e alinhamento das células pelo índice global da linha', () => {
  const doc = criarDocumento({ titulo: 'Cronograma dividido' });
  const sec = doc.secoes.find(s => s.mestraId !== 'capa');
  const mestra = doc.mestras.find(m => m.id === sec.mestraId);
  mestra.orientacao = 'paisagem';
  const tab = criarNovoBloco('quadro', {
    colunas: ['Atividade', 'M1', 'M2', 'M3'],
    linhas: [
      ['Revisão sistemática', '', '', ''],
      ['Etapa 2', '', '', ''],
      ['Etapa 3', '', '', ''],
      ['Etapa 4', '', '', ''],
      ['Revisão final', '', '', ''],
      ['Defesa', '', '', '★']
    ]
  });
  // Linha 1 (Revisão sistemática): azul na col 1; Linha 5 (Revisão final): amarelo na col 2; Linha 6 (Defesa): amarelo + centro na col 3
  aplicarCamadaSelecao(tab, { r0: 1, c0: 1, r1: 1, c1: 1 }, { fundo: '#DBEAFE' });
  aplicarCamadaSelecao(tab, { r0: 5, c0: 2, r1: 5, c1: 2 }, { fundo: '#FEF3C7' });
  aplicarCamadaSelecao(tab, { r0: 6, c0: 3, r1: 6, c1: 3 }, { fundo: '#FEF3C7', h: 'centro' });
  sec.blocos = [tab];
  definirAlturasLinhasTabela(tab, { cab: 30, linhas: [110, 110, 110, 110, 110, 110] });
  repaginarDocumento(doc);

  const pags = doc.paginas.filter(p => p.secaoId === sec.id);
  assert.ok(pags.length >= 2);
  const fragUlt = pags[pags.length - 1].blocos.find(b => b.tipo === 'quadro');
  const htmlUlt = renderizarBlocoHtml(fragUlt, doc, {});
  assert.ok(!htmlUlt.includes('#DBEAFE'), 'continuação não pode herdar a cor azul da 1ª linha da página anterior');
  assert.ok(htmlUlt.includes('#FEF3C7'), 'continuação deve preservar o amarelo das linhas finais');
  assert.ok(htmlUlt.includes('text-align:center'), 'estrela da Defesa deve manter centralização na continuação');
});
