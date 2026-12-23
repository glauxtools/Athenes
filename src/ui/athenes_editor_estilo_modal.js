// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Modal Editor de Estilo Tipográfico
 * Permite editar nome, família tipográfica, tamanho (pt), peso,
 * 7 modos de formato editorial (esquerda, centro, direita, justificado com última linha...),
 * entrelinha, cor, distância entre parágrafos (Enter), recuos e hifenização com prévia ao vivo.
 */

import { svgIcone } from './athenes_icones.js';
import { ptParaMm, mmParaPt, FONTES_SISTEMA, PESOS_FONTE, estiloParaCss, TIPOS_ENTRELINHA, tipoEntrelinhaDoEstilo, aplicarTipoEntrelinha } from '../core/athenes_estilos.js';
import { escapeHtml } from '../core/athenes_seguranca.js';
import { criarSeletorFonte } from './athenes_seletor_fonte.js';
import { htmlMarcadoresEstilo, ligarMarcadoresEstilo } from './athenes_marcadores_ui.js';
import { CAMPOS_MARCADOR } from '../core/athenes_marcadores.js';

const limparMarcadoresRemovidos = (estilo, rascunho) => CAMPOS_MARCADOR.forEach(k => { if (!(k in rascunho)) delete estilo[k]; });
import { AVANCADO_PADRAO, cssAvancadoDosEstilos, classesAvancadasDoBloco, aplicarPalavrasIniciais, normalizarAvancado } from '../core/athenes_estilo_avancado.js';

const LBL = 'font:700 11.5px var(--glx-font); color:#334155; display:flex; flex-direction:column; gap:3px;';
const CHK = 'font-size:12px; font-weight:700; color:#334155;';
const campo = (rot, path, tipo, extra = '') => `<label style="${LBL}">${rot}<input type="${tipo}" class="ath-input" data-av="${path}" ${extra} style="height:34px; line-height:normal;${tipo === 'color' ? 'padding:1px;' : ''}"></label>`;
const marca = (rot, path) => `<label class="rm-chk" style="${CHK}"><input type="checkbox" data-av="${path}"> ${rot}</label>`;
const grupo = (titulo, ativaPath, corpo) => `<fieldset style="border:1px solid #E2E8F0; border-radius:8px; padding:8px 10px; margin:0; display:flex; flex-direction:column; gap:8px;">
  <legend style="font:800 11px var(--glx-font); text-transform:uppercase; letter-spacing:.05em; color:#475569; padding:0 4px;"><label style="cursor:pointer;"><input type="checkbox" data-av="${ativaPath}"> ${titulo}</label></legend>
  <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(120px,1fr)); gap:8px;">${corpo}</div></fieldset>`;

const wcampo = (rot, pw, extra = '', unidade = '') => `<label style="${LBL}">${rot}<span style="display:flex; align-items:center; gap:4px;"><input type="number" class="ath-input" data-pw="${pw}" ${extra} style="height:34px; line-height:normal;">${unidade ? `<span style="font:500 11.5px var(--glx-font); color:var(--pen-ink-soft);">${unidade}</span>` : ''}</span></label>`;
const wselect = (rot, pw, opcoes) => `<label style="${LBL}">${rot}<select class="ath-select" data-pw="${pw}" style="height:34px; line-height:normal;">${opcoes.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>`;
const wgrupo = (titulo, corpo) => `<fieldset style="border:0; border-top:1px solid #D5DDE8; padding:6px 0 0; margin:0;"><legend style="font:700 12px var(--glx-font); color:#1E3A8A; padding:0 6px 0 0;">${titulo}</legend>${corpo}</fieldset>`;

/** Seção "Parágrafo" com os nomes e as unidades da caixa Parágrafo do Word (recuos em cm, espaçamentos em pt). */
export function secaoParagrafoWordHtml() {
  return `<div id="athParagrafoWord" style="display:flex; flex-direction:column; gap:8px;">
    <span style="font:800 11.5px var(--glx-font); text-transform:uppercase; letter-spacing:.05em; color:#475569;">Parágrafo</span>
    ${wgrupo('Recuo', `<div style="display:grid; grid-template-columns:repeat(2,1fr); gap:8px;">
      ${wcampo('Esquerda:', 'esquerda', 'step="0.1" min="0" max="20"', 'cm')}
      ${wselect('Especial:', 'especial', [['nenhum', '(nenhum)'], ['primeira_linha', 'Primeira linha'], ['deslocamento', 'Deslocamento']])}
      ${wcampo('Direita:', 'direita', 'step="0.1" min="0" max="20"', 'cm')}
      ${wcampo('Por:', 'por', 'step="0.1" min="0" max="10"', 'cm')}
    </div>`)}
    ${wgrupo('Espaçamento', `<div style="display:grid; grid-template-columns:repeat(2,1fr); gap:8px;">
      ${wcampo('Antes:', 'antes', 'step="1" min="0" max="200"', 'pt')}
      ${wselect('Espaçamento entre linhas:', 'tipo_linha', TIPOS_ENTRELINHA.map(t => [t.id, t.rotulo]))}
      ${wcampo('Depois:', 'depois', 'step="1" min="0" max="200"', 'pt')}
      ${wcampo('Em:', 'em_linha', 'step="0.05" min="0.5" max="5"', '<span data-pw-unid-linha></span>')}
      ${wcampo('Entre parágrafos (Enter):', 'enter', 'step="1" min="0" max="48"', 'pt')}
    </div>`)}
  </div>`;
}

/** Liga os campos data-pw ao rascunho do estilo; guarda recuos em mm e espaços em pt, como o formato do tema. */
export function ligarParagrafoWord(raiz, r, aoMudar) {
  const q = (n) => raiz.querySelector(`[data-pw="${n}"]`);
  if (!q('esquerda')) return;
  const arred = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
  const cm = (mm) => arred((Number(mm) || 0) / 10);

  const especialAtual = () => (Number(r.recuo_deslocado_mm) > 0 ? 'deslocamento' : Number(r.recuo_primeira_linha_mm) > 0 ? 'primeira_linha' : 'nenhum');
  q('esquerda').value = cm(r.recuo_esquerdo_mm);
  q('direita').value = cm(r.recuo_direito_mm);
  q('especial').value = especialAtual();
  q('por').value = q('especial').value === 'deslocamento' ? cm(r.recuo_deslocado_mm) : cm(r.recuo_primeira_linha_mm);
  q('antes').value = arred(r.espaco_antes_pt || 0, 1);
  q('depois').value = arred(r.espaco_depois_pt || 0, 1);
  q('enter').value = arred(r.espaco_paragrafos_pt ?? 6, 1);

  const sincronizarLinha = () => {
    const tipo = q('tipo_linha').value;
    const emPt = tipo === 'pelo_menos' || tipo === 'exatamente';
    const em = q('em_linha');
    em.disabled = !(emPt || tipo === 'multiplos');
    em.step = emPt ? '0.5' : '0.05';
    em.min = emPt ? '1' : '0.5';
    em.max = emPt ? '400' : '5';
    em.value = emPt ? arred(r.entrelinha_pt || 0, 1) : (tipo === 'multiplos' ? arred(r.entrelinha || 1.15) : '');
    raiz.querySelector('[data-pw-unid-linha]').textContent = emPt ? 'pt' : '';
  };
  q('tipo_linha').value = tipoEntrelinhaDoEstilo(r);
  sincronizarLinha();

  const aplicarRecuoEspecial = () => {
    const esp = q('especial').value;
    const por = Math.max(0, parseFloat(q('por').value) || 0) * 10;
    r.recuo_primeira_linha_mm = esp === 'primeira_linha' ? por : 0;
    r.recuo_deslocado_mm = esp === 'deslocamento' ? por : 0;
    q('por').disabled = esp === 'nenhum';
  };
  q('por').disabled = q('especial').value === 'nenhum';

  const num = (n) => Math.max(0, parseFloat(q(n).value) || 0);
  q('esquerda').addEventListener('input', () => { r.recuo_esquerdo_mm = num('esquerda') * 10; aoMudar?.(); });
  q('direita').addEventListener('input', () => { r.recuo_direito_mm = num('direita') * 10; aoMudar?.(); });
  q('especial').addEventListener('change', () => {
    if (q('especial').value !== 'nenhum' && !(parseFloat(q('por').value) > 0)) q('por').value = 1.25; // padrão do Word: 1,25 cm
    aplicarRecuoEspecial(); aoMudar?.();
  });
  q('por').addEventListener('input', () => { aplicarRecuoEspecial(); aoMudar?.(); });
  q('antes').addEventListener('input', () => { r.espaco_antes_pt = num('antes'); aoMudar?.(); });
  q('depois').addEventListener('input', () => { r.espaco_depois_pt = num('depois'); aoMudar?.(); });
  q('enter').addEventListener('input', () => { r.espaco_paragrafos_pt = num('enter'); aoMudar?.(); });
  q('tipo_linha').addEventListener('change', () => {
    const tipo = q('tipo_linha').value;
    const valor = tipo === 'pelo_menos' || tipo === 'exatamente' ? (r.entrelinha_pt || Math.round((Number(r.tamanho_pt) || 11) * 1.2 * 2) / 2) : r.entrelinha;
    aplicarTipoEntrelinha(r, tipo, valor);
    sincronizarLinha(); aoMudar?.();
  });
  q('em_linha').addEventListener('input', () => {
    const v = parseFloat(q('em_linha').value);
    if (v > 0) { aplicarTipoEntrelinha(r, q('tipo_linha').value, v); aoMudar?.(); }
  });
}

/** Seção "Decorações" (estilos de parágrafo avançados); os valores vêm de data-av="caminho". */
export function secaoAvancadaHtml() {
  return `<div id="athModalAvancado" style="display:flex; flex-direction:column; gap:8px;">
    <style>
      #athModalAvancado input:not([type=checkbox]), #athModalAvancado select { height:28px !important; min-height:0 !important; padding:0 8px !important; border-radius:6px !important; font:500 12px var(--glx-font) !important; color:#1F2733 !important; box-sizing:border-box; width:100%; background:#F8FAFC; border:1px solid #D5DDE8; }
      #athModalAvancado input[type=color] { padding:2px !important; cursor:pointer; }
      #athModalAvancado input[type=checkbox] { appearance:auto !important; -webkit-appearance:checkbox !important; width:14px !important; height:14px !important; min-height:0 !important; padding:0 !important; margin:0 6px 0 0 !important; border-radius:3px !important; vertical-align:-2px; accent-color:#314F79; flex:none; }
      #athModalAvancado label { gap:2px !important; }
      #athModalAvancado .rm-chk { display:inline-flex !important; flex-direction:row !important; align-items:center; gap:0 !important; white-space:nowrap; }
      #athModalAvancado fieldset { padding:6px 10px 8px !important; }
      #athModalAvancado fieldset > div { gap:6px !important; }
      #athModalAvancado legend label { display:inline-flex; flex-direction:row !important; align-items:center; }
    </style>
    ${secaoParagrafoWordHtml()}
    ${htmlMarcadoresEstilo()}
    <span style="font:800 11.5px var(--glx-font); text-transform:uppercase; letter-spacing:.05em; color:#475569;">Decorações do parágrafo</span>
    ${grupo('Barra lateral', 'avancado.barra_lateral.ativa',
      `<label style="${LBL}">Lado<select class="ath-select" data-av="avancado.barra_lateral.lado" style="height:34px; line-height:normal;"><option value="esquerda">Esquerda</option><option value="direita">Direita</option></select></label>
       ${campo('Largura (pt)', 'avancado.barra_lateral.largura_pt', 'number', 'step="0.5" min="0.5" max="24"')}
       ${campo('Distância (mm)', 'avancado.barra_lateral.distancia_mm', 'number', 'step="0.5" min="0" max="20"')}
       ${campo('Cor', 'avancado.barra_lateral.cor', 'color')}
       <label style="${LBL}">Traço<select class="ath-select" data-av="avancado.barra_lateral.estilo" style="height:34px; line-height:normal;"><option value="solida">Sólido</option><option value="tracejada">Tracejado</option><option value="pontilhada">Pontilhado</option></select></label>`)}
    ${grupo('Fundo do bloco', 'avancado.fundo_bloco.ativo',
      `${campo('Cor', 'avancado.fundo_bloco.cor', 'color')}${campo('Preenchimento (mm)', 'avancado.fundo_bloco.preenchimento_mm', 'number', 'step="0.5" min="0" max="15"')}`)}
    ${grupo('Capitular (drop cap)', 'avancado.capitular.ativa',
      `${campo('Linhas', 'avancado.capitular.linhas', 'number', 'step="1" min="2" max="6"')}${campo('Cor', 'avancado.capitular.cor', 'color')}
       ${campo('Peso', 'avancado.capitular.peso', 'number', 'step="100" min="100" max="900"')}${campo('Afastamento (mm)', 'avancado.capitular.afastamento_mm', 'number', 'step="0.5" min="0" max="10"')}`)}
    ${grupo('Palavras iniciais', 'avancado.palavras_iniciais.ativa',
      `${campo('Quantidade', 'avancado.palavras_iniciais.quantidade', 'number', 'step="1" min="1" max="12"')}${campo('Peso', 'avancado.palavras_iniciais.peso', 'number', 'step="100" min="100" max="900"')}
       ${campo('Cor', 'avancado.palavras_iniciais.cor', 'color')}${marca('Caixa alta', 'avancado.palavras_iniciais.caixa_alta')}${marca('Itálico', 'avancado.palavras_iniciais.italico')}`)}
    ${grupo('Primeira linha', 'avancado.primeira_linha.ativa',
      `${campo('Peso', 'avancado.primeira_linha.peso', 'number', 'step="100" min="100" max="900"')}${campo('Cor', 'avancado.primeira_linha.cor', 'color')}
       ${campo('Espaç. letras (em)', 'avancado.primeira_linha.espacamento_letras_em', 'number', 'step="0.01" min="-0.1" max="1"')}${marca('Caixa alta', 'avancado.primeira_linha.caixa_alta')}${marca('Itálico', 'avancado.primeira_linha.italico')}`)}
    ${grupo('Ornamento de fim de texto', 'avancado.ornamento_fim.ativo',
      `${campo('Glifo', 'avancado.ornamento_fim.glifo', 'text', 'maxlength="3"')}${campo('Cor', 'avancado.ornamento_fim.cor', 'color')}
       ${campo('Tamanho (em)', 'avancado.ornamento_fim.tamanho_em', 'number', 'step="0.1" min="0.4" max="3"')}${campo('Afastamento (em)', 'avancado.ornamento_fim.afastamento_em', 'number', 'step="0.1" min="0" max="3"')}
       <div style="grid-column:1 / -1; display:flex; flex-wrap:wrap; gap:4px; padding-top:2px;">${['■', '□', '◆', '◇', '◈', '❖', '✦', '✧', '★', '☆', '❦', '❧', '☙', '※', '⁂', '⁑', '●', '◉', '◎', '§', '¶', '†', '‡', '✿'].map(g => `<button type="button" class="ath-mk-cel" data-ornamento-glifo="${g}" title="Usar ornamento ${g}" style="width:28px;height:28px;font-size:14px;">${g}</button>`).join('')}</div>`)}
  </div>`;
}

const lerCaminho = (o, path) => path.split('.').reduce((x, k) => (x == null ? x : x[k]), o);
function gravarCaminho(o, path, valor) {
  const ks = path.split('.');
  const ultimo = ks.pop();
  const alvo = ks.reduce((x, k) => (x[k] = x[k] && typeof x[k] === 'object' ? x[k] : {}, x[k]), o);
  alvo[ultimo] = valor;
}

/** Liga os campos data-av="caminho" de `raiz` ao rascunho do estilo (valores iniciais e alterações ao vivo). */
export function ligarCamposAvancados(raiz, rascunho, aoMudar) {
  ligarParagrafoWord(raiz, rascunho, aoMudar);
  ligarMarcadoresEstilo(raiz, rascunho, aoMudar);
  raiz.querySelectorAll('[data-av]').forEach(inp => {
    const path = inp.dataset.av;
    const atual = lerCaminho(rascunho, path) ?? lerCaminho({ avancado: AVANCADO_PADRAO }, path); // vazio mostra o valor padrão
    const emMm = inp.hasAttribute('data-pt-em-mm'); // guardado em pt (formato do tema), mostrado em mm
    if (inp.type === 'checkbox') inp.checked = !!atual;
    else if (atual !== undefined && atual !== '') inp.value = emMm ? ptParaMm(atual) : atual;
    else if (emMm) inp.value = 0;
    else if (inp.type === 'color') inp.value = '#314F79';
    inp.addEventListener(inp.type === 'checkbox' || inp.tagName === 'SELECT' ? 'change' : 'input', () => {
      let v;
      if (inp.type === 'checkbox') v = inp.checked;
      else if (inp.type === 'number') v = inp.value === '' ? 0 : (emMm ? mmParaPt(parseFloat(inp.value)) : parseFloat(inp.value));
      else v = inp.value;
      gravarCaminho(rascunho, path, v);
      aoMudar?.();
    });
  });
  raiz.querySelectorAll('[data-ornamento-glifo]').forEach(btn => {
    btn.addEventListener('click', () => {
      const g = btn.dataset.ornamentoGlifo;
      const inp = raiz.querySelector('[data-av="avancado.ornamento_fim.glifo"]');
      if (inp) inp.value = g;
      gravarCaminho(rascunho, 'avancado.ornamento_fim.glifo', g);
      raiz.querySelectorAll('[data-ornamento-glifo]').forEach(b => b.classList.toggle('on', b.dataset.ornamentoGlifo === g));
      aoMudar?.();
    });
  });
  // cada grupo só mostra os campos quando está ativo; desativado fica só o título com a caixa de ativar
  raiz.querySelectorAll('fieldset').forEach(fs => {
    const chave = fs.querySelector('legend input[type=checkbox]');
    const corpo = fs.querySelector(':scope > div');
    if (!chave || !corpo) return;
    const sincronizar = () => { corpo.style.display = chave.checked ? 'grid' : 'none'; fs.style.paddingBottom = chave.checked ? '' : '0'; };
    chave.addEventListener('change', sincronizar);
    sincronizar();
  });
}

/** Grava no estilo o rascunho, com o bloco avançado já saneado (sem nada ativo ele some do estilo). */
export function gravarRascunhoNoEstilo(estilo, rascunho) {
  const av = normalizarAvancado(rascunho.avancado);
  if (av) rascunho.avancado = av; else delete rascunho.avancado;
  if (!rascunho.recuo_direito_mm) delete rascunho.recuo_direito_mm;
  if (!av) delete estilo.avancado;
  limparMarcadoresRemovidos(estilo, rascunho);
  if (!rascunho.recuo_direito_mm) delete estilo.recuo_direito_mm;
  Object.assign(estilo, rascunho);
}

export class ModalEditorEstilo {
  constructor(documento, estilo, opcoes = {}) {
    this.doc = documento;
    this.estiloOriginal = estilo;
    this.onSalvar = opcoes.onSalvar || (() => {});
    this.onFechar = opcoes.onFechar || (() => {});

    // Rascunho clonado
    this.rascunho = JSON.parse(JSON.stringify(estilo || {}));
    if (!this.rascunho.fonte) this.rascunho.fonte = 'nunito';
    if (!this.rascunho.tamanho_pt) this.rascunho.tamanho_pt = 12;
    if (!this.rascunho.peso) this.rascunho.peso = 400;
    if (!this.rascunho.alinhamento) this.rascunho.alinhamento = 'justificado_esquerda';
    if (!this.rascunho.entrelinha) this.rascunho.entrelinha = 1.5;
    if (this.rascunho.espaco_paragrafos_pt === undefined) this.rascunho.espaco_paragrafos_pt = 6;
    if (!this.rascunho.cor) this.rascunho.cor = '#1F2733';
    this.rascunho.avancado = JSON.parse(JSON.stringify(this.rascunho.avancado || {}));
    for (const k of Object.keys(AVANCADO_PADRAO)) this.rascunho.avancado[k] = { ...AVANCADO_PADRAO[k], ...(this.rascunho.avancado[k] || {}) };

    this.backdrop = null;
    this.montar();
  }

  montar() {
    this.backdrop = document.createElement('div');
    this.backdrop.className = 'ath-modal-backdrop';
    this.backdrop.setAttribute('role', 'dialog');
    this.backdrop.setAttribute('aria-modal', 'true');

    const modal = document.createElement('div');
    modal.className = 'ath-modal';
    modal.style.maxWidth = '640px';
    modal.style.width = '94%';
    modal.style.maxHeight = '90vh';
    modal.style.display = 'flex';
    modal.style.flexDirection = 'column';
    modal.style.overflow = 'hidden';

    const r = this.rascunho;
    const alinAtivo = r.alinhamento || 'justificado_esquerda';
    const corAtiva = r.cor || '#1F2733';

    modal.innerHTML = `
      <div class="ath-modal-head" style="display:flex; justify-content:space-between; align-items:center; padding:14px 18px; border-bottom:1px solid #E2E8F0;">
        <div style="display:flex; align-items:center; gap:8px;">
          <span style="color:#314F79;">${svgIcone('lapis', 18)}</span>
          <h2 style="margin:0; font:800 16px var(--glx-font); color:#1E293B;">Editar Estilo: ${escapeHtml(r.nome || 'Estilo')}</h2>
        </div>
        <button type="button" class="ath-btn ath-btn-icon" id="athModalEstiloFechar" title="Fechar">${svgIcone('fechar', 16)}</button>
      </div>

      <div class="ath-modal-corpo" style="padding:16px 20px; overflow-y:auto; display:flex; flex-direction:column; gap:14px; flex:1;">
        <!-- Prévia do Estilo em Tempo Real -->
        <div style="background:#F8FAFC; border:1px solid #CBD5E1; border-radius:10px; padding:14px 16px;">
          <div style="font-size:11px; font-weight:800; color:var(--pen-ink-soft); text-transform:uppercase; margin-bottom:6px;">Prévia do Texto</div>
          <div id="athModalEstiloPrevia" style="min-height:56px; max-height:100px; overflow-y:auto; background:#FFFFFF; border:1px solid #E2E8F0; border-radius:8px; padding:10px 14px; ${estiloParaCss(r)}">
            Este é um exemplo de parágrafo formatado com o estilo <strong>${escapeHtml(r.nome || '')}</strong>. O texto reflete a tipografia, entrelinha, espaçamento e alinhamento em tempo real.
          </div>
        </div>

        <!-- Identificação -->
        <label style="font:700 12px var(--glx-font); color:#334155; display:flex; flex-direction:column; gap:4px;">
          Nome do Estilo
          <input type="text" id="athModalEstiloNome" class="ath-input" value="${escapeHtml(r.nome || '')}" style="height:34px; font-size:12.5px;">
        </label>

        <!-- Fonte e Peso -->
        <div style="display:grid; grid-template-columns: 1fr 1fr; gap:12px;">
          <label style="font:700 12px var(--glx-font); color:#334155; display:flex; flex-direction:column; gap:4px;">
            Família Tipográfica
            <span id="athModalEstiloFonte"></span>
          </label>
          <label style="font:700 12px var(--glx-font); color:#334155; display:flex; flex-direction:column; gap:4px;">
            Peso da Fonte
            <select id="athModalEstiloPeso" class="ath-select" style="height:34px; font-size:12.5px;">
              ${PESOS_FONTE.map(p => `<option value="${p.valor}" ${p.valor === (r.peso || 400) ? 'selected' : ''}>${p.rotulo}</option>`).join('')}
            </select>
          </label>
        </div>

        <!-- Tamanho -->
        <div style="display:grid; grid-template-columns: 1fr; gap:12px;">
          <label style="font:700 12px var(--glx-font); color:#334155; display:flex; flex-direction:column; gap:4px;">
            Tamanho (pt)
            <input type="number" id="athModalEstiloTamanho" class="ath-input" min="6" max="72" step="0.5" value="${r.tamanho_pt || 12}" style="height:34px;">
          </label>
        </div>

        <!-- Formato: itálico, sublinhado, caixa alta e hifenização (ícones sob o tamanho) -->
        <div>
          <span style="display:block; font:800 11.5px var(--glx-font); text-transform:uppercase; letter-spacing:.05em; color:#475569; margin-bottom:6px;">Formato</span>
          <div class="rm-icg ath-fmt-icones" role="group" aria-label="Formato do texto do estilo">
            <button type="button" class="rm-ic-bt ${r.italico ? 'on' : ''}" id="athModalEstiloItalico" aria-pressed="${Boolean(r.italico)}" title="Itálico">${svgIcone('italico', 16)}</button>
            <button type="button" class="rm-ic-bt ${r.sublinhado ? 'on' : ''}" id="athModalEstiloSublinhado" aria-pressed="${Boolean(r.sublinhado)}" title="Sublinhado">${svgIcone('sublinhado', 16)}</button>
            <button type="button" class="rm-ic-bt ath-fmt-txt ${r.caixa_alta ? 'on' : ''}" id="athModalEstiloCaixaAlta" aria-pressed="${Boolean(r.caixa_alta)}" title="Caixa alta: todo o texto em letras maiúsculas">AA</button>
            <button type="button" class="rm-ic-bt ath-fmt-txt ${r.versalete ? 'on' : ''}" id="athModalEstiloVersalete" aria-pressed="${Boolean(r.versalete)}" title="Versalete: minúsculas viram maiúsculas pequenas (títulos de revista: Aʙsᴛʀᴀᴄᴛ)" style="font-variant:small-caps;">Aa</button>
            <button type="button" class="rm-ic-bt ath-fmt-txt ${r.hifenizacao ? 'on' : ''}" id="athModalEstiloHifen" aria-pressed="${Boolean(r.hifenizacao)}" title="Hifenização: divide palavras no fim da linha (a-b)">a-b</button>
          </div>
        </div>

        <!-- 7 Modos de Formato / Alinhamento -->
        <div>
          <span style="display:block; font:800 11.5px var(--glx-font); text-transform:uppercase; letter-spacing:.05em; color:#475569; margin-bottom:6px;">
            Alinhamento (7 modos editoriais)
          </span>
          <div class="rm-icg rm-icg-formato" style="width:100%; box-sizing:border-box;">
            <button type="button" class="rm-ic-bt ${alinAtivo === 'esquerda' ? 'on' : ''}" data-alin="esquerda" title="Alinhar à esquerda">
              ${svgIcone('alinhamento_esq', 16)}
            </button>
            <button type="button" class="rm-ic-bt ${alinAtivo === 'centro' ? 'on' : ''}" data-alin="centro" title="Centralizado">
              ${svgIcone('alinhamento_cen', 16)}
            </button>
            <button type="button" class="rm-ic-bt ${alinAtivo === 'direita' ? 'on' : ''}" data-alin="direita" title="Alinhar à direita">
              ${svgIcone('alinhamento_dir', 16)}
            </button>
            <button type="button" class="rm-ic-bt ${alinAtivo === 'justificado' ? 'on' : ''}" data-alin="justificado" title="Justificado total">
              ${svgIcone('alinhamento_jus', 16)}
            </button>
            <button type="button" class="rm-ic-bt ${alinAtivo === 'justificado_esquerda' ? 'on' : ''}" data-alin="justificado_esquerda" title="Justificado com última linha à esquerda (Padrão ABNT)">
              ${svgIcone('alinhamento_jus_esq', 16)}
            </button>
            <button type="button" class="rm-ic-bt ${alinAtivo === 'justificado_centro' ? 'on' : ''}" data-alin="justificado_centro" title="Justificado com última linha centralizada">
              ${svgIcone('alinhamento_jus_cen', 16)}
            </button>
            <button type="button" class="rm-ic-bt ${alinAtivo === 'justificado_direita' ? 'on' : ''}" data-alin="justificado_direita" title="Justificado com última linha à direita">
              ${svgIcone('alinhamento_jus_dir', 16)}
            </button>
          </div>
        </div>

        <!-- Cor e Opções Adicionais -->
        <div style="display:flex; gap:16px; align-items:center; flex-wrap:wrap; margin-top:2px;">
          <label style="font:700 12px var(--glx-font); color:#334155; display:flex; align-items:center; gap:8px;">
            Cor do Texto:
            <input type="color" id="athModalEstiloCor" value="${corAtiva.startsWith('#') ? corAtiva : '#1F2733'}" style="width:36px; height:28px; border:1px solid #CBD5E1; border-radius:6px; cursor:pointer;">
          </label>
        </div>

        ${secaoAvancadaHtml()}
      </div>

      <div class="ath-modal-rodape" style="display:flex; justify-content:flex-end; gap:8px; padding:12px 18px; border-top:1px solid #E2E8F0; background:#F8FAFC;">
        <button type="button" class="ath-btn" id="athModalEstiloCancelar">Cancelar</button>
        <button type="button" class="ath-btn ath-btn-primary" id="athModalEstiloSalvar" style="font-weight:700;">Salvar Estilo</button>
      </div>
    `;

    this.backdrop.appendChild(modal);
    document.body.appendChild(this.backdrop);

    const previaHtmlBase = modal.querySelector('#athModalEstiloPrevia')?.innerHTML || '';
    const stPrevia = document.createElement('style');
    modal.appendChild(stPrevia);
    const atualizarPrevia = () => {
      const prevEl = modal.querySelector('#athModalEstiloPrevia');
      if (prevEl) {
        const est = { ...this.rascunho, id: '__previa' };
        stPrevia.textContent = cssAvancadoDosEstilos([est]);
        prevEl.className = classesAvancadasDoBloco(est);
        prevEl.innerHTML = aplicarPalavrasIniciais(previaHtmlBase, est);
        prevEl.style.cssText = `min-height:56px; max-height:100px; overflow-y:auto; background:#FFFFFF; border:1px solid #E2E8F0; border-radius:8px; padding:10px 14px; ${estiloParaCss(this.rascunho)}`;
      }
    };

    modal.querySelector('#athModalEstiloNome').addEventListener('input', e => {
      this.rascunho.nome = e.target.value;
      atualizarPrevia();
    });

    modal.querySelector('#athModalEstiloFonte').replaceWith(criarSeletorFonte({
      valor: this.rascunho.fonte || 'nunito', doc: this.doc,
      aoEscolher: (id) => { this.rascunho.fonte = id; atualizarPrevia(); }
    }));

    modal.querySelector('#athModalEstiloPeso').addEventListener('change', e => {
      this.rascunho.peso = parseInt(e.target.value, 10);
      atualizarPrevia();
    });

    modal.querySelector('#athModalEstiloTamanho').addEventListener('input', e => {
      this.rascunho.tamanho_pt = parseFloat(e.target.value) || 12;
      atualizarPrevia();
    });

    modal.querySelector('#athModalEstiloCor').addEventListener('input', e => {
      this.rascunho.cor = e.target.value;
      atualizarPrevia();
    });

    // ícones de formato: alternam o campo no rascunho do estilo
    [['#athModalEstiloItalico', 'italico'], ['#athModalEstiloSublinhado', 'sublinhado'], ['#athModalEstiloCaixaAlta', 'caixa_alta'], ['#athModalEstiloVersalete', 'versalete'], ['#athModalEstiloHifen', 'hifenizacao']].forEach(([id, campo]) => {
      modal.querySelector(id)?.addEventListener('click', (e) => {
        this.rascunho[campo] = !this.rascunho[campo];
        e.currentTarget.classList.toggle('on', Boolean(this.rascunho[campo]));
        e.currentTarget.setAttribute('aria-pressed', String(Boolean(this.rascunho[campo])));
        atualizarPrevia();
      });
    });

    ligarCamposAvancados(modal, this.rascunho, atualizarPrevia);

    modal.querySelectorAll('[data-alin]').forEach(btn => {
      btn.addEventListener('click', () => {
        modal.querySelectorAll('[data-alin]').forEach(b => b.classList.remove('on'));
        btn.classList.add('on');
        this.rascunho.alinhamento = btn.dataset.alin;
        atualizarPrevia();
      });
    });

    const fechar = () => {
      this.backdrop?.remove();
      this.onFechar();
    };

    modal.querySelector('#athModalEstiloFechar').addEventListener('click', fechar);
    modal.querySelector('#athModalEstiloCancelar').addEventListener('click', fechar);

    modal.querySelector('#athModalEstiloSalvar').addEventListener('click', () => {
      // grava o bloco avançado já saneado; sem nada ativo ele some do estilo
      const av = normalizarAvancado(this.rascunho.avancado);
      if (av) this.rascunho.avancado = av; else delete this.rascunho.avancado;
      if (!this.rascunho.recuo_direito_mm) delete this.rascunho.recuo_direito_mm;
      if (this.estiloOriginal) {
        if (!av) delete this.estiloOriginal.avancado;
        limparMarcadoresRemovidos(this.estiloOriginal, this.rascunho);
        if (!this.rascunho.recuo_direito_mm) delete this.estiloOriginal.recuo_direito_mm;
        Object.assign(this.estiloOriginal, this.rascunho);
      }
      this.onSalvar(this.rascunho);
      fechar();
    });
  }
}
