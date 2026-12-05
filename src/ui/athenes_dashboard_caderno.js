import { escapeHtml } from '../core/athenes_seguranca.js';

function nomeAutores(autores) {
  if (!Array.isArray(autores)) return '';
  return autores.map(autor => {
    if (typeof autor === 'string') return autor.trim();
    return String(autor?.nome || [autor?.prenome, autor?.sobrenome].filter(Boolean).join(' ') || '').trim();
  }).filter(Boolean).join(', ');
}

/** Cor da capa do caderno por tipo de documento (todas escuras: o texto da capa é sempre claro). */
export const CORES_CAPA_CADERNO = Object.freeze({
  artigo: '#314F79',
  relatorio: '#2F6B5E',
  monografia: '#7A3445',
  ensaio: '#8A5A22'
});

export function obterDadosCaderno(doc = {}) {
  const meta = doc.metadados || {};
  const referencias = Array.isArray(doc.referencias) ? doc.referencias.filter(Boolean).map(ref => ({
    titulo: String(ref.titulo || ref.title || ref.chaveZotero || 'Referência sem título'),
    detalhe: [nomeAutores(ref.autores), ref.ano].filter(Boolean).join(' · ')
  })) : [];
  const data = new Date(doc.dataModificacao || doc.dataCriacao || '');
  return {
    titulo: String(doc.titulo || 'Documento sem título'),
    subtitulo: String(doc.subtitulo || ''),
    tipo: String(doc.tipoDoc || 'Documento').replace(/_/g, ' '),
    autor: nomeAutores(meta.autores) || 'Autor não informado',
    ano: String(meta.ano || 's.d.'),
    instituicao: String(meta.instituicao || ''),
    resumo: String(meta.resumo || '').trim(),
    estado: ({ rascunho: 'Rascunho', em_revisao: 'Em revisão', finalizado: 'Finalizado' })[doc.estado] || 'Rascunho',
    modificado: Number.isNaN(data.getTime()) ? 'Sem data' : data.toLocaleDateString('pt-BR'),
    secoes: Array.isArray(doc.secoes) ? doc.secoes.length : 0,
    paginas: Array.isArray(doc.paginas) ? doc.paginas.length : 0,
    referencias
  };
}

function htmlReferenciasCaderno(dados, carregando = false, falha = false) {
  if (carregando) return '<p class="ath-caderno-sem-refs">Carregando referências...</p>';
  if (falha) return '<p class="ath-caderno-sem-refs">Não foi possível carregar as referências.</p>';
  if (!dados.referencias.length) return '<p class="ath-caderno-sem-refs">Ainda não há referências vinculadas a este documento.</p>';
  return `<ol>${dados.referencias.slice(0, 12).map(ref => `<li><strong>${escapeHtml(ref.titulo)}</strong>${ref.detalhe ? `<small>${escapeHtml(ref.detalhe)}</small>` : ''}</li>`).join('')}</ol>
    ${dados.referencias.length > 12 ? `<p class="ath-caderno-mais-refs">E mais ${dados.referencias.length - 12} referências no editor.</p>` : ''}`;
}

/** Lado de dentro da capa: título e resumo (aparece à esquerda quando o caderno abre). */
function htmlVersoCaderno(dados) {
  return `
    <span class="ath-livro-verso-rotulo">${escapeHtml(dados.tipo)} · ${escapeHtml(dados.estado)}</span>
    <strong class="ath-livro-verso-titulo">${escapeHtml(dados.titulo)}</strong>
    ${dados.subtitulo ? `<span class="ath-caderno-verso-subtitulo">${escapeHtml(dados.subtitulo)}</span>` : ''}
    <span class="ath-livro-verso-resumo-rotulo">RESUMO</span>
    <p class="ath-livro-verso-resumo">${escapeHtml(dados.resumo || 'Este documento ainda não tem resumo cadastrado.')}</p>
    <small class="ath-livro-verso-fonte">${escapeHtml(dados.autor)} · ${escapeHtml(dados.ano)}</small>`;
}

/** Folha da direita: ficha do documento, referências e o botão que abre o editor. */
function htmlFolhaCaderno(dados, carregando = false, falha = false) {
  return `
    <button type="button" class="ath-caderno-fechar" aria-label="Fechar caderno">×</button>
    <div class="ath-caderno-folha-conteudo">
      <span class="ath-caderno-sobretitulo">FICHA DO DOCUMENTO</span>
      <h3 class="ath-folha-titulo">Visão geral</h3>
      <dl class="ath-caderno-dados">
        <div><dt>Autor</dt><dd>${escapeHtml(dados.autor)}</dd></div>
        <div><dt>Instituição</dt><dd>${escapeHtml(dados.instituicao || 'Não informada')}</dd></div>
        <div><dt>Alterado</dt><dd>${escapeHtml(dados.modificado)}</dd></div>
        <div><dt>Estrutura</dt><dd>${dados.secoes} seções · ${dados.paginas} páginas</dd></div>
      </dl>
      <div class="ath-caderno-referencias">
        <h3>Referências <span>${dados.referencias.length}</span></h3>
        ${htmlReferenciasCaderno(dados, carregando, falha)}
      </div>
    </div>
    <button type="button" class="ath-btn-abrir-leitor ath-caderno-abrir-editor">Abrir no editor</button>`;
}

/**
 * Monta o caderno de um documento com as mesmas peças do livro da estante (capa, contracapa, bloco de páginas e folha
 * interna), para abrir com a mesma animação. Devolve o elemento fechado; quem chama liga os cliques e abre com abrirLivro3D.
 *
 * @param {object} doc - documento do Athenes
 * @param {object} [opcoes] - { seloHtml, rodapeHtml, autorCapa }
 */
export function criarCaderno3D(doc, { seloHtml = '', rodapeHtml = '', autorCapa = '' } = {}) {
  const dados = obterDadosCaderno(doc);
  const el = document.createElement('div');
  el.className = 'ath-livro-3d ath-livro-3d-wrap ath-caderno-3d ath-doc-card';
  el.tabIndex = 0;
  el.setAttribute('role', 'button');
  el.setAttribute('aria-haspopup', 'dialog');
  el.setAttribute('aria-expanded', 'false');
  el.setAttribute('aria-label', `Ver caderno de ${dados.titulo}`);
  el.style.setProperty('--ath-livro-cor', CORES_CAPA_CADERNO[doc?.tipoDoc] || CORES_CAPA_CADERNO.artigo);
  el.innerHTML = `
    <div class="ath-livro-paginas ath-livro-paginas-dir"></div>
    <div class="ath-livro-capa-tras"></div>
    <div class="ath-livro-sombra-base"></div>
    <div class="ath-livro-capa ath-livro-capa-frente">
      <div class="ath-livro-capa-verso ath-livro-capa-interna ath-caderno-verso">${htmlVersoCaderno(dados)}</div>
      <div class="ath-livro-capa-header ath-doc-card-header">${seloHtml}</div>
      <div class="ath-caderno-etiqueta">
        <span class="ath-caderno-etiqueta-marca">ATHENES · ${escapeHtml(doc?.metadados?.ano || '')}</span>
        <h3 class="ath-caderno-etiqueta-titulo" title="${escapeHtml(dados.titulo)}">${escapeHtml(dados.titulo)}</h3>
        ${dados.subtitulo ? `<p class="ath-caderno-etiqueta-subtitulo">${escapeHtml(dados.subtitulo)}</p>` : ''}
        <span class="ath-caderno-etiqueta-autor">${escapeHtml(autorCapa || dados.autor)}</span>
      </div>
      <div class="ath-livro-capa-footer ath-doc-card-meta">${rodapeHtml}</div>
    </div>
    <div class="ath-caderno-espiral" aria-hidden="true"></div>
    <div class="ath-livro-folha-interna ath-caderno-folha" role="dialog" aria-label="Caderno de ${escapeHtml(dados.titulo)}" aria-hidden="true" style="display:none;">
      ${htmlFolhaCaderno(dados, Boolean(doc?.precisaCarregarConteudo))}
    </div>`;
  el.querySelector('.ath-caderno-folha').inert = true;

  /** Troca o conteúdo de dentro do caderno quando o documento completo chega da nuvem. */
  el.atualizarCaderno = (novoDocumento, { falha = false } = {}) => {
    const novos = obterDadosCaderno(novoDocumento);
    el.querySelector('.ath-caderno-verso').innerHTML = htmlVersoCaderno(novos);
    const folha = el.querySelector('.ath-caderno-folha');
    const tinhaFoco = folha.contains(document.activeElement);
    folha.innerHTML = htmlFolhaCaderno(novos, false, falha);
    if (tinhaFoco) folha.querySelector('.ath-caderno-abrir-editor')?.focus({ preventScroll: true });
  };
  return el;
}
