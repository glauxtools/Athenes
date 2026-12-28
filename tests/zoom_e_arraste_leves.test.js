import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { posicionarPecas, encaixarNaRolagem, indiceNaAltura, trocarTexto, criarGestoZoom, ligarPinca, ligarRodaZoom, criarArrasteComDeslize } from '../src/ui/athenes_gesto_zoom.js';
import { criarFilaDesenho, escalarPaginasPdf } from '../src/ui/athenes_pdf_fila.js';
import { capturarAncoraFolha, rolarParaAncora } from '../src/ui/athenes_zoom_canvas.js';
import { pouparFolhasLonge, comFolhasInteiras, folhaLonge, FOLHAS_PERTO } from '../src/ui/athenes_folhas_longe.js';
import { EstudoArtigosView } from '../src/ui/athenes_estudo_artigos.js';

const VAO = 20;

/** Palco de mentira que rola como o navegador: folhas empilhadas e centralizadas, rolagem com limite; o vão entre elas não amplia. */
function palcoFalso({ n = 6, w = 700, h = 1000, zoom = 1, vista = { w: 400, h: 800 } } = {}) {
  const ouvintes = {}; const estado = { zoom, aplicacoes: [], mostrados: [] }; const rol = { x: 0, y: 0 };
  const alvo = () => { const o = {}; return { o, addEventListener: (t, f) => { o[t] = f; }, removeEventListener: (t) => { delete o[t]; } }; };
  const novas = () => Array.from({ length: n }, (_, i) => ({
    i, isConnected: true, ...alvo(), style: { transform: '', transformOrigin: '', willChange: '', contentVisibility: '' },
    getBoundingClientRect() {
      const z = estado.zoom; const top = i * (h * z + VAO) - palco.scrollTop; const left = Math.max(0, (vista.w - w * z) / 2) - palco.scrollLeft;
      return { left, top, width: w * z, height: h * z, right: left + w * z, bottom: top + h * z };
    }
  }));
  const f = { folhas: null, estado, trocarFolhas() { f.folhas?.forEach(x => { x.isConnected = false; }); f.folhas = novas(); }, disparar: (t, e) => ouvintes[t]({ cancelable: true, preventDefault() { this.impedido = true; }, ...e }) };
  const palco = f.palco = {
    isConnected: true, style: { setProperty() {} }, clientWidth: vista.w, clientHeight: vista.h, clientLeft: 0, clientTop: 0,
    get scrollWidth() { return Math.max(vista.w, w * estado.zoom); }, get scrollHeight() { return Math.max(vista.h, n * (h * estado.zoom + VAO) - VAO); },
    get scrollTop() { return rol.y; }, set scrollTop(v) { rol.y = Math.max(0, Math.min(this.scrollHeight - vista.h, v)); },
    get scrollLeft() { return rol.x; }, set scrollLeft(v) { rol.x = Math.max(0, Math.min(this.scrollWidth - vista.w, v)); },
    getBoundingClientRect: () => ({ left: 0, top: 0, right: vista.w, bottom: vista.h, width: vista.w, height: vista.h }),
    addEventListener: (t, fn) => { ouvintes[t] = fn; }, removeEventListener: (t) => { delete ouvintes[t]; },
    querySelectorAll: () => f.folhas
  };
  f.trocarFolhas();
  return f;
}
globalThis.getComputedStyle ??= () => ({ paddingLeft: '0px', paddingRight: '0px', paddingTop: '0px', paddingBottom: '0px' });
/** Onde a folha aparece durante o gesto (caixa de verdade + transform). */
function naTela(folha) {
  const r = folha.getBoundingClientRect(); const m = /translate\((.+)%, (.+)%\) scale\((.+)\)/.exec(folha.style.transform);
  const [tx, ty, k] = m ? m.slice(1).map(Number) : [0, 0, 1];
  return [r.left + tx / 100 * r.width, r.top + ty / 100 * r.height, r.width * k];
}
const perto = (a, b, folga = 0.6) => a.every((v, i) => Math.abs(v - b[i]) < folga);

/** requestAnimationFrame controlado: os quadros só andam quando o teste manda. */
function comQuadros(t) {
  const fila = new Map(); let id = 0; let relogio = 1000;
  const antes = { raf: globalThis.requestAnimationFrame, caf: globalThis.cancelAnimationFrame, perf: performance.now };
  globalThis.requestAnimationFrame = f => { fila.set(++id, f); return id; };
  globalThis.cancelAnimationFrame = i => { fila.delete(i); };
  performance.now = () => relogio;
  t.after(() => { globalThis.requestAnimationFrame = antes.raf; globalThis.cancelAnimationFrame = antes.caf; performance.now = antes.perf; });
  return { quadro(ms = 16) { relogio += ms; const agora = [...fila.values()]; fila.clear(); agora.forEach(f => f(relogio)); return agora.length; }, passar(ms) { relogio += ms; }, get pendentes() { return fila.size; } };
}

function gestoDe(f) {
  return criarGestoZoom(f.palco, {
    pecas: () => f.folhas.map(el => ({ el, amplia: true })),
    obter: () => f.estado.zoom, limitar: z => Math.max(0.25, Math.min(4, z)),
    comecar: (x, y) => capturarAncoraFolha(f.palco, x, y),
    aplicar(z, x, y, ancora) { f.estado.aplicacoes.push(z); f.estado.zoom = z; rolarParaAncora(f.palco, ancora, x, y); },
    mostrar: z => f.estado.mostrados.push(z)
  });
}
const dedos = (cx, cy, d) => ({ touches: [{ clientX: cx - d / 2, clientY: cy }, { clientX: cx + d / 2, clientY: cy }] });

test('durante a pinça as folhas ampliam, os vãos e as etiquetas não, e o ponto segurado não sai do lugar', () => {
  const pecas = () => [
    { x: 0, y: 0, w: 300, h: 30, amplia: false }, { x: 0, y: 40, w: 300, h: 500, amplia: true },
    { x: 0, y: 560, w: 300, h: 30, amplia: false }, { x: 0, y: 600, w: 300, h: 500, amplia: true }
  ];
  const parado = posicionarPecas(pecas(), { x: 100, y: 700 }, { x: 100, y: 700 }, 1);
  assert.deepEqual(parado.map(p => [p.x, p.y, p.escala]), [[0, 0, 1], [0, 40, 1], [0, 560, 1], [0, 600, 1]]);

  const [et1, f1, et2, f2] = posicionarPecas(pecas(), { x: 100, y: 700 }, { x: 110, y: 690 }, 2);
  assert.equal(f2.y + 2 * 100, 690, 'o ponto a 100 px do topo da 2ª folha segue os dedos');
  assert.equal(f2.x + 2 * 100, 110);
  assert.equal(et2.y - (f1.y + 2 * 500), 20, 'o vão entre a folha e a etiqueta seguinte continua com 20 px');
  assert.equal(f2.y - et2.y, 40, 'a etiqueta continua à mesma distância da folha dela');
  assert.equal(et1.escala, 1);

  const embaralhadas = posicionarPecas(pecas().reverse(), { x: 100, y: 700 }, { x: 110, y: 690 }, 2);
  assert.deepEqual(embaralhadas.map(p => p.y), [f2.y, et2.y, f1.y, et1.y], 'a ordem das peças não importa');
});

test('a folha em foco é achada medindo poucas folhas, com o mesmo resultado de medir todas', () => {
  const topos = Array.from({ length: 300 }, (_, i) => i * 1020 - 90000);
  for (const y of [-1e6, -90000, -89999, 0, 5, 1000, 1e6]) {
    let medidas = 0;
    const certo = Math.max(0, topos.findLastIndex(t => t <= y));
    assert.equal(indiceNaAltura(topos.length, i => { medidas++; return topos[i]; }, y), certo, `y=${y}`);
    assert.ok(medidas <= 9, `mediu ${medidas} de 300`);
  }
  assert.equal(indiceNaAltura(0, () => 0, 10), 0);
});

test('indicadores trocam só as letras: o nó de texto continua o mesmo e nada é escrito se nada mudou', () => {
  let escritas = 0;
  const no = { nodeType: 3, _d: '40%', get data() { return this._d; }, set data(v) { escritas++; this._d = v; } };
  const el = { firstChild: no, lastChild: no, set textContent(_) { assert.fail('não pode recriar o nó'); } };
  trocarTexto(el, '40%'); assert.equal(escritas, 0);
  trocarTexto(el, '41%'); assert.equal(no.data, '41%');
  trocarTexto(null, 'x');
});

test('pinça: um desenho por quadro, zoom de verdade uma única vez ao soltar, sem pulo e sem sobra', (t) => {
  const q = comQuadros(t); const f = palcoFalso({ n: 20 }); f.palco.scrollTop = 2300;
  ligarPinca(f.palco, gestoDe(f));
  f.disparar('touchstart', dedos(200, 400, 100));
  for (let i = 1; i <= 30; i++) f.disparar('touchmove', dedos(200, 400 - i, 100 + i * 4));
  assert.equal(q.pendentes, 1, '30 movimentos no mesmo quadro viram um desenho');
  q.quadro();
  assert.equal(f.estado.aplicacoes.length, 0, 'nada de zoom de verdade com os dedos na tela');
  const mexidas = f.folhas.filter(x => x.style.transform);
  assert.ok(mexidas.length > 0 && mexidas.length < f.folhas.length, 'só as folhas perto da tela');

  const folha = f.folhas[2]; const noGesto = naTela(folha);
  f.disparar('touchend', { touches: [] });
  assert.equal(f.estado.aplicacoes.length, 1);
  assert.ok(perto(naTela(folha), noGesto), `ao soltar a folha não pula (${noGesto} → ${naTela(folha)})`);
  assert.ok(f.folhas.every(x => !x.style.transform && !x.style.willChange), 'nenhum transform esquecido');
});

test('pinça com os dedos no vão entre duas folhas também não pula ao soltar', (t) => {
  const q = comQuadros(t); const f = palcoFalso(); f.palco.scrollTop = 1010 - 400; // o vão de 1000 a 1020 passa em y = 400
  ligarPinca(f.palco, gestoDe(f));
  f.disparar('touchstart', dedos(200, 400, 100));
  f.disparar('touchmove', dedos(200, 400, 120)); f.disparar('touchmove', dedos(200, 400, 240));
  q.quadro();
  const folha = f.folhas[1]; const noGesto = naTela(folha);
  f.disparar('touchend', { touches: [] });
  assert.ok(perto(naTela(folha), noGesto));
});

test('nas bordas a prévia já respeita o centro da tela e o começo e o fim do documento: nada pula ao soltar', (t) => {
  const q = comQuadros(t); let casos = 0;
  for (const vista of [{ w: 400, h: 800 }, { w: 1200, h: 800 }]) for (const zoom of [0.5, 1, 1.6]) for (const onde of [0, 0.5, 1]) for (const abre of [0.5, 0.8, 1, 1.4, 2.2]) for (const [x, y, dx, dy] of [[60, 100, 0, 0], [330, 700, 0, 0], [200, 400, 90, -160], [200, 400, -120, 200]]) {
    const f = palcoFalso({ zoom, vista }); f.palco.scrollTop = onde * 1e6; f.palco.scrollLeft = onde * 1e6; ligarPinca(f.palco, gestoDe(f));
    f.disparar('touchstart', dedos(x, y, 100)); f.disparar('touchmove', dedos(x, y, 105)); f.disparar('touchmove', dedos(x + dx, y + dy, 105 * abre)); q.quadro();
    const vistas = f.folhas.filter(p => p.style.transform); const noGesto = vistas.map(naTela);
    f.disparar('touchend', { touches: [] });
    vistas.forEach((p, i) => assert.ok(perto(naTela(p), noGesto[i]), `tela ${vista.w}, zoom ${zoom}, rolagem ${onde}, abertura ${abre}, dedos ${x},${y}: ${noGesto[i]} → ${naTela(p)}`));
    casos += vistas.length;
  }
  assert.ok(casos > 500);
  assert.deepEqual(encaixarNaRolagem([], [], { x: 0, y: 0 }, { x: 0, y: 0 }, 1, {}), []);
});

test('arrastar com dois dedos mais de meia tela traz junto a folha que estava fora da tela', (t) => {
  const q = comQuadros(t); const f = palcoFalso({ n: 40, h: 250, w: 300, vista: { w: 400, h: 600 } }); f.palco.scrollTop = 2000;
  ligarPinca(f.palco, gestoDe(f)); f.disparar('touchstart', dedos(200, 580, 100)); f.disparar('touchmove', dedos(200, 20, 100)); q.quadro();
  const cobertas = f.folhas.map(naTela).filter(([, y]) => y < 600 && y > -250).map(([, y]) => y).sort((a, b) => a - b);
  assert.ok(cobertas.at(-1) + 250 + VAO >= 600, `buraco no fim da tela: ${cobertas}`);
  cobertas.slice(1).forEach((y, i) => assert.ok(Math.abs(y - cobertas[i] - 270) < 1));
});

test('documento redesenhado no meio da pinça: o gesto segue com as folhas novas e termina quando os dedos soltam', (t) => {
  const q = comQuadros(t); const f = palcoFalso({ n: 12 }); f.palco.scrollTop = 5200; ligarPinca(f.palco, gestoDe(f));
  const tocada = f.folhas[5]; const toque = (cx, cy, d) => ({ touches: dedos(cx, cy, d).touches.map(p => ({ ...p, target: tocada })) });
  f.disparar('touchstart', toque(200, 400, 100)); f.disparar('touchmove', toque(200, 400, 120)); f.disparar('touchmove', toque(200, 400, 180)); q.quadro();
  f.trocarFolhas();
  tocada.o.touchmove({ ...toque(200, 400, 240), cancelable: true, preventDefault() {} }); q.quadro(); // só a folha antiga, já fora da tela, recebe o toque
  const noGesto = naTela(f.folhas[5]); tocada.o.touchend({ touches: [] });
  assert.equal(f.estado.aplicacoes.length, 1); assert.equal(f.estado.zoom, 2);
  assert.ok(perto(naTela(f.folhas[5]), noGesto)); assert.deepEqual(Object.keys(tocada.o), [], 'não sobra ouvinte na folha antiga');
});

test('dois dedos arrastando sem abrir não mexem no zoom', (t) => {
  comQuadros(t); const f = palcoFalso(); f.palco.scrollTop = 1500;
  ligarPinca(f.palco, gestoDe(f));
  f.disparar('touchstart', dedos(200, 400, 200)); f.disparar('touchmove', dedos(200, 300, 205)); f.disparar('touchend', { touches: [] });
  assert.equal(f.estado.zoom, 1);
  assert.equal(Math.round(f.palco.scrollTop), 1600, 'a página acompanha os dedos');
});

test('se a tela é refeita no meio do gesto, nada é aplicado e quem esperava é avisado', (t) => {
  comQuadros(t); const f = palcoFalso(); let avisos = 0;
  const g = criarGestoZoom(f.palco, { pecas: () => f.folhas.map(el => ({ el, amplia: true })), obter: () => 1, limitar: z => z, aplicar: () => assert.fail('não aplica'), desistir: () => avisos++ });
  g.iniciar(10, 10); g.mover(2); f.palco.isConnected = false; g.concluir();
  assert.equal(avisos, 1); assert.equal(g.ativo, false);
});

test('Ctrl + roda: vários passos viram uma aplicação só; roda sem Ctrl continua rolando', async (t) => {
  comQuadros(t); const f = palcoFalso(); const win = {}; const antes = globalThis.window;
  globalThis.window = { addEventListener: (n, fn) => { win[n] = fn; }, removeEventListener: (n) => { delete win[n]; } };
  t.after(() => { globalThis.window = antes; });
  ligarRodaZoom(f.palco, gestoDe(f), z => z * 1.1);
  const solta = { ctrlKey: false, preventDefault() { assert.fail('rolagem comum não pode ser impedida'); } };
  f.disparar('wheel', solta);
  for (let i = 0; i < 5; i++) f.disparar('wheel', { ctrlKey: true, clientX: 200, clientY: 300 });
  assert.equal(f.estado.aplicacoes.length, 0);
  win.pointerdown(); // clicar aplica na hora
  assert.equal(f.estado.aplicacoes.length, 1); assert.ok(Math.abs(f.estado.zoom - 1.1 ** 5) < 1e-9);
  f.disparar('wheel', { ctrlKey: true, clientX: 200, clientY: 300 });
  win.keydown({ key: 'Control' }); assert.equal(f.estado.aplicacoes.length, 1, 'segurar o Ctrl não encerra o gesto');
  await new Promise(r => setTimeout(r, 220));
  assert.equal(f.estado.aplicacoes.length, 2, 'parou de girar: aplica');
  assert.deepEqual(Object.keys(win), []);
});

test('dedo com a caneta ativa: segue o dedo, desliza ao soltar e para quando a tela é tocada', (t) => {
  const win = {}; const janela = globalThis.window; t.after(() => { globalThis.window = janela; });
  globalThis.window = { addEventListener: (n, fn) => { win[n] = fn; }, removeEventListener: (n) => { delete win[n]; } };
  const q = comQuadros(t); const palco = { scrollTop: 1000, scrollLeft: 0, isConnected: true }; const a = criarArrasteComDeslize(palco);
  a.segurar(100, 600); for (let i = 1; i <= 6; i++) { q.passar(16); a.mover(100, 600 - i * 20); }
  assert.equal(palco.scrollTop, 1120, 'gruda no dedo');
  a.soltar(); q.quadro(); q.quadro(); assert.ok(palco.scrollTop > 1130, 'continua andando');
  for (let i = 0; i < 300 && q.pendentes; i++) q.quadro();
  assert.equal(q.pendentes, 0, 'e para sozinho'); const fim = palco.scrollTop; assert.ok(fim > 1300 && fim < 1700, `parou em ${fim}`);

  a.segurar(100, 600); for (let i = 1; i <= 6; i++) { q.passar(16); a.mover(100, 600 - i * 20); } a.soltar(); q.quadro(); a.parar(); assert.equal(q.pendentes, 0);
  a.segurar(100, 600); q.passar(16); a.mover(100, 560); q.passar(200); a.soltar(); assert.equal(q.pendentes, 0, 'dedo parado antes de soltar: não desliza');

  const peteleco = () => { a.segurar(100, 600); for (let i = 1; i <= 6; i++) { q.passar(16); a.mover(100, 600 - i * 20); } a.soltar(); q.quadro(); assert.equal(q.pendentes, 1); };
  peteleco(); win.pointerdown(); assert.equal(q.pendentes, 0, 'toque em qualquer lugar da tela, até fora da página, para o deslize');
  assert.deepEqual(Object.keys(win), []);
  peteleco(); palco.scrollTop = 9000; q.quadro(); assert.equal(palco.scrollTop, 9000, 'um botão mudou a página: o deslize não puxa de volta'); assert.equal(q.pendentes, 0);
});

test('PDF: desenha uma página por vez, a mais perto do meio primeiro, e larga a que saiu da tela', async () => {
  const ordem = []; const soltar = []; const dispensadas = [];
  const fila = criarFilaDesenho({ desenhar: f => { ordem.push(f.n); return new Promise(r => soltar.push(r)); }, distancia: f => f.d, dispensar: f => dispensadas.push(f.n) });
  const [a, b, c, d] = [{ n: 'a', d: 900 }, { n: 'b', d: 0 }, { n: 'c', d: 300 }, { n: 'd', d: 100 }];
  [a, b, c, d].forEach(f => fila.pedir(f)); const andar = async () => { soltar.shift()?.(); await new Promise(r => setTimeout(r)); };
  assert.deepEqual(ordem, ['a'], 'uma por vez');
  fila.largar(d); await andar(); await andar(); await andar();
  assert.deepEqual(ordem, ['a', 'b', 'c']); assert.deepEqual(dispensadas, ['d']);
  fila.pedir(a); fila.pedir(b); fila.parar(); await andar(); assert.equal(ordem.length, 4); assert.equal(fila.tamanho, 0);
});

test('PDF: uma falha ao desenhar não trava a fila', async (t) => {
  t.mock.method(console, 'warn', () => {}); const feitas = [];
  const fila = criarFilaDesenho({ desenhar: async f => { if (f.d === 0) throw new Error('página ruim'); feitas.push(f.d); }, distancia: f => f.d });
  [{ d: 0 }, { d: 1 }, { d: 2 }].forEach(f => fila.pedir(f)); await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(feitas, [1, 2]);
});

test('PDF: página sem risco não abre o canvas da tinta; com risco abre, e limpa quando o risco é apagado', () => {
  const desenhar = EstudoArtigosView.prototype.redesenharCanvasTinta;
  let abertos = 0; let limpezas = 0;
  const ctx = new Proxy({}, { get: (_, k) => (k === 'clearRect' ? () => { limpezas++; } : () => {}), set: () => true });
  const canvas = { width: 794, height: 1123, getContext: () => { abertos++; return ctx; } };
  const art = { fichamento: { tracosPorPagina: { 1: [] } } }; const vista = { desenharTraco() {}, desenharTracoNoContexto() {} };
  desenhar.call(vista, canvas, art, 1); assert.equal(abertos, 0);
  canvas._temTinta = true; desenhar.call(vista, canvas, art, 1); assert.equal(limpezas, 1, 'apagou o último risco: a página fica limpa');
  desenhar.call(vista, canvas, art, 1); assert.equal(limpezas, 1);
});

test('PDF: a definição acompanha o tamanho mostrado, dentro do teto de memória', () => {
  const antes = globalThis.window; globalThis.window = { ...antes, devicePixelRatio: 2.625 };
  try {
    const f = (zoomPct) => EstudoArtigosView.prototype.fatorQualidadePdf.call({ zoomPct });
    assert.ok(f(50) < f(100)); assert.ok(f(50) >= 2.625 * 0.5, 'nunca menos que os pixels da tela');
    assert.equal(f(100), 2.625); assert.ok(f(150) > f(100)); assert.ok((f(250) ** 2) * 794 * 1123 <= 16e6 + 1);
  } finally { globalThis.window = antes; }
});

test('PDF: a escala é escrita só nas caixas que a usam, não no palco (cada palavra herdaria)', async () => {
  const escritos = []; const el = { style: { setProperty: (k, v) => escritos.push([k, v]) } };
  escalarPaginasPdf({ querySelectorAll: (s) => { assert.match(s, /\.ath-pdf-escala/); assert.match(s, /\.ath-pdf-folha-container/); assert.match(s, /\.ath-pdf-etiqueta-pagina/); return [el]; } }, 1.5);
  escalarPaginasPdf(null, 2); assert.deepEqual(escritos, [['--ath-escala-pag', '1.5']]);
  const css = await readFile(new URL('../src/css/athenes_dashboard.css', import.meta.url), 'utf8');
  assert.match(css, /@property --ath-escala-pag \{[^}]*inherits: false/);
});

test('folhas a mais de uma tela de distância são poupadas; ao chegar perto voltam ao normal e o palco é avisado', (t) => {
  let ver; let opcoes; const antes = { io: globalThis.IntersectionObserver };
  globalThis.IntersectionObserver = class { constructor(f, o) { ver = f; opcoes = o; } observe() {} disconnect() {} };
  t.after(() => { globalThis.IntersectionObserver = antes.io; });
  const avisos = []; const palco = { dispatchEvent: e => avisos.push(e.type) }; const folha = { style: { contentVisibility: '' } };
  pouparFolhasLonge(palco).observar([folha]);
  assert.equal(opcoes.root, palco); assert.equal(opcoes.rootMargin, '100% 0px');
  ver([{ target: folha, isIntersecting: true }]); assert.equal(avisos.length, 0, 'já estava normal');
  ver([{ target: folha, isIntersecting: false }]); assert.equal(folhaLonge(folha), true); assert.equal(avisos.length, 0);
  ver([{ target: folha, isIntersecting: true }]); assert.equal(folhaLonge(folha), false); assert.deepEqual(avisos, [FOLHAS_PERTO]);
});

test('folha que passou do papel não é poupada, e a medição da paginação vê todas inteiras', (t) => {
  let ver; const antes = globalThis.IntersectionObserver;
  globalThis.IntersectionObserver = class { constructor(f) { ver = f; } observe() {} disconnect() {} };
  t.after(() => { globalThis.IntersectionObserver = antes; });
  const folha = (height) => ({ isConnected: true, style: { contentVisibility: '' }, dataset: { altMm: '297', largMm: '210' }, getBoundingClientRect: () => ({ width: 210, height }) });
  const certa = folha(297); const crescida = folha(340);
  pouparFolhasLonge({ dispatchEvent() {} });
  ver([certa, crescida].map(target => ({ target, isIntersecting: false, boundingClientRect: target.getBoundingClientRect() })));
  assert.equal(folhaLonge(certa), true); assert.equal(folhaLonge(crescida), false);
  assert.equal(comFolhasInteiras([certa, crescida], () => folhaLonge(certa)), false, 'inteira enquanto mede');
  assert.equal(folhaLonge(certa), true, 'e volta a ser poupada');
  comFolhasInteiras([certa], () => { certa.getBoundingClientRect = () => ({ width: 210, height: 330 }); });
  assert.equal(folhaLonge(certa), false, 'cresceu com as fontes: deixa de ser poupada');
});

test('CSS: nenhuma regra faz uma troca de estilo ou de classe refazer a tela inteira', async () => {
  const pasta = new URL('../src/css/', import.meta.url);
  for (const arq of (await readdir(pasta)).filter(a => a.endsWith('.css'))) {
    const css = (await readFile(new URL(arq, pasta), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, seletor] of css.matchAll(/(?:^|[{}])\s*([^{}@]+)\{/g)) {
      for (const um of seletor.split(/,(?![^()]*\))/)) {
        const s = um.trim();
        // [style*=…] só pode fechar o seletor: seguido de filho, qualquer mudança de `style` refaz todos os descendentes
        let fora = s; while (/\([^()]*\)/.test(fora)) fora = fora.replace(/\([^()]*\)/g, ''); // sem o que vai dentro de :is(), :not()…
        assert.doesNotMatch(fora, /\[style[^\]]*\][^\s>+~]*[\s>+~]/, `${arq}: ${s}`);
        assert.doesNotMatch(s, /:has\([^)]*\[style/, `${arq}: ${s}`);
        assert.doesNotMatch(s, /\[class[*^$]=[^\]]*\][^,]*\*/, `${arq}: ${s}`);
        // :has(…) seguido de elemento solto (span, input…): o navegador refaz todos os desse tipo a cada mudança
        assert.doesNotMatch(s, /:has\((?:[^()]|\([^()]*\))*\)\s*[>+~ ]\s*(?:span|input|div|button|svg|p|label)(?![\w-])/, `${arq}: ${s}`);
      }
    }
  }
});

test('os módulos novos ficam disponíveis sem internet', async () => {
  const sw = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
  for (const m of ['athenes_gesto_zoom', 'athenes_folhas_longe', 'athenes_pdf_fila', 'athenes_zoom_canvas']) assert.ok(sw.includes(`./src/ui/${m}.js`), m);
});
