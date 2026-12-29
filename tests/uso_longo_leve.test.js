// SPDX-License-Identifier: GPL-3.0-or-later
// Escrever por muito tempo: o que é feito a cada risco e a cada pausa não pode crescer com a biblioteca nem com o que já foi escrito.
import test from 'node:test';
import assert from 'node:assert/strict';

const guarda = new Map();
globalThis.localStorage = { getItem: k => (guarda.has(k) ? guarda.get(k) : null), setItem: (k, v) => { guarda.set(k, String(v)); }, removeItem: k => { guarda.delete(k); } };
const { gravarSessaoSupabase } = await import('../src/core/athenes_supabase_auth.js');
gravarSessaoSupabase({ access_token: 'JWT', refresh_token: 'R', expira_em: Date.now() + 36e5, user_id: 'U1' });
const { mesmoJson, copiarDado } = await import('../src/core/athenes_comparar.js');
const { HistoricoLinear, fotografarEstadoArtigo, clonarEstadoArtigo } = await import('../src/core/athenes_estudo_historico.js');
const { criarListaSincronizada } = await import('../src/core/athenes_lista_sincronizada.js');

const T = '2026-11-01T00:00:00.000Z';
const espera = ms => new Promise(r => setTimeout(r, ms));
/** Servidor que responde como o banco: devolve a versão gravada e reordena as chaves. */
function servidor(valor) {
  const s = { v: valor ? 1 : 0, valor, downloads: 0, gravacoes: 0, antesDeGravar: null };
  const virar = v => (Array.isArray(v) ? v.map(virar) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().reverse().map(k => [k, virar(v[k])])) : v);
  s.fetch = async (url, op = {}) => {
    const ok = corpo => ({ ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(corpo)) });
    const u = decodeURIComponent(url);
    if ((op.method || 'GET') === 'GET') {
      if (!s.v) return ok([]);
      if (!u.includes('conteudo_json')) return ok([{ atualizado_em: `V${s.v}` }]);
      s.downloads++; return ok([{ atualizado_em: `V${s.v}`, conteudo_json: { valor: virar(s.valor) } }]);
    }
    const corpo = JSON.parse(op.body);
    await s.antesDeGravar?.();
    if (op.method === 'PATCH' && !u.includes(`atualizado_em=eq.V${s.v}`)) return ok([]);
    s.valor = corpo.conteudo_json.valor; s.v++; s.gravacoes++;
    return ok([{ id: 'x', atualizado_em: `V${s.v}` }]);
  };
  return s;
}
const obra = (id, extra = {}) => ({ id, atualizadoEm: T, fichamento: { tracosPorPagina: { 1: [{ cor: '#314F79', pontos: [{ x: 1, y: 2 }] }] } }, ...extra });
const nova = (itens, op = {}) => { const l = criarListaSincronizada({ chave: `teste-${Math.random()}`, efemeros: ['pdfBlobUrl'], ...op }); l.obter().push(...itens); return l; };

test('comparar sem virar texto dá o mesmo resultado que o JSON em qualquer ordem de chaves', () => {
  for (const [a, b, igual] of [
    [{ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 }, true], [{ a: 1, b: undefined }, { a: 1 }, true], [{ a: 1 }, { a: 1, b: undefined }, true],
    [{ a: null }, {}, false], [{ a: NaN }, { a: null }, true], [[1, 2], [2, 1], false], [[], {}, false], [{ a: undefined, c: 1 }, { b: 1, c: 1 }, false], ['1', 1, false], [[undefined], [null], true]
  ]) assert.equal(mesmoJson(a, b), igual, JSON.stringify([a, b]));
  const o = { a: [{ b: 1 }] }; const c = copiarDado(o); c.a[0].b = 2; assert.equal(o.a[0].b, 1);
});

test('desfazer: 50 passos não copiam os riscos, e cada um volta como estava', () => {
  const art = obra('a', { conteudoPaginasPdf: [{ numero: 1, paragrafos: ['x'] }] }); const lista = art.fichamento.tracosPorPagina[1];
  art.fichamento.notasPagina = { 1: [{ id: 'n', texto: 'antes', origem: { x: 1 } }] };
  art.fichamento.porAnexo = { an1: { tracosPorPagina: { 1: [{ pontos: [{ x: 3, y: 3 }] }] }, notasPagina: {} } };
  const h = new HistoricoLinear({ limite: 50 }); h.registrarRetrato(fotografarEstadoArtigo(art));
  assert.equal(h.registrarRetrato(fotografarEstadoArtigo(art)), false, 'nada mudou, não é passo');
  assert.equal(h.registrar(JSON.stringify(clonarEstadoArtigo(art))), false, 'nem em texto');
  lista.push({ pontos: [{ x: 5, y: 5 }] }); art.fichamento.notasPagina[1][0].origem.x = 9;
  assert.equal(h.registrarRetrato(fotografarEstadoArtigo(art)), true);
  assert.equal(h.pilha[1].fichamento.tracosPorPagina[1][0], h.pilha[0].fichamento.tracosPorPagina[1][0]);
  assert.equal(h.pilha[1].fichamento.porAnexo.an1.tracosPorPagina[1][0], art.fichamento.porAnexo.an1.tracosPorPagina[1][0]);
  assert.deepEqual(h.atual(), clonarEstadoArtigo(art));
  const volta = h.desfazer(); assert.equal(volta.fichamento.tracosPorPagina[1].length, 1); assert.equal(volta.fichamento.notasPagina[1][0].origem.x, 1);
  volta.fichamento.tracosPorPagina[1][0].cor = 'outra'; assert.equal(h.atual().fichamento.tracosPorPagina[1][0].cor, '#314F79', 'quem recebe não altera o histórico');
});

test('salvar um risco só confere a obra riscada', () => {
  const l = nova([]); const itens = [obra('a'), obra('b')]; l.definir(itens);
  itens.forEach(a => { a.atualizadoEm = T; });
  let olhou = 0; Object.defineProperty(itens[1], 'titulo', { enumerable: true, get() { olhou++; return 'B'; } });
  itens[0].fichamento.tracosPorPagina[1].push({ pontos: [] }); l.definir(itens, { so: 'a' });
  assert.ok(itens[0].atualizadoEm > T); assert.equal(itens[1].atualizadoEm, T); assert.equal(olhou, 0);
  itens.pop(); l.definir(itens, { so: 'a' }); l.reiniciar();
});

test('depois de enviar, a próxima sincronização não baixa a biblioteca de volta, e o que se escreve não altera a cópia lembrada', async () => {
  const s = servidor({ itens: [obra('a'), obra('b')], excluidos: {} }); const l = nova([]);
  await l.sincronizar({ fetchImpl: s.fetch }); assert.equal(s.downloads, 1); assert.equal(s.gravacoes, 0);
  const itens = l.obter(); const a = itens.find(x => x.id === 'a');
  for (let i = 1; i <= 3; i++) {
    a.fichamento.tracosPorPagina[1].push({ pontos: [{ x: i, y: i }] }); l.definir(itens, { so: 'a' }); await espera(2);
    const r = await l.sincronizar({ fetchImpl: s.fetch });
    assert.equal(r.mudou, false, 'o próprio envio não refaz a tela'); assert.equal(s.gravacoes, i);
    assert.equal(s.valor.itens.find(x => x.id === 'a').fichamento.tracosPorPagina[1].length, i + 1);
  }
  assert.equal(s.downloads, 1); assert.equal(l.obter().find(x => x.id === 'a'), a, 'a tela continua ligada ao mesmo objeto');
  await l.sincronizar({ fetchImpl: s.fetch }); assert.equal(s.gravacoes, 3, 'sem mudança, sem envio');
  // outro aparelho gravou: aí sim baixa, e o que chegou aparece aqui
  s.valor = JSON.parse(JSON.stringify(s.valor)); Object.assign(s.valor.itens.find(x => x.id === 'b'), { titulo: 'Do PC', atualizadoEm: new Date(Date.now() + 1000).toISOString() }); s.v++;
  assert.equal((await l.sincronizar({ fetchImpl: s.fetch })).mudou, true); assert.equal(s.downloads, 2);
  const b = l.obter().find(x => x.id === 'b'); assert.equal(b.titulo, 'Do PC');
  b.fichamento.tracosPorPagina[1].push({ pontos: [] }); l.definir(l.obter(), { so: 'b' }); await espera(2);
  b.atualizadoEm = new Date(Date.now() + 2000).toISOString();
  await l.sincronizar({ fetchImpl: s.fetch }); assert.equal(s.valor.itens.find(x => x.id === 'b').fichamento.tracosPorPagina[1].length, 2);
  l.reiniciar();
});

test('o que a pessoa faz durante o envio vale: risco novo, obra nova e obra excluída', async () => {
  const s = servidor({ itens: [obra('a'), obra('b')], excluidos: {} }); const l = nova([]);
  await l.sincronizar({ fetchImpl: s.fetch }); const itens = l.obter(); const a = itens.find(x => x.id === 'a');
  a.titulo = 'editada'; l.definir(itens); await espera(2);
  s.antesDeGravar = () => { s.antesDeGravar = null; a.fichamento.tracosPorPagina[1].push({ pontos: [] }); itens.splice(itens.findIndex(x => x.id === 'b'), 1); itens.push(obra('c')); l.definir(itens); };
  await l.sincronizar({ fetchImpl: s.fetch });
  assert.deepEqual(l.obter().map(x => x.id).sort(), ['a', 'c']); assert.equal(l.obter().find(x => x.id === 'a'), a); assert.equal(a.fichamento.tracosPorPagina[1].length, 2);
  await espera(2); await l.sincronizar({ fetchImpl: s.fetch });
  assert.deepEqual(s.valor.itens.map(x => x.id).sort(), ['a', 'c']); assert.ok(s.valor.excluidos.b); assert.equal(s.valor.itens.find(x => x.id === 'a').fichamento.tracosPorPagina[1].length, 2);
  l.reiniciar();
});

test('a resposta de um envio não entra numa lista que recomeçou no meio dele', async () => {
  const s = servidor({ itens: [obra('velha')], excluidos: {} }); const l = nova([obra('a')]);
  s.antesDeGravar = () => { l.reiniciar(); l.obter().push(obra('nova')); };
  assert.equal(await l.sincronizar({ fetchImpl: s.fetch }), null); assert.deepEqual(l.obter().map(x => x.id), ['nova']); l.reiniciar();
});

test('quem volta a escrever adia o envio, mas não para sempre', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.parse(T) });
  const l = nova([]); l.adiarEnvio(4000); assert.equal(l.temEnvioPendente(), false, 'sem envio pendente não há o que adiar');
  l.definir([obra('a')], { so: 'a', esperaMs: 4000 });
  for (let s = 0; s < 29; s += 3) { t.mock.timers.tick(3000); if (s < 26) { assert.equal(l.temEnvioPendente(), true, `${s + 3}s`); l.adiarEnvio(4000); } }
  l.reiniciar();
});

test('salvar enquanto a resposta do servidor é aplicada não toma por edição daqui o que acabou de chegar', async () => {
  const riscos = Array.from({ length: 60 }, (_, i) => ({ pontos: Array.from({ length: 40 }, (_, k) => ({ x: i + k, y: k })) }));
  const s = servidor({ itens: Array.from({ length: 150 }, (_, i) => obra(`o${i}`, { fichamento: { resumoPessoal: '', tracosPorPagina: { 1: riscos } } })), excluidos: {} });
  const l = nova([]); await l.sincronizar({ fetchImpl: s.fetch });
  const chegou = new Date(Date.now() - 60000).toISOString();
  s.valor = JSON.parse(JSON.stringify(s.valor)); s.valor.itens.forEach(o => { o.fichamento.resumoPessoal = 'do PC'; o.atualizadoEm = chegou; }); s.v++;
  const o0 = l.obter().find(x => x.id === 'o0'); const fim = l.sincronizar({ fetchImpl: s.fetch }); let salvou = false; let acabou = false; fim.then(() => { acabou = true; });
  while (!acabou) { if (!salvou && o0.fichamento.resumoPessoal === 'do PC') { salvou = true; l.obter().find(x => x.id === 'o149').nota = 'daqui'; l.definir(l.obter()); } await new Promise(r => setImmediate(r)); }
  assert.equal(salvou, true, 'o teste precisa salvar no meio da aplicação'); assert.equal(o0.atualizadoEm, chegou); l.reiniciar();
});

test('mudança em outra obra não se perde quando só a caneta salvou', async () => {
  const s = servidor({ itens: [obra('a'), obra('b')], excluidos: {} }); const l = nova([]); await l.sincronizar({ fetchImpl: s.fetch });
  const [a, b] = ['a', 'b'].map(id => l.obter().find(x => x.id === id));
  b.driveFileName = 'Silva_2021.pdf'; a.fichamento.tracosPorPagina[1].push({ pontos: [] }); l.definir(l.obter(), { so: 'a' });
  await l.sincronizar({ fetchImpl: s.fetch });
  assert.equal(b.driveFileName, 'Silva_2021.pdf'); assert.equal(s.valor.itens.find(x => x.id === 'b').driveFileName, 'Silva_2021.pdf'); l.reiniciar();
});

test('o texto feito por partes é o mesmo do JSON, inclusive depois de o risco mudar', async () => {
  const { textoDaObra, copiarObra } = await import('../src/core/athenes_texto_obra.js');
  const r = { tipo: 'caneta', cor: '#111', espessura: 2, pontos: [{ x: 1, y: 2 }], extra: undefined };
  const o = { id: 'a', nada: undefined, fichamento: { resumo: '"aspas"\n', tracosPorPagina: { 1: [r, null], 2: [] }, porAnexo: { x: { tracosPorPagina: { 3: [r] }, vazio: null } }, notasPagina: {} } };
  const confere = (v) => assert.deepEqual(JSON.parse(textoDaObra(v)), JSON.parse(JSON.stringify(v)));
  confere(o); r.pontos.push({ x: 3, y: 4 }); confere(o); r.pontos = [{ x: 9, y: 9 }, { x: 8, y: 8 }]; confere(o); r.cor = '#222'; confere(o);
  const c = copiarObra(o); confere(c); c.fichamento.tracosPorPagina[1][0].cor = '#333'; confere(c); confere(o); assert.equal(r.cor, '#222');
  for (const v of [{ id: 'b' }, { id: 'c', fichamento: null }, { id: 'd', fichamento: {} }, { id: 'e', fichamento: { tracosPorPagina: null, porAnexo: [] } }]) confere(v);
});

test('app fechado antes do envio: a cópia deste aparelho volta quando é mais nova, e só quando é mais nova', async () => {
  const loja = new Map(); const depois = (req, valor) => { queueMicrotask(() => { req.result = valor; req.onsuccess?.(); }); return req; };
  const tabela = { get: k => depois({}, structuredClone(loja.get(k))), getAll: f => depois({}, structuredClone([...loja].filter(([k]) => k >= f.de && k <= f.ate).map(([, v]) => v))), put: (v, k) => { loja.set(k, structuredClone(v)); }, delete: k => { loja.delete(k); } };
  globalThis.IDBKeyRange = { bound: (de, ate) => ({ de, ate }) };
  globalThis.indexedDB = { open: () => depois({}, { close() {}, transaction: () => { const t = { objectStore: () => tabela }; setTimeout(() => t.oncomplete?.(), 0); return t; } }) };
  const dados = await import('../src/ui/athenes_estudo_artigos_dados.js'); const bib = await import('../src/core/athenes_biblioteca_artigos.js');
  const T2 = '2026-11-02T00:00:00.000Z'; const ficha = (texto, em) => ({ atualizadoEm: em, resumoPessoal: texto, tracosPorPagina: { 1: [{ pontos: [{ x: 1, y: 1 }] }] } });
  // registro único das versões anteriores, com riscos que não chegaram ao servidor em `nova` e conteúdo já apagado em outro aparelho em `velha`
  loja.set('__athenes_estudo_snapshot_v1__', { porChave: { nova: { id: 'nova', fichamento: ficha('escrito aqui', T2) }, velha: { id: 'velha', fichamento: ficha('apagado lá', T) } } });
  const s = servidor({ itens: [obra('nova', { fichamento: { atualizadoEm: T, resumoPessoal: 'antes', tracosPorPagina: {} } }), obra('velha', { atualizadoEm: T2, fichamento: { atualizadoEm: T2, resumoPessoal: '', tracosPorPagina: {} } })], excluidos: {} });
  await bib.sincronizarBiblioteca({ fetchImpl: s.fetch }); await espera(60);
  const de = id => bib.obterArtigos().find(a => a.id === id).fichamento;
  assert.equal(de('nova').resumoPessoal, 'escrito aqui'); assert.equal(de('nova').tracosPorPagina[1].length, 1);
  assert.equal(de('velha').resumoPessoal, ''); assert.deepEqual(de('velha').tracosPorPagina, {});
  await bib.sincronizarBiblioteca({ fetchImpl: s.fetch }); assert.equal(s.valor.itens.find(a => a.id === 'nova').fichamento.resumoPessoal, 'escrito aqui');
  assert.equal(loja.has('__athenes_estudo_snapshot_v1__'), false); const guardado = (await dados.lerSnapshotArtigosIdb()).porChave;
  assert.equal(guardado.nova.fichamento.resumoPessoal, 'escrito aqui'); assert.equal(guardado.velha.fichamento.resumoPessoal, '');

  // sair e entrar de novo sem recarregar a página: o que não foi enviado volta, com o que foi apagado, a folha nova e o segundo PDF
  const nova = bib.obterArtigos().find(a => a.id === 'nova'); const f = nova.fichamento;
  f.porAnexo = { x: { tracosPorPagina: { 1: [{ pontos: [{ x: 1, y: 1 }] }] } } }; f.citacoesMarcadas = [{ id: 'c' }]; f.atualizadoEm = new Date().toISOString();
  dados.salvarArtigosEstudo(bib.obterArtigos()); await espera(5); await bib.sincronizarBiblioteca({ fetchImpl: s.fetch });
  f.porAnexo.x.tracosPorPagina[1].push({ pontos: [{ x: 2, y: 2 }] }); f.resumoPessoal = ''; f.citacoesMarcadas = []; f.tracosPorPagina = { 2: [{ pontos: [{ x: 3, y: 3 }] }] };
  Object.assign(nova, { totalPaginas: 2, conteudoPaginasPdf: [{ numero: 1 }, { numero: 2 }] });
  dados.salvarArtigosEstudo(bib.obterArtigos(), nova, { soEsta: true }); await espera(40);
  bib.reiniciar(); await bib.sincronizarBiblioteca({ fetchImpl: s.fetch }); await espera(60);
  const volta = bib.obterArtigos().find(a => a.id === 'nova'); assert.notEqual(volta, nova);
  assert.equal(volta.fichamento.porAnexo.x.tracosPorPagina[1].length, 2); assert.equal(volta.fichamento.resumoPessoal, ''); assert.deepEqual(volta.fichamento.citacoesMarcadas, []);
  assert.deepEqual(Object.keys(volta.fichamento.tracosPorPagina), ['2']); assert.equal(volta.totalPaginas, 2);

  // outra conta no mesmo aparelho, com a mesma obra: a cópia da primeira não entra na segunda, nem é apagada por ela
  const { definirContaAtiva } = await import('../src/core/athenes_conta.js');
  bib.reiniciar(); definirContaAtiva({ conectado: true, autenticadoGoogle: true, email: 'b@exemplo.org' });
  gravarSessaoSupabase({ access_token: 'JWT', refresh_token: 'R', expira_em: Date.now() + 36e5, user_id: 'U2' });
  const s2 = servidor({ itens: [obra('nova', { fichamento: { atualizadoEm: T, resumoPessoal: 'da conta B', tracosPorPagina: {} } })], excluidos: {} });
  await bib.sincronizarBiblioteca({ fetchImpl: s2.fetch }); await espera(60);
  assert.equal(de('nova').resumoPessoal, 'da conta B'); assert.equal(s2.gravacoes, 0);
  assert.deepEqual([...loja.keys()].filter(k => k.endsWith('|nova')).length, 2);
  bib.reiniciar(); delete globalThis.indexedDB; delete globalThis.IDBKeyRange;
});
