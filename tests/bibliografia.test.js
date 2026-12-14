// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  formatarAutores,
  gerarCitacaoInline,
  formatarReferenciaCompleta,
  parseBibTeX
} from '../src/core/athenes_bibliografia.js';

describe('Athenes — Bibliografia e Citações', () => {
  it('formata autores nos padrões ABNT e APA', () => {
    const autores = [
      { sobrenome: 'Silva', prenome: 'José' },
      { sobrenome: 'Santos', prenome: 'Maria' }
    ];

    const abntRef = formatarAutores(autores, 'abnt', false);
    const abntTexto = formatarAutores(autores, 'abnt', true);
    const apaRef = formatarAutores(autores, 'apa', false);

    assert.equal(abntRef, 'SILVA, José; SANTOS, Maria');
    assert.equal(abntTexto, 'Silva e Santos');
    assert.equal(apaRef, 'Silva, J. & Santos, M.');
  });

  it('gera citação inline no formato pílula', () => {
    const ref = {
      autores: [{ sobrenome: 'Ribeiro', prenome: 'Carlos' }],
      ano: '2024'
    };

    const citAbnt = gerarCitacaoInline(ref, 'abnt', 1, '15');
    const citApa = gerarCitacaoInline(ref, 'apa', 1, '15');
    const citIeee = gerarCitacaoInline(ref, 'ieee', 3);

    assert.equal(citAbnt, '(RIBEIRO, 2024, p. 15)');
    assert.equal(citApa, '(Ribeiro, 2024, p. 15)');
    assert.equal(citIeee, '[3]');
  });

  it('formata referência completa para livro e artigo', () => {
    const livro = {
      tipo: 'livro',
      autores: [{ sobrenome: 'Freire', prenome: 'Paulo' }],
      titulo: 'Pedagogia da Autonomia',
      local: 'São Paulo',
      editora: 'Paz e Terra',
      ano: '1996'
    };

    const refAbnt = formatarReferenciaCompleta(livro, 'abnt');
    assert.ok(refAbnt.includes('FREIRE, Paulo'));
    assert.ok(refAbnt.includes('<strong>Pedagogia da Autonomia</strong>'));
    assert.ok(refAbnt.includes('São Paulo: Paz e Terra, 1996'));
  });

  it('faz parse de arquivo BibTeX offline', () => {
    const bib = `
@article{silva2023,
  author = {Silva, João and Oliveira, Ana},
  title = {Modelagem Urbana e Gestão Territorial},
  journal = {Revista Brasileira de Cartografia},
  year = {2023},
  volume = {75},
  number = {2},
  pages = {120--135},
  doi = {10.1234/rbc.2023.01}
}
    `;

    const itens = parseBibTeX(bib);
    assert.equal(itens.length, 1);
    assert.equal(itens[0].chave, 'silva2023');
    assert.equal(itens[0].titulo, 'Modelagem Urbana e Gestão Territorial');
    assert.equal(itens[0].ano, '2023');
    assert.equal(itens[0].autores.length, 2);
    assert.equal(itens[0].autores[0].sobrenome, 'Silva');
    assert.equal(itens[0].doi, '10.1234/rbc.2023.01');
  });

  it('gera links clicáveis para URL e DOI na ABNT (sem esconder <url> como tag HTML)', () => {
    const art = {
      tipo: 'artigo_periodico',
      autores: [{ nome: 'João', sobrenome: 'Silva' }],
      titulo: 'Acústica de salas',
      publicacao: 'Building Acoustics',
      ano: '2025',
      url: 'https://exemplo.org/artigo',
      doi: '10.1000/xyz'
    };
    const html = formatarReferenciaCompleta(art, 'abnt');
    assert.ok(html.includes('&lt;<a class="ath-ref-link" href="https://exemplo.org/artigo"'), 'URL deve ser link clicável entre &lt;...&gt;');
    assert.ok(html.includes('DOI: <a class="ath-ref-link" href="https://doi.org/10.1000/xyz"'), 'DOI deve ser link clicável');
  });

  it('divide automaticamente bloco de referências longo entre múltiplas páginas sem cortar itens', async () => {
    const { criarDocumento, criarNovoBloco, repaginarDocumento } = await import('../src/core/athenes_documento.js');
    const { gerarDocumentoHtmlPdf } = await import('../src/core/athenes_export_pdf.js');
    const doc = criarDocumento({ titulo: 'Tese' });
    const sec = doc.secoes.find(s => s.mestraId === 'corpo');
    sec.blocos = [criarNovoBloco('referencias', { titulo: 'Referências' })];
    doc.secoes = [sec];
    doc.referencias = Array.from({ length: 28 }, (_, i) => ({
      id: `r${i}`,
      tipo: 'artigo_periodico',
      autores: [{ nome: 'Autor', sobrenome: `Sobrenome${String(i).padStart(2, '0')}` }],
      titulo: `Estudo experimental sobre absorção sonora e modelagem acústica número ${i + 1}`,
      publicacao: 'Journal of Applied Acoustics',
      volume: '42',
      numero: '3',
      paginas: '100-125',
      ano: '2024',
      doi: `10.1000/acoustics.${i}`
    }));
    repaginarDocumento(doc);
    const fragsRef = doc.paginas.flatMap(p => p.blocos || []).filter(b => b.tipo === 'referencias');
    assert.ok(fragsRef.length >= 2, `esperava referências divididas em 2+ páginas, veio ${fragsRef.length}`);
    const totalFatiado = fragsRef.reduce((acc, f) => acc + ((f._refFim ?? 0) - (f._refIni ?? 0)), 0);
    assert.equal(totalFatiado, 28, 'nenhuma referência pode se perder na divisão entre páginas');
    const pdf = gerarDocumentoHtmlPdf(doc);
    assert.ok(pdf.includes('SOBRENOME00') && pdf.includes('SOBRENOME27'), 'primeira e última referência devem constar no PDF');
  });
});
