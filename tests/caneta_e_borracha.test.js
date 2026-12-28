import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { EstudoArtigosView } from '../src/ui/athenes_estudo_artigos.js';
import { botaoDaCanetaChega, dicaModoCaneta } from '../src/ui/athenes_estudo_artigos_dados.js';

const ANDROID = 'android-web/app/src/main/java/online/glauxtools/athenes';
const ler = p => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

const criarBotao = tool => {
  const classes = new Set();
  return { dataset: { tool }, classes, classList: { toggle: (c, sim) => (sim ? classes.add(c) : classes.delete(c)) } };
};
const criarRaiz = () => {
  const botoes = ['cursor', 'caneta', 'marcatexto', 'borracha'].map(criarBotao);
  return { botoes, acesas: () => botoes.filter(b => b.classes.has('ativo')).map(b => b.dataset.tool), querySelectorAll: s => (s === '[data-tool]' ? botoes : []), querySelector: () => null };
};
const criarAlvo = () => {
  const ouvintes = {};
  return {
    width: 794, height: 1123, style: {},
    capturou: 0, setPointerCapture() { this.capturou++; },
    addEventListener: (t, fn) => { (ouvintes[t] ||= []).push(fn); },
    solta: (t, ev = {}) => { let segurou = false; (ouvintes[t] || []).forEach(fn => fn({ type: t, cancelable: true, preventDefault: () => { segurou = true; }, ...ev })); return segurou; },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 794, height: 1123 }),
    getContext: () => ({ clearRect() {}, save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {} }),
    querySelector: () => null, querySelectorAll: () => [], closest: () => null
  };
};
const criarEstudo = () => {
  const estudo = new EstudoArtigosView(null);
  Object.assign(estudo, { ferramentaAtiva: 'cursor', bloquearDedoParaRolar: true, cursorEscolhido: false, canetaDetectada: false });
  estudo.definirPaginaAtivaSilencioso = estudo.redesenharCanvasTinta = estudo.renderizarColunaEsquerdaEstudio = estudo.atualizarBotoesHistoricoEstudio = () => {};
  return estudo;
};
const montarFolha = (estudo, raiz) => {
  const risco = y => ({ tipo: 'caneta', reta: true, espessura: 4, pontos: [{ x: 100, y }, { x: 200, y }] });
  const art = { id: 'art-caneta', fichamento: { tracosPorPagina: { 1: [risco(100), risco(300)] }, grifosPorPagina: {} } };
  estudo.artigos = [art]; estudo.artigoAberto = art;
  const folha = criarAlvo(), canvas = criarAlvo();
  canvas.closest = s => (s === '.ath-pdf-folha-container' ? folha : null);
  estudo.inicializarCanvasTinta(canvas, art, 1, raiz);
  return { folha, canvas, riscos: () => art.fichamento.tracosPorPagina[1] };
};
const semQuadros = fn => { const antes = globalThis.requestAnimationFrame; globalThis.requestAnimationFrame = () => {}; try { fn(); } finally { globalThis.requestAnimationFrame = antes; } };
// como a caneta chega ao site quando o app a entrega como borracha
const caneta = (y, botao, extra = {}) => ({ pointerType: 'pen', pointerId: 7, clientX: 150, clientY: y, button: botao ? 5 : 0, buttons: botao ? 32 : 1, ...extra });

test('caneta chegando perto troca o cursor pela Caneta uma vez; dedo e mouse não', () => {
  const estudo = criarEstudo(), raiz = criarRaiz();
  assert.equal(estudo.perceberCaneta({ pointerType: 'touch' }, raiz), false);
  assert.equal(estudo.perceberCaneta({ pointerType: 'mouse' }, raiz), false);
  assert.equal(estudo.ferramentaAtiva, 'cursor');
  assert.equal(estudo.perceberCaneta({ pointerType: 'pen' }, raiz), true);
  assert.equal(estudo.ferramentaAtiva, 'caneta');
  assert.deepEqual(raiz.acesas(), ['caneta']);
  estudo.ferramentaAtiva = 'cursor';
  assert.equal(estudo.perceberCaneta({ pointerType: 'pen' }, raiz), false, 'só na primeira vez');
});

test('a troca automática respeita o cursor escolhido, o Modo Caneta desligado e outra ferramenta', () => {
  for (const [muda, ferramenta] of [[{ cursorEscolhido: true }, 'cursor'], [{ bloquearDedoParaRolar: false }, 'cursor'], [{ ferramentaAtiva: 'marcatexto' }, 'marcatexto']]) {
    const estudo = Object.assign(criarEstudo(), muda);
    assert.equal(estudo.perceberCaneta({ pointerType: 'pen' }, criarRaiz()), false);
    assert.equal(estudo.ferramentaAtiva, ferramenta);
  }
});

test('botão da caneta apertado: apaga, acende a Borracha na barra e volta para a ferramenta de antes', () => semQuadros(() => {
  const estudo = Object.assign(criarEstudo(), { ferramentaAtiva: 'caneta' }), raiz = criarRaiz();
  const { folha, canvas, riscos } = montarFolha(estudo, raiz);
  canvas.solta('pointerdown', caneta(100, true)); folha.solta('pointerdown', caneta(100, true));
  assert.equal(riscos().length, 1);
  assert.deepEqual(raiz.acesas(), ['borracha']);
  folha.solta('pointerup', caneta(100, true, { buttons: 0 }));
  assert.deepEqual(raiz.acesas(), ['caneta']);
  assert.equal(estudo.ferramentaAtiva, 'caneta');
}));

test('botão apertado e solto no meio do risco: apaga só enquanto apertado', () => semQuadros(() => {
  const estudo = Object.assign(criarEstudo(), { ferramentaAtiva: 'caneta' }), raiz = criarRaiz();
  const { canvas, riscos } = montarFolha(estudo, raiz);
  canvas.solta('pointerdown', caneta(600, false));
  canvas.solta('pointermove', caneta(300, true, { button: -1 }));
  assert.deepEqual(raiz.acesas(), ['borracha']);
  assert.equal(riscos().some(r => r.pontos[0].y === 300), false, 'apagou o risco sob a caneta');
  canvas.solta('pointermove', caneta(700, false, { button: -1 }));
  assert.deepEqual(raiz.acesas(), ['caneta']);
  assert.equal(riscos().at(-1).pontos[0].y, 700, 'voltou a escrever');
}));

test('risco que começa com o botão apertado: soltar sem levantar a caneta volta a escrever', () => semQuadros(() => {
  for (const ferramenta of ['caneta', 'marcatexto', 'borracha', 'cursor']) {
    const estudo = Object.assign(criarEstudo(), { ferramentaAtiva: ferramenta }), raiz = criarRaiz();
    const { folha, canvas, riscos } = montarFolha(estudo, raiz);
    const nos = ferramenta === 'cursor' ? [folha] : [canvas, folha]; // no cursor o canvas não recebe toque
    const passa = (tipo, ev) => nos.forEach(no => no.solta(tipo, { target: nos[0], ...ev }));
    passa('pointerdown', caneta(100, true));
    assert.equal(nos[0].capturou, 1, ferramenta);
    assert.equal(riscos().length, 1);
    passa('pointermove', caneta(700, false, { button: -1 }));
    passa('pointermove', caneta(720, false, { button: -1 }));
    assert.equal(riscos().length, ferramenta === 'caneta' || ferramenta === 'marcatexto' ? 2 : 1, ferramenta);
    passa('pointermove', caneta(300, true, { button: -1 }));
    assert.equal(riscos().some(r => r.pontos[0].y === 300), ferramenta === 'cursor', `apertar de novo apaga: ${ferramenta}`);
    passa('pointerup', caneta(300, true, { buttons: 0 }));
    assert.deepEqual(raiz.acesas(), [ferramenta]);
  }
}));

test('no cursor, a folha só segura o toque enquanto o botão da caneta apaga', () => semQuadros(() => {
  const { folha } = montarFolha(criarEstudo(), criarRaiz());
  assert.equal(folha.solta('touchstart'), false, 'dedo e caneta sem botão continuam rolando');
  folha.solta('pointerdown', caneta(100, true));
  assert.equal(folha.solta('touchstart'), true);
  assert.equal(folha.solta('touchmove'), true);
  folha.solta('pointerup', caneta(100, true, { buttons: 0 }));
  assert.equal(folha.solta('touchmove'), false);
}));

test('o aviso só promete o botão da caneta onde ele chega ao site', () => {
  const android = 'Mozilla/5.0 (Linux; Android 14; SM-X710) Chrome/140.0.0.0 Safari/537.36';
  assert.equal(botaoDaCanetaChega('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0.0.0'), true);
  assert.equal(botaoDaCanetaChega(android), false);
  assert.equal(botaoDaCanetaChega(`${android} AthenesApp/2.1.0`), false);
  assert.equal(botaoDaCanetaChega('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', 5), false, 'iPad');
  assert.equal(botaoDaCanetaChega('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', 0), true, 'Mac');
  assert.match(dicaModoCaneta(true), /Dedo apenas rola/);
  assert.match(dicaModoCaneta(false), /Dedo e caneta riscam/);
  for (const v of ['2.2.0', '2.10.1', '3.0.0']) assert.equal(botaoDaCanetaChega(`${android} AthenesApp/${v}`), true);
});

test('app Android: entrega o botão da caneta como borracha e não fica em branco ao ser recriado', () => {
  const borracha = ler(`${ANDROID}/CanetaBorracha.kt`), tela = ler(`${ANDROID}/MainActivity.kt`);
  assert.match(borracha, /BUTTON_STYLUS_PRIMARY or MotionEvent\.BUTTON_STYLUS_SECONDARY/);
  assert.match(borracha, /TOOL_TYPE_ERASER/);
  for (const acao of ['211 -> MotionEvent.ACTION_DOWN', '212 -> MotionEvent.ACTION_UP', '213 -> MotionEvent.ACTION_MOVE', '214 -> MotionEvent.ACTION_CANCEL']) assert.ok(borracha.includes(acao));
  assert.match(tela, /override fun dispatchTouchEvent[\s\S]{0,80}CanetaBorracha\.traduzir\(ev\)/);
  assert.match(tela, /web\.restoreState\(savedInstanceState\) == null\) web\.loadUrl/);
});
