// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { extrairIdArquivoDrive, artigoTemPdf } from '../src/ui/athenes_estudo_artigos_dados.js';

describe('Estúdio PDF — extração de ID do Drive e proteção contra marcações sobre aviso', () => {
  it('extrairIdArquivoDrive normaliza ID puro, link /file/d/... e link ?id=...', () => {
    const id = '1AbCdEfGhIjKlMnOpQrStUvWxYz012345';
    assert.equal(extrairIdArquivoDrive(id), id);
    assert.equal(extrairIdArquivoDrive(`https://drive.google.com/file/d/${id}/view?usp=drive_link`), id);
    assert.equal(extrairIdArquivoDrive(`https://drive.google.com/open?id=${id}`), id);
    assert.equal(extrairIdArquivoDrive(`https://drive.google.com/uc?export=download&id=${id}`), id);
    assert.equal(extrairIdArquivoDrive('drive_pdf_reurb_2025'), '');
    assert.equal(extrairIdArquivoDrive(''), '');
    assert.equal(extrairIdArquivoDrive('curto'), '');
  });

  it('artigoTemPdf reconhece link completo do Google Drive como PDF vinculado', () => {
    const art = {
      id: 'art_teste_1',
      driveFileId: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view?usp=sharing'
    };
    assert.equal(artigoTemPdf(art), true);
    assert.equal(artigoTemPdf({ id: 'art_teste_2', driveFileId: 'drive_pdf_fake' }), false);
  });

  it('tela do estúdio não renderiza camada de tinta/marca-texto sobre placeholder e trata falha do pdf.js', () => {
    const tela = fs.readFileSync(new URL('../src/ui/athenes_estudo_artigos_tela.js', import.meta.url), 'utf8');
    assert.match(tela, /const ehPaginaComConteudo = Boolean\(ehPaginaPdfReal \|\| pagDados\.extra \|\| \(pagDados\.paragrafos && pagDados\.paragrafos\.length > 0\)\);/);
    assert.match(tela, /\$\{ehPaginaComConteudo \? `[\s\S]*ath-pdf-ink-canvas/);
    assert.match(tela, /if \(art\.pdfBlobUrl && !pdfInfo && this\._pdfFalhou\?\.has\(art\.pdfBlobUrl\)\)/);
    assert.match(tela, /data-tentar-reabrir-pdf/);
  });
});
