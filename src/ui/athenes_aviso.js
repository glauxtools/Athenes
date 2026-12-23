// SPDX-License-Identifier: GPL-3.0-or-later
/** Athenes — Avisos flutuantes e diálogos informativos personalizados (substitui alert() nativo). */
import { escapeHtml } from '../core/athenes_seguranca.js';
import { svgIcone } from './athenes_icones.js';

let ultimo = { msg: '', em: 0 };

const TEMAS_AVISO = {
  erro:    { borda: '#DC2626', iconeBg: 'rgba(220,38,38,0.14)', iconeCor: '#B91C1C', acento: '#B91C1C', svg: '<circle cx="12" cy="12" r="9"/><line x1="12" y1="8" x2="12" y2="12.5"/><circle cx="12" cy="16" r="0.8" fill="currentColor"/>' },
  aviso:   { borda: '#D97706', iconeBg: 'rgba(217,119,6,0.14)', iconeCor: '#B45309', acento: '#B45309', svg: '<path d="M12 3L2.8 19.5h18.4L12 3z"/><line x1="12" y1="9.5" x2="12" y2="14"/><circle cx="12" cy="17" r="0.8" fill="currentColor"/>' },
  sucesso: { borda: '#0F766E', iconeBg: 'rgba(15,118,110,0.13)', iconeCor: '#0F766E', acento: '#0F766E', svg: '<circle cx="12" cy="12" r="9"/><path d="M8.2 12.4l2.5 2.5 5.2-5.4"/>' },
  info:    { borda: '#314F79', iconeBg: 'rgba(49,79,121,0.13)', iconeCor: '#314F79', acento: '#314F79', svg: '<circle cx="12" cy="12" r="9"/><line x1="12" y1="11" x2="12" y2="16"/><circle cx="12" cy="8" r="0.8" fill="currentColor"/>' }
};

function garantirAnimacaoAviso() {
  if (typeof document === 'undefined' || !document.head) return;
  if (typeof document.getElementById === 'function' && document.getElementById('athAvisoAnimStyle')) return;
  if (typeof document.querySelector === 'function' && document.querySelector('#athAvisoAnimStyle')) return;
  const st = document.createElement('style');
  st.id = 'athAvisoAnimStyle';
  st.textContent = '@keyframes athAvisoEntrar{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:translateY(0)}}';
  document.head.appendChild?.(st);
}

/** Com o teclado do celular aberto o aviso sobe junto: --ath-aviso-teclado é a parte da tela que o teclado cobre. */
function acompanharTeclado(host) {
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  if (!vv?.addEventListener) return;
  const medir = () => host.style.setProperty('--ath-aviso-teclado', `${Math.round(Math.max(0, window.innerHeight - (vv.height + vv.offsetTop)))}px`);
  vv.addEventListener('resize', medir);
  vv.addEventListener('scroll', medir);
  medir();
}

const nadaAFechar = () => {};

/**
 * Aviso flutuante, embaixo e ao centro: não cobre abas, busca nem a barra do editor (a altura vem de --ath-aviso-base, no tema).
 * `acao: { rotulo, icone, fn }` põe um botão que resolve; enquanto a promessa de `fn` não termina, ele fica desligado.
 * `ms: 0` é para o que não pode passar batido: fica até a pessoa fechar no X ou até quem chamou usar a função devolvida.
 * Em tela pequena o aviso fixo espera a janela aberta fechar para aparecer (`.ath-aviso-fixo`, no tema).
 * @returns {() => void} fecha o aviso
 */
export function mostrarAviso(msg, { tipo = 'erro', ms = 9000, titulo = '', chips = [], forcar = false, acao = null } = {}) {
  const agora = Date.now();
  const chave = `${titulo}|${msg}`;
  if (!forcar && ultimo.msg === chave && agora - ultimo.em < 15000) return nadaAFechar; // não repete o mesmo aviso em sequência
  ultimo = { msg: chave, em: agora };
  if (typeof document === 'undefined') return nadaAFechar;
  garantirAnimacaoAviso();
  let host = document.querySelector('.ath-avisos');
  if (!host) {
    host = document.createElement('div');
    host.className = 'ath-avisos'; host.setAttribute('role', 'status'); host.setAttribute('aria-live', 'polite');
    host.style.cssText = 'position:fixed;left:50%;bottom:calc(var(--ath-aviso-base,64px) + var(--ath-aviso-teclado,0px) + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:100020;display:flex;flex-direction:column-reverse;gap:8px;align-items:center;width:min(520px,calc(100vw - 24px));pointer-events:none';
    document.body.appendChild(host);
    acompanharTeclado(host);
  }
  const tema = TEMAS_AVISO[tipo] || TEMAS_AVISO.info;
  const el = document.createElement('div');
  el.className = `ath-aviso-card ath-aviso-${tipo}${ms > 0 ? '' : ' ath-aviso-fixo'}`;
  el.style.cssText = [
    'pointer-events:auto',
    'display:flex',
    'align-items:flex-start',
    'gap:12px',
    'width:100%',
    'box-sizing:border-box',
    'padding:13px 14px 13px 15px',
    'border-radius:14px',
    'background:#FFFFFF',
    'color:#1E293B',
    'border:1px solid #E2E8F0',
    `border-left:4px solid ${tema.borda}`,
    'box-shadow:0 14px 36px rgba(15,23,42,.18), 0 2px 8px rgba(15,23,42,.08)',
    'font-family:var(--glx-font,"Nunito",system-ui,sans-serif)',
    'animation:athAvisoEntrar .2s ease-out both'
  ].join(';');

  const chipsHtml = Array.isArray(chips) && chips.length
    ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;">${chips.map(c => {
      const texto = typeof c === 'string' ? c : (c?.texto || '');
      const destaque = typeof c === 'object' && c?.destaque;
      return `<span class="ath-aviso-chip${destaque ? ' destaque' : ''}" style="display:inline-flex;align-items:center;padding:2px 9px;border-radius:999px;font-size:11.5px;font-weight:700;background:${destaque ? tema.iconeBg : '#F1F5F9'};color:${destaque ? tema.acento : '#334155'};">${escapeHtml(texto)}</span>`;
    }).join('')}</div>`
    : '';

  el.innerHTML = `
    <span aria-hidden="true" style="flex:none;width:30px;height:30px;border-radius:9px;display:inline-flex;align-items:center;justify-content:center;background:${tema.iconeBg};color:${tema.iconeCor};margin-top:1px;">
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">${tema.svg}</svg>
    </span>
    <div class="ath-aviso-corpo" style="flex:1;min-width:0;">
      <div class="ath-aviso-texto">
      ${titulo ? `<div style="font-size:13.5px;font-weight:800;color:#0F172A;line-height:1.3;margin-bottom:2px;">${escapeHtml(titulo)}</div>` : ''}
      ${msg ? `<div style="font-size:12.5px;font-weight:${titulo ? '500' : '600'};color:${titulo ? '#475569' : '#1E293B'};line-height:1.45;">${escapeHtml(msg)}</div>` : ''}
      ${chipsHtml}
      </div>
      ${acao?.rotulo ? `<button type="button" class="ath-btn ath-btn-primary ath-btn-sm ath-aviso-acao">${acao.icone ? svgIcone(acao.icone, 16) : ''}<span>${escapeHtml(acao.rotulo)}</span></button>` : ''}
    </div>
    <button type="button" class="ath-aviso-fechar" aria-label="Fechar aviso" title="Fechar">${svgIcone('fechar', 16)}</button>
  `;

  const fechar = () => {
    if (!el.isConnected) return;
    el.style.transition = 'opacity .16s ease, transform .16s ease';
    el.style.opacity = '0';
    el.style.transform = 'translateY(6px)';
    setTimeout(() => el.remove(), 170);
  };
  el.querySelector?.('.ath-aviso-fechar')?.addEventListener?.('click', (ev) => { ev.stopPropagation(); fechar(); });
  el.querySelector?.('.ath-aviso-acao')?.addEventListener?.('click', async (ev) => {
    ev.stopPropagation();
    const btn = ev.currentTarget;
    if (ms > 0) fechar(); // o que fica até resolver só sai quando quem chamou confirmar
    btn.disabled = true;
    try { await acao.fn?.(); } finally { btn.disabled = false; }
  });
  if (ms > 0) {
    el.addEventListener?.('click', fechar);
    setTimeout(fechar, ms);
  }
  host.appendChild(el);
  return fechar;
}

/** Diálogo informativo personalizado do Athenes (substitui alert() com múltiplas instruções). */
export function mostrarDialogoAviso({ titulo = 'Aviso', mensagem = '', itens = [], tipo = 'info', rotuloBotao = 'Entendi' } = {}) {
  if (typeof document === 'undefined') return;
  const tema = TEMAS_AVISO[tipo] || TEMAS_AVISO.info;
  const fundo = document.createElement('div');
  fundo.className = 'ath-modal-backdrop';
  fundo.style.zIndex = '100006';
  const listaHtml = Array.isArray(itens) && itens.length
    ? `<ul style="margin:10px 0 0 0;padding-left:18px;display:flex;flex-direction:column;gap:6px;font-size:12.5px;color:#334155;line-height:1.5;">${itens.map(it => `<li>${escapeHtml(it)}</li>`).join('')}</ul>`
    : '';
  fundo.innerHTML = `
    <div class="ath-modal" style="max-width:460px;border-radius:16px;overflow:hidden;" role="dialog" aria-modal="true" aria-label="${escapeHtml(titulo)}">
      <div class="ath-modal-head" style="display:flex;align-items:center;gap:10px;">
        <span aria-hidden="true" style="flex:none;width:30px;height:30px;border-radius:9px;display:inline-flex;align-items:center;justify-content:center;background:${tema.iconeBg};color:${tema.iconeCor};">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">${tema.svg}</svg>
        </span>
        <h2 style="flex:1;margin:0;font-size:15px;">${escapeHtml(titulo)}</h2>
        <button type="button" class="ath-btn ath-btn-icon" data-fechar aria-label="Fechar" title="Fechar">${svgIcone('fechar', 16)}</button>
      </div>
      <div class="ath-modal-corpo" style="padding:14px 18px;">
        ${mensagem ? `<p style="margin:0;font-size:13px;color:#334155;line-height:1.55;">${escapeHtml(mensagem)}</p>` : ''}
        ${listaHtml}
      </div>
      <div class="ath-modal-foot" style="display:flex;justify-content:flex-end;gap:8px;padding:12px 18px;">
        <button type="button" class="ath-btn ath-btn-primary" data-fechar>${escapeHtml(rotuloBotao)}</button>
      </div>
    </div>`;
  const fechar = () => fundo.remove();
  fundo.querySelectorAll('[data-fechar]').forEach(b => b.addEventListener('click', fechar));
  let clicouNoFundo = false;
  fundo.addEventListener('pointerdown', (ev) => { clicouNoFundo = ev.target === fundo; });
  fundo.addEventListener('click', (ev) => { if (clicouNoFundo && ev.target === fundo) fechar(); clicouNoFundo = false; });
  document.body.appendChild(fundo);
  fundo.querySelector('.ath-btn-primary')?.focus?.();
}

/** O erro é de armazenamento cheio (cota do navegador)? */
export const eErroDeCota = (e) => !!e && (e.name === 'QuotaExceededError' || /quota/i.test(String(e.message || '')));
