// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Páginas do PDF na tela: a fila de desenho e o tamanho. Desenha uma página por vez, a mais perto do meio da tela primeiro:
 * várias ao mesmo tempo disputavam o processador, a que está à vista saía por último e a rolagem engasgava no celular.
 */

/**
 * Tamanho das páginas (1 = 100%). Vai escrito em cada caixa que o usa, e não no palco: herdado do palco, cada palavra da camada de
 * texto (umas mil por página) era refeita a cada zoom, sem precisar. `--ath-escala-pag` não é herdável (athenes_dashboard.css).
 */
export function escalarPaginasPdf(raiz, escala) {
  raiz?.querySelectorAll('.ath-pdf-escala, .ath-pdf-escala > .ath-pdf-folha-container, .ath-pdf-etiqueta-pagina').forEach(el => el.style.setProperty('--ath-escala-pag', String(escala)));
}

/** Distância (px) da folha ao meio do palco; 0 quando ela cobre o meio. */
export function distanciaDoMeio(palco, folha) {
  const p = palco.getBoundingClientRect(); const f = folha.getBoundingClientRect(); const meio = p.top + p.height / 2;
  return Math.max(0, f.top - meio, meio - f.bottom);
}

/** Quantos px longe da tela uma página ainda guarda o desenho: celular e tablet têm menos memória. */
export function margemParaGuardar() {
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 2200 : 4500;
}

/**
 * @param {object} o
 * @param {(folha:any) => Promise<any>} o.desenhar
 * @param {(folha:any) => number} o.distancia
 * @param {(folha:any) => void} [o.dispensar] a folha saiu de perto da tela: larga o desenho em andamento
 */
export function criarFilaDesenho({ desenhar, distancia, dispensar }) {
  const espera = new Set(); let rodando = false; let parada = false;
  const rodar = async () => {
    if (rodando) return;
    rodando = true;
    while (espera.size && !parada) {
      let proxima = null; let menor = Infinity;
      for (const f of espera) { const d = distancia(f); if (proxima === null || d < menor) { proxima = f; menor = d; } }
      espera.delete(proxima);
      try { await desenhar(proxima); } catch (err) { console.warn('Athenes — falha ao desenhar página do PDF:', err); }
    }
    rodando = false;
  };
  return {
    pedir(folha) { if (parada) return; espera.add(folha); rodar(); },
    largar(folha) { espera.delete(folha); dispensar?.(folha); },
    parar() { parada = true; espera.clear(); },
    get tamanho() { return espera.size; }
  };
}
