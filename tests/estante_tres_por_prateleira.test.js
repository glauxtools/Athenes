import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { larguraSoOscilou, medirFileira } from '../src/ui/athenes_dashboard_caderno.js';
import { DashboardView } from '../src/ui/athenes_dashboard.js';
import { EstudoArtigosView } from '../src/ui/athenes_estudo_artigos.js';

const TELAS = [320, 344, 360, 375, 390, 412, 430, 480, 620];
const BARRAS = [0, 14];

/** Quantos itens de largura `w` o navegador põe na primeira fileira (flex-wrap: quebra quando passa da largura). */
function porFileiraNoNavegador(largura, w, espaco) {
  let n = 0;
  for (let soma = w; soma <= largura; soma += espaco + w) n++;
  return n;
}

const estiloFalso = () => {
  const v = {};
  return { v, setProperty(k, x) { v[k] = x; }, getPropertyValue: (k) => v[k] ?? '', removeProperty(k) { delete v[k]; } };
};

/** Mede a grade de verdade (ajustarEstanteCadernos) com uma página de mentira na largura pedida. */
function ajustarCadernos(t, { util, css }) {
  const anterior = globalThis.getComputedStyle;
  t.after(() => { globalThis.getComputedStyle = anterior; });
  globalThis.getComputedStyle = () => ({ ...css, getPropertyValue: (k) => css[k] ?? '' });
  const grid = { clientWidth: util + parseFloat(css.paddingLeft) + parseFloat(css.paddingRight), style: estiloFalso() };
  Object.assign(Object.create(DashboardView.prototype), { container: null }).ajustarEstanteCadernos(grid);
  return { grid, w: parseFloat(grid.style.v['--cad-w']), h: parseFloat(grid.style.v['--cad-h']), k: Number(grid.style.v['--cad-k']), linhas: Number(grid.style.v['--cad-linhas']), n: Number(grid.style.v['--cad-por-fileira']) };
}
const CSS_CELULAR = { paddingLeft: '18px', paddingRight: '8px', columnGap: '16px', '--cad-min': '184px', '--cad-fixos': '3' };

test('celular: sempre três cadernos por prateleira, com e sem barra de rolagem, e sem quebrar', (t) => {
  for (const tela of TELAS) for (const barra of BARRAS) for (const contorno of [108, 106]) {
    const util = tela - contorno - barra; // o que sobra dentro da estante (contorno de 1,5px vira 1px em tela comum)
    const { w, h, k, linhas, n } = ajustarCadernos(t, { util, css: CSS_CELULAR });
    const onde = `${tela}px, barra ${barra}: ${util}px úteis`;
    assert.equal(n, 3, onde);
    // clientWidth vem arredondado: a largura real pode ser até 0,5px menor
    for (const real of [util, util - 0.5]) assert.equal(porFileiraNoNavegador(real, 184 * k, 16), 3, `${onde}, real ${real}`);
    assert.ok(3 * 184 * k + 32 >= util - 3, `${onde}: a prateleira fica cheia`);
    assert.ok(Math.abs(184 * k - w) < 0.05, 'a largura guardada e a escala dizem a mesma coisa');
    assert.ok(linhas >= 2, `${onde}: título com pelo menos duas linhas`);
    assert.ok(7 + linhas * 13.2 <= h - 32, `${onde}: ${linhas} linhas de título não chegam ao botão Mais ações`);
  }
});

test('o caso medido no navegador: 255px úteis dava k arredondado para cima e um caderno por prateleira', (t) => {
  assert.equal(porFileiraNoNavegador(255, 184 * 0.6495, 16), 1, 'a conta antiga: 2 x 184 x 0,6495 + 16 = 255,016');
  const { k, n, linhas } = ajustarCadernos(t, { util: 255, css: CSS_CELULAR });
  assert.equal(n, 3);
  assert.equal(porFileiraNoNavegador(255, 184 * k, 16), 3);
  assert.equal(linhas, 4);
});

test('computador e tablet: a fileira também não quebra em nenhuma largura', (t) => {
  const css = { paddingLeft: '26px', paddingRight: '30px', columnGap: '50px', '--cad-min': '184px', '--cad-fixos': '' };
  for (let util = 500; util <= 2400; util += 7) {
    const { w, n } = ajustarCadernos(t, { util, css });
    assert.equal(n, Math.floor((util + 50) / 234), `${util}px`);
    assert.equal(porFileiraNoNavegador(util - 0.5, w, 50), n, `${util}px`);
  }
});

test('celular: sempre três livros por prateleira na escala certa', (t) => {
  const anterior = globalThis.window;
  t.after(() => { globalThis.window = anterior; });
  for (const tela of TELAS) for (const barra of BARRAS) for (const contorno of [82, 80]) {
    globalThis.window = { matchMedia: (q) => ({ matches: tela <= Number(q.match(/max-width: (\d+)px/)[1]) }) };
    const largura = tela - contorno - barra;
    const espaco = tela <= 520 ? 24 : 38;
    const catalogo = { style: estiloFalso() };
    const grid = { style: estiloFalso(), closest: () => catalogo };
    const n = EstudoArtigosView.prototype.ajustarEstanteLivros.call({}, grid, largura);
    const k = Number(grid.style.v['--ath-livro-k']);
    const onde = `${tela}px, barra ${barra}`;
    assert.equal(n, 3, onde);
    assert.ok(3 * 164 * k + 2 * espaco <= largura - 36, `${onde}: três livros cabem`);
    assert.ok(3 * 164 * k + 2 * espaco >= largura - 39, `${onde}: a prateleira fica cheia`);
    assert.equal(catalogo.style.v['--ath-livro-k'], String(k), 'os fichários recebem a mesma escala');
    const linhas = Number(grid.style.v['--ath-livro-linhas']);
    assert.ok(linhas >= 2 && 9 + linhas * 13.2 <= 226 * k, `${onde}: ${linhas} linhas de título dentro da capa`);
  }
});

test('livros: na tela larga a escala sai e a conta de sempre continua', (t) => {
  const anterior = globalThis.window;
  t.after(() => { globalThis.window = anterior; });
  globalThis.window = { matchMedia: () => ({ matches: false }) };
  const grid = { style: estiloFalso(), closest: () => null };
  grid.style.setProperty('--ath-livro-k', '0.42');
  assert.equal(EstudoArtigosView.prototype.ajustarEstanteLivros.call({}, grid, 2100), 8);
  assert.deepEqual(grid.style.v, {});
});

test('barra de rolagem que some e volta não faz a estante se refazer sem parar', () => {
  const m = {};
  assert.equal(larguraSoOscilou(m, 269), false);
  assert.equal(larguraSoOscilou(m, 255), false, 'a barra apareceu: mais estreita, ajusta');
  assert.equal(larguraSoOscilou(m, 269), true, 'a barra sumiu por causa do ajuste: fica como está');
  assert.equal(larguraSoOscilou(m, 255), false);
  assert.equal(larguraSoOscilou(m, 600), false, 'celular virado: ajusta');
  assert.equal(larguraSoOscilou(m, 255), false, 'e volta a ajustar ao desvirar');
});

test('medirFileira: escala nunca passa de 1 nem é arredondada para cima', () => {
  assert.equal(medirFileira({ largura: 700, espaco: 50 }).k, 1);
  for (let largura = 150; largura < 520; largura++) {
    const { k, w } = medirFileira({ largura, espaco: 16, fixos: 3 });
    assert.ok(184 * k <= w, `${largura}px`);
  }
});

test('tema: três por prateleira até 620px e o limite de linhas vem da conta', async () => {
  const css = (await readFile(new URL('../src/css/athenes_tema_caneta.css', import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
  assert.match(css, /@media \(max-width: 620px\) \{\n {2}\.ath-docs-grid \{ --cad-fixos: 3; --cad-gap: 26px; gap: 26px 16px; padding: 8px 8px 200px 18px; \}/);
  assert.match(css, /-webkit-line-clamp: var\(--cad-linhas, \d\)/);
  assert.match(css, /-webkit-line-clamp: var\(--ath-livro-linhas, \d\)/);
});

test('tema: na seleção, a caixa de marcar não cobre o Mais ações em nenhuma tela', async (t) => {
  const css = (await readFile(new URL('../src/css/athenes_tema_caneta.css', import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
  const estreita = css.slice(css.indexOf('@media (max-width: 370px) {'));
  const px = (texto, re) => Number(texto.match(re)[1]);
  const CAIXA = /ath-modo-selecao \.ath-caderno-3d:not\(\.aberto, \.ath-livro-fechando\) \.ath-doc-chk \{[^}]*?left: calc\((\d+) \*/;
  const BOTAO = /:not\(\.aberto\) \.ath-doc-card-meta \{[^}]*?right: calc\((\d+) \*/;
  for (const tela of TELAS) {
    const regra = tela <= 370 ? estreita : css;
    const { w, k } = ajustarCadernos(t, { util: tela - 108, css: CSS_CELULAR });
    const inicioBotao = w - 1.5 * k - px(regra, BOTAO) - 24; // 1,5px é o contorno da capa
    assert.ok(px(regra, CAIXA) + 24 + 2 <= inicioBotao, `${tela}px: caixa até ${px(regra, CAIXA) + 24}, botão desde ${inicioBotao.toFixed(1)}`);
  }
});

test('tema: fichário no celular com letra de 11px e 44px de toque, já descontada a redução', async () => {
  const css = (await readFile(new URL('../src/css/athenes_tema_caneta.css', import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
  const bloco = css.slice(css.indexOf('#athBibFoldersTrackContainer { --ath-px:'));
  const real = (re) => Number(bloco.match(re)[1]);
  assert.match(bloco, /--ath-px: calc\(1px \/ min\(1, var\(--ath-livro-k, 1\) \* 1\.07\)\)/, 'a mesma conta do zoom da faixa');
  assert.equal(real(/lombada-etiqueta \{[^}]*font-size: calc\((\d+) \* var\(--ath-px\)\)/), 11);
  const lombada = real(/--fich-larg: calc\((\d+) \* var/);
  const folga = real(/inset: 0 calc\(-(\d+) \* var/);
  assert.equal(lombada + 2 * folga, 44);
  assert.equal(real(/faixa \{ gap: calc\((\d+) \* var/), 2 * folga, 'as áreas de toque se encostam sem se cobrir');
});
