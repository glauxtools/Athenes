// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Comentários presos a um trecho do texto (como no Google Docs).
 *
 * O trecho comentado fica marcado no HTML do bloco como `<span class="ath-coment-mark" data-comentario-id="…">`.
 * A conversa (autor, data, texto, respostas, resolvido) fica em `documento.comentarios`.
 * A marca é só do editor: não tem visual no PDF/DOCX (span sem estilo).
 * Excluir não apaga o registro de vez: vira `excluido: true`, para que a junção com a cópia de outro colaborador
 * não ressuscite o comentário.
 */

export const CLASSE_MARCA_COMENTARIO = 'ath-coment-mark';
export const SEL_MARCA_COMENTARIO = `span.${CLASSE_MARCA_COMENTARIO}`;

const limparId = (id) => String(id || '').replace(/[^\w-]/g, '').slice(0, 64);
const corValida = (c) => (/^#[0-9a-f]{3,8}$/i.test(c || '') ? c : '#F59E0B');
const novoId = (prefixo) => `${prefixo}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

export function garantirComentarios(doc) {
  if (!doc) return [];
  if (!Array.isArray(doc.comentarios)) doc.comentarios = [];
  return doc.comentarios;
}

/** Comentários que ainda aparecem (não resolvidos nem excluídos), na ordem em que foram feitos. */
export function comentariosAbertos(doc) {
  return garantirComentarios(doc).filter(c => c && !c.resolvido && !c.excluido);
}

export function buscarComentario(doc, id) {
  return garantirComentarios(doc).find(c => c?.id === id) || null;
}

export function gerarIdComentario() {
  return novoId('com');
}

function autoria({ autor, autorId, corAutor }) {
  return {
    autor: String(autor || 'Colaborador').slice(0, 120),
    autorId: String(autorId || '').slice(0, 120),
    corAutor: corValida(corAutor)
  };
}

export function criarComentario(doc, { id, blocoId, trecho = '', texto = '', autor, autorId, corAutor } = {}) {
  const item = {
    id: limparId(id) || gerarIdComentario(),
    blocoId: blocoId || null,
    trecho: String(trecho || '').replace(/\u00AD/g, '').replace(/\s+/g, ' ').trim().slice(0, 500),
    texto: String(texto || '').trim(),
    ...autoria({ autor, autorId, corAutor }),
    criadoEm: new Date().toISOString(),
    respostas: [],
    resolvido: false
  };
  garantirComentarios(doc).push(item);
  return item;
}

export function responderComentario(doc, id, { texto = '', autor, autorId, corAutor } = {}) {
  const c = buscarComentario(doc, id);
  const t = String(texto || '').trim();
  if (!c || !t) return null;
  if (!Array.isArray(c.respostas)) c.respostas = [];
  const resp = { id: novoId('resp'), texto: t, ...autoria({ autor, autorId, corAutor }), criadoEm: new Date().toISOString() };
  c.respostas.push(resp);
  return resp;
}

/** Tira a marca de um comentário do HTML, mantendo o texto. Funciona com marcas aninhadas. */
export function removerMarcaComentarioDoHtml(html, id) {
  if (typeof html !== 'string' || !html.includes(CLASSE_MARCA_COMENTARIO)) return html;
  const alvo = limparId(id);
  const pilha = [];
  return html.replace(/<span\b[^>]*>|<\/span>/gi, (m) => {
    if (m[1] === '/') return pilha.pop() ? '' : m;
    const ehAlvo = new RegExp(`\\b${CLASSE_MARCA_COMENTARIO}\\b`, 'i').test(m)
      && new RegExp(`data-comentario-id\\s*=\\s*["']${alvo}["']`, 'i').test(m);
    pilha.push(ehAlvo);
    return ehAlvo ? '' : m;
  });
}

function blocosDoDocumento(doc) {
  const lista = [];
  const visitar = (blocos) => (blocos || []).forEach(b => {
    if (!b) return;
    lista.push(b);
    if (Array.isArray(b.blocos)) visitar(b.blocos);
  });
  (doc?.secoes || []).forEach(s => visitar(s.blocos));
  return lista;
}

/** Tira todas as marcas de comentário do HTML (exportação: comentário não vai para o PDF/DOCX). */
export function removerTodasMarcasComentario(html) {
  if (typeof html !== 'string' || !html.includes(CLASSE_MARCA_COMENTARIO)) return html;
  const pilha = [];
  return html.replace(/<span\b[^>]*>|<\/span>/gi, (m) => {
    if (m[1] === '/') return pilha.pop() ? '' : m;
    const ehMarca = new RegExp(`\\b${CLASSE_MARCA_COMENTARIO}\\b`, 'i').test(m);
    pilha.push(ehMarca);
    return ehMarca ? '' : m;
  });
}

/** Tira a marca do texto de todos os blocos. Devolve os blocos alterados. */
export function removerMarcasDoDocumento(doc, id) {
  const alterados = [];
  blocosDoDocumento(doc).forEach(b => {
    if (typeof b.texto !== 'string') return;
    const novo = removerMarcaComentarioDoHtml(b.texto, id);
    if (novo !== b.texto) { b.texto = novo; alterados.push(b); }
  });
  return alterados;
}

export function resolverComentario(doc, id, quem = {}) {
  const c = buscarComentario(doc, id);
  if (!c) return [];
  c.resolvido = true;
  c.resolvidoEm = new Date().toISOString();
  c.resolvidoPor = String(quem.autor || '').slice(0, 120);
  return removerMarcasDoDocumento(doc, id);
}

export function excluirComentario(doc, id) {
  const c = buscarComentario(doc, id);
  if (!c) return [];
  c.excluido = true;
  c.texto = '';
  c.respostas = [];
  return removerMarcasDoDocumento(doc, id);
}

/** Junta a lista local com a que chegou de outro colaborador: une respostas; resolvido/excluído em qualquer lado vale. */
export function mesclarComentarios(locais, remotos) {
  if (!Array.isArray(remotos)) return Array.isArray(locais) ? locais : [];
  const mapa = new Map();
  (Array.isArray(locais) ? locais : []).forEach(c => c?.id && mapa.set(c.id, { ...c, respostas: [...(c.respostas || [])] }));
  remotos.forEach(r => {
    if (!r?.id) return;
    const l = mapa.get(r.id);
    if (!l) { mapa.set(r.id, { ...r, respostas: [...(r.respostas || [])] }); return; }
    const ids = new Set(l.respostas.map(x => x.id));
    (r.respostas || []).forEach(x => { if (x?.id && !ids.has(x.id)) { l.respostas.push(x); ids.add(x.id); } });
    l.respostas.sort((a, b) => String(a.criadoEm).localeCompare(String(b.criadoEm)));
    if (!l.texto && r.texto && !r.excluido) l.texto = r.texto;
    if (r.resolvido && !l.resolvido) Object.assign(l, { resolvido: true, resolvidoEm: r.resolvidoEm, resolvidoPor: r.resolvidoPor });
    if (r.excluido) Object.assign(l, { excluido: true, texto: '', respostas: [] });
  });
  return [...mapa.values()].sort((a, b) => String(a.criadoEm).localeCompare(String(b.criadoEm)));
}
