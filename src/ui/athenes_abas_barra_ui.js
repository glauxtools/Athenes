// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Barra visual de abas (estilo Cronos) compartilhada entre a tela inicial e o Estúdio PDF.
 */
import { escapeHtml } from '../core/athenes_seguranca.js';
import { svgIcone, svgLogo } from './athenes_icones.js';
import { ID_ABA_INICIO, garantirEstadoAbas } from '../core/athenes_abas_app.js';

function fecharMenuContextoAba() {
  document.getElementById('athMenuContextoAba')?.remove();
}

function fecharPopoverNovaAba() {
  document.getElementById('athPopoverNovaAba')?.remove();
}

function abrirMenuContextoAba(ev, aba, totalAbas, idx, { aoFechar, aoFecharOutras, aoFecharDireita }) {
  ev.preventDefault();
  fecharMenuContextoAba();
  const menu = document.createElement('div');
  menu.id = 'athMenuContextoAba';
  menu.className = 'ath-aba-ctx-menu';
  menu.setAttribute('role', 'menu');
  menu.innerHTML = `
    <button type="button" role="menuitem" data-acao="fechar">${svgIcone('fechar', 12)} Fechar aba</button>
    <button type="button" role="menuitem" data-acao="outras" ${totalAbas <= 1 ? 'disabled' : ''}>Fechar outras abas</button>
    <button type="button" role="menuitem" data-acao="direita" ${idx >= totalAbas - 1 ? 'disabled' : ''}>Fechar abas à direita</button>
  `;
  menu.style.left = `${Math.min(ev.clientX, window.innerWidth - 190)}px`;
  menu.style.top = `${Math.min(ev.clientY, window.innerHeight - 120)}px`;

  menu.querySelector('[data-acao="fechar"]')?.addEventListener('click', () => { fecharMenuContextoAba(); aoFechar?.(aba.id); });
  menu.querySelector('[data-acao="outras"]')?.addEventListener('click', () => { fecharMenuContextoAba(); aoFecharOutras?.(aba.id); });
  menu.querySelector('[data-acao="direita"]')?.addEventListener('click', () => { fecharMenuContextoAba(); aoFecharDireita?.(aba.id); });

  document.body.appendChild(menu);
  const fecharFora = (e) => {
    if (!menu.contains(e.target)) {
      fecharMenuContextoAba();
      document.removeEventListener('mousedown', fecharFora, true);
    }
  };
  document.addEventListener('mousedown', fecharFora, true);
}

function abrirSeletorNovaAba(ancoraEl, artigos = [], { aoEscolherArtigo, aoIrInicio }) {
  fecharPopoverNovaAba();
  const pop = document.createElement('div');
  pop.id = 'athPopoverNovaAba';
  pop.className = 'ath-aba-nova-pop';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Abrir artigo em nova aba');

  const lista = Array.isArray(artigos) ? artigos : [];
  pop.innerHTML = `
    <div class="ath-aba-nova-head">
      <input type="search" id="athInputBuscaNovaAba" class="ath-input" placeholder="Buscar artigo para abrir em aba…" autocomplete="off">
    </div>
    <div class="ath-aba-nova-lista" id="athListaNovaAba"></div>
    <div class="ath-aba-nova-foot">
      <button type="button" class="ath-btn ath-btn-sm" id="athBtnNovaAbaIrInicio" style="width:100%; justify-content:center;">
        ${svgIcone('pasta', 13)} Ver toda a Estante (Início)
      </button>
    </div>
  `;

  const rect = ancoraEl.getBoundingClientRect();
  pop.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - 332))}px`;
  pop.style.top = `${Math.min(rect.bottom + 6, window.innerHeight - 360)}px`;
  document.body.appendChild(pop);

  const listaEl = pop.querySelector('#athListaNovaAba');
  const inp = pop.querySelector('#athInputBuscaNovaAba');

  const renderLista = (q = '') => {
    const termo = String(q || '').trim().toLowerCase();
    const filtrados = (termo
      ? lista.filter(a => {
          const t = String(a?.titulo || '').toLowerCase();
          const aut = Array.isArray(a?.autores)
            ? a.autores.map(x => `${x.sobrenome || ''} ${x.prenome || ''}`).join(' ').toLowerCase()
            : String(a?.autores || '').toLowerCase();
          return t.includes(termo) || aut.includes(termo) || String(a?.ano || '').includes(termo);
        })
      : lista
    ).slice(0, 30);

    if (!filtrados.length) {
      listaEl.innerHTML = '<div class="ath-aba-nova-vazio">Nenhum artigo encontrado.</div>';
      return;
    }
    listaEl.innerHTML = filtrados.map(a => `
      <button type="button" class="ath-aba-nova-item" data-abrir-nova-aba-id="${escapeHtml(a.id)}">
        ${svgIcone('pdf', 13)}
        <span class="ath-aba-nova-item-txt">
          <strong>${escapeHtml(a.titulo || 'Artigo sem título')}</strong>
          <small>${escapeHtml(String(a.ano || ''))}${a.publicacao ? ` · ${escapeHtml(String(a.publicacao).slice(0, 40))}` : ''}</small>
        </span>
      </button>
    `).join('');

    listaEl.querySelectorAll('[data-abrir-nova-aba-id]').forEach(btn => {
      btn.addEventListener('click', () => {
        const alvo = lista.find(a => String(a.id) === String(btn.dataset.abrirNovaAbaId));
        fecharPopoverNovaAba();
        if (alvo) aoEscolherArtigo?.(alvo);
      });
    });
  };

  renderLista('');
  inp?.focus();
  inp?.addEventListener('input', () => renderLista(inp.value));
  inp?.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') fecharPopoverNovaAba();
  });

  pop.querySelector('#athBtnNovaAbaIrInicio')?.addEventListener('click', () => {
    fecharPopoverNovaAba();
    aoIrInicio?.();
  });

  const fecharFora = (e) => {
    if (!pop.contains(e.target) && !ancoraEl.contains(e.target)) {
      fecharPopoverNovaAba();
      document.removeEventListener('mousedown', fecharFora, true);
    }
  };
  document.addEventListener('mousedown', fecharFora, true);
}

/**
 * Renderiza a faixa de abas no container informado.
 * - `ocultarSeVazia`: quando `true` (usado na tela inicial), só mostra a faixa se houver pelo menos 1 aba aberta além de Início.
 */
export function renderizarBarraAbasApp(containerEl, state, {
  ocultarSeVazia = false,
  artigos = [],
  aoAtivarInicio,
  aoAtivarAba,
  aoFecharAba,
  aoFecharOutras,
  aoFecharDireita,
  aoEscolherNovoArtigo
} = {}) {
  if (!containerEl) return;
  garantirEstadoAbas(state);

  if (ocultarSeVazia && state.abas.length === 0) {
    containerEl.hidden = true;
    containerEl.innerHTML = '';
    return;
  }

  containerEl.hidden = false;
  const inicioAtivo = state.abaAtivaId === ID_ABA_INICIO;

  containerEl.innerHTML = `
    <div class="ath-abas-faixa" role="tablist" aria-label="Abas abertas do Athenes">
      <button type="button" role="tab" aria-selected="${inicioAtivo ? 'true' : 'false'}"
        class="ath-aba-item ath-aba-inicio ${inicioAtivo ? 'on' : ''}"
        data-aba-id="${ID_ABA_INICIO}"
        title="Ir para a tela inicial (mantém suas abas abertas)">
        ${svgLogo(15)}
        <span>Início</span>
      </button>

      ${state.abas.map((aba) => {
        const ativa = state.abaAtivaId === aba.id;
        const rotuloCurto = (aba.titulo || 'Artigo').length > 26
          ? `${aba.titulo.slice(0, 25)}…`
          : (aba.titulo || 'Artigo');
        const dica = aba.subtitulo ? `${aba.titulo} — ${aba.subtitulo}` : aba.titulo;
        return `
          <div role="tab" aria-selected="${ativa ? 'true' : 'false'}"
            class="ath-aba-item ${ativa ? 'on' : ''}"
            data-aba-id="${escapeHtml(aba.id)}"
            title="${escapeHtml(dica)}">
            <button type="button" class="ath-aba-sel" data-sel-aba="${escapeHtml(aba.id)}">
              ${svgIcone(aba.tipo === 'documento' ? 'documento' : 'pdf', 13)}
              <span class="ath-aba-titulo">${escapeHtml(rotuloCurto)}</span>
            </button>
            <button type="button" class="ath-aba-fechar" data-fechar-aba="${escapeHtml(aba.id)}" title="Fechar aba" aria-label="Fechar aba ${escapeHtml(aba.titulo)}">
              ${svgIcone('fechar', 11)}
            </button>
          </div>
        `;
      }).join('')}

      <button type="button" class="ath-aba-add" id="athBtnNovaAbaApp" title="Abrir outro artigo em nova aba" aria-label="Abrir outro artigo em nova aba">
        ${svgIcone('mais', 13)}
      </button>
    </div>
  `;

  containerEl.querySelector(`[data-aba-id="${ID_ABA_INICIO}"]`)?.addEventListener('click', () => {
    aoAtivarInicio?.();
  });

  containerEl.querySelectorAll('[data-sel-aba]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.selAba;
      const aba = state.abas.find(a => a.id === id);
      if (aba) aoAtivarAba?.(aba);
    });
  });

  containerEl.querySelectorAll('[data-fechar-aba]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      aoFecharAba?.(btn.dataset.fecharAba);
    });
  });

  // Clique do meio fecha a aba; clique direito abre menu de contexto (Fechar / Outras / À direita)
  containerEl.querySelectorAll('.ath-aba-item[data-aba-id]:not(.ath-aba-inicio)').forEach((el, idx) => {
    const id = el.dataset.abaId;
    const aba = state.abas.find(a => a.id === id);
    if (!aba) return;
    el.addEventListener('auxclick', (e) => {
      if (e.button === 1) {
        e.preventDefault();
        aoFecharAba?.(aba.id);
      }
    });
    el.addEventListener('contextmenu', (e) => {
      abrirMenuContextoAba(e, aba, state.abas.length, idx, {
        aoFechar: aoFecharAba,
        aoFecharOutras,
        aoFecharDireita
      });
    });
  });

  containerEl.querySelector('#athBtnNovaAbaApp')?.addEventListener('click', (e) => {
    abrirSeletorNovaAba(e.currentTarget, artigos, {
      aoEscolherArtigo: aoEscolherNovoArtigo,
      aoIrInicio: aoAtivarInicio
    });
  });
}
