// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { sanearHtmlTexto } from '../src/core/athenes_estilo_exclusivo.js';

test('sanearHtmlTexto preserva ath-fmt-span (negrito/italico/sublinhado) e sub/sup (CO2/m2) e descarta valores invalidos', () => {
  const html = 'CO<sub>2</sub> em 10 m<sup>2</sup> com <span class="ath-fmt-span" data-fmt="italico">espécie</span>, <span class="ath-fmt-span" data-fmt="negrito">forte</span> e <span class="ath-fmt-span" data-fmt="sublinhado">nota</span>';
  assert.equal(sanearHtmlTexto(html), html);
  assert.equal(sanearHtmlTexto('<span class="ath-fmt-span" data-fmt="invalido" onclick="alert(1)">x</span>'), 'x');
});

test('barra contextual inclui B, I, U, x2 (subscrito) e x2 (sobrescrito) com realce ativo de alto contraste', () => {
  const js = fs.readFileSync('src/ui/athenes_editor_barra_contextual.js', 'utf8');
  const css = fs.readFileSync('src/css/athenes_editor.css', 'utf8');
  assert.ok(js.includes('data-fmt-acao="negrito"'));
  assert.ok(js.includes('data-fmt-acao="italico"'));
  assert.ok(js.includes('data-fmt-acao="sublinhado"'));
  assert.ok(js.includes('data-fmt-acao="subscrito"') && js.includes('x<sub>2</sub>'));
  assert.ok(js.includes('data-fmt-acao="sobrescrito"') && js.includes('x<sup>2</sup>'));
  assert.ok(js.includes('restaurarSelecaoPreservada'));
  assert.ok(css.includes('.ath-pill-btn-circulo.ativo'));
  assert.ok(css.includes('background: var(--ath-primary, #314F79) !important;'));
  assert.ok(css.includes('color: #FFFFFF !important;'));
});
