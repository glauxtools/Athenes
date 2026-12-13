// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Formato das propostas que uma IA manda pelo link (ou que o autor cola no Athenes). Sem dependências: usado pelo servidor
 * (para conferir o que chega) e pelo app (para ler a resposta colada).
 */

const TIPOS = new Set(['substituir', 'inserir', 'excluir', 'comentar']);
const idValido = (s) => typeof s === 'string' && /^[A-Za-z0-9_.:-]{1,120}$/.test(s);
const corta = (v, n) => String(v ?? '').replace(/\r\n?/g, '\n').slice(0, n);

export const EXEMPLO_PROPOSTAS = {
  propostas: [
    { tipo: 'substituir', bloco: 'CODIGO_DO_BLOCO', trecho: 'texto exato que está no bloco', novo: 'texto novo', motivo: 'por que mudar' },
    { tipo: 'inserir', bloco: 'CODIGO_DO_BLOCO', depois_de: 'texto exato (opcional; sem ele vai para o fim do bloco)', novo: ' frase nova', motivo: '...' },
    { tipo: 'excluir', bloco: 'CODIGO_DO_BLOCO', trecho: 'texto exato a remover', motivo: '...' },
    { tipo: 'comentar', bloco: 'CODIGO_DO_BLOCO', trecho: 'texto exato comentado', texto: 'seu comentário ou pergunta' }
  ]
};

/** Confere e limpa as propostas recebidas. Devolve { propostas } ou { erro }. */
export function normalizarPropostas(corpo) {
  const lista = Array.isArray(corpo) ? corpo : corpo?.propostas;
  if (!Array.isArray(lista) || !lista.length) return { erro: 'Envie {"propostas": [ ... ]} com pelo menos uma proposta.' };
  if (lista.length > 40) return { erro: 'No máximo 40 propostas por envio.' };
  const propostas = [];
  for (const [i, p] of lista.entries()) {
    if (!p || typeof p !== 'object') return { erro: `Proposta ${i + 1}: formato inválido.` };
    const tipo = String(p.tipo || '').toLowerCase();
    if (!TIPOS.has(tipo)) return { erro: `Proposta ${i + 1}: tipo deve ser substituir, inserir, excluir ou comentar.` };
    const bloco = String(p.bloco || '').replace(/^b:/, '');
    if (!idValido(bloco)) return { erro: `Proposta ${i + 1}: "bloco" precisa ser o código de um bloco do texto.` };
    const item = { tipo, bloco, trecho: corta(p.trecho, 2000), novo: corta(p.novo, 8000), depois_de: corta(p.depois_de, 2000), texto: corta(p.texto, 4000), motivo: corta(p.motivo, 1000) };
    if ((tipo === 'substituir' || tipo === 'excluir' || tipo === 'comentar') && !item.trecho.trim()) return { erro: `Proposta ${i + 1}: falta "trecho".` };
    if ((tipo === 'substituir' || tipo === 'inserir') && !item.novo) return { erro: `Proposta ${i + 1}: falta "novo".` };
    if (tipo === 'comentar' && !item.texto.trim()) return { erro: `Proposta ${i + 1}: falta "texto" do comentário.` };
    Object.keys(item).forEach(k => { if (item[k] === '') delete item[k]; });
    item.recebidaEm = new Date().toISOString();
    propostas.push(item);
  }
  return { propostas };
}


/** Acha o JSON de propostas numa resposta colada (bloco ```athenes-propostas```, ```json``` ou o próprio JSON). */
export function extrairPropostasDeTexto(texto) {
  const t = String(texto || '').trim();
  if (!t) return { erro: 'Cole a resposta da IA.' };
  const candidatos = [];
  const reBloco = /```[ \t]*([\w-]*)[^\n]*\n([\s\S]*?)```/g;
  let m;
  while ((m = reBloco.exec(t))) candidatos.push({ rotulo: m[1].toLowerCase(), corpo: m[2] });
  candidatos.sort((a, b) => (b.rotulo === 'athenes-propostas') - (a.rotulo === 'athenes-propostas'));
  candidatos.push({ rotulo: '', corpo: t });
  const ini = t.search(/[[{]/);
  if (ini > 0) candidatos.push({ rotulo: '', corpo: t.slice(ini) });
  let ultimoErro = 'Não achei as propostas na resposta. Peça para a IA responder no formato athenes-propostas.';
  for (const c of candidatos) {
    let dados;
    try { dados = JSON.parse(c.corpo.trim()); } catch { continue; }
    const r = normalizarPropostas(dados);
    if (!r.erro) return r;
    ultimoErro = r.erro;
  }
  return { erro: ultimoErro };
}

const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ', shy: '' };

/** HTML de um bloco → texto simples (sugestões pendentes ficam como o texto original). */
export function htmlParaTexto(html) {
  if (typeof html !== 'string') return '';
  return html
    .replace(/<ins\b[^>]*\bath-sug-mark\b[^>]*>[\s\S]*?<\/ins>/gi, '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(div|p|h[1-6]|blockquote)>/gi, '\n\n')
    .replace(/<(div|p|h[1-6]|blockquote)\b[^>]*>/gi, '\n\n')
    .replace(/<\/li>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n')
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

export function textoDoBloco(b) {
  if (typeof b?.texto === 'string' && b.texto.trim()) return htmlParaTexto(b.texto);
  const partes = [b?.titulo, b?.legenda, b?.fonte].filter(x => typeof x === 'string' && x.trim()).map(htmlParaTexto);
  return partes.join(' · ');
}

/** Comentários abertos do documento (não resolvidos nem excluídos), prontos para leitura pela IA. */
export function comentariosParaIA(doc) {
  const lista = Array.isArray(doc?.comentarios) ? doc.comentarios : [];
  return lista
    .filter(c => c && !c.excluido && !c.resolvido && String(c.texto || '').trim())
    .map(c => ({
      id: String(c.id || ''),
      bloco: c.blocoId ? String(c.blocoId) : '',
      trecho: String(c.trecho || '').replace(/\u00AD/g, '').replace(/\s+/g, ' ').trim(),
      autor: String(c.autor || 'Autor').trim(),
      criado_em: c.criadoEm ? String(c.criadoEm).slice(0, 16).replace('T', ' ') : '',
      texto: String(c.texto || '').trim(),
      respostas: (Array.isArray(c.respostas) ? c.respostas : [])
        .filter(r => r && String(r.texto || '').trim())
        .map(r => ({
          autor: String(r.autor || 'Colaborador').trim(),
          criado_em: r.criadoEm ? String(r.criadoEm).slice(0, 16).replace('T', ' ') : '',
          texto: String(r.texto || '').trim()
        }))
    }));
}

/** Documento (conteudo_json, ou o doc aberto no editor) → texto para a IA, com instruções e o código de cada bloco. */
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
  if (linkPropor) {
    out.push(`Opção 1 — se você consegue fazer requisições HTTP: envie POST para ${linkPropor} com o cabeçalho Content-Type: application/json e um corpo assim:`);
    out.push('', '```json', JSON.stringify(EXEMPLO_PROPOSTAS, null, 2), '```', '');
    out.push('Opção 2 — se você não consegue enviar requisições: responda ao usuário com esse mesmo JSON dentro de um bloco de código marcado como `athenes-propostas` (```athenes-propostas … ```). O usuário cola a sua resposta no Athenes (Compartilhar → Escrever com IA → Colar resposta da IA).');
  } else {
    out.push('Responda com as suas propostas neste formato JSON, dentro de um bloco de código marcado como `athenes-propostas` (```athenes-propostas … ```). Pode explicar antes ou depois do bloco; o autor cola a sua resposta inteira no Athenes (Compartilhar → Escrever com IA → Colar resposta da IA).');
    out.push('', '```athenes-propostas', JSON.stringify(EXEMPLO_PROPOSTAS, null, 2), '```');
  }
  out.push('');
  out.push('Regras:');
  out.push('- "trecho" e "depois_de" precisam ser cópia EXATA de um pedaço do bloco indicado (de preferência curto, uma frase ou parte dela).');
  out.push('- Tipos: "substituir" (troca trecho por novo), "inserir" (acrescenta novo depois de depois_de, ou no fim do bloco), "excluir" (remove trecho), "comentar" (deixa um comentário preso ao trecho).');
  out.push('- No máximo 40 propostas por envio. Mantenha o estilo acadêmico e as normas do documento (ex.: ABNT). Não invente referências.');
  out.push(linkPropor ? '- Se o texto mudou, abra o link de novo para ler a versão atual.' : '- Se o autor disser que o texto mudou, peça para ele copiar o documento de novo.');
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
  const comentarios = comentariosParaIA(doc);
  if (comentarios.length) {
    out.push(`## Comentários abertos (${comentarios.length})`, '');
    for (const c of comentarios) {
      const refBloco = c.bloco ? `[b:${c.bloco}] ` : '';
      const data = c.criado_em ? ` (${c.criado_em})` : '';
      const trecho = c.trecho ? ` sobre "${c.trecho}"` : '';
      out.push(`- ${refBloco}**${c.autor}**${data}${trecho}: ${c.texto}`);
      for (const resp of c.respostas) {
        const dataR = resp.criado_em ? ` (${resp.criado_em})` : '';
        out.push(`  - Resposta de **${resp.autor}**${dataR}: ${resp.texto}`);
      }
    }
    out.push('');
  }
  if (linkLer) out.push('---', `Link desta leitura: ${linkLer}`);
  return out.join('\n');
}
