import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { iconeOpcao, criarGrupoAlinhamentoTexto, criarBarraItemFigura } from '../src/ui/athenes_figura_ui.js';
import { SUBROTULO_TIPOS, SUBROTULO_FORMATOS } from '../src/core/athenes_figura_layout.js';

const ARQUIVOS = ['figura_ui', 'figura_codigo_ui', 'tabela_ui', 'atalhos_editor', 'simbolos_matematica', 'seletor_fonte', 'historico_versoes_modal',
  'sumario_painel', 'config_pagina_modal', 'editor_estilo_modal', 'painel_propriedades', 'editor_layout_bloco', 'editor_bloco_folha', 'central_estilos_modal'];

const ler = async (nome) => (await readFile(new URL(`../src/ui/athenes_${nome}.js`, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
const semComentarios = (js) => js.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

/** Página de mentira com o mínimo para montar botões fora do navegador. */
function instalarPagina(t) {
  const criar = (tag = 'div') => {
    const el = {
      tagName: tag.toUpperCase(), className: '', innerHTML: '', title: '', dataset: {}, filhos: [], atributos: {}, style: {},
      setAttribute(k, v) { el.atributos[k] = v; }, addEventListener() {}, querySelectorAll() { return []; },
      appendChild(f) { el.filhos.push(f); return f; }
    };
    return el;
  };
  const anterior = globalThis.document;
  globalThis.document = { createElement: criar, getElementById: () => null, head: criar() };
  t.after(() => { globalThis.document = anterior; });
}

const botoes = (el) => el.filhos.flatMap(f => (f.tagName === 'BUTTON' ? [f] : botoes(f)));

test('janelas secundárias: nenhuma letra de interface abaixo de 11px', async () => {
  const miuda = /(?:font(?:-size)?\s*:\s*[^;"'}`]*?|fontSize\s*=\s*['"])(?<![\d.])(?:10|[5-9])(?:\.\d+)?px/;
  const folha = {
    editor_layout_bloco: 3, // prévia do bloco como sai no documento
    editor_bloco_folha: 2 // fonte da fórmula e rótulo dos campos, na própria folha
  };
  for (const nome of ARQUIVOS) {
    const linhas = (await ler(nome)).split('\n').filter(l => miuda.test(l));
    assert.equal(linhas.length, folha[nome] || 0, `${nome}: ${linhas.map(l => l.trim().slice(0, 90)).join(' | ')}`);
  }
});

test('janelas secundárias: ícone é desenho, nunca caractere', async () => {
  for (const nome of ARQUIVOS) {
    const js = semComentarios(await ler(nome));
    assert.doesNotMatch(js, /<button\b[^>]*>\s*\+/, `${nome}: rótulo de botão começando em "+"`);
    assert.doesNotMatch(js, />\s*(?:[✕✖✗×−‹›←→]|&times;|&minus;|&#\d+;|&lt;\/&gt;)\s*</, `${nome}: botão ou estado feito com caractere`);
    assert.doesNotMatch(js, /\.textContent\s*=\s*['"`]\s*(?:[+✕✖×−✓⬇▾▸])/, `${nome}: textContent com caractere de ícone`);
    assert.doesNotMatch(js, /content:\s*["'][^"'\s]/, `${nome}: ::before/::after com caractere`);
    // <option> não aceita SVG; a lista de marcadores do estilo é escolha de quem escreve
    const interfaceSemOpcoes = js.replace(/\bopt\([^)]*\)/g, '').replace(/<option\b[\s\S]*?<\/option>/g, '').replace(/\['■'[^\]]*\]/g, '');
    assert.doesNotMatch(interfaceSemOpcoes, /[✓✔✕✖✗▾▸⬇]/u, `${nome}: caractere no papel de ícone`);
  }
});

test('janelas secundárias: quem usa svgIcone importa svgIcone', async () => {
  for (const nome of ARQUIVOS) {
    const js = await ler(nome);
    if (/\bsvgIcone\(/.test(js)) assert.match(js, /import \{[^}]*\bsvgIcone\b[^}]*\} from '\.\/athenes_icones\.js'/, nome);
  }
});

test('figura: letra dentro de ícone tem pelo menos 11px no tamanho em que aparece', async (t) => {
  instalarPagina(t);
  const icones = [
    ...SUBROTULO_TIPOS.map(v => iconeOpcao('subrotulo_tipo', v)), ...SUBROTULO_FORMATOS.map(v => iconeOpcao('subrotulo_formato', v)),
    iconeOpcao('largura_modo', 'pct'), ...botoes(criarGrupoAlinhamentoTexto({ aoMudar() {} })).map(b => b.innerHTML)
  ];
  for (const svg of icones) {
    assert.match(svg, /<svg[^>]* aria-hidden="true"/);
    for (const [, tam] of svg.matchAll(/font-size="([\d.]+)"/g)) assert.ok(Number(tam) >= 11, svg);
  }
  assert.doesNotMatch(iconeOpcao('subrotulo_tipo', 'nenhum'), /<text/, '"sem rótulos" é um traço desenhado');
  const js = await ler('figura_ui');
  assert.doesNotMatch(js, /font-size="(?:\d|10)(?:\.\d+)?"/);
  assert.match(js, /letraIcone\(p\.prefixo\.slice\(0, 3\), 1[1-9]\)/, 'abreviação da classificação (Grá, Fig, Dia…)');
});

test('figura: a barra da imagem monta com ícones e todos os botões têm nome', (t) => {
  instalarPagina(t);
  const nada = () => {};
  const bloco = { tipo: 'figura', itens: [{ url: 'x.png' }] };
  const lista = botoes(criarBarraItemFigura({ b: bloco, idx: 0, aoAlterar: nada, aoTrocarImagem: nada, aoLimpar: nada, aoEditarCodigo: nada }));
  assert.ok(lista.length >= 7);
  for (const b of lista) assert.ok(b.title || b.atributos['aria-label'], b.innerHTML);
  const codigo = lista.find(b => /código/.test(b.title));
  assert.match(codigo.innerHTML, /^<svg class="ath-icon"[^>]* aria-hidden="true">/);
});
