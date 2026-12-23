import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { mostrarAviso } from '../src/ui/athenes_aviso.js';
import { corLetraAvatar } from '../src/ui/athenes_dashboard_modais.js';
import { htmlBilheteEstante, htmlBilheteObras, nomeTipoDoc, obterDadosCaderno } from '../src/ui/athenes_dashboard_caderno.js';
import { DashboardView } from '../src/ui/athenes_dashboard.js';
import { GerenciadorArquivosUI } from '../src/ui/athenes_arquivos_ui.js';
import { svgIcone } from '../src/ui/athenes_icones.js';
import { calcularRazaoContraste } from '../src/core/athenes_referencias.js';
import { CORES_COLABORADORES } from '../src/core/athenes_colaboracao.js';

/** Página de mentira só com o que o aviso usa: guarda os ouvintes e devolve os botões que estiverem no HTML. */
function instalarPagina(t) {
  const criar = () => {
    const el = {
      style: { setProperty() {} }, ouvintes: {}, filhos: [], botoes: {}, innerHTML: '', isConnected: false, disabled: false,
      setAttribute() {},
      addEventListener(tipo, fn) { el.ouvintes[tipo] = fn; },
      appendChild(f) { f.isConnected = true; f.pai = el; el.filhos.push(f); },
      remove() { el.isConnected = false; if (el.pai) el.pai.filhos = el.pai.filhos.filter(f => f !== el); },
      querySelector(sel) { return el.innerHTML.includes(sel.slice(1)) ? (el.botoes[sel] ||= criar()) : null; },
      clicar() { return el.ouvintes.click?.({ stopPropagation() {}, currentTarget: el }); }
    };
    return el;
  };
  const body = criar();
  const anterior = globalThis.document;
  globalThis.document = {
    head: criar(), body, createElement: criar,
    querySelector: (sel) => (sel === '.ath-avisos' ? body.filhos.find(f => f.className === 'ath-avisos') || null : null)
  };
  t.after(() => { globalThis.document = anterior; });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  return { avisos: () => body.filhos.find(f => f.className === 'ath-avisos')?.filhos || [], host: () => body.filhos[0] };
}

test('aviso com ação mostra o botão, escapa o texto e chama a função dentro do clique', async (t) => {
  const pagina = instalarPagina(t);
  let chamadas = 0;
  mostrarAviso('Sem <b>Drive</b>', { forcar: true, acao: { rotulo: 'Conectar <Drive>', icone: 'drive', fn: () => { chamadas++; } } });
  const [aviso] = pagina.avisos();
  assert.match(aviso.innerHTML, /Sem &lt;b&gt;Drive/);
  assert.match(aviso.innerHTML, /ath-btn-primary[^>]*ath-aviso-acao"><svg[\s\S]*Conectar &lt;Drive&gt;/, 'botão com ícone e rótulo escapado');
  const clique = aviso.querySelector('.ath-aviso-acao').clicar();
  assert.equal(chamadas, 1, 'sem espera antes da função: a janela do Google só abre dentro do clique');
  await clique;
  t.mock.timers.tick(200);
  assert.equal(pagina.avisos().length, 0, 'aviso comum fecha ao usar a ação');
});

test('aviso sem ação continua como antes: sem botão extra e some sozinho', (t) => {
  const pagina = instalarPagina(t);
  mostrarAviso('Documento salvo', { tipo: 'sucesso', forcar: true });
  assert.doesNotMatch(pagina.avisos()[0].innerHTML, /ath-aviso-acao/);
  assert.match(pagina.avisos()[0].innerHTML, /aria-label="Fechar aviso"/);
  t.mock.timers.tick(9000);
  t.mock.timers.tick(200);
  assert.equal(pagina.avisos().length, 0);
});

test('aviso fixo não some com o tempo nem ao tocar nele: só no X ou por quem o abriu', async (t) => {
  const pagina = instalarPagina(t);
  let terminar;
  const fechar = mostrarAviso('Texto sem salvar', { ms: 0, forcar: true, acao: { rotulo: 'Conectar', icone: 'drive', fn: () => new Promise(r => { terminar = r; }) } });
  const [aviso] = pagina.avisos();
  t.mock.timers.tick(600000);
  assert.equal(aviso.ouvintes.click, undefined);
  assert.equal(pagina.avisos().length, 1);
  const botao = aviso.querySelector('.ath-aviso-acao');
  const clique = botao.clicar();
  assert.equal(botao.disabled, true, 'desligado enquanto conecta');
  terminar();
  await clique;
  assert.equal(botao.disabled, false);
  assert.equal(pagina.avisos().length, 1, 'clicar não basta: quem chamou confirma que resolveu');
  fechar();
  t.mock.timers.tick(200);
  assert.equal(pagina.avisos().length, 0);
});

test('avisos saem de baixo e ficam por cima das janelas', async (t) => {
  const pagina = instalarPagina(t);
  mostrarAviso('Posição', { forcar: true });
  const estilo = pagina.host().style.cssText;
  assert.match(estilo, /bottom:calc\(var\(--ath-aviso-base,64px\) \+ var\(--ath-aviso-teclado,0px\)/);
  assert.doesNotMatch(estilo, /top:/);
  assert.ok(Number(estilo.match(/z-index:(\d+)/)[1]) > 100010, 'acima do popover mais alto da tela');
});

test('risco de perder texto: um aviso só, com Conectar Drive, que fica até haver onde salvar', async (t) => {
  const { AthenesApp } = await import('../src/ui/athenes_app.js');
  const pagina = instalarPagina(t);
  const app = Object.assign(Object.create(AthenesApp.prototype), {
    tela: 'editor', agendarEnvioDrive() {}, agendarEnvioNuvem() {}, atualizarIndicadorSalvo() {}
  });
  const doc = { id: 'doc_aviso', titulo: 'Teste', secoes: [], paginas: [] };
  app.gravarDocumento(doc);
  app.gravarDocumento(doc);
  assert.equal(pagina.avisos().length, 1);
  assert.match(pagina.avisos()[0].innerHTML, /ainda não está salvo[\s\S]*Conectar Drive/);
  t.mock.timers.tick(600000);
  assert.equal(pagina.avisos().length, 1);
  app.marcarSalvo('no Google Drive');
  t.mock.timers.tick(200);
  assert.equal(pagina.avisos().length, 0);
  assert.equal(app._avisouSemDestino, false, 'se o risco voltar, avisa de novo');
});

test('risco: a sessão que venceu e depois o texto sem destino não deixam aviso preso na tela', async (t) => {
  const { AthenesApp } = await import('../src/ui/athenes_app.js');
  const pagina = instalarPagina(t);
  const app = Object.assign(Object.create(AthenesApp.prototype), { tela: 'editor', atualizarIndicadorSalvo() {} });
  app.avisarRisco('Sua sessão venceu.', 'Entrar de novo');
  app.avisarRisco('Este texto ainda não está salvo.', 'Conectar Drive');
  t.mock.timers.tick(200);
  assert.equal(pagina.avisos().length, 1, 'o segundo toma o lugar do primeiro');
  assert.match(pagina.avisos()[0].innerHTML, /ainda não está salvo/);
  app.encerrarAvisoDeRisco();
  t.mock.timers.tick(200);
  assert.equal(pagina.avisos().length, 0);
});

test('letra das iniciais: a mais legível para cada cor que a pessoa pode escolher', () => {
  assert.equal(corLetraAvatar('#F59E0B'), '#0F172A', 'laranja: branco dava 2,15:1');
  assert.equal(corLetraAvatar('#314F79'), '#FFFFFF');
  for (const cor of CORES_COLABORADORES) {
    const letra = corLetraAvatar(cor);
    const outra = letra === '#FFFFFF' ? '#0F172A' : '#FFFFFF';
    assert.ok(calcularRazaoContraste(cor, letra) >= calcularRazaoContraste(cor, outra), cor);
    assert.ok(calcularRazaoContraste(cor, letra) >= 4.2, `${cor}: ${calcularRazaoContraste(cor, letra)}`);
  }
  for (const invalida of [undefined, '', 'red', '#12']) assert.equal(corLetraAvatar(invalida), '#FFFFFF', 'sem cor válida, fica o azul padrão');
});

test('bilhete da estante vazia: botão Novo Documento com ícone e nome da pasta escapado', () => {
  const vazio = htmlBilheteEstante({ nomePasta: 'Campo <2026>' });
  assert.match(vazio, /<button type="button" class="ath-btn ath-btn-primary" data-bilhete="novo"><svg[\s\S]*<span>Novo Documento<\/span>/);
  assert.match(vazio, /Campo &lt;2026&gt;/);
  assert.doesNotMatch(vazio, /\+ Novo Documento/);
  assert.match(htmlBilheteEstante({ filtrando: true }), /data-bilhete="limpar"/);
  assert.doesNotMatch(htmlBilheteEstante({ filtrando: true }), /data-bilhete="novo"/);
  assert.doesNotMatch(htmlBilheteEstante({ compartilhados: true }), /<button/, 'na pasta de outras pessoas não dá para criar');
  const leitura = htmlBilheteEstante({ nomePasta: 'Orientação <2026>', somenteLeitura: true });
  assert.doesNotMatch(leitura, /<button/, 'em pasta só de leitura também não');
  assert.match(leitura, /Orientação &lt;2026&gt;[\s\S]*só de leitura/);
  assert.match(htmlBilheteEstante({ filtrando: true, somenteLeitura: true }), /data-bilhete="limpar"/, 'a busca continua podendo ser limpa');
  for (const caso of [{}, { filtrando: true }, { compartilhados: true }, { somenteLeitura: true }]) assert.match(htmlBilheteEstante(caso), /ath-docs-bilhete-icone[^>]*><svg/);
});

/** Tela inicial de mentira, sem documentos: atualizarGrid mostra o bilhete e liga os botões dele. */
function abrirEstanteVazia(dados = {}) {
  const criar = () => ({
    innerHTML: '', value: '', cliques: 0, ouvintes: {}, botoes: {}, classList: { remove() {} },
    addEventListener(tipo, fn) { this.ouvintes[tipo] = fn; },
    click() { this.cliques++; this.ouvintes.click?.(); },
    querySelector(sel) { return this.innerHTML.includes(sel.slice(1, -1)) ? (this.botoes[sel] ||= criar()) : null; }
  });
  const partes = { '#athDocsGrid': criar(), '#athDashBusca': criar(), '[data-filtro-tipo="todos"]': criar() };
  const janelas = [];
  const painel = Object.assign(Object.create(DashboardView.prototype), {
    documentos: [], filtroBusca: '', filtroTipo: 'todos', pastaAtivaId: 'p1',
    pastasDrive: [{ id: 'p1', nome: 'Campo', subpastas: [] }],
    container: { querySelector: (sel) => partes[sel] || null, querySelectorAll: () => [] },
    abrirModalNovoDoc: (opcoes) => janelas.push(opcoes)
  }, dados);
  painel.atualizarGrid();
  return { painel, partes, janelas, botao: (acao) => partes['#athDocsGrid'].querySelector(`[data-bilhete="${acao}"]`) };
}

test('bilhete: "Novo Documento" abre a janela já na pasta aberta', () => {
  const { janelas, botao } = abrirEstanteVazia();
  botao('novo').click();
  assert.deepEqual(janelas, [{ pastaId: 'p1' }]);
});

test('bilhete: "Limpar busca e filtro" esvazia a busca e volta o filtro para todos', () => {
  const { painel, partes, botao } = abrirEstanteVazia({ filtroBusca: 'solo', filtroTipo: 'artigo' });
  partes['#athDashBusca'].value = 'solo';
  assert.equal(botao('novo'), null);
  botao('limpar').click();
  assert.equal(painel.filtroBusca, '');
  assert.equal(partes['#athDashBusca'].value, '');
  assert.equal(partes['[data-filtro-tipo="todos"]'].cliques, 1);
});

test('bilhete: pasta compartilhada só para leitura não oferece criar; com edição, oferece', () => {
  const pasta = { id: 'p1', nome: 'Grupo', origem: 'compartilhada', subpastas: [] };
  assert.equal(abrirEstanteVazia({ pastasDrive: [pasta] }).botao('novo'), null);
  assert.ok(abrirEstanteVazia({ pastasDrive: [{ ...pasta, permissao: 'edicao' }] }).botao('novo'));
});

test('tipo do documento aparece com acento; tipo desconhecido não quebra', () => {
  assert.equal(nomeTipoDoc('relatorio').toUpperCase(), 'RELATÓRIO');
  assert.equal(obterDadosCaderno({ tipoDoc: 'relatorio' }).tipo, 'Relatório');
  assert.equal(nomeTipoDoc('nota_de_campo'), 'nota de campo');
  assert.equal(nomeTipoDoc(undefined), 'Documento');
});

test('barra de selecionados: todos os botões com ícone, e o X com nome', (t) => {
  const pagina = instalarPagina(t);
  const arquivos = Object.assign(Object.create(GerenciadorArquivosUI.prototype), { sel: new Set(['a', 'b']), barra: null });
  arquivos.atualizarBarra();
  const html = pagina.host().innerHTML;
  assert.match(html, /2 selecionados/);
  const botoes = html.match(/<button[\s\S]*?<\/button>/g);
  assert.equal(botoes.length, 4);
  for (const b of botoes) assert.match(b, /title="[^"]+"[\s\S]*<svg/, b);
  assert.match(botoes[3], /data-a="limpar"[^>]*aria-label="Limpar seleção"/);
});

test('celular: capa fechada tem título de 11px reais e um botão com 44px de toque; aberta não muda', async () => {
  const css = await readFile(new URL('../src/css/athenes_tema_caneta.css', import.meta.url), 'utf8');
  const bloco = css.slice(css.indexOf('Celular: capa fechada só com o que dá para ler'), css.indexOf('linha "Situação" da ficha'));
  assert.match(bloco, /--ath-px: calc\(1px \/ var\(--cad-k, 1\)\)/);
  assert.match(bloco, /--ath-px: calc\(1px \/ var\(--ath-livro-k, 1\)\)/);
  assert.equal(bloco.match(/font-size: calc\(11 \* var\(--ath-px\)\)/g).length, 2, 'caderno e livro');
  assert.match(bloco, /inset: calc\(-11\.5 \* var\(--ath-px\)\)/, '24 de desenho + folga dos dois lados = 44');
  for (const [, seletor] of bloco.matchAll(/^ {2}(\.ath-(?:docs-grid|estante-3d)[^{]+)\{(?! --ath-px)/gm)) {
    assert.match(seletor, /:not\(\.aberto|ath-livro-fechando/, `vale também com o caderno aberto: ${seletor}`);
  }
});

test('estante de obras vazia usa o mesmo bilhete e só fala em filtro quando há filtro', () => {
  const vazia = htmlBilheteObras();
  assert.match(vazia, /Nenhuma obra ainda/);
  assert.match(vazia, /id="athBtnVincularArtigoVazio"/);
  assert.doesNotMatch(vazia, /filtro/i);
  assert.match(htmlBilheteObras({ temObras: true }), /Nenhuma obra aqui/);
  assert.match(htmlBilheteObras({ nomePasta: 'Campo <2026>' }), /Nenhuma obra em “Campo &lt;2026&gt;”/);
  const filtrando = htmlBilheteObras({ filtrando: true, nomePasta: 'Solo <b>' });
  assert.match(filtrando, /id="athBtnLimparFiltrosVazio"/);
  assert.match(filtrando, /de “Solo &lt;b&gt;” combina com a busca ou os filtros/);
  assert.doesNotMatch(filtrando, /athBtnVincularArtigoVazio/);
  assert.doesNotMatch(htmlBilheteObras({ compartilhados: true }), /<button/, 'no que outras pessoas compartilharam não dá para vincular');
  for (const caso of [{}, { filtrando: true }, { compartilhados: true }]) assert.match(htmlBilheteObras(caso), /ath-docs-bilhete-icone[^>]*><svg/);
});

test('desenho de ícone não deixa pedaço de código no texto do botão', async () => {
  const fonte = await readFile(new URL('../src/ui/athenes_icones.js', import.meta.url), 'utf8');
  const nomes = [...fonte.matchAll(/^\s{2}'?([a-z][\w-]*)'?:\s*'</gm)].map(m => m[1]);
  assert.ok(nomes.length > 50);
  for (const nome of nomes) {
    const solto = svgIcone(nome, 16).replace(/<text\b[^>]*>[^<]*<\/text>/g, '').replace(/<[^>]*>/g, '').trim();
    assert.equal(solto, '', `ícone "${nome}" tem texto solto: ${solto}`);
  }
});

test('em tela pequena o aviso fixo espera a janela fechar; o passageiro continua aparecendo', async () => {
  const js = await readFile(new URL('../src/ui/athenes_aviso.js', import.meta.url), 'utf8');
  const css = await readFile(new URL('../src/css/athenes_tema_caneta.css', import.meta.url), 'utf8');
  assert.match(js, /ms > 0 \? '' : ' ath-aviso-fixo'/);
  assert.match(css, /@media \(max-width: 1024px\) \{[^@]*\.ath-modal-backdrop[^{]*\) \.ath-aviso-fixo \{ display: none !important; \}/);
  assert.doesNotMatch(css, /\.ath-aviso-card \{ display: none/);
});
