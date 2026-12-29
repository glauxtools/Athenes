// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Desenho da tinta sobre a página do PDF. Durante o risco só é repintado o pedacinho que mudou (`area`): repintar a página
 * inteira a cada quadro ficava mais lento quanto mais a pessoa escrevia. Os pontos são os mesmos de sempre ({ x, y } na largura da folha);
 * a curva entre eles é só do desenho, então os riscos já guardados continuam valendo.
 */
/** Tamanho da folha nas unidades dos pontos guardados. A tela da tinta tem mais pixels que isso (ver `ajustarNitidez`). */
export const folhaDaTinta = (canvas) => canvas._folha || { largura: canvas.width, altura: canvas.height };

/** Quantos pixels por unidade da folha: os da tela, com o zoom, até ~64 MB por página (o teto do texto do PDF). Com um só, a letra aparecia em quadradinhos no tablet. */
export function fatorDaTinta(zoomPct, { largura, altura }) {
  const dpr = globalThis.devicePixelRatio;
  if (!dpr) return 1;
  const desejado = Math.max(dpr, 2) * Math.max(0.75, (zoomPct || 100) / 100);
  return Math.max(1, Math.min(desejado, Math.sqrt(16e6 / (largura * altura))));
}

/** Dá à tela da tinta os pixels de que ela precisa agora. Mudar o tamanho apaga o desenho: quem chama repinta a página toda. */
export function ajustarNitidez(canvas, zoomPct) {
  const folha = (canvas._folha ||= { largura: canvas.width, altura: canvas.height });
  const fator = fatorDaTinta(zoomPct, folha);
  const pronto = canvas._fatorTinta || 0;
  if (pronto >= fator - 0.2 && pronto <= fator * 2) return;
  canvas._fatorTinta = fator;
  // pelo tamanho que a folha tem na página (a borda come 1 px de cada lado): cada pixel da tinta cai em cima de um da tela
  canvas.width = Math.round((canvas.clientWidth || folha.largura) * fator);
  canvas.height = Math.round((canvas.clientHeight || folha.altura) * fator);
}

/** Página longe da tela: devolve a memória da tinta. Ela é repintada quando se aproxima. */
export function soltarTinta(canvas) {
  canvas._longe = true;
  if (!canvas._fatorTinta) return;
  canvas.width = 1;
  canvas.height = 1;
  canvas._fatorTinta = 0; canvas._temTinta = false; canvas._listaPintada = null;
}

const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

function distanciaAoSegmento(p, a, b) {
  const dx = b.x - a.x; const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Tira os pontos que a curva não precisa: a caneta manda até 240 por segundo e todos iriam para o Drive. Nenhum trecho passa de `passo`. */
export function simplificarPontos(pontos, tolerancia = 0.15, passo = 8) {
  const n = pontos.length;
  if (n < 3) return pontos;
  const ficam = [pontos[0]];
  let a = 0;
  for (let j = 2; j < n; j++) {
    let cabe = dist(pontos[a], pontos[j]) <= passo;
    for (let k = a + 1; cabe && k < j; k++) cabe = distanciaAoSegmento(pontos[k], pontos[a], pontos[j]) <= tolerancia;
    if (!cabe) { a = j - 1; ficam.push(pontos[a]); }
  }
  ficam.push(pontos[n - 1]);
  return ficam;
}

/** Caixa que contém a tinta destes pontos, com a grossura e a barriga máxima da curva (meia distância entre pontos). */
export function caixaDosPontos(pontos, espessura = 3) {
  if (!pontos?.length) return null;
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity; let maior = 0;
  pontos.forEach((p, i) => {
    x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
    if (i) maior = Math.max(maior, dist(pontos[i - 1], p));
  });
  const folga = espessura / 2 + 2 + (pontos.length > 2 ? maior / 2 : 0);
  return { x0: x0 - folga, y0: y0 - folga, x1: x1 + folga, y1: y1 + folga };
}

export function unirCaixas(a, b) {
  if (!a || !b) return a || b || null;
  return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
}

const seCruzam = (a, b) => a.x0 <= b.x1 && a.x1 >= b.x0 && a.y0 <= b.y1 && a.y1 >= b.y0;

const _caixas = new WeakMap(); // pontos do risco → { n, espessura, caixa }
export function caixaDoTraco(traco) {
  const pontos = traco?.pontos;
  if (!pontos?.length) return null;
  const espessura = traco.espessura || 3;
  const guardada = _caixas.get(pontos);
  if (guardada && guardada.n === pontos.length && guardada.espessura === espessura) return guardada.caixa;
  const caixa = caixaDosPontos(pontos, espessura);
  _caixas.set(pontos, { n: pontos.length, espessura, caixa });
  return caixa;
}

/**
 * Pontos de controle do trecho b→c (vizinhos a e d): curva que passa por todos os pontos (Catmull-Rom centrípeta, sem laços).
 * Numa quina (virada de mais de 60°) o trecho chega reto: arredondar deformaria letras como L, T e V. O mesmo vale para um trecho longo
 * ao lado de um bem curto: é uma reta feita com Shift, e o tremor da ponta a entortaria.
 */
function controles(a, b, c, d) {
  const bc = dist(b, c);
  const terco = (p, q) => ({ x: p.x + (q.x - p.x) / 3, y: p.y + (q.y - p.y) / 3 });
  const lado = (antes, meio, depois, comprimento) => { // tangente no ponto `meio`, no sentido de `depois`
    const am = dist(antes, meio);
    if (!am || !comprimento || (comprimento > 40 && comprimento > 4 * am)) return null;
    const cos = ((meio.x - antes.x) * (depois.x - meio.x) + (meio.y - antes.y) * (depois.y - meio.y)) / (am * comprimento);
    if (cos < 0.5) return null;
    const r1 = Math.sqrt(am); const r2 = Math.sqrt(comprimento);
    const k = 1 / (3 * r1 * (r1 + r2));
    return { x: meio.x + (am * (depois.x - meio.x) + comprimento * (meio.x - antes.x)) * k, y: meio.y + (am * (depois.y - meio.y) + comprimento * (meio.y - antes.y)) * k };
  };
  return [(a && lado(a, b, c, bc)) || terco(b, c), (d && lado(d, c, b, bc)) || terco(c, b)];
}

function contornar(ctx, pontos, folga, area) {
  const n = pontos.length;
  if (n < 3) {
    ctx.moveTo(pontos[0].x, pontos[0].y);
    if (n === 1) ctx.lineTo(pontos[0].x + 0.5, pontos[0].y + 0.5); else ctx.lineTo(pontos[1].x, pontos[1].y);
    return;
  }
  let solto = true; // o trecho anterior ficou de fora: recomeça no ponto (a ponta redonda é igual à junção)
  for (let i = 0; i < n - 1; i++) {
    const b = pontos[i]; const c = pontos[i + 1];
    const [c1, c2] = controles(pontos[i - 1], b, c, pontos[i + 2]);
    if (area && !seCruzam(area, {
      x0: Math.min(b.x, c.x, c1.x, c2.x) - folga, x1: Math.max(b.x, c.x, c1.x, c2.x) + folga,
      y0: Math.min(b.y, c.y, c1.y, c2.y) - folga, y1: Math.max(b.y, c.y, c1.y, c2.y) + folga
    })) { solto = true; continue; }
    if (solto) ctx.moveTo(b.x, b.y);
    solto = false;
    ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, c.x, c.y);
  }
}

/** Pinta os riscos. `largura` e `altura` são da folha; `escalaX` e `escalaY`, quantos pixels vale cada unidade dela. Com `area`, só dentro dela; `previstos` são pontos que a caneta ainda vai alcançar, desenhados no fim do risco `vivo`. */
export function pintarTinta(ctx, tracos, { largura, altura, escalaX = 1, escalaY = 1, area = null, vivo = null, previstos = [] }) {
  // pixels inteiros: a borda do recorte não pode cair no meio de um pixel, senão apareceria uma linha na emenda
  const lp = Math.round(largura * escalaX); const ap = Math.round(altura * escalaY);
  const px = area && { x0: Math.max(0, Math.floor(area.x0 * escalaX)), y0: Math.max(0, Math.floor(area.y0 * escalaY)), x1: Math.min(lp, Math.ceil(area.x1 * escalaX)), y1: Math.min(ap, Math.ceil(area.y1 * escalaY)) };
  if (px && (px.x1 <= px.x0 || px.y1 <= px.y0)) return;
  const r = px && { x0: px.x0 / escalaX, y0: px.y0 / escalaY, x1: px.x1 / escalaX, y1: px.y1 / escalaY };
  ctx.save();
  if (r) {
    ctx.beginPath();
    ctx.rect(px.x0, px.y0, px.x1 - px.x0, px.y1 - px.y0);
    ctx.clip();
    ctx.clearRect(px.x0, px.y0, px.x1 - px.x0, px.y1 - px.y0);
  } else {
    ctx.clearRect(0, 0, lp, ap);
  }
  ctx.scale(escalaX, escalaY);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  tracos.forEach(tr => {
    if (!tr.pontos?.length) return;
    if (r && tr !== vivo && !seCruzam(r, caixaDoTraco(tr))) return;
    ctx.strokeStyle = tr.cor || '#314F79';
    ctx.lineWidth = tr.espessura || 3;
    ctx.globalAlpha = tr.tipo === 'marcatexto' ? 0.36 : 0.92;
    ctx.beginPath();
    contornar(ctx, tr === vivo && previstos.length ? tr.pontos.concat(previstos) : tr.pontos, (tr.espessura || 3) / 2 + 1, r);
    ctx.stroke();
  });
  ctx.restore();
}

/**
 * Retrato da obra para o desfazer, sem copiar os pontos dos riscos (um risco pronto não muda mais): leve o bastante para tirar a cada letra.
 * Leva a obra inteira: se só as marcas viessem da foto, uma nota apagada logo depois de escrever entraria nos passos dos riscos anteriores.
 */
export function fotografarObra(art) {
  const copiar = (v) => (Array.isArray(v) ? v.slice() : v && typeof v === 'object' ? { ...v } : v);
  const itens = (l) => (Array.isArray(l) ? l.map(copiar) : l); // notas, citações e páginas são alteradas no lugar
  const mapa = (m, f) => (m && typeof m === 'object' ? Object.fromEntries(Object.entries(m).map(([k, v]) => [k, f(v)])) : m);
  const camada = (c) => (c && typeof c === 'object' ? { ...c, tracosPorPagina: mapa(c.tracosPorPagina, copiar), grifosPorPagina: mapa(c.grifosPorPagina, itens), notasPagina: mapa(c.notasPagina, itens) } : c);
  const f = art.fichamento || {};
  return {
    ...art,
    autores: itens(art.autores),
    tags: copiar(art.tags),
    palavrasChave: copiar(art.palavrasChave),
    variaveisPersonalizadas: mapa(art.variaveisPersonalizadas, copiar),
    conteudoPaginasPdf: itens(art.conteudoPaginasPdf),
    fichamento: { ...camada(f), citacoesMarcadas: itens(f.citacoesMarcadas), porAnexo: mapa(f.porAnexo, camada) }
  };
}
