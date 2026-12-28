// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ID_ABA_INICIO,
  criarEstadoAbas,
  abrirAba,
  ativarAba,
  obterAbaAtiva,
  atualizarEstadoDaAba,
  fecharAba,
  fecharAbasEmLote,
  carregarAbasSessao,
  salvarAbasSessao,
  definirControladorAbasApp,
  obterControladorAbasApp
} from '../src/core/athenes_abas_app.js';

describe('Athenes — Motor de Abas (Fase 1, padrão Cronos)', () => {
  it('abre múltiplos artigos em abas sem duplicar o mesmo artigo e alterna preservando Início', () => {
    const st = criarEstadoAbas();
    assert.equal(st.abaAtivaId, ID_ABA_INICIO);
    assert.equal(obterAbaAtiva(st), null);

    const a1 = abrirAba(st, { tipo: 'artigo', alvoId: 'art_1', titulo: 'Artigo 1' });
    const a2 = abrirAba(st, { tipo: 'artigo', alvoId: 'art_2', titulo: 'Artigo 2' });
    assert.equal(st.abas.length, 2);
    assert.equal(st.abaAtivaId, a2.id);

    // Reabrir art_1 foca a aba existente em vez de duplicar
    const a1DeNovo = abrirAba(st, { tipo: 'artigo', alvoId: 'art_1', titulo: 'Artigo 1 Atualizado' });
    assert.equal(a1DeNovo.id, a1.id);
    assert.equal(st.abas.length, 2);
    assert.equal(st.abaAtivaId, a1.id);
    assert.equal(a1.titulo, 'Artigo 1 Atualizado');

    // Ir para Início não fecha as abas abertas
    ativarAba(st, ID_ABA_INICIO);
    assert.equal(st.abaAtivaId, ID_ABA_INICIO);
    assert.equal(st.abas.length, 2);
  });

  it('salva memória de leitura por aba (página, rolagem, PDF ativo e Lado a Lado)', () => {
    const st = criarEstadoAbas();
    const a1 = abrirAba(st, { tipo: 'artigo', alvoId: 'art_1', titulo: 'Acústica' });
    atualizarEstadoDaAba(st, a1.id, {
      pagina: 7,
      scrollTop: 1420,
      pdfAtivoId: 'anexo_trad',
      modoLadoALado: true,
      pdfSecundarioId: 'principal'
    });
    assert.equal(a1.estado.pagina, 7);
    assert.equal(a1.estado.scrollTop, 1420);
    assert.equal(a1.estado.pdfAtivoId, 'anexo_trad');
    assert.equal(a1.estado.modoLadoALado, true);
  });

  it('fecha aba individual, fecha outras e fecha à direita ativando a aba vizinha ou Início', () => {
    const st = criarEstadoAbas();
    const a1 = abrirAba(st, { tipo: 'artigo', alvoId: 'art_1', titulo: 'A1' });
    const a2 = abrirAba(st, { tipo: 'artigo', alvoId: 'art_2', titulo: 'A2' });
    const a3 = abrirAba(st, { tipo: 'artigo', alvoId: 'art_3', titulo: 'A3' });

    // Fecha aba ativa (a3) -> ativa a2
    const prox = fecharAba(st, a3.id);
    assert.equal(prox.id, a2.id);
    assert.equal(st.abas.length, 2);

    // Reabre a3 e fecha à direita de a1 -> sobra só a1
    abrirAba(st, { tipo: 'artigo', alvoId: 'art_3', titulo: 'A3' });
    fecharAbasEmLote(st, a1.id, 'direita');
    assert.deepEqual(st.abas.map(a => a.id), [a1.id]);
    assert.equal(st.abaAtivaId, a1.id);

    // Fecha a última aba -> volta para Início
    const final = fecharAba(st, a1.id);
    assert.equal(final, null);
    assert.equal(st.abaAtivaId, ID_ABA_INICIO);
  });

  it('persiste e restaura estado das abas em sessionStorage', () => {
    const mem = new Map();
    const fakeStorage = {
      getItem: (k) => (mem.has(k) ? mem.get(k) : null),
      setItem: (k, v) => mem.set(k, String(v))
    };
    const st = criarEstadoAbas();
    const a1 = abrirAba(st, { tipo: 'artigo', alvoId: 'art_9', titulo: 'Obra 9' });
    atualizarEstadoDaAba(st, a1.id, { pagina: 4, scrollTop: 500 });
    assert.equal(salvarAbasSessao(st, fakeStorage), true);

    const carregado = carregarAbasSessao(fakeStorage);
    assert.equal(carregado.abas.length, 1);
    assert.equal(carregado.abaAtivaId, a1.id);
    assert.equal(carregado.abas[0].estado.pagina, 4);
  });

  it('unifica abas de documentos e artigos PDF na mesma barra sem colidir IDs (Fase 2)', () => {
    const st = criarEstadoAbas();
    const docAba = abrirAba(st, { tipo: 'documento', alvoId: 'id_comum', titulo: 'Plano de Pesquisa', subtitulo: 'ABNT' });
    const artAba = abrirAba(st, { tipo: 'artigo', alvoId: 'id_comum', titulo: 'Artigo Acústica', subtitulo: '(DATTA, 2019)' });

    assert.equal(st.abas.length, 2);
    assert.notEqual(docAba.id, artAba.id);
    assert.equal(st.abaAtivaId, artAba.id);

    // Fechar o artigo ativa o documento aberto ao lado
    const prox = fecharAba(st, artAba.id);
    assert.equal(prox.id, docAba.id);
    assert.equal(prox.tipo, 'documento');

    // Controlador global pode ser registrado e recuperado
    const mockCtrl = { estado: st };
    definirControladorAbasApp(mockCtrl);
    assert.equal(obterControladorAbasApp(), mockCtrl);
    definirControladorAbasApp(null);
    assert.equal(obterControladorAbasApp(), null);
  });
});
