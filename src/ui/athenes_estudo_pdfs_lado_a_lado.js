// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — UI de Múltiplos PDFs por referência (Original, Tradução, Anotações) e Modo Lado a Lado.
 */
import { escapeHtml } from '../core/athenes_seguranca.js';
import { svgIcone, svgGoogleDrive } from './athenes_icones.js';
import { mostrarAviso } from './athenes_aviso.js';
import { ligarPinca, ligarRodaZoom } from './athenes_gesto_zoom.js';
import { criarFilaDesenho, distanciaDoMeio, escalarPaginasPdf, margemParaGuardar } from './athenes_pdf_fila.js';
import { pouparFolhasLonge } from './athenes_folhas_longe.js';
import { obterTokenOuConectar } from '../core/athenes_drive_sync.js';
import {
  ID_PDF_PRINCIPAL,
  CATEGORIAS_PDF_ANEXO,
  rotuloCategoriaPdf,
  listarTodosPdfsDoArtigo,
  adicionarAnexoPdf,
  buscarAnexoPdfPorId,
  escolherPdfSecundarioPadrao,
  calcularScrollSincronizado,
  carregarPdfJs,
  extrairIdArquivoDrive,
  registrarAnexoPdfLocal,
  garantirPdfDoAnexo,
  garantirPdfDoArtigo,
  salvarArtigosEstudo,
  sincronizarBibliotecaArtigosAgora
} from './athenes_estudo_artigos_dados.js';

/** Modal para anexar um novo PDF à referência (Tradução, Anotações, Apêndice…) via computador ou Google Drive. */
export function abrirModalAdicionarPdfAnexo(view, art) {
  if (!view || !art) return;
  document.getElementById('athModalAnexoPdf')?.remove();

  let categoriaSel = 'traducao';
  const modal = document.createElement('div');
  modal.id = 'athModalAnexoPdf';
  modal.className = 'ath-modal-backdrop';
  modal.innerHTML = `
    <div class="ath-modal" style="max-width:480px; width:94vw;" role="dialog" aria-modal="true" aria-label="Anexar outro PDF a esta referência">
      <div class="ath-modal-head">
        <h3 style="margin:0; display:flex; align-items:center; gap:8px;">
          ${svgIcone('pdf', 16)} Anexar outro PDF nesta referência
        </h3>
        <button type="button" class="ath-btn ath-btn-sm" data-fechar-modal-anexo aria-label="Fechar">${svgIcone('fechar', 14)}</button>
      </div>
      <div class="ath-modal-body" style="display:flex; flex-direction:column; gap:14px; padding:18px 20px 20px;">
        <p style="margin:0; font-size:12.5px; color:var(--pen-ink-soft); line-height:1.45;">
          Vincule uma <strong>Tradução</strong>, caderno de <strong>Anotações</strong> ou <strong>Apêndice</strong> à mesma obra. Você poderá alternar entre eles ou abrir <strong>Lado a lado</strong> com rolagem sincronizada.
        </p>

        <div>
          <label class="ath-fichamento-rotulo" style="display:block; margin-bottom:6px;">Tipo do PDF</label>
          <div class="ath-anexo-cats" style="display:flex; flex-wrap:wrap; gap:6px;">
            ${CATEGORIAS_PDF_ANEXO.map(c => `
              <button type="button" class="glx-btn glx-btn-sm ${c.id === categoriaSel ? 'glx-btn-primary' : 'glx-btn-soft'}" data-cat-pdf="${c.id}">
                ${escapeHtml(c.rotulo)}
              </button>
            `).join('')}
          </div>
        </div>

        <div>
          <label class="ath-fichamento-rotulo" for="athInputRotuloAnexoPdf" style="display:block; margin-bottom:4px;">Nome na aba</label>
          <input type="text" id="athInputRotuloAnexoPdf" class="ath-input" value="Tradução" placeholder="Ex.: Tradução PT-BR, Anotações manuscritas…" style="width:100%;">
        </div>

        <div style="display:flex; flex-wrap:wrap; gap:8px; padding-top:4px;">
          <label class="glx-btn glx-btn-primary glx-btn-sm" style="cursor:pointer; flex:1; justify-content:center; gap:6px;">
            ${svgIcone('upload', 14)} Selecionar PDF no computador
            <input type="file" accept="application/pdf,.pdf" id="athInputArqAnexoPdf" hidden>
          </label>
          <button type="button" class="glx-btn glx-btn-soft glx-btn-sm" id="athBtnAnexoPdfDrive" style="flex:1; justify-content:center; gap:6px;">
            ${svgGoogleDrive(14)} Escolher no Google Drive…
          </button>
        </div>
      </div>
    </div>
  `;

  const fechar = () => modal.remove();
  modal.addEventListener('click', (e) => { if (e.target === modal) fechar(); });
  modal.querySelector('[data-fechar-modal-anexo]')?.addEventListener('click', fechar);

  const inpRotulo = modal.querySelector('#athInputRotuloAnexoPdf');
  let rotuloEditadoManual = false;
  inpRotulo?.addEventListener('input', () => { rotuloEditadoManual = true; });

  modal.querySelectorAll('[data-cat-pdf]').forEach(btn => {
    btn.addEventListener('click', () => {
      categoriaSel = btn.dataset.catPdf;
      modal.querySelectorAll('[data-cat-pdf]').forEach(b => {
        const ativo = b.dataset.catPdf === categoriaSel;
        b.classList.toggle('glx-btn-primary', ativo);
        b.classList.toggle('glx-btn-soft', !ativo);
      });
      if (!rotuloEditadoManual && inpRotulo) {
        inpRotulo.value = rotuloCategoriaPdf(categoriaSel);
      }
    });
  });

  const finalizarAnexo = (anexo) => {
    if (!anexo) return;
    fechar();
    const todos = listarTodosPdfsDoArtigo(art, { incluirPrincipalSempre: false });
    if (todos.length >= 2) {
      view.modoLadoALado = true;
      view.pdfSecundarioId = anexo.id;
    } else {
      view.pdfAtivoId = anexo.id;
    }
    view.renderizar();
    mostrarAviso(`PDF "${anexo.rotulo}" vinculado à referência!`, { tipo: 'sucesso', ms: 3500 });
  };

  modal.querySelector('#athInputArqAnexoPdf')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const rotulo = inpRotulo?.value.trim() || rotuloCategoriaPdf(categoriaSel);
    const anexo = await registrarAnexoPdfLocal(art, file, { rotulo, categoria: categoriaSel });
    finalizarAnexo(anexo);
  });

  modal.querySelector('#athBtnAnexoPdfDrive')?.addEventListener('click', () => {
    const rotulo = inpRotulo?.value.trim() || rotuloCategoriaPdf(categoriaSel);
    fechar();
    view.abrirModalEscolherPdfDoGoogleDrive(async (arq) => {
      const anexo = adicionarAnexoPdf(art, {
        rotulo,
        categoria: categoriaSel,
        driveFileId: arq.id,
        driveFileName: arq.name,
        driveStatus: 'Sincronizado no Google Drive'
      });
      salvarArtigosEstudo(view.artigos, art);
      sincronizarBibliotecaArtigosAgora();
      await garantirPdfDoAnexo(art, anexo);
      const todos = listarTodosPdfsDoArtigo(art, { incluirPrincipalSempre: false });
      if (todos.length >= 2) {
        view.modoLadoALado = true;
        view.pdfSecundarioId = anexo.id;
      } else {
        view.pdfAtivoId = anexo.id;
      }
      view.renderizar();
      mostrarAviso(`PDF "${anexo.rotulo}" vinculado do Google Drive!`, { tipo: 'sucesso', ms: 3500 });
    });
  });

  document.body.appendChild(modal);
}

/** Renderiza a barrinha de abas de PDFs da obra + botão Lado a Lado acima do palco. */
export function renderizarBarraPdfsDoArtigo(barEl, view, art) {
  if (!barEl || !view || !art) return;
  const todos = listarTodosPdfsDoArtigo(art, { incluirPrincipalSempre: true });
  const totalReais = listarTodosPdfsDoArtigo(art, { incluirPrincipalSempre: false }).length;
  const ativoId = view.pdfAtivoId || ID_PDF_PRINCIPAL;
  const podeLadoALado = totalReais >= 2;
  if (!podeLadoALado) view.modoLadoALado = false;

  barEl.innerHTML = `
    <div class="ath-pdf-anexos-abas" role="tablist" aria-label="PDFs vinculados a esta referência">
      ${todos.map((p, idx) => {
        const ativo = String(p.id) === String(ativoId);
        const ehSecundario = Boolean(view.modoLadoALado && String(p.id) === String(view.pdfSecundarioId));
        return `
          ${idx > 0 ? '<span class="ath-pdf-anexo-sep" aria-hidden="true">/</span>' : ''}
          <button type="button" role="tab" aria-selected="${ativo ? 'true' : 'false'}"
            class="ath-pdf-anexo-tab ${ativo ? 'on' : ''} ${ehSecundario ? 'secundario' : ''}"
            data-sel-pdf-tab="${escapeHtml(p.id)}"
            title="${escapeHtml(p.driveFileName || p.rotulo)}">
            ${svgIcone('pdf', 13)}
            <span>${escapeHtml(p.rotulo)}</span>
            ${ehSecundario ? '<em class="ath-pdf-anexo-lado-tag">lado</em>' : ''}
          </button>
        `;
      }).join('')}
      <span class="ath-pdf-anexo-sep" aria-hidden="true">/</span>
      <button type="button" class="ath-pdf-anexo-add" id="athBtnAdicionarPdfAnexoBarra" title="Anexar Tradução, Anotações ou outro PDF nesta mesma referência">
        ${svgIcone('mais', 12)} <span>Anexar PDF</span>
      </button>
    </div>

    ${podeLadoALado ? `
      <div class="ath-pdf-anexos-acoes">
        <button type="button" class="ath-pdf-lado-btn ${view.modoLadoALado ? 'on' : ''}" id="athBtnToggleLadoALado" aria-pressed="${view.modoLadoALado ? 'true' : 'false'}" title="Abrir dois PDFs desta referência lado a lado (ex.: Original e Tradução)">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect x="3" y="4" width="18" height="16" rx="2"/>
            <line x1="12" y1="4" x2="12" y2="20"/>
          </svg>
          <span>Lado a lado</span>
        </button>
      </div>
    ` : ''}
  `;

  barEl.querySelectorAll('[data-sel-pdf-tab]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const novoId = btn.dataset.selPdfTab;
      if (String(novoId) === String(view.pdfAtivoId || ID_PDF_PRINCIPAL)) return;
      view.pdfAtivoId = novoId;
      if (view.modoLadoALado && String(view.pdfSecundarioId) === String(novoId)) {
        const outro = escolherPdfSecundarioPadrao(art, novoId);
        view.pdfSecundarioId = outro ? outro.id : null;
      }
      if (novoId !== ID_PDF_PRINCIPAL) {
        const anexo = buscarAnexoPdfPorId(art, novoId);
        if (anexo && !anexo.pdfBlobUrl) {
          await garantirPdfDoAnexo(art, anexo);
        }
      }
      view.renderizar();
    });
  });

  barEl.querySelector('#athBtnAdicionarPdfAnexoBarra')?.addEventListener('click', () => {
    abrirModalAdicionarPdfAnexo(view, art);
  });

  barEl.querySelector('#athBtnToggleLadoALado')?.addEventListener('click', async () => {
    view.modoLadoALado = !view.modoLadoALado;
    if (view.modoLadoALado) {
      const ativoAtual = view.pdfAtivoId || ID_PDF_PRINCIPAL;
      const atualSec = view.pdfSecundarioId && String(view.pdfSecundarioId) !== String(ativoAtual)
        ? todos.find(p => String(p.id) === String(view.pdfSecundarioId))
        : null;
      const escolhido = atualSec || escolherPdfSecundarioPadrao(art, ativoAtual);
      view.pdfSecundarioId = escolhido ? escolhido.id : null;
      if (escolhido && !escolhido.ehPrincipal) {
        const anexo = buscarAnexoPdfPorId(art, escolhido.id);
        if (anexo && !anexo.pdfBlobUrl) await garantirPdfDoAnexo(art, anexo);
      }
    }
    view.renderizar();
  });
}

/**
 * Devolve um wrapper de `art` cujas camadas de página (`tracosPorPagina`, `notasPagina`, `grifosPorPagina`)
 * apontam dinamicamente para `art.fichamento.porAnexo[anexoId]`, isolando riscos/notas/grifos de cada PDF anexo
 * enquanto preserva `citacoesMarcadas`, Ctrl+Z e metadados unificados na obra.
 */
export function obterArtigoParaMarcacoesDoPdf(art, pdfId) {
  const real = art?.__artigoReal || art;
  if (!real || !pdfId || String(pdfId) === ID_PDF_PRINCIPAL) return real;
  const garantirCamada = () => {
    if (!real.fichamento || typeof real.fichamento !== 'object') {
      real.fichamento = { resumoPessoal: '', metodologiaNotas: '', citacoesMarcadas: [], notasPagina: {}, tracosPorPagina: {}, grifosPorPagina: {} };
    }
    if (!real.fichamento.porAnexo || typeof real.fichamento.porAnexo !== 'object') {
      real.fichamento.porAnexo = {};
    }
    if (!real.fichamento.porAnexo[pdfId]) {
      real.fichamento.porAnexo[pdfId] = { notasPagina: {}, tracosPorPagina: {}, grifosPorPagina: {} };
    }
    const c = real.fichamento.porAnexo[pdfId];
    if (!c.notasPagina) c.notasPagina = {};
    if (!c.tracosPorPagina) c.tracosPorPagina = {};
    if (!c.grifosPorPagina) c.grifosPorPagina = {};
    return c;
  };
  garantirCamada();

  const fichamentoProxy = new Proxy(real.fichamento, {
    get(_target, prop) {
      const f = real.fichamento || {};
      if (prop === 'notasPagina' || prop === 'tracosPorPagina' || prop === 'grifosPorPagina') {
        return garantirCamada()[prop];
      }
      return f[prop];
    },
    set(_target, prop, value) {
      if (prop === 'notasPagina' || prop === 'tracosPorPagina' || prop === 'grifosPorPagina') {
        garantirCamada()[prop] = value;
        return true;
      }
      if (!real.fichamento) real.fichamento = {};
      real.fichamento[prop] = value;
      return true;
    }
  });

  return new Proxy(real, {
    get(target, prop) {
      if (prop === '__artigoReal') return real;
      if (prop === '__pdfId') return String(pdfId);
      if (prop === 'fichamento') return fichamentoProxy;
      return target[prop];
    },
    set(target, prop, value) {
      target[prop] = value;
      return true;
    }
  });
}

/** Abre um documento pdf.js a partir de um Blob URL (reutilizando o cache `view._pdfDocs`). */
async function carregarDocPdfParaPainel(view, blobUrl) {
  if (!blobUrl) return null;
  if (!view._pdfDocs) view._pdfDocs = new Map();
  if (view._pdfDocs.has(blobUrl)) return view._pdfDocs.get(blobUrl);
  const resp = await fetch(blobUrl);
  if (!resp.ok) throw new Error(`Falha ao ler PDF (${resp.status})`);
  const bytes = new Uint8Array(await resp.arrayBuffer());
  const lib = await carregarPdfJs();
  const doc = await lib.getDocument({ data: bytes }).promise;
  const n = doc.numPages;
  const dims = await Promise.all(Array.from({ length: n }, async (_, i) => {
    const v = (await doc.getPage(i + 1)).getViewport({ scale: 1 });
    return { w: v.width, h: v.height };
  }));
  const info = { doc, dims, n };
  view._pdfDocs.set(blobUrl, info);
  return info;
}

/** Renderiza uma página de um PDF no painel secundário (canvas + camada de texto selecionável). */
/** Liga o desenho sob demanda: em fila, a página à vista primeiro; as que ficam longe devolvem a memória (antes nunca devolviam). */
function observarPaginasSecundarias(view, palco, folhas, desenhar, margemPerto) {
  const fila = criarFilaDesenho({ desenhar, distancia: f => distanciaDoMeio(palco, f), dispensar: f => f._tarefaRender?.cancel?.() });
  const perto = new IntersectionObserver((entradas) => {
    entradas.forEach(en => { if (en.isIntersecting) fila.pedir(en.target); else fila.largar(en.target); });
  }, { root: palco, rootMargin: `${margemPerto}px 0px` });
  const longe = new IntersectionObserver((entradas) => {
    entradas.forEach(en => { if (!en.isIntersecting) largarPaginaSecundaria(en.target); });
  }, { root: palco, rootMargin: `${margemParaGuardar()}px 0px` });
  folhas.forEach(f => { perto.observe(f); longe.observe(f); });
  pouparFolhasLonge(palco).observar(folhas);
  return { fila, perto, longe };
}

function largarPaginaSecundaria(folhaEl) {
  const canvas = folhaEl.querySelector('.ath-pdf-sec-canvas');
  if (!canvas || folhaEl.dataset.secPronta !== '1') return;
  folhaEl._tarefaRender?.cancel?.();
  canvas.width = 1; canvas.height = 1;
  folhaEl.dataset.secPronta = '';
}

async function desenharPaginaSecundaria(info, folhaEl, numPag, larguraBase = 620, view = null) {
  if (!folhaEl || folhaEl.dataset.secPronta === '1') return;
  folhaEl.dataset.secPronta = '1';
  try {
    const page = await info.doc.getPage(numPag);
    const dim = info.dims[numPag - 1];
    const escala = larguraBase / dim.w;
    const viewport = page.getViewport({ scale: escala });
    const dpr = Math.max(window.devicePixelRatio || 1, 2);

    const canvas = folhaEl.querySelector('.ath-pdf-sec-canvas');
    if (canvas) {
      canvas.width = Math.round(viewport.width * dpr);
      canvas.height = Math.round(viewport.height * dpr);
      canvas.style.width = `${Math.round(viewport.width)}px`;
      canvas.style.height = `${Math.round(viewport.height)}px`;
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const tarefa = page.render({ canvasContext: ctx, viewport });
      if (view) tarefa.onContinue = seguir => view._desenharDepoisDaPinca(seguir);
      folhaEl._tarefaRender = tarefa;
      try { await tarefa.promise; } finally { if (folhaEl._tarefaRender === tarefa) folhaEl._tarefaRender = null; }
    }
    if (folhaEl.dataset.textoPronto === '1') return; // só o desenho foi largado; o texto continua no lugar
    folhaEl.dataset.textoPronto = '1';

    const camada = folhaEl.querySelector('.ath-pdf-text-layer');
    if (camada) {
      camada.style.setProperty('--scale-factor', String(escala));
      camada.style.setProperty('--total-scale-factor', String(escala));
      const lib = await carregarPdfJs();
      const textContent = await page.getTextContent();
      const camadaPdf = new lib.TextLayer({ textContentSource: textContent, container: camada, viewport });
      await camadaPdf.render();
      let endOfContent = camada.querySelector('.endOfContent');
      if (!endOfContent) {
        endOfContent = document.createElement('div');
        endOfContent.className = 'endOfContent';
        camada.append(endOfContent);
      }
      camada.addEventListener('mousedown', (ev) => {
        if (ev.button !== 0) return;
        const spanTexto = ev.target?.closest?.('span:not(.markedContent)');
        if (!spanTexto || !camada.contains(spanTexto)) {
          ev.preventDefault();
          window.getSelection?.()?.removeAllRanges();
          camada.classList.remove('selecting');
          return;
        }
        let ancora = spanTexto;
        while (ancora && ancora.parentElement && ancora.parentElement !== camada) {
          ancora = ancora.parentElement;
        }
        if (endOfContent && ancora && ancora.parentElement === camada) {
          camada.insertBefore(endOfContent, ancora.nextSibling);
        }
        camada.classList.add('selecting');
      });
    }
  } catch (err) {
    folhaEl.dataset.secPronta = '0';
    if (err?.name === 'RenderingCancelledException') return; // saiu de perto da tela: desenha quando voltar
    console.warn('[Athenes] Falha ao renderizar página no painel lado a lado:', err);
  }
}

/** Monta e sincroniza o painel secundário do modo Lado a Lado (Original ↔ Tradução / Anotações). */
export async function renderizarPalcoSecundarioLadoALado(root, view, art) {
  const splitEl = root?.querySelector('#athPdfPalcoSplit');
  const secWrap = root?.querySelector('#athEstudioPalcoSecundario');
  const palcoPrinc = root?.querySelector('#athEstudioPalco');
  if (!secWrap || !view || !art) return;

  if (!view.modoLadoALado) {
    secWrap.hidden = true;
    secWrap.innerHTML = '';
    splitEl?.classList.remove('ativo');
    return;
  }

  const todos = listarTodosPdfsDoArtigo(art, { incluirPrincipalSempre: false });
  if (todos.length < 2) {
    view.modoLadoALado = false;
    secWrap.hidden = true;
    secWrap.innerHTML = '';
    splitEl?.classList.remove('ativo');
    return;
  }

  const ativoId = view.pdfAtivoId || ID_PDF_PRINCIPAL;
  let secItem = todos.find(p => String(p.id) === String(view.pdfSecundarioId) && String(p.id) !== String(ativoId));
  if (!secItem) {
    secItem = escolherPdfSecundarioPadrao(art, ativoId);
    view.pdfSecundarioId = secItem?.id || null;
  }
  if (!secItem) {
    secWrap.hidden = true;
    splitEl?.classList.remove('ativo');
    return;
  }

  if (view.sincronizarRolagemLadoALado === undefined) view.sincronizarRolagemLadoALado = true;
  secWrap.hidden = false;
  splitEl?.classList.add('ativo');

  const opcoesSec = todos.filter(p => String(p.id) !== String(ativoId));
  secWrap.innerHTML = `
    <div class="ath-pdf-sec-head">
      <div style="display:flex; align-items:center; gap:6px; min-width:0;">
        ${svgIcone('pdf', 13)}
        <select id="athSelectPdfSecundario" class="ath-pdf-sec-select" aria-label="Escolher PDF exibido ao lado">
          ${opcoesSec.map(p => `<option value="${escapeHtml(p.id)}" ${String(p.id) === String(secItem.id) ? 'selected' : ''}>${escapeHtml(p.rotulo)}</option>`).join('')}
        </select>
      </div>
      <div style="display:flex; align-items:center; gap:6px;">
        <button type="button" class="ath-pdf-sec-btn ${view.sincronizarRolagemLadoALado ? 'on' : ''}" id="athBtnSyncScrollLadoALado" aria-pressed="${view.sincronizarRolagemLadoALado ? 'true' : 'false'}" title="Sincronizar rolagem entre Original e Tradução">
          ${svgIcone('sincronizar', 12)} <span>Sincronizar rolagem</span>
        </button>
        <button type="button" class="ath-pdf-sec-btn" id="athBtnFecharLadoALado" title="Fechar visualização lado a lado" aria-label="Fechar lado a lado">
          ${svgIcone('fechar', 12)}
        </button>
      </div>
    </div>
    <div class="ath-pdf-sec-scroll" id="athEstudioPalcoSecundarioScroll">
      <div class="ath-pdf-carregando">Carregando ${escapeHtml(secItem.rotulo)}…</div>
    </div>
  `;

  secWrap.querySelector('#athSelectPdfSecundario')?.addEventListener('change', async (e) => {
    view.pdfSecundarioId = e.target.value;
    const anexo = buscarAnexoPdfPorId(art, view.pdfSecundarioId);
    if (anexo && !anexo.pdfBlobUrl) await garantirPdfDoAnexo(art, anexo);
    view.renderizar();
  });

  secWrap.querySelector('#athBtnSyncScrollLadoALado')?.addEventListener('click', (e) => {
    view.sincronizarRolagemLadoALado = !view.sincronizarRolagemLadoALado;
    e.currentTarget.classList.toggle('on', view.sincronizarRolagemLadoALado);
    e.currentTarget.setAttribute('aria-pressed', view.sincronizarRolagemLadoALado ? 'true' : 'false');
  });

  secWrap.querySelector('#athBtnFecharLadoALado')?.addEventListener('click', () => {
    view.modoLadoALado = false;
    view.renderizar();
  });

  const scrollEl = secWrap.querySelector('#athEstudioPalcoSecundarioScroll');
  if (!scrollEl) return;

  // Garante Blob URL carregada do anexo ou principal
  let blobUrl = secItem.ehPrincipal ? art.pdfBlobUrl : buscarAnexoPdfPorId(art, secItem.id)?.pdfBlobUrl;
  if (!blobUrl) {
    if (secItem.ehPrincipal) {
      await garantirPdfDoArtigo(art);
      blobUrl = art.pdfBlobUrl;
    } else {
      const anexoObj = buscarAnexoPdfPorId(art, secItem.id);
      if (anexoObj) {
        await garantirPdfDoAnexo(art, anexoObj);
        blobUrl = anexoObj.pdfBlobUrl;
      }
    }
  }

  if (!blobUrl) {
    const idDrive = extrairIdArquivoDrive(secItem.driveFileId);
    scrollEl.innerHTML = `
      <div class="ath-pdf-sem-arquivo" style="margin:24px auto;">
        <strong>${escapeHtml(secItem.rotulo)} ainda não carregado neste aparelho</strong>
        <p>Conecte o Google Drive para baixar este PDF automaticamente.</p>
        <div class="ath-pdf-sem-arquivo-acoes">
          <button type="button" class="glx-btn glx-btn-primary glx-btn-sm" data-conectar-sec-drive>${svgIcone('drive', 14)} Conectar Drive e abrir</button>
          ${idDrive ? `<a class="glx-btn glx-btn-soft glx-btn-sm" href="https://drive.google.com/file/d/${encodeURIComponent(idDrive)}/view" target="_blank" rel="noopener noreferrer">${svgIcone('externo', 13)} Abrir no Drive</a>` : ''}
        </div>
      </div>
    `;
    scrollEl.querySelector('[data-conectar-sec-drive]')?.addEventListener('click', async () => {
      try {
        await obterTokenOuConectar();
        if (secItem.ehPrincipal) await garantirPdfDoArtigo(art, { forcarRecarregar: true });
        else {
          const anexoObj = buscarAnexoPdfPorId(art, secItem.id);
          if (anexoObj) await garantirPdfDoAnexo(art, anexoObj, { forcarRecarregar: true });
        }
        renderizarPalcoSecundarioLadoALado(root, view, art);
      } catch (err) {
        mostrarAviso(`Não foi possível conectar ao Google Drive: ${err?.message || err}`, { tipo: 'aviso' });
      }
    });
    return;
  }

  try {
    let info;
    try {
      info = await carregarDocPdfParaPainel(view, blobUrl);
    } catch (_) {
      // Blob URL antiga/revogada de sessão anterior: recarrega automaticamente do IndexedDB ou Google Drive
      if (secItem.ehPrincipal) {
        await garantirPdfDoArtigo(art, { forcarRecarregar: true });
        blobUrl = art.pdfBlobUrl;
      } else {
        const anexoObj = buscarAnexoPdfPorId(art, secItem.id);
        if (anexoObj) {
          await garantirPdfDoAnexo(art, anexoObj, { forcarRecarregar: true });
          blobUrl = anexoObj.pdfBlobUrl;
        }
      }
      if (!blobUrl) throw new Error('Arquivo não disponível neste aparelho. Conecte o Google Drive para baixar.');
      info = await carregarDocPdfParaPainel(view, blobUrl);
    }
    if (!info || !scrollEl.isConnected) return;
    const larguraBase = 794;
    const escalaZoom = (view.zoomPct || 100) / 100;

    scrollEl.innerHTML = '';
    const stack = document.createElement('div');
    stack.className = 'ath-pdf-sec-stack';
    const folhas = [];

    const artSecMarcacoes = obterArtigoParaMarcacoesDoPdf(art, secItem.id);
    for (let i = 0; i < info.n; i++) {
      const numPag = i + 1;
      const dim = info.dims[i];
      const alturaReal = Math.round(larguraBase * dim.h / dim.w);
      const wrap = document.createElement('div');
      wrap.className = 'ath-pdf-pagina-bloco-wrap ath-pdf-sec-pag-wrap';
      wrap.innerHTML = `
        <div class="ath-pdf-etiqueta-pagina ath-pdf-sec-pag-tag">
          <span class="ath-pdf-etiqueta-num">${escapeHtml(secItem.rotulo)} · Página ${numPag}/${info.n}</span>
        </div>
        <div class="ath-pdf-escala" style="--ath-pdf-page-height:${alturaReal}px;">
          <div class="ath-folha-a4 ath-pdf-folha-container ath-pdf-sec-folha" data-sec-pag="${numPag}" data-num-pagina="${numPag}" data-pdf-id="${escapeHtml(secItem.id)}" data-altura-real="${alturaReal}" style="width:${larguraBase}px; height:${alturaReal}px; min-height:${alturaReal}px; max-height:${alturaReal}px; padding:0; flex-shrink:0;">
            <canvas class="ath-pdf-sec-canvas ath-pdf-render-canvas" style="width:${larguraBase}px; height:${alturaReal}px;"></canvas>
            <div class="ath-pdf-grifos-layer" data-grifos-pag="${numPag}"></div>
            <div class="ath-pdf-folha-texto ath-pdf-text-layer" data-texto-pag="${numPag}"></div>
            <canvas class="ath-pdf-ink-canvas" data-canvas-pag="${numPag}" width="${larguraBase}" height="${alturaReal}" style="pointer-events: ${view.ferramentaAtiva === 'cursor' ? 'none' : 'auto'}; cursor: ${view.ferramentaAtiva === 'cursor' ? 'text' : 'crosshair'};"></canvas>
            <div class="ath-pdf-pins-layer" data-pins-pag="${numPag}"></div>
          </div>
        </div>
      `;
      stack.appendChild(wrap);
      folhas.push(wrap.querySelector('.ath-pdf-sec-folha'));
      view.renderizarGrifosRetangularesDaPagina?.(wrap.querySelector(`[data-grifos-pag="${numPag}"]`), artSecMarcacoes, numPag);
      view.renderizarPinsDaPagina?.(wrap.querySelector(`[data-pins-pag="${numPag}"]`), artSecMarcacoes, numPag, root);
      view.inicializarCanvasTinta?.(wrap.querySelector(`canvas[data-canvas-pag="${numPag}"]`), artSecMarcacoes, numPag, root);
    }
    escalarPaginasPdf(stack, escalaZoom);
    scrollEl.appendChild(stack);

    // Ctrl+roda e pinça também sobre o PDF da direita; o zoom vale para os dois
    if (view.criarGestoZoomDoPalco) {
      const gesto = view.criarGestoZoomDoPalco(scrollEl, root);
      ligarRodaZoom(scrollEl, gesto, (atual, ev) => atual + (ev.deltaY < 0 ? 10 : -10));
      ligarPinca(scrollEl, gesto);
    }

    if (typeof IntersectionObserver !== 'undefined') {
      view._obsSec?.disconnect(); view._obsSecLonge?.disconnect(); view._filaSec?.parar();
      const desenhar = f => desenharPaginaSecundaria(info, f, parseInt(f.dataset.secPag, 10) || 1, larguraBase, view);
      const { fila, perto, longe } = observarPaginasSecundarias(view, scrollEl, folhas, desenhar, 700);
      view._obsSec = perto; view._obsSecLonge = longe; view._filaSec = fila;
    } else {
      folhas.forEach((f, idx) => desenharPaginaSecundaria(info, f, idx + 1, larguraBase));
    }

    // Sincronização proporcional de rolagem (Palco Principal ↔ Palco Secundário)
    if (palcoPrinc) {
      const ligarSync = (origem, obterDestino, chaveOrigem) => {
        origem.addEventListener('scroll', () => {
          if (!view.modoLadoALado || !view.sincronizarRolagemLadoALado) return;
          if (view._ladoQueManda && view._ladoQueManda !== chaveOrigem) return;
          const dest = obterDestino();
          if (!dest) return;
          view._ladoQueManda = chaveOrigem;
          const maxO = origem.scrollHeight - origem.clientHeight;
          const maxD = dest.scrollHeight - dest.clientHeight;
          dest.scrollTop = calcularScrollSincronizado(origem.scrollTop, maxO, maxD);
          requestAnimationFrame(() => { if (view._ladoQueManda === chaveOrigem) view._ladoQueManda = null; });
        }, { passive: true });
      };
      // o palco da esquerda continua o mesmo ao reabrir o lado a lado; o da direita é sempre novo
      if (!palcoPrinc.dataset.syncLadoLigado) {
        palcoPrinc.dataset.syncLadoLigado = '1';
        ligarSync(palcoPrinc, () => root.querySelector('#athEstudioPalcoSecundarioScroll'), 'esq');
      }
      ligarSync(scrollEl, () => palcoPrinc, 'dir');
    }
  } catch (err) {
    scrollEl.innerHTML = `<div class="ath-pdf-sem-arquivo" style="margin:24px auto;"><strong>Não foi possível abrir ${escapeHtml(secItem.rotulo)}</strong><p>${escapeHtml(err?.message || err)}</p></div>`;
  }
}

/** Renderiza um PDF anexo (ex.: Tradução ou Anotações) diretamente no palco principal quando sua aba está selecionada. */
export async function renderizarAnexoNoPalcoPrincipal(stack, root, view, art, anexo) {
  if (!stack || !view || !art || !anexo) return;
  const palcoEl = root?.querySelector('#athEstudioPalco');

  if (!anexo.pdfBlobUrl) {
    stack.innerHTML = `<div class="ath-pdf-carregando">Carregando ${escapeHtml(anexo.rotulo)}…</div>`;
    const ok = await garantirPdfDoAnexo(art, anexo);
    if (!ok || !anexo.pdfBlobUrl) {
      const idDrive = extrairIdArquivoDrive(anexo.driveFileId);
      stack.innerHTML = `
        <div class="ath-pdf-sem-arquivo">
          <strong>${escapeHtml(anexo.rotulo)} ainda não carregado neste aparelho</strong>
          <p>Conecte o Google Drive para baixar este PDF anexo ou selecione o arquivo novamente.</p>
          <div class="ath-pdf-sem-arquivo-acoes">
            <button type="button" class="glx-btn glx-btn-primary glx-btn-sm" data-recarregar-anexo-princ>${svgIcone('drive', 14)} Conectar Drive e abrir</button>
            ${idDrive ? `<a class="glx-btn glx-btn-soft glx-btn-sm" href="https://drive.google.com/file/d/${encodeURIComponent(idDrive)}/view" target="_blank" rel="noopener noreferrer">${svgIcone('externo', 13)} Abrir no Drive</a>` : ''}
          </div>
        </div>
      `;
      stack.querySelector('[data-recarregar-anexo-princ]')?.addEventListener('click', async () => {
        try {
          await obterTokenOuConectar();
          await garantirPdfDoAnexo(art, anexo, { forcarRecarregar: true });
          view.renderizar();
        } catch (err) {
          mostrarAviso(`Não foi possível conectar ao Google Drive: ${err?.message || err}`, { tipo: 'aviso' });
        }
      });
      return;
    }
  }

  try {
    let info;
    try {
      info = await carregarDocPdfParaPainel(view, anexo.pdfBlobUrl);
    } catch (_) {
      // Blob URL antiga/revogada de sessão anterior: recarrega automaticamente do IndexedDB ou Google Drive
      const okRec = await garantirPdfDoAnexo(art, anexo, { forcarRecarregar: true });
      if (!okRec || !anexo.pdfBlobUrl) throw new Error('Arquivo não disponível neste aparelho. Conecte o Google Drive para baixar.');
      info = await carregarDocPdfParaPainel(view, anexo.pdfBlobUrl);
    }
    if (!info || !stack.isConnected) return;
    const escalaZoom = (view.zoomPct || 100) / 100; // lido depois de carregar: o zoom pode ter mudado na espera
    anexo.totalPaginas = info.n;
    stack.innerHTML = '';
    const larguraBase = 794;
    const folhas = [];

    const artAnexoMarcacoes = obterArtigoParaMarcacoesDoPdf(art, anexo.id);
    for (let i = 0; i < info.n; i++) {
      const numPag = i + 1;
      const dim = info.dims[i];
      const alturaReal = Math.round(larguraBase * dim.h / dim.w);
      const wrap = document.createElement('div');
      wrap.className = 'ath-pdf-pagina-bloco-wrap';
      wrap.dataset.wrapPagina = String(numPag);
      wrap.innerHTML = `
        <div class="ath-pdf-etiqueta-pagina ${numPag === 1 ? 'ativa' : ''}">
          <span class="ath-pdf-etiqueta-num">${escapeHtml(anexo.rotulo)} · Página ${numPag} de ${info.n}</span>
        </div>
        <div class="ath-pdf-escala" style="--ath-pdf-page-height:${alturaReal}px;">
          <div class="ath-folha-a4 ath-pdf-folha-container" data-num-pagina="${numPag}" data-pdf-id="${escapeHtml(anexo.id)}" data-altura-real="${alturaReal}" style="width:${larguraBase}px; height:${alturaReal}px; min-height:${alturaReal}px; max-height:${alturaReal}px; padding:0; flex-shrink:0; transform:scale(${escalaZoom}); transform-origin:0 0;">
            <canvas class="ath-pdf-sec-canvas ath-pdf-render-canvas" style="width:${larguraBase}px; height:${alturaReal}px;"></canvas>
            <div class="ath-pdf-grifos-layer" data-grifos-pag="${numPag}"></div>
            <div class="ath-pdf-folha-texto ath-pdf-text-layer" data-texto-pag="${numPag}"></div>
            <canvas class="ath-pdf-ink-canvas" data-canvas-pag="${numPag}" width="${larguraBase}" height="${alturaReal}" style="pointer-events: ${view.ferramentaAtiva === 'cursor' ? 'none' : 'auto'}; cursor: ${view.ferramentaAtiva === 'cursor' ? 'text' : 'crosshair'};"></canvas>
            <div class="ath-pdf-pins-layer" data-pins-pag="${numPag}"></div>
          </div>
        </div>
      `;
      stack.appendChild(wrap);
      folhas.push(wrap.querySelector('.ath-pdf-folha-container'));
      view.renderizarGrifosRetangularesDaPagina?.(wrap.querySelector(`[data-grifos-pag="${numPag}"]`), artAnexoMarcacoes, numPag);
      view.renderizarPinsDaPagina?.(wrap.querySelector(`[data-pins-pag="${numPag}"]`), artAnexoMarcacoes, numPag, root);
      view.inicializarCanvasTinta?.(wrap.querySelector(`canvas[data-canvas-pag="${numPag}"]`), artAnexoMarcacoes, numPag, root);
    }

    escalarPaginasPdf(stack, escalaZoom);

    if (typeof IntersectionObserver !== 'undefined' && palcoEl) {
      view._obsPerto?.disconnect(); view._obsLonge?.disconnect(); view._filaPdf?.parar();
      const desenhar = f => desenharPaginaSecundaria(info, f, parseInt(f.dataset.numPagina, 10) || 1, larguraBase, view);
      const { fila, perto, longe } = observarPaginasSecundarias(view, palcoEl, folhas, desenhar, 800);
      view._obsPerto = perto; view._obsLonge = longe; view._filaPdf = fila;
    } else {
      folhas.forEach((f, idx) => desenharPaginaSecundaria(info, f, idx + 1, larguraBase));
    }
  } catch (err) {
    stack.innerHTML = `<div class="ath-pdf-sem-arquivo"><strong>Não foi possível abrir ${escapeHtml(anexo.rotulo)}</strong><p>${escapeHtml(err?.message || err)}</p></div>`;
  }
}
