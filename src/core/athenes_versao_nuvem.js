// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Qual é a versão mais nova de um documento? O conteúdo fica em dois lugares (Google Drive e nuvem protegida);
 * se um deles ficou para trás (Drive com sessão vencida num computador, por exemplo), abrir só de um lado mostrava a
 * versão velha em outro computador. O servidor é a fonte da verdade (ele confere a versão a cada gravação); o Drive é a
 * cópia reserva e só é usado quando o servidor não tem o documento (ou está fora do ar).
 */
import { obterTokenDrive, baixarDocumentoDoDrive } from './athenes_drive_sync.js';
import { carregarDocumentoDoSupabase, nuvemAutenticada } from './athenes_colaboracao.js';

const data = (d) => String(d?.dataModificacao || '');

/** Escolhe a cópia a abrir: a do servidor sempre que existir; o Drive só na falta dela. Função pura. */
export function escolherVersaoMaisNova({ drive = null, nuvem = null } = {}) {
  if (nuvem) return { doc: nuvem, origem: 'nuvem' };
  if (drive) return { doc: drive, origem: 'drive' };
  return null;
}

/** A cópia `a` é mais nova que `b` (data de alteração, já no relógio do servidor)? */
export const maisNovo = (a, b) => data(a) > data(b);

/**
 * Baixa do Drive e da nuvem ao mesmo tempo e devolve a cópia mais nova, já com os vínculos de Drive/pasta do índice.
 * Quando a nuvem vence, o Drive está desatualizado: `driveSincronizadoEm` fica vazio para o envio automático corrigi-lo.
 * Lança erro só se nenhum dos lados entregou o documento.
 */
export async function baixarVersaoMaisNova(doc, deps = {}) {
  const { obterToken = obterTokenDrive, baixarDrive = baixarDocumentoDoDrive, baixarNuvem = carregarDocumentoDoSupabase, temNuvem = nuvemAutenticada } = deps;
  const usarDrive = Boolean(doc?.driveFileId);
  const usarNuvem = Boolean(doc?.id) && !String(doc.id).startsWith('drive_') && temNuvem();
  const [rDrive, rNuvem] = await Promise.allSettled([
    usarDrive ? (async () => { const t = await obterToken(); if (!t) throw new Error('A sessão do Google Drive expirou. Reconecte o Drive.'); return baixarDrive(doc, t); })() : Promise.resolve(null),
    usarNuvem ? baixarNuvem(doc.id) : Promise.resolve(null)
  ]);
  const drive = rDrive.status === 'fulfilled' ? rDrive.value : null;
  const nuvem = rNuvem.status === 'fulfilled' && rNuvem.value ? { ...rNuvem.value, salvoNuvem: true, precisaCarregarConteudo: false, origemDrive: false } : null;
  const escolha = escolherVersaoMaisNova({ drive, nuvem });
  if (!escolha) {
    const erro = [rDrive, rNuvem].find(r => r.status === 'rejected');
    if (erro) throw erro.reason;
    return null;
  }
  const r = escolha.doc;
  if (doc.driveFileId && !r.driveFileId) r.driveFileId = doc.driveFileId;
  if (doc.driveFolderId && !r.driveFolderId) r.driveFolderId = doc.driveFolderId;
  if (doc.pastaId && !r.pastaId) r.pastaId = doc.pastaId;
  if (escolha.origem === 'nuvem' && r.driveFileId && drive && maisNovo(r, drive)) r.driveSincronizadoEm = ''; // o Drive ficou para trás: reenviar
  if (escolha.origem === 'drive' && nuvem) r.salvoNuvem = true;
  return r;
}
