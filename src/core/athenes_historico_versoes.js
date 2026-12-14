// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Histórico de Versões (snapshots automáticos e manuais por documento).
 * Armazena até 30 pontos de restauração por documento no IndexedDB (com fallback em memória),
 * permitindo visualizar o que mudou entre versões e restaurar qualquer versão anterior com segurança.
 */
import { agoraISO } from './athenes_relogio.js';

const NOME_BD = 'athenes_historico_versoes_v1';
const NOME_STORE = 'versoes';
export const MAX_VERSOES_POR_DOC = 30;
export const INTERVALO_AUTO_MS = 2 * 60 * 1000;

const memoria = new Map();
let promessaBd = null;

function chaveDoc(conta, docId) {
  return `${String(conta || 'local')}::${String(docId || '')}`;
}

function textoLimpo(html) {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\u00AD/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function contarPalavrasDoc(doc) {
  let total = 0;
  for (const sec of (doc?.secoes || [])) {
    for (const b of (sec?.blocos || [])) {
      const t = textoLimpo(b?.texto || b?.titulo || '');
      if (t) total += t.split(/\s+/).filter(Boolean).length;
    }
  }
  return total;
}

export function assinaturaTextoDoc(doc) {
  const partes = [String(doc?.titulo || '')];
  for (const sec of (doc?.secoes || [])) {
    partes.push(`#S:${sec?.id || ''}:${sec?.nome || ''}`);
    for (const b of (sec?.blocos || [])) {
      partes.push(`${b?.id || ''}:${b?.tipo || ''}:${textoLimpo(b?.texto || b?.titulo || '')}`);
    }
  }
  const str = partes.join('\n');
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${str.length}:${(h >>> 0).toString(36)}`;
}

function clonarSemPaginas(doc) {
  const copia = JSON.parse(JSON.stringify(doc));
  delete copia.paginas;
  return copia;
}

function abrirBd() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (promessaBd) return promessaBd;
  promessaBd = new Promise((resolve) => {
    try {
      const req = indexedDB.open(NOME_BD, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(NOME_STORE)) {
          db.createObjectStore(NOME_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch (_) {
      resolve(null);
    }
  });
  return promessaBd;
}

async function lerListaBruta(chave) {
  const db = await abrirBd();
  if (!db) return memoria.get(chave) || [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(NOME_STORE, 'readonly');
      const req = tx.objectStore(NOME_STORE).get(chave);
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : (memoria.get(chave) || []));
      req.onerror = () => resolve(memoria.get(chave) || []);
    } catch (_) {
      resolve(memoria.get(chave) || []);
    }
  });
}

async function gravarListaBruta(chave, lista) {
  memoria.set(chave, lista);
  const db = await abrirBd();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(NOME_STORE, 'readwrite');
      tx.objectStore(NOME_STORE).put(lista, chave);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch (_) {
      resolve();
    }
  });
}

/** Lista versões salvas do documento (mais recente primeiro). */
export async function listarVersoesDocumento(conta, docId) {
  if (!docId) return [];
  const lista = await lerListaBruta(chaveDoc(conta, docId));
  return [...lista].sort((a, b) => (b.salvoEmMs || 0) - (a.salvoEmMs || 0));
}

/**
 * Registra um ponto de restauração do documento.
 * No modo automático (`forcar: false`), respeita `INTERVALO_AUTO_MS` e ignora se o conteúdo não mudou.
 */
export async function registrarVersaoDocumento(conta, doc, { origem = 'automatico', rotulo = '', forcar = false, agora = Date.now() } = {}) {
  if (!doc || !doc.id || !Array.isArray(doc.secoes)) return null;
  const chave = chaveDoc(conta, doc.id);
  const lista = await lerListaBruta(chave);
  const assinatura = assinaturaTextoDoc(doc);
  const ultima = lista[0];

  if (!forcar && ultima) {
    if (ultima.assinatura === assinatura) return null;
    if ((agora - (ultima.salvoEmMs || 0)) < INTERVALO_AUTO_MS) return null;
  }

  const palavras = contarPalavrasDoc(doc);
  const totalBlocos = (doc.secoes || []).reduce((acc, s) => acc + (s?.blocos?.length || 0), 0);
  const entrada = {
    id: `ver_${agora.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    docId: String(doc.id),
    salvoEm: new Date(agora).toISOString(),
    salvoEmMs: agora,
    origem,
    rotulo: String(rotulo || '').trim(),
    palavras,
    blocos: totalBlocos,
    assinatura,
    conteudo: clonarSemPaginas(doc)
  };

  const novaLista = [entrada, ...lista].slice(0, MAX_VERSOES_POR_DOC);
  await gravarListaBruta(chave, novaLista);
  return entrada;
}

/** Compara dois documentos (antigo -> novo) e resume os blocos adicionados, removidos e alterados. */
export function resumirDiferencaVersoes(docAntigo, docNovo) {
  const extrair = (doc) => {
    const mapa = new Map();
    for (const sec of (doc?.secoes || [])) {
      const nomeSec = String(sec?.nome || 'Seção');
      for (const b of (sec?.blocos || [])) {
        if (!b?.id || b.tipo === 'quebra_pagina') continue;
        mapa.set(String(b.id), { secao: nomeSec, tipo: b.tipo, texto: textoLimpo(b.texto || b.titulo || '') });
      }
    }
    return mapa;
  };
  const mAnt = extrair(docAntigo);
  const mNov = extrair(docNovo);
  const detalhes = [];
  let adicionados = 0;
  let removidos = 0;
  let alterados = 0;

  for (const [id, nov] of mNov.entries()) {
    const ant = mAnt.get(id);
    if (!ant) {
      adicionados++;
      detalhes.push({ tipo: 'adicionado', secao: nov.secao, antes: '', depois: nov.texto.slice(0, 220) });
    } else if (ant.texto !== nov.texto) {
      alterados++;
      detalhes.push({ tipo: 'alterado', secao: nov.secao, antes: ant.texto.slice(0, 220), depois: nov.texto.slice(0, 220) });
    }
  }
  for (const [id, ant] of mAnt.entries()) {
    if (!mNov.has(id)) {
      removidos++;
      detalhes.push({ tipo: 'removido', secao: ant.secao, antes: ant.texto.slice(0, 220), depois: '' });
    }
  }
  const deltaPalavras = contarPalavrasDoc(docNovo) - contarPalavrasDoc(docAntigo);
  return { adicionados, removidos, alterados, deltaPalavras, detalhes };
}

/** Constrói o documento restaurado preservando metadados locais de sincronia (Drive/nuvem/pasta). */
export function restaurarConteudoDaVersao(docAtual, versao) {
  if (!versao?.conteudo) return null;
  const restaurado = clonarSemPaginas(versao.conteudo);
  const preservar = ['id', 'driveFileId', 'driveFolderId', 'driveSincronizadoEm', 'salvoNuvem', 'versaoServidor', 'pastaId', 'compartilhadoComigo', 'proprietarioExterno', 'permissao', 'proprietario', 'compartilhamento'];
  for (const k of preservar) {
    if (docAtual && docAtual[k] !== undefined) restaurado[k] = docAtual[k];
  }
  restaurado.dataModificacao = agoraISO();
  return restaurado;
}

/** Limpa o cache em memória (uso em testes). */
export function _limparMemoriaHistoricoVersoes() {
  memoria.clear();
}
