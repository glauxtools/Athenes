// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Texto (JSON) e cópia de uma obra bem riscada. Um risco pronto não muda mais, então o texto dele é feito uma vez só: salvar
 * a milésima letra custa quase o mesmo que salvar a primeira.
 */
const textos = new WeakMap(); // risco → { texto, ...o que ele tinha quando o texto foi feito }
const ehRisco = (v) => Boolean(v) && typeof v === 'object' && Array.isArray(v.pontos);
const retrato = (r) => ({ pontos: r.pontos, n: r.pontos.length, cor: r.cor, espessura: r.espessura, tipo: r.tipo, reta: r.reta });

function textoDoRisco(r) {
  if (!ehRisco(r)) return JSON.stringify(r) ?? 'null';
  const g = textos.get(r);
  // o risco em andamento ganha pontos, e ao terminar troca a lista deles
  if (g && g.pontos === r.pontos && g.n === r.pontos.length && g.cor === r.cor && g.espessura === r.espessura && g.tipo === r.tipo && g.reta === r.reta) return g.texto;
  const texto = JSON.stringify(r);
  textos.set(r, { ...retrato(r), texto });
  return texto;
}

/** Junta a um objeto já em texto os campos que foram feitos à parte. */
function comCampos(resto, campos) {
  const base = JSON.stringify(resto);
  const feitos = campos.filter(([, texto]) => texto !== undefined).map(([k, texto]) => `${JSON.stringify(k)}:${texto}`);
  return feitos.length ? `${base.slice(0, -1)}${base.length > 2 ? ',' : ''}${feitos.join(',')}}` : base;
}

const ehMapa = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const mapaEmTexto = (mapa, f) => (ehMapa(mapa) ? comCampos({}, Object.entries(mapa).map(([k, v]) => [k, f(v)])) : JSON.stringify(mapa));
const listaDeRiscos = (l) => (Array.isArray(l) ? `[${l.map(textoDoRisco).join(',')}]` : JSON.stringify(l));

/** O fichamento em JSON (a ordem das chaves é própria daqui, sempre a mesma). */
export function textoDoFichamento(f) {
  if (!ehMapa(f)) return JSON.stringify(f);
  const { tracosPorPagina, porAnexo, ...resto } = f;
  return comCampos(resto, [['tracosPorPagina', mapaEmTexto(tracosPorPagina, listaDeRiscos)], ['porAnexo', mapaEmTexto(porAnexo, textoDoFichamento)]]);
}

export function textoDaObra(a) {
  if (!ehMapa(a)) return JSON.stringify(a);
  const { fichamento, ...resto } = a;
  return comCampos(resto, [['fichamento', textoDoFichamento(fichamento)]]);
}

/** Cópia que a tela pode alterar sem mexer no original (os pontos, que ninguém altera, são os mesmos). */
export function copiarObra(v) {
  if (Array.isArray(v)) return v.map(copiarObra);
  if (!v || typeof v !== 'object') return v;
  if (ehRisco(v)) {
    const novo = { ...v, pontos: v.pontos.slice() };
    const g = textos.get(v);
    if (g && g.texto === textoDoRisco(v)) textos.set(novo, { ...retrato(novo), texto: g.texto });
    return novo;
  }
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copiarObra(x)]));
}
