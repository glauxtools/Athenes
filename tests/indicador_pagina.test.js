import test from 'node:test';
import assert from 'node:assert/strict';
import { paginaNoMeio } from '../src/ui/athenes_indicador_pagina.js';

test('página atual = folha no meio da área visível, ou a mais próxima no vão entre folhas', () => {
  const folhas = [{ top: -900, bottom: 100 }, { top: 120, bottom: 1120 }, { top: 1140, bottom: 2140 }];
  assert.equal(paginaNoMeio(folhas, 400), 1);
  assert.equal(paginaNoMeio(folhas, 50), 0);
  assert.equal(paginaNoMeio(folhas, 1130), 1); // vão: empata e fica com a primeira mais próxima
  assert.equal(paginaNoMeio(folhas, 1138), 2);
});
