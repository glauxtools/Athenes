/**
 * Contador de palavras e caracteres no editor.
 * - Etiqueta na própria página (canto de baixo à esquerda): total do documento, ou "X de Y" com texto selecionado.
 * - Clique: painel com os números, a meta e a contagem por seção.
 * - "Regras": editor do jeito de contar (predefinições, palavras, caracteres, o que entra, seções, meta e um teste ao vivo).
 * As regras ficam em `doc.contador` e são salvas com o documento.
 */
import {
  CATEGORIAS_CONTADOR, PREDEFINICOES_CONTADOR, UNIDADES_META, REGRAS_PADRAO,
  normalizarRegrasContador, aplicarPredefinicao, identificarPredefinicao,
  contarDocumento, contarTexto, formatarNumeroContador as fmt
} from '../core/athenes_contador.js';
import { estiloDaBibliografia, ordenarReferencias } from '../core/athenes_bibliografia_estilos.js';
import { formatarReferenciaCompleta } from '../core/athenes_bibliografia.js';
import { svgIcone } from './athenes_icones.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const PALAVRAS_POR_MINUTO = 200;
const plural = (n, um, varios) => `${fmt(n)} ${Math.round(n) === 1 ? um : varios}`;

function textoMeta(meta) {
  if (!meta?.ativa) return '';
  const u = UNIDADES_META.find(x => x.id === meta.unidade)?.rotulo.toLowerCase() || 'palavras';
  const faixa = meta.minimo && meta.maximo ? `${fmt(meta.minimo)} a ${fmt(meta.maximo)}`
    : meta.maximo ? `até ${fmt(meta.maximo)}` : `no mínimo ${fmt(meta.minimo)}`;
  return `${faixa} ${u}`;
}

const valorFormatado = (meta) => (meta.unidade === 'laudas' ? fmt(meta.valor, 1) : fmt(meta.valor));
const SITUACAO = { ok: 'dentro da meta', abaixo: 'abaixo do mínimo', acima: 'acima do máximo' };

export class ContadorEditor {
  constructor(ed) {
    this.ed = ed;
    this.selecao = null;
    this.ultimo = null;
    this._t = 0;
    this._raf = 0;
    this.aoMudarSelecao = () => {
      cancelAnimationFrame(this._raf);
      this._raf = requestAnimationFrame(() => this.lerSelecao());
    };
    this.aoTeclar = (e) => {
      if (e.key !== 'Escape') return;
      if (this.modal) { e.stopPropagation(); this.fecharRegras(); } else if (this.painel) this.fecharPainel();
    };
    this.aoClicarFora = (e) => {
      if (!this.painel || this.modal) return;
      if (this.painel.contains(e.target) || this.pill?.contains(e.target)) return;
      this.fecharPainel();
    };
    document.addEventListener('selectionchange', this.aoMudarSelecao);
    document.addEventListener('keydown', this.aoTeclar, true);
    document.addEventListener('mousedown', this.aoClicarFora, true);
  }

  get regras() { return normalizarRegrasContador(this.ed.doc?.contador); }

  salvarRegras(regras, { notificar = false } = {}) {
    if (!this.ed.doc) return;
    this.ed.doc.contador = normalizarRegrasContador(regras);
    this.recalcular();
    if (notificar) this.ed.notificarMudanca?.();
    else this._regrasMudaram = true;
  }

  /** Liga a etiqueta da página depois de cada renderização do editor. */
  montar(root) {
    this.root = root;
    this.pill = root.querySelector('#athContadorFlutuante');
    this.fecharPainel();
    if (!this.pill) return;
    this.pill.addEventListener('click', () => (this.painel ? this.fecharPainel() : this.abrirPainel()));
    this.recalcular();
  }

  agendar() {
    clearTimeout(this._t);
    this._t = setTimeout(() => this.recalcular(), 350);
  }

  textoReferencias = (bloco) => {
    const doc = this.ed.doc;
    const estilo = estiloDaBibliografia(doc, bloco);
    return ordenarReferencias(doc.referencias || [], estilo).map((r, i) => formatarReferenciaCompleta(r, estilo, i + 1));
  };

  totalPaginas() {
    return this.ed.container?.querySelectorAll('#rmPrevPalco [data-pagina-id]').length || (this.ed.doc?.paginas || []).length || 0;
  }

  contar(regras) {
    return contarDocumento(this.ed.doc, regras, { textoReferencias: this.textoReferencias, totalPaginas: this.totalPaginas() });
  }

  recalcular() {
    if (!this.ed.doc) return;
    this.ultimo = this.contar(this.regras);
    this.pintarEtiqueta();
    if (this.painel) this.pintarPainel();
    if (this.modal) this.pintarResumoRegras();
  }

  lerSelecao() {
    const sel = window.getSelection?.();
    const palco = this.ed.container?.querySelector('#rmPrevPalco');
    let nova = null;
    if (sel && !sel.isCollapsed && palco && sel.anchorNode && palco.contains(sel.anchorNode)) {
      const texto = sel.toString();
      if (texto.trim()) nova = contarTexto(texto, this.regras);
    }
    const antes = this.selecao ? `${this.selecao.palavras}/${this.selecao.caracteresComEspacos}` : '';
    const depois = nova ? `${nova.palavras}/${nova.caracteresComEspacos}` : '';
    this.selecao = nova;
    if (antes !== depois) { this.pintarEtiqueta(); if (this.painel) this.pintarPainel(); }
  }

  caracteresPrincipais(c, regras = this.regras) {
    return regras.caracteres.principal === 'sem_espacos' ? c.caracteresSemEspacos : c.caracteresComEspacos;
  }

  pintarEtiqueta() {
    const p = this.pill; const c = this.ultimo;
    if (!p || !c) return;
    const regras = c.regras;
    const sufixo = regras.caracteres.principal === 'sem_espacos' ? 'caract. s/ esp.' : 'caract.';
    let html;
    if (this.selecao) {
      html = `<b>${fmt(this.selecao.palavras)}</b> de ${fmt(c.palavras)}<span class="ath-contador-un">&nbsp;${Math.round(c.palavras) === 1 ? 'palavra' : 'palavras'}</span><span class="ath-contador-car"> · ${fmt(this.caracteresPrincipais(this.selecao, regras))} ${sufixo}</span>`;
    } else {
      html = `<b>${fmt(c.palavras)}</b> ${c.palavras === 1 ? 'palavra' : 'palavras'}<span class="ath-contador-car"> · ${fmt(this.caracteresPrincipais(c, regras))} ${sufixo}</span>`;
    }
    const m = c.meta;
    if (m.ativa) {
      html += `<span class="ath-contador-meta-barra" aria-hidden="true"><i style="width:${Math.round(m.progresso * 100)}%"></i></span>`;
    }
    p.innerHTML = html;
    p.classList.toggle('ath-contador--selecao', !!this.selecao);
    p.dataset.meta = m.ativa ? m.situacao : '';
    const dicaMeta = m.ativa ? ` · Meta: ${textoMeta(m)} (${SITUACAO[m.situacao]})` : '';
    p.title = `Contagem de palavras e caracteres${dicaMeta} · Clique para ver os detalhes e as regras`;
    p.setAttribute('aria-label', `${fmt(c.palavras)} palavras, ${fmt(c.caracteresComEspacos)} caracteres com espaços. Abrir detalhes da contagem`);
  }

  // ───────────── painel de detalhes ─────────────

  abrirPainel() {
    if (!this.pill) return;
    this.recalcular();
    const painel = document.createElement('div');
    painel.className = 'ath-contador-painel';
    painel.setAttribute('role', 'dialog');
    painel.setAttribute('aria-label', 'Contagem do documento');
    this.pill.insertAdjacentElement('afterend', painel);
    this.painel = painel;
    this.pill.setAttribute('aria-expanded', 'true');
    painel.addEventListener('click', (e) => {
      const alvo = e.target.closest('[data-acao]');
      if (!alvo) return;
      if (alvo.dataset.acao === 'fechar') this.fecharPainel();
      if (alvo.dataset.acao === 'regras') this.abrirRegras();
    });
    painel.addEventListener('change', (e) => {
      const chk = e.target.closest('input[data-secao]');
      if (!chk) return;
      const r = this.regras;
      const ex = new Set(r.secoesExcluidas);
      if (chk.checked) ex.delete(chk.dataset.secao); else ex.add(chk.dataset.secao);
      this.salvarRegras({ ...r, secoesExcluidas: [...ex] }, { notificar: true });
    });
    this.pintarPainel();
  }

  fecharPainel() {
    this.painel?.remove();
    this.painel = null;
    this.pill?.setAttribute('aria-expanded', 'false');
  }

  pintarPainel() {
    const c = this.ultimo; const painel = this.painel;
    if (!c || !painel) return;
    const r = c.regras;
    const pre = identificarPredefinicao(r);
    const nomePre = PREDEFINICOES_CONTADOR.find(p => p.id === pre)?.rotulo || 'Personalizado';
    const minutos = Math.max(1, Math.round(c.palavras / PALAVRAS_POR_MINUTO));
    const item = (valor, rotulo, destaque = false) => `<div class="ath-contador-num${destaque ? ' destaque' : ''}"><b>${valor}</b><span>${rotulo}</span></div>`;
    const m = c.meta;
    const sel = this.selecao;
    const rolagem = painel.querySelector('.ath-contador-secoes')?.scrollTop || 0;
    painel.innerHTML = `
      <header>
        <h3>Contagem</h3>
        <button type="button" class="ath-contador-bt" data-acao="regras" title="Editar o jeito de contar" style="display:inline-flex;align-items:center;gap:4px;">${svgIcone('config', 12)} Regras</button>
        <button type="button" class="ath-contador-bt ath-contador-x" data-acao="fechar" aria-label="Fechar">${svgIcone('fechar', 16)}</button>
      </header>
      ${sel ? `<p class="ath-contador-sel">Seleção: <b>${plural(sel.palavras, 'palavra', 'palavras')}</b> · ${fmt(sel.caracteresComEspacos)} caracteres com espaços · ${fmt(sel.caracteresSemEspacos)} sem espaços</p>` : ''}
      <div class="ath-contador-grade">
        ${item(fmt(c.palavras), 'palavras', true)}
        ${item(fmt(c.caracteresComEspacos), 'caracteres com espaços')}
        ${item(fmt(c.caracteresSemEspacos), 'caracteres sem espaços')}
        ${item(fmt(c.paragrafos), 'parágrafos')}
        ${item(fmt(c.paginas), c.paginas === 1 ? 'página' : 'páginas')}
        ${item(fmt(c.laudas, 1), `laudas (${fmt(r.caracteres.caracteresPorLauda)} caract.)`)}
        ${item(`≈ ${minutos} min`, 'de leitura')}
      </div>
      ${m.ativa ? `
        <div class="ath-contador-meta" data-situacao="${m.situacao}">
          <div class="ath-contador-meta-txt"><span>Meta: ${esc(textoMeta(m))}</span><b>${valorFormatado(m)} · ${SITUACAO[m.situacao]}</b></div>
          <div class="ath-contador-meta-barra grande"><i style="width:${Math.round(m.progresso * 100)}%"></i></div>
        </div>` : ''}
      <h4>Por seção <small>(desmarque para não contar)</small></h4>
      <div class="ath-contador-secoes">
        ${c.secoes.map(s => `
          <label class="ath-contador-secao${s.excluida ? ' fora' : ''}">
            <input type="checkbox" data-secao="${esc(s.id)}" ${s.excluida ? '' : 'checked'}>
            <span class="nome">${esc(s.nome)}</span>
            <span class="qt">${plural(s.palavras, 'palavra', 'palavras')}</span>
          </label>`).join('') || '<p class="ath-contador-vazio">Documento sem seções.</p>'}
      </div>
      <footer>Regras: <b>${esc(nomePre)}</b> <button type="button" class="ath-contador-link" data-acao="regras">editar</button></footer>`;
    const lista = painel.querySelector('.ath-contador-secoes');
    if (lista) lista.scrollTop = rolagem;
  }

  // ───────────── editor de regras ─────────────

  abrirRegras() {
    this.fecharRegras();
    this._regrasMudaram = false;
    const fundo = document.createElement('div');
    fundo.className = 'ath-modal-backdrop ath-contador-fundo';
    fundo.setAttribute('role', 'dialog');
    fundo.setAttribute('aria-modal', 'true');
    fundo.setAttribute('aria-label', 'Regras do contador');
    fundo.innerHTML = `
      <div class="ath-modal ath-contador-modal">
        <div class="ath-modal-head">
          <div><h3>Regras do contador</h3><span>Escolha como palavras e caracteres são contados neste documento.</span></div>
          <button type="button" class="rm-ic" data-acao="fechar" title="Fechar" aria-label="Fechar">${svgIcone('fechar', 16)}</button>
        </div>
        <div class="ath-contador-modal-corpo"></div>
        <div class="ath-modal-foot">
          <span class="ath-contador-resumo" aria-live="polite"></span>
          <div class="ath-contador-modal-acoes">
            <button type="button" class="glx-btn glx-btn-soft" data-acao="padrao">Restaurar padrão</button>
            <button type="button" class="glx-btn glx-btn-primary" data-acao="pronto">Pronto</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(fundo);
    this.modal = fundo;
    fundo.addEventListener('mousedown', (e) => { if (e.target === fundo) this.fecharRegras(); });
    fundo.addEventListener('click', (e) => {
      const a = e.target.closest('[data-acao]')?.dataset.acao;
      if (a === 'fechar' || a === 'pronto') this.fecharRegras();
      if (a === 'padrao') {
        const r = this.regras;
        this.salvarRegras({ ...REGRAS_PADRAO, secoesExcluidas: [], meta: { ...r.meta, ativa: false } });
        this.pintarFormRegras();
      }
    });
    fundo.addEventListener('input', (e) => this.lerCampo(e.target));
    fundo.addEventListener('change', (e) => this.lerCampo(e.target, true));
    this.pintarFormRegras();
    fundo.querySelector('input:checked, input, button')?.focus?.();
  }

  fecharRegras() {
    if (!this.modal) return;
    this.modal.remove();
    this.modal = null;
    if (this._regrasMudaram) { this._regrasMudaram = false; this.ed.notificarMudanca?.(); }
  }

  lerCampo(el, final = false) {
    if (!el?.dataset) return;
    if (el.matches('[data-teste]')) { this.pintarTeste(); return; }
    let r = this.regras;
    const ds = el.dataset;
    if (ds.pre) {
      if (!el.checked) return;
      r = aplicarPredefinicao(r, ds.pre);
      this.salvarRegras(r);
      this.pintarFormRegras();
      return;
    }
    if (ds.palavras) r.palavras[ds.palavras] = el.checked;
    else if (ds.caracteres === 'principal') { if (!el.checked) return; r.caracteres.principal = el.value; }
    else if (ds.caracteres === 'caracteresPorLauda') { if (!final && !el.value) return; r.caracteres.caracteresPorLauda = Number(el.value) || 1250; }
    else if (ds.caracteres) r.caracteres[ds.caracteres] = el.checked;
    else if (ds.incluir) r.incluir[ds.incluir] = el.checked;
    else if (ds.secaoRegra) {
      const ex = new Set(r.secoesExcluidas);
      if (el.checked) ex.delete(ds.secaoRegra); else ex.add(ds.secaoRegra);
      r.secoesExcluidas = [...ex];
    } else if (ds.meta === 'ativa') r.meta.ativa = el.checked;
    else if (ds.meta === 'unidade') r.meta.unidade = el.value;
    else if (ds.meta) r.meta[ds.meta] = Math.max(0, Number(el.value) || 0);
    else return;
    r.predefinicao = identificarPredefinicao(r);
    this.salvarRegras(r);
    // os radios de predefinição acompanham a mudança feita à mão
    this.modal?.querySelectorAll('input[data-pre]').forEach(i => { i.checked = i.dataset.pre === r.predefinicao; });
    const pers = this.modal?.querySelector('[data-personalizado]');
    if (pers) pers.hidden = r.predefinicao !== 'personalizado';
    this.modal?.querySelectorAll('[data-meta-campo]').forEach(x => { x.disabled = !r.meta.ativa; });
    this.pintarTeste();
  }

  pintarFormRegras() {
    const corpo = this.modal?.querySelector('.ath-contador-modal-corpo');
    if (!corpo) return;
    const r = this.regras;
    const pre = identificarPredefinicao(r);
    const c = this.ultimo || this.contar(r);
    const chk = (attr, valor, marcado, rotulo, exemplo = '', desativado = false) => `
      <label class="ath-contador-opcao"><input type="checkbox" ${attr}="${valor}" ${marcado ? 'checked' : ''} ${desativado ? 'disabled' : ''}>
        <span>${rotulo}${exemplo ? `<small>${exemplo}</small>` : ''}</span></label>`;
    const teste = corpo.querySelector('[data-teste]')?.value ?? 'A pós-graduação em 2026 — 14,2% dos alunos.';
    corpo.innerHTML = `
      <section>
        <h4>Jeito de contar</h4>
        <div class="ath-contador-pres">
          ${PREDEFINICOES_CONTADOR.map(p => `
            <label class="ath-contador-pre"><input type="radio" name="athContPre" data-pre="${p.id}" ${pre === p.id ? 'checked' : ''}>
              <span><b>${esc(p.rotulo)}</b><small>${esc(p.descricao)}</small></span></label>`).join('')}
          <p class="ath-contador-personalizado" data-personalizado ${pre === 'personalizado' ? '' : 'hidden'}>Personalizado: você mudou alguma opção abaixo.</p>
        </div>
      </section>
      <section>
        <h4>Palavras</h4>
        ${chk('data-palavras', 'hifenizadasComoUma', r.palavras.hifenizadasComoUma, 'Palavra com hífen ou barra conta como uma', '"pós-graduação" = 1 palavra; desmarcado, 2')}
        ${chk('data-palavras', 'contarNumeros', r.palavras.contarNumeros, 'Números contam como palavras', '"2026", "14,2%"')}
        ${chk('data-palavras', 'contarSimbolosSoltos', r.palavras.contarSimbolosSoltos, 'Símbolos soltos contam como palavras', '"—", "&", "%" separados por espaço')}
      </section>
      <section>
        <h4>Caracteres</h4>
        <div class="ath-contador-radios">
          <span>Número na etiqueta:</span>
          <label><input type="radio" name="athContPrinc" data-caracteres="principal" value="com_espacos" ${r.caracteres.principal === 'com_espacos' ? 'checked' : ''}> com espaços</label>
          <label><input type="radio" name="athContPrinc" data-caracteres="principal" value="sem_espacos" ${r.caracteres.principal === 'sem_espacos' ? 'checked' : ''}> sem espaços</label>
        </div>
        ${chk('data-caracteres', 'contarPontuacao', r.caracteres.contarPontuacao, 'Pontuação conta como caractere', 'vírgulas, pontos, aspas, travessões')}
        ${chk('data-caracteres', 'contarQuebrasParagrafo', r.caracteres.contarQuebrasParagrafo, 'Cada quebra de parágrafo conta como um caractere', 'como fazem alguns contadores "de tudo"')}
        <label class="ath-contador-campo">Caracteres por lauda <input type="number" min="1" step="50" data-caracteres="caracteresPorLauda" value="${r.caracteres.caracteresPorLauda}"></label>
      </section>
      <section>
        <h4>O que entra na contagem</h4>
        ${chk('data-incluir', 'corpo', true, 'Corpo do texto', `${plural(c.porCategoria.corpo.palavras, 'palavra', 'palavras')} · sempre conta`, true)}
        ${CATEGORIAS_CONTADOR.map(cat => chk('data-incluir', cat.id, r.incluir[cat.id], cat.rotulo, plural(c.porCategoria[cat.id]?.palavras || 0, 'palavra', 'palavras'))).join('')}
      </section>
      <section>
        <h4>Seções contadas</h4>
        ${(this.ed.doc?.secoes || []).map(s => chk('data-secao-regra', esc(s.id), !r.secoesExcluidas.includes(s.id), esc(s.nome || 'Seção'))).join('') || '<p class="ath-contador-vazio">Documento sem seções.</p>'}
      </section>
      <section>
        <h4>Meta</h4>
        ${chk('data-meta', 'ativa', r.meta.ativa, 'Acompanhar uma meta', 'a etiqueta ganha uma barrinha e fica laranja fora da faixa')}
        <div class="ath-contador-meta-campos">
          <label class="ath-contador-campo">Unidade
            <select data-meta="unidade" data-meta-campo ${r.meta.ativa ? '' : 'disabled'}>
              ${UNIDADES_META.map(u => `<option value="${u.id}" ${r.meta.unidade === u.id ? 'selected' : ''}>${u.rotulo}</option>`).join('')}
            </select></label>
          <label class="ath-contador-campo">Mínimo <input type="number" min="0" data-meta="minimo" data-meta-campo value="${r.meta.minimo || ''}" placeholder="—" ${r.meta.ativa ? '' : 'disabled'}></label>
          <label class="ath-contador-campo">Máximo <input type="number" min="0" data-meta="maximo" data-meta-campo value="${r.meta.maximo || ''}" placeholder="—" ${r.meta.ativa ? '' : 'disabled'}></label>
        </div>
      </section>
      <section class="ath-contador-teste-sec">
        <h4>Teste a regra</h4>
        <textarea data-teste rows="2" spellcheck="false">${esc(teste)}</textarea>
        <p class="ath-contador-teste"></p>
      </section>`;
    this.pintarTeste();
    this.pintarResumoRegras();
  }

  pintarTeste() {
    const out = this.modal?.querySelector('.ath-contador-teste');
    const tx = this.modal?.querySelector('[data-teste]')?.value || '';
    if (!out) return;
    const t = contarTexto(tx, this.regras);
    out.textContent = `${plural(t.palavras, 'palavra', 'palavras')} · ${fmt(t.caracteresComEspacos)} caracteres com espaços · ${fmt(t.caracteresSemEspacos)} sem espaços`;
  }

  pintarResumoRegras() {
    const el = this.modal?.querySelector('.ath-contador-resumo');
    const c = this.ultimo;
    if (!el || !c) return;
    el.textContent = `Com estas regras: ${plural(c.palavras, 'palavra', 'palavras')} · ${fmt(this.caracteresPrincipais(c))} caracteres`;
  }

  destruir() {
    clearTimeout(this._t);
    cancelAnimationFrame(this._raf);
    document.removeEventListener('selectionchange', this.aoMudarSelecao);
    document.removeEventListener('keydown', this.aoTeclar, true);
    document.removeEventListener('mousedown', this.aoClicarFora, true);
    this.fecharRegras();
    this.fecharPainel();
  }
}
