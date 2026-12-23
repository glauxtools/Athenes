// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Painel "Panorama da pasta": cartão bibliométrico da pasta da Bibliografia
 * (indicadores, palavras-chave próprias, frentes, onde publica, países, Brasil) com
 * dois gráficos (registros por ano e registros por eixo). Configuração por pasta salva
 * no navegador; países vêm do OpenAlex a partir dos DOIs, só quando o usuário pede.
 */
import { escapeHtml } from '../core/athenes_seguranca.js';
import {
  calcularPanorama, sugerirEixos, buscarPaisesOpenAlex, normalizarDoi,
  svgRegistrosPorAno, svgRegistrosPorEixo, CORES_EIXOS
} from '../core/athenes_panorama.js';
import { downloadSvg } from '../relations/download.js';
import { mostrarAviso } from './athenes_aviso.js';
import { svgIcone } from './athenes_icones.js';

const CHAVE_CONFIG = 'athenes_panorama_config_v1';
const CHAVE_PAISES = 'athenes_openalex_paises_v1';

const lerJson = (chave, padrao) => { try { return JSON.parse(localStorage.getItem(chave)) ?? padrao; } catch { return padrao; } };
const gravarJson = (chave, valor) => { try { localStorage.setItem(chave, JSON.stringify(valor)); } catch { /* armazenamento cheio ou bloqueado */ } };

export function lerConfigPanorama(pastaId) {
  const tudo = lerJson(CHAVE_CONFIG, {});
  return { descricao: '', janela: { de: '', ate: '' }, eixos: [], campoFrentes: '', ...(tudo[pastaId] || {}) };
}
function gravarConfigPanorama(pastaId, config) {
  const tudo = lerJson(CHAVE_CONFIG, {});
  tudo[pastaId] = config;
  gravarJson(CHAVE_CONFIG, tudo);
}
const lerCachePaises = () => new Map(Object.entries(lerJson(CHAVE_PAISES, {})));
function gravarCachePaises(mapa) { gravarJson(CHAVE_PAISES, Object.fromEntries(mapa)); }

const nomesRegioes = (() => { try { return new Intl.DisplayNames(['pt-BR'], { type: 'region' }); } catch { return null; } })();
const nomePais = codigo => { try { return nomesRegioes?.of(codigo) || codigo; } catch { return codigo; } };
const num = n => Number(n).toLocaleString('pt-BR');
const fmt = v => v === null || v === undefined ? '—' : v;

/**
 * @param {Object} op
 *  - pasta: {id, nome, caminho}
 *  - registros: registros da pasta (registrosReferencias)
 *  - todos: registros de toda a biblioteca
 *  - idsSubarvore: Set de ids (pasta + subpastas) ou null
 *  - camposFrentes: [{id,label}] opções de campo para "Frentes de pesquisa"
 *  - campoFrentesPadrao, excluirFrentes
 */
export function abrirModalPanorama(op) {
  const { pasta, registros, todos, idsSubarvore, camposFrentes = [], campoFrentesPadrao = 'tags', excluirFrentes = [] } = op;
  const config = lerConfigPanorama(pasta.id);
  if (!config.campoFrentes || !camposFrentes.some(c => c.id === config.campoFrentes)) config.campoFrentes = campoFrentesPadrao;
  let cachePaises = lerCachePaises();
  let ultimo = null;

  const overlay = document.createElement('div');
  overlay.className = 'ath-modal-backdrop';
  overlay.innerHTML = `
    <section class="ath-modal ath-panorama-modal" role="dialog" aria-modal="true" aria-labelledby="athPanoramaTitulo">
      <header class="ath-modal-head">
        <h2 id="athPanoramaTitulo">Panorama da pasta <span class="ath-pan-pasta">${escapeHtml(pasta.caminho || pasta.nome)}</span></h2>
        <div class="ath-pan-acoes-topo">
          <button type="button" class="ath-pan-btn" data-pan="copiar" title="Copiar o resumo em texto">Copiar resumo</button>
          <button type="button" class="ath-pan-btn" data-pan="png-ano" title="Baixar o gráfico de registros por ano (PNG)">Gráfico por ano</button>
          <button type="button" class="ath-pan-btn" data-pan="png-eixo" title="Baixar o gráfico de eixos (PNG)">Gráfico por eixo</button>
          <button type="button" class="ath-pan-fechar" data-pan="fechar" aria-label="Fechar">${svgIcone('fechar', 16)}</button>
        </div>
      </header>
      <div class="ath-pan-corpo">
        <div class="ath-pan-resultado" data-pan-resultado></div>
        <details class="ath-pan-config" ${config.eixos.length ? '' : 'open'}>
          <summary>Configurar análise desta pasta</summary>
          <div class="ath-pan-config-grade">
            <label class="ath-pan-campo ath-pan-campo-largo">O que buscou
              <textarea rows="2" data-cfg="descricao" placeholder="Ex.: Núcleo: acústica de salas x grafos, busca, PL, MCDA, materiais ou Pareto.">${escapeHtml(config.descricao)}</textarea>
            </label>
            <div class="ath-pan-campo">Janela de anos
              <div class="ath-pan-janela">
                <input type="number" min="1800" max="2200" placeholder="de" data-cfg="janela-de" value="${escapeHtml(config.janela?.de ?? '')}" aria-label="Ano inicial">
                <span>a</span>
                <input type="number" min="1800" max="2200" placeholder="até" data-cfg="janela-ate" value="${escapeHtml(config.janela?.ate ?? '')}" aria-label="Ano final">
              </div>
            </div>
            <label class="ath-pan-campo">Frentes de pesquisa vêm de
              <select data-cfg="campoFrentes">${camposFrentes.map(c => `<option value="${escapeHtml(c.id)}" ${c.id === config.campoFrentes ? 'selected' : ''}>${escapeHtml(c.label)}</option>`).join('')}</select>
            </label>
            <div class="ath-pan-campo ath-pan-campo-largo">
              <div class="ath-pan-eixos-topo">
                <span>Eixos da pesquisa <small>Uma obra toca o eixo quando um dos termos aparece no título, nas palavras-chave, nas etiquetas ou no resumo. Pertinentes tocam 2 ou mais eixos; elite, 3 ou mais.</small></span>
                <span class="ath-pan-eixos-botoes">
                  <button type="button" class="ath-pan-btn" data-pan="sugerir">Sugerir pelos temas</button>
                  <button type="button" class="ath-pan-btn" data-pan="novo-eixo">${svgIcone('mais', 14)} Eixo</button>
                </span>
              </div>
              <div class="ath-pan-eixos" data-pan-eixos></div>
            </div>
            <div class="ath-pan-campo ath-pan-campo-largo ath-pan-paises-cfg">
              <span>Países e instituições <small>Consulta o OpenAlex só com os DOIs das obras (dados públicos). O resultado fica guardado neste navegador.</small></span>
              <button type="button" class="ath-pan-btn" data-pan="paises">Buscar países no OpenAlex</button>
              <span class="ath-pan-status" data-pan-status aria-live="polite"></span>
            </div>
          </div>
        </details>
      </div>
    </section>`;
  document.body.append(overlay);

  const $ = sel => overlay.querySelector(sel);
  const salvar = () => gravarConfigPanorama(pasta.id, config);

  const renderEixos = () => {
    $('[data-pan-eixos]').innerHTML = config.eixos.length
      ? config.eixos.map((e, i) => `
        <div class="ath-pan-eixo" data-i="${i}">
          <span class="ath-pan-eixo-cor" style="background:${escapeHtml(CORES_EIXOS[i % CORES_EIXOS.length])}"></span>
          <input type="text" data-eixo="nome" value="${escapeHtml(e.nome || '')}" placeholder="Nome do eixo" aria-label="Nome do eixo ${i + 1}">
          <input type="text" data-eixo="termos" value="${escapeHtml(e.termos || '')}" placeholder="Termos separados por vírgula (ex.: acoustic, reverberation)" aria-label="Termos do eixo ${i + 1}">
          <button type="button" class="ath-pan-remover" data-pan="remover-eixo" aria-label="Remover eixo ${i + 1}">${svgIcone('fechar', 16)}</button>
        </div>`).join('')
      : '<p class="ath-pan-vazio">Sem eixos ainda. Crie os eixos do seu tema (por exemplo: acústica, otimização, decisão) ou use "Sugerir pelos temas".</p>';
  };

  const linhaPaises = p => {
    if (!p.paises) return '<span class="ath-pan-dica">Países: use "Buscar países no OpenAlex" em Configurar.</span>';
    if (!p.paises.comDados) return `<span class="ath-pan-dica">Países: o OpenAlex não trouxe dados para os ${num(p.paises.comDoi)} DOI(s) desta pasta.</span>`;
    return `<strong>Países:</strong> ${p.paises.lista.slice(0, 4).map(x => `${escapeHtml(nomePais(x.codigo))} (${num(x.n)})`).join(' · ')}`;
  };

  const montarTexto = p => {
    const linhas = [`Panorama: ${pasta.caminho || pasta.nome}`];
    if (config.descricao) linhas.push(`O que buscou: ${config.descricao}`);
    linhas.push(`Registros ${p.total} · Exclusivos ${fmt(p.exclusivos)} · Pertinentes ${p.pertinentesPct === null ? '—' : p.pertinentesPct + '%'} · Ano mediano ${fmt(p.anoMediano)} · Desde ${p.recentesDesde} ${p.recentesPct}% · Ritmo ${p.ritmo === null ? '—' : String(p.ritmo).replace('.', ',') + '×'} · Elite ${fmt(p.elite)}`);
    if (p.palavrasProprias.length) linhas.push(`Palavras-chave próprias: ${p.palavrasProprias.join(', ')}`);
    if (p.frentes.length) linhas.push(`Frentes de pesquisa: ${p.frentes.map(f => `${f.rotulo} (${f.pct}%)`).join(' · ')}`);
    if (p.periodicos.length) linhas.push(`Onde publica: ${p.periodicos.map(v => `${v.rotulo} (${v.n})`).join(' · ')}`);
    if (p.paises?.comDados) {
      linhas.push(`Países: ${p.paises.lista.slice(0, 4).map(x => `${nomePais(x.codigo)} (${x.n})`).join(' · ')}`);
      const br = p.paises.brasil;
      linhas.push(`Brasil: ${br.n} registros (${String(br.pct).replace('.', ',')}%)${br.pertinentes === null ? '' : `, ${br.pertinentes} pertinentes`}${br.instituicoes.length ? ' · ' + br.instituicoes.map(i => `${i.rotulo} (${i.n})`).join('; ') : ''}`);
    }
    return linhas.join('\n');
  };

  const renderResultado = () => {
    const paisesPorDoi = cachePaises.size ? cachePaises : null;
    const janela = { de: config.janela?.de, ate: config.janela?.ate };
    const p = calcularPanorama(registros, { todos, idsSubarvore, eixos: config.eixos, janela, campoFrentes: config.campoFrentes, excluirFrentes, paisesPorDoi });
    ultimo = p;
    const rotuloFrentes = camposFrentes.find(c => c.id === config.campoFrentes)?.label || 'Frentes';
    const kpi = (rotulo, valor, dica) => `<div class="ath-pan-kpi" title="${escapeHtml(dica)}"><span>${escapeHtml(rotulo)}</span><strong>${valor}</strong></div>`;
    const janelaTxt = config.janela?.de || config.janela?.ate ? ` <em>Janela própria: ${escapeHtml(config.janela.de || '…')}-${escapeHtml(config.janela.ate || '…')}.</em>` : '';
    const br = p.paises?.comDados ? p.paises.brasil : null;
    $('[data-pan-resultado]').innerHTML = `
      <article class="ath-pan-cartao">
        <p class="ath-pan-busca"><strong>O que buscou.</strong> ${config.descricao ? escapeHtml(config.descricao) : '<span class="ath-pan-dica">Descreva o recorte da pasta em Configurar.</span>'}${janelaTxt}</p>
        <div class="ath-pan-kpis">
          ${kpi('Registros', num(p.total), `Obras da pasta e das subpastas${p.foraDaJanela ? ` dentro da janela (${p.foraDaJanela} fora)` : ''}.`)}
          ${kpi('Exclusivos', p.exclusivos === null ? '—' : num(p.exclusivos), 'Obras que só estão nesta pasta (e subpastas), em nenhuma outra.')}
          ${kpi('Pertinentes', p.pertinentesPct === null ? '—' : `${p.pertinentesPct}%`, 'Obras que tocam 2 ou mais eixos.')}
          ${kpi('Ano mediano', fmt(p.anoMediano), 'Metade das obras é deste ano ou anterior.')}
          ${kpi(`Desde ${p.recentesDesde}`, `${p.recentesPct}%`, 'Parcela das obras publicadas nos últimos 3 anos.')}
          ${kpi('Ritmo', p.ritmo === null ? '—' : `${String(p.ritmo).replace('.', ',')}×`, 'Obras por ano nos últimos 3 anos, comparadas com a média anual dos anos anteriores da janela.')}
          ${kpi('Elite', p.elite === null ? '—' : num(p.elite), 'Obras que tocam 3 ou mais eixos.')}
        </div>
        <div class="ath-pan-linhas">
          <p><strong>Palavras-chave próprias:</strong> ${p.palavrasProprias.length ? escapeHtml(p.palavrasProprias.join(', ')) : '<span class="ath-pan-dica">poucas palavras-chave e etiquetas nas obras.</span>'}</p>
          <p><strong>Frentes de pesquisa</strong> <small>(${escapeHtml(rotuloFrentes)})</small><strong>:</strong> ${p.frentes.length ? p.frentes.map(f => `${escapeHtml(f.rotulo)} (${f.pct}%)`).join(' · ') : '<span class="ath-pan-dica">sem valores neste campo.</span>'}</p>
          <p><strong>Onde publica:</strong> ${p.periodicos.length ? p.periodicos.map(v => `${escapeHtml(v.rotulo)} (${num(v.n)})`).join(' · ') : '—'}. ${linhaPaises(p)}</p>
          ${br ? `<p><strong>Brasil:</strong> ${num(br.n)} registros (${String(br.pct).replace('.', ',')}%)${br.pertinentes === null ? '' : `, ${num(br.pertinentes)} pertinentes`}${br.instituicoes.length ? ' · ' + br.instituicoes.map(i => `${escapeHtml(i.rotulo)} (${num(i.n)})`).join('; ') : ''}</p>` : ''}
        </div>
      </article>
      <div class="ath-pan-graficos">
        <figure data-grafico="ano">${svgRegistrosPorAno(p.porAno, { comEixos: p.comEixos })}</figure>
        <figure data-grafico="eixo">${p.comEixos ? svgRegistrosPorEixo(p.porEixo, p.semEixo) : '<div class="ath-pan-sem-eixos">Crie os eixos em Configurar para ver quantas obras tocam cada um.</div>'}</figure>
      </div>
      ${p.semAno ? `<p class="ath-pan-rodape">${num(p.semAno)} obra(s) sem ano não entram no gráfico por ano nem no ano mediano.</p>` : ''}`;
  };

  const atualizar = () => { salvar(); renderResultado(); };

  overlay.addEventListener('change', e => {
    const alvo = e.target;
    const cfg = alvo.dataset?.cfg;
    if (cfg === 'descricao') config.descricao = alvo.value.trim();
    else if (cfg === 'janela-de') config.janela = { ...config.janela, de: alvo.value ? Number(alvo.value) : '' };
    else if (cfg === 'janela-ate') config.janela = { ...config.janela, ate: alvo.value ? Number(alvo.value) : '' };
    else if (cfg === 'campoFrentes') config.campoFrentes = alvo.value;
    else if (alvo.dataset?.eixo) {
      const i = Number(alvo.closest('[data-i]')?.dataset.i);
      if (config.eixos[i]) config.eixos[i][alvo.dataset.eixo] = alvo.value.trim();
    } else return;
    atualizar();
  });

  const fechar = () => { overlay.remove(); document.removeEventListener('keydown', aoTeclar); };
  const aoTeclar = e => {
    if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented) return;
    // Esc dentro de um campo só tira o foco dele; um segundo Esc fecha o painel.
    const ativo = document.activeElement;
    if (ativo && overlay.contains(ativo) && ativo.matches('input, textarea, select')) { ativo.blur(); return; }
    fechar();
  };
  document.addEventListener('keydown', aoTeclar);
  // Clique no fundo só fecha se o botão foi pressionado E solto no próprio fundo
  // (arrastar de dentro do painel para fora — p.ex. ao selecionar texto — não fecha),
  // com o botão principal e sem texto selecionado.
  let pressionouNoFundo = false;
  overlay.addEventListener('pointerdown', e => { pressionouNoFundo = e.target === overlay && e.button === 0 && e.isPrimary; });
  overlay.addEventListener('click', async e => {
    if (e.target === overlay) {
      const valido = pressionouNoFundo && e.button === 0 && !String(window.getSelection?.() || '').trim();
      pressionouNoFundo = false;
      if (valido) fechar();
      return;
    }
    pressionouNoFundo = false;
    const acao = e.target.closest('[data-pan]')?.dataset.pan;
    if (!acao) return;
    if (acao === 'fechar') fechar();
    else if (acao === 'novo-eixo') { config.eixos.push({ nome: '', termos: '' }); renderEixos(); salvar(); overlay.querySelector('[data-pan-eixos] .ath-pan-eixo:last-child input')?.focus(); }
    else if (acao === 'remover-eixo') { config.eixos.splice(Number(e.target.closest('[data-i]').dataset.i), 1); renderEixos(); atualizar(); }
    else if (acao === 'sugerir') {
      const sugestoes = sugerirEixos(registros).filter(s => !config.eixos.some(x => x.nome.toLowerCase() === s.nome.toLowerCase()));
      if (!sugestoes.length) { mostrarAviso('As obras desta pasta não têm palavras-chave ou etiquetas suficientes para sugerir eixos.', { tipo: 'info' }); return; }
      config.eixos.push(...sugestoes.slice(0, Math.max(1, 6 - config.eixos.length)));
      renderEixos(); atualizar();
    } else if (acao === 'copiar' && ultimo) {
      try { await navigator.clipboard.writeText(montarTexto(ultimo)); mostrarAviso('Resumo copiado.', { tipo: 'info', ms: 3000 }); }
      catch { mostrarAviso('Não foi possível copiar. Selecione o texto do cartão e copie manualmente.'); }
    } else if (acao === 'png-ano' || acao === 'png-eixo') {
      const svg = overlay.querySelector(`[data-grafico="${acao === 'png-ano' ? 'ano' : 'eixo'}"] svg`);
      if (!svg) { mostrarAviso('Crie os eixos para gerar este gráfico.', { tipo: 'info' }); return; }
      try { await downloadSvg(svg, `${pasta.nome} - ${acao === 'png-ano' ? 'registros por ano' : 'registros por eixo'}`, 'png', 3); }
      catch (erro) { mostrarAviso(erro.message || 'Não foi possível gerar a imagem.'); }
    } else if (acao === 'paises') {
      const botao = e.target.closest('button'), status = $('[data-pan-status]');
      const dois = registros.map(r => normalizarDoi(r?.fields?.doi)).filter(Boolean);
      const faltam = dois.filter(d => !cachePaises.has(d));
      if (!dois.length) { status.textContent = 'Nenhuma obra desta pasta tem DOI.'; return; }
      if (!faltam.length) { status.textContent = `Já consultado: ${dois.length} DOI(s).`; renderResultado(); return; }
      botao.disabled = true;
      status.textContent = `Consultando 0 de ${faltam.length} DOI(s)…`;
      try {
        const novos = await buscarPaisesOpenAlex(faltam, { aoProgredir: (feitos, total) => { status.textContent = `Consultando ${feitos} de ${total} DOI(s)…`; } });
        cachePaises = new Map([...lerCachePaises(), ...novos]);
        gravarCachePaises(cachePaises);
        const encontrados = [...novos.values()].filter(v => !v.naoEncontrado).length;
        status.textContent = `Pronto: ${encontrados} de ${faltam.length} DOI(s) encontrados no OpenAlex.`;
        renderResultado();
      } catch (erro) {
        status.textContent = `Não foi possível consultar o OpenAlex agora (${erro.message || 'sem conexão'}). Tente de novo mais tarde.`;
      } finally { botao.disabled = false; }
    }
  });

  renderEixos();
  renderResultado();
  return { fechar };
}
