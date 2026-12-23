// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { larguraAoArrastar, lerEstadoColunas, gravarEstadoColunas, barrasAoAbrir, estadoParaGuardar, tornarColunasRedimensionaveis } from '../src/ui/athenes_colunas_redim.js';

const caixa = { left: 100, right: 1500 };

test('arrastar a borda esquerda e a direita dá a largura da coluna, dentro dos limites', () => {
  assert.equal(larguraAoArrastar('esq', 500, caixa, 12, { min: 200, max: 640 }), 394);
  assert.equal(larguraAoArrastar('esq', 120, caixa, 12, { min: 200, max: 640 }), 200, 'não passa do mínimo');
  assert.equal(larguraAoArrastar('esq', 1200, caixa, 12, { min: 200, max: 640 }), 640, 'não passa do máximo');
  assert.equal(larguraAoArrastar('dir', 1100, caixa, 12, { min: 240, max: 720 }), 394);
  assert.equal(larguraAoArrastar('dir', 1490, caixa, 12, { min: 240, max: 720 }), 240);
});

test('largura e estado das colunas ficam lembrados por tela; armazenamento quebrado não derruba', () => {
  const m = new Map(); const arm = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  gravarEstadoColunas('editor', { esq: 400, fechadaDir: true }, arm);
  assert.deepEqual(lerEstadoColunas('editor', arm), { esq: 400, fechadaDir: true });
  assert.deepEqual(lerEstadoColunas('estudio', arm), {});
  const ruim = { getItem: () => '{nao json', setItem: () => { throw new Error('cheio'); } };
  assert.deepEqual(lerEstadoColunas('x', ruim), {});
  assert.doesNotThrow(() => gravarEstadoColunas('x', {}, ruim));
});

test('tablets e telas menores: barras laterais viram gavetas sobrepostas e nunca empilham sobre o canvas', () => {
  const css = fs.readFileSync(path.resolve('src/css/athenes_editor.css'), 'utf8');

  // Não deve haver regra de grid-template-columns: 1fr que empilha as colunas na vertical
  assert.doesNotMatch(css, /@media\s*\(max-width:\s*1180px\)\s*\{\s*\.rm-ed-grade\s*\{\s*grid-template-columns:\s*1fr;\s*\}\s*\}/,
    'Não deve empilhar a grade verticalmente');

  // Deve ter regra de adaptação com canvas em 100% e colunas como overlay drawers com scrim
  assert.match(css, /\.rm-col-esq\s*\{[^}]*position:\s*absolute\s*!important/);
  assert.match(css, /\.rm-col-dir\s*\{[^}]*position:\s*absolute\s*!important/);
  assert.match(css, /\.ath-redim-scrim\s*\{[^}]*position:\s*absolute\s*!important/);
  assert.match(css, /\.ath-redim-alca\s*\{[^}]*display:\s*flex\s*!important/);
});

test('barras da tela larga e gavetas da tela estreita são lembradas à parte', () => {
  const abertas = { fechadaEsq: false, fechadaDir: false }, fechadas = { fechadaEsq: true, fechadaDir: true };
  assert.deepEqual(barrasAoAbrir({}, true), fechadas);
  assert.deepEqual(barrasAoAbrir({}, false), abertas);
  assert.deepEqual(barrasAoAbrir(abertas, true), fechadas, 'aberta no computador não cobre a folha no celular');

  // computador com as duas abertas, janela estreita, gaveta aberta e fechada tocando fora, janela larga de novo
  let salvo = estadoParaGuardar({}, { esq: 300, dir: 330, ...abertas }, false);
  salvo = estadoParaGuardar(salvo, { esq: 300, dir: 330, fechadaEsq: false, fechadaDir: true }, true);
  assert.deepEqual(barrasAoAbrir(salvo, true), { fechadaEsq: false, fechadaDir: true }, 'a gaveta aberta continua lembrada');
  salvo = estadoParaGuardar(salvo, { esq: 300, dir: 330, ...fechadas }, true);
  assert.deepEqual(barrasAoAbrir(salvo, true), fechadas);
  assert.deepEqual(barrasAoAbrir(salvo, false), abertas, 'as barras voltam como estavam no computador');
  assert.equal(salvo.esq, 300);
});

test('na tela: estreitar, abrir e fechar a gaveta e alargar devolve as barras, com um ouvinte só', (t) => {
  const criar = () => {
    const partes = new Map(), classes = new Set(), el = {
      dataset: {}, style: { setProperty() {} }, isConnected: true, setAttribute() {}, remove() {}, filhos: [],
      classList: { add: (...c) => c.forEach(x => classes.add(x)), remove: (...c) => c.forEach(x => classes.delete(x)), toggle: (c, sim) => (sim ? classes.add(c) : classes.delete(c)), contains: c => classes.has(c) },
      addEventListener(tipo, fn) { if (tipo === 'click') el.clicar = () => fn({ stopPropagation() {} }); },
      querySelector(s) { if (s.includes('scrim')) return null; if (!partes.has(s)) partes.set(s, criar()); return partes.get(s); },
      appendChild(f) { el.filhos.push(f); }
    };
    return el;
  };
  const antes = {}, ouvintes = new Set(), guardado = new Map();
  const falsos = {
    window: { innerWidth: 1400, addEventListener: (tipo, fn) => ouvintes.add(fn), removeEventListener: (tipo, fn) => ouvintes.delete(fn) },
    document: { createElement: criar }, getComputedStyle: () => ({ columnGap: '12px' }),
    localStorage: { getItem: k => guardado.get(k) ?? null, setItem: (k, v) => guardado.set(k, v) }
  };
  for (const [nome, valor] of Object.entries(falsos)) { antes[nome] = Object.getOwnPropertyDescriptor(globalThis, nome); Object.defineProperty(globalThis, nome, { value: valor, configurable: true, writable: true }); }
  t.after(() => { for (const [nome, d] of Object.entries(antes)) { if (d) Object.defineProperty(globalThis, nome, d); else delete globalThis[nome]; } });

  const montar = () => { const grade = criar(); return { grade, ...tornarColunasRedimensionaveis(grade, { nome: 'prova' }) }; };
  const fechadas = ({ grade }) => ['esq', 'dir'].map(l => grade.classList.contains(`ath-redim-fechada-${l}`));
  const largura = (px) => { window.innerWidth = px; for (const fn of ouvintes) fn(); };

  let tela = montar();
  assert.deepEqual(fechadas(tela), [false, false]);
  largura(800);
  assert.deepEqual(fechadas(tela), [true, true], 'ao virar gaveta, fecham');
  tela.grade.filhos.find(f => f.className?.includes('alca-esq')).querySelector('button').clicar();
  assert.deepEqual(fechadas(tela), [false, true]);
  tela = montar();
  assert.deepEqual(fechadas(tela), [false, true], 'a gaveta aberta continua aberta quando a tela é remontada');
  assert.equal(ouvintes.size, 1, 'a montagem nova troca o ouvinte da anterior');
  tela.grade.filhos.find(f => f.className?.includes('scrim')).clicar();
  assert.deepEqual(fechadas(tela), [true, true]);
  largura(1400);
  assert.deepEqual(fechadas(tela), [false, false], 'as barras voltam como estavam no computador');
  assert.deepEqual(fechadas(montar()), [false, false], 'e continuam assim na próxima abertura');
});
