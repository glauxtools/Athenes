// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Colaboração ao vivo sem serviço extra: o próprio servidor do Athenes repassa os eventos de um documento a quem está com ele
 * aberto. Quem escuta recebe um fluxo de eventos (text/event-stream); quem envia faz um POST com o número da conexão.
 *
 * Segurança: ao abrir o fluxo o servidor pergunta ao banco, com o token da própria pessoa, se ela enxerga o documento (as
 * regras do banco decidem) e se pode editá-lo (dono ou convidado com "edicao"/"sugestao"). Quem só lê manda apenas presença e
 * cursor; visitante sem conta só recebe. Alterações de quem não pode editar são descartadas aqui, antes de chegar aos outros.
 * Tudo fica na memória do processo (uma instância só no mini PC); nada é gravado.
 */
import { randomBytes } from 'node:crypto';

const LIMITE_POR_DOC = 40;
const LIMITE_TOTAL = 1500;
const BATIDA_MS = 20_000;          // comentário a cada 20 s: o túnel não derruba a conexão parada
const VIDA_MAX_MS = 15 * 60_000;   // reconecta a cada 15 min: confere a permissão de novo com um token novo
export const TAMANHO_MAX_EVENTO = 3_000_000;
const TIPOS_EDICAO = new Set(['bloco_editado', 'doc_sincronizado', 'salvo', 'comentarios']);
const TIPOS_LEITOR = new Set(['presenca', 'cursor']);
const idValido = (s) => typeof s === 'string' && /^[A-Za-z0-9_.:-]{1,120}$/.test(s);

export function configTempoReal(env = process.env) {
  return {
    supabaseUrl: String(env.ATHENES_SUPABASE_URL || '').trim().replace(/\/+$/, ''),
    anonKey: String(env.ATHENES_SUPABASE_ANON_KEY || '').trim(),
    tabela: String(env.ATHENES_SUPABASE_TABLE || 'documentos_athenes').trim()
  };
}

/** Papel da pessoa no documento a partir da linha que o banco devolveu (null = não enxerga). */
export function papelNoDocumento(linha, usuario) {
  if (!linha) return null;
  if (!usuario) return 'visitante';
  const email = String(usuario.email || '').toLowerCase();
  if ((linha.user_id && linha.user_id === usuario.id) || (email && String(linha.proprietario_email || '').toLowerCase() === email)) return 'dono';
  const p = linha.permissoes?.[email];
  if (p === 'edicao' || p === 'sugestao') return p;
  return 'leitura';
}

export const podeEnviar = (papel, tipo) =>
  papel !== 'visitante' && (TIPOS_LEITOR.has(tipo) || (TIPOS_EDICAO.has(tipo) && ['dono', 'edicao', 'sugestao'].includes(papel)));

export function criarTempoReal({ env = process.env, fetchImpl = globalThis.fetch, agora = () => Date.now() } = {}) {
  const cfg = configTempoReal(env);
  const salas = new Map(); // docId -> Map(conexao -> cliente)
  const clientes = new Map(); // conexao -> cliente
  let batida = null;

  const garantirBatida = () => {
    if (batida || !clientes.size) return;
    batida = setInterval(() => {
      const t = agora();
      for (const c of clientes.values()) {
        if (t - c.inicio > VIDA_MAX_MS) { c.res.end(); continue; }
        c.res.write(': batida\n\n');
      }
      if (!clientes.size) { clearInterval(batida); batida = null; }
    }, BATIDA_MS);
    batida.unref?.();
  };

  const escrever = (c, evento) => { try { c.res.write(`data: ${JSON.stringify(evento)}\n\n`); } catch (_) {} };
  const repassar = (docId, evento, menos) => {
    for (const c of salas.get(docId)?.values() || []) if (c.conexao !== menos) escrever(c, evento);
  };

  async function autorizar(token, docId) {
    const semConta = !token || token === cfg.anonKey;
    const bearer = semConta ? cfg.anonKey : token;
    const cab = { apikey: cfg.anonKey, Authorization: `Bearer ${bearer}` };
    let usuario = null;
    if (!semConta) {
      const r = await fetchImpl(`${cfg.supabaseUrl}/auth/v1/user`, { headers: cab, signal: AbortSignal.timeout(8000) });
      if (!r.ok) return { erro: 401 };
      const u = await r.json();
      usuario = { id: u.id, email: u.email || '' };
    }
    const sel = 'id,user_id,proprietario_email,permissoes';
    const r = await fetchImpl(`${cfg.supabaseUrl}/rest/v1/${cfg.tabela}?id=eq.${encodeURIComponent(docId)}&select=${sel}`, { headers: cab, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return { erro: r.status === 401 ? 401 : 502 };
    const linhas = await r.json();
    const papel = papelNoDocumento(linhas[0], usuario);
    return papel ? { papel, usuario } : { erro: 404 };
  }

  async function escutar(req, res) {
    if (req.method !== 'GET') return res.status(405).json({ erro: 'Método não permitido.' });
    if (!cfg.supabaseUrl || !cfg.anonKey) return res.status(503).json({ erro: 'Colaboração ao vivo indisponível.' });
    const docId = req.query.doc; const perfilId = req.query.perfil;
    if (!idValido(docId) || !idValido(perfilId)) return res.status(400).json({ erro: 'Documento inválido.' });
    if (clientes.size >= LIMITE_TOTAL || (salas.get(docId)?.size || 0) >= LIMITE_POR_DOC) { res.setHeader('Retry-After', '30'); return res.status(503).json({ erro: 'Muitas conexões.' }); }
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
    let acesso;
    try { acesso = await autorizar(token, docId); } catch { acesso = { erro: 502 }; }
    if (acesso.erro) return res.status(acesso.erro).json({ erro: acesso.erro === 404 ? 'Sem acesso a este documento.' : 'Não foi possível conferir o acesso.' });

    const conexao = randomBytes(18).toString('base64url');
    const c = { conexao, docId, perfilId, papel: acesso.papel, usuario: acesso.usuario, res, inicio: agora() };
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' });
    res.flushHeaders?.();
    req.socket?.setTimeout?.(0);
    req.socket?.setNoDelay?.(true);
    if (!salas.has(docId)) salas.set(docId, new Map());
    salas.get(docId).set(conexao, c);
    clientes.set(conexao, c);
    escrever(c, { tipo: 'conectado', conexao, papel: c.papel, podeEditar: podeEnviar(c.papel, 'bloco_editado') });
    garantirBatida();
    const sair = () => {
      if (!clientes.delete(conexao)) return;
      const sala = salas.get(docId);
      sala?.delete(conexao);
      if (sala && !sala.size) salas.delete(docId);
      if (c.papel !== 'visitante') repassar(docId, { tipo: 'saiu', remetente: { id: perfilId } }, conexao);
    };
    req.on('close', sair);
    res.on('close', sair);
  }

  async function enviar(req, res) {
    if (req.method !== 'POST') return res.status(405).json({ erro: 'Método não permitido.' });
    const { conexao, evento } = req.body || {};
    const c = typeof conexao === 'string' ? clientes.get(conexao) : null;
    if (!c) return res.status(410).json({ erro: 'Conexão encerrada.' });
    if (!evento || typeof evento !== 'object' || typeof evento.tipo !== 'string') return res.status(400).json({ erro: 'Evento inválido.' });
    if (!podeEnviar(c.papel, evento.tipo)) return res.status(403).json({ erro: 'Sem permissão para este evento.' });
    const remetente = evento.remetente && typeof evento.remetente === 'object' ? evento.remetente : {};
    repassar(c.docId, {
      ...evento,
      docId: c.docId,
      remetente: { id: c.perfilId, nome: String(remetente.nome || '').slice(0, 80), papel: String(remetente.papel || '').slice(0, 20), cor: /^#[0-9a-fA-F]{3,8}$/.test(remetente.cor) ? remetente.cor : '', email: c.usuario?.email || '' },
      papelVerificado: c.papel
    }, c.conexao);
    return res.status(204).end();
  }
  enviar.maxBodyBytes = TAMANHO_MAX_EVENTO;

  return {
    rotas: { '/api/tempo-real/escutar': escutar, '/api/tempo-real/enviar': enviar },
    /** Evento vindo do próprio servidor (ex.: propostas da IA) para quem está com o documento aberto. */
    avisar(docId, evento) { if (idValido(docId)) repassar(docId, evento, null); },
    _estado: { salas, clientes },
    encerrar() { clearInterval(batida); batida = null; for (const c of clientes.values()) c.res.end(); }
  };
}
