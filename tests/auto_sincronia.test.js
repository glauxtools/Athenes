// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import { deveSincronizarAgora, iniciarAutoSincronia, INTERVALO_MINIMO_MS } from '../src/ui/athenes_auto_sincronia.js';

const base = { visivel: true, online: true, conectado: true, emCurso: false, agora: 1_000_000, ultima: 0 };

test('sincroniza só com a janela visível, internet e sem outra sincronização em curso', () => {
  assert.equal(deveSincronizarAgora(base), true);
  assert.equal(deveSincronizarAgora({ ...base, visivel: false }), false);
  assert.equal(deveSincronizarAgora({ ...base, online: false }), false);
  assert.equal(deveSincronizarAgora({ ...base, emCurso: true }), false);
  assert.equal(deveSincronizarAgora({ ...base, conectado: false }), false);
});

test('respeita o intervalo mínimo; reconectar encurta a espera', () => {
  const recente = { ...base, ultima: base.agora - 10_000 };
  assert.equal(deveSincronizarAgora(recente), false);
  assert.equal(deveSincronizarAgora({ ...recente, forcar: true }), true);
  assert.equal(deveSincronizarAgora({ ...base, ultima: base.agora - INTERVALO_MINIMO_MS }), true);
});

function ambiente() {
  const ouvintes = new Map();
  const add = (k, fn) => ouvintes.set(k, fn);
  const del = (k) => ouvintes.delete(k);
  const timers = [];
  const win = {
    navigator: { onLine: true },
    addEventListener: add, removeEventListener: del,
    setInterval: (fn) => { timers.push(fn); return timers.length; },
    clearInterval: (id) => { timers[id - 1] = null; }
  };
  const doc = { visibilityState: 'visible', addEventListener: (k, fn) => add('doc:' + k, fn), removeEventListener: (k) => del('doc:' + k) };
  return { win, doc, ouvintes, timers };
}

test('ao reconectar o Drive sincroniza sozinho, em silêncio; painel fora da tela não sincroniza', async (t) => {
  const { win, doc, ouvintes } = ambiente();
  const chamadas = [];
  const view = { container: { isConnected: true }, sincronizarComSupabase: (s) => { chamadas.push(s); return Promise.resolve(); } };
  const agora = Date.now();
  t.mock.method(Date, 'now', () => agora);
  const parar = iniciarAutoSincronia(view, { win, doc });
  Date.now.mock.mockImplementation(() => agora + 6000);
  ouvintes.get('athenes:drive-conectado')();
  assert.deepEqual(chamadas, [true], 'sempre silencioso (nunca abre o Google)');
  view.container.isConnected = false;
  Date.now.mock.mockImplementation(() => agora + 600_000);
  ouvintes.get('focus')();
  assert.equal(chamadas.length, 1);
  parar();
  assert.equal(ouvintes.size, 0, 'desligar remove todos os ouvintes');
});

test('um painel novo desliga o agendador do anterior', () => {
  const { win, doc, ouvintes } = ambiente();
  const v = { container: { isConnected: true }, sincronizarComSupabase: () => Promise.resolve() };
  iniciarAutoSincronia(v, { win, doc });
  const n = ouvintes.size;
  const parar = iniciarAutoSincronia({ ...v }, { win, doc });
  assert.equal(ouvintes.size, n);
  parar();
  assert.equal(ouvintes.size, 0);
});
