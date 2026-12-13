// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Link para IA: uma IA (ChatGPT, Claude, Gemini, um agente…) abre o link secreto do documento e recebe o texto em formato
 * simples, com o código de cada bloco e as instruções para propor mudanças. As propostas ficam guardadas no banco e quem
 * está com o documento aberto é avisado na hora; o app transforma cada uma em sugestão ou comentário para o autor decidir.
 * Nada é gravado direto no texto do documento.
 *
 * Segurança: o banco guarda só o hash da chave; as funções athenes_ia_ler / athenes_ia_propor (migração 005) são o único
 * caminho e respondem só a quem tem a chave. Aqui só usamos a chave pública do banco.
 */
import { configTempoReal } from './athenes_tempo_real.js';
import { EXEMPLO_PROPOSTAS as EXEMPLO, normalizarPropostas, documentoParaTextoIA, htmlParaTexto, textoDoBloco, comentariosParaIA } from '../core/athenes_ia_formato.js';
export { normalizarPropostas, documentoParaTextoIA, htmlParaTexto, comentariosParaIA };

const chaveValida = (k) => typeof k === 'string' && /^[A-Za-z0-9_-]{32,128}$/.test(k);
const LIMITE_POR_MINUTO = 60;

export function criarRotasIA({ env = process.env, fetchImpl = globalThis.fetch, avisar = () => {}, agora = () => Date.now() } = {}) {
  const cfg = configTempoReal(env);
  const origem = String(env.APP_PUBLIC_URL || '').replace(/\/+$/, '');
  const uso = new Map(); // chave -> { inicio, n }

  const excedeu = (k) => {
    const t = agora();
    const u = uso.get(k);
    if (!u || t - u.inicio > 60_000) { uso.set(k, { inicio: t, n: 1 }); if (uso.size > 5000) uso.clear(); return false; }
    u.n += 1;
    return u.n > LIMITE_POR_MINUTO;
  };

  const rpc = async (nome, corpo) => {
    const r = await fetchImpl(`${cfg.supabaseUrl}/rest/v1/rpc/${nome}`, {
      method: 'POST',
      headers: { apikey: cfg.anonKey, Authorization: `Bearer ${cfg.anonKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(10_000)
    });
    if (!r.ok) throw Object.assign(new Error('rpc'), { status: r.status });
    return r.json();
  };

  const cabecalhos = (res) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Access-Control-Allow-Origin', '*');
  };

  async function ler(req, res) {
    cabecalhos(res);
    if (!['GET', 'HEAD'].includes(req.method)) return res.status(405).json({ erro: 'Método não permitido.' });
    if (!cfg.supabaseUrl || !cfg.anonKey) return res.status(503).json({ erro: 'Link para IA indisponível.' });
    const k = req.query.k;
    if (!chaveValida(k)) return res.status(404).json({ erro: 'Link inválido.' });
    if (excedeu(k)) { res.setHeader('Retry-After', '60'); return res.status(429).json({ erro: 'Muitas leituras; tente em um minuto.' }); }
    let linha;
    try { linha = await rpc('athenes_ia_ler', { p_chave: k }); } catch { return res.status(502).json({ erro: 'Não foi possível ler o documento agora.' }); }
    if (!linha) return res.status(404).json({ erro: 'Link inválido ou desligado pelo autor.' });
    const linkLer = `${origem}/api/ia?k=${k}`;
    const linkPropor = `${origem}/api/ia/propostas?k=${k}`;
    if (req.query.formato === 'json') {
      const blocos = [];
      for (const sec of linha.conteudo?.secoes || []) for (const b of sec.blocos || []) {
        if (!b || b.tipo === 'quebra_pagina') continue;
        blocos.push({ bloco: b.id, tipo: b.tipo, secao: sec.nome || '', texto: textoDoBloco(b) });
      }
      return res.status(200).json({ titulo: linha.titulo, atualizado_em: linha.atualizado_em, propor: linkPropor, formato_propostas: EXEMPLO, blocos, comentarios: comentariosParaIA(linha.conteudo) });
    }
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    return res.status(200).send(req.method === 'HEAD' ? '' : documentoParaTextoIA(linha, { linkLer, linkPropor }));
  }

  async function propor(req, res) {
    cabecalhos(res);
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'POST');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      return res.status(204).end();
    }
    if (req.method !== 'POST') return res.status(405).json({ erro: 'Use POST com JSON: {"propostas": [...]}.' });
    if (!cfg.supabaseUrl || !cfg.anonKey) return res.status(503).json({ erro: 'Link para IA indisponível.' });
    const k = req.query.k;
    if (!chaveValida(k)) return res.status(404).json({ erro: 'Link inválido.' });
    if (excedeu(k)) { res.setHeader('Retry-After', '60'); return res.status(429).json({ erro: 'Muitos envios; tente em um minuto.' }); }
    const { propostas, erro } = normalizarPropostas(req.body);
    if (erro) return res.status(400).json({ erro });
    let r;
    try { r = await rpc('athenes_ia_propor', { p_chave: k, p_propostas: propostas }); } catch { return res.status(502).json({ erro: 'Não foi possível guardar as propostas agora.' }); }
    if (!r) return res.status(404).json({ erro: 'Link inválido ou desligado pelo autor.' });
    if (r.erro) return res.status(400).json({ erro: r.erro });
    avisar(r.doc_id, { tipo: 'ia_propostas', docId: r.doc_id, remetente: { id: 'ia', nome: 'IA', papel: 'ia', cor: '#7C3AED' }, papelVerificado: 'ia', quantidade: r.recebidas });
    return res.status(200).json({ ok: true, recebidas: r.recebidas, mensagem: 'Propostas entregues. O autor vai ver cada uma como sugestão ou comentário no documento.' });
  }
  propor.maxBodyBytes = 250_000;

  return { '/api/ia': ler, '/api/ia/propostas': propor };
}
