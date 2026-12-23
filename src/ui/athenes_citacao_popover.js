// SPDX-License-Identifier: GPL-3.0-or-later
/** Controles de citação exibidos apenas no editor, sem afetar a página exportada. */
import { ESTILOS_CITACAO, eEstiloNumerico, estiloDoDocumento, formatarCitacaoTexto, indiceNaLista, urlExternaDaReferencia, destinoLinkCitacao } from '../core/athenes_citacao.js';
import { svgIcone } from './athenes_icones.js';

let fecharAtual = null;

export function fecharPopoverCitacao() {
  fecharAtual?.();
  fecharAtual = null;
}

export function abrirPopoverCitacao({ ancora, referencia, doc, aoAplicar }) {
  fecharPopoverCitacao();
  const estiloDocBruto = estiloDoDocumento(doc).estilo;
  const estiloAtivo = estiloDocBruto === 'zotero' ? 'abnt' : estiloDocBruto;
  const rotuloEstiloDoc = ESTILOS_CITACAO.find(e => e.id === estiloAtivo)?.rotulo || 'ABNT · autor-data';
  const formatoInicial = ancora.dataset.citFormato || (/^[\(\[]/.test(ancora.textContent.trim()) ? 'parentese' : 'narrativa');
  const paginaInicial = ancora.dataset.citPagina || /\bp\.\s*([\d\u2013\-]+)/i.exec(ancora.textContent)?.[1] || '';
  const urlExterna = urlExternaDaReferencia(referencia);
  const hrefAtual = String(ancora.getAttribute('href') || '').trim();
  const urlParaAbrir = /^https?:\/\//i.test(hrefAtual) ? hrefAtual : urlExterna;
  const destinoInicial = /^https?:\/\//i.test(hrefAtual)
    ? 'externo'
    : (hrefAtual.startsWith('#') ? 'referencia' : (hrefAtual ? 'externo' : (urlExterna ? destinoLinkCitacao(doc) : 'nenhum')));
  const painel = document.createElement('div');
  painel.className = 'ath-citacao-popover';
  painel.setAttribute('role', 'dialog');
  painel.setAttribute('aria-label', 'Editar citação');
  const topo = document.createElement('div');
  topo.className = 'ath-citacao-popover-topo';
  const titulo = document.createElement('strong');
  titulo.textContent = 'Editar citação';
  const fechar = document.createElement('button');
  fechar.type = 'button';
  fechar.className = 'ath-citacao-popover-fechar';
  fechar.setAttribute('aria-label', 'Fechar');
  fechar.innerHTML = svgIcone('fechar', 16);
  topo.append(titulo, fechar);
  const obra = document.createElement('p');
  obra.className = 'ath-citacao-popover-obra';
  obra.textContent = referencia.titulo || 'Referência sem título';
  let blocoLink;
  if (urlParaAbrir) {
    blocoLink = document.createElement('a');
    blocoLink.className = 'ath-citacao-popover-link';
    blocoLink.href = urlParaAbrir;
    blocoLink.target = '_blank';
    blocoLink.rel = 'noopener noreferrer';
    const rotuloCurto = urlParaAbrir.replace(/^https?:\/\/(?:www\.)?/i, '');
    const rotuloTipo = /doi\.org\//i.test(urlParaAbrir) ? 'Abrir DOI vinculado' : 'Abrir link da referência';
    blocoLink.innerHTML = `<span class="ath-citacao-popover-link-titulo">${rotuloTipo} ${svgIcone('externo', 14)}</span><span class="ath-citacao-popover-link-url"></span>`;
    blocoLink.querySelector('.ath-citacao-popover-link-url').textContent = rotuloCurto;
    blocoLink.title = `${urlParaAbrir} (dica: Ctrl+Clique na citação abre direto)`;
  } else {
    blocoLink = document.createElement('p');
    blocoLink.className = 'ath-citacao-popover-sem-link';
    blocoLink.textContent = 'Sem DOI ou URL cadastrado nesta referência.';
  }
  const formulario = document.createElement('form');
  formulario.innerHTML = `<label>Formato <select name="formato"><option value="parentese">Entre parênteses</option><option value="narrativa">No texto (narrativa)</option></select></label><label>Página citada <input name="pagina" type="text" inputmode="text" placeholder="Opcional" maxlength="40"></label><label>Destino do link <select name="destinoLink"><option value="externo">${urlExterna ? 'DOI / Link da obra' : 'DOI / Link da obra (usa lista se vazio)'}</option><option value="referencia">Lista de referências</option><option value="nenhum">Sem link</option></select></label><div class="ath-citacao-popover-estilo-doc">Estilo do documento: <b></b></div><div class="ath-citacao-popover-previa" aria-live="polite"></div><button type="submit" class="ath-citacao-popover-aplicar">Aplicar</button>`;
  formulario.querySelector('.ath-citacao-popover-estilo-doc b').textContent = rotuloEstiloDoc;
  formulario.elements.formato.value = formatoInicial;
  formulario.elements.pagina.value = paginaInicial;
  formulario.elements.destinoLink.value = destinoInicial;
  const atualizarPrevia = () => {
    const formato = formulario.elements.formato.value;
    formulario.elements.formato.disabled = eEstiloNumerico(estiloAtivo);
    formulario.querySelector('.ath-citacao-popover-previa').textContent = formatarCitacaoTexto(referencia, {
      estilo: estiloAtivo, formato, pagina: formulario.elements.pagina.value.trim(), indice: indiceNaLista(doc, referencia)
    });
  };
  formulario.addEventListener('input', atualizarPrevia);
  formulario.addEventListener('change', atualizarPrevia);
  formulario.addEventListener('submit', ev => {
    ev.preventDefault();
    aoAplicar({
      estilo: estiloAtivo,
      formato: formulario.elements.formato.value,
      pagina: formulario.elements.pagina.value.trim(),
      destinoLink: formulario.elements.destinoLink.value
    });
    fecharPopoverCitacao();
  });
  painel.append(topo, obra, blocoLink, formulario);
  document.body.appendChild(painel);
  const r = ancora.getBoundingClientRect();
  const w = painel.offsetWidth;
  const h = painel.offsetHeight;
  painel.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - w - 8))}px`;
  painel.style.top = `${r.bottom + h + 8 <= window.innerHeight ? r.bottom + 8 : Math.max(8, r.top - h - 8)}px`;
  const fora = ev => { if (!painel.contains(ev.target) && !ancora.contains(ev.target)) fecharPopoverCitacao(); };
  const escape = ev => { if (ev.key === 'Escape') fecharPopoverCitacao(); };
  fecharAtual = () => {
    document.removeEventListener('pointerdown', fora, true);
    document.removeEventListener('keydown', escape, true);
    painel.remove();
  };
  fechar.addEventListener('click', fecharPopoverCitacao);
  document.addEventListener('pointerdown', fora, true);
  document.addEventListener('keydown', escape, true);
  atualizarPrevia();
  formulario.elements.formato.focus();
  return painel;
}
