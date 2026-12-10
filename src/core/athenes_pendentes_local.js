// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Cópia de segurança das alterações AINDA NÃO ENVIADAS (IndexedDB deste aparelho).
 *
 * O Athenes não guarda documentos no navegador: eles vivem no servidor (e no Drive). Mas sem internet, ou se o envio
 * falhar e a aba fechar, a última parte editada se perderia. Aqui fica só o que ainda não chegou ao servidor; assim que
 * chega, o registro é apagado. Ao entrar de novo, o que sobrou é reenviado (ou guardado como cópia, se houve conflito).
 */
const BANCO = 'athenes_pendentes';
const LOJA = 'docs';
let promessaBanco = null;

function abrirBanco() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (!promessaBanco) {
    promessaBanco = new Promise((resolve) => {
      try {
        const req = indexedDB.open(BANCO, 1);
        req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(LOJA)) req.result.createObjectStore(LOJA, { keyPath: 'chave' }); };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch (_) { resolve(null); }
    });
  }
  return promessaBanco;
}

async function operar(modo, fn) {
  const db = await abrirBanco();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(LOJA, modo);
      const req = fn(tx.objectStore(LOJA));
      tx.oncomplete = () => resolve(req?.result ?? null);
      tx.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    } catch (_) { resolve(null); }
  });
}

const chave = (conta, id) => `${conta || ''}|${id}`;

/** Guarda (substitui) a cópia pendente deste documento. */
export async function guardarPendente(conta, doc) {
  if (!doc?.id) return;
  let copia;
  try { copia = JSON.parse(JSON.stringify(doc)); } catch (_) { return; }
  await operar('readwrite', loja => loja.put({ chave: chave(conta, doc.id), conta: conta || '', id: String(doc.id), em: Date.now(), doc: copia }));
}

/** Apaga a cópia pendente se o que foi enviado cobre a alteração guardada (data de alteração ≤ a enviada). */
export async function removerPendente(conta, id, dataEnviada = null) {
  const k = chave(conta, id);
  const rec = await operar('readonly', loja => loja.get(k));
  if (!rec) return;
  if (dataEnviada && String(rec.doc?.dataModificacao || '') > String(dataEnviada)) return; // houve edição depois do envio
  await operar('readwrite', loja => loja.delete(k));
}

/** Registros pendentes da conta: [{ id, em, doc }]. */
export async function listarPendentes(conta) {
  const todos = await operar('readonly', loja => loja.getAll());
  return (todos || []).filter(r => r.conta === (conta || ''));
}
