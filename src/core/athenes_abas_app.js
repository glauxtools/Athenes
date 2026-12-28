// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Motor puro de abas no estilo do Cronos (`page_tabs.js`).
 *
 * Mantém uma lista ordenada de abas abertas (Início fixo + Artigos PDF, preparado também para Documentos)
 * com memória de estado por aba (página atual, rolagem, PDF ativo e modo Lado a Lado) e persistência na sessão.
 */

export const CHAVE_STORAGE_ABAS = 'athenes_abas_app_v1';
export const ID_ABA_INICIO = 'inicio';

function gerarIdAba() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `aba_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `aba_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/** Cria o estado inicial das abas (apenas Início ativo, nenhuma aba extra aberta). */
export function criarEstadoAbas() {
  return {
    abas: [], // [{ id, tipo: 'artigo'|'documento', alvoId, titulo, subtitulo, estado: { pagina, scrollTop, pdfAtivoId, modoLadoALado, pdfSecundarioId } }]
    abaAtivaId: ID_ABA_INICIO
  };
}

/** Garante a integridade do estado de abas (remove entradas inválidas ou duplicadas por id). */
export function garantirEstadoAbas(state) {
  if (!state || typeof state !== 'object') return criarEstadoAbas();
  if (!Array.isArray(state.abas)) state.abas = [];
  const vistos = new Set();
  state.abas = state.abas.filter(aba => {
    if (!aba || typeof aba !== 'object' || !aba.id || !aba.alvoId) return false;
    if (vistos.has(aba.id)) return false;
    vistos.add(aba.id);
    if (!aba.estado || typeof aba.estado !== 'object') aba.estado = {};
    return true;
  });
  if (state.abaAtivaId !== ID_ABA_INICIO && !state.abas.some(a => a.id === state.abaAtivaId)) {
    state.abaAtivaId = ID_ABA_INICIO;
  }
  return state;
}

/**
 * Abre um artigo/documento nas abas:
 * - Por padrão reutiliza a aba existente do mesmo `tipo + alvoId` (evitando duplicatas), a menos que `novaAba: true`.
 * - Se `segundoPlano: true`, abre a aba sem tirar o foco da aba atual.
 */
export function abrirAba(state, { tipo = 'artigo', alvoId, titulo = '', subtitulo = '', novaAba = false, segundoPlano = false, estado = {} } = {}) {
  garantirEstadoAbas(state);
  const idAlvo = String(alvoId || '').trim();
  if (!idAlvo) return null;

  let aba = !novaAba
    ? state.abas.find(a => a.tipo === tipo && String(a.alvoId) === idAlvo)
    : null;

  if (!aba) {
    aba = {
      id: gerarIdAba(),
      tipo,
      alvoId: idAlvo,
      titulo: String(titulo || 'Sem título').trim(),
      subtitulo: String(subtitulo || '').trim(),
      estado: { ...(estado || {}) }
    };
    state.abas.push(aba);
  } else {
    if (titulo) aba.titulo = String(titulo).trim();
    if (subtitulo) aba.subtitulo = String(subtitulo).trim();
  }

  if (!segundoPlano) {
    state.abaAtivaId = aba.id;
  }
  return aba;
}

/** Ativa uma aba pelo ID (ou `ID_ABA_INICIO` para voltar à tela inicial sem fechar nada). */
export function ativarAba(state, abaId) {
  garantirEstadoAbas(state);
  if (abaId === ID_ABA_INICIO) {
    state.abaAtivaId = ID_ABA_INICIO;
    return null;
  }
  const encontrada = state.abas.find(a => a.id === abaId) || null;
  if (!encontrada) return null;
  state.abaAtivaId = encontrada.id;
  return encontrada;
}

/** Retorna a aba atualmente ativa (ou `null` quando `Início` está ativo). */
export function obterAbaAtiva(state) {
  garantirEstadoAbas(state);
  if (state.abaAtivaId === ID_ABA_INICIO) return null;
  return state.abas.find(a => a.id === state.abaAtivaId) || null;
}

/** Salva o estado de leitura/rolagem da aba informada (ou da aba ativa). */
export function atualizarEstadoDaAba(state, abaId, parcial = {}) {
  garantirEstadoAbas(state);
  const alvo = state.abas.find(a => a.id === abaId || String(a.alvoId) === String(abaId));
  if (!alvo) return false;
  alvo.estado = { ...(alvo.estado || {}), ...(parcial || {}) };
  if (parcial.titulo) alvo.titulo = String(parcial.titulo).trim();
  if (parcial.subtitulo !== undefined) alvo.subtitulo = String(parcial.subtitulo || '').trim();
  return true;
}

/** Fecha apenas a aba (o artigo/documento continua intacto na biblioteca). Retorna a nova aba ativa (ou null = Início). */
export function fecharAba(state, abaId) {
  garantirEstadoAbas(state);
  const idx = state.abas.findIndex(a => a.id === abaId);
  if (idx < 0) return obterAbaAtiva(state);
  const [removida] = state.abas.splice(idx, 1);
  if (state.abaAtivaId === removida.id) {
    const proxima = state.abas[idx] || state.abas[idx - 1] || null;
    state.abaAtivaId = proxima ? proxima.id : ID_ABA_INICIO;
  }
  return obterAbaAtiva(state);
}

/** Fecha outras abas (`mode: 'outras'`) ou abas à direita (`mode: 'direita'`), igual ao Cronos. */
export function fecharAbasEmLote(state, abaId, modo) {
  garantirEstadoAbas(state);
  if (!['outras', 'direita'].includes(modo)) return false;
  const idx = state.abas.findIndex(a => a.id === abaId);
  if (idx < 0) return false;
  state.abas = state.abas.filter((aba, i) => (modo === 'direita' ? i <= idx : aba.id === abaId));
  if (state.abaAtivaId !== ID_ABA_INICIO && !state.abas.some(a => a.id === state.abaAtivaId)) {
    state.abaAtivaId = state.abas[Math.min(idx, state.abas.length - 1)]?.id || ID_ABA_INICIO;
  }
  return true;
}

/** Carrega o estado das abas da sessão (sessionStorage), tolerando ambientes sem storage. */
export function carregarAbasSessao(storage = typeof sessionStorage !== 'undefined' ? sessionStorage : null) {
  if (!storage) return criarEstadoAbas();
  try {
    const bruto = storage.getItem(CHAVE_STORAGE_ABAS);
    if (!bruto) return criarEstadoAbas();
    return garantirEstadoAbas(JSON.parse(bruto));
  } catch (_) {
    return criarEstadoAbas();
  }
}

/** Salva o estado das abas na sessão (sessionStorage). */
export function salvarAbasSessao(state, storage = typeof sessionStorage !== 'undefined' ? sessionStorage : null) {
  if (!storage || !state) return false;
  try {
    storage.setItem(CHAVE_STORAGE_ABAS, JSON.stringify({
      abas: state.abas || [],
      abaAtivaId: state.abaAtivaId || ID_ABA_INICIO
    }));
    return true;
  } catch (_) {
    return false;
  }
}

let _controladorGlobal = null;
/** Registra o controlador central de abas do AthenesApp (compartilhado entre Dashboard, Editor e Estúdio PDF). */
export function definirControladorAbasApp(ctrl) {
  _controladorGlobal = ctrl || null;
}
/** Retorna o controlador central de abas, se registrado. */
export function obterControladorAbasApp() {
  return _controladorGlobal;
}
