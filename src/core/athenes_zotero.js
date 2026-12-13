// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Cliente de Integração com Zotero Web API v3 e Biblioteca de Leitura.
 * Gerencia coleções sincronizadas, metadados, busca em tempo real, notas filhas e fichamento pessoal.
 */

import { parseBibTeX } from './athenes_bibliografia.js';
import { organizarFilhosZotero } from './athenes_zotero_anexos_notas.js';
import { blobEhPdf } from './athenes_pdf_identificadores.js';

const ZOTERO_API_BASE = 'https://api.zotero.org';

/**
 * Separa as coleções que estão na Lixeira do Zotero ("deleted" na API, desde o Zotero 7) e todas as filhas delas. O Zotero Desktop
 * as esconde; sem este filtro elas apareciam no Athenes como pastas que "não existem" no Zotero.
 */
export function separarColecoesDaLixeira(colecoesBrutas) {
  const lista = Array.isArray(colecoesBrutas) ? colecoesBrutas : [];
  const naLixeira = new Set(lista.filter(c => c?.key && c.data?.deleted).map(c => c.key));
  let achouMais = naLixeira.size > 0;
  while (achouMais) {
    achouMais = false;
    for (const c of lista) {
      const pai = c?.data?.parentCollection;
      if (c?.key && pai && naLixeira.has(pai) && !naLixeira.has(c.key)) { naLixeira.add(c.key); achouMais = true; }
    }
  }
  return { ativas: lista.filter(c => c?.key && !naLixeira.has(c.key)), naLixeira };
}

/** A obra continua na biblioteca; só deixa de pertencer às coleções que estão na Lixeira do Zotero. */
export function tirarColecoesDaLixeira(item, naLixeira) {
  if (!item || !naLixeira?.size || !Array.isArray(item.colecoes)) return item;
  const colecoes = item.colecoes.filter(key => !naLixeira.has(key));
  return colecoes.length === item.colecoes.length ? item : { ...item, colecoes };
}

export class ZoteroClient {
  constructor(config = {}) {
    this.userId = config.userId ? String(config.userId).trim() : '';
    this.apiKey = config.apiKey ? String(config.apiKey).trim() : '';
    this.username = config.username || '';
    this.isGroup = Boolean(config.isGroup);
    this.colecoesSincronizadas = config.colecoesSincronizadas || [];
    this.cacheItens = new Map();
    this.ultimoSync = null;
  }

  /**
   * Cabeçalhos HTTP padrão para chamadas à API do Zotero
   */
  getHeaders(extra = {}) {
    const headers = {
      'Zotero-API-Version': '3',
      'Accept': 'application/json',
      ...extra
    };
    if (this.apiKey) {
      headers['Zotero-API-Key'] = this.apiKey;
    }
    return headers;
  }

  /**
   * URL base do usuário ou grupo
   */
  getBaseUrl() {
    const tipo = this.isGroup ? 'groups' : 'users';
    return `${ZOTERO_API_BASE}/${tipo}/${encodeURIComponent(this.userId)}`;
  }

  /**
   * Se o usuário informou apenas a API Key, descobre automaticamente o userID via endpoint /keys/{key}
   */
  async garantirUserId() {
    if (this.userId) return this.userId;
    if (!this.apiKey) return '';
    const info = await this.testarConexao();
    if (info.ok && info.usuarioId) {
      this.userId = String(info.usuarioId);
      this.username = info.nomeUsuario || '';
      return this.userId;
    }
    return '';
  }

  /**
   * Testa a validade das credenciais e retorna os privilégios da chave (descobrindo o userID automaticamente)
   */
  async testarConexao() {
    if (!this.apiKey) {
      return { ok: false, mensagem: 'Informe a Chave de API (API Key) do Zotero.' };
    }

    try {
      const url = `${ZOTERO_API_BASE}/keys/${encodeURIComponent(this.apiKey)}`;
      const res = await fetch(url, { headers: this.getHeaders() });
      if (!res.ok) {
        return { ok: false, status: res.status, mensagem: `Falha na autenticação (${res.status}). Verifique a chave.` };
      }
      const dados = await res.json();
      if (dados.userID) {
        this.userId = String(dados.userID);
      }
      if (dados.username) {
        this.username = dados.username;
      }
      return {
        ok: true,
        usuarioId: dados.userID ? String(dados.userID) : this.userId,
        nomeUsuario: dados.displayName || dados.username || `Usuário #${dados.userID || this.userId}`,
        acesso: dados.access || {}
      };
    } catch (err) {
      return { ok: false, mensagem: `Erro de rede ao conectar com Zotero: ${err.message}` };
    }
  }

  /**
   * Lista as coleções (pastas) disponíveis na biblioteca
   */
  async listarColecoes() {
    await this.garantirUserId();
    if (!this.userId) return [];

    try {
      const dados = [];
      for (let pg = 0; pg < 20; pg++) { // 100 por vez
        const res = await fetch(`${this.getBaseUrl()}/collections?limit=100&start=${dados.length}`, { headers: this.getHeaders() });
        if (!res.ok) throw new Error(`Erro ao listar coleções (${res.status})`);
        const parte = await res.json();
        if (!Array.isArray(parte) || !parte.length) break;
        dados.push(...parte);
        if (parte.length < 100) break;
      }

      return dados.map(item => ({
        key: item.key,
        nome: item.data?.name || 'Coleção sem nome',
        parentCollection: item.data?.parentCollection || false,
        totalItens: item.meta?.numItems || 0
      }));
    } catch (err) {
      console.warn('Athenes Zotero — aviso ao listar coleções:', err);
      return [];
    }
  }

  /** Leitura completa de uma única biblioteca, sem recorrer a cache ou grupos. */
  async lerBibliotecaParaEspelho({ fetchImpl = globalThis.fetch, versaoConhecida } = {}) {
    await this.garantirUserId();
    if (!this.userId) throw new Error('Conecte a biblioteca do Zotero.');
    const biblioteca = this.getBaseUrl();
    let versao = '';
    const CONCORRENCIA = 4;
    const ler = async caminho => {
      const dados = [];
      const chaves = new Set();
      const processarPagina = (res, pagina) => {
        const versaoPagina = res.headers?.get('Last-Modified-Version') || '';
        if (versao && versaoPagina && versao !== versaoPagina) throw new Error('A biblioteca do Zotero mudou durante a leitura. Sincronize novamente.');
        versao ||= versaoPagina;
        if (!Array.isArray(pagina)) throw new Error('O Zotero retornou uma lista inválida.');
        for (const item of pagina) {
          if (!item?.key || chaves.has(item.key)) throw new Error('O Zotero retornou uma lista inconsistente. Sincronize novamente.');
          chaves.add(item.key);
          dados.push(item);
        }
      };

      const condicional = caminho === 'collections' && versaoConhecida?.biblioteca === biblioteca && versaoConhecida.versao;
      const res0 = await fetchImpl(`${biblioteca}/${caminho}?limit=100&start=0`, {
        headers: this.getHeaders(condicional ? { 'If-Modified-Since-Version': condicional } : {})
      });
      if (condicional && res0.status === 304) return null;
      if (!res0.ok) throw new Error(`O Zotero respondeu ${res0.status} ao ler a biblioteca.`);
      const pagina0 = await res0.json();
      processarPagina(res0, pagina0);
      const totalHeader = res0.headers?.get('Total-Results');
      const totalNum = totalHeader != null ? Number(totalHeader) : null;
      if (totalNum != null && dados.length === totalNum) return dados;
      if (pagina0.length < 100) {
        if (totalNum != null) throw new Error('O Zotero retornou uma lista incompleta. Sincronize novamente.');
        return dados;
      }

      if (totalNum != null && totalNum > dados.length) {
        const starts = [];
        for (let st = dados.length; st < totalNum; st += 100) starts.push(st);
        for (let i = 0; i < starts.length; i += CONCORRENCIA) {
          const lote = starts.slice(i, i + CONCORRENCIA);
          const respostas = await Promise.all(lote.map(async (st) => {
            const r = await fetchImpl(`${biblioteca}/${caminho}?limit=100&start=${st}`, { headers: this.getHeaders() });
            if (!r.ok) throw new Error(`O Zotero respondeu ${r.status} ao ler a biblioteca.`);
            return { res: r, pagina: await r.json() };
          }));
          for (const { res: r, pagina } of respostas) processarPagina(r, pagina);
        }
        if (dados.length !== totalNum) throw new Error('O Zotero retornou uma lista incompleta. Sincronize novamente.');
        return dados;
      }

      while (true) {
        const res = await fetchImpl(`${biblioteca}/${caminho}?limit=100&start=${dados.length}`, { headers: this.getHeaders() });
        if (!res.ok) throw new Error(`O Zotero respondeu ${res.status} ao ler a biblioteca.`);
        const pagina = await res.json();
        processarPagina(res, pagina);
        const total = res.headers?.get('Total-Results');
        if (total != null && dados.length === Number(total)) return dados;
        if (pagina.length < 100) {
          if (total != null) throw new Error('O Zotero retornou uma lista incompleta. Sincronize novamente.');
          return dados;
        }
      }
    };
    const colecoesBrutas = await ler('collections');
    if (!colecoesBrutas) return null;
    // Coleções na Lixeira do Zotero (e as filhas delas) não viram pastas: o Zotero Desktop também as esconde
    const { ativas, naLixeira } = separarColecoesDaLixeira(colecoesBrutas);
    const colecoes = ativas.map(item => ({ key: item.key, nome: item.data?.name || 'Coleção sem nome', parentCollection: item.data?.parentCollection || false }));
    const itens = (await ler('items/top')).filter(item => !['note', 'annotation'].includes(item.data?.itemType) && !item.data?.parentItem && !item.data?.deleted)
      .map(item => this.normalizarItemZotero(item)).filter(Boolean)
      .map(item => tirarColecoesDaLixeira(item, naLixeira));
    const chaves = new Set(colecoes.map(c => c.key));
    if (colecoes.some(c => c.parentCollection && !chaves.has(c.parentCollection)) || itens.some(item => item.colecoes?.some(key => !chaves.has(key)))) {
      throw new Error('O Zotero retornou coleções incompletas. Sincronize novamente.');
    }
    return { biblioteca, versao, sincronizadoEm: new Date().toISOString(), colecoes, itens };
  }

  /**
   * Lê as bibliotecas de Grupo compartilhadas no Zotero (/users/{id}/groups),
   * trazendo cada grupo com suas coleções (subpastas) e itens normalizados.
   */
  async lerGruposCompartilhados({ fetchImpl = globalThis.fetch, limiteGrupos = 15 } = {}) {
    await this.garantirUserId();
    if (!this.userId || !this.apiKey) return [];
    const resGroups = await fetchImpl(`${ZOTERO_API_BASE}/users/${encodeURIComponent(this.userId)}/groups`, {
      headers: this.getHeaders()
    });
    if (!resGroups.ok) return [];
    const gruposBrutos = await resGroups.json();
    if (!Array.isArray(gruposBrutos) || !gruposBrutos.length) return [];

    const CONCORRENCIA = 4;
    const lerPaginado = async (baseUrl, caminho) => {
      const dados = [];
      const chaves = new Set();
      const anexar = (pagina) => {
        if (!Array.isArray(pagina)) return;
        for (const item of pagina) {
          if (!item?.key || chaves.has(item.key)) continue;
          chaves.add(item.key);
          dados.push(item);
        }
      };
      const res0 = await fetchImpl(`${baseUrl}/${caminho}?limit=100&start=0`, { headers: this.getHeaders() });
      if (!res0.ok) return dados;
      const pagina0 = await res0.json();
      if (!Array.isArray(pagina0) || !pagina0.length) return dados;
      anexar(pagina0);
      const totalHeader = res0.headers?.get('Total-Results');
      const totalNum = totalHeader != null ? Number(totalHeader) : null;
      if ((totalNum != null && dados.length >= totalNum) || pagina0.length < 100) return dados;
      if (totalNum != null && totalNum > dados.length) {
        const starts = [];
        for (let st = dados.length; st < totalNum; st += 100) starts.push(st);
        for (let i = 0; i < starts.length; i += CONCORRENCIA) {
          const lote = starts.slice(i, i + CONCORRENCIA);
          const paginas = await Promise.all(lote.map(async (st) => {
            const r = await fetchImpl(`${baseUrl}/${caminho}?limit=100&start=${st}`, { headers: this.getHeaders() });
            return r.ok ? await r.json() : [];
          }));
          paginas.forEach(anexar);
        }
        return dados;
      }
      while (true) {
        const res = await fetchImpl(`${baseUrl}/${caminho}?limit=100&start=${dados.length}`, { headers: this.getHeaders() });
        if (!res.ok) return dados;
        const pagina = await res.json();
        if (!Array.isArray(pagina) || !pagina.length) return dados;
        anexar(pagina);
        const total = res.headers?.get('Total-Results');
        if ((total != null && dados.length >= Number(total)) || pagina.length < 100) return dados;
      }
    };

    const resultado = [];
    for (const g of gruposBrutos.slice(0, limiteGrupos)) {
      const groupId = String(g?.id || '').trim();
      if (!groupId) continue;
      const nomeGrupo = String(g?.data?.name || g?.name || `Grupo Zotero ${groupId}`).trim();
      const baseUrl = `${ZOTERO_API_BASE}/groups/${encodeURIComponent(groupId)}`;
      try {
        const [colecoesBrutas, itensBrutos] = await Promise.all([
          lerPaginado(baseUrl, 'collections'),
          lerPaginado(baseUrl, 'items/top')
        ]);
        const { ativas: colecoesAtivas, naLixeira } = separarColecoesDaLixeira(colecoesBrutas);
        const colecoes = colecoesAtivas.map(c => ({
          key: c.key,
          nome: c.data?.name || 'Coleção sem nome',
          parentCollection: c.data?.parentCollection || false
        }));
        const itens = itensBrutos
          .filter(item => !['note', 'annotation'].includes(item.data?.itemType) && !item.data?.parentItem && !item.data?.deleted)
          .map(item => {
            const norm = this.normalizarItemZotero(item);
            if (!norm) return null;
            return {
              ...tirarColecoesDaLixeira(norm, naLixeira),
              zoteroGroupId: groupId,
              zoteroGroupNome: nomeGrupo,
              zoteroBiblioteca: baseUrl
            };
          })
          .filter(Boolean);
        resultado.push({
          id: groupId,
          nome: nomeGrupo,
          biblioteca: baseUrl,
          colecoes,
          itens
        });
      } catch (_) {}
    }
    return resultado;
  }

  /**
   * Citação no texto já formatada pelo Zotero (CSL) para um item da biblioteca, ex.: "(Silva, 2020)".
   * Devolve '' quando não há conexão ou o item não existe, para quem chama usar o formato local.
   */
  async obterCitacaoFormatada(chaveItem, estiloCsl = 'apa', { fetchImpl = globalThis.fetch } = {}) {
    if (!chaveItem || !this.apiKey) return '';
    try {
      await this.garantirUserId();
      if (!this.userId) return '';
      const params = new URLSearchParams({ include: 'citation', style: estiloCsl, linkwrap: '0' });
      const res = await fetchImpl(`${this.getBaseUrl()}/items/${encodeURIComponent(chaveItem)}?${params}`, { headers: this.getHeaders() });
      if (!res.ok) return '';
      const dados = await res.json();
      const html = String(dados?.citation || '');
      return html.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
    } catch (_) {
      return '';
    }
  }

  /**
   * Busca itens na biblioteca (com filtro por texto e/ou coleção)
   */
  async buscarItens({ termo = '', colecaoKey = '', limite = 2000 } = {}) {
    await this.garantirUserId();
    if (!this.userId) return [];

    try {
      let endpoint = colecaoKey
        ? `${this.getBaseUrl()}/collections/${encodeURIComponent(colecaoKey)}/items/top`
        : `${this.getBaseUrl()}/items/top`;

      const params = new URLSearchParams({
        limit: String(Math.min(100, limite)), // a API do Zotero entrega no máximo 100 por vez: o resto vem em páginas (start)
        sort: 'dateModified',
        direction: 'desc'
      });

      if (termo) params.set('q', termo);

      let endpointUsado = endpoint;
      let res = await fetch(`${endpoint}?${params.toString()}`, { headers: this.getHeaders() });
      if (!res.ok) {
        // Fallback para /items caso /items/top não esteja disponível em mock/ambiente de teste
        const fallbackEndpoint = colecaoKey
          ? `${this.getBaseUrl()}/collections/${encodeURIComponent(colecaoKey)}/items`
          : `${this.getBaseUrl()}/items`;
        endpointUsado = fallbackEndpoint;
        res = await fetch(`${fallbackEndpoint}?${params.toString()}`, { headers: this.getHeaders() });
      }
      if (!res.ok) throw new Error(`Erro ao buscar itens (${res.status})`);

      const primeira = await res.json();
      let dados = primeira;
      // biblioteca com mais de 100 itens: busca as páginas seguintes em paralelo (lotes de 4) até o total ou limite pedido
      if (Array.isArray(primeira)) {
        const total = Number(res.headers?.get?.('Total-Results')) || 0;
        const alvo = Math.min(limite, total || limite);
        const lista = [...primeira];
        const passo = Math.min(100, limite);
        if (total > lista.length && lista.length < alvo && primeira.length >= passo) {
          const paginas = [];
          for (let st = lista.length; st < alvo && paginas.length < 60; st += 100) {
            paginas.push({ start: st, limit: Math.min(100, alvo - st) });
          }
          for (let i = 0; i < paginas.length; i += 4) {
            const lote = paginas.slice(i, i + 4);
            const resultados = await Promise.all(lote.map(async (pg) => {
              const p2 = new URLSearchParams(params);
              p2.set('start', String(pg.start));
              p2.set('limit', String(pg.limit));
              const r = await fetch(`${endpointUsado}?${p2.toString()}`, { headers: this.getHeaders() });
              if (!r.ok) return [];
              const j = await r.json();
              return Array.isArray(j) ? j : [];
            }));
            for (const r of resultados) lista.push(...r);
          }
        } else {
          let ultima = primeira;
          for (let pg = 0; pg < 60 && lista.length < alvo && ultima.length >= passo; pg++) {
            const p2 = new URLSearchParams(params); p2.set('start', String(lista.length)); p2.set('limit', String(Math.min(100, alvo - lista.length)));
            const r = await fetch(`${endpointUsado}?${p2.toString()}`, { headers: this.getHeaders() });
            if (!r.ok) break;
            ultima = await r.json();
            if (!Array.isArray(ultima) || !ultima.length) break;
            lista.push(...ultima);
          }
        }
        dados = lista;
      }
      const filtrarENormalizar = (listaBruta) => (Array.isArray(listaBruta) ? listaBruta : [])
        .filter(d => {
          const t = d?.data?.itemType;
          if (t === 'note' || t === 'annotation') return false;
          if (t === 'attachment' && d?.data?.parentItem) return false;
          return true;
        })
        .map(d => this.normalizarItemZotero(d))
        .filter(Boolean);

      let itensNormalizados = filtrarENormalizar(dados);

      // Se /items/top veio vazio, tenta /items (inclui referências e anexos independentes) e grupos do usuário
      if (itensNormalizados.length === 0 && !colecaoKey) {
        try {
          const resAll = await fetch(`${this.getBaseUrl()}/items?${params.toString()}`, { headers: this.getHeaders() });
          if (resAll.ok) {
            const dadosAll = await resAll.json();
            itensNormalizados = filtrarENormalizar(dadosAll);
          }
        } catch (_) {}

        try {
          const resGroups = await fetch(`${ZOTERO_API_BASE}/users/${encodeURIComponent(this.userId)}/groups`, { headers: this.getHeaders() });
          if (resGroups.ok) {
            const grupos = await resGroups.json();
            for (const g of (Array.isArray(grupos) ? grupos.slice(0, 5) : [])) {
              if (!g?.id) continue;
              const resG = await fetch(`${ZOTERO_API_BASE}/groups/${encodeURIComponent(g.id)}/items/top?${params.toString()}`, { headers: this.getHeaders() });
              if (resG.ok) {
                const dadosG = await resG.json();
                itensNormalizados.push(...filtrarENormalizar(dadosG));
              }
            }
          }
        } catch (_) {}
      }

      for (const item of itensNormalizados) {
        this.cacheItens.set(item.id, item);
      }
      this.ultimoSync = new Date();

      return itensNormalizados;
    } catch (err) {
      console.warn('Athenes Zotero — busca com falha ou offline:', err);
      return Array.from(this.cacheItens.values());
    }
  }

  /**
   * Lista os itens filhos da biblioteca do usuário (anexos, notas e anotações de PDF do Zotero 7), em páginas de 100,
   * e os organiza por item pai. Não baixa nenhum arquivo. Falha de rede/permissão devolve estruturas vazias.
   */
  async listarFilhos({ fetchImpl = globalThis.fetch } = {}) {
    await this.garantirUserId();
    const vazio = organizarFilhosZotero([]);
    if (!this.userId || !this.apiKey || this.isGroup) return vazio;
    const brutos = [];
    try {
      for (const tipo of ['attachment', 'note', 'annotation']) {
        for (let pg = 0; pg < 100; pg++) {
          const res = await fetchImpl(`${this.getBaseUrl()}/items?${new URLSearchParams({ itemType: tipo, limit: '100', start: String(pg * 100) })}`, { headers: this.getHeaders() });
          if (!res.ok) break; // sem permissão para este tipo: ignora sem erro
          const parte = await res.json();
          if (!Array.isArray(parte) || !parte.length) break;
          brutos.push(...parte);
          if (parte.length < 100) break;
        }
      }
    } catch (err) {
      console.warn('Athenes Zotero — anexos e notas indisponíveis agora:', err);
    }
    return organizarFilhosZotero(brutos);
  }

  /**
   * Baixa o PDF guardado no Zotero (anexo importado). Devolve um Blob; em caso de falha lança Error com `.codigo`:
   * 'sem_arquivo' (404: o arquivo não está no armazenamento do Zotero), 'sem_permissao' (403), 'rede_ou_cors'
   * (o navegador bloqueou o redirecionamento do arquivo ou não há rede) ou 'http'.
   */
  async baixarAnexoPdf(chaveAnexo, { fetchImpl = globalThis.fetch } = {}) {
    await this.garantirUserId();
    const erro = (codigo, msg) => Object.assign(new Error(msg), { codigo });
    if (!this.userId || !this.apiKey) throw erro('sem_permissao', 'Configure a chave de API do Zotero para baixar o PDF.');
    const url = `${this.getBaseUrl()}/items/${encodeURIComponent(chaveAnexo)}/file`;
    let res;
    try {
      res = await fetchImpl(url, { headers: this.getHeaders({ Accept: '*/*' }) });
    } catch (_) {
      try { // sem cabeçalhos personalizados não há pré-verificação (preflight) no armazenamento para onde o Zotero redireciona
        res = await fetchImpl(`${url}?${new URLSearchParams({ key: this.apiKey })}`);
      } catch (e2) {
        throw erro('rede_ou_cors', 'O navegador não conseguiu baixar o arquivo do Zotero (rede ou bloqueio CORS no armazenamento de arquivos).');
      }
    }
    if (res.status === 404) throw erro('sem_arquivo', 'Este PDF não está no armazenamento de arquivos do Zotero (arquivo só no computador ou sem sincronizar).');
    if (res.status === 403) throw erro('sem_permissao', 'A chave do Zotero não tem permissão para baixar arquivos.');
    if (!res.ok) throw erro('http', `O Zotero respondeu ${res.status} ao baixar o PDF.`);
    const blob = await res.blob();
    if (!blob || !blob.size) throw erro('sem_arquivo', 'O Zotero devolveu um arquivo vazio.');
    if (!await blobEhPdf(blob)) throw erro('sem_arquivo', 'O Zotero devolveu conteúdo que não é um PDF.');
    return blob;
  }

  /**
   * Sincroniza (cria ou atualiza) uma Nota Filha (itemType: 'note') vinculada ao artigo no Zotero
   * contendo o resumo, as citações marcadas no PDF e o link do PDF no Google Drive
   * (sem enviar o arquivo binário do PDF para o armazenamento do Zotero).
   */
  async sincronizarNotaFilhaNoZotero({ parentItemKey, noteKey = null, htmlNota, tags = ['Athenes', 'Fichamento PDF'], artigoMetadados = null } = {}) {
    await this.garantirUserId();
    if (!this.userId || !this.apiKey) {
      return {
        ok: false,
        modo: 'local',
        mensagem: 'Credenciais Zotero não configuradas; fichamento salvo localmente e na nuvem Athenes.'
      };
    }

    try {
      let chavePaiValida = parentItemKey && !String(parentItemKey).startsWith('ZOT') ? parentItemKey : undefined;

      // Se o artigo ainda for apenas local (ex.: chave ZOT8K2M9) e tivermos metadados, cria o item bibliográfico no Zotero primeiro
      if (!chavePaiValida && artigoMetadados && artigoMetadados.titulo) {
        const novoItemPai = {
          itemType: 'journalArticle',
          title: artigoMetadados.titulo,
          abstractNote: artigoMetadados.resumoOriginal || '',
          publicationTitle: artigoMetadados.publicacao || '',
          volume: artigoMetadados.volume || '',
          issue: artigoMetadados.numero || '',
          pages: artigoMetadados.paginas || '',
          date: artigoMetadados.ano || '',
          DOI: artigoMetadados.doi || '',
          creators: (artigoMetadados.autores || []).map(a => ({
            creatorType: 'author',
            firstName: a.prenome || '',
            lastName: a.sobrenome || 'Autor'
          })),
          tags: (artigoMetadados.palavrasChave || []).map(t => ({ tag: String(t) }))
        };
        const resPai = await fetch(`${this.getBaseUrl()}/items`, {
          method: 'POST',
          headers: this.getHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify([novoItemPai])
        });
        if (resPai.ok) {
          const jsonPai = await resPai.json().catch(() => ({}));
          const k = jsonPai?.successful?.['0']?.key;
          if (k) chavePaiValida = k;
        }
      }

      const payloadItem = {
        itemType: 'note',
        parentItem: chavePaiValida || undefined,
        note: String(htmlNota || '<p>Fichamento Athenes</p>'),
        tags: (tags || []).map(t => ({ tag: String(t) }))
      };
      if (noteKey) {
        payloadItem.key = noteKey;
      }

      let res = await fetch(`${this.getBaseUrl()}/items`, {
        method: 'POST',
        headers: this.getHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify([payloadItem])
      });

      // Se parentItem não existir na biblioteca remota, salva como nota independente para nunca perder o fichamento
      if (!res.ok && payloadItem.parentItem) {
        delete payloadItem.parentItem;
        res = await fetch(`${this.getBaseUrl()}/items`, {
          method: 'POST',
          headers: this.getHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify([payloadItem])
        });
      }

      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        return { ok: false, status: res.status, mensagem: `Zotero respondeu ${res.status}: ${txt.slice(0, 120)}` };
      }

      const resultado = await res.json().catch(() => ({}));
      const criadoKey = resultado?.successful?.['0']?.key || noteKey || null;
      return {
        ok: true,
        modo: 'zotero_api',
        parentKey: chavePaiValida || parentItemKey || null,
        noteKey: criadoKey,
        mensagem: 'Fichamento e citações sincronizados diretamente no Zotero!'
      };
    } catch (err) {
      return {
        ok: false,
        modo: 'offline',
        mensagem: `Não foi possível contatar a API do Zotero agora (${err.message}). Dados salvos no Athenes.`
      };
    }
  }

  /**
   * Normaliza um item retornado da Zotero API para o esquema unificado do Athenes
   */
  normalizarItemZotero(itemApi) {
    if (!itemApi || !itemApi.data) return null;
    const d = itemApi.data;

    const autores = (d.creators || []).map(c => {
      if (c.name) {
        const p = c.name.split(',').map(s => s.trim());
        return p.length >= 2 ? { sobrenome: p[0], prenome: p[1] } : { sobrenome: c.name, prenome: '' };
      }
      return { sobrenome: c.lastName || '', prenome: c.firstName || '' };
    });

    let tipo = 'artigo_periodico';
    if (d.itemType === 'book') tipo = 'livro';
    else if (d.itemType === 'bookSection') tipo = 'capitulo_livro';
    else if (d.itemType === 'conferencePaper') tipo = 'trabalho_conferencia';
    else if (d.itemType === 'thesis') tipo = 'tese_dissertacao';
    else if (d.itemType === 'report') tipo = 'relatorio_tecnico';
    else if (d.itemType === 'webpage') tipo = 'website';

    const chave = itemApi.key || d.key || '';
    const ano = (d.date || '').match(/\b(19|20)\d{2}\b/)?.[0] || '';

    return {
      id: chave,
      chave,
      tipo,
      itemTypeZotero: d.itemType,
      // todos os campos do item como estão no Zotero (para o painel "Informações"; o resumo, as tags e as coleções têm campo próprio)
      camposZotero: Object.fromEntries(Object.entries(d).filter(([k, v]) => !['creators', 'tags', 'collections', 'relations', 'abstractNote'].includes(k) && (v === null || typeof v !== 'object'))),
      criadores: (d.creators || []).map(c => ({ creatorType: c.creatorType || 'author', lastName: c.lastName || '', firstName: c.firstName || '', name: c.name || '' })),
      titulo: d.title || 'Sem título',
      autores: autores.length ? autores : [{ sobrenome: 'ANÔNIMO', prenome: '' }],
      ano,
      publicacao: d.publicationTitle || d.proceedingsTitle || d.bookTitle || '',
      editora: d.publisher || '',
      local: d.place || '',
      volume: d.volume || '',
      numero: d.issue || '',
      paginas: d.pages || '',
      doi: d.DOI || '',
      isbn: d.ISBN || '',
      url: d.url || '',
      resumo: d.abstractNote || '',
      palavrasChave: (d.tags || []).map(t => t.tag).filter(Boolean),
      colecoes: d.collections || [],
      versaoZotero: itemApi.version
    };
  }

  /**
   * Importa entradas a partir de texto BibTeX offline
   */
  importarBibTeX(conteudoBib) {
    const itens = parseBibTeX(conteudoBib);
    for (const item of itens) {
      this.cacheItens.set(item.id, item);
    }
    return itens;
  }
}
