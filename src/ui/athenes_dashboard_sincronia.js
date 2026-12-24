// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Dashboard: sincronização com o servidor (perfil, documentos) e o Drive.
 * Métodos da classe DashboardView (usam `this`); são acrescentados ao prototype em athenes_dashboard.js.
 */
import { lerConta, gravarConta, obterContaAtiva } from '../core/athenes_conta.js';
import { obterConfigGoogleDrive, salvarConfigGoogleDrive, nuvemAutenticada, obterOuCriarEstruturaPastasAthenes, obterPastasDriveLocais, salvarPastasDriveLocais } from '../core/athenes_colaboracao.js';
import {remapearSelecaoPastas, recolherObrasPresas} from './athenes_estudo_artigos_pastas.js';
import { levarPastaAoArtigoAberto } from './athenes_estudo_artigos_dados.js';
import { sincronizarBiblioteca, obterArtigos } from '../core/athenes_biblioteca_artigos.js';
import { sincronizarTemplatesUsuario } from '../core/athenes_templates.js';
import { sincronizarPerfil, mesclarPerfil } from '../core/athenes_perfil_servidor.js';
import { deduplicarDocumentos, removerDoLegado, removerLegadoSeSeguro } from '../core/athenes_repositorio.js';
import { montarEstadoLocal, chaveDoZotero } from '../core/athenes_perfil_local.js';
import { mostrarAviso } from './athenes_aviso.js';
import { obterTokenDrive, marcarSessaoDriveExpirada, processarPastasExcluidas, esquecerPastasExcluidas, docsRemovidosDoDrive, processarExclusoesPendentes, mesclarExclusoesDoServidor, obterPastaRaizDrive, repararPastaDosDocumentos, sincronizarZoteroComDrive, importarPastasDoDrive, listarBibliotecaDoDrive, mesclarBibliotecaDrive } from '../core/athenes_drive_sync.js';

export const metodosDashboardSincronia = {
  /** Uma sincronização por vez: a automática (em segundo plano) e o botão nunca rodam juntos. */
  sincronizarComSupabase(silencioso = false) {
    if (this._sincEmCurso) {
      if (!silencioso) this.arquivos?.toast?.('Já está sincronizando…', { ms: 2500 });
      return this._sincEmCurso;
    }
    this._sincEmCurso = Promise.resolve()
      .then(() => this._sincronizarAgora(silencioso))
      .finally(() => { this._sincEmCurso = null; });
    return this._sincEmCurso;
  },

  async _sincronizarAgora(silencioso = false) {
    await this.sincronizarCompartilhados();
    const perfilSrv = await this.sincronizarPerfilServidor(); // o que vale vem do servidor; o Drive entrega os arquivos
    const permitidos = perfilSrv && !perfilSrv.criado ? new Set(perfilSrv.indice.documentos.map(e => e.driveFileId).filter(Boolean)) : null;
    const btn = this.container?.querySelector('#athBtnSincronizarNuvem');
    const cfg = obterConfigGoogleDrive();
    const token = await obterTokenDrive({ cfg });
    if (!token) {
      this.atualizarStatusDrive();
      const mensagem = cfg.accessToken || cfg.accessTokenExpiraEm
        ? 'Sincronização pausada. Clique em “Reconectar Drive” na barra lateral.'
        : 'Conecte o Google Drive para sincronizar seus documentos.';
      if (!silencioso) this.arquivos.toast(mensagem, { ms: 4000 });
      return;
    }
    if (btn && !silencioso) {
      btn.classList.add('ath-girando');
      btn.disabled = true;
      btn.title = 'Sincronizando…';
    }
    try {
      try { await obterPastaRaizDrive(token); } catch (e) { console.warn('[Athenes] Raiz do Drive:', e.message); } // adota a pasta Athenes mais antiga (a de todos os computadores)
      // outro computador: sem a estrutura gravada, descobre/cria as pastas do Athenes e fixa a pasta de documentos desta conta
      try { const c = obterConfigGoogleDrive(); if (!c.pastaDocumentosId || !c.pastaRaizId) await obterOuCriarEstruturaPastasAthenes(token); } catch (e) { console.warn('[Athenes] Estrutura do Drive:', e.message); }
      try { await processarExclusoesPendentes(token); } catch (e) { console.warn('[Athenes] Lixeira do Drive:', e.message); }
      // Zotero conectado em outro computador desta conta aparece aqui (e o daqui vai para os outros)
      let zotero = 'nada';
      // com o servidor, o Zotero já foi sincronizado por ele; o arquivo no Drive é só o reserva
      try { if (!perfilSrv) zotero = await sincronizarZoteroComDrive(token); } catch (e) { console.warn('[Athenes] Zotero pelo Drive:', e.message); }
      if (zotero === 'baixou') this.estudoView?.sincronizarZoteroAutomaticamente();
      // 1) a estrutura de pastas do Drive (outro computador começa só com as padrão); 2) os documentos, já nas pastas certas
      let pastasNovas = { importadas: 0, vinculadas: 0, mapa: {} };
      // só no começo: depois a árvore de pastas vem do servidor (e pasta excluída não renasce)
      try { if (!permitidos) pastasNovas = await importarPastasDoDrive(token); } catch (e) { console.warn('[Athenes] Pastas do Drive não importadas:', e.message); }
      if (pastasNovas.importadas || pastasNovas.vinculadas) this.pastasDrive = obterPastasDriveLocais();
      const arquivos = await listarBibliotecaDoDrive(token);
      // excluído em outro computador: o arquivo já está na lixeira do Drive, então sai da lista daqui também
      let excluidosFora = 0;
      if (arquivos.length < 1000) { // listagem completa (com 1000 ou mais pode haver arquivos fora dela)
        try {
          const sumiram = new Set((await docsRemovidosDoDrive(this.documentos, arquivos, token)).map(String));
          if (sumiram.size) {
            this.documentos = this.documentos.filter(d => !sumiram.has(String(d.id)));
            excluidosFora = sumiram.size;
            this.salvarDocumentosLocais(); this.atualizarGrid(); this.renderizarPastasLateral();
          }
        } catch (e) { console.warn('[Athenes] Exclusões feitas em outro computador:', e.message); }
      }
      const r = mesclarBibliotecaDrive(this.documentos, arquivos, pastasNovas.mapa, obterPastasDriveLocais(), undefined, permitidos);
      const religados = repararPastaDosDocumentos(this.documentos, obterPastasDriveLocais()); // documentos trazidos de outro PC voltam para a pasta certa
      if (religados) r.atualizados += religados;
      if (pastasNovas.importadas || religados) {
        this.pastasDrive = obterPastasDriveLocais();
        this.salvarDocumentosLocais();
        this.renderizarPastasLateral();
        this.renderizarBannerPasta();
        if (this.abaAtiva === 'escrita') this.atualizarGrid();
      }
      else if (r.novos || r.atualizados) {
        this.salvarDocumentosLocais();
        this.atualizarGrid();
      }
      // por fim, o caminho de volta: cria no Drive (dentro da raiz Athenes) as pastas que só existem aqui e envia/move os documentos,
      // para a estrutura ficar guardada no Drive e igual nos outros computadores
      let envio = null;
      try { envio = await this.sincronizarComDrive({ aviso: false }); await processarPastasExcluidas(token); this.limparCopiaDoNavegador(); } catch (e) { console.warn('[Athenes] Envio ao Drive:', e.message); }
      if (envio?.rp?.criadas || envio?.rd?.enviados) { this.atualizarGrid(); }
      if (!silencioso && !envio?.rp?.sessaoExpirada && !envio?.rd?.sessaoExpirada) {
        this.arquivos.toast(r.novos || r.atualizados || excluidosFora || pastasNovas.importadas
          ? `${excluidosFora ? `${excluidosFora} documento(s) excluído(s) em outro computador saíram da lista. ` : ''}${zotero === 'baixou' ? 'Zotero conectado trazido do seu Drive. ' : ''}${r.novos} documento(s) novo(s) e ${r.atualizados} atualizado(s)${pastasNovas.importadas ? `, ${pastasNovas.importadas} pasta(s) trazida(s)` : ''} vindos do seu Google Drive.`
          : (zotero === 'baixou' ? 'Zotero conectado pelo Drive. Seus documentos já estão atualizados.' : 'Seus documentos já estão atualizados no Drive.'), { ms: 4000 });
      }
    } catch (err) {
      if (err.status === 401) {
        marcarSessaoDriveExpirada(token);
        this.atualizarStatusDrive();
        if (!silencioso) this.arquivos.toast('Sincronização pausada. Clique em “Reconectar Drive” na barra lateral.', { ms: 4000 });
      } else if (!silencioso) mostrarAviso(`Não foi possível sincronizar com o Drive: ${err.message}`);
    } finally {
      if (btn && !silencioso) {
        btn.classList.remove('ath-girando');
        btn.disabled = false;
        btn.title = 'Sincronizar: traz do servidor e do Drive o que mudou em outros computadores e envia o que mudou aqui';
      }
    }
  },

  /**
   * O SERVIDOR diz o que vale para este perfil: documentos (título, pasta, arquivo no Drive, o que foi excluído e o que mudou),
   * árvore de pastas, ids das pastas do Drive e a conexão do Zotero. Aqui só se aplica o que ele manda e se envia o que mudou
   * neste computador. Sem a nuvem protegida confirmada, cai no comportamento antigo (local + Drive). Devolve o resultado ou null.
   */
  async sincronizarPerfilServidor() {
    if (!nuvemAutenticada()) return null;
    if (this._perfilPromise) return this._perfilPromise;
    const conta = obterContaAtiva();
    this._perfilEmCurso = true;
    const executar = async () => {
      try {
        const resposta = await sincronizarPerfil(montarEstadoLocal(this.documentos));
        if (obterContaAtiva() !== conta) return null;
        // O servidor demora; enquanto isso a pessoa pode criar, renomear, apagar ou devolver pastas. A resposta se junta ao que há AGORA:
        // gravar a árvore montada no começo desfaria essas mudanças.
        const r = { ...resposta, ...mesclarPerfil(resposta.indice, montarEstadoLocal(this.documentos)) };
        esquecerPastasExcluidas(Object.keys(r.pastasDevolvidas)); // exclusão daqui desfeita em outro computador
        sincronizarTemplatesUsuario().catch(e => console.warn('[Athenes] Modelos no servidor:', e.message));
        this._aplicandoPerfil = true;
        let mudou = false;

        if (r.aplicarDrive) { salvarConfigGoogleDrive({ ...obterConfigGoogleDrive(), ...r.aplicarDrive, raizFixa: true }); mudou = true; }
        if (r.aplicarZotero) {
          let atual = {}; try { atual = JSON.parse(lerConta('athenes_zotero_cfg') || '{}') || {}; } catch (_) {}
          gravarConta('athenes_zotero_cfg', JSON.stringify({ ...atual, ...r.aplicarZotero }));
        }
        const cz = r.indice.zotero?.cfg;
        if (cz) gravarConta('athenes_zotero_sync', JSON.stringify({ hash: chaveDoZotero(cz), em: new Date().toISOString() }));

        if (r.indice?.excluidos && Object.keys(r.indice.excluidos).length) {
          mesclarExclusoesDoServidor(r.indice.excluidos);
          const antesComp = this.documentos.length;
          this.documentos = this.documentos.filter(x => !(x.compartilhadoComigo && r.indice.excluidos[`i:${x.id}`]));
          if (this.documentos.length !== antesComp) mudou = true;
        }
        if (r.remover.length) {
          const rm = new Set(r.remover);
          this.documentos = this.documentos.filter(x => !rm.has(String(x.id)));
          removerDoLegado(r.remover);
          mudou = true;
        }
        for (const e of r.adicionar) {
          if (!e.driveFileId && !e.salvoNuvem) continue; // ainda sem conteúdo em lugar nenhum: aparece quando o computador de origem enviar
          const jaExiste = this.documentos.find(x => String(x.id) === String(e.id) || (e.driveFileId && x.driveFileId === e.driveFileId));
          if (jaExiste) {
            Object.assign(jaExiste, {
              id: String(jaExiste.id).startsWith('drive_') && !String(e.id).startsWith('drive_') ? e.id : jaExiste.id,
              titulo: e.titulo || jaExiste.titulo,
              pastaId: e.pastaId || jaExiste.pastaId || undefined,
              driveFileId: e.driveFileId || jaExiste.driveFileId || undefined,
              driveFolderId: e.driveFolderId || jaExiste.driveFolderId || undefined,
              salvoNuvem: Boolean(e.salvoNuvem || jaExiste.salvoNuvem)
            });
          } else {
            this.documentos.unshift({ id: e.id, titulo: e.titulo, subtitulo: e.subtitulo || (e.driveFileId ? 'Do seu Google Drive' : 'Da sua nuvem'), tipoDoc: e.tipoDoc, perfilId: e.perfilId, pastaId: e.pastaId || undefined, driveFileId: e.driveFileId || undefined, driveFolderId: e.driveFolderId || undefined, dataModificacao: e.atualizadoEm, driveSincronizadoEm: e.driveFileId ? (e.conteudoEm || e.atualizadoEm) : undefined, origemDrive: Boolean(e.driveFileId), salvoNuvem: Boolean(e.salvoNuvem), precisaCarregarConteudo: true });
          }
          mudou = true;
        }
        for (const { local, entrada: e } of r.atualizar) {
          const doc = this.documentos.find(x => String(x.id) === local);
          if (!doc) continue;
          // outro computador gravou uma versão mais nova: este conteúdo ficou velho. Sem isso a data nova fazia o documento
          // parecer "alterado aqui" e o conteúdo VELHO subia por cima do novo no Drive.
          const conteudoVelho = !doc.precisaCarregarConteudo && (e.atualizadoEm || '') > (doc.dataModificacao || '') && (doc.driveFileId || e.driveFileId || e.salvoNuvem || doc.salvoNuvem);
          Object.assign(doc, { id: e.id, titulo: e.titulo, subtitulo: e.subtitulo || doc.subtitulo, pastaId: e.pastaId || undefined, driveFileId: e.driveFileId || doc.driveFileId, driveFolderId: e.driveFolderId || doc.driveFolderId, dataModificacao: e.atualizadoEm });
          if (conteudoVelho) { doc.precisaCarregarConteudo = true; doc.origemDrive = Boolean(doc.driveFileId); if (e.salvoNuvem) doc.salvoNuvem = true; }
          mudou = true;
        }
        for (const id of r.recarregar) {
          const doc = this.documentos.find(x => String(x.id) === id);
          if (doc && (doc.driveFileId || doc.salvoNuvem)) { doc.origemDrive = Boolean(doc.driveFileId); doc.precisaCarregarConteudo = true; mudou = true; }
        }
        const antesDedup = this.documentos.length;
        this.documentos = deduplicarDocumentos(this.documentos);
        if (this.documentos.length !== antesDedup) mudou = true;
        // Limpa legado do navegador quando todos os itens antigos já estão salvos na nuvem/Drive ou excluídos no servidor
        const exclSrv = r.indice?.excluidos || {};
        removerLegadoSeSeguro(d => Boolean(d.proprietarioExterno || d.compartilhadoComigo || d.salvoNuvem || d.driveFileId || exclSrv[`i:${d.id}`] || (d.driveFileId && exclSrv[`f:${d.driveFileId}`])));
        // pasta duplicada que foi unificada ou pasta excluída em outro computador: os documentos seguem para a pasta que ficou
        for (const doc of this.documentos) {
          if (r.mapaIds[doc.pastaId]) { doc.pastaId = r.mapaIds[doc.pastaId]; mudou = true; }
          else if (doc.pastaId && r.pastasExcluidas[doc.pastaId]) { doc.pastaId = undefined; mudou = true; }
        }
        if (Object.keys(r.mapaIds).length) {
          remapearSelecaoPastas(r.mapaIds);
          if (r.mapaIds[this.pastaAtivaId]) { this.pastaAtivaId = r.mapaIds[this.pastaAtivaId]; mudou = true; }
          if (this.estudoView && r.mapaIds[this.estudoView.pastaFiltroId]) this.estudoView.pastaFiltroId = r.mapaIds[this.estudoView.pastaFiltroId];
        }
        const arvoreMudou = JSON.stringify(r.pastas) !== JSON.stringify(obterPastasDriveLocais());
        if (arvoreMudou) { salvarPastasDriveLocais(r.pastas); this.pastasDrive = obterPastasDriveLocais(); mudou = true; }
        if (mudou) { this.salvarDocumentosLocais(); this.atualizarGrid(); this.renderizarPastasLateral(); this.renderizarBannerPasta(); }
        let presas = { obras: [] };
        const recolher = Object.keys(r.pastasExcluidas).length ? (artigos) => { presas = recolherObrasPresas(artigos, r.pastasExcluidas); return presas.obras.length > 0; } : null;
        sincronizarBiblioteca({ mapaPastas: r.mapaIds, recolher }).then(res => {
          if (res && presas.obras.length && obterContaAtiva() === conta) {
            const ids = new Set(presas.obras.map(a => String(a.id)));
            const daqui = obterArtigos().filter(a => ids.has(String(a.id)));
            daqui.forEach(a => levarPastaAoArtigoAberto(a.id, { pastaId: a.pastaId, pastasIds: a.pastasIds }));
            const n = daqui.filter(a => a.pastaId === presas.destino.id).length;
            if (n) mostrarAviso(`${n === 1 ? '1 obra estava em pasta já excluída e foi' : `${n} obras estavam em pastas já excluídas e foram`} para "${presas.destino.nome}".`, { tipo: 'info' });
          }
          if (res?.mudou && obterContaAtiva() === conta) { this.renderizarPastasLateral(); this.renderizarBannerPasta(); }
          if (r.aplicarZotero && obterContaAtiva() === conta) this.estudoView?.sincronizarZoteroAutomaticamente();
        }).catch(e => console.warn('[Athenes] Biblioteca no servidor:', e.message));
        this._aplicandoPerfil = false;
        return r;
      } catch (e) {
        console.warn('[Athenes] Índice do perfil no servidor:', e.message);
        return null;
      } finally {
        this._aplicandoPerfil = false;
        this._perfilEmCurso = false;
        this._perfilPromise = null;
      }
    };
    this._perfilPromise = executar();
    return this._perfilPromise;
  }
};
