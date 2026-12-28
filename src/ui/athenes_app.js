import {criarFilaSalvamento} from '../core/athenes_fila_salvamento.js';
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Coordenador Principal da Aplicação Web e Roteamento de Telas.
 */

import { definirContaAtiva, obterContaAtiva } from '../core/athenes_conta.js';
import * as repositorio from '../core/athenes_repositorio.js';
import { sincronizarPerfil } from '../core/athenes_perfil_servidor.js';
import { montarEstadoLocal } from '../core/athenes_perfil_local.js';
import { ativarEnvioDaConexaoZotero } from '../core/athenes_zotero_conta.js';
import { DashboardView } from './athenes_dashboard.js';
import { TelaLoginView } from './athenes_login_view.js';
import { estaSessaoAtiva, encerrarSessao, obterPerfilColaborador, salvarDocumentoNoSupabase, nuvemAutenticada } from '../core/athenes_colaboracao.js';
import { criarDocumento } from '../core/athenes_documento.js';
import { carregarDocumentoDoSupabase } from '../core/athenes_colaboracao.js';
import { carregarDocumentoCompartilhado } from '../core/athenes_compartilhamento.js';
import { lerSessaoSupabase } from '../core/athenes_supabase_auth.js';
import { descarregarSalvarArtigosDebounced } from './athenes_estudo_artigos_dados.js';
import { sanitizarDocumentoImportado } from '../core/athenes_seguranca.js';
import { EditorView } from './athenes_editor.js';
import { PainelPropriedades } from './athenes_painel_propriedades.js';
import { PainelZotero } from './athenes_painel_zotero.js';
import { PainelConexoes } from './athenes_painel_conexoes.js';
import {obterArtigos,aoMudarBiblioteca,aoEditarBiblioteca} from '../core/athenes_biblioteca_artigos.js';
import {sincronizarRelacoesBiblioteca,podeEditarRelacoes} from '../core/athenes_relacoes.js';
import { PainelExportarModal } from './athenes_painel_exportar.js';
import { ReguasController } from './athenes_reguas.js';
import { carregarFontesImportadas, hidratarFontesDoDocumento, sincronizarDeclaracaoDeFontes } from './athenes_fontes_ui.js';
import { fontesUsadasNoDocumento } from '../core/athenes_fontes.js';
import { FONTES_SISTEMA } from '../core/athenes_estilos.js';

import { mostrarAviso } from './athenes_aviso.js';
import { svgIcone } from './athenes_icones.js';
import { baixarVersaoMaisNova } from '../core/athenes_versao_nuvem.js';
import { agoraISO, sincronizarRelogio } from '../core/athenes_relogio.js';
import { mesmaVersao } from '../core/athenes_colaboracao.js';
import { temAlteracaoPendente } from '../core/athenes_perfil_servidor.js';
import { listarPendentes } from '../core/athenes_pendentes_local.js';
import { registrarVersaoDocumento } from '../core/athenes_historico_versoes.js';
import { metodosAppSincronia } from './athenes_app_sincronia.js';
import { driveConectado, enviarDocumentoAoDrive, marcarSessaoDriveExpirada, obterTokenDrive, obterTokenOuConectar } from '../core/athenes_drive_sync.js';
import { obterConfigGoogleDrive } from '../core/athenes_colaboracao.js';
import {
  CHAVE_STORAGE_ABAS,
  ID_ABA_INICIO,
  carregarAbasSessao,
  salvarAbasSessao,
  abrirAba,
  ativarAba,
  obterAbaAtiva,
  atualizarEstadoDaAba,
  fecharAba,
  fecharAbasEmLote,
  definirControladorAbasApp
} from '../core/athenes_abas_app.js';
import { renderizarBarraAbasApp } from './athenes_abas_barra_ui.js';

export class AthenesApp {
  constructor(appContainer) {
    window.addEventListener('athenes:relacoes-inseridas',event=>{const doc=event.detail?.doc;if(doc&&repositorio.listar().includes(doc)){this.gravarDocumento(doc);if(this.documentoAtivo===doc)this.editorView?.renderizarFolhasPaginas?.();}});
    this._filaPersistencia=criarFilaSalvamento();this._relacoesPendentes=new Set();this._relacoesEnvios=new Map();
    const atualizarRelacoes=()=>{const artigos=obterArtigos(),docs=new Map(repositorio.listar().filter(doc=>doc.secoes).map(doc=>[doc.id,doc]));if(this.documentoAtivo)docs.set(this.documentoAtivo.id,this.documentoAtivo);for(const doc of docs.values())if(sincronizarRelacoesBiblioteca(doc,artigos)){repositorio.gravarDocumento(doc);this._relacoesPendentes.add(doc.id);if(doc!==this.documentoAtivo)this.agendarSalvamentoRelacoes(doc);}if(this.documentoAtivo&&this._relacoesPendentes.delete(this.documentoAtivo.id)){this.autoSalvar();this.editorView?.renderizarFolhasPaginas?.();}};
    this._relacoesBiblioteca=aoMudarBiblioteca(atualizarRelacoes);this._relacoesLocais=aoEditarBiblioteca(atualizarRelacoes);
    ativarEnvioDaConexaoZotero(); // trocou a chave do Zotero: vai para a conta (servidor) e para o Drive
    this.container = appContainer;
    // o salvamento é adiado alguns instantes (ver autoSalvar); ao sair da aba/página o que está pendente é gravado na hora
    this._tSalvar = null;
    this._docPendente = null;
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') this.descarregarSalvamento({ saindo: true }); });
    window.addEventListener('pagehide', () => this.descarregarSalvamento({ saindo: true }));
    window.addEventListener('beforeunload', (ev) => {
      this.descarregarSalvamento({ saindo: true });
      // nada fica no navegador: se ainda há alteração a caminho do Drive/servidor, o navegador pergunta antes de fechar
      if (this.temEnvioPendente()) { ev.preventDefault(); ev.returnValue = ''; }
    });
    window.addEventListener('athenes:drive-conectado', () => this.encerrarAvisoDeRisco()); // por qualquer tela: já há onde salvar
    this.documentoAtivo = null;
    this.tela = 'dashboard'; // 'dashboard' | 'editor'
    this.abasEstado = carregarAbasSessao();
    this._scrollRestauracaoEditor = 0;
    this._ctrlAbas = this._criarControladorAbas();
    definirControladorAbasApp(this._ctrlAbas);

    this.loginView = null;
    this.dashboardView = null;
    this.editorView = null;
    this.painelProps = null;
    this.painelZotero = null;
    this.painelConexoes = null;
    this.reguas = null;

    if (estaSessaoAtiva()) definirContaAtiva(obterPerfilColaborador()); // já conectado: os dados lidos a seguir são os desta conta
    this._fontesProntas = carregarFontesImportadas().catch(() => []); // biblioteca de fontes desta máquina (IndexedDB) antes do primeiro desenho
    this.iniciar();
  }

  iniciar() {
    sincronizarRelogio().catch(() => {}); // datas de alteração na hora do servidor (relógios dos aparelhos diferem)
    const params = new URLSearchParams(window.location.search);
    const docIdLink = params.get('doc');
    const forcarLogin = params.get('login') === '1';

    // A primeira coisa exibida ao acessar o site é a tela de login (a menos que já esteja conectado)
    if (!forcarLogin && estaSessaoAtiva()) {
      if (docIdLink) {
        this.abrirDocumentoCompartilhado(docIdLink);
        return;
      }
      let telaSalva = null;
      let idSalvo = null;
      let abaSalva = null;
      try {
        telaSalva = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('athenes_nav_tela') : null;
        idSalvo = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('athenes_estudio_artigo_id') : null;
        abaSalva = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('athenes_dash_aba') : null;
      } catch (_) {}
      if (params.get('tela') === 'editor' || params.get('editor') === '1' || telaSalva === 'editor') {
        this.carregarUltimoDocENavegarEditor();
        return;
      }
      const ehEstudio = params.get('tela') === 'estudio' || telaSalva === 'estudio' || (telaSalva !== 'dashboard' && (abaSalva === 'artigos_zotero' || Boolean(idSalvo)));
      if (ehEstudio) {
        this.navegarParaDashboard({
          abaInicial: 'artigos_zotero',
          artigoInicialId: params.get('artigo') || idSalvo,
          diretoEstudio: true
        });
        return;
      }
      this.navegarParaDashboard();
      return;
    }

    // Link de documento sem estar conectado: se o dono ativou o link público, abre só para leitura, sem pedir cadastro
    if (docIdLink && !forcarLogin) { this.abrirComoVisitante(docIdLink); return; }
    // Primeira tela no site: Login com opção de continuar conectado
    this.navegarParaLogin(docIdLink);
  }

  /** Visitante sem conta: documento com link público abre em modo leitura; nada é gravado. Senão, segue para o login. */
  async abrirComoVisitante(docIdLink) {
    this.container.innerHTML = '<p style="padding:32px; font:600 14px Nunito, sans-serif; color:#314F79;">Abrindo documento compartilhado...</p>';
    let res = null;
    try { res = await carregarDocumentoCompartilhado(docIdLink); } catch (e) { console.warn('[Athenes] Link público:', e.message); }
    const ehDocumento = res?.doc && !res.doc.pastaCompartilhada && !res.doc.artigoEstudo && res.doc.norma !== 'zotero_pdf'
      && !/^(pasta_bib_|artigo_)/.test(String(res.doc.id || docIdLink));
    if (!ehDocumento) {
      this.navegarParaLogin(docIdLink);
      if (!res) mostrarAviso('Este documento não tem link público. Entre com a conta que recebeu o convite para abri-lo.', { tipo: 'info' });
      return;
    }
    this.visitante = true;
    this.documentoAtivo = sanitizarDocumentoImportado(res.doc);
    Object.assign(this.documentoAtivo, { compartilhadoComigo: true, proprietarioExterno: true, permissao: 'leitura', proprietario: res.doc.proprietario });
    this.navegarParaEditor();
  }

  abrirDocumentoCompartilhado(docIdLink) {
    this.container.innerHTML = '<p style="padding:32px; font:600 14px Nunito, sans-serif; color:#314F79;">Abrindo documento compartilhado...</p>';
    carregarDocumentoCompartilhado(docIdLink).then(res => {
      if (!res) {
        let sessao = null;
        try { sessao = typeof lerSessaoSupabase === 'function' ? lerSessaoSupabase() : null; } catch (_) {}
        const emailInfo = sessao?.email ? `com a conta ${sessao.email}` : 'sem estar conectado';
        throw new Error(`Você está conectado ${emailInfo}, mas este documento não foi compartilhado com este e-mail (ou o link público ainda não foi ativado pelo dono). Peça ao dono para compartilhar com ${sessao?.email || 'seu e-mail'}.`);
      }
      if (res.doc?.pastaCompartilhada || String(res.doc?.id || docIdLink).startsWith('pasta_bib_')) {
        const docPasta = {
          ...res.doc,
          compartilhadoComigo: Boolean(res.doc.compartilhadoComigo),
          proprietarioExterno: Boolean(res.doc.proprietarioExterno),
          permissao: res.doc.permissao || res.papel || (res.doc.compartilhadoComigo ? 'leitura' : 'dono')
        };
        this.navegarParaDashboard();
        setTimeout(() => {
          this.dashboardView?.abrirAbaArtigosZoteroComPastaCompartilhada?.(docPasta);
        }, 120);
        return;
      }
      if (res.doc?.norma === 'zotero_pdf' || res.doc?.artigoEstudo || String(res.doc?.id || docIdLink).startsWith('artigo_')) {
        const art = res.doc.artigoEstudo ? { ...res.doc.artigoEstudo } : { ...res.doc };
        art.compartilhadoComigo = Boolean(res.doc.compartilhadoComigo);
        art.proprietarioExterno = Boolean(res.doc.proprietarioExterno);
        art.permissao = res.doc.permissao || res.papel || (art.compartilhadoComigo ? 'leitura' : 'dono');
        art.proprietario = res.doc.proprietario ? { ...res.doc.proprietario } : art.proprietario;
        art.docCompartilhadoId = res.doc.id || docIdLink;
        art.compartilhamento = res.doc.compartilhamento || art.compartilhamento || null;
        art.salvoNuvem = true;
        this.navegarParaDashboard();
        setTimeout(() => {
          this.dashboardView?.abrirAbaArtigosZoteroComArtigo?.(art);
        }, 120);
        return;
      }
      this.documentoAtivo = sanitizarDocumentoImportado(res.doc);
      Object.assign(this.documentoAtivo, { compartilhadoComigo: res.doc.compartilhadoComigo, proprietarioExterno: res.doc.proprietarioExterno, permissao: res.doc.permissao, proprietario: res.doc.proprietario, salvoNuvem: true });
      this.autoSalvar();
      this.navegarParaEditor();
    }).catch(err => {
      alert(`Não foi possível abrir o link: ${err.message}`);
      this.navegarParaDashboard();
    });
  }

  async carregarUltimoDocENavegarEditor() {
    // não há mais cópia no navegador: abre o painel, que traz a lista do servidor, e o documento é aberto de lá
    repositorio.carregarLegadoUmaVez();
    let docIdSalvo = null;
    let docCacheSalvo = null;
    try {
      if (typeof sessionStorage !== 'undefined') {
        docIdSalvo = sessionStorage.getItem('athenes_nav_doc_id');
        const raw = sessionStorage.getItem('athenes_nav_doc_cache');
        if (raw) docCacheSalvo = JSON.parse(raw);
      }
    } catch (_) {}
    const lista = repositorio.listar();
    if (docIdSalvo) {
      const achado = lista.find(d => String(d.id) === String(docIdSalvo) && !d.precisaCarregarConteudo);
      if (achado) this.documentoAtivo = achado;
    }
    if (!this.documentoAtivo && docCacheSalvo && docCacheSalvo.id) {
      this.documentoAtivo = sanitizarDocumentoImportado(docCacheSalvo);
      repositorio.gravarDocumento(this.documentoAtivo);
    }
    // Confere também a cópia de segurança local (IndexedDB) caso o sessionStorage tenha estourado o limite ou ficado para trás no F5
    try {
      const alvoId = String(docIdSalvo || this.documentoAtivo?.id || '');
      if (alvoId) {
        const pendentes = await listarPendentes(obterContaAtiva());
        const pend = (pendentes || []).find(p => String(p?.doc?.id || p?.docId) === alvoId);
        if (pend?.doc && (!this.documentoAtivo || String(pend.doc.dataModificacao || '') > String(this.documentoAtivo.dataModificacao || ''))) {
          this.documentoAtivo = sanitizarDocumentoImportado(pend.doc);
          repositorio.gravarDocumento(this.documentoAtivo);
        }
      }
    } catch (_) {}
    if (!this.documentoAtivo && lista.length > 0 && !lista[0].precisaCarregarConteudo) this.documentoAtivo = lista[0];
    if (!this.documentoAtivo) { this.navegarParaDashboard(); return; }
    await this.trazerVersaoMaisNova();
    this.navegarParaEditor();
  }

  /**
   * A cópia guardada nesta aba pode ser de antes de uma edição feita noutro computador: antes de reabrir o editor confere
   * Drive e nuvem (até ~6 s) e, se houver versão mais nova lá, abre ela. Edição local mais nova que a da nuvem continua valendo.
   */
  async trazerVersaoMaisNova() {
    const doc = this.documentoAtivo;
    if (!doc || doc.compartilhadoComigo || doc.proprietarioExterno || (!doc.driveFileId && !nuvemAutenticada())) return;
    try {
      this.container.innerHTML = '<div style="display:grid;place-items:center;height:60vh;font:700 15px var(--glx-font,\'Nunito\',sans-serif);color:#4A5A74">Conferindo a versão mais nova do documento…</div>';
    } catch (_) {}
    try {
      const remoto = await Promise.race([baixarVersaoMaisNova(doc), new Promise(res => setTimeout(() => res(null), 6000))]);
      if (!remoto || this.documentoAtivo !== doc) return;
      if (doc.versaoServidor && remoto.versaoServidor && mesmaVersao(doc.versaoServidor, remoto.versaoServidor)) return; // o servidor não mudou
      if (String(remoto.dataModificacao || '') <= String(doc.dataModificacao || '')) return;
      if (temAlteracaoPendente(doc) && doc.salvoNuvem) {
        // a cópia da aba tinha alterações que não chegaram ao servidor, e outro aparelho salvou depois: as duas ficam
        try { await this.guardarComoCopia(doc, 'alterações recuperadas'); } catch (e) { console.warn('[Athenes] Cópia das alterações da aba:', e.message); return; }
      }
      remoto.id = doc.id;
      remoto.precisaCarregarConteudo = false;
      this.documentoAtivo = remoto; // mesmo tratamento de quando o painel abre o documento da nuvem
      repositorio.gravarDocumento(this.documentoAtivo);
      mostrarAviso('Abri a versão mais nova deste documento, salva em outro aparelho.', { tipo: 'info' });
    } catch (e) {
      console.warn('[Athenes] Versão mais nova na nuvem:', e.message);
    }
  }

  navegarParaLogin(docIdLink = null) {
    this.descarregarSalvamento();
    this.editorView?.desmontarAtalhos?.(); // atalhos, ouvintes e canal ao vivo do editor não seguem ligados no login
    this.editorView = null;
    this.documentoAtivo = null; // o documento da conta que saiu não pode ser gravado na conta seguinte
    this.encerrarAvisoDeRisco();
    document.querySelectorAll('.ath-modal-backdrop').forEach(m => m.remove());
    this.tela = 'login';
    this.container.innerHTML = '<div id="athAppLogin"></div>';
    const loginBox = this.container.querySelector('#athAppLogin');

    this.loginView = new TelaLoginView(loginBox, {
      onLoginSucesso: () => {
        if (docIdLink) {
          this.abrirDocumentoCompartilhado(docIdLink);
        } else {
          this.navegarParaDashboard();
        }
      }
    });
  }

  fazerLogout() {
    encerrarSessao();
    try {
      if (typeof sessionStorage !== 'undefined') {
        ['athenes_nav_tela', 'athenes_nav_doc_id', 'athenes_nav_doc_cache', 'athenes_dash_aba', 'athenes_dash_pasta', 'athenes_estudio_artigo_id', 'athenes_estudio_pag', CHAVE_STORAGE_ABAS].forEach(k => sessionStorage.removeItem(k));
      }
    } catch (_) {}
    this.abasEstado = carregarAbasSessao();
    if (this._ctrlAbas) this._ctrlAbas.estado = this.abasEstado;
    document.querySelectorAll('.ath-modal-backdrop').forEach(m => m.remove());
    try {
      if (window.history && window.history.replaceState) {
        const url = new URL(window.location.href);
        url.searchParams.delete('tela');
        url.searchParams.delete('editor');
        url.searchParams.delete('doc');
        url.searchParams.delete('login');
        window.history.replaceState(null, '', url.pathname);
      }
    } catch (_) {}
    this.navegarParaLogin();
  }

  navegarParaDashboard({ limparSessaoEditor = false, abaInicial, artigoInicialId, diretoEstudio = false } = {}) {
    this.descarregarSalvamento();
    setTimeout(() => this.recuperarPendentes(), 1500); // alterações que ficaram sem enviar numa sessão anterior // o painel lê os documentos do armazenamento: grava antes o que ainda estava pendente
    this.editorView?.desmontarAtalhos?.(); // remove os listeners globais do editor que está saindo
    this.tela = diretoEstudio ? 'estudio' : 'dashboard';
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem('athenes_nav_tela', diretoEstudio ? 'estudio' : 'dashboard');
        if (limparSessaoEditor) {
          sessionStorage.removeItem('athenes_nav_doc_id');
          sessionStorage.removeItem('athenes_nav_doc_cache');
        }
      }
    } catch (_) {}
    this.container.innerHTML = '<div id="athAppDashboard"></div>';
    const dashBox = this.container.querySelector('#athAppDashboard');

    this.dashboardView = new DashboardView(dashBox, {
      abaInicial: abaInicial || (diretoEstudio ? 'artigos_zotero' : undefined),
      artigoInicialId,
      diretoEstudio,
      onAbrirDocumento: (doc) => {
        if (doc?.pastaCompartilhada || String(doc?.id || '').startsWith('pasta_bib_')) {
          this.dashboardView?.abrirAbaArtigosZoteroComPastaCompartilhada?.(doc);
          return;
        }
        if (doc?.norma === 'zotero_pdf' || doc?.artigoEstudo || String(doc?.id || '').startsWith('artigo_')) {
          const art = doc.artigoEstudo ? { ...doc.artigoEstudo } : { ...doc };
          if (doc.compartilhadoComigo !== undefined) art.compartilhadoComigo = Boolean(doc.compartilhadoComigo);
          if (doc.proprietarioExterno !== undefined) art.proprietarioExterno = Boolean(doc.proprietarioExterno);
          if (doc.permissao) art.permissao = doc.permissao;
          if (doc.proprietario) art.proprietario = { ...doc.proprietario };
          if (doc.id) art.docCompartilhadoId = doc.id;
          if (doc.compartilhamento) art.compartilhamento = doc.compartilhamento;
          art.salvoNuvem = true;
          this.dashboardView?.abrirAbaArtigosZoteroComArtigo?.(art);
          return;
        }
        this.documentoAtivo = sanitizarDocumentoImportado(doc);
        this.navegarParaEditor();
      },
      onLogout: () => {
        this.fazerLogout();
      }
    });
  }

  _criarControladorAbas() {
    const self = this;
    const ctrl = {
      estado: self.abasEstado,
      salvarEstadoTelaAtual() {
        if (self.tela === 'editor' && self.documentoAtivo?.id) {
          const palco = self.editorView?.container?.querySelector('#rmPrevPalco');
          atualizarEstadoDaAba(self.abasEstado, String(self.documentoAtivo.id), {
            scrollTop: palco ? palco.scrollTop : 0,
            titulo: self.documentoAtivo.titulo || 'Sem título',
            subtitulo: String(self.documentoAtivo.perfil || 'ABNT').toUpperCase()
          });
          salvarAbasSessao(self.abasEstado);
        } else if (self.dashboardView?.estudoView?.artigoAberto) {
          self.dashboardView.estudoView.salvarEstadoAbaAtual();
        }
      },
      obterDocumentos() {
        const lista = (repositorio.listar() || []).filter(
          d => d && d.id && !d.pastaCompartilhada && d.norma !== 'zotero_pdf' && !d.artigoEstudo
        );
        if (self.documentoAtivo?.id && !lista.some(d => String(d.id) === String(self.documentoAtivo.id))) {
          lista.unshift(self.documentoAtivo);
        }
        return lista;
      },
      obterArtigos() {
        const ev = self.dashboardView?.estudoView;
        if (ev && (ev.artigos?.length || ev.artigosCompartilhados?.length || ev.artigosGruposZotero?.length)) {
          return [...(ev.artigos || []), ...(ev.artigosCompartilhados || []), ...(ev.artigosGruposZotero || [])];
        }
        return obterArtigos() || [];
      },
      async abrirDocumento(doc, estadoAba = null) {
        if (!doc) return;
        ctrl.salvarEstadoTelaAtual();
        let docCompleto = doc;
        if (doc.precisaCarregarConteudo) {
          try {
            if (self.dashboardView?.carregarDocumentoCompleto) {
              docCompleto = await self.dashboardView.carregarDocumentoCompleto(doc);
            } else {
              const remoto = await baixarVersaoMaisNova(doc);
              if (remoto) {
                docCompleto = remoto;
                docCompleto.id = doc.id;
                docCompleto.precisaCarregarConteudo = false;
                repositorio.gravarDocumento(docCompleto);
              }
            }
          } catch (e) {
            mostrarAviso?.(`Não foi possível carregar o documento: ${e?.message || e}`);
            return;
          }
        }
        self._scrollRestauracaoEditor = Number(estadoAba?.scrollTop || 0);
        self.documentoAtivo = sanitizarDocumentoImportado(docCompleto);
        self.navegarParaEditor();
      },
      abrirArtigo(art, estadoAba = null) {
        if (!art?.id) return;
        ctrl.salvarEstadoTelaAtual();
        abrirAba(self.abasEstado, {
          tipo: 'artigo',
          alvoId: art.id,
          titulo: art.titulo || 'Artigo',
          subtitulo: art.ano ? String(art.ano) : ''
        });
        salvarAbasSessao(self.abasEstado);
        const ev = self.dashboardView?.estudoView;
        if (self.tela !== 'editor' && ev) {
          if (estadoAba) ev._estadoRestauracaoAba = estadoAba;
          ev.abrirArtigoNoEstudio(art, estadoAba?.pagina || 1);
          return;
        }
        self.navegarParaDashboard({
          abaInicial: 'artigos_zotero',
          artigoInicialId: String(art.id),
          diretoEstudio: true
        });
        const evNovo = self.dashboardView?.estudoView;
        if (evNovo && estadoAba) {
          evNovo._estadoRestauracaoAba = estadoAba;
        }
      },
      ativarAba(aba) {
        if (!aba || !aba.alvoId) return;
        if (aba.tipo === 'documento') {
          if (self.tela === 'editor' && String(self.documentoAtivo?.id) === String(aba.alvoId)) {
            ativarAba(self.abasEstado, aba.id);
            salvarAbasSessao(self.abasEstado);
            ctrl.atualizarBarrasAbasVisiveis();
            return;
          }
          const alvo = ctrl.obterDocumentos().find(d => String(d.id) === String(aba.alvoId));
          if (!alvo) {
            fecharAba(self.abasEstado, aba.id);
            salvarAbasSessao(self.abasEstado);
            ctrl.atualizarBarrasAbasVisiveis();
            return;
          }
          ativarAba(self.abasEstado, aba.id);
          salvarAbasSessao(self.abasEstado);
          ctrl.abrirDocumento(alvo, aba.estado || null);
          return;
        }
        // Artigo PDF
        const evAtual = self.dashboardView?.estudoView;
        if (self.tela !== 'editor' && evAtual?.artigoAberto && String(evAtual.artigoAberto.id) === String(aba.alvoId)) {
          ativarAba(self.abasEstado, aba.id);
          salvarAbasSessao(self.abasEstado);
          ctrl.atualizarBarrasAbasVisiveis();
          return;
        }
        const art = ctrl.obterArtigos().find(a => a && String(a.id) === String(aba.alvoId));
        if (art) {
          ativarAba(self.abasEstado, aba.id);
          salvarAbasSessao(self.abasEstado);
          ctrl.abrirArtigo(art, aba.estado || null);
        } else if (self.tela === 'editor') {
          // Pode ser artigo compartilhado ainda não carregado na memória do editor: abre no Estúdio por ID
          ctrl.salvarEstadoTelaAtual();
          ativarAba(self.abasEstado, aba.id);
          salvarAbasSessao(self.abasEstado);
          self.navegarParaDashboard({
            abaInicial: 'artigos_zotero',
            artigoInicialId: String(aba.alvoId),
            diretoEstudio: true
          });
        } else {
          fecharAba(self.abasEstado, aba.id);
          salvarAbasSessao(self.abasEstado);
          ctrl.atualizarBarrasAbasVisiveis();
        }
      },
      irParaInicio() {
        ctrl.salvarEstadoTelaAtual();
        ativarAba(self.abasEstado, ID_ABA_INICIO);
        salvarAbasSessao(self.abasEstado);
        if (self.tela === 'editor') {
          self.autoSalvar();
          self.navegarParaDashboard({ limparSessaoEditor: true });
          return;
        }
        const ev = self.dashboardView?.estudoView;
        if (ev?.artigoAberto) {
          ev.fecharObraAberta();
          ev.renderizar();
          return;
        }
        ctrl.atualizarBarrasAbasVisiveis();
      },
      fecharAba(abaId) {
        const eraAtiva = self.abasEstado.abaAtivaId === abaId;
        const proxima = fecharAba(self.abasEstado, abaId);
        salvarAbasSessao(self.abasEstado);
        if (eraAtiva) {
          if (proxima) ctrl.ativarAba(proxima);
          else ctrl.irParaInicio();
        } else {
          ctrl.atualizarBarrasAbasVisiveis();
        }
      },
      fecharAbasEmLote(abaId, modo) {
        fecharAbasEmLote(self.abasEstado, abaId, modo);
        salvarAbasSessao(self.abasEstado);
        const ativa = obterAbaAtiva(self.abasEstado);
        const noEditorDiferente = self.tela === 'editor' && (!ativa || ativa.tipo !== 'documento' || String(ativa.alvoId) !== String(self.documentoAtivo?.id));
        const noEstudioDiferente = self.tela !== 'editor' && self.dashboardView?.estudoView?.artigoAberto
          && (!ativa || ativa.tipo !== 'artigo' || String(ativa.alvoId) !== String(self.dashboardView.estudoView.artigoAberto.id));
        if (noEditorDiferente || noEstudioDiferente) {
          if (ativa) ctrl.ativarAba(ativa);
          else ctrl.irParaInicio();
        } else {
          ctrl.atualizarBarrasAbasVisiveis();
        }
      },
      atualizarBarrasAbasVisiveis() {
        if (typeof document === 'undefined') return;
        const barEditor = document.getElementById('athEditorAbasTopo');
        if (barEditor) ctrl.renderizarBarra(barEditor, { ocultarSeVazia: false });
        const barEstudio = document.getElementById('athEstudioAbasTopo');
        if (barEstudio) ctrl.renderizarBarra(barEstudio, { ocultarSeVazia: false });
        const barDash = document.getElementById('athDashAbasBar');
        if (barDash) ctrl.renderizarBarra(barDash, { ocultarSeVazia: false });
      },
      renderizarBarra(containerEl, { ocultarSeVazia = false } = {}) {
        if (!containerEl) return;
        renderizarBarraAbasApp(containerEl, self.abasEstado, {
          ocultarSeVazia,
          documentos: ctrl.obterDocumentos(),
          artigos: ctrl.obterArtigos(),
          aoAtivarInicio: () => ctrl.irParaInicio(),
          aoAtivarAba: (aba) => ctrl.ativarAba(aba),
          aoFecharAba: (abaId) => ctrl.fecharAba(abaId),
          aoFecharOutras: (abaId) => ctrl.fecharAbasEmLote(abaId, 'outras'),
          aoFecharDireita: (abaId) => ctrl.fecharAbasEmLote(abaId, 'direita'),
          aoEscolherNovoArtigo: (art) => ctrl.abrirArtigo(art),
          aoEscolherNovoDocumento: (doc) => ctrl.abrirDocumento(doc)
        });
      }
    };
    return ctrl;
  }

  navegarParaEditor() {
    const relacoesMudaram=sincronizarRelacoesBiblioteca(this.documentoAtivo,obterArtigos());
    if(relacoesMudaram||this._relacoesPendentes?.delete(this.documentoAtivo?.id))this.autoSalvar();
    this.editorView?.desmontarAtalhos?.();
    this.tela = 'editor';
    if (!this.visitante && this.documentoAtivo?.id) {
      abrirAba(this.abasEstado, {
        tipo: 'documento',
        alvoId: this.documentoAtivo.id,
        titulo: this.documentoAtivo.titulo || 'Sem título',
        subtitulo: String(this.documentoAtivo.perfil || 'ABNT').toUpperCase()
      });
      salvarAbasSessao(this.abasEstado);
    }
    try {
      if (typeof sessionStorage !== 'undefined' && this.documentoAtivo) {
        sessionStorage.setItem('athenes_nav_tela', 'editor');
        if (this.documentoAtivo.id) sessionStorage.setItem('athenes_nav_doc_id', String(this.documentoAtivo.id));
        sessionStorage.setItem('athenes_nav_doc_cache', JSON.stringify(this.documentoAtivo));
      }
    } catch (_) {}
    this.iniciarVigiaVersao(); // outro aparelho salvou? o editor aberto aqui se atualiza
    this.iniciarIndicadorSalvo(); // bolinha no botão Salvar: pendente, salvando, salvo ou erro
    setTimeout(() => this.recuperarPendentes(), 1500);
    this.container.innerHTML = '<div id="athAppEditor"></div>';
    const editorBox = this.container.querySelector('#athAppEditor');
    this.painelProps = null;

    this.editorView = new EditorView(editorBox, this.documentoAtivo, {
      onSalvarAgora: () => this.salvarAgora(),
      onAlterado: (doc) => {
        const tituloAntes = this.documentoAtivo?.titulo;
        this.documentoAtivo = doc;
        this.autoSalvar();
        if (this.painelProps) {
          this.painelProps.doc = doc;
        }
        if (!this.visitante && doc?.id && doc.titulo && doc.titulo !== tituloAntes) {
          atualizarEstadoDaAba(this.abasEstado, String(doc.id), {
            titulo: doc.titulo,
            subtitulo: String(doc.perfil || 'ABNT').toUpperCase()
          });
          salvarAbasSessao(this.abasEstado);
          this._ctrlAbas?.atualizarBarrasAbasVisiveis?.();
        }
      },
      onSelecionarBloco: (bloco, pagina) => {
        if (this.painelProps) this.painelProps.setSelecao(bloco, pagina);
      },
      onSalvoRemoto: (info, docEditor) => this.aoSalvoRemoto(info, docEditor),
      onDocumentoTrocadoAoVivo: (doc) => {
        if (this.documentoAtivo?.id === doc.id) this.documentoAtivo = doc;
        if (this.painelProps) this.painelProps.doc = doc;
      },
      onEditarEstilo: (estilo) => {
        if (this.painelProps) this.painelProps.setEstilo(estilo);
      },
      onSelecaoCelulaTabela: (blocoId) => {
        this.painelProps?.atualizarCelulaTabela?.(blocoId);
      },
      onRenderizado: (inspetorEl) => this.montarPainelProps(inspetorEl),
      onVoltarDashboard: () => {
        if (this.visitante) { this.visitante = false; this.documentoAtivo = null; this.navegarParaLogin(); return; } // visitante: sair leva ao login
        this._ctrlAbas?.irParaInicio?.();
      },
      onLogout: () => {
        this.fazerLogout();
      },
      onAbrirExportar: () => {
        new PainelExportarModal(this.documentoAtivo);
      },
      onDividirBloco: (bloco) => {
        if (this.editorView) this.editorView.dividirBlocoAtual(bloco?.id);
      },
      onAbrirZotero: () => {
        this.abrirModalZotero();
      },
      onAbrirConexoes: () => {
        this.abrirModalConexoes();
      }
    });
    this.hidratarFontes(this.documentoAtivo);
    const scrollAlvo = this._scrollRestauracaoEditor || 0;
    this._scrollRestauracaoEditor = 0;
    if (scrollAlvo > 0 && typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        const palco = this.editorView?.container?.querySelector('#rmPrevPalco');
        if (palco) palco.scrollTop = scrollAlvo;
      });
    }
  }

  /** Abrir documento/template: baixa e ativa as fontes dos estilos que esta máquina ainda não tem e redesenha com as métricas certas. */
  async hidratarFontes(doc) {
    try {
      const antes = new Set(Object.keys(FONTES_SISTEMA));
      await this._fontesProntas;
      const { baixadas, falhas } = await hidratarFontesDoDocumento(doc);
      if (doc !== this.documentoAtivo || !this.editorView) return;
      const novasLocais = [...fontesUsadasNoDocumento(doc)].some(id => FONTES_SISTEMA[id]?.importada && !antes.has(id));
      if (baixadas.length || novasLocais) {
        this.editorView.aposAlteracaoExterna?.(true);
        if (this.painelProps && !this.painelProps._rascEstiloAtivo) this.painelProps.renderizar?.();
      }
      if (baixadas.length) {
        mostrarAviso?.(`Fontes baixadas e prontas offline: ${baixadas.join(', ')}.`, { tipo: 'ok', ms: 5000 });
      }
      if (falhas.length) mostrarAviso?.(`Fonte indisponível neste computador: ${falhas.map(f => f.nome).join(', ')}. O texto usa uma fonte parecida até você baixá-la ou importá-la.`);
    } catch (_) { /* sem fontes extras: segue com as do sistema */ }
  }

  /** O editor recria o DOM a cada redesenho; o inspetor é remontado no novo contêiner. */
  montarPainelProps(inspetorEl) {
    if (!inspetorEl) return;
    const editor = this.editorView;
    const estiloAnteriorId = this.painelProps?.estiloSelecionado?.id || null;
    this.painelProps?.aplicarRascunhoEstiloPendente?.();
    const docAtivo = editor ? editor.doc : this.documentoAtivo;
    this.painelProps = new PainelPropriedades(inspetorEl, docAtivo, {
      onAlterado: (doc, estrutural) => {
        if (this.editorView) {
          this.editorView.aposAlteracaoExterna(!!estrutural);
          this.documentoAtivo = this.editorView.doc;
        }
        this.autoSalvar();
      },
      onDividirBloco: (bloco) => {
        if (this.editorView) this.editorView.dividirBlocoAtual(bloco?.id);
      },
      onAbrirZotero: () => {
        this.abrirModalZotero();
      },
      obterTabelaDom: (blocoId) => this.editorView?.container?.querySelector(`table[data-bloco-id="${blocoId}"]`) || null,
      obterSelecaoTabela: (blocoId) => this.editorView?._selTabelas?.get(blocoId) || null,
      onAlteradoRapido: () => {
        this.editorView?.notificarMudancaRapida?.();
      }
    });
    if (estiloAnteriorId && !editor?.blocoSelecionado) {
      const est = (docAtivo?.estilos || []).find(e => e.id === estiloAnteriorId);
      if (est) { this.painelProps.setEstilo(est); return; }
    }
    if (editor && editor.blocoSelecionado) {
      this.painelProps.setSelecao(editor.blocoSelecionado, null);
    }
  }

  abrirModalZotero() {
    const posicaoCitacao = this.editorView?.capturarPosicaoCitacao?.();
    const modal = document.createElement('div');
    modal.className = 'ath-modal-backdrop';
    modal.innerHTML = `
      <div class="ath-modal ath-modal-zotero" style="max-width: min(1100px, 94vw); width: min(1100px, 94vw);">
        <div class="ath-modal-head">
          <h2>Biblioteca Zotero & Fichamento de Leitura</h2>
          <button type="button" class="ath-btn ath-btn-icon" id="athModalZoteroFechar" title="Fechar" aria-label="Fechar">${svgIcone('fechar', 16)}</button>
        </div>
        <div class="ath-modal-corpo" id="athModalZoteroCorpo" style="padding:0; overflow:hidden; display:flex; flex-direction:column;"></div>
      </div>
    `;

    document.body.appendChild(modal);

    const fechar = () => modal.remove();
    modal.querySelector('#athModalZoteroFechar').addEventListener('click', fechar);
    let clicouNoFundoZot = false;
    modal.addEventListener('pointerdown', e => { clicouNoFundoZot = e.target === modal; });
    modal.addEventListener('click', e => { if (clicouNoFundoZot && e.target === modal) fechar(); clicouNoFundoZot = false; });

    const corpo = modal.querySelector('#athModalZoteroCorpo');
    new PainelZotero(corpo, this.documentoAtivo, {
      onInserirCitacao: (ref, formato, opcoes) => {
        fechar();
        this.editorView.inserirCitacaoNoCursor(ref, formato, opcoes, posicaoCitacao);
      },
      onInserirCitacaoLonga: (ref, dados) => {
        fechar();
        this.editorView.inserirCitacaoLonga(ref, dados);
      },
      onAlterado: () => {
        this.editorView?.salvarSnapshot?.();
        this.editorView?.renderizarFolhasPaginas?.();
        this.autoSalvar();
      }
    });
  }

  agendarSalvamentoRelacoes(doc) {
    clearTimeout(this._relacoesEnvios.get(doc.id));const conta=obterContaAtiva();
    this._relacoesEnvios.set(doc.id,setTimeout(async()=>{
      this._relacoesEnvios.delete(doc.id);
      const valido=()=>conta===obterContaAtiva()&&podeEditarRelacoes(doc)&&repositorio.listar().includes(doc);
      const results=await this._filaPersistencia.executar(doc.id,async()=>{if(!valido())return [];const jobs=[];
      if(nuvemAutenticada())jobs.push(salvarDocumentoNoSupabase(doc,obterPerfilColaborador(),undefined,{preservarData:true}));
      if(driveConectado())jobs.push((async()=>{const token=await obterTokenDrive();if(!valido())return;if(!token)throw Error('Reconecte o Google Drive.');return enviarDocumentoAoDrive(doc,token);})());
      if(!jobs.length)return [];return Promise.allSettled(jobs);});if(!valido()||!results.length)return;
      if(results.some(r=>r.status==='rejected'))mostrarAviso('Não foi possível salvar a atualização de relações em '+doc.titulo+'. Abra o documento para tentar novamente.');
      else{this._relacoesPendentes.delete(doc.id);this.avisarServidorDoPerfil();}
    },700));
  }

  abrirModalConexoes() {
    const modal = document.createElement('div');
    modal.className = 'ath-modal-backdrop';
    modal.innerHTML = `
      <div class="ath-modal ath-relations-modal">
        <div class="ath-modal-head">
          <h2>Grafo de Conexões Bibliográficas (Obras, Autores, Temas e Variáveis)</h2>
          <button type="button" data-rel-close id="athModalConexoesFechar" title="Fechar" aria-label="Fechar">${svgIcone('fechar', 16)}</button>
        </div>
        <div class="ath-modal-corpo" id="athModalConexoesCorpo" data-rel-body></div>
      </div>
    `;

    document.body.appendChild(modal);

    const corpo = modal.querySelector('#athModalConexoesCorpo');
    const painel=new PainelConexoes(corpo, this.documentoAtivo,{onChange:()=>{this.editorView?.salvarSnapshot?.();this.editorView?.renderizarFolhasPaginas?.();this.autoSalvar();}});
    const fechar = () => { painel.destroy(); modal.remove(); };
    modal.querySelector('#athModalConexoesFechar').addEventListener('click', fechar);
    let clicouNoFundoCon = false;
    modal.addEventListener('pointerdown', e => { clicouNoFundoCon = e.target === modal; });
    modal.addEventListener('click', e => { if (clicouNoFundoCon && e.target === modal) fechar(); clicouNoFundoCon = false; });
  }

  /** Aviso com o botão que resolve. `fixo`: o texto só existe na memória, então o aviso fica até haver onde salvar. */
  avisarRisco(msg, rotulo, { fixo = true } = {}) {
    if (fixo) this._fecharAvisoRisco?.(); // um aviso fixo por vez: o anterior ficaria na tela sem ninguém para fechá-lo
    const fechar = mostrarAviso(msg, {
      tipo: 'aviso', forcar: true, ...(fixo ? { ms: 0 } : {}),
      acao: { rotulo, icone: 'drive', fn: () => this.conectarDriveDoAviso() }
    });
    if (fixo) this._fecharAvisoRisco = fechar;
  }

  encerrarAvisoDeRisco() {
    this._fecharAvisoRisco?.();
    this._fecharAvisoRisco = null;
    this._avisouSemDestino = false;
    this._avisouReconectar = false;
  }

  /** Nada de `await` antes de pedir o acesso: o navegador só deixa abrir a janela do Google dentro do clique. */
  async conectarDriveDoAviso() {
    if (this.tela !== 'editor' && this.dashboardView) return this.dashboardView.conectarDrive(); // mostra "Conectando…" e já sincroniza tudo
    try {
      await obterTokenOuConectar();
      this.agendarEnvioDrive();
    } catch (e) {
      mostrarAviso(`Não foi possível conectar ao Google Drive: ${e.message}`);
    }
  }

  /** Com o Drive conectado, o documento sobe (na pasta dele) alguns segundos depois da última alteração. */
  agendarEnvioDrive(doc = this.documentoAtivo) {
    if (!driveConectado() || !doc || doc.proprietarioExterno || doc.compartilhadoComigo) return; // documento de outra pessoa não vai para o SEU Drive
    const conta=obterContaAtiva();
    clearTimeout(this._tDrive);
    this._tDrive = setTimeout(async () => {
      this._tDrive = null;
      this._enviando = (this._enviando || 0) + 1;
      try {
        const token = await obterTokenDrive();
        if (!token) {
          if (!this._avisouReconectar) {
            this._avisouReconectar = true;
            this.avisarRisco('A conexão com o Google Drive venceu.', 'Reconectar Drive', { fixo: !nuvemAutenticada() }); // com a nuvem ligada o texto está a salvo lá
          }
          return;
        }
        this.encerrarAvisoDeRisco();
        const driveIdAntes = doc.driveFileId || '';
        await this._filaPersistencia.executar(doc.id,()=>conta===obterContaAtiva()?enviarDocumentoAoDrive(doc,token):undefined);
        if (!nuvemAutenticada()) this.marcarSalvo('no Google Drive');
        this.autoSalvar({ semDrive: true });
        if (!driveIdAntes && doc.driveFileId && nuvemAutenticada()) {
          // Propaga o driveFileId recém-criado para a cópia no Supabase para que outros dispositivos nunca criem um 2º arquivo no Drive
          this.agendarEnvioNuvem(doc);
        }
        this.avisarServidorDoPerfil(); // grava driveFileId/driveFolderId sem reagendar nem mudar dataModificacao
      } catch (e) {
        if (e.sessaoExpirada) marcarSessaoDriveExpirada();
        mostrarAviso(`Não foi possível enviar "${doc.titulo}" ao Google Drive: ${e.message}`);
      } finally {
        this._enviando = Math.max(0, (this._enviando || 1) - 1);
      }
    }, 2000);
  }

  /** O índice do perfil no servidor passa a conhecer o arquivo no Drive / a cópia na nuvem (a lista daqui só existe na memória). */
  avisarServidorDoPerfil() {
    if (!nuvemAutenticada()) return;
    clearTimeout(this._tPerfil);
    this._tPerfil = setTimeout(() => { sincronizarPerfil(montarEstadoLocal(repositorio.listar())).catch(e => console.warn('[Athenes] Índice do perfil:', e.message)); }, 600);
  }

  /** Cópia do documento na nuvem protegida (servidor) logo depois da última alteração; só o que a pessoa pode gravar. */
  agendarEnvioNuvem(doc = this.documentoAtivo) {
    if (!doc || !nuvemAutenticada()) return;
    if ((doc.compartilhadoComigo || doc.proprietarioExterno) && doc.permissao === 'leitura') return;
    const conta=obterContaAtiva();
    clearTimeout(this._tNuvem);
    this._tNuvem = setTimeout(async () => {
      this._tNuvem = null;
      await this.enviarNuvemAgora(doc, conta); // com conferência de versão, reenvio e cópia de segurança (athenes_app_sincronia.js)
    }, 2000);
  }

  /**
   * Marca o documento como alterado e agenda a gravação. Serializar e gravar a lista inteira (vários MB com imagens) a cada
   * tecla custava ~30 ms síncronos; agora a digitação só carimba a data e a gravação acontece ~400 ms depois da última alteração.
   */
  autoSalvar({ semDrive = false, imediato = false } = {}) {
    if (!this.documentoAtivo || this.visitante) return;
    sincronizarDeclaracaoDeFontes(this.documentoAtivo); // quais fontes os estilos usam (sem binários): outra máquina baixa ao abrir
    if (semDrive || imediato) { this.descarregarSalvamento(); this.gravarDocumento(this.documentoAtivo, { semDrive }); return; }
    this.documentoAtivo.dataModificacao = agoraISO(); // relógio do servidor: datas comparáveis entre aparelhos
    this._docPendente = this.documentoAtivo;
    clearTimeout(this._tSalvar);
    this._tSalvar = setTimeout(() => this.descarregarSalvamento(), 400);
  }

  /** Grava agora o que estiver pendente (troca de tela, aba oculta, fechamento/F5 da página). */
  descarregarSalvamento({ saindo = false } = {}) {
    clearTimeout(this._tSalvar);
    this._tSalvar = null;
    try {
      this.editorView?.sincronizarBlocoFocado?.();
    } catch (_) {}
    try {
      descarregarSalvarArtigosDebounced();
    } catch (_) {}
    let doc = this._docPendente || (saindo && this._tNuvem ? this.documentoAtivo : null);
    this._docPendente = null;
    // um snapshot de colaboração troca `editorView.doc` sem passar por onAlterado: gravar o objeto antigo sobrescreveria o mais novo
    const doEditor = this.editorView?.doc;
    if (doc && doEditor && doEditor.id === doc.id && doEditor !== doc) {
      doc = doEditor;
      if (this.documentoAtivo?.id === doc.id) this.documentoAtivo = doc;
    }
    if (doc) {
      this.gravarDocumento(doc, { semDrive: false, imediatoCopia: saindo });
      if (saindo && this._tNuvem && nuvemAutenticada()) {
        clearTimeout(this._tNuvem);
        this._tNuvem = null;
        this.enviarNuvemAgora(doc, obterContaAtiva());
      }
    }
  }

  /**
   * Guarda o documento na lista da sessão (memória) e o leva ao Drive e à nuvem protegida. NADA vai para o armazenamento do
   * navegador. Sem Drive nem nuvem conectados o documento só existe na memória: a pessoa é avisada, e o aviso fica até conectar.
   */
  gravarDocumento(doc, { semDrive = false, imediatoCopia = false } = {}) {
    if (!doc || this.visitante) return;
    repositorio.gravarDocumento(doc);
    if (!semDrive && nuvemAutenticada()) this.guardarCopiaSeguranca(doc, { imediato: imediatoCopia }); // até chegar ao servidor
    registrarVersaoDocumento(obterContaAtiva(), doc, { origem: 'automatico' }).catch(() => {});
    try {
      if (typeof sessionStorage !== 'undefined' && this.tela === 'editor' && doc.id) {
        sessionStorage.setItem('athenes_nav_doc_id', String(doc.id));
        sessionStorage.setItem('athenes_nav_doc_cache', JSON.stringify(doc));
      }
    } catch (_) {}
    if (semDrive) return;
    this.agendarEnvioDrive(doc);
    this.agendarEnvioNuvem(doc);
    if (driveConectado() || nuvemAutenticada()) {
      if (this._avisouSemDestino) this.encerrarAvisoDeRisco();
    } else if (!this._avisouSemDestino) {
      this._avisouSemDestino = true;
      this.avisarRisco('Este texto ainda não está salvo: conecte o Google Drive.', 'Conectar Drive');
    }
  }
}

Object.assign(AthenesApp.prototype, metodosAppSincronia);
