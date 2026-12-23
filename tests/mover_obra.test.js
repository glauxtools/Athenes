// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';

const guardado = new Map();
globalThis.localStorage = { getItem: k => guardado.get(k) ?? null, setItem: (k, v) => guardado.set(k, String(v)), removeItem: k => guardado.delete(k) };

const { metodosEstudoPastas, abrirModalNovaPasta } = await import('../src/ui/athenes_estudo_artigos_pastas.js');
const { definirArtigoAbertoAtivo, salvarArtigosEstudo } = await import('../src/ui/athenes_estudo_artigos_dados.js');
const { obterPastasDriveLocais, salvarPastasDriveLocais, buscarPastaNaArvore } = await import('../src/core/athenes_colaboracao.js');

/** Página de mentira: cada seletor devolve sempre o mesmo elemento, e as janelas abertas ficam numa lista. */
function instalarPagina(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pagina = { janelas: [], foco: null, avisos: [] };
  const criar = () => {
    const partes = new Map(), ouvintes = {};
    const el = {
      dataset: {}, style: { setProperty() {} }, value: '', innerHTML: '', classList: { add() {}, remove() {}, toggle() {} },
      setAttribute() {}, remove() { pagina.janelas = pagina.janelas.filter(j => j !== el); }, focus() { pagina.foco = el; },
      addEventListener(tipo, fn) { (ouvintes[tipo] ??= []).push(fn); },
      disparar(tipo, extra = {}) { for (const fn of ouvintes[tipo] || []) fn({ target: el, stopPropagation() {}, preventDefault() {}, ...extra }); },
      querySelector(s) { if (!partes.has(s)) partes.set(s, criar()); return partes.get(s); },
      querySelectorAll(s) { return s === '[data-cor]' ? (el.cores ??= ['#111111', '#0F9488'].map(cor => Object.assign(criar(), { dataset: { cor } }))) : []; },
      appendChild(f) { pagina.avisos.push(f); }
    };
    return el;
  };
  const antes = globalThis.document, host = criar();
  globalThis.document = { createElement: criar, querySelector: () => host, getElementById: () => null, body: { appendChild: j => pagina.janelas.push(j) } };
  t.after(() => { globalThis.document = antes; });
  return pagina;
}

const RAIZ = 'pasta_bib_raiz';
function estante(artigos, { grupos = [], espelho = null } = {}) {
  salvarPastasDriveLocais([{ id: RAIZ, nome: 'Bibliografia', tipo: 'bibliografia', ...(espelho ? { zoteroEspelho: espelho } : {}), subpastas: [{ id: 'm', nome: 'Metodologia', tipo: 'bibliografia', subpastas: [] }] }]);
  const chamadas = [];
  return {
    chamadas, artigos, container: null, artigosCatalogo() { return [...this.artigos, ...grupos]; },
    ...metodosEstudoPastas,
    registrarSnapshotCatalogo() { chamadas.push('desfazer'); }, atualizarBarraPastasContadores() {}, atualizarGridCatalogo() { chamadas.push('estante'); }, aoMudarPastas() { chamadas.push('lateral'); }
  };
}

test('mover a obra muda só a pasta: o fichamento não fica com data de recém-editado', (t) => {
  instalarPagina(t);
  const obra = { id: 'a1', titulo: 'Obra', pastaId: RAIZ, fichamento: { resumoPessoal: 'velho', atualizadoEm: '2026-01-01T00:00:00.000Z' } };
  const tela = estante([obra]);
  tela.moverArtigoParaPasta('a1', 'm');
  assert.equal(tela.artigos[0], obra, 'o mesmo objeto da lista');
  assert.equal(obra.pastaId, 'm');
  assert.deepEqual(obra.pastasIds, ['m']);
  assert.ok(obra.atualizadoEm > '2026-01-01', 'a mudança de pasta segue para o servidor');
  assert.equal(obra.fichamento.atualizadoEm, '2026-01-01T00:00:00.000Z', 'senão ele venceria a anotação feita em outro aparelho');
  assert.deepEqual(tela.chamadas, ['desfazer', 'estante']);
});

test('duas obras com a mesma chave do Zotero: mover uma não mexe na outra', (t) => {
  instalarPagina(t);
  const tela = estante([{ id: 'x1', chaveZotero: 'silva2020', titulo: 'Primeira', pastaId: RAIZ }, { id: 'x2', chaveZotero: 'silva2020', titulo: 'Segunda', pastaId: RAIZ }]);
  tela.moverArtigoParaPasta('x2', 'm');
  assert.deepEqual(tela.artigos.map(a => [a.id, a.titulo, a.pastaId]), [['x1', 'Primeira', RAIZ], ['x2', 'Segunda', 'm']]);
});

test('mover a obra que está aberta: a cópia da leitura não traz a pasta antiga de volta', (t) => {
  instalarPagina(t);
  t.after(() => definirArtigoAbertoAtivo(null));
  const obra = { id: 'a1', titulo: 'Obra', pastaId: RAIZ, fichamento: { resumoPessoal: 'nota' } }, aberta = structuredClone(obra);
  const tela = estante([obra]);
  definirArtigoAbertoAtivo(aberta);
  tela.moverArtigoParaPasta('a1', 'm');
  assert.equal(tela.artigos[0].pastaId, 'm');
  salvarArtigosEstudo(tela.artigos);
  assert.deepEqual([tela.artigos[0].pastaId, aberta.pastaId], ['m', 'm'], 'nem no próximo salvamento da leitura');
});

test('salvar a obra aberta não grava por cima de outra com a mesma chave do Zotero', (t) => {
  instalarPagina(t);
  t.after(() => definirArtigoAbertoAtivo(null));
  const lista = [{ id: 'x1', chaveZotero: 'silva2020', titulo: 'Primeira' }, { id: 'x2', chaveZotero: 'silva2020', titulo: 'Segunda' }];
  definirArtigoAbertoAtivo({ id: 'x2', chaveZotero: 'silva2020', titulo: 'Segunda', fichamento: { resumoPessoal: 'nota nova' } });
  salvarArtigosEstudo(lista);
  assert.deepEqual(lista.map(a => [a.id, a.titulo, a.fichamento?.resumoPessoal]), [['x1', 'Primeira', undefined], ['x2', 'Segunda', 'nota nova']]);
});

test('obra que não pode mudar de pasta: a janela nem abre', (t) => {
  const pagina = instalarPagina(t);
  const tela = estante([{ id: 'z1', titulo: 'Do Zotero', pastaId: RAIZ, zoteroBiblioteca: 'users/1' }, { id: 'a1', titulo: 'Minha', pastaId: RAIZ }, { id: 'colega', titulo: 'Recebida', pastaId: 'dela', compartilhadoComigo: true }],
    { grupos: [{ id: 'grp', titulo: 'De grupo' }], espelho: { biblioteca: 'users/1' } });
  tela.abrirModalMoverLivro('z1');
  tela.abrirModalMoverLivro('grp');
  tela.abrirModalMoverLivro('colega');
  assert.equal(pagina.janelas.length, 0);
  tela.moverArtigoParaPasta('colega', 'm');
  assert.equal(tela.artigos[2].pastaId, 'dela', 'obra recebida entra na lista depois de aberta, e ainda assim não muda de pasta');
  tela.abrirModalMoverLivro('a1');
  assert.equal(pagina.janelas.length, 1);
});

test('Nova Pasta dentro de Mover: cria com a cor escolhida, move a obra e a lateral mostra a pasta', (t) => {
  const pagina = instalarPagina(t);
  const tela = estante([{ id: 'a1', titulo: 'Minha', pastaId: RAIZ }]);
  tela.abrirModalMoverLivro('a1');
  pagina.janelas[0].querySelector('#athBtnNovaPastaNoModalMover').disparar('click');
  assert.equal(pagina.janelas.length, 1, 'uma janela dá lugar à outra');
  const nova = pagina.janelas[0], nome = nova.querySelector('#athInputNomeNovaPastaBib');
  assert.equal(pagina.foco, nome, 'o foco entra no campo, e o Esc funciona');
  nome.value = 'Teses';
  nova.querySelectorAll('[data-cor]')[1].disparar('click');
  nova.querySelector('#athBtnConfirmarNovaPasta').disparar('click');
  const pasta = buscarPastaNaArvore(obterPastasDriveLocais(), tela.artigos[0].pastaId);
  assert.equal(pasta?.nome, 'Teses');
  assert.equal(pasta.cor, '#0F9488');
  assert.ok(tela.chamadas.includes('lateral'));
});

test('as janelas de pasta fecham no Esc e no clique que começa no fundo, não no arraste que termina nele', (t) => {
  const pagina = instalarPagina(t);
  abrirModalNovaPasta();
  const [janela] = pagina.janelas;
  janela.disparar('pointerdown', { target: {} });
  janela.disparar('click');
  assert.equal(pagina.janelas.length, 1, 'selecionar o texto e soltar fora não fecha');
  janela.disparar('keydown', { key: 'Escape' });
  assert.equal(pagina.janelas.length, 0);
  abrirModalNovaPasta();
  pagina.janelas[0].disparar('pointerdown');
  pagina.janelas[0].disparar('click');
  assert.equal(pagina.janelas.length, 0);
});
