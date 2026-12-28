// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Gesto leve de zoom e arraste (pinça no toque, Ctrl + roda no computador, dedo em cima da tinta).
 *
 * Aplicar o zoom de verdade refaz o texto de todas as folhas; fazer isso a cada movimento dos dedos trava o celular.
 * Por isso, enquanto o gesto dura, só as folhas perto da tela recebem um `transform` (trabalho da placa de vídeo, uma vez
 * por quadro) e o zoom de verdade entra uma única vez, quando os dedos soltam.
 */

const FOLGA_PINCA = 0.04;      // até 4% de abertura é só arraste com dois dedos: não mexe no zoom
const PAUSA_RODA_MS = 160;     // sem girar a roda por este tempo, o zoom é aplicado
const DESACELERACAO_MS = 325;  // o deslize perde força neste ritmo (parecido com o do próprio celular)

/**
 * Onde cada peça aparece durante o gesto. As folhas ampliam; os vãos e as etiquetas entre elas não (como no layout de verdade),
 * então ninguém pula de lugar quando o zoom é aplicado.
 * @param {{x:number,y:number,w:number,h:number,amplia:boolean}[]} pecas  na posição do início do gesto, em qualquer ordem
 * @param {{x:number,y:number}} ancora ponto segurado, no início do gesto
 * @param {{x:number,y:number}} dedo   onde esse ponto deve estar agora
 * @param {number} k quanto ampliou desde o início
 */
export function posicionarPecas(pecas, ancora, dedo, k) {
  const ampliavelAte = (y) => pecas.reduce((s, p) => s + (p.amplia ? Math.max(0, Math.min(p.h, y - p.y)) : 0), 0);
  const naAncora = ampliavelAte(ancora.y);
  return pecas.map(p => {
    p.acima ??= ampliavelAte(p.y); // quanto de folha há acima dela: não muda durante o gesto
    const topo = dedo.y + (p.y - ancora.y) + (k - 1) * (p.acima - naAncora);
    const x = dedo.x + k * (p.x - ancora.x);
    return p.amplia ? { x, y: topo, escala: k } : { x: x + (k - 1) * p.w / 2, y: topo, escala: 1 };
  });
}

/**
 * Encaixa as peças onde a rolagem de verdade consegue deixá-las: folha que cabe na tela fica no centro, e não dá para passar do
 * começo nem do fim do documento. Sem isto a folha pularia ao soltar os dedos.
 * @param {{x:number,y:number,escala:number}[]} pos resultado de `posicionarPecas`
 * @param {{esq:number,topo:number,larg:number,alt:number,recuoEsq:number,recuoDir:number,recuoTopo:number,recuoBaixo:number,barra?:number,temBarra?:boolean}} vista
 *   área visível do palco na tela e o espaço vazio em volta das folhas
 */
export function encaixarNaRolagem(pos, pecas, ancora, dedo, k, vista) {
  if (!pos.length) return pos;
  const folhas = pecas.filter(p => p.amplia);
  if (!folhas.length) return pos;
  const livre = vista.larg - vista.recuoEsq - vista.recuoDir;
  const esquerda = (p, z) => vista.recuoEsq + Math.max(0, (livre - p.w * z) / 2) + (p.desvio || 0); // no conteúdo, sem rolagem
  const distancia = (p) => Math.max(0, p.y - ancora.y, ancora.y - p.y - p.h);
  const segura = folhas.reduce((a, b) => (distancia(b) < distancia(a) ? b : a));
  const maior = folhas.reduce((a, b) => (b.w > a.w ? b : a));
  const rolagemMax = Math.max(0, maior.w * k + vista.recuoEsq + vista.recuoDir - vista.larg);

  // a barra de rolagem de baixo aparece ou some conforme a folha cabe na largura, e muda a altura da tela
  const barra = vista.barra ? ((rolagemMax > 0 ? 1 : 0) - (vista.temBarra ? 1 : 0)) * vista.barra : 0;
  const topo = Math.min(...pos.map(p => p.y)); const base = Math.max(...pos.map((p, i) => p.y + pecas[i].h * p.escala));
  const topoMax = vista.topo + vista.recuoTopo; const baseMin = vista.topo + vista.alt - barra - vista.recuoBaixo;
  const dy = topo > topoMax ? topoMax - topo : (base < baseMin ? Math.min(baseMin - base, topoMax - topo) : 0);

  const rolagem = Math.max(0, Math.min(rolagemMax, esquerda(segura, k) + k * (ancora.x - segura.x) - (dedo.x - vista.esq)));
  const naTela = (p) => vista.esq + esquerda(p, k) - rolagem;
  const centro = naTela(maior) + maior.w * k / 2;
  return pos.map((q, i) => {
    const p = pecas[i];
    const x = p.amplia ? naTela(p) : centro + k * (p.x + p.w / 2 - maior.x - maior.w / 2) - p.w / 2;
    return { x, y: q.y + dy, escala: q.escala };
  });
}

/** Mede a área visível do palco e os espaços em volta das folhas (o que `encaixarNaRolagem` precisa). */
function medirVista(palco, area, medidas) {
  const folhas = medidas.filter(m => m.amplia);
  const caixas = [palco]; // no PDF as páginas ficam dentro de outras caixas, e cada uma tem o seu espaço
  for (let el = folhas[0]?.el.parentElement; el && el !== palco; el = el.parentElement) caixas.push(el);
  const estilos = caixas.map(el => getComputedStyle(el)); const soma = (lado) => estilos.reduce((s, cs) => s + (parseFloat(cs[lado]) || 0), 0);
  const v = { esq: area.left + (palco.clientLeft || 0), topo: area.top + (palco.clientTop || 0), larg: palco.clientWidth, alt: palco.clientHeight,
    recuoEsq: soma('paddingLeft'), recuoDir: soma('paddingRight'), recuoTopo: soma('paddingTop'), recuoBaixo: soma('paddingBottom') };
  v.temBarra = palco.scrollWidth > v.larg + 1;
  v.barra = Math.max(0, palco.offsetWidth - v.larg - 2 * (palco.clientLeft || 0)) || 0;
  if (!medidas.length) return v;
  // com rolagem, o espaço real é o que sobra entre as folhas e as pontas do conteúdo
  v.recuoTopo = Math.min(...medidas.map(m => m.y)) + palco.scrollTop - v.topo;
  if (palco.scrollHeight > v.alt + 1) v.recuoBaixo = palco.scrollHeight - (Math.max(...medidas.map(m => m.y + m.h)) + palco.scrollTop - v.topo);
  if (folhas.length && v.temBarra) {
    v.recuoEsq = Math.min(...folhas.map(m => m.x)) + palco.scrollLeft - v.esq;
    v.recuoDir = palco.scrollWidth - (Math.max(...folhas.map(m => m.x + m.w)) + palco.scrollLeft - v.esq);
  }
  const livre = v.larg - v.recuoEsq - v.recuoDir;
  folhas.forEach(m => { m.desvio = m.x + palco.scrollLeft - v.esq - v.recuoEsq - Math.max(0, (livre - m.w) / 2); });
  return v;
}

/** Troca o texto sem recriar o nó: recriar faz o navegador refazer o estilo da tela inteira por causa das regras com `:has()`. */
export function trocarTexto(el, texto) {
  if (!el) return;
  const no = el.firstChild;
  if (no && no === el.lastChild && no.nodeType === 3) { if (no.data !== texto) no.data = texto; } else el.textContent = texto;
}

/** Índice da folha cujo topo é o último em `y` ou acima dele. As folhas vêm de cima para baixo: mede só algumas, não todas. */
export function indiceNaAltura(total, topoDe, y) {
  let a = 0; let b = total - 1;
  while (a < b) { const m = (a + b + 1) >> 1; if (topoDe(m) <= y) a = m; else b = m - 1; }
  return Math.max(0, a);
}

const agora = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/**
 * @param {HTMLElement} palco área que rola
 * @param {object} o
 * @param {() => {el:HTMLElement, amplia:boolean}[]} o.pecas  folhas (amplia:true) e o que fica entre elas, como etiquetas (amplia:false)
 * @param {() => number} o.obter zoom aplicado
 * @param {(z:number) => number} o.limitar mantém o zoom na faixa permitida
 * @param {(x:number, y:number) => any} [o.comecar] guarda a âncora (folha e ponto) antes de qualquer mudança
 * @param {(zoom:number, x:number, y:number, ancora:any) => void} o.aplicar zoom de verdade + rolagem, uma vez no fim
 * @param {(zoom:number) => void} [o.mostrar] zoom do momento (indicador de %)
 * @param {() => void} [o.desistir] a tela foi remontada no meio do gesto: nada a aplicar
 */
export function criarGestoZoom(palco, { pecas, obter, limitar, comecar, aplicar, mostrar, desistir }) {
  let g = null; // gesto em andamento

  // perto da tela: até meia tela além da borda
  const apareceEm = (m, p, v) => p.y < v.topo + v.alt * 1.5 && p.y + m.h * p.escala > v.topo - v.alt / 2;
  const preparar = (m) => {
    m.antes = { transform: m.el.style.transform, origem: m.el.style.transformOrigin, aviso: m.el.style.willChange };
    m.el.style.transformOrigin = '0 0';
    m.el.style.willChange = 'transform';
  };

  const medir = (x, y) => {
    const area = palco.getBoundingClientRect();
    const medidas = pecas().map(({ el, amplia }) => {
      const r = el.getBoundingClientRect();
      return { el, amplia, x: r.left, y: r.top, w: r.width, h: r.height };
    }).filter(m => m.w > 0 && m.h > 0);
    const vista = medirVista(palco, area, medidas);
    // já entram as que podem aparecer com o zoom no mínimo
    posicionarPecas(medidas, { x, y }, { x, y }, Math.min(1, limitar(0) / (obter() || 1))).forEach((p, i) => { if (apareceEm(medidas[i], p, vista)) preparar(medidas[i]); });
    return { medidas, vista, ancora: { x, y }, rolagemX: palco.scrollLeft, rolagemY: palco.scrollTop, guardado: comecar?.(x, y) };
  };
  // o documento foi redesenhado no meio do gesto (outra pessoa digitou, as fontes chegaram): segue com as folhas novas, no mesmo ponto
  const seguirFolhasNovas = () => { if (palco.isConnected !== false && g.medidas.every(m => m.el.isConnected === false)) Object.assign(g, medir(g.ancora.x, g.ancora.y)); };

  const pintar = () => {
    if (!g) return;
    g.quadro = 0;
    seguirFolhasNovas();
    // o navegador pode rolar junto (segundo dedo que chegou no meio da rolagem): desconta o que já andou
    const rx = palco.scrollLeft - g.rolagemX; const ry = palco.scrollTop - g.rolagemY;
    const k = g.zoom / g.base;
    encaixarNaRolagem(posicionarPecas(g.medidas, g.ancora, g.dedo, k), g.medidas, g.ancora, g.dedo, k, g.vista).forEach((p, i) => {
      const m = g.medidas[i];
      if (!m.antes) { if (!apareceEm(m, p, g.vista)) return; preparar(m); } // o arraste trouxe mais uma folha para perto
      const tx = (p.x - (m.x - rx)) / m.w * 100; const ty = (p.y - (m.y - ry)) / m.h * 100;
      m.el.style.transform = `translate(${tx.toFixed(4)}%, ${ty.toFixed(4)}%) scale(${p.escala.toFixed(5)})`; // em %: não depende do `zoom` da própria folha
    });
    if (g.zoom !== g.mostrado) { g.mostrado = g.zoom; mostrar?.(g.zoom); }
  };

  const iniciar = (x, y) => {
    if (g) return;
    const base = obter() || 1;
    g = { base, zoom: base, mostrado: base, dedo: { x, y }, quadro: 0, ...medir(x, y) };
  };

  const mover = (zoom, x = g?.dedo.x, y = g?.dedo.y) => {
    if (!g) return;
    g.zoom = limitar(zoom); g.dedo = { x, y };
    if (!g.quadro) g.quadro = requestAnimationFrame(pintar);
  };

  /** Solta: tira os `transform` e aplica o zoom de verdade no mesmo quadro (sem piscar). */
  const concluir = () => {
    if (!g) return;
    seguirFolhasNovas();
    const fim = g; g = null;
    if (fim.quadro) cancelAnimationFrame(fim.quadro);
    for (const m of fim.medidas) {
      if (!m.antes) continue;
      m.el.style.transform = m.antes.transform; m.el.style.transformOrigin = m.antes.origem; m.el.style.willChange = m.antes.aviso;
    }
    if (palco.isConnected === false) { desistir?.(); return; }
    aplicar(fim.zoom, fim.dedo.x, fim.dedo.y, fim.guardado);
  };

  return { iniciar, mover, concluir, get ativo() { return Boolean(g); }, get zoom() { return g ? g.zoom : obter(); } };
}

/** Pinça com dois dedos (abre, fecha e arrasta junto). `aoComecar` avisa quem estiver arrastando com um dedo para parar. */
export function ligarPinca(palco, gesto, { aoComecar } = {}) {
  let pinca = null;
  let alvos = []; // onde os dedos encostaram: se a folha for redesenhada, os eventos continuam indo só para ela, fora da tela
  const ouvir = (el) => { el.addEventListener('touchmove', aoMover, { passive: false }); el.addEventListener('touchend', aoSoltar, { passive: true }); el.addEventListener('touchcancel', aoSoltar, { passive: true }); };
  const calar = (el) => { el.removeEventListener('touchmove', aoMover); el.removeEventListener('touchend', aoSoltar); el.removeEventListener('touchcancel', aoSoltar); };
  const ler = (e) => {
    const [a, b] = e.touches;
    return { dist: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 };
  };
  const aoTocar = (e) => {
    if (!e.touches || e.touches.length !== 2) return;
    const d = ler(e);
    if (d.dist <= 10) return;
    gesto.concluir(); // um Ctrl + roda ainda por aplicar
    aoComecar?.();
    gesto.iniciar(d.x, d.y);
    pinca = { dist: d.dist, base: gesto.zoom, solto: false };
    alvos.forEach(calar);
    alvos = [...new Set([...e.touches].map(t => t.target))].filter(el => el && el !== palco);
    alvos.forEach(ouvir);
  };
  const aoMover = (e) => {
    if (!pinca || !e.touches || e.touches.length < 2) return;
    if (e.cancelable) e.preventDefault();
    const d = ler(e);
    if (!pinca.solto && Math.abs(d.dist / pinca.dist - 1) > FOLGA_PINCA) { pinca.solto = true; pinca.dist = d.dist; } // recomeça daqui: sem salto
    gesto.mover(pinca.solto ? pinca.base * d.dist / pinca.dist : pinca.base, d.x, d.y);
  };
  const aoSoltar = (e) => {
    if (!pinca || (e.touches && e.touches.length >= 2)) return;
    pinca = null;
    alvos.forEach(calar); alvos = [];
    gesto.concluir();
  };
  palco.addEventListener('touchstart', aoTocar, { passive: true });
  ouvir(palco);
  return () => { palco.removeEventListener('touchstart', aoTocar); calar(palco); alvos.forEach(calar); alvos = []; };
}

/** Ctrl/Cmd + roda (e a pinça do touchpad, que chega como roda). `novoZoom(atual, evento)` decide o passo. */
export function ligarRodaZoom(palco, gesto, novoZoom) {
  let espera = 0;
  const concluirJa = () => {
    if (!espera) return;
    clearTimeout(espera); espera = 0;
    window.removeEventListener('pointerdown', concluirJa, true); window.removeEventListener('keydown', aoTeclar, true);
    gesto.concluir();
  };
  const aoTeclar = (e) => { if (e.key !== 'Control' && e.key !== 'Meta') concluirJa(); }; // segurar o Ctrl faz parte do gesto
  const aoRodar = (e) => {
    if (!(e.ctrlKey || e.metaKey)) { concluirJa(); return; } // sem modificador: rolagem normal
    e.preventDefault();
    if (!gesto.ativo) gesto.iniciar(e.clientX, e.clientY);
    gesto.mover(novoZoom(gesto.zoom, e));
    if (!espera) { window.addEventListener('pointerdown', concluirJa, true); window.addEventListener('keydown', aoTeclar, true); }
    clearTimeout(espera); espera = setTimeout(concluirJa, PAUSA_RODA_MS);
  };
  palco.addEventListener('wheel', aoRodar, { passive: false });
  return () => { palco.removeEventListener('wheel', aoRodar); concluirJa(); };
}

/**
 * Arraste com um dedo feito por código (folha com caneta ativa, onde o navegador não rola sozinho): segue o dedo e,
 * ao soltar, continua deslizando e perde força, como a rolagem do próprio aparelho. Qualquer toque, tecla ou roda para o deslize.
 */
export function criarArrasteComDeslize(palco) {
  let dedo = null; let quadro = 0; let rastro = [];
  const parar = () => {
    if (!quadro) return;
    cancelAnimationFrame(quadro); quadro = 0;
    ['pointerdown', 'wheel', 'keydown'].forEach(t => window.removeEventListener(t, parar, true));
  };
  return {
    parar,
    segurar(x, y) { parar(); dedo = { x, y, esq: palco.scrollLeft, topo: palco.scrollTop }; rastro = [{ x, y, t: agora() }]; },
    mover(x, y) {
      if (!dedo) return;
      palco.scrollLeft = dedo.esq - (x - dedo.x); palco.scrollTop = dedo.topo - (y - dedo.y);
      const t = agora(); rastro.push({ x, y, t });
      while (rastro.length > 2 && t - rastro[0].t > 100) rastro.shift();
    },
    largar() { dedo = null; rastro = []; },
    soltar() {
      if (!dedo) return;
      dedo = null;
      const a = rastro[0]; const b = rastro.at(-1); rastro = [];
      const dt = b.t - a.t;
      if (dt < 10 || agora() - b.t > 80) return; // parou o dedo antes de soltar: fica onde está
      const vx = -(b.x - a.x) / dt; const vy = -(b.y - a.y) / dt; // px por ms
      if (Math.hypot(vx, vy) < 0.15) return;
      const x0 = palco.scrollLeft; const y0 = palco.scrollTop; const t0 = agora();
      let deixou = y0;
      const passo = () => {
        if (Math.abs(palco.scrollTop - deixou) > 2) { parar(); return; } // outra coisa rolou a tela (zoom, ir para a página): ela manda
        const resto = Math.exp(-(agora() - t0) / DESACELERACAO_MS); const andou = DESACELERACAO_MS * (1 - resto);
        palco.scrollLeft = x0 + vx * andou; palco.scrollTop = y0 + vy * andou;
        deixou = palco.scrollTop;
        if (Math.hypot(vx, vy) * resto > 0.02 && palco.isConnected !== false) quadro = requestAnimationFrame(passo); else parar();
      };
      quadro = requestAnimationFrame(passo);
      ['pointerdown', 'wheel', 'keydown'].forEach(t => window.addEventListener(t, parar, { capture: true, passive: true }));
    }
  };
}
