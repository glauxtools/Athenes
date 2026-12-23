import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { EditorView } from '../src/ui/athenes_editor.js';
import { ICONES } from '../src/ui/athenes_icones.js';
import { calcularRazaoContraste } from '../src/core/athenes_referencias.js';

const ler = async (caminho) => (await readFile(new URL(`../src/${caminho}`, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');

/** Página de mentira: guarda o HTML escrito, os filhos e os ouvintes; querySelector só responde ao que está no HTML. */
function instalarPagina(t) {
  const criar = (tag = 'div') => {
    const el = {
      tagName: tag.toUpperCase(), className: '', id: '', innerHTML: '', dataset: {}, filhos: [], achados: {}, ouvintes: {},
      style: { setProperty(k, v) { this[k] = v; } }, classList: { add() {}, remove() {}, toggle() {} },
      setAttribute() {}, addEventListener(tipo, fn) { (el.ouvintes[tipo] ||= []).push(fn); },
      appendChild(f) { el.filhos.push(f); return f; },
      querySelector(sel) {
        const chave = sel.replace(/^[.#[]|\]$/g, '');
        return el.innerHTML.includes(chave) ? (el.achados[sel] ||= criar()) : null;
      },
      querySelectorAll() { return []; }
    };
    return el;
  };
  const anterior = globalThis.document;
  globalThis.document = { createElement: criar };
  t.after(() => { globalThis.document = anterior; });
}

const visao = (doc, extra = {}) => Object.assign(Object.create(EditorView.prototype), {
  doc, secaoAtivaId: doc.secoes[0].id, blocoSelecionado: null, ligarAlvoDeSolta() {}, ...extra
});

test('lista de blocos: nome inteiro no title, ações com nome e os data-* de sempre', (t) => {
  instalarPagina(t);
  const secao = { id: 's1', blocos: [
    { id: 'b1', tipo: 'paragrafo', estiloId: 'e1', texto: `<b>Um</b> texto "comprido" ${'x'.repeat(60)}` },
    { id: 'b2', tipo: 'divisor' }
  ] };
  const doc = { secoes: [secao], estilos: [{ id: 'e1', nome: 'Título 1 (Seção <Primária>)' }] };
  const li = visao(doc, { blocoSelecionado: secao.blocos[0] }).criarItemBloco(secao.blocos[0], secao);
  assert.equal(li.className, 'rm-bl sel');
  assert.equal(li.dataset.blocoId, 'b1');
  assert.equal(li.draggable, true);
  assert.match(li.innerHTML, /class="rm-bl-nome" title="Título 1 \(Seção &lt;Primária&gt;\): Um texto &quot;comprido&quot; x{60}"/);
  assert.match(li.innerHTML, /<strong>Título 1 \(Seção &lt;Primária&gt;\)<\/strong>/);
  const acoes = [...li.innerHTML.matchAll(/<button type="button" class="rm-ic[^>]*>/g)].map(m => m[0]);
  assert.deepEqual(acoes.map(a => a.match(/data-acao="(\w+)"/)[1]), ['subir', 'descer', 'proximo', 'duplicar', 'dividir', 'remover']);
  for (const a of acoes) {
    assert.match(a, / title="[^"]+"/);
    assert.match(a, / aria-label="[^"]+"/);
    assert.doesNotMatch(a, /style=/, 'o tamanho vem do CSS');
  }
});

test('páginas mestras em uso: nome escapado, quatro ações e só um style por botão', (t) => {
  instalarPagina(t);
  const doc = {
    mestras: [{ id: 'm1', nome: 'Capa <1>', modo_aplicacao: 'fixa' }, { id: 'm2', nome: 'Corpo', orientacao: 'paisagem' }],
    secoes: [{ id: 's1', mestraId: 'm1', blocos: [{}] }, { id: 's2', mestraId: 'm2', blocos: [] }]
  };
  const card = visao(doc).montarCardMestrasEmUso();
  const itens = card.achados['#rmListaMestrasEmUso'].filhos;
  assert.equal(itens.length, 2);
  assert.match(itens[0].className, /rm-mestra-card sel/);
  assert.match(itens[0].innerHTML, /class="rm-mestra-titulo" title="Capa &lt;1&gt;">Capa &lt;1&gt;</);
  assert.match(itens[0].innerHTML, /title="Fixa · Grade 2D · Retrato · 1 bloco"/);
  assert.match(itens[1].innerHTML, /title="Progressiva · Fluxo · Paisagem · 0 blocos"/);
  assert.deepEqual([...itens[0].innerHTML.matchAll(/data-acao="([\w-]+)"/g)].map(m => m[1]), ['subir-secao', 'descer-secao', 'editar-mestra', 'remover-secao']);
  assert.match(itens[0].innerHTML, /data-acao="subir-secao"[^>]*disabled>/, 'a primeira não sobe');
  assert.match(itens[1].innerHTML, /data-acao="descer-secao"[^>]*disabled>/, 'a última não desce');
  for (const [botao] of itens[0].innerHTML.matchAll(/<button[^>]*>/g)) {
    assert.match(botao, /aria-label="[^"]+"/);
    assert.ok((botao.match(/style=/g) || []).length <= 1);
  }
});

test('ações das listas: 28px, à vista no toque com 44px e escondidas só com mouse', async () => {
  const css = await ler('css/athenes_editor.css');
  assert.match(css, /\n\.rm-ic \{ width: 28px; height: 28px;/);
  assert.match(css, /\.rm-ic:disabled \{ opacity: \.35;/);
  const ini = css.indexOf('Listas da esquerda do editor');
  const mouse = css.indexOf('@media (hover: hover) and (pointer: fine)', ini);
  const toque = css.indexOf('@media (pointer: coarse)', mouse);
  assert.ok(ini > 0 && mouse > ini && toque > mouse);
  assert.doesNotMatch(css.slice(ini, mouse), /opacity: 0/, 'fora do mouse nada fica escondido');
  const comMouse = css.slice(mouse, toque);
  assert.match(comMouse, /:not\(\.sel\):is\(:hover, :focus-within\) > \.rm-bl-acoes/, 'aparecem com mouse e com Tab');
  assert.match(comMouse, /\.rm-mestra-card:is\(\.sel, :hover, :focus-within\) > \.rm-mestra-card-acoes \{ opacity: 1/);
  assert.doesNotMatch(comMouse, /acoes \{[^}]*(?:display: none|visibility: hidden)/, 'continuam no caminho do Tab');
  assert.match(comMouse, /:not\(\.sel\) > \.rm-bl-acoes \{[^}]*max-width: calc\(100% - 8px\)/, 'coluna estreita: não passam da borda');
  assert.match(comMouse, /\.rm-blocos-editor \.rm-bl-acoes \.rm-ic \{ flex: 0 1 28px; min-width: 0; \}/, 'e encolhem por igual');
  assert.match(css.slice(toque, toque + 400), /height: 44px/);
});

test('todo ícone pedido pela interface existe', async () => {
  const faltam = [];
  for (const nome of await readdir(new URL('../src/ui/', import.meta.url))) {
    if (!nome.endsWith('.js')) continue;
    for (const [, icone] of (await ler(`ui/${nome}`)).matchAll(/svgIcone\('([\w-]+)'/g)) {
      if (!ICONES[icone] && !['drive', 'google_drive'].includes(icone)) faltam.push(`${nome}: ${icone}`);
    }
  }
  assert.deepEqual(faltam, []);
});

test('painéis do editor e do estúdio: nenhuma letra de interface abaixo de 11px', async () => {
  const miuda = /font(?:-size)?\s*:\s*[^;"'}`]*?(?<![\d.])(?:10|[5-9])(?:\.\d+)?px/;
  const folha = {
    'ui/athenes_editor.js': 1, // foto de capa na folha
    'ui/athenes_editor_layout_bloco.js': 3, // prévia do bloco como sai no documento
    'ui/athenes_editor_mestra.js': 6 // miniatura da página
  };
  for (const arq of ['ui/athenes_editor.js', 'ui/athenes_editor_barra_contextual.js', 'ui/athenes_editor_layout_bloco.js', 'ui/athenes_editor_menus_topo.js',
    'ui/athenes_editor_mestra.js', 'ui/athenes_editor_estilo_modal.js', 'ui/athenes_painel_propriedades.js', 'ui/athenes_painel_zotero.js',
    'ui/athenes_painel_exportar.js', 'ui/athenes_central_estilos_modal.js', 'ui/athenes_assistente_ia_ui.js', 'ui/athenes_estudo_artigos_painel_direito.js',
    'ui/athenes_estudo_artigos_modais.js', 'ui/athenes_estudo_artigos_tela.js', 'css/athenes_paineis.css', 'css/athenes_zotero.css',
    'css/athenes_busca_artigo.css', 'css/athenes_traducao.css', 'css/athenes_panorama.css', 'relations/panel.css']) {
    const linhas = (await ler(arq)).split('\n').filter(l => miuda.test(l));
    assert.equal(linhas.length, folha[arq] || 0, `${arq}: ${linhas.map(l => l.trim().slice(0, 90)).join(' | ')}`);
  }
});

test('iniciais dos avatares seguem a cor da pessoa nos três lugares', async (t) => {
  for (const arq of ['ui/athenes_editor.js', 'ui/athenes_comentarios_ui.js', 'ui/athenes_sugestoes_ui.js']) {
    assert.match(await ler(arq), /import \{ corLetraAvatar \} from '\.\/athenes_dashboard_modais\.js';[\s\S]*corLetraAvatar\(cor/, arq);
  }
  instalarPagina(t);
  const caixa = { innerHTML: '' };
  const v = visao({ secoes: [{ id: 's1' }] }, {
    container: { querySelector: () => caixa },
    colaboradoresOnline: [{ nome: 'Ana Lima', cor: '#F59E0B' }, { nome: 'Rui', cor: '#314F79' }]
  });
  v.atualizarAvataresPresenca();
  assert.match(caixa.innerHTML, /background:#F59E0B; color:#0F172A;[^>]*>AL</);
  assert.match(caixa.innerHTML, /background:#314F79; color:#FFFFFF;[^>]*>R</);
});

test('texto de apoio escurece na interface, mas a folha guarda o tom do documento', async () => {
  const tema = await ler('css/athenes_tema_caneta.css');
  assert.match(tema, /:root \{ --glx-muted: var\(--pen-ink-soft\); \}\n\.ath-folha-a4 \{ --glx-muted: #6B7585; \}/);
  assert.match(await ler('css/athenes_base.css'), /--glx-muted: #6B7585;/, 'o tom da folha é o da base');
  const cor = (nome) => tema.match(new RegExp(`--${nome}: (#[0-9A-Fa-f]{6})`))[1];
  for (const fundo of ['#FFFFFF', cor('pen-blue-2'), cor('pen-orange-2')]) {
    assert.ok(calcularRazaoContraste(fundo, cor('pen-ink-soft')) >= 4.5, fundo);
  }
});

test('Aplicar da citação: com o mouse, branco sobre azul-escuro', async () => {
  const tema = await ler('css/athenes_tema_caneta.css');
  assert.match(tema, /html body \.ath-citacao-popover-aplicar \{[^}]*color: #fff;/);
  const [, hover] = tema.match(/html body \.ath-citacao-popover-aplicar:hover \{([^}]*)\}/);
  assert.match(hover, /background: var\(--pen-blue-3\)/);
  assert.doesNotMatch(hover, /(?<!-)color:/, 'a letra branca da regra base continua valendo');
  assert.ok(calcularRazaoContraste(tema.match(/--pen-blue-3: (#[0-9A-Fa-f]{6})/)[1], '#FFFFFF') >= 7);
});
