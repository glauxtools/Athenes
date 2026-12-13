// SPDX-License-Identifier: GPL-3.0-or-later
// Link para IA: texto entregue à IA, conferência das propostas, rotas do servidor e aplicação como sugestões/comentários.
import test from 'node:test';
import assert from 'node:assert/strict';
import { criarRotasIA, documentoParaTextoIA, htmlParaTexto } from '../src/server/athenes_ia_link.js';
import { normalizarPropostas, extrairPropostasDeTexto } from '../src/core/athenes_ia_formato.js';
import { aplicarPropostasNoDocumento, acharTrechoNoHtml } from '../src/core/athenes_ia_propostas.js';
import { resolverSugestoesEmHtml } from '../src/core/athenes_diff.js';

const CHAVE = 'a'.repeat(43);
const doc = () => ({
  id: 'd1',
  secoes: [{ id: 's1', nome: 'Introdução', blocos: [
    { id: 'b1', tipo: 'titulo', nivel: 1, texto: 'INTRODUÇÃO' },
    { id: 'b2', tipo: 'paragrafo', texto: 'A arqui&shy;tetura  escolar <a class="ath-citacao-link" href="#r1">(SILVA, 2020)</a> exige conforto&nbsp;acústico. O ruído atrapalha.' },
    { id: 'b3', tipo: 'figura', titulo: 'Planta baixa' }
  ] }]
});

function resposta() {
  const r = { statusCode: 200, headers: {}, corpo: null };
  r.status = (c) => { r.statusCode = c; return r; };
  r.json = (v) => { r.corpo = v; return r; };
  r.send = (v) => { r.corpo = v; return r; };
  r.end = () => r;
  r.setHeader = (k, v) => { r.headers[k.toLowerCase()] = v; };
  return r;
}

function servidor() {
  const chamadas = [];
  const fetchImpl = async (url, op) => {
    const corpo = JSON.parse(op.body);
    chamadas.push({ url, corpo });
    if (corpo.p_chave !== CHAVE) return { ok: true, json: async () => null };
    if (url.endsWith('/athenes_ia_ler')) return { ok: true, json: async () => ({ id: 'd1', titulo: 'Meu TCC', conteudo: doc(), atualizado_em: '2026-12-12T20:00:00Z' }) };
    return { ok: true, json: async () => ({ doc_id: 'd1', recebidas: corpo.p_propostas.length }) };
  };
  const avisos = [];
  const env = { ATHENES_SUPABASE_URL: 'https://db.exemplo', ATHENES_SUPABASE_ANON_KEY: 'anon', APP_PUBLIC_URL: 'https://athenes.exemplo' };
  return { rotas: criarRotasIA({ env, fetchImpl, avisar: (d, e) => avisos.push([d, e]) }), chamadas, avisos };
}

test('texto para a IA: blocos com código, sem hífen invisível, sugestão pendente fora e instruções de envio', () => {
  assert.equal(htmlParaTexto('a<ins class="ath-sug-mark ath-sug-ins">NOVO</ins> b&amp;c<br>d'), 'a b&c\nd');
  const t = documentoParaTextoIA({ titulo: 'Meu TCC', conteudo: doc() }, { linkPropor: 'https://x/api/ia/propostas?k=K' });
  assert.match(t, /^# Meu TCC/);
  assert.match(t, /\[b:b1\] \(título nível 1\) INTRODUÇÃO/);
  assert.match(t, /\[b:b2\] A arquitetura escolar \(SILVA, 2020\) exige conforto acústico\./);
  assert.match(t, /\[b:b3\] \(figura\) Planta baixa/);
  assert.match(t, /POST para https:\/\/x\/api\/ia\/propostas\?k=K/);
  assert.match(t, /athenes-propostas/);
});

test('propostas: confere tipo, bloco e campos obrigatórios; acha o JSON numa resposta colada', () => {
  assert.ok(normalizarPropostas({ propostas: [{ tipo: 'substituir', bloco: 'b:b2', trecho: 'x', novo: 'y' }] }).propostas[0].bloco === 'b2');
  assert.match(normalizarPropostas({ propostas: [{ tipo: 'apagar', bloco: 'b2' }] }).erro, /tipo/);
  assert.match(normalizarPropostas({ propostas: [{ tipo: 'substituir', bloco: 'b2', trecho: 'x' }] }).erro, /novo/);
  assert.match(normalizarPropostas({ propostas: [{ tipo: 'comentar', bloco: '<script>', trecho: 'x', texto: 'y' }] }).erro, /bloco/);
  assert.match(normalizarPropostas({ propostas: Array(41).fill({ tipo: 'comentar', bloco: 'b2', trecho: 'x', texto: 'y' }) }).erro, /40/);
  const colado = 'Claro! Aqui vão:\n```athenes-propostas\n{"propostas":[{"tipo":"comentar","bloco":"b2","trecho":"ruído","texto":"Cite a NBR 10152"}]}\n```\nBoa escrita!';
  assert.equal(extrairPropostasDeTexto(colado).propostas[0].texto, 'Cite a NBR 10152');
  assert.ok(extrairPropostasDeTexto('[{"tipo":"excluir","bloco":"b2","trecho":"O ruído atrapalha."}]').propostas);
  assert.ok(extrairPropostasDeTexto('sem nada aqui').erro);
});

test('rota de leitura: chave certa devolve o texto; errada ou mal formada dá 404', async () => {
  const { rotas } = servidor();
  let r = resposta();
  await rotas['/api/ia']({ method: 'GET', query: { k: CHAVE } }, r);
  assert.equal(r.statusCode, 200);
  assert.match(r.headers['content-type'], /text\/markdown/);
  assert.match(r.headers['x-robots-tag'], /noindex/);
  assert.match(r.corpo, /\[b:b2\]/);
  assert.match(r.corpo, new RegExp(`https://athenes.exemplo/api/ia/propostas\\?k=${CHAVE}`));
  r = resposta();
  await rotas['/api/ia']({ method: 'GET', query: { k: 'b'.repeat(43) } }, r);
  assert.equal(r.statusCode, 404);
  r = resposta();
  await rotas['/api/ia']({ method: 'GET', query: { k: 'curta' } }, r);
  assert.equal(r.statusCode, 404);
  r = resposta();
  await rotas['/api/ia']({ method: 'GET', query: { k: CHAVE, formato: 'json' } }, r);
  assert.deepEqual(r.corpo.blocos.map(b => b.bloco), ['b1', 'b2', 'b3']);
});

test('rota de propostas: guarda e avisa quem está com o documento aberto; recusa proposta inválida', async () => {
  const { rotas, avisos, chamadas } = servidor();
  let r = resposta();
  await rotas['/api/ia/propostas']({ method: 'POST', query: { k: CHAVE }, body: { propostas: [{ tipo: 'comentar', bloco: 'b2', trecho: 'ruído', texto: 'ok?' }] } }, r);
  assert.equal(r.statusCode, 200);
  assert.equal(r.corpo.recebidas, 1);
  assert.equal(avisos[0][0], 'd1');
  assert.equal(avisos[0][1].tipo, 'ia_propostas');
  assert.equal(chamadas.at(-1).corpo.p_propostas[0].texto, 'ok?');
  r = resposta();
  await rotas['/api/ia/propostas']({ method: 'POST', query: { k: CHAVE }, body: { propostas: [{ tipo: 'x' }] } }, r);
  assert.equal(r.statusCode, 400);
  r = resposta();
  await rotas['/api/ia/propostas']({ method: 'GET', query: { k: CHAVE } }, r);
  assert.equal(r.statusCode, 405);
});

test('acha o trecho no HTML apesar de marcas, entidades e espaços', () => {
  const html = doc().secoes[0].blocos[1].texto;
  const a = acharTrechoNoHtml(html, 'conforto acústico');
  assert.equal(html.slice(a.inicio, a.fim), 'conforto&nbsp;acústico');
  const b = acharTrechoNoHtml(html, 'arquitetura escolar');
  assert.equal(html.slice(b.inicio, b.fim), 'arqui&shy;tetura  escolar');
  assert.equal(acharTrechoNoHtml(html, 'não existe'), null);
});

test('aplicar: vira sugestão/comentário; aceitar ou rejeitar dá o texto certo; trecho não achado vira comentário', () => {
  const d = doc();
  const r = aplicarPropostasNoDocumento(d, [
    { tipo: 'substituir', bloco: 'b2', trecho: 'O ruído atrapalha.', novo: 'O ruído prejudica a aprendizagem.', motivo: 'mais preciso' },
    { tipo: 'comentar', bloco: 'b2', trecho: 'exige conforto acústico', texto: 'Cite a norma.' },
    { tipo: 'inserir', bloco: 'b1', novo: ' E JUSTIFICATIVA' },
    { tipo: 'excluir', bloco: 'b2', trecho: 'escolar (SILVA', motivo: 'cruza a citação' },
    { tipo: 'comentar', bloco: 'zz', trecho: 'x', texto: 'bloco que não existe' }
  ]);
  assert.equal(r.sugestoes, 2);
  assert.equal(r.comentarios, 1);
  assert.equal(r.semTrecho, 2);
  const b2 = d.secoes[0].blocos[1].texto;
  assert.ok(b2.includes('ath-coment-mark'));
  assert.equal(d.sugestoes.length, 2);
  assert.equal(d.sugestoes[0].autor, 'IA');
  assert.equal(d.sugestoes[0].comentario, 'mais preciso');
  assert.ok(resolverSugestoesEmHtml(b2, 'aceitar').includes('O ruído prejudica a aprendizagem.'));
  assert.ok(resolverSugestoesEmHtml(b2, 'rejeitar').includes('O ruído atrapalha.'));
  assert.ok(b2.includes('<a class="ath-citacao-link" href="#r1">(SILVA, 2020)</a>')); // citação intacta
  assert.equal(resolverSugestoesEmHtml(d.secoes[0].blocos[0].texto, 'aceitar'), 'INTRODUÇÃO E JUSTIFICATIVA');
  assert.equal(d.comentarios.length, 3);
  assert.match(d.comentarios.find(c => c.blocoId === 'zz').texto, /não achei o trecho/);
});

test('texto para copiar sem link: pede o bloco athenes-propostas e não cita endereço', async () => {
  const { documentoParaTextoIA: paraTexto, htmlParaTexto } = await import('../src/core/athenes_ia_formato.js');
  const t = paraTexto({ titulo: 'Doc', conteudo: { secoes: [{ nome: 'S', blocos: [{ id: 'b1', tipo: 'paragrafo', texto: '<p>Olá &amp; mundo</p>' }] }] } });
  assert.match(t, /\[b:b1\] Olá & mundo/);
  assert.match(t, /```athenes-propostas/);
  assert.doesNotMatch(t, /POST|\/api\/ia/);
  assert.equal(htmlParaTexto('faz parte dessa adequação.<div>O tempo de reverberação...</div><div>Terceiro parágrafo.</div>'), 'faz parte dessa adequação.\n\nO tempo de reverberação...\n\nTerceiro parágrafo.');
});

test('link de IA inclui comentários abertos com respostas (Markdown e JSON) e oculta resolvidos/excluídos', async () => {
  const docComComentarios = {
    ...doc(),
    comentarios: [
      {
        id: 'com_1',
        blocoId: 'b2',
        trecho: 'conforto acústico',
        texto: 'Revisar norma NBR 10152 aqui.',
        autor: 'Jefferson',
        criadoEm: '2026-12-12T22:00:00Z',
        resolvido: false,
        respostas: [
          { autor: 'Orientadora', texto: 'Concordo, citar a versão 2020.', criadoEm: '2026-12-12T22:10:00Z' }
        ]
      },
      { id: 'com_2', blocoId: 'b1', trecho: 'INTRODUÇÃO', texto: 'Já resolvido', autor: 'Ana', resolvido: true },
      { id: 'com_3', blocoId: 'b2', trecho: 'ruído', texto: 'Apagado', autor: 'Ana', excluido: true }
    ]
  };
  const md = documentoParaTextoIA({ titulo: 'Meu TCC', conteudo: docComComentarios }, { linkPropor: 'https://x/api/ia/propostas?k=K' });
  assert.match(md, /## Comentários abertos \(1\)/);
  assert.match(md, /\[b:b2\] \*\*Jefferson\*\* \(2026-12-12 22:00\) sobre "conforto acústico": Revisar norma NBR 10152 aqui\./);
  assert.match(md, /Resposta de \*\*Orientadora\*\* \(2026-12-12 22:10\): Concordo, citar a versão 2020\./);
  assert.doesNotMatch(md, /Já resolvido/);
  assert.doesNotMatch(md, /Apagado/);

  const fetchImpl = async () => ({ ok: true, json: async () => ({ id: 'd1', titulo: 'Meu TCC', conteudo: docComComentarios, atualizado_em: '2026-12-12T22:15:00Z' }) });
  const env = { ATHENES_SUPABASE_URL: 'https://db.exemplo', ATHENES_SUPABASE_ANON_KEY: 'anon', APP_PUBLIC_URL: 'https://athenes.exemplo' };
  const rotas = criarRotasIA({ env, fetchImpl });
  const r = resposta();
  await rotas['/api/ia']({ method: 'GET', query: { k: CHAVE, formato: 'json' } }, r);
  assert.equal(r.statusCode, 200);
  assert.equal(r.corpo.comentarios.length, 1);
  assert.equal(r.corpo.comentarios[0].bloco, 'b2');
  assert.equal(r.corpo.comentarios[0].respostas.length, 1);
  assert.equal(r.corpo.comentarios[0].respostas[0].autor, 'Orientadora');
});

test('sugestão e comentário da IA funcionam sobre trechos já comentados (sem cair em semTrecho)', () => {
  const d = {
    id: 'd2',
    secoes: [{
      id: 's1',
      nome: 'Intro',
      blocos: [{
        id: 'b1',
        tipo: 'paragrafo',
        texto: 'A <span class="ath-coment-mark" data-comentario-id="c1">revisão preliminar da literatura</span> indica novas abordagens em acústica.'
      }]
    }],
    comentarios: [{ id: 'c1', blocoId: 'b1', trecho: 'revisão preliminar da literatura', texto: 'Melhorar redação', autor: 'Jefferson', resolvido: false }]
  };

  // 1) Substituir trecho que engloba o comentário inteiro e cruza a borda
  const r1 = aplicarPropostasNoDocumento(d, [
    { tipo: 'substituir', bloco: 'b1', trecho: 'revisão preliminar da literatura indica', novo: 'análise inicial dos estudos aponta', motivo: 'mais objetivo' }
  ]);
  assert.equal(r1.sugestoes, 1);
  assert.equal(r1.semTrecho, 0);
  const html1 = d.secoes[0].blocos[0].texto;
  assert.ok(html1.includes('data-comentario-id="c1"'), 'preserva o comentário original');
  assert.ok(resolverSugestoesEmHtml(html1, 'aceitar').includes('análise inicial dos estudos aponta'));
  assert.ok(resolverSugestoesEmHtml(html1, 'rejeitar').includes('revisão preliminar da literatura indica'));

  // 2) Segundo comentário da IA cruzando a borda de outro comentário
  const d2 = {
    id: 'd3',
    secoes: [{
      id: 's1',
      nome: 'Intro',
      blocos: [{
        id: 'b1',
        tipo: 'paragrafo',
        texto: 'A <span class="ath-coment-mark" data-comentario-id="c1">revisão preliminar</span> da literatura.'
      }]
    }],
    comentarios: [{ id: 'c1', blocoId: 'b1', trecho: 'revisão preliminar', texto: 'Nota 1', autor: 'Jefferson', resolvido: false }]
  };
  const r2 = aplicarPropostasNoDocumento(d2, [
    { tipo: 'comentar', bloco: 'b1', trecho: 'preliminar da literatura', texto: 'Nota 2 da IA' }
  ]);
  assert.equal(r2.comentarios, 1);
  assert.equal(r2.semTrecho, 0);
  assert.equal(d2.comentarios.length, 2);
  assert.ok(d2.secoes[0].blocos[0].texto.includes('data-comentario-id="c1"'));
  assert.ok(d2.secoes[0].blocos[0].texto.includes(`data-comentario-id="${d2.comentarios[1].id}"`));
});
