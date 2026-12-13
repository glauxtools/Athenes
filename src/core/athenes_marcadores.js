// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Marcadores e numeração de parágrafos e títulos.
 *
 * A configuração mora no ESTILO de texto (`marcador_*`) e só nele (o bloco não sobrescreve nada).
 * Este módulo resolve a configuração efetiva e a sequência dos números, para o editor, o PDF e o Word mostrarem o mesmo.
 */
import { estiloIdDoTitulo, nivelDe, NIVEL_MAX } from './athenes_sumario.js';

export const TIPOS_MARCADOR = Object.freeze([
  ['nenhum', 'Nenhum'],
  ['circulo', '•  Ponto (círculo)'],
  ['traco', '–  Travessão / alínea'],
  ['quadrado', '▪  Quadrado'],
  ['ponto_traco', '·–  Ponto-traço'],
  ['simbolo', 'Símbolo da paleta'],
  ['numero', '1, 2, 3…  Numeração']
]);

export const ESTILOS_NUMERO = Object.freeze([
  ['decimal', '1, 2, 3…'],
  ['decimal_zero', '01, 02, 03…'],
  ['ordinal', '1º, 2º, 3º…'],
  ['lower_alpha', 'a, b, c…'],
  ['upper_alpha', 'A, B, C…'],
  ['lower_roman', 'i, ii, iii…'],
  ['upper_roman', 'I, II, III…'],
  ['lower_greek', 'α, β, γ…']
]);

export const SEPARADORES_NUMERO = Object.freeze([
  ['ponto', '1.'],
  ['parentese', '1)'],
  ['entre_parenteses', '(1)'],
  ['travessao', '1 –'],
  ['colchetes', '[1]'],
  ['dois_pontos', '1:'],
  ['seta', '1 ›'],
  ['ponto_traco', '1.–']
]);

/** Categorias completas de símbolos para marcadores editoriais, acadêmicos, geométricos e de destaque. */
export const CATEGORIAS_SIMBOLOS_MARCADOR = Object.freeze([
  Object.freeze({
    id: 'classicos',
    rotulo: 'Clássicos e Pontos',
    simbolos: Object.freeze(['•', '◦', '∙', '·', '⋅', '●', '○', '◉', '◎', '◌', '◍', '◐', '◑', '◒', '◓', '◔', '◕', '⚬', '⚭', '⚮', '⁌', '⁍', '‣', '⁃'])
  }),
  Object.freeze({
    id: 'geometricos',
    rotulo: 'Geométricos e Formas',
    simbolos: Object.freeze(['▪', '▫', '■', '□', '▢', '▣', '▤', '▥', '▦', '▧', '▨', '▩', '◻', '◼', '◽', '◾', '◧', '◨', '◩', '◪', '◆', '◇', '◈', '◊', '⬘', '⬙', '⬚', '▲', '△', '▴', '▵', '▼', '▽', '▾', '▿', '◀', '◁', '◂', '◃', '⬢', '⬡', '⬟', '⬠', '◯'])
  }),
  Object.freeze({
    id: 'setas',
    rotulo: 'Setas e Indicadores',
    simbolos: Object.freeze(['▸', '▹', '►', '▻', '▶', '▷', '➔', '➜', '➤', '➢', '➣', '→', '↠', '↣', '↦', '↪', '↬', '⇀', '⇒', '⟹', '⇨', '⇾', '»', '›', '❯', '❱', '⋙', '⟡', '☞', '☛', '☜', '↳', '↴', '↵', '↗', '↘', '⟲', '⟳', '⟿', '⤇'])
  }),
  Object.freeze({
    id: 'alineas',
    rotulo: 'Travessões e Alíneas',
    simbolos: Object.freeze(['–', '—', '―', '‒', '·–', '•–', '—•', '›–', '»–', '~', '∼', '≈', '≡', '∷', '∶', '⊢', '⊣', '⊤', '⊥', '∣', '∥', '⋮', '⋯', '⸰'])
  }),
  Object.freeze({
    id: 'estrelas',
    rotulo: 'Estrelas e Ornamentos',
    simbolos: Object.freeze(['★', '☆', '✦', '✧', '✪', '✫', '✬', '✭', '✮', '✯', '✰', '✱', '✲', '✳', '✴', '✵', '✶', '✷', '✸', '✹', '✺', '✻', '✼', '✽', '✾', '✿', '❀', '❁', '❂', '❃', '❇', '❈', '❉', '❊', '❋', '❖', '❦', '❧', '☙', '❘', '❙', '❚'])
  }),
  Object.freeze({
    id: 'status',
    rotulo: 'Checks e Status',
    simbolos: Object.freeze(['✓', '✔', '☑', '✗', '✘', '☒', '☐', '✕', '✖', '✚', '➕', '➖', '⊕', '⊖', '⊗', '⊘', '⊙', '⊚', '⊛', '⊜', '⊝', '⊞', '⊟', '⊠', '⊡', '⚑', '⚐', '⚠', '⚡', '⏳', '⌛', '🔒', '🔓', '📌', '📍', '🔔'])
  }),
  Object.freeze({
    id: 'editorial',
    rotulo: 'Editorial e Acadêmico',
    simbolos: Object.freeze(['§', '¶', '†', '‡', '※', '⁂', '⁑', '⁜', '⸫', '⸬', '⸭', '✎', '✏', '✒', '✑', '⌘', '⌥', '⌖', '⌗', '℗', '©', '®', '™', '№', 'º', 'ª', '°', '‰', '∟', '∠', '∴', '∵', '∞', '∆', '∇', '∂', '∫', '∑', '∏', '√', '∝', '∈', '⊂', '∪', '∩', '∧', '∨', '∀', '∃', 'ℵ'])
  }),
  Object.freeze({
    id: 'destaques',
    rotulo: 'Avaliação e Destaques',
    simbolos: Object.freeze(['♥', '♡', '♦', '♢', '♠', '♤', '♣', '♧', '☀', '☼', '☾', '☽', '☁', '☂', '☃', '☄', '♪', '♫', '♬', '♭', '♮', '♯', '🔥', '👍', '👎', '🏆', '🥇', '🥈', '🥉', '🏅', '🎖', '👑', '💎', '🎯', '🚀', '💡', '🍀', '🌱', '🌿', '🧭', '⚖', '⚙', '⚗', '🔬', '🔭', '📚', '📖', '🏷', '💬', '💭', '✨', '💯'])
  })
]);

/** Paleta plana de símbolos para marcadores (qualquer um serve; fica em `marcador_simbolo` com `marcador_tipo: "simbolo"`). */
export const SIMBOLOS_MARCADOR = Object.freeze(CATEGORIAS_SIMBOLOS_MARCADOR.flatMap(c => c.simbolos));

/** Formatos de sequência: cada estilo de numeração com cada pontuação (64 combinações). */
export const FORMATOS_SEQUENCIA = Object.freeze(ESTILOS_NUMERO.flatMap(([estilo]) => SEPARADORES_NUMERO.map(([sep]) => ({ estilo, sep }))));

export const CAMPOS_MARCADOR = Object.freeze(['marcador_tipo', 'marcador_simbolo', 'marcador_estilo_num', 'marcador_separador', 'marcador_inicio', 'marcador_nivel', 'marcador_tab_mm', 'marcador_alinhamento', 'marcador_cor', 'marcador_familia']);

/** Normaliza o nome exibido de uma família de sequência (ex.: "Texto", "Etapas", "Apêndices"). */
export const normalizarFamiliaSequencia = (v) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40);

/** Chave normalizada para agrupar contadores independentes por família (vazio → "texto"). */
export const chaveFamiliaSequencia = (v) => {
  const n = normalizarFamiliaSequencia(v).toLocaleLowerCase('pt-BR');
  return n || 'texto';
};

/** Lista famílias sugeridas + todas as famílias já usadas em estilos e blocos do documento. */
export function listarFamiliasSequencia(doc) {
  const vistas = new Map([['texto', 'Texto'], ['etapas', 'Etapas'], ['apêndices', 'Apêndices'], ['anexos', 'Anexos']]);
  const add = (v) => {
    const limpo = normalizarFamiliaSequencia(v);
    if (!limpo) return;
    const k = chaveFamiliaSequencia(limpo);
    if (!vistas.has(k)) vistas.set(k, limpo);
  };
  for (const e of doc?.estilos || []) add(e?.marcador_familia);
  for (const s of doc?.secoes || []) for (const b of s?.blocos || []) add(b?.familia_sequencia);
  return [...vistas.values()];
}

const GLIFOS = { circulo: '•', traco: '–', quadrado: '▪', ponto_traco: '·–' };
const TIPOS_VALIDOS = new Set(TIPOS_MARCADOR.map(t => t[0]));
const ALINHAMENTOS = new Set(['left', 'center', 'right']);

/** Símbolo de marcador aceito: texto curto (até 2 caracteres), sem marcação nem caracteres de controle; senão ''. */
export const simboloValido = (v) => {
  const t = Array.from(String(v ?? '').trim());
  return t.length >= 1 && t.length <= 2 && !/[<>&"'\\\u0000-\u001f]/.test(t.join('')) ? t.join('') : '';
};

/** Cor do marcador: hexadecimal #rgb ou #rrggbb; senão '' (o marcador usa a cor padrão). */
export const corMarcadorValida = (v) => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(v ?? '').trim()) ? String(v).trim().toUpperCase() : '';

const inteiro = (v, min, max, pad) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : pad; };

/** Configuração efetiva do marcador (só o estilo; `bloco` fica na assinatura por compatibilidade) ou null quando o parágrafo não tem marcador. */
export function marcadorEfetivo(bloco, estilo) {
  const tipo = estilo?.marcador_tipo;
  if (!tipo || tipo === 'nenhum' || !TIPOS_VALIDOS.has(tipo)) return null;
  const pega = (k, pad) => estilo?.[k] ?? pad;
  const alin = pega('marcador_alinhamento', 'left');
  return {
    tipo,
    simbolo: simboloValido(estilo?.marcador_simbolo) || '•',
    estiloNum: pega('marcador_estilo_num', 'decimal'),
    separador: pega('marcador_separador', 'ponto'),
    inicio: inteiro(estilo?.marcador_inicio, 1, 999, 1),
    inicioExplicito: false, // a numeração corre pelo documento; recomeça com um bloco sem marcador no meio
    nivel: inteiro(pega('marcador_nivel', 1), 1, 5, 1),
    tabMm: Math.max(3, parseFloat(pega('marcador_tab_mm', 7)) || 7),
    alinhamento: ALINHAMENTOS.has(alin) ? alin : 'left',
    cor: corMarcadorValida(estilo?.marcador_cor),
    familia: normalizarFamiliaSequencia(bloco?.familia_sequencia || estilo?.marcador_familia)
  };
}

const ROMANOS = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
const GREGOS = ['α', 'β', 'γ', 'δ', 'ε', 'ζ', 'η', 'θ', 'ι', 'κ', 'λ', 'μ', 'ν', 'ξ', 'ο', 'π', 'ρ', 'σ', 'τ', 'υ', 'φ', 'χ', 'ψ', 'ω'];

export function formatarNumeroMarcador(n, estiloNum = 'decimal') {
  const v = Math.max(1, Math.floor(n) || 1);
  const letras = (x) => { let s = ''; let r = x; while (r > 0) { r -= 1; s = String.fromCharCode(97 + (r % 26)) + s; r = Math.floor(r / 26); } return s; };
  const grego = (x) => { let s = ''; let r = x; while (r > 0) { r -= 1; s = GREGOS[r % GREGOS.length] + s; r = Math.floor(r / GREGOS.length); } return s; };
  const romano = () => { let r = v; let s = ''; for (const [val, sim] of ROMANOS) while (r >= val) { s += sim; r -= val; } return s; };
  switch (estiloNum) {
    case 'decimal_zero': return String(v).padStart(2, '0');
    case 'ordinal': return `${v}º`;
    case 'lower_alpha': return letras(v);
    case 'upper_alpha': return letras(v).toUpperCase();
    case 'lower_roman': return romano();
    case 'upper_roman': return romano().toUpperCase();
    case 'lower_greek': return grego(v);
    default: return String(v);
  }
}

/** Aplica o separador do estilo ao texto numérico já formatado ("1", "1.1", "a", "I"…). */
function aplicarSeparadorNumero(numTexto, separador) {
  switch (separador) {
    case 'parentese': return `${numTexto})`;
    case 'entre_parenteses': return `(${numTexto})`;
    case 'travessao': return `${numTexto} –`;
    case 'colchetes': return `[${numTexto}]`;
    case 'dois_pontos': return `${numTexto}:`;
    case 'seta': return `${numTexto} ›`;
    case 'ponto_traco': return `${numTexto}.–`;
    default: return `${numTexto}.`;
  }
}

/** Texto do marcador para o item de número `n` ("•", "1.", "a)", "(iii)", "01 –", "[1]", "1º."…). */
export function rotuloMarcador(cfg, n = 1) {
  if (!cfg) return '';
  if (cfg.tipo === 'simbolo') return simboloValido(cfg.simbolo) || '•';
  if (cfg.tipo !== 'numero') return GLIFOS[cfg.tipo] || '•';
  return aplicarSeparadorNumero(formatarNumeroMarcador(n, cfg.estiloNum), cfg.separador);
}

/** Rótulo hierárquico composto para títulos de nível 2+ (ex.: [1, 2] → "1.2.", "1.2)", "01.02."). */
export function rotuloMarcadorHierarquico(cfg, valoresPorNivel) {
  if (!cfg || cfg.tipo !== 'numero') return '';
  if (!Array.isArray(valoresPorNivel) || valoresPorNivel.length <= 1) {
    return rotuloMarcador(cfg, valoresPorNivel?.[0] ?? 1);
  }
  const composto = cfg.estiloNum === 'decimal' || cfg.estiloNum === 'decimal_zero';
  if (!composto) return rotuloMarcador(cfg, valoresPorNivel[valoresPorNivel.length - 1]);
  const numTexto = valoresPorNivel.map(v => formatarNumeroMarcador(v, cfg.estiloNum)).join('.');
  return aplicarSeparadorNumero(numTexto, cfg.separador);
}

/** Largura mínima em mm para o recuo do marcador/sequência, proporcional ao tamanho e peso da fonte do bloco. */
export function larguraTabMarcadorMm(rotulo, tabMm = 7, estilo = null) {
  const base = Math.max(3, Number(tabMm) || 7);
  const txt = String(rotulo || '');
  if (!txt) return base;
  const tamPt = Math.max(8, Number(estilo?.tamanho_pt) || 12);
  const negrito = Number(estilo?.peso) >= 600 || !!estilo?.negrito;
  const fatorCharMm = tamPt * (negrito ? 0.26 : 0.23);
  const chars = Array.from(txt).reduce((acc, ch) => acc + (/[.,:;()[\]\s]/.test(ch) ? 0.45 : 1), 0);
  return Math.max(base, Math.ceil((chars * fatorCharMm + 3.0) * 10) / 10);
}

/** Chave do bloco no mapa: fragmentos de um mesmo bloco compartilham a do bloco de origem. */
export const chaveMarcador = (bloco) => String(bloco?._frag?.origemId || bloco?.id || '');

const TIPOS_COM_MARCADOR = new Set(['titulo', 'subtitulo', 'paragrafo', 'texto']);
const SECOES_SEM_SEQ_TITULO = new Set(['capa', 'sumario']);

/**
 * Numeração do documento:
 * - Em Títulos (`tipo: 'titulo'`): sequência GLOBAL por nível da caixa (1..9), sem reiniciar com parágrafos no meio,
 *   respeitando 100% o formato de sequência configurado no estilo aplicado.
 * - Em parágrafos comuns: sequência local entre blocos numerados consecutivos (qualquer bloco sem numeração a reinicia).
 * Devolve Map(chave → { cfg, numero, rotulo }).
 */
export function mapaMarcadores(doc) {
  const mapa = new Map();
  const porId = Object.fromEntries((doc?.estilos || []).map(e => [e.id, e]));
  let contParagrafo = [];
  const contTitulosPorFamilia = new Map();
  for (const sec of doc?.secoes || []) {
    const semSeqTitulo = SECOES_SEM_SEQ_TITULO.has(sec.mestraId);
    for (const b of sec.blocos || []) {
      const ehTitulo = b.tipo === 'titulo';
      const estilo = ehTitulo
        ? ((b.estiloId && porId[b.estiloId]) || porId[estiloIdDoTitulo(porId, b)])
        : (porId[b.estiloId] || porId.corpo);
      const cfg = TIPOS_COM_MARCADOR.has(b.tipo) ? marcadorEfetivo(b, estilo) : null;

      if (ehTitulo) {
        contParagrafo = []; // título interrompe listas numeradas de parágrafos anteriores
        if (!cfg) continue;
        if (cfg.tipo !== 'numero') {
          mapa.set(chaveMarcador(b), { cfg, numero: 1, rotulo: rotuloMarcador(cfg, 1) });
          continue;
        }
        if (semSeqTitulo) continue;
        const famChave = chaveFamiliaSequencia(b.familia_sequencia || estilo?.marcador_familia);
        let contTitulos = contTitulosPorFamilia.get(famChave);
        if (!contTitulos) {
          contTitulos = new Array(NIVEL_MAX + 1).fill(0);
          contTitulosPorFamilia.set(famChave, contTitulos);
        }
        const n = nivelDe(b);
        for (let i = 1; i < n; i++) if (contTitulos[i] === 0) contTitulos[i] = i === 1 ? cfg.inicio : 1;
        contTitulos[n] = contTitulos[n] === 0 ? (n === 1 ? cfg.inicio : 1) : contTitulos[n] + 1;
        for (let i = n + 1; i <= NIVEL_MAX; i++) contTitulos[i] = 0;
        const valores = contTitulos.slice(1, n + 1);
        mapa.set(chaveMarcador(b), {
          cfg,
          numero: contTitulos[n],
          rotulo: rotuloMarcadorHierarquico(cfg, valores)
        });
        continue;
      }

      if (!cfg || cfg.tipo !== 'numero') {
        contParagrafo = [];
        if (cfg) mapa.set(chaveMarcador(b), { cfg, numero: 1, rotulo: rotuloMarcador(cfg, 1) });
        continue;
      }
      const i = cfg.nivel - 1;
      if (cfg.inicioExplicito) contParagrafo[i] = cfg.inicio - 1;
      const primeiro = (contParagrafo[i] ?? (cfg.inicio - 1)) + 1;
      contParagrafo[i] = primeiro + contarItensDoMarcador(b.texto) - 1; // cada parágrafo do bloco é um item: o próximo bloco continua depois do último
      contParagrafo.length = i + 1;
      mapa.set(chaveMarcador(b), { cfg, numero: primeiro, rotulo: rotuloMarcador(cfg, primeiro) });
    }
  }
  return mapa;
}

/** Valida os campos `marcador_*` de um estilo vindo de um pacote de tema (remove o que não faz sentido). */
export function sanearCamposMarcador(estilo) {
  if (!estilo || typeof estilo !== 'object') return estilo;
  const novo = { ...estilo };
  if (!TIPOS_VALIDOS.has(novo.marcador_tipo) || novo.marcador_tipo === 'nenhum') { CAMPOS_MARCADOR.forEach(k => delete novo[k]); return novo; }
  if (novo.marcador_tipo === 'simbolo') { const sv = simboloValido(novo.marcador_simbolo); if (sv) novo.marcador_simbolo = sv; else { novo.marcador_tipo = 'circulo'; delete novo.marcador_simbolo; } } else delete novo.marcador_simbolo;
  if (!ESTILOS_NUMERO.some(e => e[0] === novo.marcador_estilo_num)) delete novo.marcador_estilo_num;
  if (!SEPARADORES_NUMERO.some(e => e[0] === novo.marcador_separador)) delete novo.marcador_separador;
  if (novo.marcador_inicio !== undefined) novo.marcador_inicio = inteiro(novo.marcador_inicio, 1, 999, 1);
  if (novo.marcador_nivel !== undefined) novo.marcador_nivel = inteiro(novo.marcador_nivel, 1, 5, 1);
  if (novo.marcador_tab_mm !== undefined) novo.marcador_tab_mm = Math.min(30, Math.max(3, parseFloat(novo.marcador_tab_mm) || 7));
  if (novo.marcador_tipo === 'numero' && novo.marcador_familia !== undefined) {
    const fam = normalizarFamiliaSequencia(novo.marcador_familia);
    if (fam) novo.marcador_familia = fam; else delete novo.marcador_familia;
  } else {
    delete novo.marcador_familia;
  }
  if (novo.marcador_alinhamento !== undefined && !ALINHAMENTOS.has(novo.marcador_alinhamento)) delete novo.marcador_alinhamento;
  if (novo.marcador_cor !== undefined) { const c = corMarcadorValida(novo.marcador_cor); if (c) novo.marcador_cor = c; else delete novo.marcador_cor; }
  return novo;
}

/** Configuração de aparência (nível, tabulação, alinhamento, numeração) para listas escritas no texto do bloco. */
export function configListaDoBloco(bloco, estilo, padrao = {}) {
  const ef = marcadorEfetivo(bloco, estilo);
  const alin = estilo?.marcador_alinhamento ?? 'left';
  return {
    tipo: ef?.tipo || padrao.tipo || 'circulo',
    simbolo: ef?.simbolo || simboloValido(estilo?.marcador_simbolo) || '•',
    estiloNum: ef?.estiloNum || estilo?.marcador_estilo_num || 'decimal',
    separador: ef?.separador || estilo?.marcador_separador || 'ponto',
    nivel: inteiro(estilo?.marcador_nivel, 1, 5, 1),
    tabMm: Math.max(3, parseFloat(estilo?.marcador_tab_mm) || 7),
    alinhamento: ALINHAMENTOS.has(alin) ? alin : 'left',
    cor: corMarcadorValida(estilo?.marcador_cor),
    familia: normalizarFamiliaSequencia(bloco?.familia_sequencia || estilo?.marcador_familia)
  };
}

const attr = (atributos, nome) => new RegExp(`${nome}="([^"]*)"`, 'i').exec(atributos)?.[1];

/**
 * Quebra o HTML de um bloco que tem listas (<ul>/<ol>, uma por linha marcada com Enter) em segmentos: o texto fora das listas e
 * um item por <li>, já com o rótulo (cada lista pode ter o seu tipo; numeradas contam a partir de `numeroInicial`).
 * Serve ao PDF e ao Word, que não têm o CSS de listas do editor.
 */
export function segmentosDeLista(html, cfg, numeroInicial = 1) {
  const segmentos = [];
  const texto = String(html ?? '');
  const re = /<(ul|ol)([^>]*)>([\s\S]*?)<\/\1>/gi;
  let ultimo = 0;
  let m;
  const plano = (t) => { if (t.replace(/<br\s*\/?>|&nbsp;|\s/gi, '')) segmentos.push({ tipo: 'texto', html: t }); };
  while ((m = re.exec(texto))) {
    plano(texto.slice(ultimo, m.index));
    ultimo = m.index + m[0].length;
    const numerada = m[1].toLowerCase() === 'ol';
    const itensCfg = {
      ...cfg,
      tipo: numerada ? 'numero' : (attr(m[2], 'data-marcador') || (cfg.tipo !== 'numero' ? cfg.tipo : 'circulo')),
      estiloNum: attr(m[2], 'data-num-estilo') || cfg.estiloNum,
      separador: attr(m[2], 'data-num-sep') || cfg.separador
    };
    let n = numerada ? numeroInicial : 1;
    for (const li of m[3].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)) {
      segmentos.push({ tipo: 'item', html: li[1], cfg: itensCfg, rotulo: rotuloMarcador(itensCfg, n) });
      if (numerada) n += 1;
    }
  }
  plano(texto.slice(ultimo));
  return segmentos;
}

/**
 * Parágrafos do nível de cima de um HTML de bloco: o texto solto antes do 1º <div>/<p> e o conteúdo de cada <div>/<p> de fora
 * (o Enter do navegador cria um <div> por parágrafo). Parágrafos vazios ficam como '' (a função que chama decide se os mantém).
 */
export function paragrafosDoTopo(html) {
  const s = String(html ?? '');
  const partes = [];
  const re = /<(\/?)(div|p)\b[^>]*>/gi;
  let prof = 0, inicio = 0, m, solto = '';
  while ((m = re.exec(s))) {
    if (!m[1]) {
      if (prof === 0) { solto += s.slice(inicio, m.index); if (solto.replace(/<br\s*\/?>|&nbsp;|\s/gi, '')) partes.push(solto); solto = ''; inicio = m.index + m[0].length; }
      prof++;
    } else if (prof > 0) {
      prof--;
      if (prof === 0) { partes.push(s.slice(inicio, m.index)); inicio = m.index + m[0].length; }
    }
  }
  const resto = s.slice(inicio);
  if (resto.replace(/<br\s*\/?>|&nbsp;|\s/gi, '') || !partes.length) partes.push(resto);
  // parágrafo com parágrafos dentro ("A<div>B</div>", comum depois de colar ou de um item de lista): cada um vale por si
  return partes.flatMap(p => (/<(?:div|p)\b/i.test(p) ? paragrafosDoTopo(p) : [p]));
}

const vazioHtml = (t) => !String(t).replace(/<br\s*\/?>|&nbsp;|​|\s/gi, '');

/**
 * Bloco com estilo de marcador/numeração: cada parágrafo vira um item com o seu marcador. Sem lista no HTML, embrulha os
 * parágrafos numa <ul>/<ol>; com lista, um <li> que tenha vários parágrafos é separado em vários <li>.
 * `manterVazios`: no editor um parágrafo vazio continua (é onde o cursor está); na exportação ele some.
 */
export function separarItensDoMarcador(html, numerada = false, manterVazios = false) {
  const s = String(html ?? '');
  const itens = (conteudo) => {
    const ps = paragrafosDoTopo(conteudo);
    const ok = manterVazios ? ps : ps.filter(p => !vazioHtml(p));
    return ok.length ? ok : [manterVazios ? '<br>' : ''];
  };
  if (!/<(ul|ol)[\s>]/i.test(s)) {
    const tag = numerada ? 'ol' : 'ul';
    return `<${tag}>${itens(s).map(p => `<li>${p}</li>`).join('')}</${tag}>`;
  }
  return s.replace(/<li(\b[^>]*)>([\s\S]*?)<\/li>/gi, (_, at, conteudo) => itens(conteudo).map(p => `<li${at}>${p}</li>`).join(''));
}

/** Quantos itens com marcador o HTML do bloco tem (para a numeração corrida continuar no bloco seguinte). */
export const contarItensDoMarcador = (html) => Math.max(1, (separarItensDoMarcador(html).match(/<li\b/gi) || []).length);

/**
 * Para a exportação: HTML do bloco com um item por parágrafo, o número do 1º item deste pedaço e se o 1º item é o resto de um
 * item cortado na página anterior (sai sem rótulo). `textoOrigem`: texto do bloco inteiro quando `bloco` é um pedaço.
 */
export function itensDoBlocoComMarcador(bloco, html, marc, textoOrigem, anteriores = []) {
  const numerada = marc?.cfg?.tipo === 'numero';
  const saida = separarItensDoMarcador(html, numerada, false);
  if (!bloco?._frag?.continuaDaAnterior) return { html: saida, inicio: marc?.numero || 1, continua: false };
  return { html: saida, inicio: numeroDoPrimeiroItem(bloco, marc?.numero || 1, textoOrigem, anteriores), continua: !bloco._comeca_paragrafo };
}

/**
 * Número do 1º item de um pedaço de lista que continua da página anterior: soma os itens das páginas anteriores (um item
 * cortado ao meio conta uma vez só; `anteriores` = fragmentosAnteriores(bloco)). O 1º item, se é o resto de um item cortado, repete o número dele (e sai sem rótulo).
 */
export function numeroDoPrimeiroItem(bloco, numero = 1, textoOrigem, anteriores = []) {
  if (!anteriores.length) {
    // sem o registro dos pedaços: supõe que este é o último pedaço
    const total = contarItensDoMarcador(textoOrigem ?? bloco.texto);
    return numero + total - contarItensDoMarcador(bloco.texto);
  }
  let itens = 0;
  anteriores.forEach((f, i) => { itens += contarItensDoMarcador(f.texto) - (i > 0 && !f._comeca_paragrafo ? 1 : 0); });
  return numero + itens - (bloco._comeca_paragrafo ? 0 : 1);
}
