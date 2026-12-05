// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — bloco "divisor" (fio horizontal) e "espaco": mesma aparência no editor, no PDF e no Word.
 * Fios de revista: fino preto sob o resumo, grosso sob o cabeçalho da revista, tracejado etc.
 */

export const ESTILOS_LINHA_DIVISOR = Object.freeze(['solida', 'tracejada', 'pontilhada', 'dupla']);
const CSS_ESTILO = { solida: 'solid', tracejada: 'dashed', pontilhada: 'dotted', dupla: 'double' };
const DOCX_ESTILO = { solida: 'single', tracejada: 'dashed', pontilhada: 'dotted', dupla: 'double' };

const cor = (c, padrao) => (/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(String(c || '')) ? String(c) : padrao);

/** Propriedades do fio já normalizadas (valores antigos sem campos continuam com o visual de antes). */
export function normalizarDivisor(b = {}) {
  const estilo = ESTILOS_LINHA_DIVISOR.includes(b.estilo_linha) ? b.estilo_linha : 'solida';
  const espessura = Math.min(12, Math.max(0.25, Number(b.espessura_pt) || 0.75));
  return {
    estilo,
    espessura_pt: estilo === 'dupla' ? Math.max(espessura, 2.25) : espessura,
    cor: cor(b.cor, '#CBD5E1'),
    largura_pct: Math.min(100, Math.max(5, Number(b.largura_pct) || 100)),
    alinhamento: ['esquerda', 'centro', 'direita'].includes(b.alinhamento_linha) ? b.alinhamento_linha : 'esquerda',
    espaco_antes_pt: Math.max(0, Number(b.espaco_antes_pt ?? 6)),
    espaco_depois_pt: Math.max(0, Number(b.espaco_depois_pt ?? 6))
  };
}

/** CSS do <hr> do fio. */
export function cssDivisor(b) {
  const d = normalizarDivisor(b);
  const margemLado = d.alinhamento === 'centro' ? 'auto' : (d.alinhamento === 'direita' ? 'auto' : '0');
  const margemDir = d.alinhamento === 'centro' ? 'auto' : '0';
  return `border:0; border-top:${d.espessura_pt}pt ${CSS_ESTILO[d.estilo]} ${d.cor}; width:${d.largura_pct}%; height:0; margin:${d.espaco_antes_pt}pt ${margemDir} ${d.espaco_depois_pt}pt ${margemLado};`;
}

export const htmlDivisor = (b) => `<hr class="ath-divisor" style="${cssDivisor(b)}">`;

/** Parágrafo vazio com borda inferior (o jeito nativo do Word de desenhar um fio). */
export function docxDivisor(b, larguraDxa = 9026) {
  const d = normalizarDivisor(b);
  const sz = Math.max(2, Math.min(96, Math.round(d.espessura_pt * 8)));
  const recuo = Math.round(larguraDxa * (1 - d.largura_pct / 100));
  const ind = recuo > 0 ? (d.alinhamento === 'centro' ? `<w:ind w:left="${Math.round(recuo / 2)}" w:right="${Math.round(recuo / 2)}"/>` : d.alinhamento === 'direita' ? `<w:ind w:left="${recuo}"/>` : `<w:ind w:right="${recuo}"/>`) : '';
  return `<w:p><w:pPr><w:pBdr><w:bottom w:val="${DOCX_ESTILO[d.estilo]}" w:sz="${sz}" w:space="1" w:color="${d.cor.replace('#', '').toUpperCase()}"/></w:pBdr><w:spacing w:before="${Math.round(d.espaco_antes_pt * 20)}" w:after="${Math.round(d.espaco_depois_pt * 20)}" w:line="20" w:lineRule="exact"/>${ind}</w:pPr></w:p>`;
}

export const alturaEspacoPt = (b) => Math.max(0, Number(b?.altura_pt) || 24);
export const htmlEspaco = (b) => `<div class="ath-espaco" style="height:${alturaEspacoPt(b)}pt;"></div>`;
export const docxEspaco = (b) => `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="${Math.max(20, Math.round(alturaEspacoPt(b) * 20))}" w:lineRule="exact"/></w:pPr></w:p>`;
