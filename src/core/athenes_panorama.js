// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Panorama bibliométrico de uma pasta da Bibliografia.
 *
 * Funções puras: recebem os registros já normalizados por `registrosReferencias()`
 * (athenes_relacoes.js) e devolvem os indicadores do painel "Panorama da pasta":
 * registros, exclusivos, pertinentes (2+ eixos), ano mediano, recentes, ritmo,
 * elite (3+ eixos), palavras-chave próprias, frentes, periódicos e países.
 */

export const CORES_EIXOS = ['#1F3A52', '#C8623F', '#7FA88A', '#E0A93B', '#7B4B7A', '#5B8DB8', '#9C8F6A', '#B5525C'];
const ANOS_RECENTES = 3;

const lista = v => Array.isArray(v) ? v : (v === undefined || v === null || v === '' ? [] : [v]);
export const normalizarTexto = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const escaparRegex = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Termos de busca de um eixo: "termos" separados por vírgula, ponto e vírgula ou linha; sem termos, vale o nome. */
export function termosDoEixo(eixo = {}) {
  const brutos = lista(eixo.termos).flatMap(t => String(t).split(/[,;\n]+/));
  const termos = brutos.map(t => normalizarTexto(t).trim()).filter(Boolean);
  if (!termos.length && eixo.nome) termos.push(normalizarTexto(eixo.nome).trim());
  return [...new Set(termos)];
}

function textoDoRegistro(reg) {
  const f = reg?.fields || {}, t = reg?.text || {};
  return normalizarTexto([t.title || f.title, lista(f.keywords).join(' ; '), lista(f.tags).join(' ; '), t.abstract].filter(Boolean).join(' \n '));
}

/** Um termo vale como início de palavra: "acoustic" encontra "acoustics" e "acoustical", mas não "nonacoustic". */
function compilarEixos(eixos = []) {
  return eixos.map(eixo => {
    const termos = termosDoEixo(eixo);
    return termos.length ? new RegExp(`(?:^|[^a-z0-9])(?:${termos.map(escaparRegex).join('|')})`) : null;
  });
}

/** Índices dos eixos que o registro toca. */
export function eixosDoRegistro(reg, eixos = [], compilados = compilarEixos(eixos)) {
  const texto = textoDoRegistro(reg);
  return compilados.flatMap((re, i) => re && re.test(texto) ? [i] : []);
}

export function mediana(nums = []) {
  const v = nums.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : Math.round((v[m - 1] + v[m]) / 2);
}

const anoDoRegistro = reg => {
  const n = Number(String(reg?.fields?.year || reg?.meta?.year || '').match(/\d{4}/)?.[0]);
  return Number.isFinite(n) && n > 0 ? n : null;
};
const pct = (n, total) => total ? Math.round((n / total) * 100) : 0;

/** Normaliza DOI para chave de cache: minúsculo, sem prefixo de URL. */
export function normalizarDoi(doi) {
  return String(doi || '').trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '').toLowerCase();
}

function contarValores(registros, extrair, { excluir = [] } = {}) {
  const fora = new Set(excluir.map(normalizarTexto));
  const mapa = new Map();
  for (const reg of registros) {
    const vistos = new Set();
    for (const bruto of lista(extrair(reg))) {
      const rotulo = String(bruto ?? '').trim();
      const chave = normalizarTexto(rotulo);
      if (!rotulo || fora.has(chave) || vistos.has(chave)) continue;
      vistos.add(chave);
      const atual = mapa.get(chave) || { rotulo, n: 0 };
      atual.n++;
      mapa.set(chave, atual);
    }
  }
  return [...mapa.values()].sort((a, b) => b.n - a.n || a.rotulo.localeCompare(b.rotulo, 'pt-BR'));
}

const temasDoRegistro = reg => [...lista(reg?.fields?.keywords), ...lista(reg?.fields?.tags)];

/**
 * Palavras-chave mais características da pasta: frequentes nela e proporcionalmente mais
 * comuns do que no resto da biblioteca (razão de frequências). Sem biblioteca de referência,
 * ficam as mais frequentes.
 */
export function palavrasChaveProprias(registros = [], todos = [], { limite = 6, excluir = [] } = {}) {
  const daPasta = contarValores(registros, temasDoRegistro, { excluir });
  const minimo = Math.max(2, Math.ceil(registros.length * 0.03));
  const candidatas = daPasta.filter(t => t.n >= minimo);
  const base = todos.length > registros.length ? todos : null;
  if (!base) return candidatas.slice(0, limite).map(t => t.rotulo);
  const geral = new Map(contarValores(base, temasDoRegistro).map(t => [normalizarTexto(t.rotulo), t.n]));
  return candidatas
    .map(t => {
      const razao = (t.n / registros.length) / (Math.max(t.n, geral.get(normalizarTexto(t.rotulo)) || 0) / base.length);
      return { ...t, nota: razao * Math.log(1 + t.n) };
    })
    .sort((a, b) => b.nota - a.nota || b.n - a.n)
    .slice(0, limite)
    .map(t => t.rotulo);
}

/**
 * @param {Array} registrosPasta registros da pasta (com subpastas)
 * @param {Object} opcoes
 *  - todos: registros de toda a biblioteca (palavras-chave próprias)
 *  - idsSubarvore: Set com a pasta e suas subpastas (exclusivos); null em "Todas"
 *  - eixos: [{nome, termos}]
 *  - janela: {de, ate} anos inclusivos (opcional)
 *  - anoAtual
 *  - campoFrentes / excluirFrentes: campo de `fields` usado nas frentes de pesquisa
 *  - paisesPorDoi: Map doi -> {paises:[códigos], instituicoesBR:[nomes]}
 */
export function calcularPanorama(registrosPasta = [], opcoes = {}) {
  const {
    todos = [], idsSubarvore = null, eixos = [], janela = null,
    anoAtual = new Date().getFullYear(), campoFrentes = 'tags', excluirFrentes = [], paisesPorDoi = null
  } = opcoes;
  const de = Number(janela?.de) || null, ate = Number(janela?.ate) || null;
  const naJanela = reg => {
    if (!de && !ate) return true;
    const ano = anoDoRegistro(reg);
    return ano !== null && (!de || ano >= de) && (!ate || ano <= ate);
  };
  const registros = registrosPasta.filter(naJanela);
  const total = registros.length;
  const eixosValidos = eixos.filter(e => termosDoEixo(e).length);
  const compilados = compilarEixos(eixosValidos);
  const toques = new Map(registros.map(reg => [reg, eixosValidos.length ? eixosDoRegistro(reg, eixosValidos, compilados) : []]));
  const ehPertinente = reg => toques.get(reg).length >= 2;
  const comEixos = eixosValidos.length > 0;

  const anos = registros.map(anoDoRegistro).filter(a => a !== null);
  const recentesDesde = anoAtual - (ANOS_RECENTES - 1);
  const recentes = anos.filter(a => a >= recentesDesde && a <= anoAtual).length;
  const inicioBase = de || (anos.length ? Math.min(...anos) : null);
  const anosBase = inicioBase !== null ? recentesDesde - inicioBase : 0;
  const naBase = anos.filter(a => a < recentesDesde && (!inicioBase || a >= inicioBase)).length;
  const ritmo = anosBase > 0 && naBase > 0 ? Math.round(((recentes / ANOS_RECENTES) / (naBase / anosBase)) * 10) / 10 : null;

  const porAnoMapa = new Map();
  for (const reg of registros) {
    const ano = anoDoRegistro(reg);
    if (ano === null) continue;
    const item = porAnoMapa.get(ano) || { ano, pertinentes: 0, outros: 0 };
    if (comEixos && ehPertinente(reg)) item.pertinentes++; else item.outros++;
    porAnoMapa.set(ano, item);
  }
  const porAno = [];
  if (porAnoMapa.size) {
    const primeiro = Math.max(de || -Infinity, Math.min(...porAnoMapa.keys()));
    const ultimo = Math.min(ate || Infinity, Math.max(anoAtual, ...porAnoMapa.keys()));
    for (let a = primeiro; a <= ultimo; a++) porAno.push(porAnoMapa.get(a) || { ano: a, pertinentes: 0, outros: 0 });
  }

  const porEixo = eixosValidos.map((eixo, i) => {
    const n = registros.filter(reg => toques.get(reg).includes(i)).length;
    return { nome: String(eixo.nome || termosDoEixo(eixo)[0]), cor: eixo.cor || CORES_EIXOS[i % CORES_EIXOS.length], n, pct: pct(n, total) };
  });
  const semEixo = registros.filter(reg => !toques.get(reg).length).length;
  const pertinentes = comEixos ? registros.filter(ehPertinente).length : null;
  const elite = eixosValidos.length >= 3 ? registros.filter(reg => toques.get(reg).length >= 3).length : null;

  const exclusivos = idsSubarvore
    ? registros.filter(reg => {
      const ids = lista(reg?.meta?.folderIds).map(String);
      return ids.length > 0 && ids.every(id => idsSubarvore.has(id));
    }).length
    : null;

  const frentes = contarValores(registros, reg => reg?.fields?.[campoFrentes], { excluir: excluirFrentes })
    .slice(0, 3).map(f => ({ ...f, pct: pct(f.n, total) }));
  const periodicos = contarValores(registros, reg => reg?.fields?.venue).slice(0, 3);

  let paises = null;
  if (paisesPorDoi) {
    const comDoi = registros.filter(reg => normalizarDoi(reg?.fields?.doi));
    const comDados = comDoi.filter(reg => paisesPorDoi.has(normalizarDoi(reg.fields.doi)));
    const dados = reg => paisesPorDoi.get(normalizarDoi(reg?.fields?.doi)) || null;
    const lista_ = contarValores(comDados, reg => dados(reg)?.paises || []).map(p => ({ codigo: p.rotulo.toUpperCase(), n: p.n }));
    const doBrasil = comDados.filter(reg => (dados(reg)?.paises || []).some(c => String(c).toUpperCase() === 'BR'));
    paises = {
      comDoi: comDoi.length,
      comDados: comDados.length,
      lista: lista_,
      brasil: {
        n: doBrasil.length,
        pct: total ? Math.round((doBrasil.length / total) * 1000) / 10 : 0,
        pertinentes: comEixos ? doBrasil.filter(ehPertinente).length : null,
        instituicoes: contarValores(doBrasil, reg => dados(reg)?.instituicoesBR || []).slice(0, 3)
      }
    };
  }

  return {
    total,
    foraDaJanela: registrosPasta.length - total,
    semAno: total - anos.length,
    exclusivos,
    comEixos,
    pertinentes,
    pertinentesPct: pertinentes === null ? null : pct(pertinentes, total),
    elite,
    anoMediano: mediana(anos),
    recentesDesde,
    recentesPct: pct(recentes, total),
    ritmo,
    porAno,
    porEixo,
    semEixo: { n: semEixo, pct: pct(semEixo, total) },
    palavrasProprias: palavrasChaveProprias(registros, todos, { excluir: eixosValidos.map(e => e.nome).filter(Boolean) }),
    frentes,
    periodicos,
    paises
  };
}

/** Sugere eixos a partir dos temas mais frequentes da pasta (um termo por eixo). */
export function sugerirEixos(registros = [], { limite = 5 } = {}) {
  return contarValores(registros, temasDoRegistro).slice(0, limite).map(t => ({ nome: t.rotulo, termos: t.rotulo }));
}

/**
 * Busca no OpenAlex os países e as instituições brasileiras dos autores de cada DOI.
 * Envia apenas os DOIs (dados públicos). Devolve Map doi -> {paises, instituicoesBR}; DOIs
 * que o OpenAlex não conhece voltam com listas vazias e `naoEncontrado`, para não serem buscados de novo.
 */
export async function buscarPaisesOpenAlex(dois = [], { fetchImpl = fetch, lote = 50, aoProgredir = () => {} } = {}) {
  const unicos = [...new Set(dois.map(normalizarDoi).filter(d => d && /^10\.\S+$/.test(d) && !/[|,]/.test(d)))];
  const resultado = new Map();
  for (let i = 0; i < unicos.length; i += lote) {
    const grupo = unicos.slice(i, i + lote);
    const url = `https://api.openalex.org/works?filter=doi:${grupo.map(encodeURIComponent).join('|')}&per-page=${lote}&select=doi,authorships`;
    const resposta = await fetchImpl(url, { headers: { Accept: 'application/json' } });
    if (!resposta.ok) throw new Error(`O OpenAlex respondeu ${resposta.status}.`);
    const json = await resposta.json();
    for (const obra of json?.results || []) {
      const doi = normalizarDoi(obra?.doi);
      if (!doi) continue;
      const paises = new Set(), instituicoesBR = new Set();
      for (const autoria of obra.authorships || []) {
        for (const c of autoria.countries || []) if (c) paises.add(String(c).toUpperCase());
        for (const inst of autoria.institutions || []) {
          const pais = String(inst?.country_code || '').toUpperCase();
          if (pais) paises.add(pais);
          if (pais === 'BR' && inst.display_name) instituicoesBR.add(inst.display_name);
        }
      }
      resultado.set(doi, { paises: [...paises], instituicoesBR: [...instituicoesBR] });
    }
    for (const doi of grupo) if (!resultado.has(doi)) resultado.set(doi, { paises: [], instituicoesBR: [], naoEncontrado: true });
    aoProgredir(Math.min(i + lote, unicos.length), unicos.length);
  }
  return resultado;
}

const escSvg = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const FONTE = "font-family='Nunito, Segoe UI, sans-serif'";

/** Gráfico de colunas empilhadas: registros por ano (pertinentes x outros). */
export function svgRegistrosPorAno(porAno = [], { comEixos = true, titulo = 'Registros por ano' } = {}) {
  const L = 460, A = 300, m = { e: 40, d: 12, t: 58, b: 34 };
  const larg = L - m.e - m.d, alt = A - m.t - m.b;
  const maximo = Math.max(1, ...porAno.map(p => p.pertinentes + p.outros));
  const passo = maximo <= 5 ? 1 : maximo <= 12 ? 2 : maximo <= 30 ? 5 : maximo <= 60 ? 10 : maximo <= 150 ? 25 : 50;
  const topo = Math.ceil(maximo / passo) * passo;
  const y = v => m.t + alt - (v / topo) * alt;
  const n = porAno.length || 1, banda = larg / n, barra = Math.max(3, Math.min(34, banda * 0.72));
  const marcaAno = Math.max(1, Math.ceil(n / 6));
  const partes = [];
  for (let v = 0; v <= topo; v += passo) {
    partes.push(`<line x1='${m.e}' x2='${L - m.d}' y1='${y(v)}' y2='${y(v)}' stroke='#E6E1D6' stroke-width='1'/>`);
    partes.push(`<text x='${m.e - 8}' y='${y(v) + 4}' text-anchor='end' font-size='11' fill='#6B6B6B' ${FONTE}>${v}</text>`);
  }
  porAno.forEach((p, i) => {
    const x = m.e + i * banda + (banda - barra) / 2;
    const yP = y(p.pertinentes), yT = y(p.pertinentes + p.outros);
    if (p.outros) partes.push(`<rect x='${x}' y='${yT}' width='${barra}' height='${yP - yT}' fill='#E3D9C6'><title>${p.ano}: ${p.outros} outros</title></rect>`);
    if (p.pertinentes) partes.push(`<rect x='${x}' y='${yP}' width='${barra}' height='${y(0) - yP}' fill='#1F3A52'><title>${p.ano}: ${p.pertinentes} pertinentes</title></rect>`);
    if ((porAno.length - 1 - i) % marcaAno === 0) partes.push(`<text x='${x + barra / 2}' y='${A - m.b + 18}' text-anchor='middle' font-size='11' fill='#6B6B6B' ${FONTE}>${p.ano}</text>`);
  });
  const legenda = comEixos
    ? `<rect x='${m.e + 4}' y='28' width='10' height='10' fill='#E3D9C6'/><text x='${m.e + 20}' y='37' font-size='11' fill='#333' ${FONTE}>outros</text>
       <rect x='${m.e + 4}' y='43' width='10' height='10' fill='#1F3A52'/><text x='${m.e + 20}' y='52' font-size='11' fill='#333' ${FONTE}>pertinentes (2+ eixos)</text>`
    : '';
  const vazio = porAno.length ? '' : `<text x='${L / 2}' y='${A / 2}' text-anchor='middle' font-size='12' fill='#6B6B6B' ${FONTE}>Sem anos informados</text>`;
  return `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${L} ${A}' role='img' aria-label='${escSvg(titulo)}'><rect width='${L}' height='${A}' fill='#FFFFFF'/>
<text x='${m.e}' y='16' font-size='13' fill='#222' ${FONTE}>${escSvg(titulo)}</text>${legenda}${partes.join('')}
<line x1='${m.e}' x2='${L - m.d}' y1='${y(0)}' y2='${y(0)}' stroke='#9A9A9A'/>${vazio}</svg>`;
}

/** Barras horizontais: percentual de registros que toca cada eixo (+ nenhum eixo). */
export function svgRegistrosPorEixo(porEixo = [], semEixo = { pct: 0 }, { titulo = 'Registros que tocam cada eixo' } = {}) {
  const linhas = [...porEixo.map(e => ({ rotulo: e.nome, pct: e.pct, cor: e.cor })), { rotulo: 'nenhum eixo', pct: semEixo.pct || 0, cor: '#C9C3B6' }];
  const L = 460, rot = 132, linha = 30, topo = 34;
  const A = topo + linhas.length * linha + 10;
  const largMax = L - rot - 56;
  const partes = linhas.map((l, i) => {
    const yy = topo + i * linha;
    const w = Math.max(l.pct > 0 ? 2 : 0, (l.pct / 100) * largMax);
    const nome = l.rotulo.length > 20 ? l.rotulo.slice(0, 19) + '…' : l.rotulo;
    return `<text x='${rot - 10}' y='${yy + 15}' text-anchor='end' font-size='12' fill='#333' ${FONTE}><title>${escSvg(l.rotulo)}</title>${escSvg(nome)}</text>
<rect x='${rot}' y='${yy + 3}' width='${w}' height='17' fill='${escSvg(l.cor)}'/>
<text x='${rot + w + 6}' y='${yy + 15}' font-size='11' fill='#555' ${FONTE}>${l.pct}%</text>`;
  });
  return `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${L} ${A}' role='img' aria-label='${escSvg(titulo)}'><rect width='${L}' height='${A}' fill='#FFFFFF'/>
<text x='${rot}' y='16' font-size='13' fill='#222' ${FONTE}>${escSvg(titulo)}</text>${partes.join('')}</svg>`;
}
