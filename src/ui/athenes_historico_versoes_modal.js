// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Modal de Histórico de Versões do Documento (Tema Caneta).
 * Permite inspecionar pontos de restauração automáticos/manuais, ver o que mudou e restaurar com segurança.
 */
import { listarVersoesDocumento, registrarVersaoDocumento, resumirDiferencaVersoes, restaurarConteudoDaVersao, contarPalavrasDoc } from '../core/athenes_historico_versoes.js';
import { obterContaAtiva } from '../core/athenes_conta.js';
import { svgIcone } from './athenes_icones.js';

const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function formatarDataHora(iso) {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso || '');
    return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch (_) {
    return String(iso || '');
  }
}

const ROTULO_ORIGEM = {
  automatico: 'Automático',
  manual: 'Manual',
  antes_restaurar: 'Pré-restauração'
};

export async function abrirModalHistoricoVersoes(docAtual, { aoRestaurar } = {}) {
  if (!docAtual?.id) return null;
  const conta = obterContaAtiva();
  const modal = document.createElement('div');
  modal.className = 'ath-modal-backdrop';
  modal.innerHTML = `
    <div class="ath-modal ath-modal-historico" style="max-width: min(860px, 94vw); width: min(860px, 94vw); max-height: 86vh; display:flex; flex-direction:column;">
      <div class="ath-modal-head">
        <h2>Histórico de versões</h2>
        <button type="button" class="ath-btn ath-btn-icon" id="athHistFechar" aria-label="Fechar">${svgIcone('fechar', 16)}</button>
      </div>
      <div class="ath-modal-corpo" style="display:grid; grid-template-columns: minmax(230px, 290px) minmax(0, 1fr); gap:14px; overflow:hidden; flex:1 1 auto; min-height:360px;">
        <div style="display:flex; flex-direction:column; gap:8px; min-height:0; border-right:1px solid #E2E8F0; padding-right:12px;">
          <button type="button" class="glx-btn glx-btn-sm glx-btn-primary" id="athHistSalvarAgora" style="width:100%;">${svgIcone('mais', 16)}Salvar ponto agora</button>
          <div id="athHistLista" style="display:flex; flex-direction:column; gap:6px; overflow-y:auto; flex:1 1 auto; padding-right:2px;"></div>
        </div>
        <div id="athHistDetalhe" style="display:flex; flex-direction:column; gap:10px; overflow-y:auto; min-height:0;">
          <div style="color:#64748B; font-size:12.5px; padding:16px; text-align:center;">Selecione uma versão à esquerda para ver as diferenças e restaurar.</div>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  const fechar = () => modal.remove();
  modal.querySelector('#athHistFechar').addEventListener('click', fechar);
  let clicouNoFundo = false;
  modal.addEventListener('pointerdown', e => { clicouNoFundo = e.target === modal; });
  modal.addEventListener('click', e => { if (clicouNoFundo && e.target === modal) fechar(); clicouNoFundo = false; });

  const listaEl = modal.querySelector('#athHistLista');
  const detalheEl = modal.querySelector('#athHistDetalhe');
  let versoes = [];
  let selecionadaId = null;

  const renderDetalhe = () => {
    const v = versoes.find(x => x.id === selecionadaId);
    if (!v) {
      detalheEl.innerHTML = '<div style="color:#64748B; font-size:12.5px; padding:16px; text-align:center;">Selecione uma versão à esquerda para inspecionar as alterações.</div>';
      return;
    }
    // Diferença da versão selecionada em relação ao estado atual
    const diff = resumirDiferencaVersoes(v.conteudo, docAtual);
    const totalMudancas = diff.adicionados + diff.removidos + diff.alterados;
    const resumoHtml = totalMudancas === 0
      ? '<div style="padding:10px 12px; border-radius:8px; background:#F1F5F9; color:#475569; font-size:12px;">Esta versão tem exatamente o mesmo texto do documento atual.</div>'
      : `<div style="display:flex; gap:8px; flex-wrap:wrap; font-size:11.5px; font-weight:700;">
          <span style="padding:3px 8px; border-radius:999px; background:#FEF3C7; color:#92400E;">${diff.alterados} alterado(s)</span>
          <span style="padding:3px 8px; border-radius:999px; background:#DCFCE7; color:#166534;">+${diff.adicionados} bloco(s) depois desta</span>
          <span style="padding:3px 8px; border-radius:999px; background:#FEE2E2; color:#991B1B;">-${diff.removidos} bloco(s) removidos depois</span>
        </div>`;

    const itensDiffHtml = diff.detalhes.slice(0, 20).map(d => {
      const corBorda = d.tipo === 'adicionado' ? '#16A34A' : d.tipo === 'removido' ? '#DC2626' : '#D97706';
      const rot = d.tipo === 'adicionado' ? 'Adicionado depois desta versão' : d.tipo === 'removido' ? 'Existia nesta versão (removido depois)' : 'Modificado depois desta versão';
      return `<div style="border-left:3px solid ${corBorda}; padding:6px 10px; background:#F8FAFC; border-radius:0 8px 8px 0; font-size:11.5px; display:flex; flex-direction:column; gap:4px;">
        <div style="font-weight:800; color:#334155;">${esc(d.secao)} · <span style="font-weight:600; color:#64748B;">${rot}</span></div>
        ${d.antes ? `<div style="color:#1E293B;"><b>Nesta versão:</b> ${esc(d.antes)}${d.antes.length >= 220 ? '…' : ''}</div>` : ''}
        ${d.depois ? `<div style="color:#64748B;"><b>No texto atual:</b> ${esc(d.depois)}${d.depois.length >= 220 ? '…' : ''}</div>` : ''}
      </div>`;
    }).join('');

    detalheEl.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; border-bottom:1px solid #E2E8F0; padding-bottom:8px;">
        <div>
          <strong style="font-size:14px; color:#1E293B;">${esc(formatarDataHora(v.salvoEm))}</strong>
          <div style="font-size:11.5px; color:#64748B;">${esc(ROTULO_ORIGEM[v.origem] || v.origem)}${v.rotulo ? ` · ${esc(v.rotulo)}` : ''} · ${v.palavras} palavras</div>
        </div>
        <button type="button" class="glx-btn glx-btn-sm glx-btn-primary" id="athHistRestaurarBtn">Restaurar esta versão</button>
      </div>
      ${resumoHtml}
      <div style="display:flex; flex-direction:column; gap:8px;">${itensDiffHtml}</div>
    `;

    detalheEl.querySelector('#athHistRestaurarBtn')?.addEventListener('click', async () => {
      await registrarVersaoDocumento(conta, docAtual, { origem: 'antes_restaurar', rotulo: 'Backup antes de restaurar', forcar: true });
      const restaurado = restaurarConteudoDaVersao(docAtual, v);
      if (restaurado && typeof aoRestaurar === 'function') {
        aoRestaurar(restaurado);
      }
      fechar();
    });
  };

  const carregarLista = async () => {
    versoes = await listarVersoesDocumento(conta, docAtual.id);
    if (!versoes.length) {
      await registrarVersaoDocumento(conta, docAtual, { origem: 'automatico', rotulo: 'Estado atual', forcar: true });
      versoes = await listarVersoesDocumento(conta, docAtual.id);
    }
    const palavrasAtuais = contarPalavrasDoc(docAtual);
    if (!selecionadaId && versoes.length) selecionadaId = versoes[0].id;
    listaEl.innerHTML = versoes.map((v, idx) => {
      const ativo = v.id === selecionadaId;
      const delta = v.palavras - palavrasAtuais;
      const deltaTxt = delta === 0 ? 'igual ao atual' : (delta > 0 ? `+${delta} pal. que atual` : `${delta} pal. que atual`);
      return `<button type="button" data-ver-id="${esc(v.id)}" style="text-align:left; padding:8px 10px; border-radius:9px; border:1.5px solid ${ativo ? '#314F79' : '#CBD5E1'}; background:${ativo ? '#EEF4FA' : '#fff'}; cursor:pointer; display:flex; flex-direction:column; gap:2px;">
        <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:2px 6px;">
          <strong style="font-size:12px; color:#1E293B;">${esc(formatarDataHora(v.salvoEm))}</strong>
          <span style="font-size:11px; font-weight:700; white-space:nowrap; padding:1px 6px; border-radius:999px; background:#F1F5F9; color:#314F79;">${esc(ROTULO_ORIGEM[v.origem] || v.origem)}</span>
        </div>
        <div style="font-size:11px; color:var(--pen-ink-soft);">${v.palavras} palavras · ${idx === 0 ? 'mais recente' : deltaTxt}</div>
      </button>`;
    }).join('');
    listaEl.querySelectorAll('[data-ver-id]').forEach(btn => {
      btn.addEventListener('click', () => {
        selecionadaId = btn.dataset.verId;
        carregarLista();
      });
    });
    renderDetalhe();
  };

  modal.querySelector('#athHistSalvarAgora').addEventListener('click', async () => {
    const nova = await registrarVersaoDocumento(conta, docAtual, { origem: 'manual', rotulo: 'Ponto salvo manualmente', forcar: true });
    if (nova) selecionadaId = nova.id;
    await carregarLista();
  });

  await carregarLista();
  return modal;
}
