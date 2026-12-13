// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  criarDocumento,
  criarNovoBloco,
  dividirBlocoTexto
} from '../src/core/athenes_documento.js';
import { svgLogo, svgIcone, ICONES } from '../src/ui/athenes_icones.js';

describe('Athenes — Divisão de Bloco de Texto e Novo Logo Coruja-Lápis', () => {
  it('contém o novo logo da coruja-lápis em SVG tanto em 24x24 como em 512x512', () => {
    assert.ok(ICONES.logo, 'ICONES.logo deve estar definido');
    assert.ok(ICONES.coruja, 'ICONES.coruja deve estar definido');

    const logoHtml24 = svgIcone('logo', 24);
    assert.ok(logoHtml24.includes('viewBox="0 0 24 24"'));
    assert.ok(logoHtml24.includes('fill="currentColor"'));

    const logoHtml512 = svgLogo(32);
    assert.ok(logoHtml512.includes('viewBox="0 0 512 512"'));
    assert.ok(logoHtml512.includes('ath-logo-svg'));
    assert.ok(logoHtml512.includes('Athenes Logo'));
  });

  it('divide um bloco de parágrafo no índice numérico fornecido', () => {
    const doc = criarDocumento();
    const sec = doc.secoes[0];
    const bloco = criarNovoBloco('paragrafo', {
      texto: 'Primeira parte do texto do artigo. Segunda parte que vai para o novo bloco.',
      estiloId: 'corpo'
    });
    sec.blocos.push(bloco);

    const indiceCorte = 'Primeira parte do texto do artigo.'.length;
    const res = dividirBlocoTexto(doc, bloco.id, indiceCorte);

    assert.ok(res, 'Deve retornar o resultado da divisão');
    assert.strictEqual(res.blocoOriginal.texto, 'Primeira parte do texto do artigo.');
    assert.strictEqual(res.novoBloco.texto, ' Segunda parte que vai para o novo bloco.');
    assert.strictEqual(res.novoBloco.estiloId, 'corpo');
    assert.strictEqual(res.novoBloco.alinhamento, undefined, 'o alinhamento é do estilo, não do bloco');

    // O novo bloco deve estar imediatamente após o original
    const idxOrig = sec.blocos.indexOf(res.blocoOriginal);
    const idxNovo = sec.blocos.indexOf(res.novoBloco);
    assert.strictEqual(idxNovo, idxOrig + 1);
  });

  it('divide um bloco de parágrafo com objeto de texto antes e depois (DOM Range HTML)', () => {
    const doc = criarDocumento();
    const sec = doc.secoes[0];
    const bloco = criarNovoBloco('paragrafo', {
      texto: 'Texto com <strong>negrito inicial</strong> e texto final.',
      estiloId: 'corpo'
    });
    sec.blocos.push(bloco);

    const res = dividirBlocoTexto(doc, bloco.id, {
      textoAntes: 'Texto com <strong>negrito inicial</strong>',
      textoDepois: ' e texto final.'
    });

    assert.ok(res);
    assert.strictEqual(res.blocoOriginal.texto, 'Texto com <strong>negrito inicial</strong>');
    assert.strictEqual(res.novoBloco.texto, ' e texto final.');
  });

  it('divide um bloco de título/subtítulo preservando nível e estilo', () => {
    const doc = criarDocumento();
    const sec = doc.secoes[0];
    const titulo = criarNovoBloco('titulo', {
      texto: '1. Introdução Teórica e Metodológica',
      nivel: 1
    });
    sec.blocos.push(titulo);

    const res = dividirBlocoTexto(doc, titulo.id, 15);
    assert.ok(res);
    assert.strictEqual(res.blocoOriginal.tipo, 'titulo');
    assert.strictEqual(res.novoBloco.tipo, 'titulo');
    assert.strictEqual(res.novoBloco.nivel, 1);
  });

  it('divide no ponto central caso nenhum corte seja informado', () => {
    const doc = criarDocumento();
    const sec = doc.secoes[0];
    const bloco = criarNovoBloco('paragrafo', {
      texto: 'PalavraUm PalavraDois PalavraTres PalavraQuatro'
    });
    sec.blocos.push(bloco);

    const res = dividirBlocoTexto(doc, bloco.id);
    assert.ok(res);
    assert.ok(res.blocoOriginal.texto.length > 0);
    assert.ok(res.novoBloco.texto.length > 0);
    assert.strictEqual(
      res.blocoOriginal.texto + ' ' + res.novoBloco.texto,
      'PalavraUm PalavraDois PalavraTres PalavraQuatro'
    );
  });

  it('gravarHtmlDoEditavel em bloco dividido entre páginas preserva os demais fragmentos (sem perda de texto)', async () => {
    const { repaginarDocumento } = await import('../src/core/athenes_documento.js');
    const { EditorView } = await import('../src/ui/athenes_editor.js');

    const doc = criarDocumento({ titulo: 'Teste Fragmento' });
    const sec = doc.secoes.find(s => s.mestraId === 'corpo') || doc.secoes[0];
    const inicioMarcador = 'INICIO_UNICO com (SILVA, 2020) antes da quebra.';
    const miolo = ' Texto longo de preenchimento academico para forcar quebra entre paginas.'.repeat(90);
    const fimMarcador = 'FIM_UNICO preservado na pagina seguinte.';
    const origem = criarNovoBloco('paragrafo', { texto: `${inicioMarcador}${miolo} ${fimMarcador}` });
    sec.blocos = [origem];
    repaginarDocumento(doc);

    const frags = doc.paginas.flatMap(p => p.blocos || []).filter(b => b._frag?.origemId === origem.id);
    assert.ok(frags.length >= 2, `esperava bloco dividido em 2+ fragmentos, veio ${frags.length}`);

    const editorFake = {
      doc,
      buscarBlocoPorId: (id) => (id === origem.id ? origem : null),
      buscarAlvoDoEditavel: EditorView.prototype.buscarAlvoDoEditavel,
      gravarHtmlDoEditavel: EditorView.prototype.gravarHtmlDoEditavel
    };

    // Simula editar citação no fragmento 0 (página 1)
    const folha0 = { dataset: { blocoId: origem.id, fragmento: '0' } };
    const editavel0 = {
      innerHTML: frags[0].texto.replace('(SILVA, 2020)', '<a class="ath-citacao-link">(SILVA, 2020, p. 12)</a>'),
      closest: (sel) => (sel === '.ath-bloco-folha' ? folha0 : null)
    };
    editorFake.gravarHtmlDoEditavel(editavel0);

    assert.ok(origem.texto.includes('(SILVA, 2020, p. 12)'), 'edição na página 1 deve ser salva');
    assert.ok(origem.texto.includes('FIM_UNICO preservado na pagina seguinte.'), 'trecho da página 2 NÃO pode ser perdido');

    // Simula editar trecho no último fragmento (página seguinte)
    const ultIdx = frags.length - 1;
    const folhaUlt = { dataset: { blocoId: origem.id, fragmento: String(ultIdx) } };
    const editavelUlt = {
      innerHTML: frags[ultIdx].texto.replace('FIM_UNICO preservado', 'FIM_UNICO editado'),
      closest: (sel) => (sel === '.ath-bloco-folha' ? folhaUlt : null)
    };
    editorFake.gravarHtmlDoEditavel(editavelUlt);

    assert.ok(origem.texto.includes('(SILVA, 2020, p. 12)'), 'trecho da página 1 NÃO pode ser perdido');
    assert.ok(origem.texto.includes('FIM_UNICO editado na pagina seguinte.'), 'edição na página seguinte deve ser salva');
  });

  it('sincronizarBlocoNoDom + duplicarBlocoNaSecao preserva negrito, itálico, sublinhado, subscrito e sobrescrito em títulos', async () => {
    const { duplicarBlocoNaSecao, repaginarDocumento } = await import('../src/core/athenes_documento.js');
    const { EditorView } = await import('../src/ui/athenes_editor.js');

    const doc = criarDocumento({ titulo: 'Teste Duplicar' });
    const sec = doc.secoes.find(s => s.mestraId === 'corpo') || doc.secoes[0];
    const tit = criarNovoBloco('titulo', { nivel: 3, texto: 'Etapa 1 — H2O m2' });
    sec.blocos = [tit];
    repaginarDocumento(doc);

    const htmlFormatado = '<span class="ath-fmt-span" data-fmt="negrito">Etapa 1</span> — <span class="ath-fmt-span" data-fmt="italico">H<sub>2</sub>O</span> <span class="ath-fmt-span" data-fmt="sublinhado">m<sup>2</sup></span>';
    const folha = {
      dataset: { blocoId: tit.id },
      querySelector: () => editavel
    };
    const editavel = {
      innerHTML: htmlFormatado,
      closest: (sel) => (sel === '.ath-bloco-folha' ? folha : null)
    };

    const editorFake = {
      doc,
      container: { querySelectorAll: () => [folha] },
      buscarBlocoPorId: (id) => (id === tit.id ? tit : null),
      buscarAlvoDoEditavel: EditorView.prototype.buscarAlvoDoEditavel,
      gravarHtmlDoEditavel: EditorView.prototype.gravarHtmlDoEditavel,
      sincronizarBlocoNoDom: EditorView.prototype.sincronizarBlocoNoDom
    };

    editorFake.sincronizarBlocoNoDom(tit.id);
    const copia = duplicarBlocoNaSecao(doc, tit.id);

    assert.strictEqual(tit.texto, htmlFormatado);
    assert.strictEqual(copia.texto, htmlFormatado);
  });
});
