import test from 'node:test';
import assert from 'node:assert/strict';
import { obterDadosCaderno } from '../src/ui/athenes_dashboard_caderno.js';

test('caderno mostra referências, resumo e informações reais do relatório', () => {
  const dados = obterDadosCaderno({
    titulo: 'Relatório de Campo',
    tipoDoc: 'relatorio_tecnico',
    estado: 'em_revisao',
    metadados: {
      autores: [{ nome: 'Ana Costa' }],
      ano: '2026',
      resumo: 'Análise da área estudada.',
      instituicao: 'Universidade Athenes'
    },
    secoes: [{}, {}],
    paginas: [{}],
    referencias: [
      { titulo: 'Método de pesquisa', autores: [{ prenome: 'Paulo', sobrenome: 'Silva' }], ano: '2024' },
      { title: 'Dados territoriais', autores: ['Instituto A'], ano: '2025' }
    ]
  });

  assert.equal(dados.titulo, 'Relatório de Campo');
  assert.equal(dados.autor, 'Ana Costa');
  assert.equal(dados.resumo, 'Análise da área estudada.');
  assert.equal(dados.estado, 'Em revisão');
  assert.equal(dados.secoes, 2);
  assert.equal(dados.paginas, 1);
  assert.deepEqual(dados.referencias, [
    { titulo: 'Método de pesquisa', detalhe: 'Paulo Silva · 2024' },
    { titulo: 'Dados territoriais', detalhe: 'Instituto A · 2025' }
  ]);
});

test('caderno lida com documento resumido sem referências carregadas', () => {
  const dados = obterDadosCaderno({ titulo: 'Rascunho', referencias: null });
  assert.equal(dados.referencias.length, 0);
  assert.equal(dados.autor, 'Autor não informado');
  assert.equal(dados.paginas, 0);
});

test('caderno abre com as peças e a animação do livro da estante, e tem capa', async () => {
  const { readFile } = await import('node:fs/promises');
  const ler = caminho => readFile(new URL(caminho, import.meta.url), 'utf8');
  const [modulo, painel, estante, css] = await Promise.all([
    ler('../src/ui/athenes_dashboard_caderno.js'), ler('../src/ui/athenes_dashboard.js'),
    ler('../src/ui/athenes_estudo_artigos_estante.js'), ler('../src/css/athenes_dashboard.css')
  ]);
  // Mesmas peças do livro: capa que gira, verso da capa, contracapa, bloco de páginas e folha interna.
  for (const peca of ['ath-livro-3d ath-livro-3d-wrap ath-caderno-3d', 'ath-livro-capa ath-livro-capa-frente', 'ath-livro-capa-verso', 'ath-livro-capa-tras', 'ath-livro-paginas-dir', 'ath-livro-folha-interna']) {
    assert.ok(modulo.includes(peca), `falta a peça ${peca}`);
  }
  assert.ok(modulo.includes('ath-caderno-etiqueta'), 'a capa leva a etiqueta com o título');
  assert.match(painel, /abrirLivro3D\(cardAtual, doc, \{ scrim:/, 'o painel abre o caderno com a função do livro');
  assert.match(estante, /scrim: scrimProprio = null/, 'o livro aceita um fundo escurecido próprio');
  assert.ok(!painel.includes('mostrarCadernoDocumento'), 'a janela antiga do caderno saiu');
  assert.ok(css.includes('.ath-caderno-espiral::before') && !css.includes('.ath-caderno-overlay'));
});

test('busca, ordem e filtro dos documentos ficam no cabeçalho da pasta, como na biblioteca de PDFs', async () => {
  const { readFile } = await import('node:fs/promises');
  const painel = await readFile(new URL('../src/ui/athenes_dashboard.js', import.meta.url), 'utf8');
  assert.match(painel, /filtrosDocs\.className = 'ath-bib-busca-grupo ath-bib-busca-no-topo';\s*acoesAtivas\.parentNode\.insertBefore\(filtrosDocs, acoesAtivas\)/);
});
