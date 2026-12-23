// SPDX-License-Identifier: GPL-3.0-or-later
// As pastas não podem se repetir na raiz, voltar depois de excluídas, sumir com o Ctrl+Z nem se perder enquanto o servidor responde.
import test from 'node:test';
import assert from 'node:assert/strict';

const guarda = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), key: i => [...m.keys()][i], get length() { return m.size; }, clear: () => m.clear() }; };
globalThis.localStorage = guarda();
globalThis.sessionStorage = guarda();
const elemento = () => ({ dataset: {}, style: { setProperty() {} }, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, isConnected: true, innerHTML: '', textContent: '', setAttribute() {}, removeAttribute() {}, addEventListener() {}, removeEventListener() {}, remove() {}, focus() {}, append() {}, appendChild() {}, insertBefore() {}, querySelector: () => null, querySelectorAll: () => [], closest: () => null });
globalThis.document = { createElement: elemento, createElementNS: elemento, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {}, body: elemento(), head: elemento(), visibilityState: 'visible' };

// Servidor de mentira com a mesma trava de versão do banco. `noMeio` roda uma vez, enquanto ele responde à leitura do índice do perfil.
const servidor = { linhas: new Map(), versao: 0, noMeio: null };
const resposta = (corpo, status = 200) => ({ ok: status < 400, status, json: async () => corpo, text: async () => JSON.stringify(corpo) });
globalThis.fetch = async (url, op = {}) => {
  const u = decodeURIComponent(String(url)), metodo = op.method || 'GET';
  if (u.includes('googleapis.com')) return resposta(u.includes('q=') ? { files: [] } : { id: 'NOVA_NO_DRIVE', trashed: false });
  const id = /id=eq\.([^&]+)/.exec(u)?.[1] || (op.body ? JSON.parse(op.body).id : '');
  if (!/__dados__|__perfil__/.test(String(id))) return resposta([]);
  const linha = servidor.linhas.get(id);
  if (metodo === 'GET') {
    const corpo = linha ? [structuredClone({ conteudo_json: linha.c, atualizado_em: `V${linha.v}` })] : [];
    if (/__perfil__/.test(id) && servidor.noMeio) { const f = servidor.noMeio; servidor.noMeio = null; await f(); }
    return resposta(corpo);
  }
  if (metodo === 'POST' ? linha : !u.includes(`atualizado_em=eq.V${linha.v}`)) return resposta([], metodo === 'POST' ? 409 : 200);
  servidor.linhas.set(id, { c: JSON.parse(op.body).conteudo_json, v: ++servidor.versao });
  return resposta([{}], metodo === 'POST' ? 201 : 200);
};
const PERFIL = '__perfil__:U1', BIBLIOTECA = '__dados__:U1:biblioteca_artigos';
const por = (linha, c) => servidor.linhas.set(linha, { c: structuredClone(c), v: ++servidor.versao });
const indice = () => servidor.linhas.get(PERFIL).c;

const { gravarSessaoSupabase } = await import('../src/core/athenes_supabase_auth.js');
gravarSessaoSupabase({ access_token: 'JWT', refresh_token: 'R', expira_em: Date.now() + 36e5, user_id: 'U1', email: 'teste@exemplo.com' });
const bib = await import('../src/core/athenes_biblioteca_artigos.js');
const { obterPastasDriveLocais, salvarPastasDriveLocais, adicionarSubpastaDriveLocal, removerPastaDriveLocal, buscarPastaNaArvore } = await import('../src/core/athenes_colaboracao.js');
const { registrarPastasExcluidas, pastasExcluidasRegistradas, processarPastasExcluidas } = await import('../src/core/athenes_drive_sync.js');
const { mesclarPerfil } = await import('../src/core/athenes_perfil_servidor.js');
const { montarEstadoLocal } = await import('../src/core/athenes_perfil_local.js');
const { definirArtigoAbertoAtivo } = await import('../src/ui/athenes_estudo_artigos_dados.js');
const { coletarPastasBibliografia } = await import('../src/ui/athenes_estudo_artigos_pastas.js');
const { EstudoArtigosView } = await import('../src/ui/athenes_estudo_artigos.js');
const { ModalCompartilhar } = await import('../src/ui/athenes_compartilhar_modal.js');
const { DashboardView } = await import('../src/ui/athenes_dashboard.js');

/** As telas de verdade; só o desenho é pulado. */
class Tela extends EstudoArtigosView {
  renderizarCatalogoArtigos() {} renderizarEstudioPdfFullScreen(a) { definirArtigoAbertoAtivo(a); } atualizarGridCatalogo() {} atualizarBarraPastasContadores() {}
  alternarModoDashboardFull() {} aplicarRestauracaoArtigoNoDom() {} atualizarBotoesHistoricoEstudio() {} selecionarPastaBib() {}
}
const painel = (documentos = []) => Object.assign(Object.create(DashboardView.prototype), { documentos, container: elemento(), salvarDocumentosLocais() {}, atualizarGrid() {}, renderizarPastasLateral() {}, renderizarBannerPasta() {} });

const T = '2026-11-01T00:00:00.000Z', DEPOIS = '2026-12-01T00:00:00.000Z', RAIZ = 'pasta_bib_raiz', REL = 'pasta_rel_raiz';
const espera = (ms = 5) => new Promise(r => setTimeout(r, ms));
const bibl = (id, nome, subpastas = [], extra = {}) => ({ id, nome, tipo: 'bibliografia', ...extra, subpastas });
const raizes = (...filhas) => [bibl(RAIZ, 'Bibliografia', filhas, { origem: 'minhas' }), { id: REL, nome: 'Relatórios', tipo: 'relatorios', origem: 'minhas', subpastas: [{ id: 'r1', nome: 'Tese', tipo: 'relatorios', subpastas: [] }] }];
const arvore = () => raizes(bibl('m', 'Metodologia', [bibl('m2', 'Entrevistas')]));
const nomes = (lista) => (lista || []).map(p => (p.subpastas?.length ? { [p.nome]: nomes(p.subpastas) } : p.nome));
const INTEIRA = [{ Bibliografia: [{ Metodologia: ['Entrevistas'] }] }, { Relatórios: ['Tese'] }];
const SEM_M = ['Bibliografia', { Relatórios: ['Tese'] }];
const estado = (pastas, extra = {}) => ({ pastas, documentos: [], excluidos: {}, ...extra });
const obra = (id, pastaId, extra = {}) => ({ id, titulo: `Obra ${id}`, pastaId, atualizadoEm: T, ...extra });

/** Este computador começa igual ao servidor, com a árvore e as obras dadas. */
async function comecar(t, { pastas = arvore(), itens = [] } = {}) {
  bib.reiniciar();
  definirArtigoAbertoAtivo(null);
  for (const chave of Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))) if (/pastas_(excluidas|devolvidas)/.test(chave)) localStorage.removeItem(chave);
  sessionStorage.clear();
  servidor.noMeio = null;
  salvarPastasDriveLocais(pastas);
  por(PERFIL, { versao: 1, documentos: [], excluidos: {}, pastas });
  por(BIBLIOTECA, { valor: { itens, excluidos: {} } });
  const tela = new Tela(elemento(), {});
  t.after(() => { tela._cancelarBib?.(); bib.reiniciar(); definirArtigoAbertoAtivo(null); });
  await tela._bibliotecaInicial;
  return tela;
}

/** Clica numa opção do menu de pasta da faixa, respondendo "sim". */
function clicarNoMenu(tela, pastaId, acao) {
  const botoes = {}, criar = document.createElement;
  document.createElement = () => ({ ...elemento(), querySelector: s => (botoes[s] ??= { addEventListener(_, f) { this.clicar = f; } }) });
  globalThis.window = { innerHeight: 800, innerWidth: 1200, addEventListener() {}, removeEventListener() {}, dispatchEvent() {} };
  globalThis.confirm = () => true;
  try { tela.abrirMenuOpcoesPasta(pastaId, null, { x: 1, y: 1 }); botoes[`[data-acao="${acao}"]`].clicar(); }
  finally { document.createElement = criar; delete globalThis.window; delete globalThis.confirm; }
}
const pastaDe = (tela) => Object.fromEntries(tela.artigos.map(a => [a.id, a.pastaId]));

/* ───────────── 1. Pastas repetidas na raiz ───────────── */

/** O que o Ctrl+Z antigo gravava: a lista plana da faixa (cada pasta com as filhas dela) no lugar da árvore. */
const comCopias = (pastas) => [...coletarPastasBibliografia(pastas), ...pastas.filter(p => p.id === REL)];

test('1. cópias deixadas na raiz pelo Ctrl+Z antigo se juntam às originais, aqui e no servidor, e não voltam', () => {
  const estragada = comCopias(arvore());
  assert.deepEqual(estragada.map(p => p.id), [RAIZ, 'm', 'm2', REL], 'é assim que a árvore estragada chega');
  const documentos = [{ id: 'd', titulo: 'Doc', pastaId: 'm2', dataModificacao: T }];
  for (const [srv, loc] of [[estragada, estragada], [arvore(), estragada], [estragada, arvore()]]) {
    const r = mesclarPerfil(estado(srv), estado(loc, { documentos }));
    assert.deepEqual(nomes(r.pastas), INTEIRA);
    assert.deepEqual(nomes(r.indice.pastas), INTEIRA);
    assert.equal(r.indice.documentos[0].pastaId, 'm2', 'o documento continua na pasta dele');
    assert.equal(mesclarPerfil(r.indice, estado(r.pastas, { documentos })).mudouServidor, false, 'consertada, não muda mais');
    assert.deepEqual(nomes(mesclarPerfil(r.indice, estado(estragada, { documentos })).pastas), INTEIRA, 'um aparelho ainda estragado não a estraga de novo');
  }
});

test('1. o que só a cópia tem passa para a original: subpasta, nome e cor mais recentes, pasta do Drive', () => {
  const copia = bibl('m', 'Métodos', [bibl('nova', 'Só na cópia', [bibl('neta', 'Neta')])], { parentId: RAIZ, nomeEm: DEPOIS, cor: '#112233', corEm: DEPOIS, driveId: 'D_M' });
  const r = mesclarPerfil(estado([...arvore(), copia]), estado(arvore()));
  assert.deepEqual(nomes(r.pastas), [{ Bibliografia: [{ Métodos: ['Entrevistas', { 'Só na cópia': ['Neta'] }] }] }, { Relatórios: ['Tese'] }]);
  const m = buscarPastaNaArvore(r.pastas, 'm');
  assert.deepEqual([m.cor, m.driveId, m.parentId], ['#112233', 'D_M', RAIZ]);
  assert.deepEqual(m.subpastas.map(p => p.parentId), ['m', 'm']);
});

test('1. subpasta da cópia cuja original está em outro lugar vai para lá, sem se repetir', () => {
  const certa = raizes(bibl('m', 'Metodologia'), bibl('x', 'Outra', [bibl('m2', 'Entrevistas')]));
  const copia = bibl('m', 'Metodologia', [bibl('m2', 'Entrevistas', [bibl('m3', 'Áudios')])], { parentId: RAIZ });
  assert.deepEqual(nomes(mesclarPerfil(estado([copia, ...certa]), estado(certa)).pastas), [{ Bibliografia: ['Metodologia', { Outra: [{ Entrevistas: ['Áudios'] }] }] }, { Relatórios: ['Tese'] }]);
});

test('1. cópia de uma pasta que ganhou outro id segue para a pasta que ficou', () => {
  const deOutroPc = [...raizes(bibl('m_b', 'Metodologia')), bibl('m_b', 'Metodologia', [bibl('b2', 'Do outro PC')], { parentId: RAIZ })];
  for (const [srv, loc] of [[arvore(), deOutroPc], [arvore(), [...deOutroPc].reverse()]]) {
    const r = mesclarPerfil(estado(srv), estado(loc));
    assert.deepEqual(nomes(r.pastas).find(p => p.Bibliografia), { Bibliografia: [{ Metodologia: ['Entrevistas', 'Do outro PC'] }] });
    assert.equal(r.pastas.length, 2);
    assert.equal(r.mapaIds.m_b, 'm');
  }
});

test('1. pasta da raiz que não é cópia fica onde está: sem original na árvore, ou compartilhada ligada pela pessoa', () => {
  const semOriginal = bibl('perdida', 'Sem original', [], { parentId: 'nao_existe' });
  const ligada = { id: 'COMP', nome: 'Da colega', tipo: 'compartilhada', origem: 'compartilhada', subpastas: [] };
  const srv = [...raizes(bibl('m', 'Metodologia', [{ ...ligada, parentId: 'm' }])), semOriginal, ligada];
  assert.deepEqual(mesclarPerfil(estado(srv), estado([])).pastas.map(p => p.id), [RAIZ, REL, 'perdida', 'COMP']);
});

test('1. com o Zotero espelhado, as cópias também saem da raiz', () => {
  const colecao = bibl('zot_col_A', 'Coleção A', [], { zoteroKey: 'A', origemZotero: true });
  const local = bibl('pasta_bib_so_athenes', 'Só no Athenes', [bibl('m', 'Metodologia', [bibl('m2', 'Entrevistas')])]);
  const certa = raizes(colecao, local);
  certa[0].zoteroEspelho = { biblioteca: 'users/1', versao: 3, sincronizadoEm: T, colecoes: [{ key: 'A', nome: 'Coleção A', parentCollection: false }] };
  const r = mesclarPerfil(estado(comCopias(certa)), estado(comCopias(certa)));
  assert.deepEqual(nomes(r.pastas), [{ Bibliografia: ['Coleção A', { 'Só no Athenes': [{ Metodologia: ['Entrevistas'] }] }] }, { Relatórios: ['Tese'] }]);
});

/* ───────────── 2. Excluir pela faixa e desfazer ───────────── */

const OBRAS = () => [obra('na_pasta', 'm', { pastasIds: ['m'] }), obra('na_subpasta', 'm2', { pastasIds: ['m2'] }), obra('em_duas', 'm2', { pastasIds: ['m2', 'outra'] }), obra('fora', RAIZ)];
const pastasParaExcluir = () => raizes(bibl('m', 'Metodologia', [bibl('m2', 'Entrevistas')]), bibl('outra', 'Outra'));

test('2. pasta excluída pelo menu da faixa some também no servidor e não volta de outro computador', async (t) => {
  const tela = await comecar(t);
  clicarNoMenu(tela, 'm', 'excluir');
  assert.deepEqual(Object.keys(pastasExcluidasRegistradas()).sort(), ['m', 'm2']);
  await painel().sincronizarPerfilServidor();
  assert.deepEqual([nomes(obterPastasDriveLocais()), nomes(indice().pastas)], [SEM_M, SEM_M]);
  assert.deepEqual(nomes(mesclarPerfil(indice(), estado(arvore())).pastas), SEM_M, 'o outro computador ainda a tem: ela sai de lá');
});

test('2. as obras das subpastas da pasta excluída também voltam para a Coleção Principal; o Ctrl+Z as devolve', async (t) => {
  const tela = await comecar(t, { pastas: pastasParaExcluir(), itens: OBRAS() });
  const antes = tela.artigos.map(a => [a.id, a.pastaId, a.pastasIds]);
  clicarNoMenu(tela, 'm', 'excluir');
  assert.deepEqual(pastaDe(tela), { na_pasta: RAIZ, na_subpasta: RAIZ, em_duas: 'outra', fora: RAIZ });
  assert.deepEqual(tela.artigos.find(a => a.id === 'em_duas').pastasIds, ['outra'], 'continua na outra pasta em que também estava');
  tela.desfazerEstudo();
  assert.deepEqual(tela.artigos.map(a => [a.id, a.pastaId, a.pastasIds]), antes);
  tela.refazerEstudo();
  assert.deepEqual([pastaDe(tela).na_subpasta, buscarPastaNaArvore(obterPastasDriveLocais(), 'm')], [RAIZ, null]);
});

test('2. obra de pasta excluída não volta para ela por uma edição mais nova feita em outro aparelho', async (t) => {
  const tela = await comecar(t, { pastas: pastasParaExcluir(), itens: OBRAS() });
  clicarNoMenu(tela, 'm', 'excluir');
  const daqui = tela.artigos.find(a => a.id === 'na_pasta');
  const doOutro = { ...OBRAS()[0], fichamento: { resumoPessoal: 'nota do outro aparelho', atualizadoEm: '2099-01-01T00:00:00.000Z' }, atualizadoEm: '2099-01-01T00:00:00.000Z' };
  const [final] = bib.mesclarBiblioteca({ artigos: [doOutro], excluidos: {} }, { artigos: [daqui], excluidos: {} }).valor.artigos;
  assert.deepEqual([final.pastaId, final.fichamento.resumoPessoal], [RAIZ, 'nota do outro aparelho']);
});

test('2. Ctrl+Z da exclusão devolve a pasta aqui, no servidor e no outro computador, mesmo depois de sincronizar; refazer exclui de novo', async (t) => {
  const tela = await comecar(t);
  const outroPc = { pastas: arvore() }; // só mescla com o servidor, como faria outro aparelho
  const noOutro = () => { const r = mesclarPerfil(indice(), estado(outroPc.pastas)); outroPc.pastas = r.pastas; por(PERFIL, r.indice); return nomes(r.pastas); };
  clicarNoMenu(tela, 'm', 'excluir');
  await painel().sincronizarPerfilServidor();
  assert.deepEqual(noOutro(), SEM_M);
  await espera();
  tela.desfazerEstudo();
  assert.deepEqual(nomes(obterPastasDriveLocais()), INTEIRA);
  await painel().sincronizarPerfilServidor();
  assert.deepEqual([nomes(obterPastasDriveLocais()), nomes(indice().pastas), noOutro()], [INTEIRA, INTEIRA, INTEIRA]);
  await painel().sincronizarPerfilServidor();
  assert.deepEqual(nomes(obterPastasDriveLocais()), INTEIRA, 'e continua assim');
  await espera();
  tela.refazerEstudo();
  await painel().sincronizarPerfilServidor();
  assert.deepEqual([nomes(obterPastasDriveLocais()), nomes(indice().pastas), noOutro()], [SEM_M, SEM_M, SEM_M]);
});

test('2. desfazer a criação de uma pasta já enviada ao servidor não a traz de volta', async (t) => {
  const tela = await comecar(t);
  const nova = adicionarSubpastaDriveLocal({ parentId: RAIZ, nome: 'Criada agora', tipo: 'bibliografia' });
  tela.registrarSnapshotCatalogo({ pastasCriadas: [nova.id] });
  await painel().sincronizarPerfilServidor();
  assert.ok(buscarPastaNaArvore(indice().pastas, nova.id));
  tela.desfazerEstudo();
  await painel().sincronizarPerfilServidor();
  assert.deepEqual([nomes(obterPastasDriveLocais()), nomes(indice().pastas)], [INTEIRA, INTEIRA]);
  await espera();
  tela.refazerEstudo();
  await painel().sincronizarPerfilServidor();
  assert.ok(buscarPastaNaArvore(obterPastasDriveLocais(), nova.id) && buscarPastaNaArvore(indice().pastas, nova.id), 'refazer a devolve');
});

test('2. a exclusão feita em dois computadores e desfeita em um: vale a mudança mais recente nos dois', async (t) => {
  await comecar(t);
  registrarPastasExcluidas([{ id: 'm' }, { id: 'm2' }]); // este computador também excluiu
  const noServidor = (em) => por(PERFIL, { ...estado(arvore()), versao: 2, pastasDevolvidas: { m: em, m2: em } });
  noServidor(T); // desfeita ANTES da exclusão daqui
  await painel().sincronizarPerfilServidor();
  assert.deepEqual([nomes(obterPastasDriveLocais()), nomes(indice().pastas)], [SEM_M, SEM_M]);
  noServidor('2099-01-01T00:00:00.000Z'); // desfeita DEPOIS
  await painel().sincronizarPerfilServidor();
  assert.deepEqual([nomes(obterPastasDriveLocais()), nomes(indice().pastas)], [INTEIRA, INTEIRA]);
  assert.deepEqual(pastasExcluidasRegistradas(), {}, 'a exclusão daqui foi anulada: a pasta do Drive não vai para a lixeira');
});

test('2. pasta que já foi para a lixeira do Drive volta sem o endereço antigo, para ganhar outra no Drive', async (t) => {
  const comDrive = arvore();
  Object.assign(comDrive[0].subpastas[0], { driveId: 'D_M' });
  Object.assign(comDrive[0].subpastas[0].subpastas[0], { driveId: 'D_M2' });
  const tela = await comecar(t, { pastas: comDrive });
  clicarNoMenu(tela, 'm', 'excluir');
  await processarPastasExcluidas('TOKEN', { fetchImpl: async (u, op) => resposta(op?.method === 'PATCH' ? {} : { files: decodeURIComponent(u).includes("'D_M2'") ? [{ id: 'pdf' }] : [] }) });
  tela.desfazerEstudo();
  const agora = obterPastasDriveLocais();
  assert.equal(buscarPastaNaArvore(agora, 'm').driveId, undefined, 'estava vazia e foi para a lixeira');
  assert.equal(buscarPastaNaArvore(agora, 'm2').driveId, 'D_M2', 'tinha arquivo e continua no Drive');
});

test('2. Ctrl+Z enquanto o Drive esvazia a lista de excluídas: a exclusão não volta e a pasta sai da lixeira', async (t) => {
  const comDrive = arvore();
  Object.assign(comDrive[0].subpastas[0], { driveId: 'D_M' });
  const tela = await comecar(t, { pastas: comDrive });
  clicarNoMenu(tela, 'm', 'excluir');
  const lixeira = {};
  await processarPastasExcluidas('TOKEN', { fetchImpl: async (u, op) => {
    if (op?.method !== 'PATCH') return resposta({ files: [] });
    lixeira[/files\/([^?]+)/.exec(u)[1]] = JSON.parse(op.body).trashed;
    if (JSON.parse(op.body).trashed) { tela.desfazerEstudo(); registrarPastasExcluidas([{ id: 'excluida_no_meio' }]); }
    return resposta({});
  } });
  assert.deepEqual(nomes(obterPastasDriveLocais()), INTEIRA);
  assert.deepEqual(Object.keys(pastasExcluidasRegistradas()), ['excluida_no_meio']);
  assert.deepEqual(lixeira, { D_M: false });
});

/* ───────────── 3. Mudança feita enquanto o servidor responde ───────────── */

test('3. pasta criada, renomeada ou apagada enquanto o servidor responde continua assim depois', async (t) => {
  await comecar(t, { pastas: raizes(bibl('m', 'Metodologia', [bibl('m2', 'Entrevistas')]), bibl('velha', 'Apagada no meio')) });
  por(PERFIL, estado([...raizes(bibl('m', 'Metodologia', [bibl('m2', 'Entrevistas')]), bibl('velha', 'Apagada no meio'), bibl('outro_pc', 'Do outro PC'))]));
  servidor.noMeio = () => {
    adicionarSubpastaDriveLocal({ parentId: RAIZ, id: 'nova', nome: 'Criada no meio', tipo: 'bibliografia' });
    const agora = obterPastasDriveLocais();
    Object.assign(buscarPastaNaArvore(agora, 'm'), { nome: 'Métodos', nomeEm: new Date().toISOString() });
    salvarPastasDriveLocais(agora);
    registrarPastasExcluidas([{ id: 'velha' }]);
    removerPastaDriveLocal('velha');
  };
  await painel().sincronizarPerfilServidor();
  assert.deepEqual(nomes(obterPastasDriveLocais()), [{ Bibliografia: [{ Métodos: ['Entrevistas'] }, 'Do outro PC', 'Criada no meio'] }, { Relatórios: ['Tese'] }]);
});

test('3. Ctrl+Z de uma exclusão enquanto o servidor responde: a pasta volta e o documento continua nela', async (t) => {
  const tela = await comecar(t);
  clicarNoMenu(tela, 'm', 'excluir');
  const doc = { id: 'd', titulo: 'Doc', pastaId: 'm2', dataModificacao: T };
  servidor.noMeio = async () => { await espera(); tela.desfazerEstudo(); };
  await painel([doc]).sincronizarPerfilServidor();
  assert.deepEqual([nomes(obterPastasDriveLocais()), doc.pastaId], [INTEIRA, 'm2']);
});

test('3. o que mudou no meio é enviado logo em seguida, mesmo que o envio tenha sido pedido antes de a resposta chegar', async (t) => {
  await comecar(t);
  const p = painel();
  servidor.noMeio = async () => {
    adicionarSubpastaDriveLocal({ parentId: RAIZ, id: 'nova', nome: 'Criada no meio', tipo: 'bibliografia' });
    p.agendarPerfil(1); // o que o aviso "pastas alteradas" faz
    await espera(20);
  };
  await p.sincronizarPerfilServidor();
  for (let i = 0; i < 40 && !buscarPastaNaArvore(indice().pastas, 'nova'); i++) await espera(20);
  assert.ok(buscarPastaNaArvore(indice().pastas, 'nova'), 'a pasta chegou ao servidor');
});

test('3. compartilhar uma pasta não desfaz o que mudou nas pastas com a janela aberta', async (t) => {
  const tela = await comecar(t);
  const abrir = ModalCompartilhar.prototype.abrir;
  let janela = null;
  ModalCompartilhar.prototype.abrir = async function () { janela = this; };
  t.after(() => { ModalCompartilhar.prototype.abrir = abrir; });
  await tela.abrirModalCompartilharPasta('m');
  const agora = obterPastasDriveLocais();
  buscarPastaNaArvore(agora, 'm').nome = 'Métodos';
  salvarPastasDriveLocais(agora);
  adicionarSubpastaDriveLocal({ parentId: RAIZ, id: 'nova', nome: 'Criada no meio', tipo: 'bibliografia' });
  await janela.aoSalvar({ pessoas: { 'colega@exemplo.com': 'leitura' }, publico: false });
  assert.deepEqual(nomes(obterPastasDriveLocais()), [{ Bibliografia: [{ Métodos: ['Entrevistas'] }, 'Criada no meio'] }, { Relatórios: ['Tese'] }]);
  assert.deepEqual(buscarPastaNaArvore(obterPastasDriveLocais(), 'm').compartilhamento, { pessoas: { 'colega@exemplo.com': 'leitura' }, publico: false });
});

test('o estado enviado ao servidor leva exclusões e devoluções de pastas', async (t) => {
  const tela = await comecar(t);
  clicarNoMenu(tela, 'm', 'excluir');
  tela.desfazerEstudo();
  const e = montarEstadoLocal([]);
  assert.deepEqual([Object.keys(e.pastasExcluidas), Object.keys(e.pastasDevolvidas).sort()], [[], ['m', 'm2']]);
});
