// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Controles de "Marcadores e numeração" do estilo de texto.
 * Três escolhas: Nenhum, Marcadores (paleta de símbolos) e Sequência (paleta de formatos: 1. / a) / (i) / 01 –…).
 * Só o estilo de texto tem marcador/numeração: o bloco não sobrescreve nada.
 */
import { CATEGORIAS_SIMBOLOS_MARCADOR, SIMBOLOS_MARCADOR, FORMATOS_SEQUENCIA, rotuloMarcador, simboloValido, corMarcadorValida, normalizarFamiliaSequencia } from '../core/athenes_marcadores.js';

const nomeEstilo = (id) => ({ decimal: 'Números', decimal_zero: 'Números com zero', ordinal: 'Ordinais', lower_alpha: 'Letras minúsculas', upper_alpha: 'Letras maiúsculas', lower_roman: 'Romanos minúsculos', upper_roman: 'Romanos maiúsculos', lower_greek: 'Gregos minúsculos' }[id] || id);
const nomeSep = (id) => ({ ponto: 'com ponto', parentese: 'com parêntese', entre_parenteses: 'entre parênteses', travessao: 'com travessão', colchetes: 'entre colchetes', dois_pontos: 'com dois-pontos', seta: 'com seta', ponto_traco: 'com ponto e travessão' }[id] || id);

/** Seção "Marcadores e numeração" do estilo de texto (ligada por ligarMarcadoresEstilo). */
export function htmlMarcadoresEstilo() {
  const campoNum = (mk, rot, extra) => `<label class="ath-mk-campo">${rot}<input type="number" class="ath-input" data-mk="${mk}" ${extra}></label>`;
  // categorias em lista expansiva: cada uma abre a sua grade de símbolos (a do símbolo escolhido já vem aberta)
  const categorias = CATEGORIAS_SIMBOLOS_MARCADOR.map(c => `<details class="ath-mk-grupo" data-mk-grupo="${c.id}">
      <summary><span>${c.rotulo}</span><small>${c.simbolos.slice(0, 4).join(' ')} · ${c.simbolos.length}</small></summary>
      <div class="ath-mk-grade" role="listbox" aria-label="${c.rotulo}">${c.simbolos.map(s => `<button type="button" class="ath-mk-cel" data-mk-cat="${c.id}" data-mk-simbolo="${s}" title="${c.rotulo} · Marcador ${s}" aria-label="Marcador ${s}">${s}</button>`).join('')}</div>
    </details>`).join('');
  const formatos = FORMATOS_SEQUENCIA.map(f => `<button type="button" class="ath-mk-cel ath-mk-cel-seq" data-mk-estilo="${f.estilo}" data-mk-sep="${f.sep}" title="${nomeEstilo(f.estilo)}, ${nomeSep(f.sep)}">${rotuloMarcador({ tipo: 'numero', estiloNum: f.estilo, separador: f.sep }, 1)}</button>`).join('');
  return `<div id="athMarcadoresEstilo" class="ath-mk">
    <span class="ath-mk-titulo">Marcadores e numeração</span>
    <div class="ath-mk-modos" role="tablist" aria-label="Tipo de marcação">
      <button type="button" role="tab" data-mk-modo="nenhum">Nenhum</button>
      <button type="button" role="tab" data-mk-modo="marcadores">Marcadores</button>
      <button type="button" role="tab" data-mk-modo="sequencia">Sequência</button>
    </div>
    <div class="ath-mk-painel" data-mk-painel="marcadores">
      <div class="ath-mk-grupos" aria-label="Categorias de símbolos (${SIMBOLOS_MARCADOR.length})">${categorias}</div>
      <label class="ath-mk-campo ath-mk-custom-row"><span>Símbolo personalizado (até 2 caracteres)</span><input type="text" class="ath-input" data-mk="simbolo_custom" maxlength="2" placeholder="Ex.: ★"></label>
    </div>
    <div class="ath-mk-painel" data-mk-painel="sequencia">
      <div class="ath-mk-grade ath-mk-grade-seq" role="listbox" aria-label="Formatos de sequência">${formatos}</div>
      <div class="ath-mk-linha">${campoNum('inicio', 'Iniciar em', 'min="1" max="999" step="1"')}${campoNum('nivel', 'Nível', 'min="1" max="5" step="1"')}</div>
      <label class="ath-mk-campo" style="margin-top:6px;">Família da sequência (independente em Títulos)
        <input type="text" class="ath-input" data-mk="familia" list="athMkFamiliasSeq" maxlength="40" placeholder="Texto (padrão) — ex.: Etapas, Apêndices">
        <datalist id="athMkFamiliasSeq"><option value="Texto"></option><option value="Etapas"></option><option value="Apêndices"></option><option value="Anexos"></option></datalist>
      </label>
    </div>
    <div class="ath-mk-painel ath-mk-comum" data-mk-painel="comum">
      <div class="ath-mk-linha">
        <label class="ath-mk-campo">Alinhamento do marcador<select class="ath-select" data-mk="alinhamento"><option value="left">Esquerda</option><option value="center">Centralizado</option><option value="right">Direita</option></select></label>
        ${campoNum('tab', 'Tabulação (cm)', 'min="0.3" max="3" step="0.1"')}
      </div>
      <div class="ath-mk-campo ath-mk-cor">
        <span>Cor do marcador</span>
        <div class="ath-mk-cor-linha">
          <label class="ath-mk-cor-amostra" title="Escolher a cor do marcador"><span class="ath-mk-cor-bola" data-mk-cor-bola><input type="color" data-mk="cor" aria-label="Cor do marcador"></span><span data-mk-cor-texto>Automática</span></label>
          <button type="button" class="ath-mk-cor-auto" data-mk-cor-auto title="Volta à cor padrão">Automática</button>
        </div>
      </div>
    </div>
    <small class="ath-mk-dica">Em caixas de Título, a sequência é global pelo nível da caixa (não reinicia com parágrafos no meio) e aparece no Sumário. Em parágrafos comuns, continua entre blocos seguidos e recomeça quando um bloco sem numeração aparece no meio.</small>
  </div>`;
}

/** Liga os controles ao rascunho do estilo (marcador_* em mm, como no formato do tema). */
export function ligarMarcadoresEstilo(raiz, r, aoMudar) {
  const caixa = raiz.querySelector('#athMarcadoresEstilo');
  if (!caixa) return;
  const q = (n) => caixa.querySelector(`[data-mk="${n}"]`);
  const GLIFOS_ANTIGOS = { circulo: '•', quadrado: '▪', traco: '–', ponto_traco: '·–' };
  q('alinhamento').value = r.marcador_alinhamento || 'left';
  q('inicio').value = r.marcador_inicio ?? 1;
  q('nivel').value = r.marcador_nivel ?? 1;
  if (q('familia')) q('familia').value = r.marcador_familia || '';
  q('tab').value = Math.round((r.marcador_tab_mm ?? 7) / 10 * 100) / 100;
  const corHex = (c) => { const h = corMarcadorValida(c).slice(1); return h.length === 3 ? '#' + h.split('').map(x => x + x).join('') : (h ? '#' + h : ''); };
  q('cor').value = corHex(r.marcador_cor) || '#314F79';

  const modoAtual = () => (!r.marcador_tipo || r.marcador_tipo === 'nenhum') ? 'nenhum' : (r.marcador_tipo === 'numero' ? 'sequencia' : 'marcadores');
  const simboloAtual = () => r.marcador_tipo === 'simbolo' ? r.marcador_simbolo : GLIFOS_ANTIGOS[r.marcador_tipo];

  const desenhar = () => {
    const modo = modoAtual();
    caixa.querySelectorAll('[data-mk-modo]').forEach(b => { const on = b.dataset.mkModo === modo; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
    caixa.querySelector('[data-mk-painel="marcadores"]').hidden = modo !== 'marcadores';
    caixa.querySelector('[data-mk-painel="sequencia"]').hidden = modo !== 'sequencia';
    caixa.querySelector('[data-mk-painel="comum"]').hidden = modo === 'nenhum';
    const cor = corMarcadorValida(r.marcador_cor);
    caixa.querySelector('[data-mk-cor-texto]').textContent = cor || 'Automática';
    caixa.querySelector('.ath-mk-cor-amostra').classList.toggle('auto', !cor);
    caixa.querySelector('[data-mk-cor-bola]').style.background = cor || 'var(--ath-primary, #314F79)';
    caixa.querySelector('[data-mk-cor-auto]').hidden = !cor;
    const sim = simboloAtual();
    if (q('simbolo_custom') && document.activeElement !== q('simbolo_custom')) q('simbolo_custom').value = sim || '';
    caixa.querySelectorAll('[data-mk-simbolo]').forEach(b => { const on = b.dataset.mkSimbolo === sim; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
    caixa.querySelectorAll('[data-mk-estilo]').forEach(b => { const on = modo === 'sequencia' && b.dataset.mkEstilo === (r.marcador_estilo_num || 'decimal') && b.dataset.mkSep === (r.marcador_separador || 'ponto'); b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
  };
  const limparNumeracao = () => { delete r.marcador_estilo_num; delete r.marcador_separador; delete r.marcador_inicio; delete r.marcador_familia; };
  const lerCampos = () => {
    r.marcador_alinhamento = q('alinhamento').value;
    r.marcador_nivel = Math.min(5, Math.max(1, parseInt(q('nivel').value, 10) || 1));
    r.marcador_tab_mm = Math.min(30, Math.max(3, (parseFloat(q('tab').value) || 0.7) * 10));
    if (r.marcador_tipo === 'numero') {
      r.marcador_inicio = Math.max(1, parseInt(q('inicio').value, 10) || 1);
      const fam = normalizarFamiliaSequencia(q('familia')?.value);
      if (fam) r.marcador_familia = fam; else delete r.marcador_familia;
    }
  };
  const concluir = () => { desenhar(); aoMudar?.(); };

  // abre a categoria do símbolo atual (ou a primeira); as outras ficam fechadas até o usuário abrir
  const grupos = [...caixa.querySelectorAll('[data-mk-grupo]')];
  const celAtual = caixa.querySelector(`[data-mk-simbolo="${CSS.escape(simboloAtual() || '')}"]`);
  const grupoAberto = celAtual?.closest('[data-mk-grupo]') || grupos[0];
  if (grupoAberto) grupoAberto.open = true;

  caixa.querySelectorAll('[data-mk-modo]').forEach(b => b.addEventListener('click', () => {
    const modo = b.dataset.mkModo;
    if (modo === 'nenhum') {
      ['tipo', 'simbolo', 'estilo_num', 'separador', 'inicio', 'nivel', 'tab_mm', 'alinhamento', 'cor', 'familia'].forEach(k => delete r[`marcador_${k}`]);
    } else if (modo === 'marcadores') {
      r.marcador_tipo = 'simbolo'; r.marcador_simbolo = simboloAtual() || '•'; limparNumeracao(); lerCampos();
    } else {
      r.marcador_tipo = 'numero'; delete r.marcador_simbolo; r.marcador_estilo_num = r.marcador_estilo_num || 'decimal'; r.marcador_separador = r.marcador_separador || 'ponto'; lerCampos();
    }
    concluir();
  }));
  caixa.querySelectorAll('[data-mk-simbolo]').forEach(b => b.addEventListener('click', () => {
    r.marcador_tipo = 'simbolo'; r.marcador_simbolo = b.dataset.mkSimbolo; limparNumeracao(); lerCampos(); concluir();
  }));
  if (q('simbolo_custom')) {
    q('simbolo_custom').addEventListener('input', () => {
      const sv = simboloValido(q('simbolo_custom').value);
      if (!sv) return;
      r.marcador_tipo = 'simbolo'; r.marcador_simbolo = sv; limparNumeracao(); lerCampos(); concluir();
    });
  }
  caixa.querySelectorAll('[data-mk-estilo]').forEach(b => b.addEventListener('click', () => {
    r.marcador_tipo = 'numero'; delete r.marcador_simbolo; r.marcador_estilo_num = b.dataset.mkEstilo; r.marcador_separador = b.dataset.mkSep; lerCampos(); concluir();
  }));
  q('cor').addEventListener('input', () => { if (modoAtual() === 'nenhum') return; r.marcador_cor = corMarcadorValida(q('cor').value); concluir(); });
  caixa.querySelector('[data-mk-cor-auto]').addEventListener('click', () => { delete r.marcador_cor; q('cor').value = '#314F79'; concluir(); });
  caixa.querySelectorAll('[data-mk]').forEach(el => {
    if (el.dataset.mk === 'simbolo_custom' || el.dataset.mk === 'cor') return;
    el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => { if (modoAtual() === 'nenhum') return; lerCampos(); concluir(); });
  });
  desenhar();
}

