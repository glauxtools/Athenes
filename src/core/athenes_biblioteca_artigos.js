// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Biblioteca de artigos (leitura, fichamentos, notas, destaques) com o servidor como fonte da verdade.
 *
 * Antes ficava só no navegador de cada computador. Agora vive na MEMÓRIA da sessão e é sincronizada com o servidor; os PDFs
 * ficam no Google Drive. Detalhes da sincronização em `athenes_lista_sincronizada.js`.
 */
import { criarListaSincronizada, mesclarLista } from './athenes_lista_sincronizada.js';
import { remapearPastasDosArtigos } from './athenes_zotero_pastas.js';

export const CHAVE_BIBLIOTECA = 'biblioteca_artigos';

const lista = criarListaSincronizada({
  chave: CHAVE_BIBLIOTECA,
  legados: ['athenes_estudo_artigos_v1', 'athenes_artigos_estudo', 'athenes_estudo_artigos'],
  efemeros: ['pdfBlobUrl']
});

/**
 * Junta a biblioteca do servidor com a local ({ artigos[], excluidos{} }). `recolher(artigos)` tira as obras das pastas que já não
 * existem e diz se mexeu em alguma: roda aqui dentro para valer sobre o que está no servidor agora.
 */
export function mesclarBiblioteca(servidor, local, mapaPastas = {}, recolher = null) {
  const r = mesclarLista(servidor && { itens: servidor.artigos, excluidos: servidor.excluidos }, { itens: local.artigos, excluidos: local.excluidos });
  const artigos = Object.keys(mapaPastas).length || recolher ? r.valor.itens.map(artigo => ({ ...artigo })) : r.valor.itens;
  const remapeou = remapearPastasDosArtigos(artigos, mapaPastas);
  const recolheu = Boolean(recolher?.(artigos));
  return { valor: { artigos, excluidos: r.valor.excluidos }, mudouServidor: r.mudouServidor || remapeou || recolheu };
}

/** Registra como reconhecer os artigos de exemplo antigos (fictícios) para não os enviar ao servidor como se fossem reais. */
export const definirFiltroDeExemplos = (fn) => lista.definirFiltroLegado(fn);
export const obterArtigos = () => lista.obter();
const ouvintesLocais=new Set();let avisoLocalAgendado=false;
/** `opcoes` = { so, esperaMs }: ver `definir` em athenes_lista_sincronizada.js. */
export const definirArtigos = (l, opcoes) => {
  const result=lista.definir(l,opcoes);
  if(Array.isArray(l)&&!avisoLocalAgendado){avisoLocalAgendado=true;queueMicrotask(()=>{avisoLocalAgendado=false;for(const callback of ouvintesLocais){try{callback(lista.obter());}catch(error){console.warn('[Athenes] Atualização local da biblioteca:',error);}}});}
  return result;
};
/** Junta à biblioteca a cópia guardada pela aba, pela data da última edição. Devolve null se a obra foi excluída depois dela. */
export const juntarCopia = (artigo) => lista.juntarCopia(artigo);
/** Separate from remote UI refreshes: local typing must not rebuild the study screen. */
export const aoEditarBiblioteca = callback => {ouvintesLocais.add(callback);return ()=>ouvintesLocais.delete(callback);};
export const aoMudarBiblioteca = (cb) => lista.aoMudar(cb);
export function sincronizarBiblioteca({ mapaPastas, recolher = null, ...opcoes } = {}) {
  if (!Object.keys(mapaPastas || {}).length && !recolher) return lista.sincronizar(opcoes);
  return lista.sincronizar({ ...opcoes, mesclar(servidor, local) {
    const r = mesclarBiblioteca(servidor && { artigos: servidor.itens || servidor.artigos, excluidos: servidor.excluidos },
      { artigos: local.itens, excluidos: local.excluidos }, mapaPastas, recolher);
    return { valor: { itens: r.valor.artigos, excluidos: r.valor.excluidos }, mudouServidor: r.mudouServidor };
  } });
}
export const legadoDaBibliotecaPendente = () => lista.legadoPendente();
export const adiarEnvio = (esperaMs) => lista.adiarEnvio(esperaMs);
export const temEnvioPendente = () => lista.temEnvioPendente();
export const reiniciar = () => lista.reiniciar();
