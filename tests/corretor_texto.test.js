import test from 'node:test';
import assert from 'node:assert/strict';
import { palavrasDoTexto, deveVerificar } from '../src/core/athenes_corretor_texto.js';

test('corretor: separa palavras com acento, hífen, apóstrofo e hífen silencioso, guardando as posições', () => {
  const t = 'A pa­la­vra fazê-lo d’água, 2026 e ABNT.';
  const p = palavrasDoTexto(t);
  assert.deepEqual(p.map(x => x.palavra), ['palavra', 'fazê-lo', 'd’água']);
  assert.equal(t.slice(p[0].inicio, p[0].fim), 'pa­la­vra');
});

test('corretor: ignora endereços, e-mails, siglas e palavras com maiúscula no meio', () => {
  const p = palavrasDoTexto('Veja https://exemplo.com/caminho e fulano@site.com.br no MATLAB e no iPhone hoje');
  assert.deepEqual(p.map(x => x.palavra), ['Veja', 'no', 'no', 'hoje']);
  assert.equal(deveVerificar('NBR'), false);
  assert.equal(deveVerificar('x'), false);
});

test('corretor: sobrenomes de citações autor-data e "et al." ficam de fora; o resto da frase continua', () => {
  const t = 'Ruído compromete a fala (Bis­ta­fa, 2018; Ermann et al., 2015). Segundo Kolarevic (2003) e Gönenç e Sorguç (2019a), a forma importa.';
  const p = palavrasDoTexto(t).map(x => x.palavra);
  for (const fora of ['Bistafa', 'Ermann', 'et', 'al', 'Kolarevic', 'Gönenç', 'Sorguç']) assert.ok(!p.includes(fora), fora);
  for (const dentro of ['Ruído', 'compromete', 'fala', 'Segundo', 'forma', 'importa']) assert.ok(p.includes(dentro), dentro);
});

test('gramática: a resposta do LanguageTool fica só com concordância/gramática (sem ortografia nem estilo)', async () => {
  const { simplificarResposta } = await import('../src/server/athenes_gramatica.js');
  const m = (id, issueType, extra = {}) => ({ offset: 0, length: 3, message: 'm', replacements: [{ value: 'x' }], rule: { id, issueType, category: { id: 'C' } }, ...extra });
  const r = simplificarResposta({ matches: [m('GENERAL_NUMBER_AGREEMENT_ERRORS', 'grammar'), m('HUNSPELL_RULE', 'misspelling'), m('PT_WORDINESS_REPLACE_X', 'style'), m('PT_BARBARISMS_REPLACE_PERFORMANCE', 'grammar'), m('UPPERCASE_SENTENCE_START', 'typographical')] });
  assert.deepEqual(r.map(x => x.regra), ['GENERAL_NUMBER_AGREEMENT_ERRORS']);
  assert.deepEqual(r[0].sugestoes, ['x']);
});

test('rota /api/gramatica: sem LanguageTool = 503; sem conta = 401; com conta repassa o texto e devolve os erros', async () => {
  const { criarRotasGramatica } = await import('../src/server/athenes_gramatica.js');
  const res = () => { const r = { code: 0, body: null, headers: {} }; r.status = (c) => { r.code = c; return r; }; r.json = (b) => { r.body = b; return r; }; r.setHeader = (k, v) => { r.headers[k] = v; }; return r; };
  const semLt = criarRotasGramatica({ env: {} })['/api/gramatica'];
  let r = res(); await semLt({ method: 'POST', headers: {}, body: { texto: 'x' } }, r); assert.equal(r.code, 503);
  const chamadas = [];
  const fetchImpl = async (url, op = {}) => {
    chamadas.push(String(url));
    if (String(url).endsWith('/auth/v1/user')) return { ok: op.headers.Authorization === 'Bearer bom', json: async () => ({ id: 'u1' }) };
    return { ok: true, json: async () => ({ language: { code: 'pt-BR' }, matches: [{ offset: 4, length: 7, message: 'Concordância', replacements: [{ value: 'vamos' }], rule: { id: 'GENERAL_VERB_AGREEMENT_ERRORS', issueType: 'grammar', category: { id: 'GRAMMAR' } } }] }) };
  };
  const rota = criarRotasGramatica({ env: { LANGUAGETOOL_URL: 'http://lt:8010', ATHENES_SUPABASE_URL: 'https://db', ATHENES_SUPABASE_ANON_KEY: 'anon' }, fetchImpl })['/api/gramatica'];
  r = res(); await rota({ method: 'POST', headers: { authorization: 'Bearer ruim' }, body: { texto: 'Nós vai' } }, r); assert.equal(r.code, 401);
  r = res(); await rota({ method: 'POST', headers: { authorization: 'Bearer bom' }, body: { texto: 'Nós vai ao laboratório' } }, r);
  assert.equal(r.code, 200);
  assert.deepEqual(r.body.erros.map(e => [e.inicio, e.fim, e.sugestoes[0]]), [[4, 11, 'vamos']]);
  assert.ok(chamadas.includes('http://lt:8010/v2/check'));
  r = res(); await rota({ method: 'POST', headers: { authorization: 'Bearer bom' }, body: { texto: 'a'.repeat(13000) } }, r); assert.equal(r.code, 413);
});
