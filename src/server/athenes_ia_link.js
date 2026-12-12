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
import { EXEMPLO_PROPOSTAS as EXEMPLO, normalizarPropostas } from '../core/athenes_ia_formato.js';
export { normalizarPropostas };

const chaveValida = (k) => typeof k === 'string' && /^[A-Za-z0-9_-]{32,128}$/.test(k);
const LIMITE_POR_MINUTO = 60;

const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ', shy: '' };

/** HTML de um bloco → texto simples (sugestões pendentes ficam como o texto original). */
export function htmlParaTexto(html) {
  if (typeof html !== 'string') return '';
  return html
    .replace(/<ins\b[^>]*\bath-sug-mark\b[^>]*>[\s\S]*?<\/ins>/gi, '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(div|p|li)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z0-9#]+);/gi, (m, e) => {
      if (ENTIDADES[e.toLowerCase()] != null) return ENTIDADES[e.toLowerCase()];
      if (/^#x/i.test(e)) return String.fromCodePoint(parseInt(e.slice(2), 16));
      if (/^#\d/.test(e)) return String.fromCodePoint(parseInt(e.slice(1), 10));
      return m;
    })
    .replace(/\u00AD/g, '')
    .replace(/[ \t\u00A0]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function rotuloDoBloco(b) {
  const nivel = Math.min(6, Math.max(1, parseInt(b?.nivel, 10) || 1));
  switch (b?.tipo) {
    case 'titulo': return `(título nível ${nivel}) `;
    case 'subtitulo': return '(subtítulo) ';
    case 'citacao': return '(citação longa) ';
    case 'figura': case 'imagem': return '(figura) ';
    case 'tabela': return '(tabela) ';
    case 'quadro': return '(quadro) ';
    case 'formula': return '(fórmula) ';
    default: return '';
  }
}

function textoDoBloco(b) {
  if (typeof b?.texto === 'string' && b.texto.trim()) return htmlParaTexto(b.texto);
  const partes = [b?.titulo, b?.legenda, b?.fonte].filter(x => typeof x === 'string' && x.trim()).map(htmlParaTexto);
  return partes.join(' · ');
}

/** Documento (conteudo_json) → texto para a IA, com instruções e o código de cada bloco. */
export function documentoParaTextoIA(linha, { linkLer = '', linkPropor = '' } = {}) {
  const doc = linha?.conteudo || {};
  const titulo = String(linha?.titulo || doc.titulo || 'Documento').trim();
  const out = [];
  out.push(`# ${titulo}`, '');
  out.push('Este é um documento do Athenes (editor de textos acadêmicos) que o autor compartilhou com você para ajudar na escrita.');
  out.push('Você pode LER o texto abaixo e PROPOR mudanças. Nada muda direto: o autor recebe cada proposta como sugestão ou comentário e decide se aceita.');
  out.push('Cada bloco do texto começa com o código dele entre colchetes, por exemplo [b:abc123]. Use esse código (sem "b:") no campo "bloco" das propostas.');
  out.push('');
  out.push('## Como propor mudanças', '');
  out.push(`Opção 1 — se você consegue fazer requisições HTTP: envie POST para ${linkPropor || '/api/ia/propostas?k=SUA_CHAVE'} com o cabeçalho Content-Type: application/json e um corpo assim:`);
  out.push('', '```json', JSON.stringify(EXEMPLO, null, 2), '```', '');
  out.push('Opção 2 — se você não consegue enviar requisições: responda ao usuário com esse mesmo JSON dentro de um bloco de código marcado como `athenes-propostas` (```athenes-propostas … ```). O usuário cola a sua resposta no Athenes (Compartilhar → Link para IA → Colar resposta da IA).');
  out.push('');
  out.push('Regras:');
  out.push('- "trecho" e "depois_de" precisam ser cópia EXATA de um pedaço do bloco indicado (de preferência curto, uma frase ou parte dela).');
  out.push('- Tipos: "substituir" (troca trecho por novo), "inserir" (acrescenta novo depois de depois_de, ou no fim do bloco), "excluir" (remove trecho), "comentar" (deixa um comentário preso ao trecho).');
  out.push('- No máximo 40 propostas por envio. Mantenha o estilo acadêmico e as normas do documento (ex.: ABNT). Não invente referências.');
  out.push('- Se o texto mudou, abra o link de novo para ler a versão atual.');
  out.push('');
  out.push(`## Texto${linha?.atualizado_em ? ` (atualizado em ${String(linha.atualizado_em).slice(0, 16).replace('T', ' ')})` : ''}`, '');
  for (const sec of doc.secoes || []) {
    const blocos = (sec.blocos || []).filter(b => b && b.tipo !== 'quebra_pagina');
    if (!blocos.length) continue;
    out.push(`### Seção: ${String(sec.nome || 'Seção').trim()}`, '');
    for (const b of blocos) {
      const texto = textoDoBloco(b);
      if (!texto && !['figura', 'imagem', 'tabela', 'quadro'].includes(b.tipo)) continue;
      out.push(`[b:${b.id}] ${rotuloDoBloco(b)}${texto}`, '');
    }
  }
  if (linkLer) out.push('---', `Link desta leitura: ${linkLer}`);
  return out.join('\n');
}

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
      return res.status(200).json({ titulo: linha.titulo, atualizado_em: linha.atualizado_em, propor: linkPropor, formato_propostas: EXEMPLO, blocos });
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
