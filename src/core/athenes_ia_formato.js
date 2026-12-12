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
