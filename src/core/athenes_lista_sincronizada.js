// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Lista sincronizada com o servidor (fábrica).
 *
 * Uma lista de itens com `id` que vive na MEMÓRIA da sessão e tem o servidor como fonte da verdade (registro protegido do
 * perfil). Usada pela biblioteca de artigos e pelos modelos (templates) do usuário. Nada vai para o armazenamento do navegador:
 * o que versões antigas deixaram lá é lido uma vez, enviado ao servidor e só então apagado daqui.
 * Mesclagem por item: o mais recente (`atualizadoEm`) vence; exclusão vale em todos, salvo se houve edição depois dela.
 */
import { lerConta, removerConta, obterContaAtiva } from './athenes_conta.js';
import { nuvemAutenticada } from './athenes_colaboracao.js';
import { sincronizarDado } from './athenes_dados_servidor.js';
import { PASTA_BIBLIOGRAFIA_LOCAL } from './athenes_zotero_pastas.js';
import { mesmoJson, criarRespiro } from './athenes_comparar.js';
import { textoDaObra, copiarObra } from './athenes_texto_obra.js';

function fichamentoTemDados(f) {
  if (!f || typeof f !== 'object') return false;
  if (String(f.resumoPessoal || '').trim() || String(f.metodologiaNotas || '').trim()) return true;
  if (Array.isArray(f.citacoesMarcadas) && f.citacoesMarcadas.length > 0) return true;
  for (const k of ['tracosPorPagina', 'notasPagina', 'grifosPorPagina']) {
    const mapa = f[k];
    if (mapa && typeof mapa === 'object' && Object.values(mapa).some(arr => Array.isArray(arr) && arr.length > 0)) return true;
  }
  return false;
}

/** IDs de arquivos que o usuário desvinculou deste artigo ("vinculei o PDF errado"): nada os religa sozinho. */
export function pdfFoiRecusado(art, idArquivo) {
  const id = String(idArquivo || '').trim();
  return Boolean(id) && Array.isArray(art?.pdfsRecusados) && art.pdfsRecusados.includes(id);
}

function variaveisTemDados(v) {
  if (!v || typeof v !== 'object') return false;
  return Object.values(v).some(val => Array.isArray(val) ? val.some(x => String(x || '').trim()) : Boolean(String(val || '').trim()));
}

const ESPERA_MAXIMA_MS = 10000;
const CAMPOS_DA_PASTA = ['pastaId', 'pastasIds', 'pastaEscolhidaNoAthenes', 'pastaEscolhidaEm'];

/**
 * De qual lado vem a pasta de uma obra que não é do Zotero: 'outro', 'vencedor' ou '' (ninguém escolheu depois do outro: segue a regra
 * das coleções). Quem escolheu a pasta no Athenes vale mais que a arrumação automática feita quando o Zotero foi conectado, que
 * manda para "Só no Athenes" as obras que estavam na raiz.
 */
function ladoDaPastaEscolhida(vencedor, outro) {
  if (vencedor.zoteroBiblioteca || outro.zoteroBiblioteca) return '';
  const emVenc = vencedor.pastaEscolhidaEm || '', emOut = outro.pastaEscolhidaEm || '';
  if (emOut !== emVenc) return emOut > emVenc ? 'outro' : 'vencedor';
  if (emVenc || Boolean(vencedor.pastaEscolhidaNoAthenes) === Boolean(outro.pastaEscolhidaNoAthenes)) return '';
  // escolhas da versão que só marcava, sem a hora
  if (vencedor.pastaEscolhidaNoAthenes) return 'vencedor';
  return vencedor.pastaId === PASTA_BIBLIOGRAFIA_LOCAL && vencedor.zoteroColecoesEm ? 'outro' : '';
}

function enriquecerItemMesclado(vencedor, outro) {
  if (!vencedor || !outro) return vencedor;
  const fVenc = vencedor.fichamento;
  const fOut = outro.fichamento;
  let copia = vencedor;
  const clonar = () => { if (copia === vencedor) copia = { ...vencedor }; return copia; };
  if ((outro.ultimoAcessoEm || '') > (vencedor.ultimoAcessoEm || '')) clonar().ultimoAcessoEm = outro.ultimoAcessoEm;
  const ladoDaPasta = ladoDaPastaEscolhida(vencedor, outro);
  if ((outro.zoteroColecoesEm || '') > (vencedor.zoteroColecoesEm || '')) {
    const atual = clonar();
    for (const campo of ['zoteroColecoesEm', 'zoteroBiblioteca', 'colecoesZotero', ...(ladoDaPasta ? [] : ['pastaId', 'pastasIds'])]) atual[campo] = outro[campo];
  }
  if (ladoDaPasta === 'outro') {
    const atual = clonar();
    for (const campo of CAMPOS_DA_PASTA) { if (outro[campo] === undefined) delete atual[campo]; else atual[campo] = outro[campo]; }
  }
  if (!fichamentoTemDados(fVenc) && fichamentoTemDados(fOut) && !fVenc?.atualizadoEm) {
    clonar().fichamento = fOut;
  } else if (fVenc && fOut && (fOut.atualizadoEm || '') > (fVenc.atualizadoEm || '')) {
    clonar().fichamento = fOut;
  }
  // Variáveis personalizadas: edição mais recente de variáveis vence; se o vencedor não tem variáveis e o outro tem, preserva
  const vVenc = vencedor.variaveisPersonalizadas;
  const vOut = outro.variaveisPersonalizadas;
  const vEmVenc = vencedor.variaveisAtualizadoEm || '';
  const vEmOut = outro.variaveisAtualizadoEm || '';
  if (vEmOut && vEmOut > vEmVenc) {
    const atual = clonar();
    atual.variaveisPersonalizadas = vOut ? { ...vOut } : {};
    atual.variaveisAtualizadoEm = vEmOut;
  } else if (!variaveisTemDados(vVenc) && variaveisTemDados(vOut) && !vEmVenc) {
    const atual = clonar();
    atual.variaveisPersonalizadas = { ...vOut };
    if (vEmOut) atual.variaveisAtualizadoEm = vEmOut;
  }
  // PDFs desvinculados valem nos dois lados (um computador desvinculou: o outro não religa)
  const recusados = [...new Set([...(vencedor.pdfsRecusados || []), ...(outro.pdfsRecusados || [])])];
  if (recusados.length && recusados.length !== (vencedor.pdfsRecusados || []).length) clonar().pdfsRecusados = recusados.slice(-20);
  if ((!copia.driveFileId || /^drive_pdf_/.test(String(copia.driveFileId))) && outro.driveFileId && !/^drive_pdf_/.test(String(outro.driveFileId))
    && !recusados.includes(String(outro.driveFileId)) && !((copia.pdfDesvinculadoEm || '') > (outro.atualizadoEm || ''))) {
    clonar().driveFileId = outro.driveFileId;
    if (outro.driveFileName) clonar().driveFileName = outro.driveFileName;
    if (outro.driveStatus) clonar().driveStatus = outro.driveStatus;
  }
  if (!copia.notaZoteroKey && outro.notaZoteroKey) clonar().notaZoteroKey = outro.notaZoteroKey;
  if (!copia.docCompartilhadoId && outro.docCompartilhadoId) clonar().docCompartilhadoId = outro.docCompartilhadoId;
  return copia;
}

/**
 * Junta o servidor com o local. Cada lado: { itens[], excluidos{ id: quando } }.
 */
export function mesclarLista(servidor, local) {
  const srv = servidor ? { ...servidor, itens: servidor.itens || servidor.artigos || [] } : { itens: [], excluidos: {} }; // aceita o formato { artigos } da primeira versão
  const excluidos = { ...(srv.excluidos || {}), ...(local.excluidos || {}) };
  const porId = new Map();
  for (const a of [...(srv.itens || []), ...(local.itens || [])]) {
    if (!a?.id) continue;
    const idStr = String(a.id);
    const atual = porId.get(idStr);
    if (!atual) {
      porId.set(idStr, a);
    } else if ((a.atualizadoEm || '') > (atual.atualizadoEm || '')) {
      porId.set(idStr, enriquecerItemMesclado(a, atual));
    } else {
      porId.set(idStr, enriquecerItemMesclado(atual, a));
    }
  }
  for (const [id, a] of [...porId]) {
    const quando = excluidos[id];
    if (!quando) continue;
    if ((a.atualizadoEm || '') > quando) delete excluidos[id]; // editado depois de excluído: a edição vence
    else porId.delete(id);
  }
  const itens = [...porId.values()];
  const valor = { itens, excluidos };
  // em qualquer ordem; o que veio do próprio servidor é o mesmo objeto e nem precisa ser olhado por dentro
  const doServidor = new Map((servidor?.itens || []).map(a => [String(a?.id), a]));
  const igual = servidor && (servidor.itens || []).length === itens.length && mesmoJson(servidor.excluidos || {}, excluidos)
    && itens.every(a => { const b = doServidor.get(String(a.id)); return a === b || (Boolean(b) && (a.atualizadoEm || '') === (b.atualizadoEm || '') && mesmoJson(a, b)); });
  return { valor, mudouServidor: !igual };
}

const ehObjeto = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/**
 * Passa o conteúdo de `novo` para `alvo` sem trocar os objetos: a tela aberta guarda referência ao item e ao que há dentro dele (o campo
 * de anotação escreve em `item.fichamento`). Com um objeto novo no lugar, o que se digitasse depois da sincronização não seria salvo.
 */
function trocarConteudo(alvo, novo, manter = []) {
  const antes = { ...alvo };
  for (const k of Object.keys(alvo)) if (!manter.includes(k)) delete alvo[k];
  for (const [k, v] of Object.entries(novo)) {
    if (ehObjeto(antes[k]) && ehObjeto(v) && antes[k] !== v) {
      const dentro = antes[k];
      for (const c of Object.keys(dentro)) delete dentro[c];
      alvo[k] = Object.assign(dentro, v);
    } else alvo[k] = v;
  }
}

/**
 * Cria uma lista sincronizada.
 *  - chave: nome do dado no servidor
 *  - legados: chaves de armazenamento do navegador (por conta) de versões antigas, lidas uma vez e apagadas depois de enviadas
 *  - efemeros: campos só desta sessão (não vão ao servidor)
 *  - filtroLegado(item): true para itens antigos que NÃO devem subir (ex.: exemplos fictícios)
 *  - atrasoEnvioMs: espera depois da última alteração antes de enviar
 */
export function criarListaSincronizada({ chave, legados = [], efemeros = [], filtroLegado = () => false, atrasoEnvioMs = 1500 }) {
  const memoria = { conta: undefined, itens: [], excluidos: {}, assin: new Map(), legadoLido: false, conferidos: new Map(), ouvintes: new Set(), emCurso: false, promessaEmCurso: null, temporizador: null, esperaDesde: 0, porConferir: false, vez: 0 }; // `vez` muda quando a lista recomeça: a resposta de um envio anterior não é mais dela
  let filtro = filtroLegado;

  const semEfemeros = (a) => { const r = { ...a }; efemeros.forEach(k => delete r[k]); return r; };
  const semData = (a) => { const r = semEfemeros(a); delete r.atualizadoEm; return r; };
  const assinatura = (a) => textoDaObra(semData(a));
  /**
   * O que vai ser gravado: o texto e, para não baixar tudo de volta depois, a cópia dele. O que já era do servidor continua o mesmo objeto; o
   * que saiu daqui é copiado no mesmo instante em que vira texto, porque a tela ainda o altera.
   */
  const preparar = async (valor, servidor) => {
    const respiro = criarRespiro();
    const deLa = new Set(servidor?.itens || servidor?.artigos || []);
    const { itens, ...resto } = valor;
    const textos = []; const copias = [];
    for (const a of itens) { textos.push(textoDaObra(a)); copias.push(deLa.has(a) ? a : copiarObra(a)); await respiro(); }
    const base = JSON.stringify(resto);
    return { texto: `${base.slice(0, -1)}${base.length > 2 ? ',' : ''}"itens":[${textos.join(',')}]}`, valor: { ...resto, itens: copias } };
  };

  function garantirConta() {
    const conta = obterContaAtiva?.() || '';
    if (memoria.conta !== conta) { clearTimeout(memoria.temporizador); Object.assign(memoria, { vez: memoria.vez + 1, conta, itens: [], excluidos: {}, assin: new Map(), conferidos: new Map(), legadoLido: false, temporizador: null, promessaEmCurso: null }); }
  }

  function lerLegado() {
    for (const k of legados) {
      try { const v = JSON.parse(lerConta(k) || 'null'); if (Array.isArray(v) && v.length) return v; } catch (_) {}
    }
    return [];
  }

  function obter() {
    garantirConta();
    if (!memoria.legadoLido) {
      memoria.legadoLido = true;
      const antigos = lerLegado();
      if (antigos.length && !memoria.itens.length) {
        for (const a of antigos) { if (a && !filtro(a)) { efemeros.forEach(k => { a[k] = null; }); memoria.itens.push(a); memoria.assin.set(String(a.id), assinatura(a)); } }
      }
    }
    return memoria.itens;
  }

  /** `so`: id do único item que mudou (os outros nem são olhados: com a biblioteca grande, conferir todos travava a escrita); `esperaMs`: quanto esperar para enviar. */
  function definir(lista, { so = null, esperaMs = atrasoEnvioMs } = {}) {
    garantirConta();
    if (!Array.isArray(lista)) return lista;
    const agora = new Date().toISOString();
    memoria.porConferir = so !== null;
    const ids = new Set();
    for (const a of lista) {
      if (!a?.id) continue;
      ids.add(String(a.id));
      if (so !== null && String(a.id) !== String(so) && memoria.assin.has(String(a.id))) continue;
      const sig = assinatura(a);
      if (memoria.assin.get(String(a.id)) !== sig) { a.atualizadoEm = agora; memoria.assin.set(String(a.id), sig); }
    }
    for (const id of [...memoria.assin.keys()]) if (!ids.has(id)) { memoria.excluidos[id] = agora; memoria.assin.delete(id); }
    if (memoria.itens !== lista) { memoria.itens.length = 0; memoria.itens.push(...lista); }
    agendarEnvio(esperaMs);
    return lista;
  }

  /**
   * Junta à lista uma cópia que estava fora dela (a da aba, depois de recarregar a página) pela MESMA regra do servidor: vale a edição
   * mais recente, não a hora de agora. A cópia passa a ser o item da lista, já com o conteúdo que venceu. Devolve null (e não entra)
   * se o item foi excluído depois dela.
   */
  function juntarCopia(copia) {
    const itens = obter();
    const id = String(copia?.id || '');
    if (!id) return null;
    const i = itens.findIndex(a => String(a.id) === id);
    if (itens[i] === copia) return copia;
    const excluida = memoria.excluidos[id];
    const [final] = mesclarLista({ itens: i >= 0 ? [itens[i]] : [], excluidos: excluida ? { [id]: excluida } : {} }, { itens: [semEfemeros(copia)] }).valor.itens;
    if (!final) return null;
    const daSessao = Object.fromEntries(efemeros.map(k => [k, copia[k] ?? null]));
    trocarConteudo(copia, { ...final, ...daSessao });
    if (i >= 0) itens[i] = copia; else itens.unshift(copia);
    memoria.assin.set(id, assinatura(copia));
    agendarEnvio();
    return copia;
  }

  function agendarEnvio(esperaMs = atrasoEnvioMs) {
    if (memoria.temporizador) clearTimeout(memoria.temporizador); else memoria.esperaDesde = Date.now();
    const limite = memoria.esperaDesde + ESPERA_MAXIMA_MS - Date.now(); // quem não para de escrever também precisa ter o trabalho enviado
    memoria.temporizador = setTimeout(() => { memoria.temporizador = null; sincronizar().catch(e => console.warn(`[Athenes] "${chave}" no servidor:`, e.message)); }, Math.max(0, Math.min(esperaMs, limite)));
  }

  /** A pessoa voltou a escrever: um envio que ainda não saiu espera mais um pouco. */
  function adiarEnvio(esperaMs) { if (memoria.temporizador) agendarEnvio(esperaMs); }

  /** Sincroniza com o servidor. Devolve { mudou } ou null sem a nuvem confirmada (nesse caso nada é apagado do navegador). */
  async function sincronizar({ fetchImpl = globalThis.fetch, mesclar = mesclarLista } = {}) {
    garantirConta();
    const contaDaOperacao = memoria.conta;
    const vez = memoria.vez;
    const passouAVez = () => memoria.vez !== vez || obterContaAtiva() !== contaDaOperacao;
    obter();
    if (!nuvemAutenticada()) return null;
    while (memoria.promessaEmCurso) {
      try { await memoria.promessaEmCurso; } catch (_) {}
      if (passouAVez() || !nuvemAutenticada()) return null;
    }
    clearTimeout(memoria.temporizador);
    memoria.temporizador = null;
    memoria.emCurso = true;
    const executar = async () => {
      try {
        const respiro = criarRespiro();
        const local = { itens: [], excluidos: { ...memoria.excluidos } };
        const sigEnviada = new Map();
        const conferir = memoria.porConferir; // salvamentos da caneta (inclusive um feito nas pausas daqui) não olharam as outras obras: o que mudou nelas ganha a data aqui
        memoria.porConferir = false;
        for (const a of [...memoria.itens]) {
          const id = String(a.id); const sig = assinatura(a);
          if ((conferir || memoria.porConferir) && memoria.assin.has(id) && memoria.assin.get(id) !== sig) { a.atualizadoEm = new Date().toISOString(); memoria.assin.set(id, sig); }
          local.itens.push(semEfemeros(a)); sigEnviada.set(id, sig);
          await respiro();
        }
        if (passouAVez()) return null;
        const r = await sincronizarDado(chave, local, mesclar, { fetchImpl, preparar });
        if (passouAVez()) return null;
        let mudou = false;
        let mudouDuranteEnvio = false;
        const atuais = new Map(memoria.itens.map(a => [String(a.id), a]));
        const resultado = new Map();
        const assin = new Map();
        const ficaComo = (id, item, sig = assinatura(item)) => { resultado.set(id, item); assin.set(id, sig); };
        for (const doServidor of r.valor.itens) {
          await respiro();
          if (passouAVez()) return null;
          const idStr = String(doServidor.id);
          const atual = atuais.get(idStr);
          const sigAtual = atual && assinatura(atual);
          let n = doServidor;
          if (atual && !sigEnviada.has(idStr)) { // entrou aqui enquanto o servidor respondia: vale a edição mais recente dos dois
            [n] = mesclarLista({ itens: [doServidor] }, { itens: [semEfemeros(atual)] }).valor.itens;
            if (n !== doServidor) mudouDuranteEnvio = true;
          }
          if (atual && sigEnviada.has(idStr) && sigAtual !== sigEnviada.get(idStr)) {
            atual.atualizadoEm = new Date().toISOString();
            ficaComo(idStr, atual, sigAtual);
            mudouDuranteEnvio = true;
            continue;
          }
          const conferido = memoria.conferidos.get(idStr);
          if (atual && (atual.atualizadoEm || '') >= (n.atualizadoEm || '')
            && ((conferido?.n === n && conferido.sig === sigAtual) || assinatura(n) === sigAtual || mesmoJson(semData(atual), semData(n)))) { // igual: mantém o objeto (e o que é só desta sessão)
            memoria.conferidos.set(idStr, { n, sig: sigAtual });
            ficaComo(idStr, atual, sigAtual);
            continue;
          }
          mudou = true;
          const extras = Object.fromEntries(efemeros.map(k => [k, atual?.[k] ?? null]));
          // o que veio do servidor fica lembrado para o próximo envio: a tela recebe uma cópia, porque ela altera o que recebe
          const novo = Object.fromEntries(Object.entries(n).map(([k, v]) => [k, atual && v === atual[k] ? v : copiarObra(v)]));
          if (atual) {
            trocarConteudo(atual, { ...novo, ...extras }, efemeros);
            ficaComo(idStr, atual);
            if (memoria.assin.has(idStr)) memoria.assin.set(idStr, assin.get(idStr)); // salvar durante as pausas não pode tomar o que chegou por edição daqui
          } else {
            ficaComo(idStr, { ...novo, ...extras });
          }
        }
        // daqui em diante sem pausas: o que a pessoa fez enquanto isto rodava (obra nova ou excluída) vale sobre a resposta
        const agora = new Map(memoria.itens.map(a => [String(a.id), a]));
        for (const [idStr, item] of agora) {
          if (resultado.get(idStr) === item || (resultado.has(idStr) && atuais.get(idStr) === item)) continue;
          if (atuais.has(idStr) && sigEnviada.has(idStr) && !resultado.has(idStr)) continue; // excluída em outro computador
          item.atualizadoEm = new Date().toISOString();
          ficaComo(idStr, item);
          mudouDuranteEnvio = true;
        }
        const excluidos = { ...(r.valor.excluidos || {}) };
        for (const [idStr, quando] of Object.entries(memoria.excluidos)) {
          if (local.excluidos[idStr] === quando || agora.has(idStr)) continue;
          excluidos[idStr] = quando;
          resultado.delete(idStr); assin.delete(idStr);
          mudouDuranteEnvio = true;
        }
        if (resultado.size !== memoria.itens.length) mudou = true;
        memoria.itens.splice(0, memoria.itens.length, ...resultado.values());
        memoria.excluidos = excluidos;
        memoria.assin = assin;
        legados.forEach(k => removerConta(k)); // a cópia antiga do navegador sai: o servidor já tem tudo
        if (mudou) memoria.ouvintes.forEach(cb => { try { cb(memoria.itens); } catch (_) {} });
        if (mudouDuranteEnvio) agendarEnvio();
        return { mudou };
      } finally {
        if (memoria.vez === vez) { memoria.emCurso = false; memoria.promessaEmCurso = null; }
      }
    };
    memoria.promessaEmCurso = executar();
    return memoria.promessaEmCurso;
  }

  return {
    obter, definir, juntarCopia, sincronizar, adiarEnvio,
    aoMudar(cb) { memoria.ouvintes.add(cb); return () => memoria.ouvintes.delete(cb); },
    definirFiltroLegado(fn) { filtro = fn; },
    legadoPendente: () => lerLegado().length > 0,
    temEnvioPendente: () => Boolean(memoria.temporizador) || memoria.emCurso,
    reiniciar() { clearTimeout(memoria.temporizador); Object.assign(memoria, { vez: memoria.vez + 1, conta: undefined, itens: [], excluidos: {}, assin: new Map(), conferidos: new Map(), legadoLido: false, temporizador: null, emCurso: false, promessaEmCurso: null }); }
  };
}
