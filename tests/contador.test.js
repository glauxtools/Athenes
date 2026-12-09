import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  contarTexto, htmlParaTexto, contarDocumento, normalizarRegrasContador, aplicarPredefinicao,
  identificarPredefinicao, avaliarMeta, REGRAS_PADRAO, trechosDoBloco
} from '../src/core/athenes_contador.js';

describe('contador: texto', () => {
  it('conta palavras separadas por espaço, como o Word', () => {
    const c = contarTexto('A pós-graduação em 2026 começou.');
    assert.equal(c.palavras, 5);
    assert.equal(c.caracteresComEspacos, 32);
    assert.equal(c.caracteresSemEspacos, 28);
    assert.equal(c.paragrafos, 1);
  });

  it('hífen pode separar palavras e números podem não contar', () => {
    const r = normalizarRegrasContador({ palavras: { hifenizadasComoUma: false, contarNumeros: false } });
    assert.equal(contarTexto('A pós-graduação em 2026 começou.', r).palavras, 5); // pós, graduação; 2026 sai
    assert.equal(contarTexto('e/ou 14,2', r).palavras, 2);
  });

  it('símbolos soltos só contam quando a regra pede', () => {
    assert.equal(contarTexto('isso — aquilo & mais').palavras, 3);
    const r = normalizarRegrasContador({ palavras: { contarSimbolosSoltos: true } });
    assert.equal(contarTexto('isso — aquilo & mais', r).palavras, 5);
  });

  it('pontuação e quebras de parágrafo seguem as regras de caracteres', () => {
    const semPont = normalizarRegrasContador({ caracteres: { contarPontuacao: false } });
    assert.equal(contarTexto('Olá, mundo!', semPont).caracteresComEspacos, 9);
    const comQuebras = normalizarRegrasContador({ caracteres: { contarQuebrasParagrafo: true } });
    const c = contarTexto('um\ndois', comQuebras);
    assert.equal(c.paragrafos, 2);
    assert.equal(c.caracteresComEspacos, 8); // 2 + 4 + 2 quebras
  });

  it('tira marcações, entidades e marcadores de nota do HTML', () => {
    const html = 'Texto&nbsp;com <b>negrito</b><sup class="ath-nota-ref" data-nota="nt_1" contenteditable="false">1</sup> e&amp;co<br>linha';
    assert.equal(htmlParaTexto(html), 'Texto com negrito e&co\nlinha');
    assert.equal(htmlParaTexto('pa­la​vra'), 'palavra');
  });
});

describe('contador: documento', () => {
  const doc = {
    secoes: [
      { id: 's1', nome: 'Capa', blocos: [{ tipo: 'titulo', texto: 'Meu trabalho' }] },
      {
        id: 's2', nome: 'Corpo', blocos: [
          { tipo: 'titulo', texto: 'Introdução' },
          { tipo: 'paragrafo', texto: 'Um dois três<sup class="ath-nota-ref" data-nota="nt_1">*</sup>' },
          { tipo: 'lista', itens: ['quatro', 'cinco'] },
          { tipo: 'tabela', titulo: 'Tabela 1 — Dados', colunas: ['A', 'B'], linhas: [['x', 'y']], fonte: 'Fonte: autores', notas: '' },
          { tipo: 'referencias' },
          { tipo: 'sumario' }
        ]
      }
    ],
    notasRodape: [{ id: 'nt_1', html: 'nota de rodapé' }]
  };
  const textoReferencias = () => ['SILVA, J. <i>Livro</i>. 2020.'];

  it('padrão "Como o Word": tudo das páginas, sem notas de rodapé', () => {
    const c = contarDocumento(doc, REGRAS_PADRAO, { textoReferencias });
    // títulos 2+1, corpo 3, lista 2, legendas 3+2, tabela 4, referências 4
    assert.equal(c.palavras, 21);
    assert.equal(c.porCategoria.notas.palavras, 3);
    assert.equal(c.porCategoria.referencias.palavras, 4);
  });

  it('revista: só o texto, com notas; seção excluída sai da conta', () => {
    let r = aplicarPredefinicao(null, 'revista');
    assert.equal(identificarPredefinicao(r), 'revista');
    let c = contarDocumento(doc, r, { textoReferencias });
    assert.equal(c.palavras, 3 + 3 + 2 + 3); // títulos, corpo, lista, nota
    r = { ...r, secoesExcluidas: ['s1'] };
    c = contarDocumento(doc, r, { textoReferencias });
    assert.equal(c.palavras, 1 + 3 + 2 + 3);
    assert.equal(c.secoes.find(s => s.id === 's1').excluida, true);
  });

  it('mudar uma opção à mão vira "personalizado"', () => {
    const r = aplicarPredefinicao(null, 'word');
    r.palavras.contarNumeros = false;
    assert.equal(identificarPredefinicao(r), 'personalizado');
  });

  it('meta: abaixo, dentro e acima da faixa; laudas e páginas', () => {
    const c = contarDocumento(doc, { meta: { ativa: true, unidade: 'palavras', minimo: 10, maximo: 20 } }, { textoReferencias, totalPaginas: 3 });
    assert.equal(c.meta.situacao, 'acima');
    assert.equal(avaliarMeta({ palavras: 15 }, { ativa: true, unidade: 'palavras', minimo: 10, maximo: 20 }).situacao, 'ok');
    assert.equal(avaliarMeta({ palavras: 5 }, { ativa: true, unidade: 'palavras', minimo: 10, maximo: 0 }).situacao, 'abaixo');
    assert.equal(avaliarMeta({ paginas: 3 }, { ativa: true, unidade: 'paginas', minimo: 0, maximo: 5 }).progresso, 0.6);
    assert.equal(c.paginas, 3);
    assert.ok(Math.abs(c.laudas - c.caracteresComEspacos / 1250) < 1e-9);
    assert.equal(avaliarMeta(c, { ativa: false }).ativa, false);
  });

  it('figura respeita o que está oculto e regras inválidas voltam ao padrão', () => {
    const tr = trechosDoBloco({ tipo: 'figura', titulo: 'Figura 1', legenda_geral: 'oculta', mostrar_legenda: false, fonte: 'Fonte: X', itens: [] });
    assert.deepEqual(tr.map(t => t.texto), ['Figura 1', 'Fonte: X']);
    const r = normalizarRegrasContador({ caracteres: { principal: 'x', caracteresPorLauda: -3 }, meta: { unidade: 'nada' } });
    assert.equal(r.caracteres.principal, 'com_espacos');
    assert.equal(r.caracteres.caracteresPorLauda, 1250);
    assert.equal(r.meta.unidade, 'palavras');
  });
});
