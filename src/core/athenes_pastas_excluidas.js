// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Registro das pastas excluídas e das que voltaram, por conta. Vai para o servidor com o índice do perfil: sem ele, a pasta
 * excluída aqui voltaria de lá, e a devolvida sairia de novo. Só depende da conta, para qualquer módulo poder usá-lo.
 */
import { lerConta, gravarConta } from './athenes_conta.js';

const CHAVE_PASTAS_EXCLUIDAS = 'athenes_pastas_excluidas';
const CHAVE_PASTAS_DEVOLVIDAS = 'athenes_pastas_devolvidas';
const lerListaDaConta = (chave) => { try { const v = JSON.parse(lerConta(chave) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
export const lerPastasExcluidas = () => lerListaDaConta(CHAVE_PASTAS_EXCLUIDAS);
const lerPastasDevolvidas = () => lerListaDaConta(CHAVE_PASTAS_DEVOLVIDAS);
export const gravarPastasExcluidas = (lista) => gravarConta(CHAVE_PASTAS_EXCLUIDAS, JSON.stringify(lista));

/** { idDaPasta: quando } das pastas excluídas neste computador (vai para o servidor, para valer em todos). */
export const pastasExcluidasRegistradas = () => Object.fromEntries(lerPastasExcluidas().filter(x => x && x.id).map(x => [x.id, x.em || new Date().toISOString()]));

/** { idDaPasta: quando } das pastas excluídas que voltaram, com o Ctrl+Z ou religadas (o servidor precisa saber, senão as tira de novo). */
export const pastasDevolvidasRegistradas = () => Object.fromEntries(lerPastasDevolvidas().filter(x => x?.id && x.em).map(x => [x.id, x.em]));

/** Registra a exclusão de pastas (a do Drive vai para a lixeira quando estiver vazia; pastas compartilhadas têm lixeira: true e não tocam no Drive). */
export function registrarPastasExcluidas(pastas) {
  const lista = lerPastasExcluidas();
  for (const p of pastas || []) {
    if (!p) continue;
    if (!lista.some(x => (p.id && x.id === p.id) || (p.driveId && x.driveId && x.driveId === p.driveId))) {
      const lixeiraVal = p.lixeira !== undefined ? Boolean(p.lixeira) : !p.driveId;
      lista.push({ id: p.id || '', driveId: p.driveId || '', nome: p.nome || '', lixeira: lixeiraVal, em: new Date().toISOString() });
    }
  }
  gravarPastasExcluidas(lista.slice(-300));
  const ids = new Set((pastas || []).map(p => p?.id)), devolvidas = lerPastasDevolvidas();
  if (devolvidas.some(x => ids.has(x?.id))) gravarConta(CHAVE_PASTAS_DEVOLVIDAS, JSON.stringify(devolvidas.filter(x => !ids.has(x?.id))));
}

/**
 * Desfaz a exclusão destas pastas (e das subpastas), aqui e, na próxima sincronização, no servidor. A que já tinha ido para a lixeira do
 * Drive perde o `driveId`, no próprio objeto recebido: ganha outra pasta no Drive, em vez de receber arquivos dentro da lixeira.
 * A compartilhada fica com o dela (e as subpastas também): é a pasta de outra pessoa e nunca foi para a lixeira.
 */
export function devolverPastasExcluidas(pastas) {
  const excluidas = lerPastasExcluidas(), ids = new Set(), em = new Date().toISOString();
  const visitar = (lista, dentroDeCompartilhada = false) => { for (const p of lista || []) {
    const compartilhada = dentroDeCompartilhada || p.origem === 'compartilhada';
    ids.add(p.id);
    if (!compartilhada && p.driveId && excluidas.some(x => x?.lixeira && x.driveId === p.driveId)) delete p.driveId;
    visitar(p.subpastas, compartilhada);
  } };
  visitar(pastas);
  if (!ids.size) return;
  esquecerPastasExcluidas(ids);
  const devolvidas = lerPastasDevolvidas().filter(x => !ids.has(x?.id));
  gravarConta(CHAVE_PASTAS_DEVOLVIDAS, JSON.stringify([...devolvidas, ...[...ids].map(id => ({ id, em }))].slice(-300)));
}

/** Tira da lista daqui as exclusões que deixaram de valer (desfeitas aqui ou em outro computador). */
export function esquecerPastasExcluidas(ids) {
  const anuladas = new Set(ids), lista = lerPastasExcluidas();
  const ficam = lista.filter(x => !anuladas.has(x?.id));
  if (ficam.length !== lista.length) gravarPastasExcluidas(ficam);
}

/** Remove uma pasta da lista de excluídas (ex: ao revincular uma pasta compartilhada previamente removida). */
export function removerPastaExcluida(idOuDriveId) {
  if (!idOuDriveId) return;
  const lista = lerPastasExcluidas();
  const filtrada = lista.filter(x => x && x.id !== idOuDriveId && x.driveId !== idOuDriveId);
  if (filtrada.length !== lista.length) gravarPastasExcluidas(filtrada);
}
