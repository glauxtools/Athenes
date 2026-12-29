// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Armazém de dados do perfil no servidor (um registro protegido por dado, só o dono lê e grava).
 *
 * Serve para o que NÃO é um documento nem um arquivo e antes ficava só no navegador de um computador: a biblioteca de artigos
 * (metadados, notas, destaques), os modelos do usuário etc. O servidor é a fonte da verdade; cada computador lê, mescla com o que
 * tem na memória e grava de volta (com conferência de versão para não pisar em outro computador).
 * Recebe `fetchImpl` (testável sem rede).
 */
import { obterConfigSupabase } from './athenes_colaboracao.js';
import { cabecalhosSupabase, lerSessaoSupabase } from './athenes_supabase_auth.js';

export const PREFIXO_ID_DADOS = '__dados__:';
export const idDoDado = (userId, chave) => `${PREFIXO_ID_DADOS}${userId}:${chave}`;
export const ehRegistroDeDados = (id) => String(id || '').startsWith(PREFIXO_ID_DADOS);

const tabela = (cfg, consulta) => `${cfg.url}/rest/v1/${cfg.tabela}?${consulta}`;
const leiturasPorCliente = new WeakMap();

/**
 * Revalida a versão no servidor antes de reutilizar o conteúdo desta sessão. `semCopia`: quem chama só lê o que recebe (copiar a
 * biblioteca inteira a cada envio travava a tela).
 */
export async function lerConteudoVersionado(cfg, id, fetchImpl, mensagemErro, { semCopia = false } = {}) {
  const entregar = (linha) => (semCopia ? linha : structuredClone(linha));
  const usuario = lerSessaoSupabase()?.user_id;
  if (!usuario) throw new Error('Sem sessão da nuvem protegida.');
  const escopo = JSON.stringify([cfg.url, cfg.tabela, usuario]);
  let cache = leiturasPorCliente.get(fetchImpl);
  if (cache?.escopo !== escopo) {
    cache = { escopo, linhas: new Map() };
    leiturasPorCliente.set(fetchImpl, cache);
  }
  const headers = await cabecalhosSupabase(cfg, { fetchImpl });
  const filtro = `id=eq.${encodeURIComponent(id)}&limit=1`;
  const ler = async (campos) => {
    if (lerSessaoSupabase()?.user_id !== usuario) throw new Error('A conta mudou durante a sincronização.');
    const resp = await fetchImpl(tabela(cfg, `${filtro}&select=${campos}`), { headers, cache: 'no-store' });
    if (!resp.ok) throw new Error(mensagemErro(resp.status));
    const linha = (await resp.json())?.[0] ?? null;
    if (lerSessaoSupabase()?.user_id !== usuario) throw new Error('A conta mudou durante a sincronização.');
    return linha;
  };
  const anterior = cache.linhas.get(id);
  if (anterior?.atualizado_em) {
    const versao = await ler('atualizado_em');
    if (!versao) { cache.linhas.delete(id); return null; }
    if (versao.atualizado_em === anterior.atualizado_em) return entregar(anterior);
  }
  const linha = await ler('conteudo_json,atualizado_em');
  if (linha?.atualizado_em) {
    if (cache.linhas.size >= 8 && !cache.linhas.has(id)) cache.linhas.delete(cache.linhas.keys().next().value);
    cache.linhas.set(id, entregar(linha));
  } else cache.linhas.delete(id);
  return linha;
}

/** O que acabou de ser gravado é o que está no servidor: sem isto, a próxima sincronização baixaria tudo de volta. `versao` é a que o banco devolveu. */
function lembrarGravado(cfg, id, valor, versao, fetchImpl) {
  const cache = leiturasPorCliente.get(fetchImpl);
  if (cache?.escopo !== JSON.stringify([cfg.url, cfg.tabela, lerSessaoSupabase()?.user_id])) return;
  if (versao) cache.linhas.set(id, { conteudo_json: { valor }, atualizado_em: versao }); else cache.linhas.delete(id);
}

function idAtual(chave) {
  const s = lerSessaoSupabase();
  if (!s?.user_id) throw new Error('Sem sessão da nuvem protegida.');
  return idDoDado(s.user_id, chave);
}

/** { valor, versaoLinha } ou null (ainda não existe). Lança sem sessão/erro de rede. */
export async function lerDado(chave, fetchImpl = globalThis.fetch, opcoes = {}) {
  const cfg = obterConfigSupabase();
  const linha = await lerConteudoVersionado(cfg, idAtual(chave), fetchImpl, status => `Não foi possível ler "${chave}" do servidor (${status}).`, opcoes);
  return linha ? { valor: linha.conteudo_json?.valor ?? null, versaoLinha: linha.atualizado_em } : null;
}

/** Grava o dado; com `versaoLinha` só se ninguém gravou antes (conflito → false). Sem ela cria (409 → false). `pronto` = { texto, valor }: o valor já em JSON e uma cópia dele, para não baixá-lo de volta. */
export async function gravarDado(chave, valor, versaoLinha, fetchImpl = globalThis.fetch, pronto = null) {
  const cfg = obterConfigSupabase();
  const id = idAtual(chave);
  const agora = new Date().toISOString();
  const corpo = { titulo: `Dados: ${chave}`, autor: '', norma: '', sugestoes_json: [], atualizado_em: agora, atualizado_por: 'Athenes' };
  const emTexto = (campos) => `{"conteudo_json":{"valor":${pronto ? pronto.texto : JSON.stringify(valor) ?? 'null'},"atualizadoEm":"${agora}"},${JSON.stringify(campos).slice(1)}`;
  const cab = await cabecalhosSupabase(cfg, { fetchImpl });
  if (!versaoLinha) {
    const resp = await fetchImpl(tabela(cfg, ''), { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal', ...cab }, body: emTexto({ id, user_id: lerSessaoSupabase()?.user_id || null, ...corpo }) }); // a linha nasce com o dono (só ele lê)
    if (resp.status === 409) return false;
    if (!resp.ok) throw new Error(`Não foi possível criar "${chave}" no servidor (${resp.status}).`);
    return true;
  }
  const resp = await fetchImpl(tabela(cfg, `id=eq.${encodeURIComponent(id)}&atualizado_em=eq.${encodeURIComponent(versaoLinha)}&select=id,atualizado_em`), { method: 'PATCH', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation', ...cab }, body: emTexto(corpo) });
  if (!resp.ok) throw new Error(`Não foi possível gravar "${chave}" no servidor (${resp.status}).`);
  const linhas = (await resp.json()) || [];
  if (linhas.length && pronto) lembrarGravado(cfg, id, pronto.valor, linhas[0]?.atualizado_em, fetchImpl);
  return linhas.length > 0;
}

/**
 * Ciclo completo: lê o servidor, mescla com o local (`mesclar(servidor|null, local) → { valor, mudouServidor }`), grava se mudou
 * (repete no conflito) e devolve { valor, gravou, criado }. Com `preparar(valor, servidor)` → { texto, valor }, o que está no servidor é entregue sem
 * cópia (`mesclar` e quem recebe o resultado não podem alterá-lo) e o que foi gravado é lembrado para a próxima vez.
 */
export async function sincronizarDado(chave, local, mesclar, { fetchImpl = globalThis.fetch, tentativas = 3, preparar = null } = {}) {
  const usuario = lerSessaoSupabase()?.user_id;
  const conferirSessao = () => { if (!usuario || lerSessaoSupabase()?.user_id !== usuario) throw new Error('A conta mudou durante a sincronização.'); };
  for (let i = 0; i < tentativas; i++) {
    conferirSessao();
    const atual = await lerDado(chave, fetchImpl, { semCopia: Boolean(preparar) });
    conferirSessao();
    const r = mesclar(atual?.valor ?? null, local);
    if (!r.mudouServidor) return { valor: r.valor, gravou: false, criado: !atual };
    const pronto = await preparar?.(r.valor, atual?.valor);
    conferirSessao();
    if (await gravarDado(chave, r.valor, atual?.versaoLinha || '', fetchImpl, pronto)) { conferirSessao(); return { valor: r.valor, gravou: true, criado: !atual }; }
  }
  throw new Error(`"${chave}" mudou em outro computador durante a sincronização. Tente de novo.`);
}
