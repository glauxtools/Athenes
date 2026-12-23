import { escapeHtml } from '../core/athenes_seguranca.js';
import { svgIcone } from './athenes_icones.js';

function nomeAutores(autores) {
  if (!Array.isArray(autores)) return '';
  return autores.map(autor => {
    if (typeof autor === 'string') return autor.trim();
    return String(autor?.nome || [autor?.prenome, autor?.sobrenome].filter(Boolean).join(' ') || '').trim();
  }).filter(Boolean).join(', ');
}

/**
 * Tamanho dos cadernos (ou livros) para a prateleira ficar cheia sem nunca quebrar. `fixos` manda na quantidade (celular:
 * sempre três); sem ele, vale quantos cabem com a largura `minimo`. Tudo é arredondado para baixo e ainda sobra 1px: a
 * largura que o navegador informa já vem arredondada, e 0,02px a mais jogavam o último para a prateleira de baixo.
 * `linhas` é quantas linhas de título (11px reais) cabem na capa em escala, fora os `reserva` px das margens e do botão.
 */
export function medirFileira({ largura, espaco = 0, minimo = 184, fixos = 0, base = 184, reserva = 0, maxLinhas = 5 }) {
  const porFileira = fixos || Math.max(1, Math.floor((largura + espaco) / (minimo + espaco)));
  const w = Math.max(1, Math.floor(((largura - 1 - (porFileira - 1) * espaco) / porFileira) * 100) / 100);
  const h = w * 226 / 164;
  return {
    porFileira, w, h,
    k: Math.min(1, Math.floor((w / base) * 10000) / 10000),
    linhas: Math.max(1, Math.min(maxLinhas, Math.floor((h - reserva) / 13.2)))
  };
}

/**
 * No computador a barra de rolagem ocupa 14px da estante. Mais estreita, a estante fica mais baixa, a barra some, a largura
 * volta e tudo recomeça, sem parar. Voltar por tão pouco à largura de antes não conta como mudança.
 */
export function larguraSoOscilou(memoria, largura) {
  const oscilou = largura > memoria.atual && largura - memoria.atual <= 16 && largura === memoria.anterior;
  if (!oscilou && largura !== memoria.atual) { memoria.anterior = memoria.atual; memoria.atual = largura; }
  return oscilou;
}

/**
 * Bilhete preso na estante quando não há caderno para mostrar: ícone, uma frase e o botão que resolve
 * (`data-bilhete="novo"` cria na pasta atual; `data-bilhete="limpar"` desfaz a busca e o filtro).
 * Onde não dá para criar (o que outras pessoas compartilharam e pasta só de leitura) vai sem botão.
 */
export function htmlBilheteEstante({ nomePasta = '', filtrando = false, compartilhados = false, somenteLeitura = false } = {}) {
  const botao = (acao, icone, rotulo) => `<button type="button" class="ath-btn ath-btn-primary" data-bilhete="${acao}">${svgIcone(icone, 16)}<span>${rotulo}</span></button>`;
  const [icone, titulo, texto, acao] = filtrando
    ? ['busca', 'Nenhum documento encontrado', 'Nenhum caderno combina com a busca ou o filtro.', botao('limpar', 'fechar', 'Limpar busca e filtro')]
    : compartilhados
      ? ['usuarios', 'Nada compartilhado com você', 'Os documentos que outras pessoas compartilharem com você aparecem aqui.', '']
      : somenteLeitura
        ? ['cadeado', `Nenhum documento em “${nomePasta}”`, 'Esta pasta é só de leitura para você: dá para ver, mas não para criar documentos nela.', '']
        : ['documento', nomePasta ? `Nenhum documento em “${nomePasta}”` : 'Nenhum documento ainda', nomePasta ? 'Crie o primeiro documento desta pasta.' : 'Crie seu primeiro artigo ou relatório.', botao('novo', 'mais', 'Novo Documento')];
  return `
    <div class="ath-docs-bilhete">
      <span class="ath-docs-bilhete-icone" aria-hidden="true">${svgIcone(icone, 24)}</span>
      <strong>${escapeHtml(titulo)}</strong>
      <p>${texto}</p>
      ${acao}
    </div>`;
}

/**
 * O mesmo bilhete, na estante de obras (aba Leitura). Só fala em busca ou filtro quando há busca ou filtro ligado.
 * `temObras`: a biblioteca tem obras, mas nenhuma no lugar aberto agora.
 */
export function htmlBilheteObras({ nomePasta = '', filtrando = false, compartilhados = false, temObras = false } = {}) {
  const botao = (id, icone, rotulo) => `<button type="button" class="ath-btn ath-btn-primary" id="${id}">${svgIcone(icone, 16)}<span>${rotulo}</span></button>`;
  const [icone, titulo, texto, acao] = filtrando
    ? ['busca', 'Nenhuma obra encontrada', `Nenhuma obra${nomePasta ? ` de “${escapeHtml(nomePasta)}”` : ''} combina com a busca ou os filtros.`, botao('athBtnLimparFiltrosVazio', 'fechar', 'Limpar busca e filtros')]
    : compartilhados
      ? ['usuarios', 'Nada compartilhado com você', 'Os artigos que outras pessoas compartilharem com você aparecem aqui.', '']
      : ['livro', nomePasta ? `Nenhuma obra em “${nomePasta}”` : temObras ? 'Nenhuma obra aqui' : 'Nenhuma obra ainda',
        'Vincule um artigo com o PDF ou sincronize sua biblioteca do Zotero.', botao('athBtnVincularArtigoVazio', 'mais', 'Vincular Artigo e PDF')];
  return `
    <span class="ath-docs-bilhete-icone" aria-hidden="true">${svgIcone(icone, 24)}</span>
    <strong>${escapeHtml(titulo)}</strong>
    <p>${texto}</p>
    ${acao}`;
}

/** Cor da capa do caderno por tipo de documento (todas escuras: o texto da capa é sempre claro). */
export const CORES_CAPA_CADERNO = Object.freeze({
  artigo: '#314F79',
  relatorio: '#2F6B5E',
  monografia: '#7A3445',
  ensaio: '#8A5A22'
});

const NOMES_TIPO_DOC = Object.freeze({ artigo: 'Artigo', relatorio: 'Relatório', relatorio_tecnico: 'Relatório técnico', monografia: 'Monografia', ensaio: 'Ensaio' });

/** Nome do tipo para mostrar na tela: `tipoDoc` é um código, sem acento. */
export const nomeTipoDoc = (tipo) => NOMES_TIPO_DOC[tipo] || String(tipo || 'Documento').replace(/_/g, ' ');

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
    tipo: nomeTipoDoc(doc.tipoDoc),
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
    <button type="button" class="ath-caderno-fechar" title="Fechar" aria-label="Fechar caderno">${svgIcone('fechar', 16)}</button>
    <div class="ath-caderno-folha-conteudo">
      <span class="ath-caderno-sobretitulo">FICHA DO DOCUMENTO</span>
      <h3 class="ath-folha-titulo">Visão geral</h3>
      <dl class="ath-caderno-dados">
        <div><dt>Autor</dt><dd>${escapeHtml(dados.autor)}</dd></div>
        <div><dt>Instituição</dt><dd>${escapeHtml(dados.instituicao || 'Não informada')}</dd></div>
        <div><dt>Alterado</dt><dd>${escapeHtml(dados.modificado)}</dd></div>
        <div><dt>Estrutura</dt><dd>${dados.secoes} seções · ${dados.paginas} páginas</dd></div>
        ${dados.situacao ? `<div class="ath-caderno-so-celular"><dt>Situação</dt><dd>${escapeHtml(dados.situacao)}</dd></div>` : ''}
      </dl>
      <div class="ath-caderno-referencias">
        <h3>Referências <span>${dados.referencias.length}</span></h3>
        ${htmlReferenciasCaderno(dados, carregando, falha)}
      </div>
    </div>
    <button type="button" class="ath-btn-abrir-leitor ath-caderno-abrir-editor">${svgIcone('documento', 14)}Abrir no editor</button>`;
}

/**
 * Monta o caderno de um documento com as mesmas peças do livro da estante (capa, contracapa, bloco de páginas e folha
 * interna), para abrir com a mesma animação. Devolve o elemento fechado; quem chama liga os cliques e abre com abrirLivro3D.
 *
 * @param {object} doc - documento do Athenes
 * @param {object} [opcoes] - { seloHtml, rodapeHtml, autorCapa, situacao }; `situacao` repete na ficha os selos que a capa fechada não mostra no celular
 */
export function criarCaderno3D(doc, { seloHtml = '', rodapeHtml = '', autorCapa = '', situacao = '' } = {}) {
  const dados = { ...obterDadosCaderno(doc), situacao };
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
    const novos = { ...obterDadosCaderno(novoDocumento), situacao };
    el.querySelector('.ath-caderno-verso').innerHTML = htmlVersoCaderno(novos);
    const folha = el.querySelector('.ath-caderno-folha');
    const tinhaFoco = folha.contains(document.activeElement);
    folha.innerHTML = htmlFolhaCaderno(novos, false, falha);
    if (tinhaFoco) folha.querySelector('.ath-caderno-abrir-editor')?.focus({ preventScroll: true });
  };
  return el;
}
