// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Sincronia do documento aberto entre aparelhos (métodos do AthenesApp).
 *
 *  - Envio ao servidor COM conferência de versão: se outro aparelho gravou depois, nada é sobrescrito; a pessoa escolhe.
 *  - Falhou (sem internet, servidor fora)? Tenta de novo sozinho (5 s, 10 s, 20 s… até 1 min, e quando a internet volta)
 *    e guarda uma cópia de segurança neste aparelho até o envio dar certo.
 *  - Editor aberto: confere a versão no servidor ao voltar para a aba e a cada 30 s; se mudou noutro aparelho e não há
 *    nada pendente aqui, atualiza sozinho.
 *  - Ao entrar, o que ficou pendente de uma sessão anterior (aba fechada sem internet) é reenviado ou guardado como cópia.
 */
import { salvarDocumentoNoSupabase, carregarDocumentoDoSupabase, lerVersaoNoServidor, mesmaVersao, chaveVersao, nuvemAutenticada, obterPerfilColaborador } from '../core/athenes_colaboracao.js';
import { carregarDocumentoCompartilhado } from '../core/athenes_compartilhamento.js';
import { obterContaAtiva } from '../core/athenes_conta.js';
import { agoraISO } from '../core/athenes_relogio.js';
import { guardarPendente, removerPendente, listarPendentes } from '../core/athenes_pendentes_local.js';
import * as repositorio from '../core/athenes_repositorio.js';
import { mostrarAviso, mostrarDialogoAviso } from './athenes_aviso.js';

const ESPERAS_MS = [5000, 10000, 20000, 40000, 60000];
const VIGIA_MS = 30000;
const IDADE_ORFA_MS = 2 * 60 * 1000; // pendência sem atualização há 2 min: ficou de uma aba que já fechou

const esc = (t) => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ehMeu = (doc) => doc && !doc.compartilhadoComigo && !doc.proprietarioExterno;

/** Campos que dizem COMO este aparelho vê o documento (não fazem parte do conteúdo vindo do servidor). */
const CAMPOS_LOCAIS = ['compartilhadoComigo', 'proprietarioExterno', 'permissao', 'proprietario', 'compartilhamento', 'salvoNuvem', 'driveFileId', 'driveFolderId', 'driveSincronizadoEm', 'pastaId'];

export const metodosAppSincronia = {
  /** Envia o documento ao servidor (chamado pelo agendamento de ~2 s depois da última alteração). */
  async enviarNuvemAgora(doc, conta) {
    if (!doc || conta !== obterContaAtiva()) return;
    this._conflitos ??= new Set();
    if (this._conflitos.has(String(doc.id))) return; // esperando a pessoa decidir
    const dataEnviada = doc.dataModificacao || '';
    this._enviando = (this._enviando || 0) + 1;
    let repetir = false;
    try {
      const r = await this._filaPersistencia.executar(doc.id, () => (conta === obterContaAtiva()
        ? salvarDocumentoNoSupabase(doc, obterPerfilColaborador(), undefined, { preservarData: true, versionado: ehMeu(doc) })
        : undefined));
      if (r?.conflito) {
        // quem gravou antes foi um colaborador ao vivo: as alterações dele já estão aqui, então grava por cima da versão dele
        if (await this.conflitoAoVivo(doc, r.versaoServidor)) { repetir = true; return; }
        this.tratarConflito(doc); return;
      }
      if (!r) return; // sem sessão confirmada na nuvem
      doc.salvoNuvem = true;
      doc.nuvemSincronizadoEm = agoraISO();
      if (this.editorView?.doc?.id === doc.id) this.editorView.sessaoRealtime?.anunciarGravacao(doc.versaoServidor, doc.dataModificacao);
      this.marcarSalvo('no servidor');
      this.limparFalhaEnvio(doc.id);
      removerPendente(conta, doc.id, dataEnviada).catch(() => {});
      this.avisarServidorDoPerfil();
    } catch (e) {
      console.warn('[Athenes] Envio ao servidor:', e.message);
      this.registrarFalhaEnvio(doc, conta);
    } finally {
      this._enviando = Math.max(0, (this._enviando || 1) - 1);
      if (repetir) this.enviarNuvemAgora(doc, conta);
    }
  },

  // ───────────── colaboração ao vivo ─────────────
  lembrarVersaoAoVivo(v) {
    this._versoesAoVivo ??= [];
    this._versoesAoVivo.push(chaveVersao(v));
    if (this._versoesAoVivo.length > 50) this._versoesAoVivo.shift();
  },

  versaoVeioAoVivo(v) {
    return Boolean(v) && (this._versoesAoVivo || []).includes(chaveVersao(v));
  },

  /** Outro aparelho/pessoa com o documento aberto gravou: adota a versão dele (as alterações já chegaram ao vivo). */
  aoSalvoRemoto(info, docEditor) {
    if (!info?.versaoServidor || !docEditor) return;
    this.lembrarVersaoAoVivo(info.versaoServidor);
    const alvos = new Set([docEditor, this.documentoAtivo?.id === docEditor.id ? this.documentoAtivo : null]);
    const pendente = this.temEnvioPendente();
    for (const d of alvos) {
      if (!d) continue;
      d.versaoServidor = info.versaoServidor;
      d.salvoNuvem = true;
      if (!pendente) {
        if ((info.dataModificacao || '') > (d.dataModificacao || '')) d.dataModificacao = info.dataModificacao;
        d.nuvemSincronizadoEm = agoraISO();
      }
    }
  },

  /** Conflito causado por um colaborador ao vivo? Espera o aviso dele chegar (até 1,5 s) e regrava sobre a versão dele. */
  async conflitoAoVivo(doc, versao) {
    if (!versao || !this.editorView?.sessaoRealtime?.conectadoNuvem || this.editorView.doc?.id !== doc.id) return false;
    this._repeticoesAoVivo ??= new Map();
    const t = Date.now();
    const lista = (this._repeticoesAoVivo.get(doc.id) || []).filter(x => t - x < 15000);
    if (lista.length >= 4) return false; // algo errado: deixa a pessoa decidir
    if (!this.versaoVeioAoVivo(versao)) await new Promise(r => setTimeout(r, 1500));
    if (!this.versaoVeioAoVivo(versao)) return false;
    lista.push(t); this._repeticoesAoVivo.set(doc.id, lista);
    doc.versaoServidor = versao;
    return true;
  },

  /** Cópia de segurança local do que ainda não chegou ao servidor (gravada ~1 s depois da última alteração, ou na hora ao sair). */
  guardarCopiaSeguranca(doc, { imediato = false } = {}) {
    if (!ehMeu(doc) || this.visitante) return;
    const conta = obterContaAtiva();
    this._tCopia ??= new Map();
    clearTimeout(this._tCopia.get(doc.id));
    if (imediato) {
      this._tCopia.delete(doc.id);
      guardarPendente(conta, doc).catch(() => {});
      return;
    }
    this._tCopia.set(doc.id, setTimeout(() => { this._tCopia.delete(doc.id); guardarPendente(conta, doc).catch(() => {}); }, 1000));
  },

  registrarFalhaEnvio(doc, conta) {
    this._falhas ??= new Map();
    const f = this._falhas.get(String(doc.id)) || { tentativas: 0 };
    clearTimeout(f.timer);
    f.doc = doc; f.conta = conta;
    const espera = ESPERAS_MS[Math.min(f.tentativas, ESPERAS_MS.length - 1)];
    f.tentativas++;
    f.timer = setTimeout(() => this.enviarNuvemAgora(f.doc, f.conta), espera);
    this._falhas.set(String(doc.id), f);
    guardarPendente(conta, doc).catch(() => {}); // garante a cópia mesmo se a aba fechar agora
    if (!this._avisouFalha) {
      this._avisouFalha = true;
      mostrarAviso('Sem conexão com o servidor: suas alterações ficam guardadas neste aparelho e são enviadas sozinhas assim que a conexão voltar.', { tipo: 'info' });
    }
    if (!this._escutandoOnline && typeof window !== 'undefined') {
      this._escutandoOnline = true;
      window.addEventListener('online', () => this.reenviarFalhas());
    }
  },

  limparFalhaEnvio(id) {
    const f = this._falhas?.get(String(id));
    if (!f) return;
    clearTimeout(f.timer);
    this._falhas.delete(String(id));
    if (!this._falhas.size && this._avisouFalha) { this._avisouFalha = false; mostrarAviso('Conexão de volta: alterações enviadas ao servidor.', { tipo: 'sucesso' }); }
  },

  reenviarFalhas() {
    for (const f of this._falhas?.values() || []) { clearTimeout(f.timer); this.enviarNuvemAgora(f.doc, f.conta); }
  },

  // ───────────── indicador no botão Salvar ─────────────
  /** Chamado quando o documento chegou ao servidor ou ao Drive. */
  marcarSalvo(onde) {
    this._salvoEm = Date.now();
    this._salvoOnde = onde;
    if (this._fecharAvisoRisco) this.encerrarAvisoDeRisco(); // chegou ao Drive ou ao servidor: não há mais o que avisar
    this.atualizarIndicadorSalvo();
  },

  /** pendente (alteração ainda não enviada), salvando, salvo, erro ou sem-destino. */
  estadoSalvamento() {
    if (this._falhas?.size || this._conflitos?.size) return 'erro';
    if (this._enviando > 0) return 'salvando';
    if (this._docPendente || this._tSalvar || this._tNuvem || this._tDrive) return 'pendente';
    if (!nuvemAutenticada() && !this._salvoEm) return 'sem-destino';
    return 'salvo';
  },

  atualizarIndicadorSalvo() {
    const btn = this.tela === 'editor' && !this.visitante ? this.editorView?.container?.querySelector('#rmSalvar') : null;
    if (!btn) return;
    const estado = this.estadoSalvamento();
    if (btn.dataset.estado === estado) return;
    const anterior = btn.dataset.estado;
    btn.dataset.estado = estado;
    clearTimeout(this._tFlashSalvo);
    btn.classList.remove('ath-salvo', 'ath-salvando', 'ath-salvar-erro', 'ath-salvar-pendente');
    const hora = this._salvoEm ? new Date(this._salvoEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
    const titulos = {
      pendente: 'Alterações ainda não salvas — salvando em instantes; clique para salvar agora',
      salvando: 'Salvando…',
      salvo: hora ? `Tudo salvo ${this._salvoOnde || ''} às ${hora}`.replace(/\s+/g, ' ') : 'Tudo salvo',
      erro: this._conflitos?.size ? 'Não salvo: o documento foi alterado em outro aparelho' : 'Não salvo: sem conexão com o servidor. As alterações estão guardadas neste aparelho e serão enviadas sozinhas.',
      'sem-destino': 'Este documento ainda não está sendo salvo em lugar nenhum (conecte o Drive ou a conta Google)'
    };
    btn.dataset.rotuloAtalho = titulos[estado]; // a dica de atalhos (Ctrl+S) se monta a partir deste rótulo
    btn.title = `${titulos[estado]} (Ctrl+S)`;
    btn.setAttribute('aria-label', titulos[estado]);
    if (estado === 'salvando') btn.classList.add('ath-salvando');
    else if (estado === 'erro') btn.classList.add('ath-salvar-erro');
    else if (estado === 'pendente' || estado === 'sem-destino') btn.classList.add('ath-salvar-pendente');
    else if (estado === 'salvo' && anterior && anterior !== 'salvo') {
      btn.classList.add('ath-salvo'); // verde com ✓ por um instante: acabou de salvar
      this._tFlashSalvo = setTimeout(() => btn.classList.remove('ath-salvo'), 1800);
    }
  },

  iniciarIndicadorSalvo() {
    clearInterval(this._tIndicador);
    this._tIndicador = setInterval(() => {
      if (this.tela !== 'editor') { clearInterval(this._tIndicador); this._tIndicador = null; return; }
      this.atualizarIndicadorSalvo();
    }, 400);
  },

  /** Botão Salvar / Ctrl+S: grava e envia já, sem esperar a pausa da gravação automática. */
  salvarAgora() {
    if (!this.documentoAtivo || this.visitante) return;
    this.documentoAtivo.dataModificacao = agoraISO();
    this._docPendente = this.documentoAtivo;
    this.descarregarSalvamento();
    if (this._tNuvem) {
      clearTimeout(this._tNuvem); this._tNuvem = null;
      this.enviarNuvemAgora(this.editorView?.doc?.id === this.documentoAtivo.id ? this.editorView.doc : this.documentoAtivo, obterContaAtiva());
    }
    this.atualizarIndicadorSalvo();
  },

  temEnvioPendente() {
    return Boolean(this._docPendente || this._tDrive || this._tNuvem || this._enviando > 0 || this._falhas?.size);
  },

  // ───────────── conflito: outro aparelho gravou depois ─────────────
  tratarConflito(doc) {
    this._conflitos ??= new Set();
    const id = String(doc.id);
    if (this._conflitos.has(id)) return;
    this._conflitos.add(id);
    this.limparFalhaEnvio(id);
    const conta = obterContaAtiva();
    guardarPendente(conta, doc).catch(() => {}); // nada se perde enquanto a pessoa decide
    if (typeof document === 'undefined') return;
    const fundo = document.createElement('div');
    fundo.className = 'ath-modal-backdrop';
    fundo.style.zIndex = '100007';
    fundo.innerHTML = `
      <div class="ath-modal" style="max-width:500px;border-radius:16px;overflow:hidden;" role="dialog" aria-modal="true" aria-label="Documento alterado em outro aparelho">
        <div class="ath-modal-head"><h2 style="margin:0;font-size:15px;">Documento alterado em outro aparelho</h2></div>
        <div class="ath-modal-corpo" style="padding:14px 18px;display:flex;flex-direction:column;gap:10px;">
          <p style="margin:0;font-size:13px;color:#334155;line-height:1.55;">“${esc(doc.titulo || 'Documento')}” foi salvo em outro aparelho depois da versão que está aberta aqui. Para nenhum trabalho se perder, nada foi sobrescrito. O que fazer com as alterações deste aparelho?</p>
          <button type="button" class="ath-btn ath-btn-primary" data-conf="duas" style="justify-content:flex-start;text-align:left;padding:10px 12px;height:auto;line-height:1.35;white-space:normal;display:block"><b>Guardar as duas</b>&nbsp;— a deste aparelho vira uma cópia e a do outro aparelho abre aqui</button>
          <button type="button" class="ath-btn" data-conf="outra" style="justify-content:flex-start;text-align:left;padding:10px 12px;height:auto;line-height:1.35;white-space:normal;display:block"><b>Usar a do outro aparelho</b>&nbsp;— descarta as alterações feitas aqui</button>
          <button type="button" class="ath-btn" data-conf="minha" style="justify-content:flex-start;text-align:left;padding:10px 12px;height:auto;line-height:1.35;white-space:normal;display:block"><b>Manter a deste aparelho</b>&nbsp;— substitui a versão do outro aparelho</button>
        </div>
      </div>`;
    document.body.appendChild(fundo);
    fundo.addEventListener('click', async (ev) => {
      const b = ev.target.closest('[data-conf]');
      if (!b) return;
      fundo.querySelectorAll('button').forEach(x => { x.disabled = true; });
      try {
        await this.resolverConflito(doc, b.dataset.conf, conta);
        fundo.remove();
      } catch (e) {
        fundo.querySelectorAll('button').forEach(x => { x.disabled = false; });
        mostrarAviso(`Não foi possível concluir: ${e.message}`);
      }
    });
  },

  async resolverConflito(doc, escolha, conta) {
    const id = String(doc.id);
    if (escolha === 'minha') {
      const r = await salvarDocumentoNoSupabase(doc, obterPerfilColaborador(), undefined, { preservarData: true, forcar: true });
      if (r) { doc.salvoNuvem = true; doc.nuvemSincronizadoEm = agoraISO(); await removerPendente(conta, id); }
      this._conflitos.delete(id);
      this.agendarEnvioDrive?.(doc);
      this.avisarServidorDoPerfil();
      mostrarAviso('Mantida a versão deste aparelho.', { tipo: 'sucesso' });
      return;
    }
    if (escolha === 'duas') {
      const copia = await this.guardarComoCopia(doc, 'cópia deste aparelho');
      mostrarAviso(`Suas alterações foram guardadas em “${copia.titulo}”.`, { tipo: 'sucesso', ms: 6000 });
    }
    const remoto = await carregarDocumentoDoSupabase(id);
    if (!remoto) throw new Error('A versão do outro aparelho não foi encontrada no servidor.');
    await removerPendente(conta, id);
    this._conflitos.delete(id);
    this.substituirDocumento(doc, remoto);
  },

  /** Salva o documento como um documento novo (outro id) e o põe na lista. */
  async guardarComoCopia(doc, rotulo) {
    const copia = JSON.parse(JSON.stringify(doc));
    copia.id = `doc_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    copia.titulo = `${doc.titulo || 'Documento'} (${rotulo})`;
    for (const k of ['versaoServidor', 'driveFileId', 'driveFolderId', 'driveSincronizadoEm', 'nuvemSincronizadoEm', 'salvoNuvem']) delete copia[k];
    copia.dataModificacao = agoraISO();
    const r = await salvarDocumentoNoSupabase(copia, obterPerfilColaborador(), undefined, { preservarData: true, versionado: true });
    if (r?.conflito) throw new Error('Não foi possível criar a cópia.');
    copia.salvoNuvem = true;
    copia.nuvemSincronizadoEm = agoraISO();
    repositorio.gravarDocumento(copia);
    this.dashboardView?.documentos?.unshift?.(copia);
    this.agendarEnvioDrive?.(copia);
    this.avisarServidorDoPerfil();
    return copia;
  },

  /** Troca o documento (aberto ou não) pela versão `novo`, mantendo como este aparelho o enxerga. */
  substituirDocumento(antigo, novo) {
    for (const k of CAMPOS_LOCAIS) if (antigo[k] !== undefined && novo[k] === undefined) novo[k] = antigo[k];
    novo.id = antigo.id;
    novo.precisaCarregarConteudo = false;
    if (this._docPendente === antigo) this._docPendente = null;
    repositorio.gravarDocumento(novo);
    const lista = this.dashboardView?.documentos;
    if (Array.isArray(lista)) { const i = lista.findIndex(d => String(d.id) === String(novo.id)); if (i >= 0) lista[i] = novo; }
    if (this.documentoAtivo !== antigo) return;
    this.documentoAtivo = novo;
    if (this.tela !== 'editor') return;
    const rolagens = [...(this.container?.querySelectorAll?.('#athAppEditor *') || [])].filter(el => el.scrollTop > 0).map(el => [el.id || el.className, el.scrollTop]);
    this.navegarParaEditor();
    setTimeout(() => {
      for (const [chave, topo] of rolagens) {
        const el = chave && (document.getElementById(chave) || this.container.querySelector(`[class="${String(chave).replace(/"/g, '')}"]`));
        if (el) el.scrollTop = topo;
      }
    }, 350);
  },

  // ───────────── editor aberto: vigia a versão no servidor ─────────────
  iniciarVigiaVersao() {
    if (this._vigiaLigada || typeof window === 'undefined') return;
    this._vigiaLigada = true;
    const conferir = () => { if (document.visibilityState === 'visible') this.conferirVersaoRemota(); };
    document.addEventListener('visibilitychange', conferir);
    window.addEventListener('focus', conferir);
    this._vigia = setInterval(conferir, VIGIA_MS);
  },

  async conferirVersaoRemota() {
    const doc = this.documentoAtivo;
    if (this.tela !== 'editor' || !doc?.id || (!nuvemAutenticada() && !this.visitante) || this._conferindo) return;
    if (this.temEnvioPendente() || this._conflitos?.has(String(doc.id))) return; // o envio em curso faz a conferência
    if (this._ultimaConferencia && Date.now() - this._ultimaConferencia < 5000) return;
    this._ultimaConferencia = Date.now();
    this._conferindo = true;
    try {
      const linha = await lerVersaoNoServidor(doc.id);
      if (!linha || this.documentoAtivo !== doc) return;
      const mudou = doc.versaoServidor ? !mesmaVersao(linha.versao, doc.versaoServidor) : String(linha.dataModificacao || '') > String(doc.dataModificacao || '');
      if (!mudou) return;
      if (this.temEnvioPendente()) { if (ehMeu(doc)) this.tratarConflito(doc); return; }
      const remoto = ehMeu(doc) ? await carregarDocumentoDoSupabase(doc.id) : (await carregarDocumentoCompartilhado(doc.id))?.doc;
      if (!remoto || this.documentoAtivo !== doc || this.temEnvioPendente()) return; // começou a editar enquanto baixava: o envio resolve
      this.substituirDocumento(doc, remoto);
      mostrarAviso('Documento atualizado com as alterações feitas em outro aparelho.', { tipo: 'info' });
    } catch (e) {
      console.warn('[Athenes] Conferência de versão:', e.message);
    } finally {
      this._conferindo = false;
    }
  },

  // ───────────── ao entrar: o que ficou pendente de outra sessão ─────────────
  async recuperarPendentes() {
    if (this._recuperou || !nuvemAutenticada()) return;
    this._recuperou = true;
    const conta = obterContaAtiva();
    let lista = [];
    try { lista = await listarPendentes(conta); } catch (_) { return; }
    const recuperados = [];
    for (const rec of lista) {
      if (Date.now() - (rec.em || 0) < IDADE_ORFA_MS) continue; // outra aba aberta ainda está cuidando dele
      const doc = rec.doc;
      try {
        const linha = await lerVersaoNoServidor(doc.id);
        const intacto = !linha || (doc.versaoServidor && mesmaVersao(linha.versao, doc.versaoServidor))
          || (!doc.versaoServidor && !(String(linha.dataModificacao || '') > String(doc.dataModificacao || '')));
        if (linha && !intacto && String(linha.dataModificacao || '') >= String(doc.dataModificacao || '')) {
          // o servidor já tem algo igual ou mais novo e diferente: guarda o que sobrou como cópia, sem tocar no original
          const copia = await this.guardarComoCopia(doc, 'alterações recuperadas');
          recuperados.push(copia.titulo);
        } else if (intacto) {
          const r = await salvarDocumentoNoSupabase(doc, obterPerfilColaborador(), undefined, { preservarData: true, versionado: true });
          if (r?.conflito) { const copia = await this.guardarComoCopia(doc, 'alterações recuperadas'); recuperados.push(copia.titulo); }
          else if (r) {
            doc.salvoNuvem = true; doc.nuvemSincronizadoEm = agoraISO();
            const existente = repositorio.listar().find(d => String(d.id) === String(doc.id));
            if (existente) this.substituirDocumento(existente, doc); else repositorio.gravarDocumento(doc);
            recuperados.push(doc.titulo || 'Documento');
          }
        } else {
          const copia = await this.guardarComoCopia(doc, 'alterações recuperadas');
          recuperados.push(copia.titulo);
        }
        await removerPendente(conta, doc.id);
      } catch (e) {
        console.warn('[Athenes] Recuperar alterações pendentes:', e.message); // sem conexão: fica para a próxima vez
        this._recuperou = false;
      }
    }
    if (recuperados.length) {
      if (this.tela === 'dashboard') this.navegarParaDashboard();
      mostrarDialogoAviso({
        titulo: 'Alterações recuperadas',
        mensagem: 'Algumas alterações não tinham chegado ao servidor da última vez (aba fechada sem internet, por exemplo). Elas foram enviadas agora:',
        itens: recuperados, tipo: 'sucesso'
      });
    }
  }
};
