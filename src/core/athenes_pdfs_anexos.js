// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Múltiplos PDFs por referência (Original, Tradução, Anotações, Apêndice…).
 *
 * Mantém 100% de compatibilidade com o formato existente:
 * - O PDF principal continua nos campos de topo do artigo (`driveFileId`, `driveFileName`, `pdfBlobUrl`, `fichamento.{tracosPorPagina, grifosPorPagina, notasPagina}`).
 * - PDFs adicionais ficam em `art.pdfsAnexos[]`, com chave própria no IndexedDB (`${art.id}::anexo::${anexo.id}`) e camadas de anotações isoladas por anexo (`art.fichamento.porAnexo[anexo.id]`).
 */

export const ID_PDF_PRINCIPAL = 'principal';

export const CATEGORIAS_PDF_ANEXO = [
  { id: 'traducao', rotulo: 'Tradução' },
  { id: 'anotacoes', rotulo: 'Anotações' },
  { id: 'apendice', rotulo: 'Apêndice / Suplemento' },
  { id: 'original', rotulo: 'Original' },
  { id: 'outro', rotulo: 'Outro PDF' }
];

export function rotuloCategoriaPdf(categoria) {
  const encontrada = CATEGORIAS_PDF_ANEXO.find(c => c.id === categoria);
  return encontrada ? encontrada.rotulo : 'PDF Anexo';
}

export function chaveIdbAnexoPdf(artId, anexoId) {
  return `${String(artId || '').trim()}::anexo::${String(anexoId || '').trim()}`;
}

export function gerarIdAnexoPdf() {
  return `anexo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/** Garante e retorna a lista normalizada de anexos PDF adicionais de um artigo. */
export function obterAnexosPdf(art) {
  if (!art) return [];
  if (!Array.isArray(art.pdfsAnexos)) return [];
  return art.pdfsAnexos.filter(a => a && typeof a === 'object' && a.id);
}

/**
 * Retorna todos os PDFs vinculados ao artigo em formato uniforme:
 * primeiro o PDF principal (quando existir ou sempre como entrada 0 se `incluirPrincipalSempre`),
 * seguido pelos anexos adicionais (`art.pdfsAnexos`).
 */
export function listarTodosPdfsDoArtigo(art, { incluirPrincipalSempre = false } = {}) {
  if (!art) return [];
  const lista = [];
  const temPrincipal = Boolean(
    art.pdfBlobUrl ||
    art.temPdfLocal ||
    art.pdfDataUrl ||
    (String(art.driveFileId || '').trim() && !/^drive_pdf_/.test(String(art.driveFileId)))
  );
  if (temPrincipal || incluirPrincipalSempre) {
    lista.push({
      id: ID_PDF_PRINCIPAL,
      ehPrincipal: true,
      rotulo: String(art.pdfPrincipalRotulo || '').trim() || 'Original',
      categoria: 'original',
      driveFileId: art.driveFileId || '',
      driveFileName: art.driveFileName || '',
      driveStatus: art.driveStatus || '',
      temPdfLocal: Boolean(art.temPdfLocal),
      pdfBlobUrl: art.pdfBlobUrl || null,
      totalPaginas: Number(art.totalPaginas) || 0
    });
  }
  for (const anexo of obterAnexosPdf(art)) {
    lista.push({
      ...anexo,
      ehPrincipal: false,
      rotulo: String(anexo.rotulo || '').trim() || rotuloCategoriaPdf(anexo.categoria)
    });
  }
  return lista;
}

/** Adiciona um novo PDF anexo ao artigo e retorna o objeto criado. */
export function adicionarAnexoPdf(art, { rotulo = '', categoria = 'traducao', driveFileId = '', driveFileName = '', driveStatus = '', temPdfLocal = false, pdfBlobUrl = null } = {}) {
  if (!art) return null;
  if (!Array.isArray(art.pdfsAnexos)) art.pdfsAnexos = [];
  const anexo = {
    id: gerarIdAnexoPdf(),
    rotulo: String(rotulo || '').trim() || rotuloCategoriaPdf(categoria),
    categoria: CATEGORIAS_PDF_ANEXO.some(c => c.id === categoria) ? categoria : 'outro',
    driveFileId: String(driveFileId || '').trim(),
    driveFileName: String(driveFileName || '').trim(),
    driveStatus: String(driveStatus || '').trim(),
    temPdfLocal: Boolean(temPdfLocal),
    pdfBlobUrl: pdfBlobUrl || null,
    totalPaginas: 0,
    adicionadoEm: new Date().toISOString()
  };
  art.pdfsAnexos.push(anexo);
  return anexo;
}

/** Localiza um anexo PDF pelo ID (ou null se for o principal / inexistente). */
export function buscarAnexoPdfPorId(art, anexoId) {
  if (!art || !anexoId || anexoId === ID_PDF_PRINCIPAL) return null;
  return obterAnexosPdf(art).find(a => String(a.id) === String(anexoId)) || null;
}

/** Remove um anexo PDF do artigo pelo ID. Retorna o anexo removido ou null. */
export function removerAnexoPdf(art, anexoId) {
  if (!art || !Array.isArray(art.pdfsAnexos)) return null;
  const idx = art.pdfsAnexos.findIndex(a => a && String(a.id) === String(anexoId));
  if (idx < 0) return null;
  const [removido] = art.pdfsAnexos.splice(idx, 1);
  if (art.fichamento?.porAnexo && art.fichamento.porAnexo[anexoId]) {
    delete art.fichamento.porAnexo[anexoId];
  }
  return removido;
}

/**
 * Escolhe o melhor PDF secundário padrão para abrir no modo Lado a Lado:
 * - Se o ativo for o principal: prefere o primeiro anexo da categoria `traducao`, senão o primeiro anexo disponível.
 * - Se o ativo for um anexo: prefere o principal, senão outro anexo diferente do ativo.
 */
export function escolherPdfSecundarioPadrao(art, pdfAtivoId = ID_PDF_PRINCIPAL) {
  const todos = listarTodosPdfsDoArtigo(art, { incluirPrincipalSempre: false });
  if (todos.length < 2) return null;
  const outros = todos.filter(p => String(p.id) !== String(pdfAtivoId));
  if (!outros.length) return null;
  if (String(pdfAtivoId) === ID_PDF_PRINCIPAL) {
    return outros.find(p => p.categoria === 'traducao') || outros[0];
  }
  return outros.find(p => p.ehPrincipal) || outros[0];
}

/** Retorna cópia limpa de `pdfsAnexos` sem URLs efêmeras (`pdfBlobUrl`) para persistência/sync. */
export function limparEfemerosAnexosPdf(pdfsAnexos) {
  if (!Array.isArray(pdfsAnexos)) return undefined;
  return pdfsAnexos
    .filter(a => a && typeof a === 'object' && a.id)
    .map(a => {
      const copia = { ...a };
      delete copia.pdfBlobUrl;
      delete copia.pdfBlob;
      return copia;
    });
}

/**
 * Mescla `pdfsAnexos` de `artFonte` em `artAlvo` sem perder anexos de nenhum dispositivo
 * e preservando o `pdfBlobUrl` já aberto na sessão local.
 */
export function mesclarAnexosPdf(artAlvo, artFonte) {
  let mudou = false;
  const fonte = obterAnexosPdf(artFonte);
  if (fonte.length) {
    if (!Array.isArray(artAlvo.pdfsAnexos)) artAlvo.pdfsAnexos = [];
    for (const itemFonte of fonte) {
      const existente = artAlvo.pdfsAnexos.find(a => a && String(a.id) === String(itemFonte.id));
      if (!existente) {
        const novo = { ...itemFonte };
        delete novo.pdfBlobUrl;
        artAlvo.pdfsAnexos.push(novo);
        mudou = true;
      } else {
        if (!existente.driveFileId && itemFonte.driveFileId) { existente.driveFileId = itemFonte.driveFileId; mudou = true; }
        if (!existente.driveFileName && itemFonte.driveFileName) { existente.driveFileName = itemFonte.driveFileName; mudou = true; }
        if (!existente.rotulo && itemFonte.rotulo) { existente.rotulo = itemFonte.rotulo; mudou = true; }
      }
    }
  }
  const porAnexoFonte = artFonte?.fichamento?.porAnexo;
  if (porAnexoFonte && typeof porAnexoFonte === 'object') {
    if (!artAlvo.fichamento || typeof artAlvo.fichamento !== 'object') {
      artAlvo.fichamento = { resumoPessoal: '', metodologiaNotas: '', citacoesMarcadas: [], notasPagina: {}, tracosPorPagina: {}, grifosPorPagina: {} };
    }
    if (!artAlvo.fichamento.porAnexo || typeof artAlvo.fichamento.porAnexo !== 'object') {
      artAlvo.fichamento.porAnexo = {};
    }
    for (const [anxId, camadas] of Object.entries(porAnexoFonte)) {
      if (!camadas || typeof camadas !== 'object') continue;
      if (!artAlvo.fichamento.porAnexo[anxId]) {
        artAlvo.fichamento.porAnexo[anxId] = JSON.parse(JSON.stringify(camadas));
        mudou = true;
      } else {
        const dest = artAlvo.fichamento.porAnexo[anxId];
        for (const campo of ['tracosPorPagina', 'notasPagina', 'grifosPorPagina']) {
          if (!dest[campo] || typeof dest[campo] !== 'object') dest[campo] = {};
          const orig = camadas[campo];
          if (!orig || typeof orig !== 'object') continue;
          for (const [pg, arr] of Object.entries(orig)) {
            if (Array.isArray(arr) && arr.length && (!Array.isArray(dest[campo][pg]) || !dest[campo][pg].length)) {
              dest[campo][pg] = JSON.parse(JSON.stringify(arr));
              mudou = true;
            }
          }
        }
      }
    }
  }
  return mudou;
}

/**
 * Calcula a posição proporcional de rolagem do painel de destino a partir do painel de origem,
 * usada para sincronizar a leitura Lado a Lado (Original ↔ Tradução) mesmo com alturas diferentes.
 */
export function calcularScrollSincronizado(scrollTopOrigem, maxScrollOrigem, maxScrollDestino) {
  if (maxScrollOrigem <= 0 || maxScrollDestino <= 0) return 0;
  const proporcao = Math.max(0, Math.min(1, scrollTopOrigem / maxScrollOrigem));
  return Math.round(proporcao * maxScrollDestino);
}
