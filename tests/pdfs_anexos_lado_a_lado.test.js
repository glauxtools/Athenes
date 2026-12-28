// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ID_PDF_PRINCIPAL,
  chaveIdbAnexoPdf,
  listarTodosPdfsDoArtigo,
  adicionarAnexoPdf,
  buscarAnexoPdfPorId,
  removerAnexoPdf,
  escolherPdfSecundarioPadrao,
  limparEfemerosAnexosPdf,
  mesclarAnexosPdf,
  calcularScrollSincronizado
} from '../src/core/athenes_pdfs_anexos.js';
import { clonarEstadoArtigo, aplicarEstadoArtigo } from '../src/core/athenes_estudo_historico.js';

describe('Múltiplos PDFs por referência e Modo Lado a Lado', () => {
  it('lista o PDF principal e anexos (Tradução, Anotações) mantendo compatibilidade com artigos legados', () => {
    const art = {
      id: 'art_1',
      driveFileId: '1AbCdEfGhIjKlMnOpQrStUv',
      driveFileName: 'Artigo_Original.pdf'
    };
    assert.equal(listarTodosPdfsDoArtigo(art).length, 1);
    assert.equal(listarTodosPdfsDoArtigo(art)[0].id, ID_PDF_PRINCIPAL);
    assert.equal(listarTodosPdfsDoArtigo(art)[0].rotulo, 'Original');

    const trad = adicionarAnexoPdf(art, {
      categoria: 'traducao',
      rotulo: 'Tradução PT-BR',
      driveFileId: '2XyZaBcDeFgHiJkLmNoPqRs',
      driveFileName: 'Artigo_Traducao.pdf'
    });
    const anot = adicionarAnexoPdf(art, {
      categoria: 'anotacoes',
      driveFileName: 'Notas.pdf'
    });

    const todos = listarTodosPdfsDoArtigo(art);
    assert.equal(todos.length, 3);
    assert.equal(todos[1].id, trad.id);
    assert.equal(todos[1].rotulo, 'Tradução PT-BR');
    assert.equal(todos[2].rotulo, 'Anotações');
    assert.equal(buscarAnexoPdfPorId(art, trad.id), trad);
    assert.equal(chaveIdbAnexoPdf(art.id, trad.id), `art_1::anexo::${trad.id}`);
  });

  it('escolherPdfSecundarioPadrao prioriza Tradução ao abrir Lado a Lado a partir do Original', () => {
    const art = { id: 'art_2', driveFileId: '1AbCdEfGhIjKlMnOpQrStUv' };
    const anot = adicionarAnexoPdf(art, { categoria: 'anotacoes', driveFileName: 'Notas.pdf' });
    const trad = adicionarAnexoPdf(art, { categoria: 'traducao', driveFileName: 'Trad.pdf' });

    const sec1 = escolherPdfSecundarioPadrao(art, ID_PDF_PRINCIPAL);
    assert.equal(sec1.id, trad.id);

    const sec2 = escolherPdfSecundarioPadrao(art, trad.id);
    assert.equal(sec2.id, ID_PDF_PRINCIPAL);

    removerAnexoPdf(art, trad.id);
    const sec3 = escolherPdfSecundarioPadrao(art, ID_PDF_PRINCIPAL);
    assert.equal(sec3.id, anot.id);
  });

  it('limparEfemerosAnexosPdf remove pdfBlobUrl e mesclarAnexosPdf preserva anexos entre dispositivos', () => {
    const artLocal = { id: 'art_3', pdfsAnexos: [] };
    const anxA = adicionarAnexoPdf(artLocal, { categoria: 'traducao', rotulo: 'Tradução', pdfBlobUrl: 'blob:local-1' });

    const limpo = limparEfemerosAnexosPdf(artLocal.pdfsAnexos);
    assert.equal('pdfBlobUrl' in limpo[0], false);

    const artRemoto = {
      id: 'art_3',
      pdfsAnexos: [
        { id: anxA.id, rotulo: 'Tradução', categoria: 'traducao', driveFileId: '9DriveIdRemoto123456', driveFileName: 'Trad.pdf' },
        { id: 'anexo_remoto_2', rotulo: 'Anotações', categoria: 'anotacoes', driveFileId: '8DriveIdNotas123456', driveFileName: 'Notas.pdf' }
      ]
    };
    const mudou = mesclarAnexosPdf(artLocal, artRemoto);
    assert.equal(mudou, true);
    assert.equal(artLocal.pdfsAnexos.length, 2);
    assert.equal(artLocal.pdfsAnexos[0].driveFileId, '9DriveIdRemoto123456');
    assert.equal(artLocal.pdfsAnexos[0].pdfBlobUrl, 'blob:local-1');
    assert.equal(artLocal.pdfsAnexos[1].id, 'anexo_remoto_2');
  });

  it('calcularScrollSincronizado sincroniza proporcionalmente mesmo com PDFs de alturas diferentes', () => {
    assert.equal(calcularScrollSincronizado(0, 1000, 2000), 0);
    assert.equal(calcularScrollSincronizado(500, 1000, 2000), 1000);
    assert.equal(calcularScrollSincronizado(1000, 1000, 1500), 1500);
    assert.equal(calcularScrollSincronizado(300, 0, 1500), 0);
  });

  it('clonarEstadoArtigo e aplicarEstadoArtigo preservam e desfazem marcações por anexo (Ctrl+Z na Tradução)', () => {
    const art = {
      id: 'art_undo_1',
      fichamento: {
        tracosPorPagina: {},
        grifosPorPagina: {},
        notasPagina: {},
        porAnexo: {
          anexo_trad: { tracosPorPagina: { 1: [{ cor: '#314F79', pontos: [{ x: 10, y: 20 }] }] }, grifosPorPagina: {}, notasPagina: {} }
        }
      }
    };
    const snapAntes = clonarEstadoArtigo(art);
    art.fichamento.porAnexo.anexo_trad.tracosPorPagina[1].push({ cor: '#DC2626', pontos: [{ x: 30, y: 40 }] });
    art.fichamento.porAnexo.anexo_trad.grifosPorPagina[1] = [{ xPct: 10, yPct: 20, wPct: 30, hPct: 4, cor: 'rgba(250,204,21,0.42)' }];
    assert.equal(art.fichamento.porAnexo.anexo_trad.tracosPorPagina[1].length, 2);

    aplicarEstadoArtigo(art, snapAntes);
    assert.equal(art.fichamento.porAnexo.anexo_trad.tracosPorPagina[1].length, 1);
    assert.deepEqual(art.fichamento.porAnexo.anexo_trad.grifosPorPagina, {});
  });
});
