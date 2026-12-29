import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { simplificarPontos, caixaDoTraco, caixaDosPontos, unirCaixas, pintarTinta, fatorDaTinta, ajustarNitidez, soltarTinta, folhaDaTinta } from '../src/ui/athenes_tinta.js';
import { EstudoArtigosView } from '../src/ui/athenes_estudo_artigos.js';

const ler = p => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const circulo = (r, n, cx = 100, cy = 100) => Array.from({ length: n }, (_, i) => ({ x: cx + r * Math.cos(i / n * 6), y: cy + r * Math.sin(i / n * 6) }));
const registrador = () => { const feitos = []; return { feitos, ctx: new Proxy({}, { get: (_, k) => (...a) => { feitos.push([k, ...a]); }, set: (_, k, v) => { feitos.push(['=', k, v]); return true; } }) }; };

test('simplificar: poucos pontos, sem sair da forma, com as pontas e sem trechos longos', () => {
  const denso = circulo(22, 160); const s = simplificarPontos(denso);
  assert.ok(s.length < denso.length / 3, `${s.length} pontos`);
  assert.deepEqual([s[0], s.at(-1)], [denso[0], denso.at(-1)]);
  for (const p of denso) {
    const perto = Math.min(...s.slice(1).map((b, i) => { const a = s[i]; const l2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2; const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l2)); return Math.hypot(p.x - a.x - t * (b.x - a.x), p.y - a.y - t * (b.y - a.y)); }));
    assert.ok(perto <= 0.1501, String(perto));
  }
  s.slice(1).forEach((b, i) => assert.ok(Math.hypot(b.x - s[i].x, b.y - s[i].y) <= 8));
  assert.equal(simplificarPontos([{ x: 1, y: 1 }]).length, 1);
});

test('simplificar: a quina de um L continua no lugar', () => {
  const L = [...Array.from({ length: 41 }, (_, i) => ({ x: 10, y: i })), ...Array.from({ length: 40 }, (_, i) => ({ x: 11 + i, y: 40 }))];
  assert.ok(simplificarPontos(L).some(p => p.x === 10 && p.y === 40));
});

test('a curva passa por todos os pontos; numa quina os dois lados chegam retos', () => {
  const { ctx, feitos } = registrador(); const pts = circulo(20, 12);
  pintarTinta(ctx, [{ pontos: pts }], { largura: 794, altura: 1123 });
  assert.deepEqual(feitos.filter(f => f[0] === 'bezierCurveTo').map(f => ({ x: f[5], y: f[6] })), pts.slice(1));
  const q = registrador(); pintarTinta(q.ctx, [{ pontos: [{ x: 0, y: 0 }, { x: 0, y: 30 }, { x: 30, y: 30 }] }], { largura: 794, altura: 1123 });
  const curvas = q.feitos.filter(f => f[0] === 'bezierCurveTo');
  assert.ok(curvas[0][1] === 0 && curvas[0][3] === 0, 'perna de pé'); assert.ok(curvas[1][2] === 30 && curvas[1][4] === 30, 'perna deitada');
});

test('com área, limpa só ela, em pixels inteiros, e pula os riscos de longe', () => {
  const { ctx, feitos } = registrador();
  pintarTinta(ctx, [{ pontos: circulo(10, 20) }, { pontos: circulo(10, 20, 600, 900) }], { largura: 794, altura: 1123, area: { x0: 80.4, y0: 80.6, x1: 120.2, y1: 119.5 } });
  assert.deepEqual(feitos.filter(f => f[0] === 'clearRect'), [['clearRect', 80, 80, 41, 40]]);
  assert.equal(feitos.filter(f => f[0] === 'stroke').length, 1);
  const fora = registrador(); pintarTinta(fora.ctx, [], { largura: 794, altura: 1123, area: { x0: -50, y0: 0, x1: -10, y1: 10 } });
  assert.equal(fora.feitos.length, 0);
});

test('caixa do risco: contém a grossura, acompanha pontos novos e aceita lista vazia', () => {
  const tr = { espessura: 10, pontos: [{ x: 50, y: 50 }] };
  assert.ok(caixaDoTraco(tr).x0 <= 45);
  tr.pontos.push({ x: 90, y: 50 }); assert.ok(caixaDoTraco(tr).x1 >= 95);
  assert.equal(caixaDoTraco({ pontos: [] }), null); assert.equal(caixaDosPontos([]), null);
  assert.deepEqual(unirCaixas(null, { x0: 1, y0: 1, x1: 2, y1: 2 }), { x0: 1, y0: 1, x1: 2, y1: 2 });
});

const montar = () => {
  const ouvintes = {}; const pinturas = [];
  const canvas = { width: 794, height: 1123, style: {}, setPointerCapture() {}, addEventListener: (t, fn) => { (ouvintes[t] ||= []).push(fn); }, getBoundingClientRect: () => ({ left: 0, top: 0, width: 397, height: 561.5 }), closest: () => null, querySelector: () => null, querySelectorAll: () => [] };
  const estudo = new EstudoArtigosView(null);
  Object.assign(estudo, { ferramentaAtiva: 'caneta', espessuraTinta: 3 });
  estudo.definirPaginaAtivaSilencioso = estudo.renderizarColunaEsquerdaEstudio = () => {};
  estudo.redesenharCanvasTinta = (_c, _a, _p, parcial) => pinturas.push(parcial);
  const art = { id: `tinta-${Math.random()}`, fichamento: { tracosPorPagina: { 1: [], 2: [] }, grifosPorPagina: {} } };
  estudo.artigos = [art]; estudo.artigoAberto = art;
  estudo.inicializarCanvasTinta(canvas, art, 1, null); pinturas.length = 0;
  const manda = (type, x, y, extra = {}) => (ouvintes[type] || []).forEach(fn => fn({ type, pointerType: 'pen', pointerId: 1, button: 0, buttons: 1, clientX: x, clientY: y, timeStamp: 100, preventDefault() {}, ...extra }));
  return { estudo, art, manda, pinturas, riscos: () => art.fichamento.tracosPorPagina[1] };
};
const comQuadros = fn => { const antes = globalThis.requestAnimationFrame; const fila = []; globalThis.requestAnimationFrame = f => fila.push(f); try { fn(() => fila.splice(0).forEach(f => f())); } finally { globalThis.requestAnimationFrame = antes; } };

test('o risco usa todas as posições do caminho, com fração, e os pontos previstos nunca são guardados', () => comQuadros(quadro => {
  const { manda, riscos, pinturas, estudo } = montar();
  manda('pointerdown', 10, 10); quadro();
  const lote = [[12.33, 14], [15, 17], [18, 18]].map(([clientX, clientY]) => ({ clientX, clientY }));
  manda('pointermove', 18, 18, { getCoalescedEvents: () => lote, getPredictedEvents: () => [{ clientX: 22, clientY: 19, timeStamp: 108 }, { clientX: 40, clientY: 25, timeStamp: 130 }] });
  assert.deepEqual(riscos()[0].pontos, [{ x: 20, y: 20 }, { x: 24.7, y: 28 }, { x: 30, y: 34 }, { x: 36, y: 36 }]);
  quadro(); assert.deepEqual(pinturas.at(-1).previstos, [{ x: 44, y: 38 }], 'só o próximo quadro');
  assert.ok(pinturas.at(-1).area.x1 < 120, 'repinta só o pedaço');
  manda('pointerup', 18, 18, { buttons: 0 });
  assert.ok(pinturas.at(-1).area.x1 >= 44, 'a ponta prevista é apagada'); assert.deepEqual(pinturas.at(-1).previstos, []);
  assert.deepEqual(riscos()[0].pontos.at(-1), { x: 36, y: 36 });
  estudo.descarregarRiscosNoHistorico();
}));

test('cada risco é um passo do desfazer, mesmo escrito sem pausa', () => comQuadros(() => {
  const { estudo, art, manda, riscos } = montar(); estudo.garantirHistoricoArtigo(art);
  estudo.salvarCacheArtigoAbertoSessao = estudo.aplicarRestauracaoArtigoNoDom = () => {};
  for (const y of [10, 40, 70]) { manda('pointerdown', 10, y); manda('pointermove', 60, y); manda('pointerup', 60, y, { buttons: 0 }); }
  assert.equal(estudo._riscosPorRegistrar.length, 3, 'nada pesado roda entre um risco e outro');
  const sobram = [2, 1, 0].map(() => { estudo.desfazerEstudo(); return riscos().length; });
  assert.deepEqual(sobram, [2, 1, 0]);
  estudo.refazerEstudo(); assert.equal(riscos().length, 1); assert.equal(riscos()[0].pontos[0].y, 20);
}));

test('nota apagada logo depois de escrever é um passo só dela', () => comQuadros(() => {
  const { estudo, art, manda, riscos } = montar();
  art.fichamento.notasPagina = { 1: [{ id: 'n1', texto: 'antes' }] }; estudo.garantirHistoricoArtigo(art);
  estudo.salvarCacheArtigoAbertoSessao = estudo.aplicarRestauracaoArtigoNoDom = () => {};
  for (const y of [10, 40, 70]) { manda('pointerdown', 10, y); manda('pointermove', 60, y); manda('pointerup', 60, y, { buttons: 0 }); }
  art.fichamento.notasPagina[1][0].texto = 'depois'; estudo.registrarSnapshotArtigo(art);
  art.fichamento.notasPagina[1] = []; estudo.registrarSnapshotArtigo(art);
  const ver = () => [riscos().length, art.fichamento.notasPagina[1][0]?.texto];
  estudo.desfazerEstudo(); assert.deepEqual(ver(), [3, 'depois']);
  estudo.desfazerEstudo(); assert.deepEqual(ver(), [3, 'antes']);
  estudo.desfazerEstudo(); assert.deepEqual(ver(), [2, 'antes']);
}));

test('riscos trocados por fora (outro aparelho): o próximo quadro repinta a página toda, e só ele', () => {
  const { ctx, feitos } = registrador(); const desenhar = EstudoArtigosView.prototype.redesenharCanvasTinta;
  const canvas = { width: 794, height: 1123, getContext: () => ctx }; const art = { fichamento: { tracosPorPagina: { 1: [{ pontos: circulo(10, 20) }] } } };
  const limpas = () => feitos.filter(f => f[0] === 'clearRect').map(f => f[3]);
  const parcial = { area: { x0: 10, y0: 10, x1: 20, y1: 20 } };
  desenhar.call({}, canvas, art, 1); desenhar.call({}, canvas, art, 1, parcial);
  art.fichamento.tracosPorPagina[1] = [{ pontos: circulo(10, 20, 600, 900) }];
  desenhar.call({}, canvas, art, 1, parcial); desenhar.call({}, canvas, art, 1, parcial);
  assert.deepEqual(limpas(), [794, 10, 794, 10]);
});

test('Shift no meio do risco: repinta a reta inteira; tremor depois dela não a entorta', () => comQuadros(quadro => {
  const { manda, pinturas, estudo } = montar();
  manda('pointerdown', 10, 10); for (let i = 1; i < 20; i++) manda('pointermove', 10 + i * 2, 10); quadro();
  manda('pointermove', 200, 100, { shiftKey: true }); quadro();
  assert.ok(pinturas.at(-1).area.x1 >= 400 && pinturas.at(-1).area.y1 >= 200);
  manda('pointerup', 200, 100, { buttons: 0 }); estudo.descarregarRiscosNoHistorico();
  const { ctx, feitos } = registrador(); pintarTinta(ctx, [{ pontos: [{ x: 100, y: 100 }, { x: 400, y: 100 }, { x: 402, y: 101.5 }] }], { largura: 794, altura: 1123 });
  assert.ok(Math.abs(feitos.find(f => f[0] === 'bezierCurveTo')[4] - 100) < 1e-9);
}));

test('salvar espera a caneta sair do papel: 900 ms, ou o espaço entre palavras depois de 5 s escrevendo', (t) => comQuadros(() => {
  t.mock.timers.enable({ apis: ['Date'], now: 1e6 });
  const { estudo, manda } = montar(); const esperas = [];
  const riscar = (y) => { manda('pointerdown', 10, y); t.mock.timers.tick(200); manda('pointerup', 10, y, { buttons: 0 }); esperas.push(estudo._esperaSalvar); t.mock.timers.tick(100); };
  for (let i = 0; i < 18; i++) riscar(i * 5);
  assert.deepEqual([esperas[0], esperas[15], esperas[17]], [900, 900, 250]);
  t.mock.timers.tick(300); riscar(200); assert.equal(esperas.at(-1), 900, 'a pausa salvou: a conta recomeça');
}));

const comTela = (dpr, fn) => { const antes = Object.getOwnPropertyDescriptor(globalThis, 'devicePixelRatio'); Object.defineProperty(globalThis, 'devicePixelRatio', { value: dpr, configurable: true, writable: true }); try { fn(); } finally { if (antes) Object.defineProperty(globalThis, 'devicePixelRatio', antes); else delete globalThis.devicePixelRatio; } };

test('nitidez: a tinta tem os pixels da tela e do zoom, até o teto de memória', () => comTela(2, () => {
  const a4 = { largura: 794, altura: 1123 };
  assert.equal(fatorDaTinta(100, a4), 2); assert.equal(fatorDaTinta(200, a4), 4);
  assert.ok(fatorDaTinta(250, a4) ** 2 * 794 * 1123 <= 16e6 + 1);
  const canvas = { width: 794, height: 1123, clientWidth: 792, clientHeight: 1121 };
  ajustarNitidez(canvas, 100); assert.deepEqual([canvas.width, canvas.height], [1584, 2242]);
  assert.deepEqual(folhaDaTinta(canvas), a4, 'os pontos guardados seguem na medida da folha');
  ajustarNitidez(canvas, 200); assert.equal(canvas.width, 3168);
  soltarTinta(canvas); assert.deepEqual([canvas.width, canvas.height, canvas._longe], [1, 1, true]);
  assert.deepEqual(folhaDaTinta(canvas), a4);
}));

test('nitidez: o risco é guardado igual com qualquer resolução, e a área repintada cai em pixels inteiros', () => comTela(2, () => comQuadros(() => {
  const { estudo, manda, riscos } = montar();
  manda('pointerdown', 10, 10); manda('pointermove', 60, 10); manda('pointerup', 60, 10, { buttons: 0 }); estudo.descarregarRiscosNoHistorico();
  assert.deepEqual(riscos()[0].pontos, [{ x: 20, y: 20 }, { x: 120, y: 20 }]);
  const { ctx, feitos } = registrador();
  pintarTinta(ctx, [{ pontos: circulo(10, 20) }], { largura: 794, altura: 1123, escalaX: 2.5, escalaY: 2.5, area: { x0: 80.3, y0: 80.3, x1: 120.1, y1: 120.1 } });
  assert.deepEqual(feitos.find(f => f[0] === 'clearRect'), ['clearRect', 200, 200, 101, 101]);
  assert.deepEqual(feitos.find(f => f[0] === 'scale'), ['scale', 2.5, 2.5]);
})));

test('nitidez: página longe da tela não ocupa memória e volta a ser pintada ao se aproximar', async () => {
  const antes = globalThis.IntersectionObserver; let avisar, raiz; const palco = {};
  globalThis.IntersectionObserver = class { constructor(fn, op) { avisar = fn; raiz = op.root; } observe() {} };
  try {
    const { ctx, feitos } = registrador(); const estudo = new EstudoArtigosView(null);
    const canvas = { width: 794, height: 1123, style: {}, getContext: () => ctx, addEventListener() {}, closest: s => (s.includes('#athEstudioPalco') ? palco : null) };
    const art = { id: 'longe', fichamento: { tracosPorPagina: { 1: [{ pontos: circulo(10, 20) }] } } };
    estudo.inicializarCanvasTinta(canvas, art, 1, null); assert.equal(feitos.length, 0, 'ainda não se sabe se está perto');
    await null; assert.equal(raiz, palco, 'a margem conta a partir de quem rola');
    comTela(2, () => {
    avisar([{ target: canvas, isIntersecting: true }]); assert.equal(canvas.width, 1588); assert.ok(feitos.some(f => f[0] === 'stroke'));
    avisar([{ target: canvas, isIntersecting: false }]); assert.equal(canvas.width, 1);
    feitos.length = 0; estudo.redesenharCanvasTinta(canvas, art, 1); assert.equal(feitos.length, 0);
    avisar([{ target: canvas, isIntersecting: true }]); assert.equal(canvas.width, 1588);
    });
  } finally { globalThis.IntersectionObserver = antes; }
});

test('nitidez: página limpa e depois ampliada, o primeiro risco já sai com a resolução do zoom novo', () => comTela(2, () => {
  const { ctx } = registrador(); const canvas = { width: 794, height: 1123, getContext: () => ctx };
  const art = { fichamento: { tracosPorPagina: { 1: [{ pontos: circulo(10, 20) }] } } }; const vista = { zoomPct: 100 };
  const pintar = parcial => EstudoArtigosView.prototype.redesenharCanvasTinta.call(vista, canvas, art, 1, parcial);
  pintar(); assert.equal(canvas.width, 1588);
  const vazia = art.fichamento.tracosPorPagina[1] = []; pintar(); vista.zoomPct = 200;
  vazia.push({ pontos: circulo(10, 20) }); pintar({ area: { x0: 0, y0: 0, x1: 50, y1: 50 } });
  assert.equal(canvas.width, 3176);
}));

test('setas das barras: no alto na tela de toque; no computador com mouse seguem no meio', () => {
  const css = ler('src/css/athenes_editor.css');
  assert.match(css, /@media \(hover: none\), \(any-pointer: coarse\) \{\s*\.ath-redim-alca \{ align-items: flex-start;/);
  assert.match(css, /@media \(max-width: 1180px\) and \(hover: none\), \(max-width: 1180px\) and \(any-pointer: coarse\) \{\s*\.ath-redim-alca \{ top: var\(--ath-alca-topo, 160px\) !important/);
  assert.match(css, /z-index: 60 !important;\s*position: absolute !important;\s*top: 50% !important;/, 'janela estreita com mouse: no meio');
  assert.match(css, /\n\.ath-redim-alca \{[^}]*align-items: center;/);
  assert.match(ler('src/ui/athenes_colunas_redim.js'), /setProperty\('--ath-alca-topo'/);
  assert.ok(ler('sw.js').includes("'./src/ui/athenes_tinta.js'"));
});
