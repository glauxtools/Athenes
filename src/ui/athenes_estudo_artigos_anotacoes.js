// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Estúdio de Artigos: notas adesivas, seleção de texto e tinta à mão livre.
 * Métodos do EstudoArtigosView (usam `this`); são acrescentados ao prototype em athenes_estudo_artigos.js.
 */
import { escapeHtml } from '../core/athenes_seguranca.js';
import { obterArtigoParaMarcacoesDoPdf } from './athenes_estudo_pdfs_lado_a_lado.js';
import { svgIcone } from './athenes_icones.js';
import { mostrarAviso } from './athenes_aviso.js';
import { criarArrasteComDeslize } from './athenes_gesto_zoom.js';
import { caixaDosPontos, caixaDoTraco, unirCaixas, simplificarPontos, folhaDaTinta, soltarTinta } from './athenes_tinta.js';
import { salvarArtigosEstudo, salvarArtigosEstudoDebounced, adiarEnvioDaBiblioteca, formatarCitacaoAbntDoArtigo, calcularPontoFinalLinhaReta, ehBotaoBorracha, botaoDaCanetaChega } from './athenes_estudo_artigos_dados.js';
import { mostrarBalaoTraducao, salvarTraducaoComoNota } from './athenes_traducao_ui.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const arred = n => Number(n.toFixed(2));

/** Retângulo do trecho selecionado em % da folha (de onde a nota veio). */
function origemDaSelecaoNaFolha(range, folhaContainer) {
  try {
    const rf = folhaContainer.getBoundingClientRect();
    const rects = Array.from(range.getClientRects()).filter(r => r.width > 1 && r.height > 1);
    if (!rects.length || !rf.width || !rf.height) return null;
    const esq = Math.min(...rects.map(r => r.left)), topo = Math.min(...rects.map(r => r.top));
    const dir = Math.max(...rects.map(r => r.right)), base = Math.max(...rects.map(r => r.bottom));
    return {
      xPct: arred(((esq - rf.left) / rf.width) * 100), yPct: arred(((topo - rf.top) / rf.height) * 100),
      wPct: arred(((dir - esq) / rf.width) * 100), hPct: arred(((base - topo) / rf.height) * 100)
    };
  } catch (_) { return null; }
}

/** Põe a nota logo abaixo do trecho (ou acima, se o trecho está no fim da folha), sem cobri-lo. */
function posicaoNotaPertoDaOrigem(origem, folhaContainer) {
  const alturaFolha = folhaContainer.clientHeight || 1123;
  const alturaNotaPct = (230 / alturaFolha) * 100;
  const abaixo = origem.yPct + origem.hPct + 3;
  const yPct = abaixo + alturaNotaPct <= 96 ? abaixo : Math.max(3, origem.yPct - alturaNotaPct - 3);
  return { xPct: Math.max(3, Math.min(60, origem.xPct + 4)), yPct };
}

/** Ponto da borda do retângulo r na direção do ponto alvo (cx, cy a partir do centro). */
function pontoNaBorda(r, alvoX, alvoY) {
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const dx = alvoX - cx, dy = alvoY - cy;
  if (!dx && !dy) return { x: cx, y: cy };
  const escala = Math.min(dx ? (r.w / 2) / Math.abs(dx) : Infinity, dy ? (r.h / 2) / Math.abs(dy) : Infinity);
  return { x: cx + dx * escala, y: cy + dy * escala };
}

/** Setas das notas criadas a partir de um trecho até o texto de origem (contornado de leve). */
function desenharSetasDasNotas(layerEl, pins) {
  if (!layerEl) return;
  layerEl.querySelector(':scope > .ath-pin-setas')?.remove();
  const comOrigem = (pins || []).filter(p => p?.origem && Number.isFinite(p.origem.xPct));
  if (!comOrigem.length) return;
  const W = layerEl.clientWidth, H = layerEl.clientHeight;
  if (!W || !H) return;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'ath-pin-setas');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const el = (tag, attrs) => { const n = document.createElementNS(SVG_NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); svg.appendChild(n); return n; };
  for (const pin of comOrigem) {
    const card = Array.from(layerEl.querySelectorAll(':scope > .ath-pdf-pin-balao')).find(c => c.dataset.pinId === String(pin.id));
    if (!card) continue;
    const cor = /^#[0-9a-f]{3,8}$/i.test(pin.cor || '') ? pin.cor : '#F59E0B';
    const o = pin.origem;
    const ro = { x: (o.xPct / 100) * W - 3, y: (o.yPct / 100) * H - 2, w: (o.wPct / 100) * W + 6, h: (o.hPct / 100) * H + 4 };
    const rc = { x: card.offsetLeft, y: card.offsetTop, w: card.offsetWidth, h: card.offsetHeight };
    el('rect', { x: ro.x, y: ro.y, width: ro.w, height: ro.h, rx: 4, fill: cor, 'fill-opacity': 0.08, stroke: cor, 'stroke-width': 1.5, 'stroke-dasharray': '4 3' });
    const sobrepoe = rc.x < ro.x + ro.w && ro.x < rc.x + rc.w && rc.y < ro.y + ro.h && ro.y < rc.y + rc.h;
    if (sobrepoe) continue;
    const ini = pontoNaBorda(rc, ro.x + ro.w / 2, ro.y + ro.h / 2);
    const fim = pontoNaBorda(ro, rc.x + rc.w / 2, rc.y + rc.h / 2);
    const ang = Math.atan2(fim.y - ini.y, fim.x - ini.x);
    if (Math.hypot(fim.x - ini.x, fim.y - ini.y) < 12) continue;
    const ponta = 9, base = { x: fim.x - Math.cos(ang) * ponta, y: fim.y - Math.sin(ang) * ponta };
    el('line', { x1: ini.x, y1: ini.y, x2: base.x, y2: base.y, stroke: cor, 'stroke-width': 2, 'stroke-linecap': 'round' });
    const lado = a => ({ x: fim.x - Math.cos(a) * ponta, y: fim.y - Math.sin(a) * ponta });
    const p1 = lado(ang - 0.45), p2 = lado(ang + 0.45);
    el('polygon', { points: `${fim.x},${fim.y} ${p1.x},${p1.y} ${p2.x},${p2.y}`, fill: cor });
  }
  layerEl.insertBefore(svg, layerEl.firstChild);
}

export const metodosEstudoAnotacoes = {
  renderizarPinsDaPagina(layerEl, art, numPag, root) {
    if (!layerEl) return;
    layerEl.innerHTML = '';

    const pins = art.fichamento.notasPagina?.[numPag] || [];
    const coresNota = ['#F59E0B', '#314F79', '#059669', '#DC2626', '#7C3AED', '#0284C7'];

    pins.forEach((pin, idx) => {
      const estaEditando = this.pinEditandoId === pin.id;
      const estaMinimizado = Boolean(pin.minimizado) && !estaEditando;
      const ehCompacta = pin.tamanho === 'pequena' && !estaEditando;

      // Impede que a nota ultrapasse a borda direita da página (794px)
      const larguraCardPx = estaEditando ? 276 : (estaMinimizado ? 150 : (ehCompacta ? 168 : 220));
      const xSeguroPct = Math.max(2, Math.min(96, pin.xPct ?? 55));
      const ySeguroPct = Math.max(2, Math.min(90, pin.yPct ?? 25));

      const card = document.createElement('div');
      card.className = [
        'ath-pdf-pin-balao',
        estaEditando ? 'editando' : '',
        estaMinimizado ? 'minimizado' : '',
        ehCompacta ? 'compacto' : ''
      ].filter(Boolean).join(' ');

      card.style.left = `min(${xSeguroPct}%, calc(100% - ${larguraCardPx + 12}px))`;
      card.style.top = `${ySeguroPct}%`;
      card.style.borderColor = pin.cor || '#F59E0B';
      card.dataset.pinId = pin.id;

      if (estaEditando) {
        card.innerHTML = `
          <div class="ath-pdf-pin-cab ath-pin-arrastavel" style="background:${escapeHtml(pin.cor || '#F59E0B')};">
            <span class="ath-pin-cab-titulo">${svgIcone('nota', 12)} Nota #${idx + 1} (Pág. ${numPag})</span>
            <div class="ath-pin-cab-acoes">
              <button type="button" class="ath-pin-edit-btn" data-min-edicao-pin="${escapeHtml(pin.id)}" title="Minimizar nota na folha">${svgIcone('minimizar', 11)}</button>
              <button type="button" class="ath-pin-del" data-fechar-edicao-pin="${escapeHtml(pin.id)}" title="Concluir edição" aria-label="Concluir edição">${svgIcone('fechar', 11)}</button>
            </div>
          </div>
          <div class="ath-pdf-pin-form">
            <input type="text" class="ath-pin-input-titulo" value="${escapeHtml(pin.titulo || '')}" placeholder="Título da nota...">
            <textarea class="ath-pin-textarea" rows="3" placeholder="Escreva sua anotação, crítica ou lembrete aqui...">${escapeHtml(pin.texto || '')}</textarea>
            <div class="ath-pin-form-rodape">
              <div class="ath-pin-cores">
                ${coresNota.map(c => `
                  <button type="button" class="ath-pin-cor-dot ${(pin.cor || '#F59E0B') === c ? 'on' : ''}" data-cor-pin="${c}" style="background:${c};" title="Cor ${c}"></button>
                `).join('')}
              </div>
              <div class="ath-pin-botoes">
                <button type="button" class="ath-pin-ic-acao ath-pin-ic-neutro" data-tam-pin="${escapeHtml(pin.id)}" title="Alternar largura (${pin.tamanho === 'pequena' ? 'Compacta -> Normal' : 'Normal -> Compacta'})">
                  ${svgIcone('redimensionar', 12)}
                </button>
                <button type="button" class="ath-pin-ic-acao ath-pin-ic-perigo" data-del-pin="${escapeHtml(pin.id)}" title="Excluir nota">
                  ${svgIcone('lixeira', 12)}
                </button>
                <button type="button" class="ath-pin-ic-acao ath-pin-ic-primario" data-salvar-pin="${escapeHtml(pin.id)}" title="Salvar nota">
                  ${svgIcone('check', 13)}
                </button>
              </div>
            </div>
          </div>
        `;

        const inputTit = card.querySelector('.ath-pin-input-titulo');
        const txtArea = card.querySelector('.ath-pin-textarea');
        // salva enquanto digita: sair da página, clicar fora ou fechar o app não perde o texto da nota
        const autoSalvarTextoPin = () => {
          pin.titulo = inputTit.value;
          pin.texto = txtArea.value;
          salvarArtigosEstudoDebounced(this.artigos, 500, art);
        };
        inputTit.addEventListener('input', autoSalvarTextoPin);
        txtArea.addEventListener('input', autoSalvarTextoPin);

        card.querySelectorAll('[data-cor-pin]').forEach(dot => {
          dot.addEventListener('click', e => {
            e.stopPropagation();
            pin.titulo = inputTit.value.trim() || pin.titulo;
            pin.texto = txtArea.value.trim() || pin.texto;
            pin.cor = dot.dataset.corPin;
            salvarArtigosEstudo(this.artigos, art);
            this.registrarSnapshotArtigo?.(art);
            this.renderizarPinsDaPagina(layerEl, art, numPag, root);
            this.atualizarPaineisLateraisDeNotas(root, art);
          });
        });

        card.querySelector('[data-tam-pin]').addEventListener('click', e => {
          e.stopPropagation();
          pin.titulo = inputTit.value.trim() || pin.titulo;
          pin.texto = txtArea.value.trim() || pin.texto;
          pin.tamanho = pin.tamanho === 'pequena' ? 'normal' : 'pequena';
          salvarArtigosEstudo(this.artigos, art);
          this.registrarSnapshotArtigo?.(art);
          this.renderizarPinsDaPagina(layerEl, art, numPag, root);
        });

        const salvarEdicaoPin = (minimizarAoSalvar = false) => {
          pin.titulo = inputTit.value.trim() || 'Nota';
          pin.texto = txtArea.value.trim() || 'Anotação na página';
          if (minimizarAoSalvar) pin.minimizado = true;
          this.pinEditandoId = null;
          salvarArtigosEstudo(this.artigos, art);
          this.registrarSnapshotArtigo?.(art);
          this.renderizarPinsDaPagina(layerEl, art, numPag, root);
          this.atualizarPaineisLateraisDeNotas(root, art);
        };

        card.querySelector('[data-salvar-pin]').addEventListener('click', e => {
          e.stopPropagation();
          salvarEdicaoPin(false);
        });

        card.querySelector('[data-fechar-edicao-pin]').addEventListener('click', e => {
          e.stopPropagation();
          salvarEdicaoPin(false);
        });

        card.querySelector('[data-min-edicao-pin]').addEventListener('click', e => {
          e.stopPropagation();
          salvarEdicaoPin(true);
        });

        card.querySelector('[data-del-pin]').addEventListener('click', e => {
          e.stopPropagation();
          art.fichamento.notasPagina[numPag] = pins.filter(p => p.id !== pin.id);
          this.pinEditandoId = null;
          salvarArtigosEstudo(this.artigos, art);
          this.registrarSnapshotArtigo?.(art);
          this.renderizarPinsDaPagina(layerEl, art, numPag, root);
          this.atualizarPaineisLateraisDeNotas(root, art);
        });

        setTimeout(() => txtArea?.focus(), 20);
      } else if (estaMinimizado) {
        // Modo Minimizado: pílula compacta que não cobre o texto do PDF
        card.innerHTML = `
          <div class="ath-pdf-pin-cab ath-pin-arrastavel" style="background:${escapeHtml(pin.cor || '#F59E0B')};" title="${escapeHtml(pin.texto || 'Clique para expandir esta nota')}">
            <span class="ath-pin-cab-titulo" data-expandir-pin="${escapeHtml(pin.id)}">${svgIcone('nota', 11)} #${idx + 1} ${escapeHtml(pin.titulo || 'Nota')}</span>
            <div class="ath-pin-cab-acoes">
              <button type="button" class="ath-pin-edit-btn" data-expandir-pin="${escapeHtml(pin.id)}" title="Expandir nota">${svgIcone('mais', 11)}</button>
              <button type="button" class="ath-pin-del" data-del-pin="${escapeHtml(pin.id)}" title="Excluir nota" aria-label="Excluir nota">${svgIcone('fechar', 11)}</button>
            </div>
          </div>
        `;

        card.querySelectorAll('[data-expandir-pin]').forEach(el => {
          el.addEventListener('click', e => {
            e.stopPropagation();
            pin.minimizado = false;
            salvarArtigosEstudo(this.artigos, art);
            this.registrarSnapshotArtigo?.(art);
            this.renderizarPinsDaPagina(layerEl, art, numPag, root);
            this.atualizarPaineisLateraisDeNotas(root, art);
          });
        });

        card.querySelector('[data-del-pin]').addEventListener('click', e => {
          e.stopPropagation();
          art.fichamento.notasPagina[numPag] = pins.filter(p => p.id !== pin.id);
          salvarArtigosEstudo(this.artigos, art);
          this.registrarSnapshotArtigo?.(art);
          this.renderizarPinsDaPagina(layerEl, art, numPag, root);
          this.atualizarPaineisLateraisDeNotas(root, art);
        });
      } else {
        card.innerHTML = `
          <div class="ath-pdf-pin-cab ath-pin-arrastavel" style="background:${escapeHtml(pin.cor || '#F59E0B')};" title="Arraste para mover ou clique nos ícones para redimensionar/editar">
            <span class="ath-pin-cab-titulo">${svgIcone('nota', 11)} #${idx + 1} · ${escapeHtml(pin.titulo || 'Nota')}</span>
            <div class="ath-pin-cab-acoes">
              <button type="button" class="ath-pin-edit-btn" data-tam-rapido-pin="${escapeHtml(pin.id)}" title="Alternar largura (${pin.tamanho === 'pequena' ? 'Compacta -> Normal' : 'Normal -> Compacta'})">${svgIcone('redimensionar', 10)}</button>
              <button type="button" class="ath-pin-edit-btn" data-minimizar-pin="${escapeHtml(pin.id)}" title="Minimizar nota em pílula">${svgIcone('minimizar', 11)}</button>
              <button type="button" class="ath-pin-edit-btn" data-abrir-edicao-pin="${escapeHtml(pin.id)}" title="Editar esta nota">${svgIcone('lapis', 10)}</button>
              <button type="button" class="ath-pin-del" data-del-pin="${escapeHtml(pin.id)}" title="Excluir nota" aria-label="Excluir nota">${svgIcone('fechar', 11)}</button>
            </div>
          </div>
          <div class="ath-pdf-pin-txt" data-abrir-edicao-pin="${escapeHtml(pin.id)}" title="Clique para editar o texto desta nota">
            ${escapeHtml(pin.texto || 'Clique para escrever na nota...')}
          </div>
        `;

        card.querySelectorAll('[data-abrir-edicao-pin]').forEach(el => {
          el.addEventListener('click', e => {
            e.stopPropagation();
            this.pinEditandoId = pin.id;
            this.renderizarPinsDaPagina(layerEl, art, numPag, root);
          });
        });

        card.querySelector('[data-minimizar-pin]').addEventListener('click', e => {
          e.stopPropagation();
          pin.minimizado = true;
          salvarArtigosEstudo(this.artigos, art);
          this.registrarSnapshotArtigo?.(art);
          this.renderizarPinsDaPagina(layerEl, art, numPag, root);
          this.atualizarPaineisLateraisDeNotas(root, art);
        });

        card.querySelector('[data-tam-rapido-pin]').addEventListener('click', e => {
          e.stopPropagation();
          pin.tamanho = pin.tamanho === 'pequena' ? 'normal' : 'pequena';
          salvarArtigosEstudo(this.artigos, art);
          this.registrarSnapshotArtigo?.(art);
          this.renderizarPinsDaPagina(layerEl, art, numPag, root);
        });

        card.querySelector('[data-del-pin]').addEventListener('click', e => {
          e.stopPropagation();
          art.fichamento.notasPagina[numPag] = pins.filter(p => p.id !== pin.id);
          salvarArtigosEstudo(this.artigos, art);
          this.registrarSnapshotArtigo?.(art);
          this.renderizarPinsDaPagina(layerEl, art, numPag, root);
          this.atualizarPaineisLateraisDeNotas(root, art);
        });
      }

      // Permite arrastar o cabeçalho do balão de nota para reposicionar na página em qualquer estado
      const cab = card.querySelector('.ath-pin-arrastavel');
      if (cab) {
        cab.addEventListener('pointerdown', ev => {
          if (ev.target.closest('button')) return;
          ev.stopPropagation();
          const rectLayer = layerEl.getBoundingClientRect();
          const startX = ev.clientX;
          const startY = ev.clientY;
          const origXPct = pin.xPct ?? 55;
          const origYPct = pin.yPct ?? 25;
          let moveu = false;

          const onMove = (mev) => {
            const dx = mev.clientX - startX;
            const dy = mev.clientY - startY;
            if (Math.hypot(dx, dy) > 4) moveu = true;
            pin.xPct = Math.max(2, Math.min(72, Math.round(origXPct + (dx / rectLayer.width) * 100)));
            pin.yPct = Math.max(2, Math.min(88, Math.round(origYPct + (dy / rectLayer.height) * 100)));
            card.style.left = `min(${pin.xPct}%, calc(100% - ${larguraCardPx + 12}px))`;
            card.style.top = `${pin.yPct}%`;
            desenharSetasDasNotas(layerEl, pins);
          };

          const onUp = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            if (moveu) {
              salvarArtigosEstudo(this.artigos, art);
              this.registrarSnapshotArtigo?.(art);
            } else if (!estaEditando) {
              if (estaMinimizado) {
                pin.minimizado = false;
                salvarArtigosEstudo(this.artigos, art);
                this.registrarSnapshotArtigo?.(art);
              } else {
                this.pinEditandoId = pin.id;
              }
              this.renderizarPinsDaPagina(layerEl, art, numPag, root);
              this.atualizarPaineisLateraisDeNotas(root, art);
            }
          };

          window.addEventListener('pointermove', onMove);
          window.addEventListener('pointerup', onUp);
        });
      }

      layerEl.appendChild(card);
    });
    desenharSetasDasNotas(layerEl, pins);
  },

  configurarSelecaoTextoInterativa(root, art, paginasPdf) {
    const palco = root.querySelector('#athPdfPalcoSplit') || root.querySelector('#athEstudioPalco');
    const popSel = root.querySelector('#athPdfSelecaoPopover');
    if (!palco || !popSel) return;

    popSel.hidden = true;
    let ultimaSelecao = null; // { texto, numPag, range, folhaTextoEl }

    const verificarSelecaoTexto = () => {
      // Não exibe pílula flutuante se houver modal aberto na tela
      if (document.querySelector('.ath-modal-backdrop')) {
        popSel.hidden = true;
        return;
      }
      const sel = typeof window !== 'undefined' && window.getSelection ? window.getSelection() : null;
      if (!sel || sel.isCollapsed || !sel.rangeCount) {
        popSel.hidden = true;
        return;
      }
      const texto = sel.toString().replace(/\s+/g, ' ').trim();
      if (texto.length < 2) {
        popSel.hidden = true;
        return;
      }

      const range = sel.getRangeAt(0);
      const containerEl = range.commonAncestorContainer.nodeType === 1
        ? range.commonAncestorContainer
        : range.commonAncestorContainer.parentElement;
      const folhaTextoEl = containerEl?.closest?.('.ath-pdf-folha-texto');
      if (!folhaTextoEl) {
        popSel.hidden = true;
        return;
      }

      const numPag = parseInt(folhaTextoEl.dataset.textoPag, 10) || 1;
      const folhaContainer = folhaTextoEl.closest('.ath-pdf-folha-container');
      const pagCitacao = folhaContainer?.dataset?.pagEditorial || String(numPag);
      this.definirPaginaAtivaSilencioso(numPag, root);
      ultimaSelecao = {
        texto,
        numPag,
        pagCitacao,
        range: range.cloneRange(),
        folhaTextoEl
      };

      const rectSel = range.getBoundingClientRect();
      const viewport = window.visualViewport;
      const viewportLeft = viewport?.offsetLeft || 0;
      const viewportTop = viewport?.offsetTop || 0;
      const viewportWidth = viewport?.width || window.innerWidth;
      const viewportHeight = viewport?.height || window.innerHeight;
      popSel.style.maxWidth = `${Math.max(80, viewportWidth - 24)}px`;
      popSel.style.maxHeight = `${Math.max(80, viewportHeight - 24)}px`;
      popSel.hidden = false;
      const bounds = popSel.getBoundingClientRect();
      const halfWidth = bounds.width / 2;
      const left = Math.max(viewportLeft + halfWidth + 12, Math.min(viewportLeft + viewportWidth - halfWidth - 12, rectSel.left + rectSel.width / 2));
      const above = rectSel.top - bounds.height - 10;
      const below = rectSel.bottom + 10;
      const top = above >= viewportTop + 12 ? above : Math.min(below, viewportTop + viewportHeight - bounds.height - 12);
      popSel.style.top = `${Math.round(Math.max(viewportTop + 12, top))}px`;
      popSel.style.left = `${Math.round(left)}px`;
    };

    let prevRange = null;
    let isPointerDown = false;
    // Tipo do último ponteiro: o truque do pdf.js (camada .endOfContent que cobre a página durante a seleção) é só para o
    // mouse. No toque/caneta ele prende as alças de seleção na primeira linha e, ao mover a camada a cada mudança, faz a
    // página "pular" (o navegador do tablet rola para acompanhar).
    let tipoPonteiro = 'mouse';
    const selecaoPorMouse = () => tipoPonteiro === 'mouse';

    const resetEndOfContent = (end, textLayer) => {
      if (end && textLayer) {
        textLayer.append(end);
        end.style.width = '';
        end.style.height = '';
        textLayer.classList.remove('selecting');
      }
    };

    const encerrarModoSelecting = () => {
      isPointerDown = false;
      root.querySelectorAll('.ath-pdf-text-layer').forEach(layer => {
        const end = layer.querySelector('.endOfContent');
        if (end) resetEndOfContent(end, layer);
      });
    };

    // No toque, pointerup e touchend chegam juntos: cada chamada cancela as verificações
    // pendentes da anterior, e um novo pointerdown cancela todas (senão uma verificação
    // atrasada encerraria o modo de seleção no meio da próxima seleção).
    let timersSelecao = [];
    const cancelarVerificacoesSelecao = () => {
      timersSelecao.forEach(clearTimeout);
      timersSelecao = [];
    };
    const verificarAposSelecao = () => {
      isPointerDown = false;
      cancelarVerificacoesSelecao();
      const agendar = (ms, acao) => timersSelecao.push(setTimeout(() => { if (!isPointerDown) acao(); }, ms));
      agendar(60, () => { verificarSelecaoTexto(); if (!popSel.hidden) encerrarModoSelecting(); });
      // A seleção nativa por toque longo pode ser concluída depois do pointerup.
      agendar(350, () => { if (popSel.hidden) verificarSelecaoTexto(); if (!popSel.hidden) encerrarModoSelecting(); });
      agendar(750, () => { if (popSel.hidden) verificarSelecaoTexto(); encerrarModoSelecting(); });
    };
    palco.addEventListener('mouseup', verificarAposSelecao);
    palco.addEventListener('pointerup', evento => {
      if (evento.pointerType === 'mouse') return;
      verificarAposSelecao();
    });
    palco.addEventListener('touchend', verificarAposSelecao, { passive: true });
    // Toque longo: o Android/iPad cancela o toque para entrar no modo de seleção (sem pointerup); sem isto o
    // "dedo na tela" ficava preso e as opções só apareciam depois de rolar a página.
    palco.addEventListener('pointercancel', verificarAposSelecao);
    palco.addEventListener('touchcancel', verificarAposSelecao, { passive: true });
    palco.addEventListener('keyup', () => {
      if (!isPointerDown) encerrarModoSelecting();
      setTimeout(verificarSelecaoTexto, 20);
    });
    palco.addEventListener('scroll', () => { popSel.hidden = true; }, { passive: true });
    palco.addEventListener('pointerdown', (e) => {
      isPointerDown = true;
      tipoPonteiro = e.pointerType || 'mouse';
      cancelarVerificacoesSelecao();
      if (!e.target.closest('#athPdfSelecaoPopover')) {
        popSel.hidden = true;
      }
      if (!selecaoPorMouse()) { encerrarModoSelecting(); isPointerDown = true; return; }
      const layer = e.target.closest('.ath-pdf-text-layer');
      if (layer) {
        const spanTexto = e.target?.closest?.('span:not(.markedContent)');
        if (spanTexto && layer.contains(spanTexto)) {
          layer.classList.add('selecting');
        } else {
          layer.classList.remove('selecting');
        }
      }
    });

    // Ao arrastar com o mouse no modo cursor, se o ponteiro cruzar um espaço vazio
    // (entre linhas, entre parágrafos/itens de lista ou fora da margem), bloqueia o recálculo
    // nativo do navegador nesse frame para impedir que a seleção pule para o fim da página.
    palco.addEventListener('mousemove', (e) => {
      if (!isPointerDown || !selecaoPorMouse() || this.ferramentaAtiva !== 'cursor') return;
      if (!(e.buttons & 1)) return;
      const emTexto = e.target?.closest?.('.ath-pdf-text-layer span:not(.markedContent)');
      if (!emTexto) {
        e.preventDefault();
      }
    });

    window.removeEventListener('blur', this._soltarSelecaoAoSair);
    this._soltarSelecaoAoSair = encerrarModoSelecting;
    window.addEventListener('blur', encerrarModoSelecting);

    if (this._selectionChangeHandler) {
      document.removeEventListener('selectionchange', this._selectionChangeHandler);
      this._selectionChangeHandler = null;
    }

    this._selectionChangeHandler = () => {
      const selection = typeof window !== 'undefined' && window.getSelection ? window.getSelection() : null;
      if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
        if (!isPointerDown) {
          encerrarModoSelecting();
        }
        return;
      }

      // No Android, a seleção por caneta ou toque longo pode terminar após o pointerup.
      if (!selecaoPorMouse()) {
        // toque/caneta: as alças mudam a seleção sem eventos de ponteiro na página; mostra as opções quando a alça para
        clearTimeout(this._verificarSelecaoTimer);
        this._verificarSelecaoTimer = setTimeout(verificarSelecaoTexto, 350);
        return; // sem o truque do .endOfContent (ver tipoPonteiro)
      }
      if (!isPointerDown) {
        clearTimeout(this._verificarSelecaoTimer);
        this._verificarSelecaoTimer = setTimeout(verificarSelecaoTexto, 120);
      }

      const activeLayers = new Set();
      for (let i = 0; i < selection.rangeCount; i++) {
        const r = selection.getRangeAt(i);
        root.querySelectorAll('.ath-pdf-text-layer').forEach(layer => {
          if (!activeLayers.has(layer) && r.intersectsNode(layer)) {
            activeLayers.add(layer);
          }
        });
      }

      root.querySelectorAll('.ath-pdf-text-layer').forEach(layer => {
        const end = layer.querySelector('.endOfContent');
        if (activeLayers.has(layer)) {
          layer.classList.add('selecting');
        } else if (end) {
          resetEndOfContent(end, layer);
        }
      });

      const range = selection.getRangeAt(0);
      const modifyStart = prevRange && (
        range.compareBoundaryPoints(Range.END_TO_END, prevRange) === 0 ||
        range.compareBoundaryPoints(Range.START_TO_END, prevRange) === 0
      );
      let anchor = modifyStart ? range.startContainer : range.endContainer;
      if (anchor && anchor.nodeType === 3) {
        anchor = anchor.parentNode;
      }
      const parentLayer = anchor?.closest?.('.ath-pdf-text-layer');
      const endDiv = parentLayer?.querySelector?.('.endOfContent');
      while (anchor && parentLayer && anchor.parentElement && anchor.parentElement !== parentLayer) {
        anchor = anchor.parentElement;
      }
      if (endDiv && anchor && anchor.parentElement === parentLayer) {
        endDiv.style.width = '100%';
        endDiv.style.height = '100%';
        parentLayer.insertBefore(endDiv, modifyStart ? anchor : anchor.nextSibling);
      }
      prevRange = range.cloneRange();
    };

    document.addEventListener('selectionchange', this._selectionChangeHandler);

    const extrairCorRgbaGrifo = (cor, alpha = 0.42) => {
      if (!cor) return `rgba(250, 204, 21, ${alpha})`;
      if (cor.startsWith('rgba')) return cor;
      let c = cor.replace('#', '');
      if (c.length === 3) c = c.split('').map(x => x + x).join('');
      if (c.length >= 6) {
        const r = parseInt(c.slice(0, 2), 16) || 250;
        const g = parseInt(c.slice(2, 4), 16) || 204;
        const b = parseInt(c.slice(4, 6), 16) || 21;
        return `rgba(${r}, ${g}, ${b}, ${alpha})`;
      }
      return `rgba(250, 204, 21, ${alpha})`;
    };

    const executarGrifoNoTrecho = (corEscolhida) => {
      if (!ultimaSelecao) return;
      const { numPag, range, folhaTextoEl } = ultimaSelecao;
      const folhaContainer = folhaTextoEl.closest('.ath-pdf-folha-container');
      const ehPdfReal = folhaTextoEl.classList.contains('ath-pdf-text-layer');
      const corGrifo = extrairCorRgbaGrifo(corEscolhida || this.corGrifoAtiva || this.corTinta);

      if (ehPdfReal && folhaContainer) {
        const pdfIdFolha = folhaContainer.dataset.pdfId || this.pdfAtivoId || 'principal';
        const artAlvo = obterArtigoParaMarcacoesDoPdf(art, pdfIdFolha);
        const rectFolha = folhaContainer.getBoundingClientRect();
        const rects = Array.from(range.getClientRects()).filter(r => r.width > 1 && r.height > 1);
        if (!artAlvo.fichamento.grifosPorPagina) artAlvo.fichamento.grifosPorPagina = {};
        if (!Array.isArray(artAlvo.fichamento.grifosPorPagina[numPag])) {
          artAlvo.fichamento.grifosPorPagina[numPag] = [];
        }
        rects.forEach(r => {
          artAlvo.fichamento.grifosPorPagina[numPag].push({
            xPct: Number((((r.left - rectFolha.left) / rectFolha.width) * 100).toFixed(2)),
            yPct: Number((((r.top - rectFolha.top) / rectFolha.height) * 100).toFixed(2)),
            wPct: Number(((r.width / rectFolha.width) * 100).toFixed(2)),
            hPct: Number(((r.height / rectFolha.height) * 100).toFixed(2)),
            cor: corGrifo
          });
        });
        this.renderizarGrifosRetangularesDaPagina(
          folhaContainer.querySelector(`[data-grifos-pag="${numPag}"]`),
          artAlvo,
          numPag
        );
        salvarArtigosEstudo(this.artigos, art);
        this.registrarSnapshotArtigo?.(art);
      } else {
        try {
          const mark = document.createElement('mark');
          mark.className = 'ath-pdf-grifo-texto';
          mark.style.backgroundColor = corGrifo;
          try {
            range.surroundContents(mark);
          } catch (_) {
            const fragment = range.extractContents();
            mark.appendChild(fragment);
            range.insertNode(mark);
          }
          const colEl = folhaTextoEl.querySelector(`[data-colunas-pag="${numPag}"]`) || folhaTextoEl;
          if (colEl && paginasPdf?.[numPag - 1]) {
            paginasPdf[numPag - 1].htmlGrifado = colEl.innerHTML;
            if (art.conteudoPaginasPdf?.[numPag - 1]) {
              art.conteudoPaginasPdf[numPag - 1].htmlGrifado = colEl.innerHTML;
            }
            salvarArtigosEstudo(this.artigos, art);
            this.registrarSnapshotArtigo?.(art);
          }
        } catch (_) {}
      }
      window.getSelection()?.removeAllRanges();
      popSel.hidden = true;
    };

    // Cliques nos chips de cores no popover de seleção
    popSel.querySelectorAll('[data-sel-cor]').forEach(chip => {
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        this.corGrifoAtiva = chip.dataset.selCor;
        popSel.querySelectorAll('[data-sel-cor]').forEach(c => c.classList.toggle('on', c === chip));
        const dot = popSel.querySelector('#athSelCorDotAtivo');
        if (dot) dot.style.background = this.corGrifoAtiva;
        executarGrifoNoTrecho(this.corGrifoAtiva);
      });
    });

    // 1. Grifar Trecho no Texto com a cor ativa
    popSel.querySelector('#athSelBtnGrifar').addEventListener('click', (e) => {
      e.stopPropagation();
      executarGrifoNoTrecho(this.corGrifoAtiva);
    });

    // 2. + Citação Zotero (abre modal elegante preenchido com o trecho e a página)
    popSel.querySelector('#athSelBtnCitar').addEventListener('click', (e) => {
      e.stopPropagation();
      if (!ultimaSelecao) return;
      const { texto, numPag, pagCitacao } = ultimaSelecao;
      popSel.hidden = true;
      window.getSelection()?.removeAllRanges();
      this.abrirModalCitacaoPdf(art, { pagina: numPag, paginaCitacao: pagCitacao, texto });
    });

    // 3. Criar Nota Adesiva na página com o trecho selecionado
    popSel.querySelector('#athSelBtnNota').addEventListener('click', (e) => {
      e.stopPropagation();
      if (!ultimaSelecao) return;
      const { texto, numPag, range, folhaTextoEl } = ultimaSelecao;
      const folhaContainer = folhaTextoEl?.closest?.('.ath-pdf-folha-container');
      const pdfIdFolha = folhaContainer?.dataset?.pdfId || this.pdfAtivoId || 'principal';
      const artAlvo = obterArtigoParaMarcacoesDoPdf(art, pdfIdFolha);
      const origem = folhaContainer ? origemDaSelecaoNaFolha(range, folhaContainer) : null;
      const pos = origem ? posicaoNotaPertoDaOrigem(origem, folhaContainer) : { xPct: 58, yPct: 28 };
      popSel.hidden = true;
      window.getSelection()?.removeAllRanges();
      this.criarNotaAdesivaNaPagina(artAlvo, numPag, pos.xPct, pos.yPct, `"${texto.slice(0, 140)}"`, root, origem ? { origem } : {});
    });

    // 4. Copiar ABNT direto
    popSel.querySelector('#athSelBtnCopiarAbnt').addEventListener('click', (e) => {
      e.stopPropagation();
      if (!ultimaSelecao) return;
      const formatada = `"${ultimaSelecao.texto}" ${formatarCitacaoAbntDoArtigo(art, ultimaSelecao.pagCitacao || ultimaSelecao.numPag)}`;
      navigator.clipboard?.writeText(formatada);
      const btn = popSel.querySelector('#athSelBtnCopiarAbnt span');
      if (btn) {
        const botaoCopiar = popSel.querySelector('#athSelBtnCopiarAbnt');
        btn.innerHTML = `Copiado ${svgIcone('check', 12)}`;
        botaoCopiar?.setAttribute('aria-label', 'Citação ABNT copiada');
        setTimeout(() => {
          btn.textContent = 'Copiar ABNT';
          botaoCopiar?.setAttribute('aria-label', 'Copiar citação ABNT');
          popSel.hidden = true;
        }, 900);
      }
    });

    popSel.querySelector('#athSelBtnTraduzir')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!ultimaSelecao) return;
      const { texto, range: rangeOriginal } = ultimaSelecao;
      const ancora = popSel.getBoundingClientRect();
      const destino = root.querySelector('#athIdiomaTraducao')?.value || 'pt';
      popSel.hidden = true;
      window.getSelection()?.removeAllRanges();
      mostrarBalaoTraducao({
        texto, destino, ancora, rangeOriginal,
        aoSalvarNota: traduzido => salvarTraducaoComoNota(this, root, art, texto, traduzido, destino)
      });
    });
  },

  /** Enquanto o botão da caneta está apertado, a barra acende a Borracha; ao soltar, volta para a ferramenta escolhida. */
  mostrarBorrachaDaCaneta(root, apagando) {
    const acesa = apagando ? 'borracha' : this.ferramentaAtiva;
    root?.querySelectorAll?.('[data-tool]').forEach(b => b.classList.toggle('ativo', b.dataset.tool === acesa));
  },

  /**
   * A primeira vez que uma caneta chega perto da folha, a ferramenta passa do cursor para a Caneta: ela escreve e a mão rola.
   * Só com o Modo Caneta ligado, e nunca depois que a pessoa escolheu o cursor por conta própria.
   */
  perceberCaneta(ev, root) {
    if (ev?.pointerType !== 'pen' || this.canetaDetectada) return false;
    this.canetaDetectada = true;
    if (this.ferramentaAtiva !== 'cursor' || !this.bloquearDedoParaRolar || this.cursorEscolhido) return false;
    this.ferramentaAtiva = 'caneta';
    this.atualizarEstadoFerramentasNoDom(root);
    const oQueFaz = botaoDaCanetaChega() ? 'Ela escreve, a mão rola a página e o botão da caneta apaga.' : 'Ela escreve e a mão rola a página.';
    mostrarAviso(`${oQueFaz} Para voltar a selecionar texto, toque no Cursor.`, { tipo: 'info', titulo: 'Caneta detectada', ms: 7000 });
    return true;
  },

  /** A tinta nítida ocupa memória: só as páginas perto da tela ficam pintadas, as outras pintam ao se aproximar. */
  _vigiarTinta(canvas) {
    if (typeof IntersectionObserver === 'undefined') return;
    canvas._longe = true;
    // a página ainda está sendo montada; quando entrar no palco, o vigia é o dele (a margem só vale para quem rola)
    queueMicrotask(() => {
      const palco = canvas.closest?.('#athEstudioPalco, #athEstudioPalcoSecundarioScroll') || null;
      const dono = palco || this;
      dono._obsTinta ||= new IntersectionObserver((entradas) => entradas.forEach(({ target, isIntersecting }) => {
        if (!isIntersecting) { soltarTinta(target); return; }
        target._longe = false;
        if (!target._temTinta) target._repintar?.();
      }), { root: palco, rootMargin: '100% 0px' });
      dono._obsTinta.observe(canvas);
    });
  },

  /** Começo de um risco: se o anterior ainda não foi salvo, o salvamento espera este acabar, em vez de cair no meio dele. */
  _segurarSalvamento(artReal) {
    const agora = Date.now();
    if (!this._ultimoRisco || agora - this._ultimoRisco >= this._esperaSalvar) this._escrevendoDesde = agora;
    else salvarArtigosEstudoDebounced(this.artigos, 3000, artReal, { soEsta: true });
    adiarEnvioDaBiblioteca();
  },

  /**
   * Fim de um risco. Salvar, copiar a obra para o desfazer e refazer a lista de páginas travavam a tela entre uma letra e outra: salvar
   * espera a caneta descansar (depois de 5 s escrevendo, basta o espaço entre duas palavras) e trata só esta obra, o desfazer guarda só um retrato leve e a lista troca só a contagem.
   */
  _guardarDepoisDoRisco(artReal, numPag, root) {
    this._ultimoRisco = Date.now();
    this._esperaSalvar = this._ultimoRisco - this._escrevendoDesde > 5000 ? 250 : 900;
    salvarArtigosEstudoDebounced(this.artigos, this._esperaSalvar, artReal, { soEsta: true });
    this.registrarSnapshotArtigo(artReal);
    this.atualizarContagemDaPagina?.(root, artReal, numPag);
  },

  inicializarCanvasTinta(canvas, art, numPag, root) {
    if (!canvas) return;
    if (!art.fichamento.tracosPorPagina) art.fichamento.tracosPorPagina = {};
    if (!Array.isArray(art.fichamento.tracosPorPagina[numPag])) {
      art.fichamento.tracosPorPagina[numPag] = [];
    }

    canvas._folha ||= { largura: canvas.width, altura: canvas.height };
    canvas._repintar = () => this.redesenharCanvasTinta(canvas, art, numPag);
    this._vigiarTinta(canvas);
    canvas._repintar();

    let desenhando = false;
    let tracoAtual = null;
    let pontoInicialReta = null;
    let rectCache = null;
    let rafDesenhoPendente = false;
    let areaSuja = null; // o que falta repintar no próximo quadro
    let pontosPintados = 0;
    let previstos = [];
    let areaPrevista = null;
    let pontoPulado = null;

    const pintarPendente = () => {
      rafDesenhoPendente = false;
      let area = areaSuja;
      areaSuja = null;
      if (tracoAtual) {
        const { pontos, espessura } = tracoAtual;
        // os últimos trechos mudam de curva quando chega um ponto novo; a ponta prevista do quadro anterior é apagada
        const ponta = caixaDosPontos(pontos.slice(Math.max(0, pontosPintados - 3)).concat(previstos), espessura);
        area = unirCaixas(unirCaixas(area, ponta), areaPrevista);
        areaPrevista = previstos.length ? caixaDosPontos(pontos.slice(-3).concat(previstos), espessura) : null;
        pontosPintados = pontos.length;
      }
      if (area) this.redesenharCanvasTinta(canvas, art, numPag, { area, vivo: tracoAtual, previstos });
    };

    const agendarRedesenho = (area = null) => {
      areaSuja = unirCaixas(areaSuja, area);
      if (rafDesenhoPendente) return;
      rafDesenhoPendente = true;
      requestAnimationFrame(() => { if (rafDesenhoPendente) pintarPendente(); });
    };

    /** O risco terminou: tira os pontos que sobram e repinta só ele. */
    const concluirTracoAtual = () => {
      if (!tracoAtual) return;
      const tr = tracoAtual;
      const antes = unirCaixas(caixaDoTraco(tr), areaPrevista);
      if (!tr.reta) {
        if (pontoPulado) tr.pontos.push(pontoPulado);
        tr.pontos = simplificarPontos(tr.pontos);
      }
      tracoAtual = null;
      pontoInicialReta = null;
      pontoPulado = null;
      previstos = [];
      areaPrevista = null;
      areaSuja = unirCaixas(areaSuja, unirCaixas(antes, caixaDoTraco(tr)));
    };

    const obterPosicaoNoCanvas = (ev) => {
      const rect = rectCache || canvas.getBoundingClientRect();
      const { largura, altura } = folhaDaTinta(canvas);
      const scaleX = largura / rect.width;
      const scaleY = altura / rect.height;
      return {
        // uma casa decimal: em pixels inteiros a letra miúda saía em degraus
        x: Math.round((ev.clientX - rect.left) * scaleX * 10) / 10,
        y: Math.round((ev.clientY - rect.top) * scaleY * 10) / 10,
        xPct: Math.max(0, Math.min(100, Math.round(((ev.clientX - rect.left) / rect.width) * 100))),
        yPct: Math.max(0, Math.min(100, Math.round(((ev.clientY - rect.top) / rect.height) * 100)))
      };
    };

    let touchPanDedo = null;
    let tracoPointerId = null;
    let usandoBorrachaDireito = false;

    const iniciarTracoTinta = (ev, pos) => {
      pontoInicialReta = { x: pos.x, y: pos.y };
      let espessuraEfetiva = this.ferramentaAtiva === 'marcatexto' ? (this.espessuraMarca || 18) : this.espessuraTinta;
      if (ev.pointerType === 'pen' && typeof ev.pressure === 'number' && ev.pressure > 0.05 && this.ferramentaAtiva === 'caneta') {
        espessuraEfetiva = Math.max(1, Math.round(this.espessuraTinta * (0.6 + ev.pressure * 0.8) * 10) / 10);
      }
      tracoAtual = {
        tipo: this.ferramentaAtiva === 'marcatexto' ? 'marcatexto' : 'caneta',
        reta: Boolean(this.modoLinhaReta || ev.shiftKey),
        cor: this.corTinta,
        espessura: espessuraEfetiva,
        pontos: [{ x: pos.x, y: pos.y }]
      };
      pontosPintados = 0;
      pontoPulado = null;
      // o desfazer/refazer troca tracosPorPagina por uma cópia do histórico, que pode não ter a lista desta página ainda
      if (!art.fichamento.tracosPorPagina) art.fichamento.tracosPorPagina = {};
      if (!Array.isArray(art.fichamento.tracosPorPagina[numPag])) art.fichamento.tracosPorPagina[numPag] = [];
      art.fichamento.tracosPorPagina[numPag].push(tracoAtual);
      agendarRedesenho();
    };

    /** A caneta anda várias posições entre um quadro e outro; o evento só traz a última, as do caminho vêm aqui. */
    const posicoesDoCaminho = (ev) => {
      const lote = ev.getCoalescedEvents?.();
      return lote?.length ? lote : [ev];
    };

    const seguirTraco = (ev) => {
      const { pontos } = tracoAtual;
      posicoesDoCaminho(ev).forEach(e => {
        const { x, y } = obterPosicaoNoCanvas(e);
        const ultimo = pontos[pontos.length - 1];
        const d = Math.hypot(x - ultimo.x, y - ultimo.y);
        if (d >= 1) { pontos.push({ x, y }); pontoPulado = null; } else pontoPulado = d ? { x, y } : null;
      });
      // só na caneta e só o próximo quadro: diminui o atraso entre a ponta e a tinta; estes pontos nunca são guardados
      previstos = ev.pointerType === 'pen'
        ? (ev.getPredictedEvents?.() || []).filter(e => e.timeStamp - ev.timeStamp <= 12).map(e => { const { x, y } = obterPosicaoNoCanvas(e); return { x, y }; })
        : [];
      if (pontoPulado && !previstos.length) previstos = [pontoPulado];
    };

    const apagarNoPonto = (ev, pos) => {
      const folha = canvas.closest?.('.ath-pdf-folha-container') || null;
      const rect = rectCache || canvas.getBoundingClientRect();
      const { largura } = folhaDaTinta(canvas);
      const scale = largura / Math.max(1, rect.width || largura);
      const raioBorracha = Math.max(4, Math.min(8, Math.round(6 * scale)));
      const antes = art.fichamento.tracosPorPagina?.[numPag] || [];
      this.apagarTracosProximos(art, numPag, pos.x, pos.y, raioBorracha, pos, folha, ev.clientX, ev.clientY);
      const depois = art.fichamento.tracosPorPagina?.[numPag] || [];
      if (depois.length === antes.length) return;
      if (canvas._listaPintada === antes) canvas._listaPintada = depois;
      const ficaram = new Set(depois);
      agendarRedesenho(antes.filter(t => !ficaram.has(t)).reduce((caixa, t) => unirCaixas(caixa, caixaDoTraco(t)), null));
    };

    const apagarNoCaminho = (ev) => {
      let ultima = null;
      const lote = posicoesDoCaminho(ev);
      lote.forEach((e, i) => {
        const pos = obterPosicaoNoCanvas(e);
        if (ultima && i < lote.length - 1 && Math.hypot(pos.x - ultima.x, pos.y - ultima.y) < 4) return;
        ultima = pos;
        apagarNoPonto(e, pos);
      });
    };

    const alvoFolha = canvas.closest?.('.ath-pdf-folha-container') || canvas;

    const iniciarBorrachaTemporaria = (ev) => {
      if (desenhando) return false;
      if (ev.target?.closest?.('.ath-pdf-pin, button, input, textarea, select, a, .ath-sel-popover')) {
        return false;
      }
      ev.preventDefault?.();
      this.definirPaginaAtivaSilencioso(numPag, root);
      rectCache = canvas.getBoundingClientRect();
      const pos = obterPosicaoNoCanvas(ev);
      desenhando = true;
      this._segurarSalvamento(art?.__artigoReal || art);
      usandoBorrachaDireito = true;
      this.mostrarBorrachaDaCaneta(root, true);
      tracoPointerId = ev.pointerId;
      // com uma ferramenta de riscar, o traço segue no canvas: soltar o botão sem levantar a caneta volta a escrever
      (this.ferramentaAtiva === 'cursor' ? alvoFolha : canvas).setPointerCapture?.(ev.pointerId);
      apagarNoPonto(ev, pos);
      return true;
    };

    alvoFolha.addEventListener('contextmenu', (ev) => {
      if (ev.target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      ev.preventDefault();
    });

    if (alvoFolha !== canvas) {
      alvoFolha.addEventListener('pointerdown', (ev) => {
        if (!ehBotaoBorracha(ev)) return;
        iniciarBorrachaTemporaria(ev);
      });
      // Com o cursor escolhido a folha rola ao toque: sem isto o navegador tomava o gesto para rolar (ou selecionar
      // texto) e a borracha do botão da caneta parava logo no começo.
      const segurarGesto = (ev) => { if (usandoBorrachaDireito && ev.cancelable) ev.preventDefault(); };
      alvoFolha.addEventListener('touchstart', segurarGesto, { passive: false });
      alvoFolha.addEventListener('touchmove', segurarGesto, { passive: false });
      alvoFolha.addEventListener('pointermove', (ev) => {
        if (!desenhando || !usandoBorrachaDireito || ev.target === canvas) return; // no canvas, quem cuida é o ouvinte dele
        if (tracoPointerId !== null && ev.pointerId !== tracoPointerId) return;
        if (ev.pointerType === 'pen' && !ehBotaoBorracha(ev)) {
          finalizarTraco(ev);
          return;
        }
        ev.preventDefault?.();
        this._ultimoToqueTinta = Date.now();
        apagarNoCaminho(ev);
      });
    }

    canvas.addEventListener('pointerdown', (ev) => {
      // Rejeição de palma: se a caneta já estiver desenhando, ignora toque de dedo/palma
      if (desenhando && ev.pointerType === 'touch') {
        ev.preventDefault?.();
        return;
      }

      if (ehBotaoBorracha(ev)) {
        if (alvoFolha === canvas) {
          iniciarBorrachaTemporaria(ev);
        }
        return;
      }

      // Detector de Caneta estilo Samsung Notes:
      // Se for toque de dedo ('touch') e o modo de caneta exclusiva estiver ativo,
      // permite rolar a página diretamente com 1 dedo pelo palco sem desenhar
      if (ev.pointerType === 'touch' && this.bloquearDedoParaRolar) {
        // o palco desta folha: no lado a lado, o dedo na folha da direita rola a da direita
        const palco = canvas.closest?.('#athEstudioPalcoSecundarioScroll') || root?.querySelector('#athEstudioPalco');
        if (palco && !this._pincaAtiva) {
          const arraste = (palco._arrasteDedo ||= criarArrasteComDeslize(palco)); // um por palco: tocar em outra folha para o deslize
          arraste.segurar(ev.clientX, ev.clientY);
          touchPanDedo = { pointerId: ev.pointerId, arraste };
          canvas.setPointerCapture?.(ev.pointerId);
        }
        return;
      }

      if (ev.pointerType === 'pen') {
        this.canetaDetectada = true;
        touchPanDedo = null; // limpa qualquer pan residual caso o dedo estivesse apoiado
      }
      if (this.ferramentaAtiva === 'cursor') return;

      // Impede o navegador de sequestrar o toque para pan nativo da janela
      ev.preventDefault();
      canvas._longe = false;
      this.definirPaginaAtivaSilencioso(numPag, root);
      rectCache = canvas.getBoundingClientRect();
      const pos = obterPosicaoNoCanvas(ev);

      // Se a ferramenta for "Nota Adesiva", cria o card editável diretamente no ponto clicado
      if (this.ferramentaAtiva === 'nota') {
        this.criarNotaAdesivaNaPagina(art, numPag, pos.xPct, pos.yPct, '', root);
        return;
      }

      if (this.ferramentaAtiva === 'borracha') {
        desenhando = true;
        this._segurarSalvamento(art?.__artigoReal || art);
        tracoPointerId = ev.pointerId;
        canvas.setPointerCapture?.(ev.pointerId);
        apagarNoPonto(ev, pos);
        return;
      }

      // Caneta ou Marca-texto (livre ou Linha Reta)
      desenhando = true;
      this._segurarSalvamento(art?.__artigoReal || art);
      tracoPointerId = ev.pointerId;
      canvas.setPointerCapture?.(ev.pointerId);
      iniciarTracoTinta(ev, pos);
    });

    canvas.addEventListener('pointermove', (ev) => {
      // Rejeição de palma: descarta toque de dedo enquanto caneta desenha
      if (desenhando && ev.pointerType === 'touch') {
        ev.preventDefault?.();
        return;
      }

      // Pan com o dedo quando bloqueio de dedo para desenhar estiver ativo
      if (touchPanDedo && touchPanDedo.pointerId === ev.pointerId) {
        // o segundo dedo encostou: a pinça assume (os dois mexendo na rolagem faziam a página tremer)
        if (this._pincaAtiva) { touchPanDedo.arraste.largar(); touchPanDedo = null; return; }
        touchPanDedo.arraste.mover(ev.clientX, ev.clientY);
        return;
      }

      if (!desenhando) return;
      if (ev.pointerType === 'touch' && this.bloquearDedoParaRolar && !usandoBorrachaDireito) return;

      // Se este evento não é do ponteiro que iniciou o traço, ignora
      if (tracoPointerId !== null && ev.pointerId !== tracoPointerId) return;

      // Evita cancelamento do traço pelo navegador móvel
      ev.preventDefault();
      this._ultimoToqueTinta = Date.now();

      const pos = obterPosicaoNoCanvas(ev);
      let tracoIniciadoAgora = false;
      if (ev.pointerType === 'pen' && this.ferramentaAtiva !== 'borracha') {
        const botaoPressionado = ehBotaoBorracha(ev);
        if (botaoPressionado && !usandoBorrachaDireito) {
          usandoBorrachaDireito = true;
          this.mostrarBorrachaDaCaneta(root, true);
          concluirTracoAtual();
          agendarRedesenho();
        } else if (!botaoPressionado && usandoBorrachaDireito) {
          usandoBorrachaDireito = false;
          this.mostrarBorrachaDaCaneta(root, false);
          if (this.ferramentaAtiva === 'cursor' || this.ferramentaAtiva === 'nota') {
            finalizarTraco(ev);
            return;
          }
          iniciarTracoTinta(ev, pos);
          tracoIniciadoAgora = true;
        }
      }
      if (this.ferramentaAtiva === 'borracha' || usandoBorrachaDireito) {
        apagarNoCaminho(ev);
        return;
      }
      if (!tracoAtual) return;
      if (tracoIniciadoAgora) return;

      // Se Modo Linha Reta estiver ativo ou tecla Shift pressionada, desenha segmento reto com trava ortogonal
      if (this.modoLinhaReta || ev.shiftKey || tracoAtual.reta) {
        const pFim = calcularPontoFinalLinhaReta(pontoInicialReta, pos, 6);
        areaSuja = unirCaixas(areaSuja, unirCaixas(caixaDoTraco(tracoAtual), areaPrevista));
        previstos = [];
        pontoPulado = null;
        pontosPintados = 0;
        tracoAtual.pontos = [
          { x: pontoInicialReta.x, y: pontoInicialReta.y },
          { x: pFim.x, y: pFim.y }
        ];
      } else {
        seguirTraco(ev);
      }
      agendarRedesenho();
    });

    const finalizarTraco = (ev) => {
      if (touchPanDedo && ev && touchPanDedo.pointerId === ev.pointerId) {
        if (ev.type === 'pointercancel' || this._pincaAtiva) touchPanDedo.arraste.largar(); else touchPanDedo.arraste.soltar();
        touchPanDedo = null;
        return;
      }
      // Rejeição de palma: se outro ponteiro (ex: palma da mão) levantou, NÃO finaliza o traço da caneta!
      if (ev && tracoPointerId !== null && ev.pointerId !== tracoPointerId) {
        return;
      }
      if (!desenhando) return;
      desenhando = false;
      if (usandoBorrachaDireito) this.mostrarBorrachaDaCaneta(root, false);
      usandoBorrachaDireito = false;
      tracoPointerId = null;
      concluirTracoAtual();
      rectCache = null;
      pintarPendente();
      this._guardarDepoisDoRisco(art?.__artigoReal || art, numPag, root);
    };

    if (alvoFolha !== canvas) {
      alvoFolha.addEventListener('pointerup', (ev) => {
        if (usandoBorrachaDireito) finalizarTraco(ev);
      });
      alvoFolha.addEventListener('pointercancel', (ev) => {
        if (usandoBorrachaDireito) finalizarTraco(ev);
      });
    }
    canvas.addEventListener('pointerup', finalizarTraco);
    canvas.addEventListener('pointercancel', finalizarTraco);
  }
};
