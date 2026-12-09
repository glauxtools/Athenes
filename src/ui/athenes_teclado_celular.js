/**
 * Celular: enquanto se escreve na folha, a faixa de inserir blocos sai da barra de ferramentas e fica presa logo
 * acima do teclado (como no Google Docs). A altura do teclado vem do visualViewport; sem ele, a faixa fica no rodapé.
 * Ao sair do texto (ou tocar no ✓), a faixa volta para a barra.
 */
const LARGURA_CELULAR = '(max-width: 640px)';

export function ligarBarraDoTeclado(root) {
  const editor = root?.querySelector?.('.rm-editor') || root;
  const palco = root?.querySelector?.('#rmPrevPalco');
  const faixa = root?.querySelector?.('#athBarraRolagem');
  if (!editor || !palco || !faixa || typeof window === 'undefined') return () => {};
  const vv = window.visualViewport;
  const mq = window.matchMedia?.(LARGURA_CELULAR);
  let ativo = false;
  let tSair = 0;

  const escrevendo = () => {
    const el = document.activeElement;
    return !!(el && palco.contains(el) && (el.isContentEditable || /^(INPUT|TEXTAREA)$/.test(el.tagName)));
  };

  const posicionar = () => {
    if (!ativo) return;
    // parte da janela de layout que o teclado cobre
    const coberto = vv ? Math.max(0, window.innerHeight - (vv.height + vv.offsetTop)) : 0;
    editor.style.setProperty('--ath-teclado', `${Math.round(coberto)}px`);
  };

  const atualizar = () => {
    const deve = !!(mq?.matches && escrevendo());
    if (deve === ativo) { posicionar(); return; }
    ativo = deve;
    editor.classList.toggle('ath-barra-no-teclado', ativo);
    if (ativo) posicionar(); else editor.style.removeProperty('--ath-teclado');
  };

  const aoEntrar = () => { clearTimeout(tSair); atualizar(); };
  // o foco pode passar de um bloco para outro: espera um instante antes de devolver a faixa à barra
  const aoSair = () => { clearTimeout(tSair); tSair = setTimeout(atualizar, 180); };
  // tocar na faixa não tira o foco do texto (o teclado continua aberto); arrastar para rolar continua funcionando
  const naoRoubarFoco = (e) => { if (ativo && e.target.closest('button')) e.preventDefault(); };
  const concluir = (e) => {
    // Citar / Dividir: as mesmas ações da pílula que flutua sobre o cursor (no celular ela some e vem para cá)
    const acao = e.target.closest('.ath-teclado-acao');
    if (acao) {
      e.preventDefault();
      e.stopPropagation();
      document.querySelector(acao.dataset.pill)?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      return;
    }
    if (!e.target.closest('.ath-teclado-ok')) return;
    e.preventDefault();
    e.stopPropagation();
    document.activeElement?.blur?.();
    window.getSelection?.()?.removeAllRanges?.();
    clearTimeout(tSair);
    atualizar();
  };

  palco.addEventListener('focusin', aoEntrar);
  palco.addEventListener('focusout', aoSair);
  faixa.addEventListener('mousedown', naoRoubarFoco);
  faixa.addEventListener('click', concluir, true);
  vv?.addEventListener('resize', posicionar);
  vv?.addEventListener('scroll', posicionar);
  mq?.addEventListener?.('change', atualizar);
  atualizar();

  return () => {
    clearTimeout(tSair);
    palco.removeEventListener('focusin', aoEntrar);
    palco.removeEventListener('focusout', aoSair);
    faixa.removeEventListener('mousedown', naoRoubarFoco);
    faixa.removeEventListener('click', concluir, true);
    vv?.removeEventListener('resize', posicionar);
    vv?.removeEventListener('scroll', posicionar);
    mq?.removeEventListener?.('change', atualizar);
    editor.classList.remove('ath-barra-no-teclado');
    editor.style.removeProperty('--ath-teclado');
  };
}
