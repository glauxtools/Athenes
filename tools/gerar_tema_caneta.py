#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Gera os SVGs do tema "Caneta" (contornos desenhados à mão, marca-texto e traços da árvore).

Saída em src/assets/tema_caneta/. Semente fixa: rodar de novo produz os mesmos arquivos.
Uso: python3 tools/gerar_tema_caneta.py
"""
import math, os, random

TINTA = '#26324A'
DEST = os.path.join(os.path.dirname(__file__), '..', 'src', 'assets', 'tema_caneta')


def f(n):
    return f'{n:.1f}'.rstrip('0').rstrip('.')


def contorno(rng, x0, y0, x1, y1, r, trem, passo):
    """Retângulo de cantos arredondados com bordas levemente tortas (um único traço fechado)."""
    pts = []
    def borda(ax, ay, bx, by):
        comp = math.hypot(bx - ax, by - ay)
        n = max(2, int(comp / passo))
        nx, ny = -(by - ay) / comp, (bx - ax) / comp
        for i in range(n + 1):
            t = i / n
            d = 0 if i in (0, n) else rng.uniform(-trem, trem)
            pts.append(('L', ax + (bx - ax) * t + nx * d, ay + (by - ay) * t + ny * d))
    def canto(cx, cy, px, py):
        pts.append(('Q', cx + rng.uniform(-trem, trem) * .6, cy + rng.uniform(-trem, trem) * .6, px, py))
    borda(x0 + r, y0, x1 - r, y0); canto(x1, y0, x1, y0 + r)
    borda(x1, y0 + r, x1, y1 - r); canto(x1, y1, x1 - r, y1)
    borda(x1 - r, y1, x0 + r, y1); canto(x0, y1, x0, y1 - r)
    borda(x0, y1 - r, x0, y0 + r); canto(x0, y0, x0 + r + rng.uniform(1, 3), y0 - rng.uniform(.3, 1))  # passa um pouco do início
    d = f'M{f(pts[0][1])} {f(pts[0][2])}'
    for p in pts[1:]:
        d += f' L{f(p[1])} {f(p[2])}' if p[0] == 'L' else f' Q{f(p[1])} {f(p[2])} {f(p[3])} {f(p[4])}'
    return d


def repasse(rng, x0, y0, x1, y1, r, trem):
    """Traço mais grosso só embaixo e à direita, como a caneta passando de novo (substitui a sombra)."""
    a = f'M{f(x1 - r * .2)} {f(y0 + r * 1.3)}'
    a += f' Q{f(x1 + rng.uniform(-trem, trem))} {f((y0 + y1) / 2)} {f(x1)} {f(y1 - r)}'
    a += f' Q{f(x1)} {f(y1)} {f(x1 - r)} {f(y1)}'
    a += f' Q{f((x0 + x1) / 2)} {f(y1 + rng.uniform(-trem, trem))} {f(x0 + r * 1.3)} {f(y1 - r * .2)}'
    return a


def svg(w, h, corpo, extra=''):
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}"{extra}>{corpo}</svg>\n'


def moldura(nome, tam, r, traco, com_repasse, cor=TINTA, semente=1):
    rng = random.Random(semente)
    m = 3
    x0, y0, x1, y1 = m, m, tam - m - (3 if com_repasse else 0), tam - m - (3 if com_repasse else 0)
    p1 = contorno(rng, x0, y0, x1, y1, r, tam * .012, tam / 9)
    p2 = contorno(rng, x0 + .8, y0 + .5, x1 - .4, y1 + .6, r, tam * .016, tam / 7)
    corpo = f'<path d="{p1}" fill="none" stroke="{cor}" stroke-width="{traco}" stroke-linecap="round" stroke-linejoin="round"/>'
    corpo += f'<path d="{p2}" fill="none" stroke="{cor}" stroke-opacity=".45" stroke-width="{traco * .55:.2f}" stroke-linecap="round"/>'
    if com_repasse:
        corpo += f'<path d="{repasse(rng, x0 + 2.5, y0 + 2.5, x1 + 2.5, y1 + 2.5, r, tam * .01)}" fill="none" stroke="{cor}" stroke-width="{traco * 1.35:.2f}" stroke-linecap="round"/>'
    open(os.path.join(DEST, nome), 'w').write(svg(tam, tam, corpo))


def marca_texto(nome, cor, semente):
    """Mancha de marca-texto: preenchimento com borda irregular e duas passadas visíveis."""
    rng = random.Random(semente)
    w, h = 200, 60
    def mancha(y0, y1, ini, fim):
        cima = [(x, y0 + rng.uniform(-3, 3)) for x in range(ini, fim + 1, 20)]
        baixo = [(x, y1 + rng.uniform(-3, 3)) for x in range(fim, ini - 1, -20)]
        d = f'M{ini} {f(cima[0][1])}' + ''.join(f' L{x} {f(y)}' for x, y in cima[1:])
        d += f' Q{fim + 6} {f((y0 + y1) / 2)} {fim} {f(baixo[0][1])}' + ''.join(f' L{x} {f(y)}' for x, y in baixo[1:])
        d += f' Q{ini - 6} {f((y0 + y1) / 2)} {ini} {f(cima[0][1])}Z'
        return d
    corpo = f'<path d="{mancha(6, 54, 4, 196)}" fill="{cor}"/>'
    corpo += f'<path d="{mancha(14, 46, 10, 188)}" fill="{cor}" fill-opacity=".55"/>'
    open(os.path.join(DEST, nome), 'w').write(svg(w, h, corpo, ' preserveAspectRatio="none"'))


def galho_vertical(nome):
    """Linha vertical ondulada para a árvore de pastas (repete na vertical)."""
    rng = random.Random(7)
    d = 'M5 0'
    for y in range(8, 41, 8):
        d += f' Q{f(5 + rng.uniform(-1.6, 1.6))} {y - 4} {f(5 + rng.uniform(-.6, .6)) if y < 40 else 5} {y}'
    corpo = f'<path d="{d}" fill="none" stroke="{TINTA}" stroke-opacity=".7" stroke-width="1.3" stroke-linecap="round"/>'
    open(os.path.join(DEST, nome), 'w').write(svg(10, 40, corpo))


def galho_curva(nome):
    """Gancho que liga a linha vertical a cada subpasta."""
    corpo = f'<path d="M1.5 0.5 C1 6 1.8 10 4 11.2 C6 12.2 8 11.6 11.5 11.9" fill="none" stroke="{TINTA}" stroke-opacity=".7" stroke-width="1.3" stroke-linecap="round"/>'
    open(os.path.join(DEST, nome), 'w').write(svg(12, 13, corpo))


def sublinhado(nome):
    rng = random.Random(11)
    d = 'M2 5'
    for x in range(14, 121, 12):
        d += f' Q{x - 6} {f(5 + rng.uniform(-2.4, 2.4))} {x} {f(5 + rng.uniform(-.8, .8))}'
    corpo = f'<path d="{d}" fill="none" stroke="#F5A15F" stroke-width="2.2" stroke-linecap="round"/>'
    open(os.path.join(DEST, nome), 'w').write(svg(124, 10, corpo, ' preserveAspectRatio="none"'))


if __name__ == '__main__':
    os.makedirs(DEST, exist_ok=True)
    moldura('moldura_painel.svg', 120, 18, 3.2, True, semente=3)
    moldura('moldura_botao.svg', 60, 11, 3.0, True, semente=5)
    moldura('moldura_campo.svg', 60, 10, 2.8, False, semente=9)
    marca_texto('marca_azul.svg', '#BFD5F2', 21)
    marca_texto('marca_laranja.svg', '#FFCB9E', 22)
    galho_vertical('galho_vertical.svg')
    galho_curva('galho_curva.svg')
    sublinhado('sublinhado.svg')
    print('SVGs gerados em', os.path.normpath(DEST))
