/**
 * Contador de palavras e caracteres do documento, com regras editáveis.
 *
 * Cada revista, banca ou tradutor conta de um jeito: o Word conta palavras separadas por espaço e caracteres
 * "com" e "sem espaços"; revistas costumam pedir só o corpo do texto, sem referências; tradução conta laudas
 * (1.250 caracteres com espaços). As regras ficam no próprio documento (`doc.contador`) e valem para ele.
 *
 * Tudo aqui é puro (sem DOM): recebe o modelo do documento e devolve números.
 */

/** Categorias de conteúdo que podem entrar ou não na contagem. O corpo do texto sempre entra. */
export const CATEGORIAS_CONTADOR = Object.freeze([
  { id: 'titulos', rotulo: 'Títulos e subtítulos' },
  { id: 'listas', rotulo: 'Listas' },
  { id: 'citacoes', rotulo: 'Citações longas' },
  { id: 'legendas', rotulo: 'Títulos, legendas e fontes de figuras e tabelas' },
  { id: 'tabelas', rotulo: 'Conteúdo das tabelas, quadros e campos' },
  { id: 'notas', rotulo: 'Notas de rodapé' },
  { id: 'referencias', rotulo: 'Referências' }
]);

export const UNIDADES_META = Object.freeze([
  { id: 'palavras', rotulo: 'Palavras' },
  { id: 'caracteres_com', rotulo: 'Caracteres com espaços' },
  { id: 'caracteres_sem', rotulo: 'Caracteres sem espaços' },
  { id: 'laudas', rotulo: 'Laudas' },
  { id: 'paginas', rotulo: 'Páginas' }
]);

const TUDO = { titulos: true, listas: true, citacoes: true, legendas: true, tabelas: true, notas: false, referencias: true };

export const REGRAS_PADRAO = Object.freeze({
  predefinicao: 'word',
  palavras: { hifenizadasComoUma: true, contarNumeros: true, contarSimbolosSoltos: false },
  caracteres: { principal: 'com_espacos', contarPontuacao: true, contarQuebrasParagrafo: false, caracteresPorLauda: 1250 },
  incluir: { ...TUDO },
  secoesExcluidas: [],
  meta: { ativa: false, unidade: 'palavras', minimo: 0, maximo: 0 }
});

/** Jeitos de contar prontos. Escolher um preenche as regras; depois cada opção pode ser ajustada à mão. */
export const PREDEFINICOES_CONTADOR = Object.freeze([
  {
    id: 'word', rotulo: 'Como o Word',
    descricao: 'Palavras separadas por espaço (palavras com hífen contam como uma). Conta todo o texto das páginas; notas de rodapé ficam de fora.',
    regras: { palavras: { hifenizadasComoUma: true, contarNumeros: true, contarSimbolosSoltos: false }, caracteres: { principal: 'com_espacos', contarPontuacao: true, contarQuebrasParagrafo: false }, incluir: { ...TUDO } }
  },
  {
    id: 'tudo', rotulo: 'Tudo, inclusive espaços e quebras',
    descricao: 'Conta cada caractere digitado: espaços, pontuação, símbolos soltos e uma quebra por parágrafo. Inclui notas e referências.',
    regras: { palavras: { hifenizadasComoUma: true, contarNumeros: true, contarSimbolosSoltos: true }, caracteres: { principal: 'com_espacos', contarPontuacao: true, contarQuebrasParagrafo: true }, incluir: { titulos: true, listas: true, citacoes: true, legendas: true, tabelas: true, notas: true, referencias: true } }
  },
  {
    id: 'revista', rotulo: 'Revista científica (só o texto)',
    descricao: 'Texto principal com títulos, listas, citações e notas. Sem referências, tabelas e legendas, como pedem muitas revistas.',
    regras: { palavras: { hifenizadasComoUma: true, contarNumeros: true, contarSimbolosSoltos: false }, caracteres: { principal: 'com_espacos', contarPontuacao: true, contarQuebrasParagrafo: false }, incluir: { titulos: true, listas: true, citacoes: true, legendas: false, tabelas: false, notas: true, referencias: false } }
  },
  {
    id: 'laudas', rotulo: 'Laudas (tradução e revisão)',
    descricao: 'Caracteres com espaços divididos por 1.250 por lauda, contando todo o texto, notas inclusive.',
    regras: { palavras: { hifenizadasComoUma: true, contarNumeros: true, contarSimbolosSoltos: false }, caracteres: { principal: 'com_espacos', contarPontuacao: true, contarQuebrasParagrafo: false, caracteresPorLauda: 1250 }, incluir: { titulos: true, listas: true, citacoes: true, legendas: true, tabelas: true, notas: true, referencias: true }, meta: { unidade: 'laudas' } }
  },
  {
    id: 'palavras_separadas', rotulo: 'Hífen separa palavras',
    descricao: 'Como o Word, mas "pós-graduação" conta como duas palavras e números não contam.',
    regras: { palavras: { hifenizadasComoUma: false, contarNumeros: false, contarSimbolosSoltos: false }, caracteres: { principal: 'sem_espacos', contarPontuacao: true, contarQuebrasParagrafo: false }, incluir: { ...TUDO } }
  }
]);

const num = (v, padrao = 0) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : padrao; };

/** Junta as regras salvas no documento com o padrão (campos que faltam voltam ao padrão). */
export function normalizarRegrasContador(regras) {
  const r = regras && typeof regras === 'object' ? regras : {};
  const p = REGRAS_PADRAO;
  const bool = (v, padrao) => (typeof v === 'boolean' ? v : padrao);
  const incluir = {};
  for (const c of CATEGORIAS_CONTADOR) incluir[c.id] = bool(r.incluir?.[c.id], p.incluir[c.id]);
  const unidade = UNIDADES_META.some(u => u.id === r.meta?.unidade) ? r.meta.unidade : p.meta.unidade;
  return {
    predefinicao: typeof r.predefinicao === 'string' ? r.predefinicao : p.predefinicao,
    palavras: {
      hifenizadasComoUma: bool(r.palavras?.hifenizadasComoUma, p.palavras.hifenizadasComoUma),
      contarNumeros: bool(r.palavras?.contarNumeros, p.palavras.contarNumeros),
      contarSimbolosSoltos: bool(r.palavras?.contarSimbolosSoltos, p.palavras.contarSimbolosSoltos)
    },
    caracteres: {
      principal: r.caracteres?.principal === 'sem_espacos' ? 'sem_espacos' : 'com_espacos',
      contarPontuacao: bool(r.caracteres?.contarPontuacao, p.caracteres.contarPontuacao),
      contarQuebrasParagrafo: bool(r.caracteres?.contarQuebrasParagrafo, p.caracteres.contarQuebrasParagrafo),
      caracteresPorLauda: Math.max(1, Math.round(num(r.caracteres?.caracteresPorLauda, p.caracteres.caracteresPorLauda)) || p.caracteres.caracteresPorLauda)
    },
    incluir,
    secoesExcluidas: Array.isArray(r.secoesExcluidas) ? r.secoesExcluidas.filter(x => typeof x === 'string') : [],
    meta: {
      ativa: bool(r.meta?.ativa, p.meta.ativa),
      unidade,
      minimo: num(r.meta?.minimo),
      maximo: num(r.meta?.maximo)
    }
  };
}

/** Regras de uma predefinição, mantendo o que não é "jeito de contar" (seções excluídas, meta e seus limites). */
export function aplicarPredefinicao(regrasAtuais, idPredefinicao) {
  const atual = normalizarRegrasContador(regrasAtuais);
  const pre = PREDEFINICOES_CONTADOR.find(p => p.id === idPredefinicao);
  if (!pre) return atual;
  return normalizarRegrasContador({
    ...atual,
    predefinicao: pre.id,
    palavras: { ...atual.palavras, ...pre.regras.palavras },
    caracteres: { ...atual.caracteres, ...pre.regras.caracteres },
    incluir: { ...atual.incluir, ...pre.regras.incluir },
    meta: { ...atual.meta, ...(pre.regras.meta || {}) }
  });
}

/** Qual predefinição as regras atuais correspondem (ou 'personalizado' se alguma opção foi mudada à mão). */
export function identificarPredefinicao(regras) {
  const r = normalizarRegrasContador(regras);
  const igual = (a, b) => Object.keys(b).every(k => a[k] === b[k]);
  for (const pre of PREDEFINICOES_CONTADOR) {
    const ok = igual(r.palavras, pre.regras.palavras)
      && igual(r.caracteres, { caracteresPorLauda: r.caracteres.caracteresPorLauda, ...pre.regras.caracteres })
      && igual(r.incluir, pre.regras.incluir);
    if (ok) return pre.id;
  }
  return 'personalizado';
}

// ───────────────────────────── Texto ─────────────────────────────

const ENTIDADES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", mdash: '—', ndash: '–', hellip: '…', laquo: '«', raquo: '»', shy: '' };

/** Texto puro de um trecho de HTML do editor (sem os marcadores de nota de rodapé). Parágrafos internos viram "\n". */
export function htmlParaTexto(html) {
  if (html === null || html === undefined) return '';
  let s = String(html);
  if (!s.includes('<') && !s.includes('&')) return s.replace(/[­​-‍﻿]/g, '');
  s = s
    .replace(/<sup\b[^>]*\bath-nota-ref\b[^>]*>[\s\S]*?<\/sup>/gi, '') // o "*"/número da nota não é texto do autor
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr|blockquote)>/gi, '\n')
    .replace(/<\/(td|th)>/gi, ' ')
    .replace(/<[^>]+>/g, '');
  s = s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10FFFF ? String.fromCodePoint(cp) : m;
    }
    const v = ENTIDADES[e.toLowerCase()];
    return v === undefined ? m : v;
  });
  return s.replace(/[­​-‍﻿]/g, '').replace(/\n{2,}/g, '\n').replace(/^\n+|\n+$/g, '');
}

const RE_LETRA = /\p{L}/u;
const RE_LETRA_OU_NUM = /[\p{L}\p{N}]/u;
const RE_ESPACO = /[\s  -   　]/u;
const RE_PONTUACAO = /[\p{P}]/u;

/** Conta um texto puro segundo as regras. `paragrafos` = trechos separados por quebra de linha com algum conteúdo. */
export function contarTexto(texto, regras = REGRAS_PADRAO) {
  const r = regras === REGRAS_PADRAO ? REGRAS_PADRAO : normalizarRegrasContador(regras);
  const t = String(texto || '');
  let palavras = 0;
  for (const bruto of t.split(/[\s  -   　]+/u)) {
    if (!bruto) continue;
    const partes = r.palavras.hifenizadasComoUma ? [bruto] : bruto.split(/[-‐‑–—/]+/u);
    for (const p of partes) {
      if (!p) continue;
      if (r.palavras.contarSimbolosSoltos) { palavras++; continue; }
      if (r.palavras.contarNumeros ? RE_LETRA_OU_NUM.test(p) : RE_LETRA.test(p)) palavras++;
    }
  }
  let comEspacos = 0;
  let semEspacos = 0;
  const linhas = t.split('\n');
  let paragrafos = 0;
  for (const linha of linhas) {
    let temConteudo = false;
    for (const ch of linha) {
      if (!r.caracteres.contarPontuacao && RE_PONTUACAO.test(ch)) continue;
      comEspacos++;
      if (!RE_ESPACO.test(ch)) { semEspacos++; temConteudo = true; }
    }
    if (temConteudo) paragrafos++;
  }
  if (r.caracteres.contarQuebrasParagrafo && paragrafos > 0) comEspacos += paragrafos; // uma quebra no fim de cada parágrafo
  return { palavras, caracteresComEspacos: comEspacos, caracteresSemEspacos: semEspacos, paragrafos };
}

const somar = (a, b) => ({
  palavras: a.palavras + b.palavras,
  caracteresComEspacos: a.caracteresComEspacos + b.caracteresComEspacos,
  caracteresSemEspacos: a.caracteresSemEspacos + b.caracteresSemEspacos,
  paragrafos: a.paragrafos + b.paragrafos
});
const ZERO = Object.freeze({ palavras: 0, caracteresComEspacos: 0, caracteresSemEspacos: 0, paragrafos: 0 });

// ───────────────────────────── Documento ─────────────────────────────

/**
 * Trechos de texto de um bloco, cada um com a categoria a que pertence ('corpo' sempre conta).
 * `textoReferencias(bloco)` devolve as referências já formatadas (a formatação mora em outro módulo).
 */
export function trechosDoBloco(b, { textoReferencias } = {}) {
  if (!b || typeof b !== 'object') return [];
  const out = [];
  const add = (categoria, valor) => { const tx = htmlParaTexto(valor); if (tx.trim()) out.push({ categoria, texto: tx }); };
  const legendas = (...valores) => valores.forEach(v => add('legendas', v));
  const tabela = (colunas, linhas) => {
    const celulas = [...(Array.isArray(colunas) ? colunas : []), ...(Array.isArray(linhas) ? linhas.flat() : [])];
    celulas.forEach(c => add('tabelas', typeof c === 'object' && c ? (c.texto ?? c.html ?? '') : c));
  };
  switch (b.tipo) {
    case 'titulo': case 'subtitulo': add('titulos', b.texto); break;
    case 'paragrafo': case 'texto': add('corpo', b.texto); break;
    case 'lista': (Array.isArray(b.itens) ? b.itens : []).forEach(it => add('listas', typeof it === 'object' && it ? (it.texto ?? it.html ?? '') : it)); break;
    case 'citacao': add('citacoes', b.texto); break;
    case 'nota': add('notas', b.texto); break;
    case 'tabela': case 'quadro':
      if (b.mostrar_titulo !== false) legendas(b.titulo);
      tabela(b.colunas, b.linhas);
      legendas(b.notas);
      if (b.mostrar_fonte !== false) legendas(b.fonte);
      break;
    case 'figura':
      if (b.mostrar_titulo !== false) legendas(b.titulo);
      (Array.isArray(b.itens) ? b.itens : []).forEach(it => legendas(it?.legenda_sub));
      if (b.mostrar_legenda !== false) legendas(b.legenda_geral);
      if (b.mostrar_fonte !== false) legendas(b.fonte);
      break;
    case 'mapa': legendas(b.titulo, b.legenda_cartografica, b.fonte); break;
    case 'imagem': legendas(b.legenda, b.fonte); break;
    case 'formula':
      if (b.mostrar_legenda) legendas(b.legenda_formula);
      if (b.mostrar_fonte) legendas(b.fonte_formula);
      break;
    case 'campos':
      add('tabelas', b.rotulo);
      (Array.isArray(b.itens) ? b.itens : []).forEach(it => { add('tabelas', it?.rotulo); add('tabelas', it?.valor); });
      break;
    case 'anexo': add('titulos', b.titulo); break;
    case 'referencias':
      if (b.titulo) add('titulos', b.titulo);
      if (typeof textoReferencias === 'function') {
        try { (textoReferencias(b) || []).forEach(t => add('referencias', t)); } catch { /* sem referências formatadas */ }
      }
      break;
    default: break; // sumário, divisores, espaços e quebras não têm texto do autor
  }
  return out;
}

/**
 * Conta o documento inteiro.
 * Devolve o total (pelas regras), o total de cada seção, o total de cada categoria (mesmo as que não entram,
 * para mostrar "quanto somaria") e a meta.
 */
export function contarDocumento(doc, regrasEntrada, { textoReferencias, totalPaginas = 0 } = {}) {
  const regras = normalizarRegrasContador(regrasEntrada ?? doc?.contador);
  const excluidas = new Set(regras.secoesExcluidas);
  const entra = cat => cat === 'corpo' || regras.incluir[cat] === true;
  let total = { ...ZERO };
  const porCategoria = { corpo: { ...ZERO } };
  for (const c of CATEGORIAS_CONTADOR) porCategoria[c.id] = { ...ZERO };
  const secoes = [];
  for (const sec of Array.isArray(doc?.secoes) ? doc.secoes : []) {
    let tSec = { ...ZERO };
    let tSecComTudo = { ...ZERO };
    const excluida = excluidas.has(sec.id);
    for (const b of Array.isArray(sec.blocos) ? sec.blocos : []) {
      for (const tr of trechosDoBloco(b, { textoReferencias })) {
        const c = contarTexto(tr.texto, regras);
        tSecComTudo = somar(tSecComTudo, c);
        if (!excluida) porCategoria[tr.categoria] = somar(porCategoria[tr.categoria] || ZERO, c);
        if (entra(tr.categoria)) tSec = somar(tSec, c);
      }
    }
    secoes.push({ id: sec.id, nome: sec.nome || 'Seção', excluida, ...tSec });
    if (!excluida) total = somar(total, tSec);
  }
  // Notas de rodapé do registro do documento (as que estão em seções excluídas também saem)
  const idsEmExcluidas = new Set();
  for (const sec of Array.isArray(doc?.secoes) ? doc.secoes : []) {
    if (!excluidas.has(sec.id)) continue;
    for (const b of sec.blocos || []) for (const m of String(b?.texto || '').matchAll(/data-nota="([\w-]+)"/g)) idsEmExcluidas.add(m[1]);
  }
  for (const n of Array.isArray(doc?.notasRodape) ? doc.notasRodape : []) {
    if (idsEmExcluidas.has(n?.id)) continue;
    const c = contarTexto(htmlParaTexto(n?.html), regras);
    porCategoria.notas = somar(porCategoria.notas, c);
    if (regras.incluir.notas) total = somar(total, c);
  }
  const laudas = total.caracteresComEspacos / regras.caracteres.caracteresPorLauda;
  const resultado = { ...total, laudas, paginas: totalPaginas, porCategoria, secoes, regras };
  resultado.meta = avaliarMeta(resultado, regras.meta);
  return resultado;
}

/** Valor que a meta acompanha, conforme a unidade escolhida. */
export function valorDaUnidade(contagem, unidade) {
  switch (unidade) {
    case 'caracteres_com': return contagem.caracteresComEspacos;
    case 'caracteres_sem': return contagem.caracteresSemEspacos;
    case 'laudas': return contagem.laudas;
    case 'paginas': return contagem.paginas;
    default: return contagem.palavras;
  }
}

/** Situação da meta: 'abaixo' do mínimo, 'ok' dentro da faixa, 'acima' do máximo. `progresso` vai de 0 a 1 (até o máximo). */
export function avaliarMeta(contagem, meta) {
  if (!meta?.ativa || (!meta.minimo && !meta.maximo)) return { ativa: false };
  const valor = valorDaUnidade(contagem, meta.unidade);
  const { minimo, maximo } = meta;
  let situacao = 'ok';
  if (maximo && valor > maximo) situacao = 'acima';
  else if (minimo && valor < minimo) situacao = 'abaixo';
  const alvo = maximo || minimo;
  return { ativa: true, unidade: meta.unidade, valor, minimo, maximo, situacao, progresso: alvo ? Math.min(1, valor / alvo) : 0 };
}

/** Número no formato brasileiro (1.234 · 2,4). */
export function formatarNumeroContador(n, casas = 0) {
  return Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
}
