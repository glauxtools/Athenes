// SPDX-License-Identifier: GPL-3.0-or-later
// A biblioteca de leitura não pode perder obra, pasta nem anotação ao desfazer, recarregar a página, sincronizar ou usar o Drive.
import test from 'node:test';
import assert from 'node:assert/strict';

const guarda = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), key: i => [...m.keys()][i], get length() { return m.size; }, clear: () => m.clear() }; };
globalThis.localStorage = guarda();
globalThis.sessionStorage = guarda();
const elemento = () => ({ dataset: {}, style: { setProperty() {} }, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, isConnected: true, innerHTML: '', textContent: '', setAttribute() {}, removeAttribute() {}, addEventListener() {}, removeEventListener() {}, remove() {}, focus() {}, append() {}, appendChild() {}, insertBefore() {}, querySelector: () => null, querySelectorAll: () => [], closest: () => null });
globalThis.document = { createElement: elemento, createElementNS: elemento, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {}, body: elemento(), head: elemento(), visibilityState: 'visible' };

// Servidor de mentira: guarda uma linha por dado, com a mesma trava de versão do banco. O Drive de mentira demora um pouco.
const servidor = { linhas: new Map(), versao: 0, semRede: false };
const drive = { pastas: {}, criadas: 0 };
const resposta = (corpo, status = 200) => ({ ok: status < 400, status, json: async () => corpo, text: async () => JSON.stringify(corpo) });
globalThis.fetch = async (url, op = {}) => {
  const u = decodeURIComponent(String(url)), metodo = op.method || 'GET';
  if (servidor.semRede) throw new Error('sem rede');
  if (u.includes('googleapis.com')) {
    await new Promise(r => setTimeout(r, 5));
    if (metodo === 'POST') return resposta({ id: `dir${++drive.criadas}` });
    if (/name = 'Athenes'/.test(u)) return resposta({ files: [{ id: 'RAIZ', name: 'Athenes' }] });
    const pai = /'([^']+)' in parents/.exec(u)?.[1];
    return resposta(u.includes('q=') ? { files: /name = /.test(u) ? [] : drive.pastas[pai] || [] } : { id: 'x', trashed: false });
  }
  const id = /id=eq\.([^&]+)/.exec(u)?.[1] || (op.body ? JSON.parse(op.body).id : '');
  if (!/__dados__/.test(String(id))) return resposta([]);
  const linha = servidor.linhas.get(id);
  if (metodo === 'GET') return resposta(linha ? [structuredClone({ conteudo_json: linha.c, atualizado_em: `V${linha.v}` })] : []);
  if (metodo === 'POST' ? linha : !u.includes(`atualizado_em=eq.V${linha.v}`)) return resposta([], metodo === 'POST' ? 409 : 200);
  servidor.linhas.set(id, { c: JSON.parse(op.body).conteudo_json, v: ++servidor.versao });
  return resposta([{}], metodo === 'POST' ? 201 : 200);
};
const LINHA = '__dados__:U1:biblioteca_artigos';
const porNoServidor = (itens, excluidos = {}) => servidor.linhas.set(LINHA, { c: { valor: { itens: structuredClone(itens), excluidos } }, v: ++servidor.versao });
const doServidor = () => servidor.linhas.get(LINHA).c.valor;

const { gravarSessaoSupabase } = await import('../src/core/athenes_supabase_auth.js');
gravarSessaoSupabase({ access_token: 'JWT', refresh_token: 'R', expira_em: Date.now() + 36e5, user_id: 'U1', email: 'teste@exemplo.com' });
const bib = await import('../src/core/athenes_biblioteca_artigos.js');
const { obterPastasDriveLocais, salvarPastasDriveLocais, adicionarSubpastaDriveLocal, buscarPastaNaArvore } = await import('../src/core/athenes_colaboracao.js');
const { definirArtigoAbertoAtivo, salvarArtigosEstudo, salvarArtigosEstudoDebounced } = await import('../src/ui/athenes_estudo_artigos_dados.js');
const { EstudoArtigosView } = await import('../src/ui/athenes_estudo_artigos.js');
const { mesclarPerfil } = await import('../src/core/athenes_perfil_servidor.js');
const { sincronizarPastasComDrive, importarPastasDoDrive } = await import('../src/core/athenes_drive_sync.js');

/** A tela de verdade; só o desenho é pulado. */
class Tela extends EstudoArtigosView {
  renderizarCatalogoArtigos() {} renderizarEstudioPdfFullScreen(a) { definirArtigoAbertoAtivo(a); } atualizarGridCatalogo() {} atualizarBarraPastasContadores() {}
  alternarModoDashboardFull() {} aplicarRestauracaoArtigoNoDom() {} atualizarBotoesHistoricoEstudio() {} selecionarPastaBib() {}
}
const T = '2026-11-01T00:00:00.000Z', DEPOIS = '2026-12-01T00:00:00.000Z', RAIZ = 'pasta_bib_raiz';
const obra = (id, extra = {}) => ({ id, titulo: `Obra ${id}`, pastaId: RAIZ, atualizadoEm: T, ...extra });
const arvore = () => [
  { id: RAIZ, nome: 'Bibliografia', tipo: 'bibliografia', origem: 'minhas', subpastas: [{ id: 'm', nome: 'Metodologia', tipo: 'bibliografia', subpastas: [{ id: 'm2', nome: 'Entrevistas', tipo: 'bibliografia', subpastas: [] }] }] },
  { id: 'pasta_rel_raiz', nome: 'Relatórios', tipo: 'relatorios', origem: 'minhas', subpastas: [{ id: 'r1', nome: 'Tese', tipo: 'relatorios', subpastas: [] }] }
];
const nomes = (lista) => (lista || []).map(p => (p.subpastas?.length ? { [p.nome]: nomes(p.subpastas) } : p.nome));
const INTEIRA = [{ Bibliografia: [{ Metodologia: ['Entrevistas'] }] }, { Relatórios: ['Tese'] }];

/** Abre a tela com esta biblioteca no servidor. `esperar: false` devolve antes de a lista chegar. */
async function abrir(t, itens, { esperar = true, sessao = null } = {}) {
  bib.reiniciar();
  definirArtigoAbertoAtivo(null);
  servidor.semRede = false;
  sessionStorage.clear();
  salvarPastasDriveLocais(arvore());
  porNoServidor(itens);
  if (sessao) { sessionStorage.setItem('athenes_estudio_artigo_id', sessao.id); sessionStorage.setItem('athenes_estudio_artigo_cache', JSON.stringify(sessao)); }
  const tela = new Tela(elemento(), {});
  t.after(() => { tela._cancelarBib?.(); bib.reiniciar(); definirArtigoAbertoAtivo(null); });
  if (esperar) await tela._bibliotecaInicial;
  return tela;
}
const ids = (lista) => lista.map(a => a.id).sort();

test('1. Ctrl+Z repetido não esvazia a biblioteca: para no estado que veio do servidor', async (t) => {
  const tela = await abrir(t, [obra('a'), obra('b'), obra('c')]);
  tela.moverArtigoParaPasta('a', 'm');
  assert.equal(tela.desfazerEstudo(), true);
  assert.equal(tela.artigos.find(a => a.id === 'a').pastaId, RAIZ);
  tela.desfazerEstudo(); tela.desfazerEstudo();
  assert.deepEqual(ids(tela.artigos), ['a', 'b', 'c']);
  await bib.sincronizarBiblioteca();
  assert.deepEqual([ids(doServidor().itens), doServidor().excluidos], [['a', 'b', 'c'], {}]);
  tela.refazerEstudo();
  await bib.sincronizarBiblioteca();
  assert.deepEqual([ids(doServidor().itens), doServidor().itens.find(a => a.id === 'a').pastaId], [['a', 'b', 'c'], 'm']);
});

test('1. desfazer e refazer não excluem obra que chegou de outro computador nem a que o Zotero trouxe', async (t) => {
  const tela = await abrir(t, [obra('a')]);
  tela.temLivrinhoAberto = () => true; // com o livro aberto a estante não é redesenhada
  tela.moverArtigoParaPasta('a', 'm');
  await bib.sincronizarBiblioteca();
  porNoServidor([...doServidor().itens, obra('do_outro_pc')]);
  await bib.sincronizarBiblioteca();
  tela.artigos.push(obra('do_zotero')); salvarArtigosEstudo(tela.artigos); // caminho que não registra passo
  tela.desfazerEstudo();
  assert.deepEqual(ids(tela.artigos), ['a', 'do_outro_pc', 'do_zotero']);
  tela.refazerEstudo();
  await bib.sincronizarBiblioteca();
  assert.deepEqual([ids(doServidor().itens), doServidor().excluidos], [['a', 'do_outro_pc', 'do_zotero'], {}]);
  assert.equal(doServidor().itens.find(a => a.id === 'a').pastaId, 'm');
});

test('2. desfazer um movimento deixa a árvore inteira como estava, aqui e no servidor', async (t) => {
  const tela = await abrir(t, [obra('a')]);
  tela.moverArtigoParaPasta('a', 'm');
  tela.desfazerEstudo();
  assert.deepEqual(nomes(obterPastasDriveLocais()), INTEIRA);
  tela.refazerEstudo();
  const r = mesclarPerfil({ pastas: arvore(), documentos: [], excluidos: {} }, { pastas: obterPastasDriveLocais(), documentos: [], excluidos: {} });
  assert.deepEqual(nomes(r.pastas), INTEIRA);
});

test('3. Ctrl+Z de uma nota na leitura não devolve a obra à pasta antiga', async (t) => {
  const tela = await abrir(t, [obra('a', { fichamento: { resumoPessoal: '' } })]);
  const a = tela.artigos[0];
  tela.abrirArtigoNoEstudio(a);
  tela.moverArtigoParaPasta('a', 'm');
  a.fichamento.resumoPessoal = 'nota'; tela.registrarSnapshotArtigo(a);
  tela.desfazerEstudo();
  assert.deepEqual([a.fichamento.resumoPessoal, a.pastaId, a.pastasIds], ['', 'm', ['m']]);
});

test('4. salvar a obra aberta que outro computador excluiu não grava por cima de outra com a mesma chave do Zotero', async (t) => {
  const x1 = obra('x1', { chaveZotero: 'silva2020', titulo: 'Primeira', fichamento: { resumoPessoal: 'nota da primeira', atualizadoEm: T } });
  const x2 = obra('x2', { chaveZotero: 'silva2020', titulo: 'Segunda', fichamento: { resumoPessoal: '', atualizadoEm: T } });
  const tela = await abrir(t, [x1, x2]);
  const aberta = tela.artigos.find(a => a.id === 'x2');
  tela.abrirArtigoNoEstudio(aberta);
  await bib.sincronizarBiblioteca();
  porNoServidor([x1], { x2: new Date(Date.now() + 1000).toISOString() });
  await bib.sincronizarBiblioteca();
  salvarArtigosEstudo(tela.artigos);
  await bib.sincronizarBiblioteca();
  assert.deepEqual(doServidor().itens.map(a => [a.id, a.titulo, a.fichamento.resumoPessoal]), [['x1', 'Primeira', 'nota da primeira']]);
  assert.deepEqual(Object.keys(doServidor().excluidos), ['x2']);

  aberta.fichamento.resumoPessoal = 'escrevi agora';
  salvarArtigosEstudo(tela.artigos, aberta); // editada depois de excluída: volta como ela mesma
  assert.deepEqual(tela.artigos.map(a => [a.id, a.fichamento.resumoPessoal]).sort(), [['x1', 'nota da primeira'], ['x2', 'escrevi agora']]);
});

test('5. recarregar sem rede: a cópia velha da aba não vence o que está no servidor', async (t) => {
  const velha = obra('a', { titulo: 'A', fichamento: { resumoPessoal: '' } });
  const nova = { ...velha, titulo: 'A corrigido', pastaId: 'm', pastasIds: ['m'], atualizadoEm: DEPOIS };
  const tela = await abrir(t, [nova, obra('b')], { esperar: false, sessao: velha });
  servidor.semRede = true;
  assert.equal(tela.artigoAberto?.id, 'a', 'a leitura reabre mesmo sem a lista');
  await tela._bibliotecaInicial;
  servidor.semRede = false;
  await bib.sincronizarBiblioteca();
  await bib.sincronizarBiblioteca();
  assert.deepEqual(doServidor().itens.map(a => [a.id, a.titulo, a.pastaId]).sort(), [['a', 'A corrigido', 'm'], ['b', 'Obra b', RAIZ]]);
  assert.equal(doServidor().itens.find(a => a.id === 'a').atualizadoEm, DEPOIS, 'recarregar a página não é editar');
  assert.equal(tela.artigoAberto.titulo, 'A corrigido', 'a obra aberta passa a mostrar a versão nova');
  assert.equal(tela.artigos.find(a => a.id === 'a'), tela.artigoAberto, 'e é a mesma da lista: o que for escrito nela é salvo');
  const lateral = { ...elemento(), querySelector: elemento };
  tela.renderizarColunaEsquerdaEstudio(lateral, tela.artigoAberto, tela.artigoAberto.conteudoPaginasPdf);
  assert.match(lateral.innerHTML, /\(2\)[\s\S]*A corrigido/, 'a lateral da leitura se redesenha com a lista que chegou, mesmo sem páginas guardadas');
});

test('5. recarregar antes de o envio terminar: a edição que só a cópia da aba tem não se perde', async (t) => {
  const tela = await abrir(t, [obra('a')], { esperar: false, sessao: obra('a', { atualizadoEm: DEPOIS, fichamento: { resumoPessoal: 'ainda não enviada', atualizadoEm: DEPOIS } }) });
  await tela._bibliotecaInicial;
  await bib.sincronizarBiblioteca();
  assert.equal(doServidor().itens[0].fichamento.resumoPessoal, 'ainda não enviada');
});

test('5. o que se escreve logo depois de recarregar, antes de a lista chegar, não se perde', async (t) => {
  for (const jaSalvou of [true, false]) {
    const tela = await abrir(t, [obra('a', { titulo: 'A corrigido', atualizadoEm: DEPOIS }), obra('b')], { esperar: false, sessao: obra('a', { fichamento: { resumoPessoal: '' } }) });
    tela.artigoAberto.fichamento.resumoPessoal = 'escrevi agora';
    if (jaSalvou) salvarArtigosEstudo(tela.artigos, tela.artigoAberto); else salvarArtigosEstudoDebounced(tela.artigos, 320, tela.artigoAberto);
    await tela._bibliotecaInicial;
    await bib.sincronizarBiblioteca();
    assert.equal(tela.artigoAberto.fichamento.resumoPessoal, 'escrevi agora');
    assert.deepEqual([ids(doServidor().itens), doServidor().itens.find(a => a.id === 'a').fichamento.resumoPessoal], [['a', 'b'], 'escrevi agora']);
    assert.equal(tela.artigos.find(a => a.id === 'a'), tela.artigoAberto);
    tela._cancelarBib();
  }
});

test('5. o campo de anotação que já estava na tela continua ligado à obra depois de sincronizar', async (t) => {
  const tela = await abrir(t, [obra('a', { fichamento: { resumoPessoal: '' } })], { esperar: false, sessao: obra('a', { fichamento: { resumoPessoal: '' } }) });
  const campo = tela.artigoAberto.fichamento; // é nele que a caixa de texto escreve
  await tela._bibliotecaInicial;
  for (const texto of ['primeira parte', 'primeira parte e a segunda']) {
    campo.resumoPessoal = texto;
    salvarArtigosEstudoDebounced(tela.artigos, 0);
    await new Promise(r => setTimeout(r, 5));
    await bib.sincronizarBiblioteca();
    assert.equal(doServidor().itens[0].fichamento.resumoPessoal, texto);
    const linha = servidor.linhas.get(LINHA); // o banco devolve as chaves em outra ordem
    linha.c.valor.itens = linha.c.valor.itens.map(a => ({ ...Object.fromEntries(Object.entries(a).reverse()), fichamento: Object.fromEntries(Object.entries(a.fichamento).reverse()) }));
    linha.v = ++servidor.versao;
    await bib.sincronizarBiblioteca();
  }
});

test('6. abrir uma pasta compartilhada durante a leitura fecha a obra por inteiro: o que muda depois na estante vale', async (t) => {
  const tela = await abrir(t, [obra('a')]);
  tela.abrirArtigoNoEstudio(tela.artigos[0]);
  tela.abrirPastaCompartilhadaRecebida({ pastaId: 'dela', artigos: [] });
  assert.equal(tela.artigoAberto, null);
  tela.moverArtigoParaPasta('a', 'm');
  tela.desfazerEstudo();
  assert.equal(tela.artigos[0].pastaId, RAIZ);
  assert.equal(sessionStorage.getItem('athenes_estudio_artigo_id'), null, 'recarregar a página não a reabre');
});

test('7. renomear pasta pelo menu grava o nome, vale no servidor e pode ser desfeito', async (t) => {
  const tela = await abrir(t, [obra('a')]);
  const botoes = {}, criar = document.createElement;
  t.after(() => { document.createElement = criar; delete globalThis.window; delete globalThis.prompt; });
  document.createElement = () => ({ ...elemento(), querySelector: s => (botoes[s] ??= { addEventListener(_, f) { this.clicar = f; } }) });
  globalThis.window = { innerHeight: 800, innerWidth: 1200, addEventListener() {}, removeEventListener() {}, dispatchEvent() {} };
  globalThis.prompt = () => 'Métodos';
  tela.abrirMenuOpcoesPasta('m', null, { x: 1, y: 1 });
  botoes['[data-acao="renomear"]'].clicar();
  document.createElement = criar;
  const noServidor = (servidorTem) => mesclarPerfil({ pastas: servidorTem, documentos: [], excluidos: {} }, { pastas: obterPastasDriveLocais(), documentos: [], excluidos: {} }).pastas;
  assert.equal(buscarPastaNaArvore(obterPastasDriveLocais(), 'm').nome, 'Métodos');
  const depois = noServidor(arvore());
  assert.equal(buscarPastaNaArvore(depois, 'm').nome, 'Métodos', 'o nome novo vence o do servidor');
  await new Promise(r => setTimeout(r, 5));
  tela.desfazerEstudo();
  assert.equal(buscarPastaNaArvore(noServidor(depois), 'm').nome, 'Metodologia');
});

test('8. obra movida no Athenes não volta para "Só no Athenes" quando outro computador conecta o Zotero', () => {
  const soAthenes = { pastaId: 'pasta_bib_so_athenes', pastasIds: ['pasta_bib_so_athenes'], zoteroColecoesEm: DEPOIS, atualizadoEm: DEPOIS };
  const movida = { pastaId: 'm', pastasIds: ['m'], pastaEscolhidaNoAthenes: true };
  const pastaFinal = (srv, loc) => { const a = bib.mesclarBiblioteca({ artigos: [obra('a', srv)], excluidos: {} }, { artigos: [obra('a', loc)], excluidos: {} }).valor.artigos[0]; return [a.pastaId, a.pastasIds]; };
  const M = ['m', ['m']];
  assert.deepEqual(pastaFinal(soAthenes, { ...movida, atualizadoEm: '2026-12-03T00:00:00.000Z' }), M, 'movida depois, com a marca da versão antiga');
  assert.deepEqual(pastaFinal(soAthenes, { ...movida, pastaEscolhidaEm: '2026-11-20T00:00:00.000Z', atualizadoEm: '2026-11-20T00:00:00.000Z' }), M, 'movida antes: a arrumação automática não desfaz a escolha');
  assert.deepEqual(pastaFinal({ ...movida, pastaEscolhidaEm: '2026-11-20T00:00:00.000Z' }, soAthenes), M, 'a ordem (servidor ou local) não importa');
  assert.deepEqual(pastaFinal(soAthenes, { zoteroColecoesEm: T }), ['pasta_bib_so_athenes', ['pasta_bib_so_athenes']], 'sem escolha da pessoa vale a arrumação');
  const doZotero = { zoteroBiblioteca: 'u1', pastaId: 'zot_col_B', pastasIds: ['zot_col_B'], zoteroColecoesEm: DEPOIS };
  assert.deepEqual(pastaFinal(doZotero, { ...movida, zoteroBiblioteca: 'u1', zoteroColecoesEm: T, atualizadoEm: '2026-12-03T00:00:00.000Z' }), ['zot_col_B', ['zot_col_B']], 'obra do Zotero segue as coleções do Zotero');
});

test('9. pasta criada, renomeada ou apagada enquanto o Drive responde continua assim depois', async () => {
  for (const comDrive of [sincronizarPastasComDrive, importarPastasDoDrive]) {
    salvarPastasDriveLocais(arvore());
    drive.pastas = { RAIZ: [{ id: 'F_tese', name: 'Artigos do Drive' }], F_tese: [{ id: 'F_cap', name: 'Capítulo' }] };
    const emCurso = comDrive('TOKEN');
    await new Promise(r => setTimeout(r, 7)); // o Drive ainda está respondendo
    adicionarSubpastaDriveLocal({ parentId: RAIZ, nome: 'Teses', tipo: 'bibliografia' });
    const agora = obterPastasDriveLocais();
    buscarPastaNaArvore(agora, 'm').nome = 'Métodos';
    agora[1].subpastas = [];
    salvarPastasDriveLocais(agora);
    await emCurso;
    const [bibliografia, relatorios, ...doDrive] = nomes(obterPastasDriveLocais());
    assert.deepEqual([bibliografia, relatorios], [{ Bibliografia: [{ Métodos: ['Entrevistas'] }, 'Teses'] }, 'Relatórios'], comDrive.name);
    if (comDrive === importarPastasDoDrive) assert.deepEqual(doDrive, [{ 'Artigos do Drive': ['Capítulo'] }], 'o que veio do Drive entra na árvore de agora');
    else assert.ok(buscarPastaNaArvore(obterPastasDriveLocais(), 'm').driveId, 'a pasta fica ligada à do Drive');
  }
});
