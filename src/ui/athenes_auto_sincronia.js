// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — sincronização automática com o servidor e o Google Drive.
 *
 * Sem precisar clicar em "Sincronizar": traz o que mudou em outros computadores
 *  - a cada poucos minutos, enquanto a janela está visível e há internet;
 *  - ao voltar para a janela (foco / aba visível), ao reconectar a internet e logo depois de conectar o Drive.
 * O envio do que muda aqui já é automático (ao salvar). Nunca abre a janela do Google: sem token válido,
 * só pausa e mostra "Reconectar Drive" (como antes). Só roda com o painel de documentos na tela,
 * para nunca trocar por baixo o documento aberto no editor.
 */

export const INTERVALO_AUTO_SINC_MS = 4 * 60 * 1000;
export const INTERVALO_MINIMO_MS = 60 * 1000;

/**
 * Decide se é hora de sincronizar. Puro, para testar.
 * @param {{visivel:boolean, online:boolean, conectado:boolean, emCurso:boolean, agora:number, ultima:number, forcar?:boolean}} s
 */
export function deveSincronizarAgora({ visivel, online, conectado, emCurso, agora, ultima, forcar = false }) {
  if (!visivel || !online || !conectado || emCurso) return false;
  return agora - (ultima || 0) >= (forcar ? 5000 : INTERVALO_MINIMO_MS);
}

let ativo = null; // só um agendador por janela (o painel é recriado a cada navegação)

/** Liga a sincronização automática para este painel; desliga a do painel anterior. Devolve a função que desliga. */
export function iniciarAutoSincronia(view, { win = globalThis.window, doc = globalThis.document, intervaloMs = INTERVALO_AUTO_SINC_MS } = {}) {
  ativo?.();
  if (!win || !doc || !view) return () => {};
  let ultima = Date.now(); // a sincronização de abertura já é feita pelo painel
  const tentar = (forcar = false) => {
    if (!view.container?.isConnected) return; // editor aberto ou painel trocado: espera voltar
    const ok = deveSincronizarAgora({
      visivel: doc.visibilityState !== 'hidden',
      online: win.navigator?.onLine !== false,
      conectado: true,
      emCurso: !!view._sincEmCurso,
      agora: Date.now(),
      ultima,
      forcar
    });
    if (!ok) return;
    ultima = Date.now();
    Promise.resolve(view.sincronizarComSupabase?.(true)).catch(e => console.warn('[Athenes] Sincronização automática:', e?.message || e));
  };
  const aoVoltar = () => { if (doc.visibilityState === 'visible') tentar(); };
  const aoFocar = () => tentar();
  const aoReconectar = () => tentar(true);
  const timer = win.setInterval(() => tentar(), intervaloMs);
  win.addEventListener('focus', aoFocar);
  win.addEventListener('online', aoReconectar);
  win.addEventListener('athenes:drive-conectado', aoReconectar);
  doc.addEventListener('visibilitychange', aoVoltar);
  const parar = () => {
    win.clearInterval(timer);
    win.removeEventListener('focus', aoFocar);
    win.removeEventListener('online', aoReconectar);
    win.removeEventListener('athenes:drive-conectado', aoReconectar);
    doc.removeEventListener('visibilitychange', aoVoltar);
    if (ativo === parar) ativo = null;
  };
  ativo = parar;
  return parar;
}
