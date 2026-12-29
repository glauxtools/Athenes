// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Motor de historico (Desfazer / Refazer) para a Estante de Referencias e o Estudio de Leitura/PDF.
 * Puro em ES Modules, reutilizando a normalizacao canonica de atalhos do Athenes.
 */
import { normalizarEvento, detectarMac } from './athenes_atalhos.js';
import { mesmoJson, copiarDado } from './athenes_comparar.js';

function clonarJsonSeguro(valor, fallback) {
  try {
    return JSON.parse(JSON.stringify(valor === undefined ? fallback : valor));
  } catch {
    return fallback;
  }
}

/** Mesmo conteúdo, em qualquer ordem de chaves (o banco reordena as chaves do que volta do servidor). */
export function mesmoEstado(a, b) {
  const canonico = (valor) => JSON.stringify(valor, (_, v) => (v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v));
  return canonico(a) === canonico(b);
}

export class HistoricoLinear {
  constructor({ limite = 50, estadoInicial = null } = {}) {
    this.limite = Math.max(2, Number(limite) || 50);
    this.pilha = [];
    this.indice = -1;
    if (estadoInicial !== null && estadoInicial !== undefined) {
      this.registrar(estadoInicial);
    }
  }

  registrar(estado) {
    const serializado = typeof estado === 'string' ? estado : JSON.stringify(estado);
    const ultimo = this.pilha[this.indice];
    if (this.indice >= 0 && (typeof ultimo === 'string' ? ultimo === serializado : mesmoJson(ultimo, JSON.parse(serializado)))) {
      return false;
    }
    return this._empilhar(serializado);
  }

  /**
   * Passo leve (ver `fotografarEstadoArtigo`): guarda o próprio objeto, que ninguém pode alterar depois. Só vira cópia se alguém desfizer
   * até ele; em texto, 50 passos de uma obra bem riscada ocupavam dezenas de MB e cada letra custava a obra inteira.
   */
  registrarRetrato(estado) {
    const ultimo = this.pilha[this.indice];
    if (this.indice >= 0 && mesmoJson(typeof ultimo === 'string' ? JSON.parse(ultimo) : ultimo, estado)) return false;
    return this._empilhar(estado);
  }

  _empilhar(passo) {
    if (this.indice < this.pilha.length - 1) {
      this.pilha = this.pilha.slice(0, this.indice + 1);
    }
    this.pilha.push(passo);
    if (this.pilha.length > this.limite) {
      const excesso = this.pilha.length - this.limite;
      this.pilha.splice(0, excesso);
    }
    this.indice = this.pilha.length - 1;
    return true;
  }

  podeDesfazer() {
    return this.indice > 0;
  }

  podeRefazer() {
    return this.indice >= 0 && this.indice < this.pilha.length - 1;
  }

  atual() {
    if (this.indice < 0 || this.indice >= this.pilha.length) return null;
    const passo = this.pilha[this.indice];
    return JSON.parse(typeof passo === 'string' ? passo : JSON.stringify(passo));
  }

  desfazer() {
    if (!this.podeDesfazer()) return null;
    this.indice -= 1;
    return this.atual();
  }

  refazer() {
    if (!this.podeRefazer()) return null;
    this.indice += 1;
    return this.atual();
  }
}

/** Estado da leitura de uma obra, com os objetos dela (quem guarda copia). A pasta fica de fora: quem a muda é a estante, e um Ctrl+Z na leitura a devolveria pela metade. */
function estadoDoArtigo(art) {
  if (!art) return null;
  const f = art.fichamento || {};
  return {
    id: art.id,
    titulo: art.titulo || '',
    autores: art.autores ?? '',
    ano: art.ano ?? '',
    resumo: art.resumo || '',
    resumoOriginal: art.resumoOriginal || '',
    publicacao: art.publicacao || '',
    volume: art.volume || '',
    numero: art.numero || '',
    paginas: art.paginas || '',
    doi: art.doi || '',
    chaveZotero: art.chaveZotero || '',
    driveFileName: art.driveFileName || '',
    driveFileId: art.driveFileId || '',
    tags: Array.isArray(art.tags) ? art.tags : [],
    palavrasChave: Array.isArray(art.palavrasChave) ? art.palavrasChave : [],
    corCapa: art.corCapa || '',
    status: art.status || '',
    statusLeitura: art.statusLeitura || '',
    variaveisPersonalizadas: art.variaveisPersonalizadas && typeof art.variaveisPersonalizadas === 'object' ? art.variaveisPersonalizadas : {},
    totalPaginas: art.totalPaginas ?? null,
    conteudoPaginasPdf: Array.isArray(art.conteudoPaginasPdf) ? art.conteudoPaginasPdf : [],
    fichamento: {
      resumoPessoal: f.resumoPessoal || '',
      metodologiaNotas: f.metodologiaNotas || '',
      citacoesMarcadas: Array.isArray(f.citacoesMarcadas) ? f.citacoesMarcadas : [],
      tracosPorPagina: f.tracosPorPagina && typeof f.tracosPorPagina === 'object' ? f.tracosPorPagina : {},
      grifosPorPagina: f.grifosPorPagina && typeof f.grifosPorPagina === 'object' ? f.grifosPorPagina : {},
      notasPagina: f.notasPagina && typeof f.notasPagina === 'object' ? f.notasPagina : {},
      porAnexo: f.porAnexo && typeof f.porAnexo === 'object' ? f.porAnexo : {},
      htmlGrifado: typeof f.htmlGrifado === 'string' ? f.htmlGrifado : ''
    }
  };
}

export const clonarEstadoArtigo = (art) => clonarJsonSeguro(estadoDoArtigo(art), null);

/** O mesmo estado, leve o bastante para tirar a cada letra: um risco pronto não muda mais, então as listas novas apontam para os mesmos riscos. */
export function fotografarEstadoArtigo(art) {
  if (!art) return null;
  const { tracosPorPagina, porAnexo, ...fichamento } = estadoDoArtigo(art).fichamento;
  const riscos = (mapa) => Object.fromEntries(Object.entries(mapa || {}).map(([pag, lista]) => [pag, Array.isArray(lista) ? lista.slice() : lista]));
  const camada = (c) => {
    if (!c?.tracosPorPagina) return copiarDado(c);
    const { tracosPorPagina: r, ...resto } = c;
    return { ...copiarDado(resto), tracosPorPagina: riscos(r) };
  };
  return {
    ...copiarDado({ ...estadoDoArtigo(art), fichamento: null }),
    fichamento: { ...copiarDado(fichamento), tracosPorPagina: riscos(tracosPorPagina), porAnexo: Object.fromEntries(Object.entries(porAnexo || {}).map(([id, c]) => [id, camada(c)])) }
  };
}

export function aplicarEstadoArtigo(art, snapshot) {
  if (!art || !snapshot) return art;
  art.titulo = snapshot.titulo || '';
  art.autores = clonarJsonSeguro(snapshot.autores ?? '', '');
  art.ano = snapshot.ano ?? '';
  art.resumo = snapshot.resumo || '';
  if (snapshot.resumoOriginal !== undefined) art.resumoOriginal = snapshot.resumoOriginal;
  if (snapshot.publicacao !== undefined) art.publicacao = snapshot.publicacao;
  if (snapshot.volume !== undefined) art.volume = snapshot.volume;
  if (snapshot.numero !== undefined) art.numero = snapshot.numero;
  if (snapshot.paginas !== undefined) art.paginas = snapshot.paginas;
  if (snapshot.doi !== undefined) art.doi = snapshot.doi;
  if (snapshot.chaveZotero !== undefined) art.chaveZotero = snapshot.chaveZotero;
  if (snapshot.driveFileName !== undefined) art.driveFileName = snapshot.driveFileName;
  if (snapshot.driveFileId !== undefined) art.driveFileId = snapshot.driveFileId;
  art.tags = clonarJsonSeguro(Array.isArray(snapshot.tags) ? snapshot.tags : [], []);
  if (Array.isArray(snapshot.palavrasChave)) art.palavrasChave = clonarJsonSeguro(snapshot.palavrasChave, []);
  if (snapshot.corCapa !== undefined) art.corCapa = snapshot.corCapa;
  if (snapshot.status !== undefined) art.status = snapshot.status;
  if (snapshot.statusLeitura !== undefined) art.statusLeitura = snapshot.statusLeitura;
  if (snapshot.variaveisPersonalizadas !== undefined) {
    art.variaveisPersonalizadas = clonarJsonSeguro(snapshot.variaveisPersonalizadas, {});
  }
  if (Array.isArray(snapshot.conteudoPaginasPdf)) {
    art.conteudoPaginasPdf = clonarJsonSeguro(snapshot.conteudoPaginasPdf, []);
  }
  if (snapshot.totalPaginas !== null && snapshot.totalPaginas !== undefined) {
    art.totalPaginas = snapshot.totalPaginas;
  }
  if (!art.fichamento) art.fichamento = {};
  const sf = snapshot.fichamento || {};
  art.fichamento.resumoPessoal = sf.resumoPessoal || '';
  art.fichamento.metodologiaNotas = sf.metodologiaNotas || '';
  art.fichamento.citacoesMarcadas = clonarJsonSeguro(Array.isArray(sf.citacoesMarcadas) ? sf.citacoesMarcadas : [], []);
  art.fichamento.tracosPorPagina = clonarJsonSeguro(sf.tracosPorPagina || {}, {});
  art.fichamento.grifosPorPagina = clonarJsonSeguro(sf.grifosPorPagina || {}, {});
  art.fichamento.notasPagina = clonarJsonSeguro(sf.notasPagina && typeof sf.notasPagina === 'object' ? sf.notasPagina : {}, {});
  art.fichamento.porAnexo = clonarJsonSeguro(sf.porAnexo && typeof sf.porAnexo === 'object' ? sf.porAnexo : {}, {});
  art.fichamento.htmlGrifado = typeof sf.htmlGrifado === 'string' ? sf.htmlGrifado : '';
  return art;
}

/* ==========================================================================
   Estante: desfazer por diferença
   ========================================================================== */

const jsonDe = (valor) => JSON.stringify(valor ?? {});

function campoSimples(chave) {
  return {
    ler: (obra) => ({ valor: obra[chave] }),
    igual: (a, b) => jsonDe(a) === jsonDe(b),
    gravar: (obra, lido) => { if (lido.valor === undefined) delete obra[chave]; else obra[chave] = lido.valor; }
  };
}

function gravarChaves(obra, chaves, lido) {
  for (const chave of chaves) {
    if (lido[chave] === undefined) delete obra[chave];
    else obra[chave] = clonarJsonSeguro(lido[chave], null);
  }
}

/**
 * O que o Ctrl+Z da estante desfaz numa obra. Cada ação diz quais destes mudou; o resto da obra (PDF, anotações da leitura,
 * dados do Zotero) nunca é tocado. Os carimbos próprios (nota, variáveis, pasta) recebem a hora do desfazer: sem isso, na
 * sincronização o valor desfeito voltaria do servidor.
 */
const CAMPOS_DA_ESTANTE = {
  pasta: {
    ler: (obra) => ({ pastaId: obra.pastaId, pastasIds: obra.pastasIds, pastaEscolhidaNoAthenes: obra.pastaEscolhidaNoAthenes }),
    igual: (a, b) => (a.pastaId || '') === (b.pastaId || ''),
    gravar: (obra, lido, agora) => { gravarChaves(obra, ['pastaId', 'pastasIds', 'pastaEscolhidaNoAthenes'], lido); obra.pastaEscolhidaEm = agora; }
  },
  status: campoSimples('statusLeitura'),
  cor: campoSimples('corCapa'),
  nota: {
    ler: (obra) => ({ resumoPessoal: obra.fichamento?.resumoPessoal || '', pinnedNotes: obra.pinnedNotes }),
    igual: (a, b) => a.resumoPessoal === b.resumoPessoal,
    gravar: (obra, lido, agora) => {
      gravarChaves(obra, ['pinnedNotes'], lido);
      obra.fichamento = { ...(obra.fichamento || {}), resumoPessoal: lido.resumoPessoal, atualizadoEm: agora };
    }
  },
  variaveis: {
    ler: (obra) => ({ valor: obra.variaveisPersonalizadas || {} }),
    igual: (a, b) => jsonDe(a) === jsonDe(b),
    gravar: (obra, lido, agora) => { obra.variaveisPersonalizadas = clonarJsonSeguro(lido.valor, {}); obra.variaveisAtualizadoEm = agora; }
  }
};

const DADOS_DA_OBRA = ['titulo', 'autores', 'ano', 'resumo', 'publicacao', 'volume', 'numero', 'paginas', 'doi', 'tags', 'palavrasChave', 'driveFileId'];

/** O que há de conteúdo na obra (ficha, PDF, anotações): se mudou desde que ela entrou, o desfazer não a leva embora. */
function trabalhoNaObra(obra) {
  const f = obra?.fichamento || {};
  const comItens = (mapa) => Object.fromEntries(Object.entries(mapa || {}).filter(([, v]) => Array.isArray(v) && v.length));
  return jsonDe({
    dados: DADOS_DA_OBRA.map(chave => obra?.[chave] || ''),
    resumo: f.resumoPessoal || '', metodologia: f.metodologiaNotas || '', citacoes: f.citacoesMarcadas || [],
    tracos: comItens(f.tracosPorPagina), grifos: comItens(f.grifosPorPagina), notas: comItens(f.notasPagina),
    grifadas: (obra?.conteudoPaginasPdf || []).filter(p => p?.htmlGrifado || p?.extra),
    fixadas: obra?.pinnedNotes || [], variaveis: obra?.variaveisPersonalizadas || {}
  });
}

/** Ids das obras com a mesma chave do Zotero (a chave pode se repetir em obras diferentes). */
const gemeasDa = (obra, artigos) => (obra?.chaveZotero
  ? artigos.filter(a => a?.chaveZotero === obra.chaveZotero && a.zoteroBiblioteca === obra.zoteroBiblioteca && String(a.id) !== String(obra.id)).map(a => String(a.id))
  : []);

function acharPastaComPai(lista, id, pai = null) {
  for (let indice = 0; indice < (lista || []).length; indice++) {
    const pasta = lista[indice];
    if (pasta?.id === id) return { pasta, pai, lista, indice };
    const dentro = acharPastaComPai(pasta?.subpastas, id, pasta);
    if (dentro) return dentro;
  }
  return null;
}

const idsDaPasta = (pasta) => [String(pasta.id), ...(pasta.subpastas || []).flatMap(idsDaPasta)];
const obraEstaEm = (obra, ids) => (obra?.pastasIds?.length ? obra.pastasIds : [obra?.pastaId]).some(id => ids.has(String(id)));

/**
 * Desfazer/refazer da estante. Em vez de guardar a biblioteca inteira e colocá-la de volta (o que apagava no servidor toda obra
 * que o estado guardado não conhecia), guarda só o que cada ação mudou e aplica essa diferença sobre a biblioteca de agora:
 *  - obra só sai se o passo a criou (e se ninguém escreveu nela depois); obra só volta se foi este histórico que a tirou;
 *  - um campo só volta se ainda está como o passo deixou (se mudou depois, aqui ou em outro aparelho, fica como está);
 *  - o que chega sem ação da pessoa (servidor, Zotero, leitura) entra por `acolher`: não vira passo.
 */
export class HistoricoCatalogo {
  constructor({ limite = 50, artigos = [], pastas = [] } = {}) {
    this.limite = Math.max(2, Number(limite) || 50);
    this.passos = [];
    this.indice = 0; // quantos passos estão aplicados
    this.acolher(artigos, pastas);
  }

  podeDesfazer() { return this.indice > 0; }

  podeRefazer() { return this.indice < this.passos.length; }

  /** A biblioteca mudou sem ação da pessoa: passa a ser o ponto de partida do próximo passo. */
  acolher(artigos, pastas) {
    this.obras = new Map();
    (artigos || []).forEach((obra, posicao) => {
      if (!obra?.id) return;
      const campos = Object.fromEntries(Object.entries(CAMPOS_DA_ESTANTE).map(([nome, campo]) => [nome, jsonDe(campo.ler(obra))]));
      this.obras.set(String(obra.id), { campos, posicao });
    });
    this.pastas = clonarJsonSeguro(Array.isArray(pastas) ? pastas : [], []);
  }

  /**
   * Registra uma ação já feita. `acao`:
   *  - campos: nomes de CAMPOS_DA_ESTANTE que ela mudou; obras: ids das obras mexidas (sem isso, procura em todas)
   *  - criadas: ids das obras que ela pôs na biblioteca; removidas: as obras (objetos) que ela tirou
   *  - pastasCriadas / pastasRemovidas: ids; camposPasta: { id, campos: ['nome' | 'cor'] }
   */
  registrar(artigos, pastas, acao = {}) {
    const passo = { campos: [], obras: [], pastas: [], camposPasta: [] };
    const porId = new Map((artigos || []).filter(a => a?.id).map(a => [String(a.id), a]));
    const alvos = acao.obras ? acao.obras.map(String) : [...porId.keys()];
    for (const nome of acao.campos || []) {
      const campo = CAMPOS_DA_ESTANTE[nome];
      for (const id of alvos) {
        const antes = this.obras.get(id)?.campos[nome], obra = porId.get(id);
        if (antes === undefined || !obra) continue;
        const depois = jsonDe(campo.ler(obra));
        if (depois !== antes) passo.campos.push({ id, nome, antes: JSON.parse(antes), depois: JSON.parse(depois) });
      }
    }
    for (const id of (acao.criadas || []).map(String)) {
      const obra = porId.get(id);
      if (obra && !this.obras.has(id)) passo.obras.push({ id, criou: true, obra, fora: false, gemeas: [], posicao: artigos.indexOf(obra), trabalho: trabalhoNaObra(obra) });
    }
    for (const obra of acao.removidas || []) {
      const id = String(obra?.id || '');
      if (!this.obras.has(id) || porId.has(id)) continue;
      passo.obras.push({ id, criou: false, obra, fora: true, gemeas: gemeasDa(obra, artigos), posicao: this.obras.get(id).posicao, trabalho: trabalhoNaObra(obra) });
    }
    for (const id of acao.pastasCriadas || []) {
      const achada = acharPastaComPai(pastas, id);
      if (achada && !acharPastaComPai(this.pastas, id)) passo.pastas.push(this._anotarPasta(achada, { criou: true, fora: false }));
    }
    for (const id of acao.pastasRemovidas || []) {
      const achada = acharPastaComPai(this.pastas, id);
      if (achada && !acharPastaComPai(pastas, id)) passo.pastas.push(this._anotarPasta(achada, { criou: false, fora: true }));
    }
    for (const nome of acao.camposPasta?.campos || []) {
      const { id } = acao.camposPasta;
      const antes = acharPastaComPai(this.pastas, id)?.pasta?.[nome], depois = acharPastaComPai(pastas, id)?.pasta?.[nome];
      if (antes !== depois) passo.camposPasta.push({ id, nome, antes, depois });
    }
    this.acolher(artigos, pastas);
    if (!Object.values(passo).some(lista => lista.length)) return false;
    this.passos.splice(this.indice, Infinity, passo);
    if (this.passos.length > this.limite) this.passos.splice(0, this.passos.length - this.limite);
    this.indice = this.passos.length;
    return true;
  }

  _anotarPasta({ pasta, pai, indice }, estado) {
    return { id: pasta.id, copia: clonarJsonSeguro(pasta, {}), paiId: pai?.id || null, posicao: indice, ...estado };
  }

  /** Muda `artigos` e `pastas` no lugar. Devolve null (sem passo) ou { mudou, pastasMudaram, mantidas }, com `devolvidas`
   *  e `retiradas` se pastas voltaram ou saíram: quem chama precisa registrá-las, senão o servidor desfaz o que foi feito aqui. */
  desfazer(artigos, pastas, agora) {
    if (!this.podeDesfazer()) return null;
    return this._aplicar(this.passos[--this.indice], 'antes', artigos, pastas, agora);
  }

  refazer(artigos, pastas, agora) {
    if (!this.podeRefazer()) return null;
    return this._aplicar(this.passos[this.indice++], 'depois', artigos, pastas, agora);
  }

  _aplicar(passo, lado, artigos, pastas, agora = new Date().toISOString()) {
    const r = { mudou: false, pastasMudaram: false, mantidas: 0 };
    const deOnde = lado === 'antes' ? 'depois' : 'antes';
    const tirarQuandoCriou = lado === 'antes';
    for (const p of passo.pastas) if (p.criou !== tirarQuandoCriou && p.fora) this._devolverPasta(p, pastas, r);
    for (const o of passo.obras) {
      if (o.criou === tirarQuandoCriou) this._tirarObra(o, artigos, r);
      else if (o.fora) this._devolverObra(o, artigos, r);
    }
    for (const m of passo.campos) {
      const campo = CAMPOS_DA_ESTANTE[m.nome], obra = artigos.find(a => String(a?.id) === m.id);
      if (!obra || !campo.igual(campo.ler(obra), m[deOnde])) continue;
      campo.gravar(obra, m[lado], agora);
      r.mudou = true;
    }
    for (const m of passo.camposPasta) {
      const pasta = acharPastaComPai(pastas, m.id)?.pasta;
      if (!pasta || pasta[m.nome] !== m[deOnde]) continue;
      if (m[lado] === undefined) delete pasta[m.nome]; else pasta[m.nome] = m[lado];
      pasta[`${m.nome}Em`] = agora;
      r.mudou = r.pastasMudaram = true;
    }
    for (const p of passo.pastas) if (p.criou === tirarQuandoCriou) this._tirarPasta(p, artigos, pastas, r);
    this.acolher(artigos, pastas);
    return r;
  }

  _tirarObra(o, artigos, r) {
    const i = artigos.findIndex(a => String(a?.id) === o.id);
    if (i < 0) return; // já saiu por outro caminho: não é este histórico que a devolve
    if (trabalhoNaObra(artigos[i]) !== o.trabalho) { r.mantidas++; return; }
    o.obra = artigos[i];
    o.fora = true;
    artigos.splice(i, 1);
    o.gemeas = gemeasDa(o.obra, artigos);
    r.mudou = true;
  }

  _devolverObra(o, artigos, r) {
    o.fora = false;
    // já está aqui, ou o Zotero a trouxe de novo com outro id enquanto estava fora
    if (artigos.some(a => String(a?.id) === o.id) || gemeasDa(o.obra, artigos).some(id => !o.gemeas.includes(id))) return;
    artigos.splice(Math.min(o.posicao, artigos.length), 0, o.obra);
    r.mudou = true;
  }

  _tirarPasta(p, artigos, pastas, r) {
    const achada = acharPastaComPai(pastas, p.id);
    if (!achada) return;
    const conhecidas = new Set(idsDaPasta(p.copia)), deAgora = new Set(idsDaPasta(achada.pasta));
    if ([...deAgora].some(id => !conhecidas.has(id)) || artigos.some(a => obraEstaEm(a, deAgora))) { r.mantidas++; return; } // já tem coisa dentro
    p.copia = clonarJsonSeguro(achada.pasta, {});
    p.fora = true;
    achada.lista.splice(achada.indice, 1);
    (r.retiradas ||= []).push(achada.pasta);
    r.mudou = r.pastasMudaram = true;
  }

  _devolverPasta(p, pastas, r) {
    p.fora = false;
    if (acharPastaComPai(pastas, p.id)) return;
    const pai = p.paiId ? acharPastaComPai(pastas, p.paiId)?.pasta : null;
    if (p.paiId && !pai) return;
    const lista = pai ? (pai.subpastas ||= []) : pastas;
    const pasta = clonarJsonSeguro(p.copia, {});
    lista.splice(Math.min(p.posicao, lista.length), 0, pasta);
    (r.devolvidas ||= []).push(pasta);
    r.mudou = r.pastasMudaram = true;
  }
}

export function deveIgnorarAtalhoHistoricoEmElemento(target) {
  if (!target || typeof target !== 'object') return false;
  const tag = String(target.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  if (typeof target.closest === 'function') {
    if (target.closest('[contenteditable="true"]')) return true;
  }
  return false;
}

export function classificarAtalhoHistorico(e, mac = detectarMac()) {
  if (!e) return null;
  if (deveIgnorarAtalhoHistoricoEmElemento(e.target)) return null;
  const canonico = normalizarEvento(e, mac);
  if (canonico === 'Mod+Z') return 'desfazer';
  if (canonico === 'Mod+Shift+Z' || canonico === 'Mod+Y') return 'refazer';
  return null;
}
