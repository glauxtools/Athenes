// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Fragmentação de blocos entre páginas: um parágrafo ou uma tabela que não cabe no que resta da
 * página continua na seguinte (como no Word). Módulo puro: a paginação pede a divisão; editor e exportação
 * apenas desenham os fragmentos.
 *
 * Um fragmento é uma cópia rasa do bloco original com `texto`/`linhas` parciais e `_frag` com os marcadores
 * { origemId, indice, total, continuaDaAnterior, continuaNaProxima, linhaInicial }. No texto, `texto` é uma
 * propriedade que grava de volta no bloco original (editar um fragmento edita o parágrafo inteiro). Nas
 * tabelas, as linhas são as MESMAS listas do original: editar uma célula edita a tabela.
 */

import { estiloDaBibliografia, ordenarReferencias } from './athenes_bibliografia_estilos.js';
import { formatarReferenciaCompleta } from './athenes_bibliografia.js';

const PT_POR_MM = 72 / 25.4;
const VAZIOS = new Set(['br', 'img', 'hr', 'input', 'wbr']);

/** fragmento → { origem, irmaos[] }: relação mantida fora do objeto para o JSON do documento ficar plano. */
const REGISTRO = new WeakMap();

import { entrelinhaEfetiva } from './athenes_estilos.js';
import { ajusteDeFragmento } from './athenes_estilo_exclusivo.js';
import { normalizarColunasTexto } from './athenes_colunas_texto.js';
import { larguraDoBlocoNoFluxo } from './athenes_fluxo_colunas.js';
export const ehFragmento = (b) => !!b?._frag;
export const origemDoFragmento = (b) => REGISTRO.get(b)?.origem || null;
export const irmaosDoFragmento = (b) => REGISTRO.get(b)?.irmaos || (b ? [b] : []);

/** Remove o cache de alturas medidas das linhas de uma tabela (ex.: após mudar larguras de coluna). */
export function limparAlturasLinhasTabela(bloco) {
  const id = bloco?._frag?.origemId || bloco?.id;
  if (!id) return;
  ALTURAS_LINHAS_TABELA.delete(id);
  ESCALA_TABELA.delete(id);
}

/**
 * Propaga `larguras_relativas` e `estilo_tabela` de um fragmento de tabela/quadro de volta ao bloco
 * de origem e a todos os fragmentos irmãos (continuações em outras páginas).
 */
export function sincronizarTabelaOrigem(bloco, { limparAlturas = false } = {}) {
  if (!bloco) return;
  const origem = origemDoFragmento(bloco);
  const alvos = new Set([bloco, ...(origem ? [origem] : []), ...irmaosDoFragmento(bloco)]);
  for (const a of alvos) {
    if (!a || a === bloco) continue;
    if (Array.isArray(bloco.larguras_relativas)) a.larguras_relativas = [...bloco.larguras_relativas];
    if (bloco.estilo_tabela) a.estilo_tabela = bloco.estilo_tabela;
  }
  if (limparAlturas) limparAlturasLinhasTabela(bloco);
}
/** Pedaços do mesmo bloco que vêm antes deste (nas páginas anteriores), em ordem. */
export function fragmentosAnteriores(b) {
  const irmaos = REGISTRO.get(b)?.irmaos || [];
  const i = irmaos.indexOf(b);
  return i > 0 ? irmaos.slice(0, i) : [];
}

// ───────────────────────────── HTML: texto plano e corte ─────────────────────────────

const RE_TOKEN = /(<[^>]+>)|(&[a-zA-Z#0-9]+;)|([^<&]+|&)/g;

/** Texto plano com entidades contadas como 1 caractere (mesma contagem de `dividirHtmlNoTexto`). */
export function textoPlano(html) {
  let t = '';
  for (const m of String(html ?? '').matchAll(RE_TOKEN)) { if (m[1]) continue; t += m[2] ? '\u0001' : m[3]; }
  return t;
}

/**
 * Divide um HTML inline na posição `pos` do texto plano, fechando as marcações abertas na primeira parte e
 * reabrindo-as na segunda. Retorna [antes, depois].
 */
export function dividirHtmlNoTexto(html, pos) {
  let a = ''; let n = 0; let cortou = false; const pilha = []; let b = ''; let fecha = ''; let abre = '';
  for (const m of String(html ?? '').matchAll(RE_TOKEN)) {
    const [tok, tag, ent, txt] = m;
    if (cortou) { b += tok; continue; }
    if (tag) {
      a += tag;
      const nome = (/^<\/?\s*([a-zA-Z0-9]+)/.exec(tag) || [])[1]?.toLowerCase();
      if (!nome || VAZIOS.has(nome) || /\/>$/.test(tag)) continue;
      if (tag[1] === '/') pilha.pop(); else pilha.push({ nome, tag, n, posA: a.length - tag.length });
      continue;
    }
    const pedacos = ent ? [ent] : [...txt];
    for (let i = 0; i < pedacos.length; i++) {
      if (!cortou && n >= pos) {
        cortou = true;
        // marcações abertas logo antes do corte, sem texto ainda (o <div>/<li> do parágrafo seguinte, um <b> que começa ali):
        // vão inteiras para a 2ª parte, em vez de ficarem abertas e vazias no fim da 1ª (um item "4." sozinho no pé da página)
        let k = pilha.length;
        while (k > 0 && pilha[k - 1].n === n) k--;
        let movidas = '';
        if (k < pilha.length) { movidas = a.slice(pilha[k].posA); a = a.slice(0, pilha[k].posA); pilha.length = k; }
        fecha = [...pilha].reverse().map(p => `</${p.nome}>`).join('');
        abre = pilha.map(p => p.tag).join('');
        a += fecha;
        b = abre + movidas + pedacos.slice(i).join('');
        break; // o resto do texto deste pedaço já foi para `b`
      }
      if (cortou) { b += pedacos[i]; continue; }
      a += pedacos[i]; n++;
    }
  }
  if (!cortou) return [a, '', '', ''];
  return [a, b, fecha, abre]; // fecha/abre: marcações fechadas na 1ª parte e reabertas na 2ª (para remendar o corte ao juntar)
}

/** Marcações que cada fragmento fechou no fim / reabriu no começo por causa do corte (para a emenda ao reunir o texto). */
const CORTES = new WeakMap();

/** Reúne o texto dos fragmentos em UM só, desfazendo as marcações fechadas e reabertas nos cortes (o bloco segue sendo um). */
function juntarFragmentos(irmaos) {
  let acc = '';
  irmaos.forEach((f, i) => {
    const t = f.texto;
    if (i === 0) { acc = t; return; }
    const fecha = CORTES.get(irmaos[i - 1])?.fecha || '';
    const abre = CORTES.get(f)?.abre || '';
    if ((fecha || abre) && acc.endsWith(fecha) && t.startsWith(abre)) acc = acc.slice(0, acc.length - fecha.length) + t.slice(abre.length);
    else acc += t;
  });
  return acc;
}

// ───────────────────────────── Parâmetros de texto ─────────────────────────────

/**
 * Calibração por bloco: razão entre as linhas REAIS (medidas no editor) e as estimadas. A estimativa usa uma largura média
 * de caractere; com fontes e textos reais ela erra para mais ou para menos, e uma página lotada transbordava (ou sobrava
 * espaço). Com a razão medida, a divisão do texto entre páginas passa a refletir o que é desenhado.
 */
const CALIBRACAO = new Map();
export const definirCalibracaoTexto = (id, razao) => { if (razao && Number.isFinite(razao)) CALIBRACAO.set(id, Math.min(2, Math.max(0.5, razao))); else CALIBRACAO.delete(id); };
export const calibracaoDoTexto = (id) => CALIBRACAO.get(id) || 1;
export const limparCalibracaoTexto = () => CALIBRACAO.clear();
/**
 * Altura REAL (medida na folha do editor) de blocos que não são texto — figura, tabela, quadro, fórmula…: a estimativa por fórmula
 * erra com a proporção da imagem e as legendas, e uma página lotada passava do limite. A medida só vale enquanto o conteúdo que
 * define a altura (assinatura) não muda.
 */
const ALTURA_MEDIDA = new Map();
export const TIPOS_COM_ALTURA_MEDIDA = new Set(['figura', 'imagem', 'mapa', 'formula', 'campos', 'tabela', 'quadro']);
const assinaturaAltura = (b) => [b.tipo, b.layout, b.span, b.col, b.atravessa_colunas === true, (b.itens || []).length, (b.linhas || []).length, (b.colunas || []).length, String(b.titulo || '').length, String(b.legenda || '').length, String(b.legenda_geral || '').length, String(b.fonte || '').length, String(b.latex || '').length, b.proporcao, b.altura_mm].join('|');
/** Guarda a altura medida (pt). Devolve true se mudou o suficiente para a paginação precisar ser refeita. */
export function definirAlturaMedida(bloco, pt) {
  if (!bloco?.id || !Number.isFinite(pt) || pt <= 0) return false;
  const atual = ALTURA_MEDIDA.get(bloco.id);
  const assin = assinaturaAltura(bloco);
  if (atual && atual.assin === assin && Math.abs(atual.pt - pt) < 1.5) return false;
  ALTURA_MEDIDA.set(bloco.id, { pt, assin });
  return true;
}
export function alturaMedidaDoBloco(bloco) {
  const m = bloco?.id ? ALTURA_MEDIDA.get(bloco.id) : null;
  return m && m.assin === assinaturaAltura(bloco) ? m.pt : null;
}
export const limparAlturasMedidas = () => { ALTURA_MEDIDA.clear(); ALTURA_FRAGMENTO.clear(); ESCALA_TABELA.clear(); };
/**
 * Altura REAL dos pedaços de um texto dividido entre páginas: a estimativa por caracteres de um pedaço longo errava em várias
 * linhas, e um título que cabia no fim da página ia para a seguinte. Vale só para o mesmo pedaço com o mesmo texto.
 */
const ALTURA_FRAGMENTO = new Map();
const chaveFragmento = (b) => `${b._frag.origemId}#${b._frag.indice}#${textoPlano(b.texto).length}`;
export function definirAlturaFragmento(b, pt) {
  if (!b?._frag || !Number.isFinite(pt) || pt <= 0) return false;
  const k = chaveFragmento(b);
  const atual = ALTURA_FRAGMENTO.get(k);
  if (atual && Math.abs(atual - pt) < 1.5) return false;
  if (ALTURA_FRAGMENTO.size > 400) ALTURA_FRAGMENTO.clear();
  ALTURA_FRAGMENTO.set(k, pt);
  return true;
}
export const alturaMedidaDoFragmento = (b) => (b?._frag ? ALTURA_FRAGMENTO.get(chaveFragmento(b)) || null : null);
/**
 * Correção do ponto de corte medida na tela: a estimativa por caracteres às vezes passava um pouco do fim da linha e a página
 * terminava com uma linha quase vazia ("ção"). O editor mede a última linha e recua o corte desse número de caracteres.
 * Chave: bloco de origem + índice do pedaço; vale enquanto o tamanho do texto não muda.
 */
const AJUSTE_CORTE = new Map();
export function recuarCorteTexto(origemId, indice, chars, totalPlano) {
  const k = `${origemId}#${indice}`;
  const a = AJUSTE_CORTE.get(k);
  const base = a && a.total === totalPlano ? a.chars : 0;
  AJUSTE_CORTE.set(k, { chars: Math.max(-3000, Math.min(3000, base + chars)), total: totalPlano }); // negativo: o corte avança
}
const recuoDoCorte = (origemId, indice, totalPlano) => { const a = AJUSTE_CORTE.get(`${origemId}#${indice}`); return a && a.total === totalPlano ? a.chars : 0; };
export const limparAjustesDeCorte = () => AJUSTE_CORTE.clear();
const POR_LINHA_USADO = new Map(); // caracteres por linha usados na última paginação de cada bloco (base da medição)
export const porLinhaUsadoNoTexto = (id) => POR_LINHA_USADO.get(id) || 0;

/**
 * Largura (pt) que o bloco ocupa: no fluxo contínuo em colunas (`ctx.larguraInteira`) é a da coluna (ou da página,
 * se atravessa as colunas) e `col`/`span` não contam; no encaixe, a faixa da grade de 12; senão, a fração `span`/12.
 */
export function larguraDoBlocoPt(bloco, ctx) {
  if (ctx.larguraInteira) return ctx.larguraPt;
  if (ctx.fluxoColunas) return larguraDoBlocoNoFluxo(bloco, ctx.larguraPt, ctx.gapGradePt);
  return ctx.larguraPt * Math.min(12, Math.max(1, bloco.span || 12)) / 12;
}

/** Tamanho, entrelinha, espaços e caracteres por linha de um bloco de texto (ou null sem estilo). */
export function parametrosTextoPt(bloco, ctx) {
  const est = ctx.estilos[bloco.estiloId] || (bloco.tipo === 'titulo' ? ctx.estilos[`titulo${Math.min(6, bloco.nivel || 1)}`] : null) || ctx.estilos.corpo;
  if (!est) return null;
  const aj = ajusteDeFragmento(bloco);
  const tam = est.tamanho_pt ?? 12;
  const ent = entrelinhaEfetiva({ entrelinha: est.entrelinha ?? 1.4, fonte: est.fonte, tamanho_pt: tam, entrelinha_tipo: est.entrelinha_tipo, entrelinha_pt: est.entrelinha_pt }, 1.4); // mesma conta do CSS: a estimativa de altura acompanha o que é desenhado
  const antes = aj.espaco_antes_pt ?? est.espaco_antes_pt ?? 0;
  const depois = aj.espaco_depois_pt ?? est.espaco_depois_pt ?? 0;
  const recuoMm = est.recuo_esquerdo_mm ?? 0;
  const { colunas, espacoMm } = bloco.tipo === 'paragrafo' ? normalizarColunasTexto(bloco) : { colunas: 1, espacoMm: 0 };
  const larguraBloco = larguraDoBlocoPt(bloco, ctx) - recuoMm * PT_POR_MM;
  const larg = Math.max(20, (larguraBloco - (colunas - 1) * espacoMm * PT_POR_MM) / colunas);
  const largChar = tam * (est.caixa_alta ? 0.63 : 0.5) * ((est.peso || 400) >= 700 ? 1.06 : 1);
  const idOrigem = bloco._frag?.origemId || bloco.id;
  const porLinha = Math.max(6, Math.floor(larg / largChar / calibracaoDoTexto(idOrigem)));
  POR_LINHA_USADO.set(idOrigem, porLinha);
  const gapParagrafo = bloco.espaco_paragrafos_pt ?? est.espaco_paragrafos_pt ?? 6; // espaço entre os parágrafos internos (Enter), como no CSS
  return { tam, ent, antes, depois, porLinha, colunas, est, gapParagrafo };
}

/** Espaço (pt) entre os parágrafos internos de um texto: cada </p> ou </div> seguido de mais texto abre `gap`; cada </li>, 40% dele. */
export function lacunasInternasPt(html, gap) {
  const h = String(html || '');
  const blocos = (h.match(/<\/(?:p|div)>(?=\s*[^\s<])|<\/(?:p|div)>(?=\s*<(?!\/))/gi) || []).length;
  const itens = (h.match(/<\/li>(?=\s*<li)/gi) || []).length;
  return blocos * gap + itens * gap * 0.4;
}

/** Linhas estimadas de um HTML de texto (cada <br>/fim de bloco abre uma nova linha). */
export function linhasEstimadas(html, porLinha) {
  const partes = String(html || '').replace(/<sup[^>]*>.*?<\/sup>/g, '*').split(/<br\s*\/?>|<\/p>|<\/div>|<\/li>/i).map(t => t.replace(/<[^>]+>/g, ''));
  return partes.reduce((t, x) => t + Math.max(1, Math.ceil(x.length / porLinha)), 0);
}

// ───────────────────────────── Tabelas ─────────────────────────────

const TAM_TABELA = 9.5; const ENT_TABELA = 1.36; const PAD_TABELA = 8.4; // medido no PDF: linha simples 21,5 pt; +12,7 pt por linha extra

/** Altura estimada de uma linha da tabela (a célula mais alta decide). */
export function alturaLinhaTabelaPt(linha, bloco, larguraPt) {
  const n = Math.max(1, (bloco.colunas || linha || []).length);
  const rel = Array.isArray(bloco.larguras_relativas) && bloco.larguras_relativas.length === n ? bloco.larguras_relativas.map(Number) : Array(n).fill(1);
  const soma = rel.reduce((x, y) => x + y, 0) || 1;
  let max = 1;
  (Array.isArray(linha) ? linha : []).forEach((cel, c) => {
    const porLinha = Math.max(3, Math.floor(((larguraPt * rel[c % n]) / soma - 16) / (TAM_TABELA * 0.52)));
    max = Math.max(max, linhasEstimadas(String(cel ?? ''), porLinha));
  });
  return max * TAM_TABELA * ENT_TABELA + PAD_TABELA;
}

const ALT_TITULO = 28; const ALT_CONTINUACAO = 16; const ALT_FONTE = 22; const ALT_CONTINUA = 14;

/**
 * Escala real das linhas de cada tabela (medida na folha do editor): a estimativa por caracteres errava a altura das linhas e
 * um pedaço de tabela dividida passava da margem inferior. Guardada pelo bloco de origem, vale para todos os pedaços.
 */
const ESCALA_TABELA = new Map();
const ALTURAS_LINHAS_TABELA = new Map();
const idTabela = (b) => b?._frag?.origemId || b?.id;
const escalaTabela = (b) => ESCALA_TABELA.get(idTabela(b)) || 1;

/**
 * Registra as alturas reais (pt) medidas linha a linha no DOM de uma tabela/quadro (ou fragmento).
 * Devolve true se alguma altura mudou o bastante para exigir repaginação.
 */
export function definirAlturasLinhasTabela(bloco, { cab = 0, linhas = [], fixa = null } = {}) {
  const id = idTabela(bloco);
  if (!id || !Array.isArray(linhas)) return false;
  const linhaIni = bloco?._frag?.linhaInicial || 0;
  const reg = ALTURAS_LINHAS_TABELA.get(id) || { cab: 0, linhas: [], fixa: null };
  let mudou = false;
  if (Number.isFinite(cab) && cab > 0 && Math.abs((reg.cab || 0) - cab) > 1.5) {
    reg.cab = cab;
    mudou = true;
  }
  if (Number.isFinite(fixa) && fixa >= 0 && (!Number.isFinite(reg.fixa) || Math.abs(reg.fixa - fixa) > 2)) {
    reg.fixa = fixa;
    mudou = true;
  }
  for (let i = 0; i < linhas.length; i++) {
    const h = linhas[i];
    if (!Number.isFinite(h) || h <= 0) continue;
    const idxReal = linhaIni + i;
    if (Math.abs((reg.linhas[idxReal] || 0) - h) > 1.5) {
      reg.linhas[idxReal] = h;
      mudou = true;
    }
  }
  if (ALTURAS_LINHAS_TABELA.size > 200) ALTURAS_LINHAS_TABELA.clear();
  ALTURAS_LINHAS_TABELA.set(id, reg);
  return mudou;
}

function alturaCabecalhoTabelaPt(bloco, larguraPt) {
  if (bloco.com_cabecalho === false) return 0;
  const reg = ALTURAS_LINHAS_TABELA.get(idTabela(bloco));
  if (reg?.cab > 0) return reg.cab;
  return alturaLinhaTabelaPt(bloco.colunas || [], bloco, larguraPt) * escalaTabela(bloco);
}

function alturaLinhaRealOuEstimadaPt(bloco, linha, idxNoBloco, larguraPt) {
  const reg = ALTURAS_LINHAS_TABELA.get(idTabela(bloco));
  const idxReal = (bloco?._frag?.linhaInicial || 0) + idxNoBloco;
  if (reg?.linhas?.[idxReal] > 0) return reg.linhas[idxReal];
  return alturaLinhaTabelaPt(linha, bloco, larguraPt) * escalaTabela(bloco);
}

/** Partes da altura estimada: fixa (título/continua/fonte) e das linhas (cabeçalho + corpo, sem escala). */
function partesTabelaPt(bloco, larguraPt) {
  const f = bloco._frag || {};
  const cab = bloco.com_cabecalho !== false ? alturaLinhaTabelaPt(bloco.colunas || [], bloco, larguraPt) : 0;
  const corpo = (bloco.linhas || []).reduce((t, l) => t + alturaLinhaTabelaPt(l, bloco, larguraPt), 0);
  return { fixa: (f.continuaDaAnterior ? ALT_CONTINUACAO : ALT_TITULO) + (f.continuaNaProxima ? ALT_CONTINUA : ALT_FONTE), linhas: cab + corpo };
}
/** O editor informa a altura real (pt) de uma tabela/pedaço; devolve true se a escala mudou o bastante para repaginar. */
export function definirAlturaTabela(bloco, pt) {
  const id = idTabela(bloco);
  const est = bloco?._partesAltura;
  if (!id || !est || !(est.linhas > 0) || !Number.isFinite(pt) || pt <= 0) return false;
  const nova = Math.min(3.5, Math.max(0.6, (pt - est.fixa) / est.linhas));
  const atual = escalaTabela(bloco);
  if (Math.abs(nova - atual) * est.linhas < 2) return false;
  if (ESCALA_TABELA.size > 200) ESCALA_TABELA.clear();
  ESCALA_TABELA.set(id, nova);
  return true;
}

/** Altura de uma tabela/quadro (ou de um fragmento): título só no 1º, fonte só no último, cabeçalho em todos. */
export function alturaTabelaPt(bloco, larguraPt) {
  const partes = partesTabelaPt(bloco, larguraPt);
  // fica no objeto (fora do JSON salvo: só pedaços/cópias da paginação passam por aqui) para o editor comparar com a medida
  Object.defineProperty(bloco, '_partesAltura', { value: partes, configurable: true, writable: true, enumerable: false });
  const reg = ALTURAS_LINHAS_TABELA.get(idTabela(bloco));
  if (reg && (reg.cab > 0 || reg.linhas.length > 0)) {
    const cab = alturaCabecalhoTabelaPt(bloco, larguraPt);
    const corpo = (bloco.linhas || []).reduce((t, l, i) => t + alturaLinhaRealOuEstimadaPt(bloco, l, i, larguraPt), 0);
    return partes.fixa + cab + corpo;
  }
  return partes.fixa + partes.linhas * escalaTabela(bloco);
}

// ───────────────────────────── Fragmentos ─────────────────────────────

function renumerar(irmaos) {
  irmaos.forEach((f, i) => {
    f._frag = { ...(f._frag || {}), origemId: f._frag?.origemId, indice: i, total: irmaos.length, continuaDaAnterior: i > 0, continuaNaProxima: i < irmaos.length - 1 };
  });
  // nas tabelas, a numeração das linhas continua de onde o fragmento anterior parou
  let totalDados = 0;
  irmaos.forEach(f => { if (Array.isArray(f.linhas)) totalDados += f.linhas.length; });
  let acc = 0;
  irmaos.forEach(f => { if (Array.isArray(f.linhas)) { f._frag.linhaInicial = acc; f._frag.totalLinhasDados = totalDados; acc += f.linhas.length; } });
}

function criarFragmentoTexto(origem, irmaos, html, extra) {
  const f = { ...origem, ...extra, _frag: { origemId: origem.id } };
  let parte = html;
  Object.defineProperty(f, 'texto', {
    enumerable: true, configurable: true,
    get: () => parte,
    set: (v) => { parte = v; origem.texto = juntarFragmentos(irmaos); } // edita o parágrafo inteiro
  });
  return f;
}

/**
 * O bloco pode ser dividido entre páginas? Texto: parágrafo/citação de HTML inline simples (sem <br>, listas
 * ou blocos internos) e fora de linhas lado a lado. Tabela/quadro: 3+ linhas.
 */
const ALTURAS_REFS = new Map();

/**
 * Registra as alturas reais (pt) medidas item a item no DOM de um bloco/fragmento de `referencias`.
 * Devolve true se alguma altura mudou o bastante para exigir repaginação.
 */
export function definirAlturasReferencias(bloco, alturasItens = []) {
  const id = idTabela(bloco);
  if (!id || !Array.isArray(alturasItens)) return false;
  const ini = bloco?._refIni ?? 0;
  const reg = ALTURAS_REFS.get(id) || [];
  let mudou = false;
  for (let i = 0; i < alturasItens.length; i++) {
    const h = alturasItens[i];
    if (!Number.isFinite(h) || h <= 0) continue;
    const idxReal = ini + i;
    if (Math.abs((reg[idxReal] || 0) - h) > 1.5) {
      reg[idxReal] = h;
      mudou = true;
    }
  }
  if (ALTURAS_REFS.size > 200) ALTURAS_REFS.clear();
  ALTURAS_REFS.set(id, reg);
  return mudou;
}

/** Estima quantas linhas um texto ocupa respeitando quebras de palavra e URLs/DOIs longos sem espaços. */
function contarLinhasComUrls(texto, porLinha) {
  const palavras = String(texto || '').trim().split(/\s+/).filter(Boolean);
  if (!palavras.length) return 1;
  let linhas = 1;
  let col = 0;
  for (const p of palavras) {
    const len = p.length;
    if (col === 0) {
      if (len <= porLinha) {
        col = len;
      } else {
        linhas += Math.ceil(len / porLinha) - 1;
        col = len % porLinha || porLinha;
      }
    } else if (col + 1 + len <= porLinha) {
      col += 1 + len;
    } else {
      linhas += 1;
      if (len <= porLinha) {
        col = len;
      } else {
        linhas += Math.ceil(len / porLinha) - 1;
        col = len % porLinha || porLinha;
      }
    }
  }
  return linhas;
}

/** Altura estimada (pt) de um item individual da lista de referências. */
export function alturaItemReferenciaPt(htmlRef, estRef = {}, larguraPt = 450) {
  const tam = Number(estRef.tamanho_pt) || 11;
  const ent = entrelinhaEfetiva({
    entrelinha: estRef.entrelinha ?? 1.25,
    fonte: estRef.fonte,
    tamanho_pt: tam,
    entrelinha_tipo: estRef.entrelinha_tipo,
    entrelinha_pt: estRef.entrelinha_pt
  }, 1.25);
  const depois = Number(estRef.espaco_depois_pt ?? 8);
  const antes = Number(estRef.espaco_antes_pt ?? 0);
  const recuoPt = ((Number(estRef.recuo_esquerdo_mm) || 0) + (Number(estRef.recuo_direito_mm) || 0)) * PT_POR_MM;
  const largUtil = Math.max(80, larguraPt - recuoPt);
  const porLinha = Math.max(18, Math.floor(largUtil / (tam * 0.54)));
  const linhas = contarLinhasComUrls(textoPlano(htmlRef), porLinha);
  return antes + linhas * (tam * ent) + depois;
}

function alturaRefRealOuEstimadaPt(bloco, idxReal, htmlRef, estRef, larguraPt) {
  const reg = ALTURAS_REFS.get(idTabela(bloco));
  if (reg?.[idxReal] > 0) return reg[idxReal];
  return alturaItemReferenciaPt(htmlRef, estRef, larguraPt);
}

/** Altura total estimada (pt) de um bloco ou fragmento de `referencias`. */
export function alturaReferenciasPt(b, ctx) {
  if (!ctx?.doc) return 180;
  const norma = estiloDaBibliografia(ctx.doc, b);
  const refs = ordenarReferencias(ctx.doc.referencias || [], norma);
  const ini = b._refIni ?? 0;
  const fim = b._refFim ?? refs.length;
  const fatia = refs.slice(ini, fim);
  const estRef = ctx.estilos?.[b.estiloId || 'referencias'] || ctx.estilos?.referencias || ctx.estilos?.corpo || {};
  const larguraPt = ctx.larguraInteira || ctx.fluxoColunas ? larguraDoBlocoPt(b, ctx) : (ctx.larguraPt || 450);
  const altTit = (b.titulo && !b._frag?.continuaDaAnterior) ? 28 : 0;
  if (!fatia.length) return altTit + 24;
  let total = altTit;
  for (let i = 0; i < fatia.length; i++) {
    total += alturaRefRealOuEstimadaPt(b, ini + i, formatarReferenciaCompleta(fatia[i], norma, ini + i + 1), estRef, larguraPt);
  }
  return Math.ceil(total);
}

export function podeDividir(b, fluxoColunas = false) {
  if (!b || (!fluxoColunas && (b.grupo || (b.span && b.span < 12)))) return false;
  if (b.tipo === 'paragrafo' || b.tipo === 'citacao') return !/<\s*(table|h[1-6])\b/i.test(b.texto || ''); // quebras de linha, divs e listas dentro do texto também podem continuar na página seguinte
  if (b.tipo === 'tabela' || b.tipo === 'quadro') return (b.linhas || []).length >= 2;
  if (b.tipo === 'referencias') return true;
  return false;
}

function dividirTexto(b, livrePt, ctx, topoDePagina, recuo = 0) {
  const P = parametrosTextoPt(b, ctx);
  if (!P) return null;
  const plano = textoPlano(b.texto);
  const total = linhasEstimadas(b.texto, P.porLinha); // conta também as quebras de linha/parágrafo internas
  const alturaLinha = P.tam * P.ent;
  const livre = livrePt - (topoDePagina ? 0 : P.antes);
  if (total < 4 || livre < alturaLinha * 2) return null; // evita viúva/órfã: pelo menos 2 linhas de cada lado
  // percorre os trechos (separados por <br>, </p>, </div>, </li>) somando linhas e o espaço entre parágrafos até esgotar o que resta
  const trechos = String(b.texto || '').split(/(<br\s*\/?>|<\/p>|<\/div>|<\/li>)/i);
  let usadoGap = 0; let linhas = 0; let ini = 0; let corte = plano.length - 1; let achou = false;
  for (let i = 0; i < trechos.length; i += 2) {
    const len = textoPlano(trechos[i]).length;
    const n = Math.max(1, Math.ceil(len / P.porLinha));
    if (Math.ceil((linhas + n) / P.colunas) * alturaLinha + usadoGap / P.colunas > livre) {
      const cabem = Math.max(0, Math.floor((livre - usadoGap / P.colunas) / alturaLinha) * P.colunas - linhas);
      corte = ini + Math.min(len - 1, Math.max(0, cabem) * P.porLinha);
      linhas += Math.max(0, cabem);
      achou = true;
      break;
    }
    linhas += n; ini += len;
    const sep = (trechos[i + 1] || '').toLowerCase();
    if (/<\/(p|div)>/.test(sep)) usadoGap += P.gapParagrafo; else if (sep === '</li>') usadoGap += P.gapParagrafo * 0.4;
  }
  if (!achou || linhas < 2) return null;
  if (total - linhas < 2) { corte = Math.max(0, corte - (2 - (total - linhas)) * P.porLinha); }
  corte = Math.min(plano.length - 1, corte);
  if (recuo) {
    // correção medida na tela (linhas reais): positiva recua o corte, negativa avança
    corte = Math.min(plano.length - 1, Math.max(Math.min(P.porLinha, plano.length - 1), corte - recuo));
  }
  // começo de cada parágrafo interno no texto plano (entre parágrafos não há espaço no texto plano)
  const limites = new Set();
  { let acc = 0; for (let i = 0; i < trechos.length; i += 2) { limites.add(acc); acc += textoPlano(trechos[i]).length; } }
  if (!limites.has(corte) && plano[corte - 1] !== ' ') {
    // quebra em palavra inteira; o espaço fica na 1ª parte
    let k = corte - 1;
    while (k > 0 && plano[k - 1] !== ' ' && !limites.has(k)) k--;
    if (k > corte - P.porLinha) corte = k;
  }
  const [a, resto, fecha, abre] = dividirHtmlNoTexto(b.texto, corte);
  if (!textoPlano(a).trim() || !textoPlano(resto).trim()) return null;
  return { a, resto, fecha, abre };
}

/** O corte caiu bem no começo de um parágrafo interno (o 1º pedaço termina num <div>/<p> aberto e vazio)? Então o seguinte começa um parágrafo novo. */
function corteEntreParagrafos(a, fecha, resto = '', abre = '') {
  const semFecho = fecha && a.endsWith(fecha) ? a.slice(0, a.length - fecha.length) : a;
  if (/<(?:div|p|li)\b[^>]*>(?:\s|<[^>]*>)*$/i.test(semFecho)) return true; // <li>: item de marcador também começa parágrafo
  const semAbre = abre && resto.startsWith(abre) ? resto.slice(abre.length) : resto;
  return /^\s*<(?:div|p|li)\b/i.test(semAbre); // a marcação do parágrafo seguinte foi inteira para a 2ª parte
}

function dividirTabela(b, livrePt, ctx, topoDePagina) {
  const linhas = b.linhas || [];
  const f = b._frag || {};
  const largura = ctx.larguraInteira || ctx.fluxoColunas ? larguraDoBlocoPt(b, ctx) : ctx.larguraPt;
  const cab = alturaCabecalhoTabelaPt(b, largura);
  const temMedidaReal = !!ALTURAS_LINHAS_TABELA.get(idTabela(b))?.linhas?.length;
  // folga menor quando já temos alturas reais medidas no DOM; maior na estimativa inicial
  const folga = temMedidaReal ? 4 : 10;
  let restante = livrePt - folga - (f.continuaDaAnterior ? ALT_CONTINUACAO : ALT_TITULO) - cab - ALT_CONTINUA;
  let k = 0;
  for (let i = 0; i < linhas.length; i++) {
    const h = alturaLinhaRealOuEstimadaPt(b, linhas[i], i, largura);
    if (restante - h < 0) break;
    restante -= h; k++;
  }
  if (k < 1) return null; // nem o cabeçalho com uma linha cabe: a tabela inteira vai para a próxima página
  if (linhas.length - k < 1) return null;
  if (linhas.length - k === 1 && linhas.length > 3) k -= 1; // não deixa uma única linha isolada no fim
  if (k < 1) return null;
  return { k };
}

function dividirReferencias(b, livrePt, ctx) {
  if (!ctx?.doc) return null;
  const norma = estiloDaBibliografia(ctx.doc, b);
  const refs = ordenarReferencias(ctx.doc.referencias || [], norma);
  const ini = b._refIni ?? 0;
  const fim = b._refFim ?? refs.length;
  if (fim - ini < 2) return null;
  const estRef = ctx.estilos?.[b.estiloId || 'referencias'] || ctx.estilos?.referencias || ctx.estilos?.corpo || {};
  const larguraPt = ctx.larguraInteira || ctx.fluxoColunas ? larguraDoBlocoPt(b, ctx) : (ctx.larguraPt || 450);
  const altTit = (b.titulo && !b._frag?.continuaDaAnterior) ? 28 : 0;
  // folga de 8 pt para nunca invadir o rodapé/número de página na margem inferior
  let restante = livrePt - 8 - altTit;
  let k = 0;
  for (let i = ini; i < fim; i++) {
    const h = alturaRefRealOuEstimadaPt(b, i, formatarReferenciaCompleta(refs[i], norma, i + 1), estRef, larguraPt);
    if (restante - h < 0) break;
    restante -= h;
    k++;
  }
  if (k < 1 || k >= fim - ini) return null;
  return { ini, corte: ini + k, fim };
}

/**
 * Divide `b` para caber em `livrePt` (altura que resta na página). Retorna { primeiro, resto } com os dois
 * fragmentos (o `resto` pode ser dividido de novo) ou null quando não vale a pena dividir.
 */
export function dividirParaPagina(b, livrePt, ctx, topoDePagina = false) {
  if (!podeDividir(b, ctx.fluxoColunas)) return null;
  const reg = REGISTRO.get(b);
  const origem = reg?.origem || b;
  const irmaos = reg?.irmaos || [b];

  let primeiro; let resto;
  if (b.tipo === 'paragrafo' || b.tipo === 'citacao') {
    const posB = Math.max(0, irmaos.indexOf(b));
    const d = dividirTexto(b, livrePt, ctx, topoDePagina, recuoDoCorte(origem.id, posB, textoPlano(origem.texto).length));
    if (!d) return null;
    // o pedaço seguinte começa no meio de um parágrafo (sem recuo), mas os parágrafos internos que vêm depois (Enter) mantêm o recuo do estilo
    const estB = ctx.estilos[b.estiloId] || ctx.estilos.corpo || {};
    const recuoParagrafos = b._frag ? b._recuo_paragrafos_mm : (origem.recuo_primeira_linha_mm ?? estB.recuo_primeira_linha_mm ?? 0);
    primeiro = criarFragmentoTexto(origem, irmaos, d.a, { espaco_depois_pt: 0, ...(b._frag ? { recuo_primeira_linha_mm: b.recuo_primeira_linha_mm, espaco_antes_pt: b.espaco_antes_pt, _recuo_paragrafos_mm: b._recuo_paragrafos_mm, _comeca_paragrafo: b._comeca_paragrafo } : {}) });
    // cortou entre parágrafos (ou entre itens de lista): o pedaço seguinte começa um parágrafo novo e mantém o recuo da 1ª linha
    const comeca = corteEntreParagrafos(d.a, d.fecha, d.resto, d.abre);
    resto = criarFragmentoTexto(origem, irmaos, d.resto, { espaco_antes_pt: 0, recuo_primeira_linha_mm: comeca ? recuoParagrafos : 0, espaco_depois_pt: b.espaco_depois_pt, _recuo_paragrafos_mm: recuoParagrafos, _comeca_paragrafo: comeca });
    const cortesDeB = CORTES.get(b) || {};
    CORTES.set(primeiro, { abre: cortesDeB.abre || '', fecha: d.fecha || '' });
    CORTES.set(resto, { abre: d.abre || '', fecha: cortesDeB.fecha || '' });
  } else if (b.tipo === 'referencias') {
    const d = dividirReferencias(b, livrePt, ctx);
    if (!d) return null;
    primeiro = { ...b, _refIni: d.ini, _refFim: d.corte, _frag: { origemId: origem.id } };
    resto = { ...b, _refIni: d.corte, _refFim: d.fim, _frag: { origemId: origem.id } };
  } else {
    const d = dividirTabela(b, livrePt, ctx, topoDePagina);
    if (!d) return null;
    primeiro = { ...b, linhas: b.linhas.slice(0, d.k), _frag: { origemId: origem.id } };
    resto = { ...b, linhas: b.linhas.slice(d.k), _frag: { origemId: origem.id } };
  }
  const pos = irmaos.indexOf(b);
  const lista = irmaos.slice();
  lista.splice(pos < 0 ? lista.length : pos, pos < 0 ? 0 : 1, primeiro, resto);
  // os fragmentos de texto compartilham a lista viva (a soma dos `texto` reconstrói o original)
  irmaos.length = 0; irmaos.push(...lista);
  renumerar(irmaos);
  [primeiro, resto].forEach(f => REGISTRO.set(f, { origem, irmaos }));
  return { primeiro, resto };
}

/** Marca (para os desenhos) quais fragmentos de uma página abrem/fecham uma continuação. */
/** Classes e variável CSS do recuo dos parágrafos internos de um fragmento que continua da página anterior (editor e PDF). */
export function recuoInternoDoFragmento(b) {
  const mm = Number(b?._recuo_paragrafos_mm);
  if (!b?._frag?.continuaDaAnterior || !mm) return null;
  const comecaNoParagrafo = !b._comeca_paragrafo && /^\s*<(?:div|p)\b/i.test(String(b.texto || '')); // o corte caiu dentro de um parágrafo interno: ele é o 1º filho (sem recuo)
  return { classes: `ath-frag-recuo-interno${comecaNoParagrafo ? ' ath-frag-1o-continua' : ''}`, mm };
}

export const rotuloContinuacao = (b) => (!b?._frag ? '' : (b._frag.continuaDaAnterior && b._frag.continuaNaProxima ? 'continuação' : b._frag.continuaDaAnterior ? 'conclusão' : 'continua'));
