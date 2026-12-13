// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Gerador Nativo de Documentos DOCX (Office Open XML - ECMA-376).
 * Totalmente compatível com Microsoft Word e Google Docs com suporte a Seções e Mestras.
 */

import { normalizarAvancado, aplicarPalavrasIniciais, separarPrimeiraLetra } from './athenes_estilo_avancado.js';
import { ajusteDeFragmento, aplicarEstilosDeTrecho } from './athenes_estilo_exclusivo.js';
import { ZipBuilder } from './zip_builder.js';
import { MM_PARA_DXA, dimensoesPapelMm } from './athenes_grid.js';
import { docxDivisor, docxEspaco } from './athenes_divisor.js';
import { corLinksDoDoc } from './athenes_cor_links.js';
import { formatarReferenciaCompleta } from './athenes_bibliografia.js';
import { estiloDaBibliografia, ordenarReferencias } from './athenes_bibliografia_estilos.js';
import { ancoraDaReferencia, nomeMarcadorWord, referenciaDoBlocoCitacao } from './athenes_citacao.js';
import { mapaMarcadores, chaveMarcador, configListaDoBloco, segmentosDeLista, itensDoBlocoComMarcador } from './athenes_marcadores.js';
import { origemDoFragmento, fragmentosAnteriores } from './athenes_fragmentos.js';
import { latexParaTexto } from './athenes_formula.js';
import { gerarSumarioDinamico, modeloDaPagina, obterTituloCompletoComNumeracao, recalcularNumeracaoAutomatica } from './athenes_documento.js';
import { colunasDoFluxoContinuo, espacoEntreColunasMm, atravessaColunas } from './athenes_fluxo_continuo.js';
import { documentoComSugestoesResolvidas } from './athenes_diff.js';
import { resolverAreasPagina, normalizarNumeracao, normalizarArea, estiloEfetivoNumeracao } from './athenes_paginacao.js';
import { FONTES_SISTEMA } from './athenes_estilos.js';
import { descreverFigura } from './athenes_figura_layout.js';
import { resolverItemCodigo, svgComDimensoes, textoAlternativoItem } from './athenes_figura_codigo.js';
import { obterConfigNotas, obterNota, sanitizarHtmlNota, idsNotasDoBloco } from './athenes_notas_rodape.js';
import { nomeFonteDocx } from './athenes_tabela_estilo.js';
import { calcularNumeracaoSecoes, extrairItensSumario, configEfetivaSumario, removerNumeroManual, aplicarTransformacao, nivelDe, NIVEL_MAX } from './athenes_sumario.js';
import { obterEstiloTabela, dimensoesTabela, resolverCelula, celulaParaDocx, PADDINGS_CELULA } from './athenes_tabela_estilo.js';

/** Tabela/quadro OOXML com bordas por célula, sombreamento, alinhamento e zebra do estilo declarativo. */
function gerarTabelaDocxEstilizada(b) {
  const estilo = obterEstiloTabela(b);
  const dim = dimensoesTabela(b);
  const cols = b.colunas || [];
  const larg = Array.isArray(b.larguras_relativas) && b.larguras_relativas.length === cols.length ? b.larguras_relativas : null;
  const somaLarg = larg ? (larg.reduce((x, y) => x + Number(y), 0) || 1) : 1;
  const totalDxa = 9000;
  const gridColsXml = cols.map((_, i) => `<w:gridCol w:w="${larg ? Math.round(totalDxa * Number(larg[i]) / somaLarg) : Math.round(totalDxa / (cols.length || 1))}"/>`).join('');
  const padDxa = Math.round((PADDINGS_CELULA[estilo.padding] ?? 4) * 20);

  const celula = (texto, r, c, ehCab) => {
    const res = resolverCelula(estilo, dim, r, c);
    const { tcPr, jc, rPr } = celulaParaDocx(res);
    return `<w:tc>${tcPr}<w:p><w:pPr><w:jc w:val="${jc}"/><w:spacing w:after="0"/></w:pPr><w:r><w:rPr>${rPr}</w:rPr><w:t xml:space="preserve">${escaparXml(texto)}</w:t></w:r></w:p></w:tc>`;
  };

  let rows = '';
  const temCab = b.com_cabecalho !== false;
  if (temCab && cols.length) {
    rows += `<w:tr><w:trPr><w:tblHeader/></w:trPr>${cols.map((c, i) => celula(c, 0, i, true)).join('')}</w:tr>`;
  }
  (b.linhas || []).forEach((lin, ri) => {
    rows += `<w:tr><w:trPr><w:cantSplit/></w:trPr>${(Array.isArray(lin) ? lin : []).map((v, ci) => celula(limparHtmlParaTexto(v), ri + (temCab ? 1 : 0), ci, false)).join('')}</w:tr>`;
  });

  return `<w:tbl>
          <w:tblPr>
            <w:tblW w:w="${totalDxa}" w:type="dxa"/>
            <w:jc w:val="center"/>
            <w:tblLayout w:type="fixed"/>
            <w:tblCellMar><w:top w:w="${padDxa}" w:type="dxa"/><w:left w:w="${padDxa * 2}" w:type="dxa"/><w:bottom w:w="${padDxa}" w:type="dxa"/><w:right w:w="${padDxa * 2}" w:type="dxa"/></w:tblCellMar>
          </w:tblPr>
          <w:tblGrid>${gridColsXml}</w:tblGrid>
          ${rows}
        </w:tbl>`;
}

function escaparXml(texto) {
  if (texto === undefined || texto === null) return '';
  return String(texto)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function limparHtmlParaTexto(html) {
  if (!html) return '';
  return String(html)
    .replace(/<br\s*[\/]?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .trim();
}

/**
 * Converte HTML simples em runs OpenXML <w:r>
 */
// Contexto da exportação em curso: notas de rodapé do Word (id sequencial por ordem de referência) e cabeçalho/rodapé
let ctxDocx = null;

function idFootnoteWord(idNota) {
  if (!ctxDocx) return null;
  if (!ctxDocx.notas.has(idNota)) ctxDocx.notas.set(idNota, ctxDocx.notas.size + 1);
  return ctxDocx.notas.get(idNota);
}

/** Propriedades do marcador de nota no Word: fonte, cor, negrito e sobrescrito (o número em si é do Word). */
function rPrMarcadorNota(m = {}) {
  const f = m.fonte ? (FONTES_SISTEMA[m.fonte]?.familia || '').split(',')[0].replace(/["']/g, '').trim() : '';
  return `${f ? `<w:rFonts w:ascii="${f}" w:hAnsi="${f}"/>` : ''}${m.negrito ? '<w:b/>' : ''}${m.cor ? `<w:color w:val="${m.cor.replace('#', '').slice(0, 6)}"/>` : ''}${m.sobrescrito === false ? '' : '<w:vertAlign w:val="superscript"/>'}`;
}

// cor dos links do documento exportado (definida no começo de cada exportação; '' = sem destaque)
let corLinksExportacao = '';
function pintarRunLink(run) {
  if (!corLinksExportacao || !run.startsWith('<w:r>')) return run;
  const cor = `<w:color w:val="${corLinksExportacao.slice(1)}"/>`;
  if (run.includes('<w:rPr>')) return run.replace(/<w:color [^>]*\/>/, '').replace('<w:rPr>', `<w:rPr>${cor}`);
  return run.replace('<w:r>', `<w:r><w:rPr>${cor}</w:rPr>`);
}

function htmlParaRunsDocx(htmlTexto, estiloPadrao = {}) {
  const runs = [];
  if (!htmlTexto) return runs;
  let pulandoMarcador = false;

  const paragrafos = String(htmlTexto).split(/\r?\n|<br\s*[\/]?>/gi);

  for (let pIdx = 0; pIdx < paragrafos.length; pIdx++) {
    const trecho = paragrafos[pIdx];
    if (pIdx > 0) {
      runs.push('<w:r><w:br/></w:r>');
    }

    const tokens = trecho.split(/(<\/?(?:strong|b|em|i|u|span|small|sup|sub|a)[^>]*>)/gi);
    let negrito = Boolean(estiloPadrao.negrito);
    let italico = Boolean(estiloPadrao.italico);
    let sublinhado = Boolean(estiloPadrao.sublinhado);
    let subscrito = false;
    let sobrescrito = false;
    let destaque = null; // <span class="ath-pi" style="..."> de palavras iniciais
    const pilhaFmtSpan = []; // <span class="ath-fmt-span" data-fmt="negrito|italico|sublinhado">
    let inicioLink = -1; // <a class="ath-citacao-link">: link interno (#ref) ou externo (DOI/URL)
    let alvoLink = '';
    let tipoLink = '';

    for (const token of tokens) {
      if (!token) continue;
      const lower = token.toLowerCase();
      if (lower.startsWith('<sup') && lower.includes('ath-nota-ref')) {
        // marcador de nota de rodapé → referência nativa do Word (o Word numera e posiciona a nota na página)
        const idNota = /data-nota="([\w-]+)"/.exec(token)?.[1];
        const idWord = idNota ? idFootnoteWord(idNota) : null;
        if (idWord) runs.push(`<w:r><w:rPr>${rPrMarcadorNota(obterConfigNotas(ctxDocx?.documento || {}).marcador_texto)}</w:rPr><w:footnoteReference w:id="${idWord}"/></w:r>`);
        pulandoMarcador = true;
      } else if (lower.startsWith('<sup')) {
        sobrescrito = true;
      } else if (lower.startsWith('</sup')) {
        if (pulandoMarcador) pulandoMarcador = false;
        else sobrescrito = false;
      } else if (lower.startsWith('<sub')) {
        subscrito = true;
      } else if (lower.startsWith('</sub')) {
        subscrito = false;
      } else if (pulandoMarcador) {
        // texto visível do marcador (substituído pelo número nativo do Word)
      } else if (lower.startsWith('<strong') || lower.startsWith('<b')) {
        negrito = true;
      } else if (lower.startsWith('</strong') || lower.startsWith('</b')) {
        negrito = false;
      } else if (lower.startsWith('<em') || lower.startsWith('<i')) {
        italico = true;
      } else if (lower.startsWith('</em') || lower.startsWith('</i')) {
        italico = false;
      } else if (lower.startsWith('<a ') && lower.includes('ath-citacao-link')) {
        const hrefBruto = (/href="([^"]+)"/i.exec(token)?.[1] || '').replace(/&amp;/g, '&').trim();
        if (hrefBruto.startsWith('#') && hrefBruto.length > 1) {
          alvoLink = hrefBruto.slice(1);
          tipoLink = 'ancora';
          inicioLink = runs.length;
        } else if (/^https?:\/\/[^\s<>"]+$/i.test(hrefBruto) && ctxDocx?.linksExternos) {
          let rId = ctxDocx.mapaLinksExternos.get(hrefBruto);
          if (!rId) {
            rId = `rIdLink${ctxDocx.linksExternos.length + 1}`;
            ctxDocx.mapaLinksExternos.set(hrefBruto, rId);
            ctxDocx.linksExternos.push({ id: rId, url: hrefBruto });
          }
          alvoLink = rId;
          tipoLink = 'externo';
          inicioLink = runs.length;
        } else {
          alvoLink = '';
          tipoLink = '';
          inicioLink = -1;
        }
      } else if (lower.startsWith('</a')) {
        if (inicioLink >= 0 && runs.length > inicioLink) {
          const dentro = runs.splice(inicioLink).map(r => pintarRunLink(r));
          const attrAlvo = tipoLink === 'externo'
            ? `r:id="${alvoLink}"`
            : `w:anchor="${nomeMarcadorWord(alvoLink)}"`;
          runs.push(`<w:hyperlink ${attrAlvo} w:history="1">${dentro.join('')}</w:hyperlink>`);
        }
        inicioLink = -1;
        tipoLink = '';
      } else if (lower.startsWith('<span') && lower.includes('ath-fmt-span')) {
        const fmt = /data-fmt=["'](negrito|italico|sublinhado)["']/i.exec(token)?.[1]?.toLowerCase() || '';
        pilhaFmtSpan.push(fmt);
      } else if (lower.startsWith('<span class="ath-pi"') || lower.startsWith('<span class="ath-estilo-span"')) {
        const css = /style="([^"]*)"/.exec(token)?.[1] || '';
        destaque = {
          negrito: /font-weight:\s*([6-9]00)/.test(css), italico: /font-style:\s*italic/.test(css),
          caixaAlta: /text-transform:\s*uppercase/.test(css), versalete: /font-variant:\s*small-caps/.test(css), cor: /(?:^|;)\s*color:\s*#([0-9a-fA-F]{6})/.exec(css)?.[1] || ''
        };
      } else if (lower.startsWith('</span')) {
        if (pilhaFmtSpan.length) pilhaFmtSpan.pop();
        else if (destaque) destaque = null;
      } else if (lower.startsWith('<u')) {
        sublinhado = true;
      } else if (lower.startsWith('</u')) {
        sublinhado = false;
      } else if (token.startsWith('<')) {
        // outras tags
      } else {
        const textoLimpo = escaparXml(token);
        if (textoLimpo) {
          const rPr = [];
          if (estiloPadrao.fonte) rPr.push(`<w:rFonts w:ascii="${estiloPadrao.fonte}" w:hAnsi="${estiloPadrao.fonte}"/>`);
          if (estiloPadrao.tamanhoPt) rPr.push(`<w:sz w:val="${Math.round(estiloPadrao.tamanhoPt * 2)}"/>`);
          if (estiloPadrao.cor) rPr.push(`<w:color w:val="${estiloPadrao.cor.replace('#', '')}"/>`);
          if (negrito || destaque?.negrito || pilhaFmtSpan.includes('negrito')) rPr.push('<w:b/>');
          if (italico || destaque?.italico || pilhaFmtSpan.includes('italico')) rPr.push('<w:i/>');
          if (destaque?.caixaAlta) rPr.push('<w:caps/>');
          if (destaque?.versalete && !destaque?.caixaAlta) rPr.push('<w:smallCaps/>');
          if (destaque?.cor) rPr.push(`<w:color w:val="${destaque.cor}"/>`);
          if (sublinhado || pilhaFmtSpan.includes('sublinhado')) rPr.push('<w:u w:val="single"/>');
          if (sobrescrito) rPr.push('<w:vertAlign w:val="superscript"/>');
          else if (subscrito) rPr.push('<w:vertAlign w:val="subscript"/>');

          runs.push(`<w:r>${rPr.length ? `<w:rPr>${rPr.join('')}</w:rPr>` : ''}<w:t xml:space="preserve">${textoLimpo}</w:t></w:r>`);
        }
      }
    }
  }

  return runs;
}

function dataUrlParaBytes(dataUrl) {
  const match = dataUrl.match(/^data:image\/([a-zA-Z]+);base64,(.+)$/);
  if (!match) return null;
  const tipoExt = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
  const base64Str = match[2];

  if (typeof Buffer !== 'undefined') {
    return { bytes: Buffer.from(base64Str, 'base64'), ext: tipoExt };
  }
  const binStr = atob(base64Str);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) {
    bytes[i] = binStr.charCodeAt(i);
  }
  return { bytes, ext: tipoExt };
}

/**
 * Monta as propriedades de seção OpenXML (<w:sectPr>) para uma mestra
 */
const FMT_PGNUM = { arabico: 'decimal', romano_mai: 'upperRoman', romano_min: 'lowerRoman', alfa_mai: 'upperLetter', alfa_min: 'lowerLetter' };
const FMT_NOTA = { numerico: 'decimal', alfabetico: 'lowerLetter', simbolos: 'chicago' };
const REINICIO_NOTA = { documento: 'continuous', secao: 'eachSect', pagina: 'eachPage' };
const NS_R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

/**
 * `opcoes.cols`: nº de colunas desta parte da seção (fluxo contínuo: 1 na faixa de uma figura que corta as colunas).
 * `opcoes.continua`: a parte começa na mesma página da anterior (quebra de seção contínua); o Word equilibra as
 * colunas da parte que termina numa quebra contínua, como o CSS faz antes de uma figura larga.
 */
function gerarSectPrXml(mestra, ehUltima = false, sIdx = 0, opcoes = {}) {
  const m = mestra.margens_mm || mestra.margens || { t: 30, r: 20, b: 20, l: 30 };
  const topDxa = Math.round((m.t || 30) * MM_PARA_DXA);
  const rightDxa = Math.round((m.r || 20) * MM_PARA_DXA);
  const bottomDxa = Math.round((m.b || 20) * MM_PARA_DXA);
  const leftDxa = Math.round((m.l || 30) * MM_PARA_DXA);

  const paisagem = mestra.orientacao === 'paisagem';
  const papel = dimensoesPapelMm(mestra.formato, mestra.orientacao, mestra.dimensoes_personalizadas);
  const widthDxa = Math.round(papel.largura_mm * MM_PARA_DXA);
  const heightDxa = Math.round(papel.altura_mm * MM_PARA_DXA);
  const orient = paisagem ? 'landscape' : 'portrait';
  const cols = Math.max(1, opcoes.cols ?? (mestra.colunas || (mestra.grade?.colunas || 1)));
  const espacoColsDxa = mestra.grade?.gap_mm !== undefined ? Math.round(espacoEntreColunasMm(mestra) * MM_PARA_DXA) : 720;
  const doc = ctxDocx?.documento;
  const hf = ctxDocx?.hfs?.get(mestra.id);

  // cada seção declara o cabeçalho/rodapé da PRÓPRIA mestra (sem declarar, o Word herdaria os da seção anterior)
  const refs = [];
  if (hf) {
    for (const tipo of ['default', 'even', 'first']) {
      if (tipo === 'first' && !hf.titlePg) continue;
      refs.push(`<w:headerReference w:type="${tipo}" r:id="${hf.ids.header[tipo]}" ${NS_R}/>`);
      refs.push(`<w:footerReference w:type="${tipo}" r:id="${hf.ids.footer[tipo]}" ${NS_R}/>`);
    }
  }

  // Notas: marcador e reinício (a numeração em si é feita pelo Word)
  const cfgNotas = obterConfigNotas(doc || {});
  const footnotePr = `<w:footnotePr><w:numFmt w:val="${FMT_NOTA[cfgNotas.marcador]}"/><w:numRestart w:val="${REINICIO_NOTA[cfgNotas.reiniciar]}"/></w:footnotePr>`;

  // Numeração de páginas: estilo (romano/letras) e reinício na seção
  const num = normalizarNumeracao(doc || {}, mestra);
  const fmt = FMT_PGNUM[estiloEfetivoNumeracao(num)] || 'decimal';
  const reinicia = !opcoes.continua && (num.legado ? (sIdx === 0 && num.iniciar_em > 1) : (sIdx === 0 ? num.iniciar_em !== 1 : num.continuar === false));
  const pgNumType = `<w:pgNumType w:fmt="${fmt}"${reinicia ? ` w:start="${num.iniciar_em}"` : ''}/>`;

  // Distâncias do cabeçalho/rodapé à borda da folha
  const cab = normalizarArea(mestra.cabecalho);
  const rod = normalizarArea(mestra.rodape);
  const hdrDxa = Math.round(cab.distancia_borda_mm * MM_PARA_DXA);
  const ftrDxa = Math.round(rod.distancia_borda_mm * MM_PARA_DXA);

  return `<w:sectPr>
    ${refs.join('\n    ')}
    ${footnotePr}
    ${opcoes.continua ? '<w:type w:val="continuous"/>' : ''}
    <w:pgSz w:w="${widthDxa}" w:h="${heightDxa}" w:orient="${orient}"/>
    <w:pgMar w:top="${topDxa}" w:right="${rightDxa}" w:bottom="${bottomDxa}" w:left="${leftDxa}" w:header="${hdrDxa}" w:footer="${ftrDxa}"/>
    ${pgNumType}
    <w:cols w:num="${cols}" w:space="${espacoColsDxa}"${cols > 1 ? ' w:equalWidth="1"' : ''}/>
    ${hf?.titlePg && !opcoes.continua ? '<w:titlePg/>' : ''}
  </w:sectPr>`;
}

/**
 * Cabeçalho/rodapé do Word a partir da mestra de corpo (um conjunto para o documento): 3 zonas por tabulação,
 * campos PAGE/NUMPAGES com formato (romano/letras), linha divisória e variantes de primeira página e pares.
 */
const NS_HF = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const EMU_MM = 36000;

function bytesDeDataUrl(url) {
  const m = /^data:image\/(png|jpe?g);base64,([A-Za-z0-9+/=\s]+)$/.exec(url || '');
  if (!m) return null;
  const bin = atob(m[2].replace(/\s+/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { bytes, ext: m[1] === 'png' ? 'png' : 'jpg' };
}

/**
 * Cabeçalho/rodapé do Word de UMA mestra: 3 zonas por tabulação (uma linha por quebra de linha das zonas),
 * campos PAGE/NUMPAGES com formato (romano/letras), linha divisória, variantes de primeira página e pares,
 * e as imagens da mestra (faixa da capa, logos) ancoradas na página, atrás ou na frente do texto.
 * `ctx.partes` recebe os arquivos (header/footer/mídia); devolve os ids de relação para o sectPr.
 */
function construirHfDaMestra(documento, mestra, ctx) {
  const m = mestra.margens_mm || { l: 30, r: 20 };
  const papel = dimensoesPapelMm(mestra.formato, mestra.orientacao, mestra.dimensoes_personalizadas);
  const larguraDxa = Math.round((papel.largura_mm - (m.l || 0) - (m.r || 0)) * MM_PARA_DXA);
  const secaoId = (documento.secoes || []).find(sec => sec.mestraId === mestra.id)?.id;
  const numeracao = normalizarNumeracao(documento, mestra);
  const estilo = estiloEfetivoNumeracao(numeracao);
  const sw = { arabico: '', romano_mai: ' \\* ROMAN', romano_min: ' \\* roman', alfa_mai: ' \\* ALPHABETIC', alfa_min: ' \\* alphabetic' }[estilo] || '';
  const PAG = '§§PAG§§';
  const TOT = '§§TOT§§';

  const runTexto = (txt, rPr) => (txt ? `<w:r>${rPr}<w:t xml:space="preserve">${escaparXml(txt)}</w:t></w:r>` : '');
  const zonaXml = (txt, rPr) => txt.split(/(§§PAG§§|§§TOT§§)/).map(parte => {
    if (parte === PAG) return `<w:fldSimple w:instr="PAGE${sw}"><w:r>${rPr}<w:t>1</w:t></w:r></w:fldSimple>`;
    if (parte === TOT) return `<w:fldSimple w:instr="NUMPAGES"><w:r>${rPr}<w:t>1</w:t></w:r></w:fldSimple>`;
    return runTexto(parte, rPr);
  }).join('');

  // imagens da mestra (data URL jpg/png): um arquivo de mídia por imagem, compartilhado pelas variantes
  const midias = [];
  for (const el of mestra.elementos_recorrentes || []) {
    if (el.tipo !== 'foto_capa' || el.oculto) continue;
    const img = bytesDeDataUrl(el.url);
    if (!img) continue;
    const nome = `hf${++ctx.contMidia}.${img.ext}`;
    ctx.midias.push({ nome, bytes: img.bytes });
    midias.push({ el, nome, rId: `rIdImg${midias.length + 1}` });
  }
  const ancoras = () => midias.map(({ el, rId }, i) => {
    // mesma regra do PDF: sangria = folha inteira; "respeitar recuo" = posição relativa às margens e largura útil da folha
    const respRecuo = !el.sangria && !!el.respeitar_recuo;
    const x = el.sangria ? 0 : (respRecuo ? (m.l || 0) + (el.x_mm || 0) : (el.x_mm || 0));
    const y = el.sangria ? 0 : (respRecuo ? (m.t || 0) + (el.y_mm || 0) : (el.y_mm || 0));
    const w = el.sangria ? papel.largura_mm : (respRecuo ? papel.largura_mm - (m.l || 0) - (m.r || 0) : (el.largura_mm || papel.largura_mm));
    const h = el.sangria ? papel.altura_mm : (el.altura_mm || 40);
    const E = (v) => Math.round(v * EMU_MM);
    return `<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${251650000 + i}" behindDoc="${el.camada === 'frente' ? 0 : 1}" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${E(x)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>${E(y)}</wp:posOffset></wp:positionV><wp:extent cx="${E(w)}" cy="${E(h)}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="${ctx.contMidia * 10 + i + 1}" name="Imagem ${i + 1}"/><wp:cNvGraphicFramePr/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="${rId}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${E(w)}" cy="${E(h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`;
  }).join('');

  const paragrafo = (area, tipo) => {
    const extra = tipo === 'cabecalho' ? ancoras() : '';
    if (!area) return `<w:p><w:pPr><w:spacing w:after="0"/></w:pPr>${extra}</w:p>`;
    const a = normalizarArea(mestra[tipo]);
    const fonte = nomeFonteDocx(a.fonte);
    const rPr = `<w:rPr>${fonte ? `<w:rFonts w:ascii="${fonte}" w:hAnsi="${fonte}" w:cs="${fonte}"/>` : ''}${a.peso >= 600 ? '<w:b/>' : ''}<w:color w:val="${a.cor.replace('#', '').toUpperCase().padEnd(6, '0').slice(0, 6)}"/><w:sz w:val="${Math.round(a.tamanho_pt * 2)}"/></w:rPr>`;
    const bordaXml = area.linha
      ? `<w:pBdr><w:${tipo === 'cabecalho' ? 'bottom' : 'top'} w:val="single" w:sz="${Math.max(2, Math.round(area.linha.espessura_pt * 8))}" w:space="1" w:color="${area.linha.cor.replace('#', '').toUpperCase().padEnd(6, '0').slice(0, 6)}"/></w:pBdr>`
      : '';
    // quebras de linha dentro das zonas viram parágrafos (a 1ª linha do cabeçalho e do rodapé no topo do bloco)
    const linhasDe = (z) => String(z || '').split('\n');
    const n = Math.max(1, ...['esquerda', 'centro', 'direita'].map(k => linhasDe(area.zonas[k]).length));
    let out = '';
    for (let i = 0; i < n; i++) {
      const z = (k) => linhasDe(area.zonas[k])[i] || '';
      const borda = (tipo === 'cabecalho' ? i === n - 1 : i === 0) ? bordaXml : '';
      out += `<w:p><w:pPr><w:pStyle w:val="${tipo === 'cabecalho' ? 'Header' : 'Footer'}"/>${borda}<w:tabs><w:tab w:val="clear" w:pos="4513"/><w:tab w:val="clear" w:pos="9026"/><w:tab w:val="center" w:pos="${Math.round(larguraDxa / 2)}"/><w:tab w:val="right" w:pos="${larguraDxa}"/></w:tabs><w:spacing w:after="0" w:line="${Math.round(a.entrelinha * 240)}" w:lineRule="auto"/></w:pPr>${zonaXml(z('esquerda'), rPr)}<w:r><w:tab/></w:r>${zonaXml(z('centro'), rPr)}<w:r><w:tab/></w:r>${zonaXml(z('direita'), rPr)}${i === 0 ? extra : ''}</w:p>`;
    }
    return out;
  };

  const montar = (numero, naSecao) => {
    const pag = { numero, numeroNaSecao: naSecao, secaoId };
    const r = resolverAreasPagina(documento, mestra, pag, numero, 1, { marcadores: { p: PAG, t: TOT } });
    return { cabecalho: paragrafo(r.cabecalho, 'cabecalho'), rodape: paragrafo(r.rodape, 'rodape') };
  };
  const padrao = montar(3, 2);   // página ímpar comum
  const par = montar(2, 2);      // página par comum
  const primeira = montar(1, 1); // primeira página da seção

  const titlePg = primeira.cabecalho !== padrao.cabecalho || primeira.rodape !== padrao.rodape;
  const evenAndOdd = par.cabecalho !== padrao.cabecalho || par.rodape !== padrao.rodape;
  const ids = { header: {}, footer: {} };
  const versoes = { default: padrao, even: par, first: primeira };
  for (const tipo of ['default', 'even', 'first']) {
    const k = ++ctx.contParte;
    const v = versoes[tipo];
    const rels = midias.map(x => `<Relationship Id="${x.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${x.nome}"/>`).join('');
    ids.header[tipo] = `rIdHdr${k}`;
    ids.footer[tipo] = `rIdFtr${k}`;
    ctx.partes.push({ tipo: 'header', nome: `header${k}.xml`, id: ids.header[tipo], rels, xml: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:hdr ${NS_HF}>${v.cabecalho || '<w:p/>'}</w:hdr>` });
    ctx.partes.push({ tipo: 'footer', nome: `footer${k}.xml`, id: ids.footer[tipo], rels: '', xml: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:ftr ${NS_HF}>${v.rodape || '<w:p/>'}</w:ftr>` });
  }
  return { titlePg, evenAndOdd, ids };
}

/** Largura/altura (px) de PNG/JPEG a partir do cabeçalho; null se não reconhecer. */
export function dimensoesImagem(bytes) {
  try {
    if (bytes[0] === 0x89 && bytes[1] === 0x50) {
      const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      return { w: dv.getUint32(16), h: dv.getUint32(20) };
    }
    if (bytes[0] === 0xFF && bytes[1] === 0xD8) {
      let i = 2;
      while (i < bytes.length) {
        if (bytes[i] !== 0xFF) { i++; continue; }
        const marc = bytes[i + 1];
        const len = (bytes[i + 2] << 8) | bytes[i + 3];
        if (marc >= 0xC0 && marc <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(marc)) return { h: (bytes[i + 5] << 8) | bytes[i + 6], w: (bytes[i + 7] << 8) | bytes[i + 8] };
        i += 2 + len;
      }
    }
  } catch { /* cabeçalho ilegível: usa proporção padrão */ }
  return null;
}

/** <w:drawing> inline (PNG/JPG principal; SVG opcional em extensão `asvg:svgBlip`, lido pelo Word 2016+). */
function desenhoInlineDocx({ id, relId, svgRelId, cx, cy, alt, moldura }) {
  const ln = moldura ? `<a:ln w="${moldura.w}"${moldura.dupla ? ' cmpd="dbl"' : ''}><a:solidFill><a:srgbClr val="${moldura.cor}"/></a:solidFill>${moldura.tracejada ? '<a:prstDash val="dash"/>' : ''}</a:ln>` : '';
  const ext = svgRelId ? `<a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="${svgRelId}"/></a:ext></a:extLst>` : '';
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Figura ${id}" descr="${escaparXml(alt || '')}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="Imagem ${id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="${relId}">${ext}</a:blip><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${ln}</pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
}

/**
 * Gera um pacote .docx binário completo pronto para download e edição
 * @param {object} documento
 * @param {{rasterizar?: (d:{tipo:'svg'|'html', svg?:string, html?:string, css?:string, escopo?:string, largura:number, altura:number, fundo?:string})
 *   => Promise<{bytes:Uint8Array, largura:number, altura:number}|null>}} [opcoes]
 *   `rasterizar` (só no navegador) converte figuras por código em PNG; o SVG vai junto como `svgBlip` (vetorial no Word 2016+).
 *   Sem ele, figuras por código saem como texto de reserva com a descrição (nunca quebram o arquivo).
 */
export async function exportarParaDocx(documento, opcoes = {}) {
  // Sugestões pendentes saem como "proposta aceita", sem marcações <ins>/<del> cruas no Word
  documento = documentoComSugestoesResolvidas(documento, 'aceitar');
  corLinksExportacao = corLinksDoDoc(documento);
  recalcularNumeracaoAutomatica(documento); // legendas com o separador escolhido
  const mestrasMapDoc = new Map((documento.mestras || documento.modelosPagina || []).map(m => [m.id, m]));
  const hfCtx = { partes: [], midias: [], contParte: 0, contMidia: 0 };
  const hfs = new Map();
  const idsMestrasUsadas = new Set((documento.secoes || []).map(sec => sec.mestraId));
  if (!idsMestrasUsadas.size) idsMestrasUsadas.add('corpo');
  for (const id of idsMestrasUsadas) {
    const mestraHf = mestrasMapDoc.get(id) || mestrasMapDoc.get('corpo') || [...mestrasMapDoc.values()][0];
    if (mestraHf && !hfs.has(mestraHf.id)) hfs.set(mestraHf.id, construirHfDaMestra(documento, mestraHf, hfCtx));
  }
  ctxDocx = { documento, notas: new Map(), hfs, evenAndOdd: [...hfs.values()].some(h => h.evenAndOdd), linksExternos: [], mapaLinksExternos: new Map() };
  const zip = new ZipBuilder();
  const imagens = [];
  let contadorImagens = 0;

  // 1. [Content_Types].xml
  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Default Extension="jpg" ContentType="image/jpeg"/>
  <Default Extension="jpeg" ContentType="image/jpeg"/>
  <Default Extension="svg" ContentType="image/svg+xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
  ${hfCtx.partes.map(pt => `<Override PartName="/word/${pt.nome}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${pt.tipo}+xml"/>`).join('\n  ')}
  <Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/>
  <Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
</Types>`;
  zip.add('[Content_Types].xml', contentTypesXml);

  // 2. _rels/.rels
  const packageRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;
  zip.add('_rels/.rels', packageRelsXml);

  // 3. word/settings.xml
  const settingsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:defaultTabStop w:val="720"/>
  ${ctxDocx.evenAndOdd ? '<w:evenAndOddHeaders/>' : ''}
  <w:characterSpacingControl w:val="doNotCompress"/>
  <w:compat>
    <w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/>
  </w:compat>
</w:settings>`;
  zip.add('word/settings.xml', settingsXml);

  // 4. word/styles.xml
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>
        <w:sz w:val="24"/>
        <w:szCs w:val="24"/>
        <w:lang w:val="pt-BR"/>
      </w:rPr>
    </w:rPrDefault>
    <w:pPrDefault>
      <w:pPr>
        <w:spacing w:line="360" w:lineRule="auto" w:after="0"/>
      </w:pPr>
    </w:pPrDefault>
  </w:docDefaults>

  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:qFormat/>
    <w:pPr>
      <w:ind w:firstLine="709"/>
      <w:jc w:val="both"/>
    </w:pPr>
  </w:style>

  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:basedOn w:val="Normal"/>
    <w:next w:val="Normal"/>
    <w:qFormat/>
    <w:pPr>
      <w:keepNext/>
      <w:spacing w:before="240" w:after="120"/>
      <w:ind w:firstLine="0"/>
    </w:pPr>
    <w:rPr>
      <w:b/>
      <w:caps/>
      <w:sz w:val="24"/>
    </w:rPr>
  </w:style>

  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
    <w:basedOn w:val="Normal"/>
    <w:next w:val="Normal"/>
    <w:qFormat/>
    <w:pPr>
      <w:keepNext/>
      <w:spacing w:before="200" w:after="100"/>
      <w:ind w:firstLine="0"/>
    </w:pPr>
    <w:rPr>
      <w:b/>
      <w:sz w:val="24"/>
    </w:rPr>
  </w:style>

  <w:style w:type="paragraph" w:styleId="Heading3">
    <w:name w:val="heading 3"/>
    <w:basedOn w:val="Normal"/>
    <w:next w:val="Normal"/>
    <w:qFormat/>
    <w:pPr>
      <w:keepNext/>
      <w:spacing w:before="160" w:after="80"/>
      <w:ind w:firstLine="0"/>
    </w:pPr>
    <w:rPr>
      <w:b/>
      <w:i/>
      <w:sz w:val="24"/>
    </w:rPr>
  </w:style>

  <w:style w:type="paragraph" w:styleId="CitacaoLonga">
    <w:name w:val="Citacao Longa"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr>
      <w:ind w:left="2268" w:firstLine="0"/>
      <w:spacing w:line="240" w:lineRule="auto" w:before="120" w:after="120"/>
      <w:jc w:val="both"/>
    </w:pPr>
    <w:rPr>
      <w:sz w:val="20"/>
    </w:rPr>
  </w:style>

  <w:style w:type="paragraph" w:styleId="Legenda">
    <w:name w:val="caption"/>
    <w:basedOn w:val="Normal"/>
    <w:qFormat/>
    <w:pPr>
      <w:spacing w:before="60" w:after="60"/>
      <w:ind w:firstLine="0"/>
      <w:jc w:val="center"/>
    </w:pPr>
    <w:rPr>
      <w:sz w:val="20"/>
    </w:rPr>
  </w:style>

  <w:style w:type="paragraph" w:styleId="Heading4">
    <w:name w:val="heading 4"/>
    <w:basedOn w:val="Normal"/>
    <w:next w:val="Normal"/>
    <w:qFormat/>
    <w:pPr>
      <w:keepNext/>
      <w:spacing w:before="140" w:after="60"/>
      <w:ind w:firstLine="0"/>
      <w:outlineLvl w:val="3"/>
    </w:pPr>
    <w:rPr>
      <w:b/>
      <w:sz w:val="24"/>
    </w:rPr>
  </w:style>

  <w:style w:type="paragraph" w:styleId="Heading5">
    <w:name w:val="heading 5"/>
    <w:basedOn w:val="Normal"/>
    <w:next w:val="Normal"/>
    <w:qFormat/>
    <w:pPr>
      <w:keepNext/>
      <w:spacing w:before="140" w:after="60"/>
      <w:ind w:firstLine="0"/>
      <w:outlineLvl w:val="4"/>
    </w:pPr>
    <w:rPr>
      <w:i/>
      <w:sz w:val="24"/>
    </w:rPr>
  </w:style>

  <w:style w:type="paragraph" w:styleId="Heading6">
    <w:name w:val="heading 6"/>
    <w:basedOn w:val="Normal"/>
    <w:next w:val="Normal"/>
    <w:qFormat/>
    <w:pPr>
      <w:keepNext/>
      <w:spacing w:before="140" w:after="60"/>
      <w:ind w:firstLine="0"/>
      <w:outlineLvl w:val="5"/>
    </w:pPr>
    <w:rPr>
      <w:b/>
      <w:sz w:val="22"/>
    </w:rPr>
  </w:style>

  <w:style w:type="paragraph" w:styleId="Heading7">
    <w:name w:val="heading 7"/>
    <w:basedOn w:val="Normal"/>
    <w:next w:val="Normal"/>
    <w:qFormat/>
    <w:pPr>
      <w:keepNext/>
      <w:spacing w:before="140" w:after="60"/>
      <w:ind w:firstLine="0"/>
      <w:outlineLvl w:val="6"/>
    </w:pPr>
    <w:rPr>
      <w:i/>
      <w:sz w:val="22"/>
    </w:rPr>
  </w:style>

  <w:style w:type="paragraph" w:styleId="Heading8">
    <w:name w:val="heading 8"/>
    <w:basedOn w:val="Normal"/>
    <w:next w:val="Normal"/>
    <w:qFormat/>
    <w:pPr>
      <w:keepNext/>
      <w:spacing w:before="140" w:after="60"/>
      <w:ind w:firstLine="0"/>
      <w:outlineLvl w:val="7"/>
    </w:pPr>
    <w:rPr>
      <w:b/>
      <w:sz w:val="22"/>
    </w:rPr>
  </w:style>

  <w:style w:type="paragraph" w:styleId="Heading9">
    <w:name w:val="heading 9"/>
    <w:basedOn w:val="Normal"/>
    <w:next w:val="Normal"/>
    <w:qFormat/>
    <w:pPr>
      <w:keepNext/>
      <w:spacing w:before="140" w:after="60"/>
      <w:ind w:firstLine="0"/>
      <w:outlineLvl w:val="8"/>
    </w:pPr>
    <w:rPr>
      <w:i/>
      <w:sz w:val="22"/>
    </w:rPr>
  </w:style>
</w:styles>`;
  zip.add('word/styles.xml', stylesXml);

  // 5. word/numbering.xml
  const numberingXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="0">
    <w:lvl w:ilvl="0">
      <w:start w:val="1"/>
      <w:numFmt w:val="bullet"/>
      <w:lvlText w:val="•"/>
      <w:lvlJc w:val="left"/>
      <w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr>
    </w:lvl>
  </w:abstractNum>
  <w:abstractNum w:abstractNumId="1">
    <w:lvl w:ilvl="0">
      <w:start w:val="1"/>
      <w:numFmt w:val="decimal"/>
      <w:lvlText w:val="%1."/>
      <w:lvlJc w:val="left"/>
      <w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr>
    </w:lvl>
  </w:abstractNum>
  <w:num w:numId="1">
    <w:abstractNumId w:val="0"/>
  </w:num>
  <w:num w:numId="2">
    <w:abstractNumId w:val="1"/>
  </w:num>
</w:numbering>`;
  zip.add('word/numbering.xml', numberingXml);

  // 6/7. cabeçalhos e rodapés por mestra (padrão, pares e primeira página) e suas imagens
  for (const pt of hfCtx.partes) {
    zip.add(`word/${pt.nome}`, pt.xml);
    if (pt.rels) zip.add(`word/_rels/${pt.nome}.rels`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${pt.rels}</Relationships>`);
  }
  for (const md of hfCtx.midias) zip.add(`word/media/${md.nome}`, md.bytes);

  // 9. word/document.xml - Geração estruturada por seções
  const bodyXmlParts = [];
  const secoes = Array.isArray(documento.secoes) && documento.secoes.length > 0
    ? documento.secoes
    : [{
        id: 'sec_raiz',
        nome: 'Conteúdo',
        mestraId: 'corpo',
        blocos: (documento.paginas || []).flatMap(p => p.blocos || [])
      }];

  const mestrasMap = new Map((documento.mestras || documento.modelosPagina || []).map(m => [m.id, m]));
  const prefixosSecoes = calcularNumeracaoSecoes(documento);
  const marcadores = mapaMarcadores(documento);
  const TWIP_MM = 56.7;
  /** Recuo suspenso do marcador (rótulo + tabulação) e a corrida de texto do rótulo, só no 1º fragmento do bloco. */
  const marcadorDocx = (b) => {
    const m = marcadores.get(chaveMarcador(b));
    if (!m) return null;
    const ind = Math.round((m.cfg.nivel - 1) * 6 * TWIP_MM), tab = Math.round(m.cfg.tabMm * TWIP_MM);
    return { left: ind + tab, hanging: tab, run: b._frag?.continuaDaAnterior ? '' : `<w:r>${rPrMarcador(m.cfg.cor)}<w:t xml:space="preserve">${escaparXml(m.rotulo)}</w:t></w:r><w:r><w:tab/></w:r>` };
  };
  /** Propriedades da corrida do rótulo: a cor do marcador, se o estilo tiver uma. */
  const rPrMarcador = (cor) => {
    if (!cor) return '';
    const h = cor.replace('#', '');
    return `<w:rPr><w:color w:val="${h.length === 3 ? h.split('').map(c => c + c).join('') : h}"/></w:rPr>`;
  };
  let contadorMarcadores = 0;

  for (let sIdx = 0; sIdx < secoes.length; sIdx++) {
    const sec = secoes[sIdx];
    const mestra = mestrasMap.get(sec.mestraId) || mestrasMap.get('corpo') || {
      formato: 'a4',
      orientacao: 'retrato',
      margens_mm: { t: 30, r: 20, b: 20, l: 30 },
      cabecalho: { ativo: true },
      rodape: { ativo: true }
    };

    const ehUltimaSecao = sIdx === secoes.length - 1;
    const blocosDaSecao = Array.isArray(sec.blocos) ? sec.blocos : [];
    // fluxo contínuo em colunas: cada figura/tabela que corta as colunas fica numa parte de 1 coluna entre
    // quebras de seção contínuas; o texto antes dela fica equilibrado nas colunas (o Word faz o equilíbrio)
    const nColsFluxo = colunasDoFluxoContinuo(mestra);
    let parteAtual = null; // 'colunas' | 'largura'
    let partesFechadas = 0;
    const colsDaParte = () => (parteAtual === 'largura' ? 1 : (nColsFluxo || undefined));

    for (const b of blocosDaSecao) {
      if (nColsFluxo && b.tipo !== 'quebra_pagina') {
        const parte = atravessaColunas(b) ? 'largura' : 'colunas';
        if (parteAtual && parte !== parteAtual) {
          bodyXmlParts.push(`<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr>${gerarSectPrXml(mestra, false, sIdx, { cols: colsDaParte(), continua: partesFechadas > 0 })}</w:pPr></w:p>`);
          partesFechadas++;
        }
        parteAtual = parte;
      }
      if (b.tipo === 'quebra_pagina') {
        const temConteudoDepois = blocos.slice(bIdx + 1).some(x => x && x.tipo !== 'quebra_pagina');
        if (temConteudoDepois) bodyXmlParts.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
        continue;
      }

      if (b.tipo === 'divisor') { bodyXmlParts.push(docxDivisor(b)); continue; }
      if (b.tipo === 'espaco') { bodyXmlParts.push(docxEspaco(b)); continue; }

      if (b.tipo === 'titulo') {
        const nivel = nivelDe(b);
        const estiloId = `Heading${nivel}`;
        const marcT = marcadores.get(chaveMarcador(b));
        const num = marcT?.cfg?.tipo === 'numero' ? null : prefixosSecoes.get(b.id);
        const textoTit = aplicarEstilosDeTrecho(b.texto, documento.estilos || []);
        const runs = htmlParaRunsDocx((num || marcT?.cfg?.tipo === 'numero') ? (removerNumeroManual(textoTit) || textoTit) : textoTit);
        const runsNum = num ? `<w:r><w:t xml:space="preserve">${escaparXml(num.prefixo)} </w:t></w:r>` : '';
        const mkT = marcadorDocx(b);
        const idMarca = ++contadorMarcadores;
        // marcador _Toc_<id>: destino dos links do sumário
        bodyXmlParts.push(`<w:p><w:pPr><w:pStyle w:val="${estiloId}"/><w:keepNext/>${mkT ? `<w:ind w:left="${mkT.left}" w:hanging="${mkT.hanging}"/>` : ''}</w:pPr><w:bookmarkStart w:id="${idMarca}" w:name="_Toc_${escaparXml(b.id)}"/>${mkT?.run || ''}${runsNum}${runs.join('')}<w:bookmarkEnd w:id="${idMarca}"/></w:p>`);
      } else if (b.tipo === 'subtitulo') {
        const runs = htmlParaRunsDocx(b.texto, { cor: '#64748B', tamanhoPt: 13 });
        bodyXmlParts.push(`<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="240"/></w:pPr>${runs.join('')}</w:p>`);
      } else if (b.tipo === 'paragrafo') {
        const estAv = (documento.estilos || []).find(e => e.id === b.estiloId);
        const av = normalizarAvancado(estAv?.avancado);
        const ehContinuacao = Boolean(b._frag?.continuaDaAnterior);
        let textoPar = aplicarEstilosDeTrecho(b.texto, documento.estilos || []); // trecho de estilo cadastrado: o realce vem do estilo atual
        let capitularXml = '';
        if (av?.capitular.ativa && !ehContinuacao) {
          const { letra, resto } = separarPrimeiraLetra(textoPar);
          if (letra) {
            const tam = Math.round((estAv.tamanho_pt || 12) * av.capitular.linhas * 1.25 * 2);
            capitularXml = `<w:p><w:pPr><w:framePr w:dropCap="drop" w:lines="${av.capitular.linhas}" w:wrap="around" w:vAnchor="text" w:hAnchor="text"/><w:spacing w:after="0" w:line="${Math.round(av.capitular.linhas * 240 * 1.1)}" w:lineRule="exact"/><w:textAlignment w:val="baseline"/></w:pPr><w:r><w:rPr><w:b w:val="${av.capitular.peso >= 600 ? 1 : 0}"/><w:color w:val="${av.capitular.cor.replace('#', '')}"/><w:position w:val="-${Math.round(tam * 0.18)}"/><w:sz w:val="${tam}"/></w:rPr><w:t>${escaparXml(letra.startsWith('&') ? letra.replace(/&amp;/g, '&') : letra)}</w:t></w:r></w:p>`;
            textoPar = resto;
          }
        }
        if (av?.palavras_iniciais.ativa && !ehContinuacao) textoPar = aplicarPalavrasIniciais(textoPar, estAv);
        const runs = htmlParaRunsDocx(textoPar);
        if (av?.ornamento_fim.ativo && !b._frag?.continuaNaProxima) {
          const o = av.ornamento_fim;
          runs.push(`<w:r><w:rPr><w:color w:val="${o.cor.replace('#', '')}"/><w:sz w:val="${Math.round((estAv.tamanho_pt || 12) * o.tamanho_em * 2)}"/></w:rPr><w:t xml:space="preserve"> ${escaparXml(o.glifo)}</w:t></w:r>`);
        }
        let decoXml = '';
        if (av?.barra_lateral.ativa) {
          const bl = av.barra_lateral, lado = bl.lado === 'direita' ? 'right' : 'left';
          const tracado = { solida: 'single', tracejada: 'dashed', pontilhada: 'dotted' }[bl.estilo];
          decoXml += `<w:pBdr><w:${lado} w:val="${tracado}" w:sz="${Math.min(96, Math.max(2, Math.round(bl.largura_pt * 8)))}" w:space="${Math.round(bl.distancia_mm * 2.83)}" w:color="${bl.cor.replace('#', '')}"/></w:pBdr>`;
        }
        if (av?.fundo_bloco.ativo) decoXml += `<w:shd w:val="clear" w:color="auto" w:fill="${av.fundo_bloco.cor.replace('#', '')}"/>`;
        // tudo vem do estilo do bloco (alinhamento, recuos, espaços, entrelinha); só o ajuste de fragmento da paginação se soma
        const aj = ajusteDeFragmento(b);
        const alinEst = estAv?.alinhamento;
        let jcVal = 'both';
        if (alinEst === 'esquerda') jcVal = 'left';
        else if (alinEst === 'centro') jcVal = 'center';
        else if (alinEst === 'direita') jcVal = 'right';
        else if (alinEst === 'justificado' || alinEst === 'justificado_esquerda') jcVal = 'both';
        else if (alinEst === 'justificado_centro') jcVal = 'center';
        else if (alinEst === 'justificado_direita') jcVal = 'right';

        const recuo1Mm = aj.recuo_primeira_linha_mm ?? estAv?.recuo_primeira_linha_mm;
        const recuo1 = recuo1Mm !== undefined ? Math.round(recuo1Mm * 56.7) : 709;
        const esqMm = estAv?.recuo_esquerdo_mm;
        const recuoEsq = esqMm !== undefined ? ` w:left="${Math.round(esqMm * 56.7)}"` : '';
        const dirMm = estAv?.recuo_direito_mm;
        const recuoDir = dirMm !== undefined ? ` w:right="${Math.round(dirMm * 56.7)}"` : '';
        const marcB = marcadores.get(chaveMarcador(b));
        let inicioL = marcB?.numero || 1, continuaL = false;
        if (marcB) ({ html: textoPar, inicio: inicioL, continua: continuaL } = itensDoBlocoComMarcador(b, textoPar, marcB, origemDoFragmento(b)?.texto, fragmentosAnteriores(b))); // estilo com marcador: um item por parágrafo
        const mkP = /<(ul|ol)[\s>]/i.test(String(textoPar)) ? null : marcadorDocx(b);
        const deslMm = Number(estAv?.recuo_deslocado_mm) || 0;
        const indXml = mkP
          ? `<w:ind w:left="${mkP.left + (esqMm !== undefined ? Math.round(esqMm * TWIP_MM) : 0)}" w:hanging="${mkP.hanging}"${recuoDir}/>`
          : (deslMm > 0
            ? `<w:ind w:left="${Math.round(((Number(esqMm) || 0) + deslMm) * 56.7)}" w:hanging="${Math.round(deslMm * 56.7)}"${recuoDir}/>`
            : `<w:ind w:firstLine="${recuo1}"${recuoEsq}${recuoDir}/>`);

        const antesPt = aj.espaco_antes_pt ?? estAv?.espaco_antes_pt;
        const depoisPt = aj.espaco_depois_pt ?? estAv?.espaco_depois_pt;
        const antes = antesPt !== undefined ? Math.round(antesPt * 20) : 0;
        const depois = depoisPt !== undefined ? Math.round(depoisPt * 20) : 0;
        const tipoLinha = estAv?.entrelinha_tipo;
        const ptLinha = Number(estAv?.entrelinha_pt);
        const regraLinha = (tipoLinha === 'exatamente' || tipoLinha === 'pelo_menos') && ptLinha > 0;
        const linha = regraLinha ? Math.round(ptLinha * 20) : (estAv?.entrelinha ? Math.round(estAv.entrelinha * 240) : 360);
        const spacingXml = `<w:spacing w:line="${linha}" w:lineRule="${regraLinha ? (tipoLinha === 'exatamente' ? 'exact' : 'atLeast') : 'auto'}" w:before="${antes}" w:after="${depois}"/>`;

        if (capitularXml) bodyXmlParts.push(capitularXml);
        if (/<(ul|ol)[\s>]/i.test(String(textoPar))) {
          // linhas marcadas: um parágrafo por item, com o rótulo e o recuo suspenso; o texto fora das listas segue normal
          const cfgL = configListaDoBloco(b, estAv);
          const indL = Math.round((cfgL.nivel - 1) * 6 * TWIP_MM), tabL = Math.round(cfgL.tabMm * TWIP_MM);
          const segsL = segmentosDeLista(textoPar, cfgL, inicioL);
          if (continuaL) { const s0 = segsL.find(sg => sg.tipo === 'item'); if (s0) s0.rotulo = ''; } // resto do item da página anterior
          for (const sg of segsL) {
            const runsSg = htmlParaRunsDocx(sg.html);
            const indSg = sg.tipo === 'item' ? `<w:ind w:left="${indL + tabL}" w:hanging="${tabL}"${recuoDir}/>` : indXml;
            const rotuloSg = sg.tipo === 'item' ? `<w:r>${rPrMarcador(cfgL.cor)}<w:t xml:space="preserve">${escaparXml(sg.rotulo)}</w:t></w:r><w:r><w:tab/></w:r>` : '';
            bodyXmlParts.push(`<w:p><w:pPr>${decoXml}${indSg}<w:jc w:val="${jcVal}"/>${spacingXml}</w:pPr>${rotuloSg}${runsSg.join('')}</w:p>`);
          }
        } else if (/<(?:div|p)\b/i.test(String(textoPar))) {
          // Parágrafos internos (Enter dentro do mesmo bloco): cada um vira um <w:p> respeitando espaco_paragrafos_pt
          const gapParPt = b.espaco_paragrafos_pt ?? estAv?.espaco_paragrafos_pt ?? 6;
          const gapPar = Math.round(Math.max(0, Number(gapParPt) || 0) * 20);
          const partesPar = String(textoPar)
            .split(/<\/(?:div|p)\s*>\s*<(?:div|p)[^>]*>|<\/?(?:div|p)[^>]*>/i)
            .map(s => s.trim())
            .filter(s => s && s !== '<br>' && s !== '<br/>');
          if (partesPar.length > 1) {
            const lineRuleStr = regraLinha ? (tipoLinha === 'exatamente' ? 'exact' : 'atLeast') : 'auto';
            partesPar.forEach((parteHtml, idx) => {
              const rParte = htmlParaRunsDocx(parteHtml);
              const beforeP = idx === 0 ? antes : 0;
              const afterP = idx === partesPar.length - 1 ? depois : gapPar;
              const spP = `<w:spacing w:line="${linha}" w:lineRule="${lineRuleStr}" w:before="${beforeP}" w:after="${afterP}"/>`;
              bodyXmlParts.push(`<w:p><w:pPr>${decoXml}${indXml}<w:jc w:val="${jcVal}"/>${spP}</w:pPr>${idx === 0 ? (mkP?.run || '') : ''}${rParte.join('')}</w:p>`);
            });
          } else {
            bodyXmlParts.push(`<w:p><w:pPr>${decoXml}${indXml}<w:jc w:val="${jcVal}"/>${spacingXml}</w:pPr>${mkP?.run || ''}${runs.join('')}</w:p>`);
          }
        } else {
          bodyXmlParts.push(`<w:p><w:pPr>${decoXml}${indXml}<w:jc w:val="${jcVal}"/>${spacingXml}</w:pPr>${mkP?.run || ''}${runs.join('')}</w:p>`);
        }
      } else if (b.tipo === 'citacao') {
        const refTexto = ` ${referenciaDoBlocoCitacao(b).html}`;
        const textoCompleto = `${b.texto || ''}${refTexto}`;
        const runs = htmlParaRunsDocx(textoCompleto, { tamanhoPt: 10, cor: '#334155' });
        bodyXmlParts.push(`<w:p><w:pPr><w:pStyle w:val="CitacaoLonga"/></w:pPr>${runs.join('')}</w:p>`);
      } else if (b.tipo === 'lista') {
        const isNum = b.tipo_lista === 'numerada' || b.ordenada;
        const numId = isNum ? '2' : '1';
        for (const it of (b.itens || [])) {
          const txt = typeof it === 'string' ? it : it.texto;
          const runs = htmlParaRunsDocx(txt);
          bodyXmlParts.push(`<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${numId}"/></w:numPr><w:spacing w:after="60"/></w:pPr>${runs.join('')}</w:p>`);
        }
      } else if (b.tipo === 'nota') {
        const runs = htmlParaRunsDocx(`${b.titulo ? '<strong>' + b.titulo + ':</strong> ' : ''}${b.texto || ''}`, { tamanhoPt: 10 });
        bodyXmlParts.push(`<w:p><w:pPr><w:pBdr><w:left w:val="single" w:sz="24" w:space="12" w:color="314F79"/></w:pPr><w:shd w:val="clear" w:color="auto" w:fill="EEF4FA"/><w:ind w:left="360" w:right="360"/><w:spacing w:before="120" w:after="120"/></w:pPr>${runs.join('')}</w:p>`);
      } else if (b.tipo === 'quadro') {
        const titQuadro = obterTituloCompletoComNumeracao(b);
        if (titQuadro) {
          bodyXmlParts.push(`<w:p><w:pPr><w:pStyle w:val="Legenda"/><w:jc w:val="left"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="20"/></w:rPr><w:t>${escaparXml(titQuadro)}</w:t></w:r></w:p>`);
        }
        bodyXmlParts.push(gerarTabelaDocxEstilizada(b));
        if (b.mostrar_fonte !== false && b.fonte) {
          bodyXmlParts.push(`<w:p><w:pPr><w:pStyle w:val="Legenda"/><w:jc w:val="left"/></w:pPr><w:r><w:rPr><w:sz w:val="18"/><w:color w:val="64748B"/></w:rPr><w:t>${escaparXml(b.fonte)}</w:t></w:r></w:p>`);
        }
      } else if (b.tipo === 'figura') {
        const jcFig = ({ esquerda: 'left', direita: 'right' })[b.alinhamento_bloco] || 'center';
        const titFig = b.mostrar_titulo !== false ? obterTituloCompletoComNumeracao(b) : '';
        const titFigEmbaixo = b.posicao_titulo === 'base'; // revistas: "Fig. 1." embaixo da imagem
        if (titFig && !titFigEmbaixo) {
          bodyXmlParts.push(`<w:p><w:pPr><w:pStyle w:val="Legenda"/><w:keepNext/><w:jc w:val="${jcFig}"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="20"/></w:rPr><w:t>${escaparXml(titFig)}</w:t></w:r></w:p>`);
        }
        // imagens e figuras por código (SVG/Mermaid/gráfico → PNG + svgBlip; HTML → PNG) no layout do subgrid
        const dFig = descreverFigura(b, { margens_mm: mestra.margens_mm || { l: 30, r: 20 } });
        const papelFig = dimensoesPapelMm(mestra.formato, mestra.orientacao, mestra.dimensoes_personalizadas);
        const mgFig = mestra.margens_mm || { l: 30, r: 20 };
        const larguraUtilEmu = Math.max(40, papelFig.largura_mm - (mgFig.l ?? 30) - (mgFig.r ?? 20)) * EMU_MM * (dFig.cfg.largura_modo === 'pct' ? dFig.cfg.largura_pct / 100 : 1);
        const gapEmu = Math.round(dFig.qtd > 1 ? 3 * EMU_MM : 0);
        const colunas = Math.max(1, new Set(dFig.itens.map(it => it.celula.gridColumn.split(' / ')[0])).size);
        const larguraCelEmu = Math.floor((larguraUtilEmu - gapEmu * (colunas - 1)) / colunas);
        const molduraFig = dFig.cfg.img_moldura === 'nenhuma' ? null : {
          w: Math.round(dFig.cfg.img_borda_largura_pt * 12700 * (dFig.cfg.img_moldura === 'dupla' ? 2.5 : 1)),
          cor: dFig.cfg.img_borda_cor.replace('#', '').toUpperCase().padStart(6, '0').slice(0, 6),
          dupla: dFig.cfg.img_moldura === 'dupla', tracejada: dFig.cfg.img_borda_estilo === 'tracejada'
        };
        const celulasFig = [];
        for (const it of dFig.itens) {
          const itemRaw = (b.itens || [])[it.idx] || {};
          let midia = null; // { png:{bytes,ext}, svg?:string, w, h }
          const alt = textoAlternativoItem(b, itemRaw);
          let aviso = '';
          if (it.sourceType && it.sourceType !== 'image_url') {
            const r = resolverItemCodigo(b, itemRaw, it.idx, documento);
            if (r.tipo === 'erro') aviso = `Figura por código com erro: ${r.erros?.[0]?.mensagem || 'conteúdo inválido'}`;
            else if (typeof opcoes.rasterizar === 'function') {
              try {
                const larguraPx = r.tipo === 'svg' ? Math.round(r.largura) : 640;
                const alturaPx = r.tipo === 'svg' ? Math.round(r.altura) : 0;
                const fundoRas = dFig.cfg.codigo_fundo === 'suave' ? '#F8FAFC' : '#FFFFFF';
                const ras = await opcoes.rasterizar(r.tipo === 'svg'
                  ? { tipo: 'svg', svg: svgComDimensoes(r.svg, larguraPx, alturaPx), largura: larguraPx, altura: alturaPx, fundo: fundoRas }
                  : { tipo: 'html', html: r.html, css: r.css, escopo: r.escopo, largura: larguraPx, altura: 0, fundo: fundoRas });
                if (ras?.bytes?.length) midia = { png: { bytes: ras.bytes, ext: 'png' }, svg: r.tipo === 'svg' ? svgComDimensoes(r.svg, larguraPx, alturaPx) : null, w: ras.largura || larguraPx, h: ras.altura || alturaPx || larguraPx * 0.6 };
              } catch (e) { aviso = 'Não foi possível converter a figura por código para imagem.'; }
            }
            if (!midia && !aviso) aviso = `[${alt} — figura por código: abra no Athenes para exportar como imagem]`;
          } else if (it.url && it.url.startsWith('data:image/')) {
            const dados = dataUrlParaBytes(it.url);
            if (dados && (dados.ext === 'png' || dados.ext === 'jpg')) {
              const dim = dimensoesImagem(dados.bytes) || { w: 4, h: 3 };
              midia = { png: dados, svg: null, w: dim.w, h: dim.h };
            } else aviso = '[Imagem em formato não suportado pelo Word (use PNG ou JPG)]';
          } else if (it.url) aviso = '[Imagem externa: não embutida. Envie o arquivo para incluí-la no Word]';
          else aviso = '[Espaço reservado para imagem]';

          let corpoCel = '';
          if (midia) {
            const alturaMaxEmu = 160 * EMU_MM;
            let cx = Math.min(larguraCelEmu, Math.round(midia.w * 9525 * 2)); // no máximo 2× o tamanho nativo (96 dpi)
            let cy = Math.round(cx * (midia.h / midia.w));
            if (dFig.cfg.proporcao_imagem !== 'livre') { const [pw, ph] = dFig.cfg.proporcao_imagem.split('/').map(Number); cx = larguraCelEmu; cy = Math.round(cx * ph / pw); }
            if (cy > alturaMaxEmu) { cx = Math.round(cx * alturaMaxEmu / cy); cy = alturaMaxEmu; }
            contadorImagens++;
            const n = contadorImagens;
            const nomePng = `image${n}.${midia.png.ext === 'jpg' ? 'jpg' : 'png'}`;
            imagens.push({ id: `rIdImg${n}`, nome: nomePng, bytes: midia.png.bytes });
            zip.add(`word/media/${nomePng}`, midia.png.bytes);
            let svgRel = null;
            if (midia.svg) {
              const bytesSvg = new TextEncoder().encode(midia.svg);
              imagens.push({ id: `rIdSvg${n}`, nome: `image${n}.svg`, bytes: bytesSvg });
              zip.add(`word/media/image${n}.svg`, bytesSvg);
              svgRel = `rIdSvg${n}`;
            }
            corpoCel += `<w:p><w:pPr><w:keepNext/><w:spacing w:before="60" w:after="60"/><w:jc w:val="center"/></w:pPr>${desenhoInlineDocx({ id: n, relId: `rIdImg${n}`, svgRelId: svgRel, cx, cy, alt, moldura: molduraFig })}</w:p>`;
          } else {
            corpoCel += `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:i/><w:color w:val="64748B"/></w:rPr><w:t>${escaparXml(aviso)}</w:t></w:r></w:p>`;
          }
          const rotSub = it.subrotulo?.texto ? `${it.subrotulo.texto} ` : '';
          if (rotSub || it.legenda_sub) {
            corpoCel += `<w:p><w:pPr><w:spacing w:after="60"/><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="18"/></w:rPr><w:t xml:space="preserve">${escaparXml(rotSub)}</w:t></w:r><w:r><w:rPr><w:sz w:val="18"/><w:color w:val="475569"/></w:rPr><w:t>${escaparXml(it.legenda_sub || '')}</w:t></w:r></w:p>`;
          }
          celulasFig.push({ it, xml: corpoCel });
        }
        const temSpan = dFig.itens.some(it => { const [c0, c1] = it.celula.gridColumn.split(' / ').map(Number); const [r0, r1] = it.celula.gridRow.split(' / ').map(Number); return c1 - c0 > 1 || r1 - r0 > 1; });
        if (dFig.qtd === 1 || temSpan || colunas === 1) {
          celulasFig.forEach(c => bodyXmlParts.push(c.xml));
        } else {
          const linhasT = [];
          for (let i = 0; i < celulasFig.length; i += colunas) linhasT.push(celulasFig.slice(i, i + colunas));
          const wDxa = Math.floor(larguraCelEmu / 635);
          bodyXmlParts.push(`<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:jc w:val="${jcFig}"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="40" w:type="dxa"/><w:right w:w="40" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${Array.from({ length: colunas }, () => `<w:gridCol w:w="${wDxa}"/>`).join('')}</w:tblGrid>${linhasT.map(l => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${Array.from({ length: colunas }, (_, k) => `<w:tc><w:tcPr><w:tcW w:w="${wDxa}" w:type="dxa"/></w:tcPr>${l[k]?.xml || '<w:p/>'}</w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>`);
        }
        if (titFig && titFigEmbaixo) {
          bodyXmlParts.push(`<w:p><w:pPr><w:pStyle w:val="Legenda"/><w:spacing w:before="60"/><w:jc w:val="${jcFig}"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="20"/></w:rPr><w:t>${escaparXml(titFig)}</w:t></w:r></w:p>`);
        }
        if (b.mostrar_legenda !== false && b.legenda_geral) {
          bodyXmlParts.push(`<w:p><w:pPr><w:jc w:val="${jcFig}"/></w:pPr><w:r><w:rPr><w:sz w:val="20"/></w:rPr><w:t>${escaparXml(String(b.legenda_geral).replace(/<[^>]+>/g, ''))}</w:t></w:r></w:p>`);
        }
        if (b.fonte) {
          bodyXmlParts.push(`<w:p><w:pPr><w:pStyle w:val="Legenda"/><w:jc w:val="${jcFig}"/></w:pPr><w:r><w:rPr><w:sz w:val="18"/><w:color w:val="64748B"/></w:rPr><w:t>${escaparXml(String(b.fonte).replace(/<[^>]+>/g, ''))}</w:t></w:r></w:p>`);
        }
      } else if (b.tipo === 'mapa') {
        const titMapa = obterTituloCompletoComNumeracao(b);
        if (titMapa) {
          bodyXmlParts.push(`<w:p><w:pPr><w:pStyle w:val="Legenda"/><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="20"/></w:rPr><w:t>${escaparXml(titMapa)}</w:t></w:r></w:p>`);
        }
        bodyXmlParts.push(`<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:i/><w:color w:val="64748B"/></w:rPr><w:t>[Mapa Territorial - Escala: ${escaparXml(b.escala || '1:10.000')}${b.orientacao_norte ? ' | Norte Verdadeiro' : ''}]</w:t></w:r></w:p>`);
        if (b.legenda_cartografica) {
          bodyXmlParts.push(`<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:sz w:val="20"/></w:rPr><w:t>${escaparXml(b.legenda_cartografica)}</w:t></w:r></w:p>`);
        }
        if (b.fonte) {
          bodyXmlParts.push(`<w:p><w:pPr><w:pStyle w:val="Legenda"/><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:sz w:val="18"/><w:color w:val="64748B"/></w:rPr><w:t>${escaparXml(b.fonte)}</w:t></w:r></w:p>`);
        }
      } else if (b.tipo === 'tabela') {
        const titTab = obterTituloCompletoComNumeracao(b);
        if (titTab) {
          bodyXmlParts.push(`<w:p><w:pPr><w:pStyle w:val="Legenda"/><w:jc w:val="left"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="20"/></w:rPr><w:t>${escaparXml(titTab)}</w:t></w:r></w:p>`);
        }
        bodyXmlParts.push(gerarTabelaDocxEstilizada(b));
        if (b.fonte) {
          bodyXmlParts.push(`<w:p><w:pPr><w:pStyle w:val="Legenda"/><w:jc w:val="left"/></w:pPr><w:r><w:rPr><w:sz w:val="18"/><w:color w:val="64748B"/></w:rPr><w:t>${escaparXml(b.fonte)}</w:t></w:r></w:p>`);
        }
      } else if (b.tipo === 'imagem') {
        const imgData = b.dataUrl || '';
        let imagemRelId = null;

        if (imgData.startsWith('data:image/')) {
          contadorImagens++;
          const dadosImg = dataUrlParaBytes(imgData);
          if (dadosImg) {
            const nomeArq = `image${contadorImagens}.${dadosImg.ext}`;
            imagemRelId = `rIdImg${contadorImagens}`;
            imagens.push({
              id: imagemRelId,
              nome: nomeArq,
              bytes: dadosImg.bytes
            });
            zip.add(`word/media/${nomeArq}`, dadosImg.bytes);
          }
        }

        if (b.legenda) {
          bodyXmlParts.push(`<w:p><w:pPr><w:pStyle w:val="Legenda"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="20"/></w:rPr><w:t>${escaparXml(b.legenda)}</w:t></w:r></w:p>`);
        }

        if (imagemRelId) {
          const cx = 5000000;
          const cy = 3500000;
          bodyXmlParts.push(`<w:p>
            <w:pPr><w:jc w:val="center"/></w:pPr>
            <w:r>
              <w:drawing>
                <wp:inline distT="0" distB="0" distL="0" distR="0">
                  <wp:extent cx="${cx}" cy="${cy}"/>
                  <wp:docPr id="${contadorImagens}" name="Figura ${contadorImagens}"/>
                  <a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
                    <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
                      <pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
                        <pic:nvPicPr>
                          <pic:cNvPr id="${contadorImagens}" name="Imagem ${contadorImagens}"/>
                          <pic:cNvPicPr/>
                        </pic:nvPicPr>
                        <pic:blipFill>
                          <a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="${imagemRelId}"/>
                          <a:stretch><a:fillRect/></a:stretch>
                        </pic:blipFill>
                        <pic:spPr>
                          <a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>
                          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
                        </pic:spPr>
                      </pic:pic>
                    </a:graphicData>
                  </a:graphic>
                </wp:inline>
              </w:drawing>
            </w:r>
          </w:p>`);
        } else {
          bodyXmlParts.push(`<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:i/><w:color w:val="64748B"/></w:rPr><w:t>[Espaço reservado para Imagem: ${escaparXml(b.legenda || 'Ilustração')}]</w:t></w:r></w:p>`);
        }

        if (b.fonte) {
          bodyXmlParts.push(`<w:p><w:pPr><w:pStyle w:val="Legenda"/></w:pPr><w:r><w:rPr><w:sz w:val="18"/><w:color w:val="64748B"/></w:rPr><w:t>${escaparXml(b.fonte)}</w:t></w:r></w:p>`);
        }
      } else if (b.tipo === 'formula') {
        bodyXmlParts.push(`<w:p><w:pPr><w:jc w:val="center"/><w:shd w:val="clear" w:color="auto" w:fill="F8FAFC"/><w:spacing w:before="120" w:after="120"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/><w:i/><w:sz w:val="24"/></w:rPr><w:t>${escaparXml(latexParaTexto(b.formula || b.latex || ''))}   ${escaparXml(b.numero || b.numero_equacao || '')}</w:t></w:r></w:p>`);
      } else if (b.tipo === 'anexo') {
        bodyXmlParts.push(`<w:p><w:pPr><w:pBdr><w:left w:val="single" w:sz="12" w:space="8" w:color="2563EB"/></w:pPr><w:shd w:val="clear" w:color="auto" w:fill="EFF6FF"/><w:ind w:left="240" w:right="240"/><w:spacing w:before="100" w:after="100"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="20"/><w:color w:val="1E40AF"/></w:rPr><w:t>ANEXO: ${escaparXml(b.titulo || b.nome || 'Arquivo')} </w:t></w:r><w:r><w:rPr><w:sz w:val="18"/><w:color w:val="475569"/></w:rPr><w:t>(${escaparXml(b.nome_arquivo || b.descricao || 'Documento complementar')})</w:t></w:r></w:p>`);
      } else if (b.tipo === 'sumario') {
        const cfg = configEfetivaSumario(documento, b);
        const mg = mestra.margens_mm || mestra.margens || { l: 30, r: 20 };
        const larguraDxa = Math.round((dimensoesPapelMm(mestra.formato, mestra.orientacao, mestra.dimensoes_personalizadas).largura_mm - (mg.l ?? 30) - (mg.r ?? 20)) * MM_PARA_DXA); // largura útil real (A3, Carta, paisagem…)
        const mm = (v) => Math.round(v * MM_PARA_DXA);
        const jcTit = { esquerda: 'left', centro: 'center', direita: 'right' }[cfg.titulo.alinhamento];
        if (cfg.titulo.texto) bodyXmlParts.push(`<w:p><w:pPr><w:jc w:val="${jcTit}"/><w:spacing w:after="240"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="28"/></w:rPr><w:t>${escaparXml(cfg.titulo.texto)}</w:t></w:r></w:p>`);
        const lider = { pontos: 'dot', tracos: 'hyphen', linha: 'underscore', nenhum: 'none' }[cfg.preenchimento.tipo];
        const rpr = (nv, cor) => {
          const f = nv.fonte; const fam = f.familia ? nomeFonteDocx(f.familia) : null;
          return `<w:rPr>${fam ? `<w:rFonts w:ascii="${escaparXml(fam)}" w:hAnsi="${escaparXml(fam)}" w:cs="${escaparXml(fam)}"/>` : ''}${f.negrito ? '<w:b/>' : ''}${f.italico ? '<w:i/>' : ''}${f.sublinhado ? '<w:u w:val="single"/>' : ''}<w:color w:val="${cor.replace('#', '')}"/><w:sz w:val="${Math.round(f.tamanho_pt * 2)}"/></w:rPr>`;
        };
        for (const it of extrairItensSumario(documento, { profundidade: cfg.profundidade_max, mapa: prefixosSecoes })) {
          const nv = cfg.niveis[Math.min(NIVEL_MAX, it.nivel)]; const f = nv.fonte;
          const texto = aplicarTransformacao(it.texto, nv.transformacao);
          const rPre = it.prefixo ? `<w:r>${rpr(nv, f.cor_numero || f.cor)}<w:t xml:space="preserve">${escaparXml(it.prefixo)}  </w:t></w:r>` : '';
          const rTxt = `<w:r>${rpr(nv, f.cor)}<w:t xml:space="preserve">${escaparXml(texto)}</w:t></w:r>`;
          const rPag = nv.mostrar_pagina ? `<w:r>${rpr(nv, f.cor_pagina || f.cor)}<w:tab/></w:r><w:r>${rpr(nv, f.cor_pagina || f.cor)}<w:t>${escaparXml(it.pagina)}</w:t></w:r>` : '';
          const tabs = nv.mostrar_pagina ? `<w:tabs><w:tab w:val="right" w:leader="${lider}" w:pos="${larguraDxa}"/></w:tabs>` : '';
          bodyXmlParts.push(`<w:p><w:pPr>${tabs}<w:spacing w:before="${mm(nv.espacamento.margem_superior_mm)}" w:after="${mm(nv.espacamento.margem_inferior_mm)}" w:line="${Math.round(nv.espacamento.entrelinha * 240)}" w:lineRule="auto"/><w:ind w:left="${mm(nv.recuo_mm)}"/></w:pPr><w:hyperlink w:anchor="_Toc_${escaparXml(it.id)}" w:history="1">${rPre}${rTxt}${rPag}</w:hyperlink></w:p>`);
        }
      } else if (b.tipo === 'referencias') {
        if (b.titulo) {
          bodyXmlParts.push(`<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>${escaparXml(b.titulo)}</w:t></w:r></w:p>`);
        }
        const norma = estiloDaBibliografia(documento, b);
        const refs = ordenarReferencias(documento.referencias || [], norma); // autor-data: ordem alfabética; numérico: ordem de citação
        const estRef = (documento.estilos || []).find(e => e.id === (b.estiloId || 'referencias'))
          || (documento.estilos || []).find(e => e.id === 'referencias')
          || {};
        const jcRef = String(estRef.alinhamento || 'esquerda').startsWith('justificado') ? 'both'
          : estRef.alinhamento === 'centro' ? 'center'
          : estRef.alinhamento === 'direita' ? 'right' : 'left';
        const lineRef = Math.round((Number(estRef.entrelinha) || 1.0) * 240);
        const afterRef = Math.round((Number(estRef.espaco_depois_pt ?? 8)) * 20);
        const beforeRef = Math.round((Number(estRef.espaco_antes_pt ?? 0)) * 20);
        const recDesl = Number(estRef.recuo_deslocado_mm) || 0;
        const indRef = recDesl > 0
          ? `<w:ind w:left="${Math.round(recDesl * 56.7)}" w:hanging="${Math.round(recDesl * 56.7)}"/>`
          : `<w:ind w:firstLine="0"/>`;
        for (let i = 0; i < refs.length; i++) {
          const htmlRef = formatarReferenciaCompleta(refs[i], norma, i + 1);
          const runs = htmlParaRunsDocx(htmlRef, { cor: estRef.cor, tamanhoPt: estRef.tamanho_pt });
          const marcador = nomeMarcadorWord(ancoraDaReferencia(refs[i])); // alvo das citações linkadas no texto
          const idMarcador = 7000 + i;
          bodyXmlParts.push(`<w:p><w:pPr><w:jc w:val="${jcRef}"/><w:spacing w:before="${beforeRef}" w:after="${afterRef}" w:line="${lineRef}" w:lineRule="auto"/>${indRef}</w:pPr><w:bookmarkStart w:id="${idMarcador}" w:name="${marcador}"/>${runs.join('')}<w:bookmarkEnd w:id="${idMarcador}"/></w:p>`);
        }
      }
    }

    // Se não for a última seção, insere a quebra de seção nativa do Word (<w:sectPr>) no parágrafo final
    const opcoesParte = nColsFluxo ? { cols: colsDaParte(), continua: partesFechadas > 0 } : {};
    if (!ehUltimaSecao) {
      bodyXmlParts.push(`<w:p><w:pPr>${gerarSectPrXml(mestra, false, sIdx, opcoesParte)}</w:pPr></w:p>`);
    } else {
      // Última seção: sectPr no nível raiz do body
      bodyXmlParts.push(gerarSectPrXml(mestra, true, sIdx, opcoesParte));
    }
  }

  // 8. word/footnotes.xml — notas nativas do Word, na ordem em que foram referenciadas no corpo
  const cfgNotasDoc = obterConfigNotas(documento);
  const notasXml = [...ctxDocx.notas.entries()].map(([idNota, idWord]) => {
    const nota = obterNota(documento, idNota);
    const runs = htmlParaRunsDocx(sanitizarHtmlNota(nota?.html || ''), { tamanhoPt: cfgNotasDoc.tamanho_pt, cor: cfgNotasDoc.cor });
    return `<w:footnote w:id="${idWord}"><w:p><w:pPr><w:spacing w:after="0"/></w:pPr><w:r><w:rPr>${rPrMarcadorNota(cfgNotasDoc.marcador_nota)}</w:rPr><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> </w:t></w:r>${runs.join('')}</w:p></w:footnote>`;
  }).join('\n');
  zip.add('word/footnotes.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>
  <w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>
  ${notasXml}
</w:footnotes>`);

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
            xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
            xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
            xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
            xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
  <w:body>
    ${bodyXmlParts.join('\n')}
  </w:body>
</w:document>`;
  zip.add('word/document.xml', documentXml);

  // 10. word/_rels/document.xml.rels
  let relsEntries = `
  <Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rIdNumbering" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>
  ${hfCtx.partes.map(pt => `<Relationship Id="${pt.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${pt.tipo}" Target="${pt.nome}"/>`).join('\n  ')}
  <Relationship Id="rIdFootnotes" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/>
  <Relationship Id="rIdSettings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>`;

  for (const img of imagens) {
    relsEntries += `\n  <Relationship Id="${img.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${img.nome}"/>`;
  }
  for (const link of (ctxDocx?.linksExternos || [])) {
    relsEntries += `\n  <Relationship Id="${link.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${escaparXml(link.url)}" TargetMode="External"/>`;
  }

  const documentRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${relsEntries}
</Relationships>`;
  zip.add('word/_rels/document.xml.rels', documentRelsXml);

  const bytes = zip.build();
  ctxDocx = null;
  return bytes;
}
