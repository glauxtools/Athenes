import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { calcularRazaoContraste } from '../src/core/athenes_referencias.js';

const ler = async (caminho) => (await readFile(new URL(`../src/${caminho}`, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');

const TELAS = [
  'ui/athenes_mestra_canvas_ui.js', 'ui/athenes_editor_mestra.js', 'ui/athenes_editor.js', 'ui/athenes_panorama_ui.js',
  'ui/athenes_contador_ui.js', 'ui/athenes_citacao_popover.js', 'ui/athenes_compartilhar_modal.js', 'ui/athenes_semantica_ui.js',
  'ui/athenes_dashboard.js', 'ui/athenes_arquivos_ui.js', 'ui/athenes_estudo_artigos_tela.js',
  'ui/athenes_estudo_artigos_painel_direito.js', 'ui/athenes_estudo_artigos_modais.js', 'ui/athenes_dashboard_modais.js',
  'ui/athenes_colunas_redim.js', 'relations/panel.js'
];

test('nenhum caractere faz papel de ícone nas telas principais', async () => {
  const proibidos = [
    [/>\s*[+?\u2212×✕✖✗✓↑↓↗⋯‹›▾▸○●]\s*</u, 'caractere sozinho dentro de um botão ou etiqueta'],
    [/>\s*\+ ?\p{L}/u, 'rótulo que começa com "+"'],
    [/\p{L} [↗✓✕](?=\s*(?:<|'|"|`))/u, 'rótulo que termina com símbolo'],
    [/textContent\s*=[^;]*['"`][+\u2212×✕✖✗✓↑↓↗‹›]['"`]/u, 'símbolo escrito por textContent']
  ];
  for (const arquivo of TELAS) {
    const fonte = await ler(arquivo);
    for (const [padrao, motivo] of proibidos) assert.equal(fonte.match(padrao)?.[0], undefined, `${arquivo}: ${motivo}`);
  }
});

test('todo X de janela tem nome para leitor de tela', async () => {
  for (const arquivo of (await readdir(new URL('../src/ui/', import.meta.url))).filter((nome) => nome.endsWith('.js'))) {
    const fonte = await ler(`ui/${arquivo}`);
    for (const [botao, abertura] of fonte.matchAll(/(<button[^>]*>)\s*\$\{svgIcone\('fechar'[^}]*\}\s*<\/button>/g)) assert.match(abertura, /aria-label=/, `${arquivo}: ${botao}`);
  }
});

test('a ajuda da aba de citações chama o botão pelo nome que ele tem', async () => {
  const rotulo = /id="athSelBtnCitar"[\s\S]*?<span>([^<]+)<\/span>/.exec(await ler('ui/athenes_estudo_artigos_tela.js'))[1];
  const ajuda = /clique em <b>\$\{svgIcone\('citacao', 14\)\} ([^<]+)<\/b>/.exec(await ler('ui/athenes_estudo_artigos_painel_direito.js'))[1];
  assert.equal(ajuda, rotulo);
});

test('zoom: 28px no mouse e 44px no toque, sem engordar a pílula nem invadir o vizinho', async () => {
  const tema = await ler('css/athenes_tema_caneta.css');
  assert.match(tema, /\n\.ath-zoom-flutuante-bt \{[^}]*width: 28px;\s*height: 28px;/);
  assert.doesNotMatch(tema, /\.ath-zoom-flutuante-bt \{[^}]*(?:width|height): 2[0-7]px/);

  const toque = /@media \(pointer: coarse\) \{\n  \.ath-zoom-flutuante \{ gap: 0; padding: 0; \}[\s\S]*?\n\}/.exec(tema)?.[0] || '';
  const [, largura, altura] = /\.ath-zoom-indicador \{ width: (\d+)px; min-width: \d+px; height: (\d+)px; \}/.exec(toque) || [];
  const [, sobra, lado] = /> button::before \{ content: ''; position: absolute; inset: -(\d+)px (\d+); \}/.exec(toque) || [];
  assert.ok(Number(largura) >= 44, 'cada botão ocupa 44px de largura');
  assert.ok(Number(altura) + 2 * Number(sobra) >= 44, 'a área de toque chega a 44px de altura');
  assert.ok(Number(altura) <= 36, 'o desenho continua baixo sobre a folha');
  assert.equal(lado, '0', 'a área extra não passa por cima do botão do lado');
  assert.match(toque, /\n  \.ath-zoom-flutuante-bt,\n  [^\n{]*\.ath-zoom-indicador \{/, 'os três botões crescem, não só o do meio');
  for (const botao of ['ath-zoom-flutuante-bt', 'ath-zoom-indicador']) assert.match(tema, new RegExp(`\\.${botao} \\{[^}]*position: relative`), 'sem posição própria a área de toque cobre a pílula inteira');

  // a pílula (3 botões + borda + margens de 8px) cabe no que o contador deixa livre em tela de celular
  const reserva = Number(/\(pointer: coarse\) and \(max-width: 640px\) \{\n  \.ath-contador-flutuante \{[^}]*- (\d+)px\)/.exec(tema)?.[1]);
  assert.ok(reserva >= 3 * Number(largura) + 2 + 8 + 8 + 8, 'contador e zoom não se encostam');
  const reservas = [...tema.matchAll(/\.ath-contador-flutuante \{[^}]*max-width: calc\([^;]*- (\d+)px\)/g)].map(m => Number(m[1]));
  assert.deepEqual(reservas, [152, 122, 184, 160], 'mouse largo e estreito, toque largo e estreito: medidas na tela, com 10px ou mais de folga até o zoom');

  // no celular: acima da faixa de blocos (58px) e abaixo do aviso; os 12px são o respiro de baixo do .rm-editor
  const base = 12 + Number(/#athAppEditor \.ath-zoom-flutuante, #athAppEditor \.ath-contador-flutuante \{ bottom: (\d+)px; \}/.exec(tema)?.[1]);
  const aviso = Number(/body:has\(#athAppEditor\) \.ath-avisos \{ --ath-aviso-base: (\d+)px; \}/.exec(tema)?.[1]);
  assert.ok(base + 1 - Number(sobra) >= 58, 'a área de toque não invade a faixa de blocos');
  assert.ok(base + Number(altura) + 2 + Number(sobra) - 1 <= aviso, 'a área de toque não fica embaixo do aviso');
});

test('o verde de "conectado" passa de 4,5:1 e o texto da interface não desce de 11px', async () => {
  const verde = /--pen-ok: (#[0-9A-Fa-f]{6})/.exec(await ler('css/athenes_tema_caneta.css'))[1];
  const painel = await ler('css/athenes_dashboard.css');
  for (const regra of painel.match(/\.ath-btn-zotero-ok[^{]*\{[^}]*\}/g)) assert.match(regra, /color: var\(--pen-ok\) !important/);
  for (const fundo of ['#ECFDF5', '#FFFFFF', '#FFEBD9']) assert.ok(calcularRazaoContraste(verde, fundo) >= 4.5, `${verde} sobre ${fundo}`);

  // o único 10px do editor é o selo de escala do mapa, que é desenhado dentro da folha
  const pequenos = { 'css/athenes_editor.css': 1, 'css/athenes_dashboard.css': 0, 'css/athenes_estante_3d.css': 0, 'css/athenes_panorama.css': 0, 'css/athenes_tema_caneta.css': 0, 'relations/controls.css': 0, 'relations/panel.css': 0, 'ui/athenes_mestra_canvas_ui.js': 0 };
  for (const [arquivo, esperado] of Object.entries(pequenos)) {
    const achados = (await ler(arquivo)).match(/(?:font-size:\s*|font:[^;{}]*?\s)(?:\d|10)(?:\.\d+)?px/g) || [];
    assert.equal(achados.length, esperado, `${arquivo}: ${achados.join(', ')}`);
  }
});

test('contador: com texto selecionado, a palavra some no celular de 320px em vez de ser cortada', async () => {
  const js = await readFile(new URL('../src/ui/athenes_contador_ui.js', import.meta.url), 'utf8');
  const tema = (await readFile(new URL('../src/css/athenes_tema_caneta.css', import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
  assert.match(js, /de \$\{fmt\(c\.palavras\)\}<span class="ath-contador-un">&nbsp;/);
  assert.match(tema, /@media \(pointer: coarse\) and \(max-width: 359px\) \{[^}]*\.ath-contador-un \{ display: none; \}/);
});

// nomes que só acompanham uma classe com estilo, ou que levam o estilo escrito no próprio elemento
const SEM_ESTILO = new Set(['ath-modal-body', 'ath-modal-historico', 'ath-modal-pastas-lista']);
test('toda janela usa o fundo padrão: as que usavam classe sem estilo abriam fora da tela', async () => {
  const { readdir } = await import('node:fs/promises');
  const css = (await Promise.all((await readdir(new URL('../src/css/', import.meta.url))).map(f => readFile(new URL(`../src/css/${f}`, import.meta.url), 'utf8')))).join('\n');
  for (const nome of (await readdir(new URL('../src/ui/', import.meta.url))).filter(f => f.endsWith('.js'))) {
    const js = await readFile(new URL(`../src/ui/${nome}`, import.meta.url), 'utf8');
    const doJs = js.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [classe] of doJs.matchAll(/\bath-modal[a-z-]*/g)) {
      if (!SEM_ESTILO.has(classe)) assert.match(css, new RegExp(`\\.${classe}(?![\\w-])`), `${nome}: ${classe} não tem estilo`);
    }
    const fundos = doJs.match(/className ?= ?'ath-modal-backdrop\b/g)?.length || 0, caixas = doJs.match(/class(?:="|Name = ')ath-modal(?: [^"']*)?["']/g)?.length || 0;
    assert.ok(caixas >= fundos, `${nome}: ${fundos} fundo(s) de janela para ${caixas} caixa(s) .ath-modal`);
  }
  const estudo = await readFile(new URL('../src/ui/athenes_estudo_artigos.js', import.meta.url), 'utf8');
  assert.equal(estudo.match(/this\.abrirModalMoverLivro\(art\.id\)/g)?.length, 2, 'mover pelo menu da obra e pelo livro aberto');
  const pastas = await readFile(new URL('../src/ui/athenes_estudo_artigos_pastas.js', import.meta.url), 'utf8');
  assert.match(pastas, /data-pasta-destino-id="\$\{escapeHtml\(p\.id\)\}"[\s\S]{0,900}background:\$\{escapeHtml\(p\.cor/, 'pasta compartilhada vem de outra pessoa');
  assert.match(pastas, /filter\(p => p && p\.id !== RAIZ_BIBLIOGRAFIA\)/, 'a raiz aparece uma vez só');
});

test('remontar o editor não soma ouvintes na página', async () => {
  const editor = await ler('ui/athenes_editor.js');
  const montar = editor.slice(editor.indexOf('\n  renderizar() {'), editor.indexOf('\n  renderizar() {') + 900);
  assert.match(montar, /this\._ouvintes\?\.abort\(\);\s*this\._ouvintes = new AbortController\(\);/);
  // todo ouvinte da página sai com a montagem; o único fora disso se remove sozinho no primeiro clique fora
  const soltos = (fonte) => [...fonte.matchAll(/(?:document|window)\.addEventListener\(/g)].map(m => fonte.slice(m.index, fonte.indexOf(');\n', m.index)))
    .filter(trecho => !/(?:signal: this\._ouvintes\?\.signal \}|daMontagem)$/.test(trecho.trim()));
  assert.deepEqual(soltos(editor).map(s => s.slice(0, 60)), ["document.addEventListener('mousedown', function f(e2) { if ("]);
  const menus = await ler('ui/athenes_editor_menus_topo.js');
  assert.deepEqual(soltos(menus), []);
  assert.match(menus, /const daMontagem = \{ signal: this\._ouvintes\?\.signal \};/);
  for (const fonte of [editor, menus, await ler('ui/athenes_editor_barra_contextual.js')]) assert.doesNotMatch(fonte, /_(?:menus\w*Registrados|teclasVariosLigadas)/, 'registrar uma vez só prende o ouvinte à primeira tela');
  // "Sair" chamava uma função que o arquivo não importa e parava ali, com a pessoa ainda conectada
  assert.doesNotMatch(menus, /encerrarSessao/);
  assert.match(menus, /athBtnDesconectarGoogle'\)\?\.addEventListener\('click', \(\) => \{\s*fecharTodos\(\);\s*this\.onLogout\(\);/);
  assert.match(menus, /if \(this\.menuTopoAberto === 'semantica'\) this\.semanticaUI\?\.renderizarConteudoPopover\(popovers\.semantica\);/, 'painel aberto na remontagem volta com conteúdo');
  assert.match(await ler('ui/athenes_semantica_ui.js'), /athBtnDesligarPincelTopo'\)\?\.addEventListener\('click', \(e\) => \{\s*e\.stopPropagation\(\);/);
  assert.match(await ler('ui/athenes_estudo_artigos_pastas.js'), /moverArquivosDoArtigoNoDrive\(\{ \.\.\.artigo \}, pastaDestinoId\)/, 'o Drive não escreve no objeto da lista');
  assert.match(await ler('ui/athenes_app.js'), /navegarParaLogin\(docIdLink = null\) \{\s*this\.descarregarSalvamento\(\);\s*this\.editorView\?\.desmontarAtalhos\?\.\(\);/);
  assert.match(editor.slice(editor.indexOf('\n  desmontarAtalhos() {')), /^[\s\S]{0,1500}this\._ouvintes\?\.abort\(\);/, 'sair do editor também desliga');
  assert.match(await ler('ui/athenes_tabela_ui.js'), /addEventListener\('mouseup', encerrarArraste, \{ once: true \}\)/);
  assert.match(await ler('ui/athenes_colunas_redim.js'), /removeEventListener\?\.\('resize', ouvinteDeTela\.get\(cfg\.nome\)\)/);
});

test('desenho da página mestra: folha e zoom cabem no celular e o aviso não cobre os botões de cima', async () => {
  const mestra = await ler('ui/athenes_mestra_canvas_ui.js');
  const base = mestra.indexOf('.ath-mc-corpo{'), celular = mestra.indexOf('@media (max-width:760px){.ath-mc-corpo{grid-template-columns:minmax(0,1fr);grid-template-rows:');
  assert.ok(base > 0 && celular > base, 'propriedades embaixo da folha: ao lado, a coluna fixa de 340px deixava a folha com 2px');
  const tema = await ler('css/athenes_tema_caneta.css');
  const geral = tema.lastIndexOf('.ath-cod-ov, .ath-mc)) .ath-aviso'), proprio = tema.indexOf('body:has(.ath-mc) .ath-avisos { top: auto !important; bottom:');
  assert.ok(geral > 0 && proprio > geral, 'a regra da mestra vem depois da regra das janelas, senão perde para ela');
});
