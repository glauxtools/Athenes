// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Concordância e gramática: o editor manda o texto de um parágrafo e o servidor repassa ao LanguageTool que roda no mini PC
 * (container `languagetool`, só na rede interna). Nada é guardado. Só quem entrou na conta usa (evita que vire uma API aberta).
 * A ortografia fica de fora: ela é do corretor local (Hunspell no navegador).
 */
import { configTempoReal } from './athenes_tempo_real.js';

const MAX_TEXTO = 12_000;
const LIMITE_POR_MINUTO = 120;
const TTL_USUARIO = 5 * 60_000;
// regras que só fazem barulho no editor (o corretor local já cuida da ortografia; listas e títulos não terminam em ponto)
// estilo (prolixidade, estrangeirismos como "performance", frases que começam igual) fica de fora: o foco é concordância e gramática
const PREFIXOS_FORA = ['PT_BARBARISMS_', 'PT_WORDINESS_', 'PORTUGUESE_WORD_REPEAT', 'EN_REPEATEDWORDS', 'PT_REDUNDANCY_'];
const REGRAS_FORA = new Set(['UPPERCASE_SENTENCE_START', 'PUNCTUATION_PARAGRAPH_END', 'WHITESPACE_RULE', 'DOUBLE_PUNCTUATION', 'EN_QUOTES', 'PT_MULTITOKEN_SPELLING_HYPHEN']);

/** Resposta do LanguageTool → só o que o editor usa (posições no texto enviado). */
export function simplificarResposta(dados) {
  return (dados?.matches || [])
    .filter(m => !['misspelling', 'style', 'locale-violation'].includes(m?.rule?.issueType) && m?.rule?.category?.id !== 'TYPOS'
      && !REGRAS_FORA.has(m?.rule?.id) && !PREFIXOS_FORA.some(p => String(m?.rule?.id || '').startsWith(p)))
    .map(m => ({
      inicio: m.offset, fim: m.offset + m.length,
      mensagem: String(m.message || '').slice(0, 300),
      curta: String(m.shortMessage || '').slice(0, 80),
      sugestoes: (m.replacements || []).slice(0, 5).map(r => String(r.value ?? '')),
      regra: String(m.rule?.id || ''),
    }))
    .filter(m => Number.isInteger(m.inicio) && m.fim > m.inicio);
}

export function criarRotasGramatica({ env = process.env, fetchImpl = globalThis.fetch, agora = () => Date.now() } = {}) {
  const lt = String(env.LANGUAGETOOL_URL || '').trim().replace(/\/+$/, '');
  const cfg = configTempoReal(env);
  const usuarios = new Map(); // jwt -> { id, ate }
  const uso = new Map();

  const usuarioDe = async (req) => {
    const m = /^Bearer\s+(\S+)$/i.exec(String(req.headers?.authorization || ''));
    if (!m || !cfg.supabaseUrl || !cfg.anonKey) return null;
    const c = usuarios.get(m[1]);
    if (c && c.ate > agora()) return c.id;
    const r = await fetchImpl(`${cfg.supabaseUrl}/auth/v1/user`, { headers: { apikey: cfg.anonKey, Authorization: `Bearer ${m[1]}` }, signal: AbortSignal.timeout(8000) }).catch(() => null);
    const u = r?.ok ? await r.json().catch(() => null) : null;
    if (!u?.id) return null;
    if (usuarios.size > 2000) usuarios.clear();
    usuarios.set(m[1], { id: u.id, ate: agora() + TTL_USUARIO });
    return u.id;
  };
  const excedeu = (id) => {
    const t = agora(); const u = uso.get(id);
    if (!u || t - u.inicio > 60_000) { uso.set(id, { inicio: t, n: 1 }); if (uso.size > 5000) uso.clear(); return false; }
    return ++u.n > LIMITE_POR_MINUTO;
  };

  const verificar = async (req, res) => {
    if (req.method === 'GET') return res.status(200).json({ ativo: Boolean(lt) });
    if (req.method !== 'POST') return res.status(405).json({ erro: 'Use POST.' });
    if (!lt) return res.status(503).json({ erro: 'Verificação de gramática não configurada no servidor.' });
    const id = await usuarioDe(req);
    if (!id) return res.status(401).json({ erro: 'Entre na sua conta para verificar a gramática.' });
    if (excedeu(id)) { res.setHeader('Retry-After', '60'); return res.status(429).json({ erro: 'Muitas verificações; tente em um minuto.' }); }
    const texto = typeof req.body?.texto === 'string' ? req.body.texto : '';
    if (!texto.trim()) return res.status(200).json({ erros: [] });
    if (texto.length > MAX_TEXTO) return res.status(413).json({ erro: 'Trecho grande demais.' });
    const lingua = ['pt-BR', 'en-US', 'auto'].includes(req.body?.lingua) ? req.body.lingua : 'auto';
    const corpo = new URLSearchParams({ text: texto, language: lingua, ...(lingua === 'auto' ? { preferredVariants: 'pt-BR,en-US' } : {}) });
    let r;
    try { r = await fetchImpl(`${lt}/v2/check`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: corpo.toString(), signal: AbortSignal.timeout(20000) }); }
    catch { return res.status(502).json({ erro: 'O verificador de gramática não respondeu.' }); }
    if (!r.ok) return res.status(502).json({ erro: `O verificador de gramática respondeu ${r.status}.` });
    const dados = await r.json().catch(() => null);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ lingua: dados?.language?.code || lingua, erros: simplificarResposta(dados) });
  };
  verificar.maxBodyBytes = 64_000;
  return { '/api/gramatica': verificar };
}
