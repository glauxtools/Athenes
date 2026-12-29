// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Athenes — Service Worker PWA (Progressive Web App).
 * Permite instalar a interface no navegador, tablet e celular, funcionando com suporte offline.
 */

const CACHE_NAME = 'athenes-pwa-v294';

const ASSETS_CANONICOS = [
  './',
  './index.html',
  './manifest.json',
  './src/ui/athenes_logo.svg',
  './src/ui/athenes_icon_192.png',
  './src/ui/athenes_icon_512.png',
  './src/css/athenes_base.css',
  './src/css/athenes_dashboard.css',
  './src/css/athenes_editor.css',
  './src/css/athenes_paineis.css',
  './src/css/athenes_zotero.css',
  './src/css/athenes_estante_3d.css',
  './src/css/athenes_traducao.css',
  './src/css/athenes_panorama.css',
  './src/css/athenes_tema_caneta.css',
  './src/assets/fonts/kalam-400-latin.woff2',
  './src/assets/fonts/kalam-700-latin.woff2',
  './src/assets/tema_caneta/moldura_painel.svg',
  './src/assets/tema_caneta/moldura_botao.svg',
  './src/assets/tema_caneta/moldura_campo.svg',
  './src/assets/tema_caneta/marca_azul.svg',
  './src/assets/tema_caneta/marca_laranja.svg',
  './src/assets/tema_caneta/galho_vertical.svg',
  './src/assets/tema_caneta/galho_curva.svg',
  './src/assets/tema_caneta/sublinhado.svg',
  './src/core/athenes_panorama.js',
  './src/ui/athenes_panorama_ui.js',
  './src/relations/panel.css',
  './src/relations/controls.css',
  './src/ui/athenes_app.js',
  './src/ui/athenes_dashboard.js',
  './src/ui/athenes_dashboard_pastas.js',
  './src/ui/athenes_dashboard_modais.js',
  './src/ui/athenes_dashboard_sincronia.js',
  './src/ui/athenes_editor.js',
  './src/ui/athenes_citacao_popover.js',
  './src/ui/athenes_atalhos_editor.js',
  './src/ui/athenes_contador_ui.js',
  './src/ui/athenes_teclado_celular.js',
  './src/core/athenes_contador.js',
  './src/core/athenes_assistente_ia.js',
  './src/core/athenes_traducao.js',
  './src/ui/athenes_traducao_ui.js',
  './src/ui/athenes_assistente_ia_ui.js',
  './src/core/athenes_estudo_historico.js',
  './src/core/athenes_variaveis_referencia.js',
  './src/core/athenes_pdfs_anexos.js',
  './src/core/athenes_abas_app.js',
  './src/core/athenes_relacoes.js',
  './src/ui/athenes_painel_conexoes.js',
  './src/relations/analysis.js',
  './src/relations/render.js',
  './src/relations/physics.js',
  './src/relations/drag.js',
  './src/relations/panel.js',
  './src/relations/controls.js',
  './src/relations/download.js',
  './src/ui/athenes_estudo_artigos.js',
  './src/ui/athenes_estudo_artigos_pastas.js',
  './src/ui/athenes_estudo_artigos_estante.js',
  './src/ui/athenes_icones.js',
  './src/ui/athenes_fontes_ui.js',
  './src/core/athenes_referencias.js',
  './src/core/athenes_documento.js',
  './src/core/athenes_historico_versoes.js',
  './src/ui/athenes_historico_versoes_modal.js',
  './src/ui/athenes_zoom_canvas.js',
  './src/ui/athenes_gesto_zoom.js',
  './src/ui/athenes_folhas_longe.js',
  './src/ui/athenes_tinta.js',
  './src/ui/athenes_pdf_fila.js',
  './src/ui/athenes_estudo_artigos_tela.js',
  './src/ui/athenes_estudo_artigos_dados.js',
  './src/ui/athenes_estudo_artigos_anotacoes.js',
  './src/ui/athenes_estudo_artigos_painel_direito.js',
  './src/ui/athenes_estudo_pdfs_lado_a_lado.js',
  './src/ui/athenes_abas_barra_ui.js',
  './src/ui/athenes_compartilhar_modal.js',
  './src/core/athenes_colaboracao.js',
  './src/core/athenes_supabase_auth.js',
  './src/core/athenes_compartilhamento.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => Promise.allSettled(
      ASSETS_CANONICOS.map(asset => cache.add(new Request(asset, { cache: 'reload' })))
    )).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        // dicionários do corretor ficam (são grandes e não mudam com o app)
        keys.filter((key) => key !== CACHE_NAME && !key.startsWith('athenes-dic-')).map((key) => caches.delete(key))
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Não intercepta chamadas de nuvem (Google Drive, Supabase, Zotero API, CDNs externas) nem rotas da API local
  if (
    url.origin !== self.location.origin ||
    url.hostname.includes('googleapis.com') ||
    url.hostname.includes('google.com') ||
    url.hostname.includes('supabase.co') ||
    url.hostname.includes('zotero.org') ||
    url.pathname.startsWith('/api/')
  ) {
    return;
  }

  // Estratégia Network-First com Fallback no Cache para arquivos locais
  // cache: 'no-cache' confere com o servidor a cada vez (o Cloudflare manda guardar .js por horas, e o app ficava com código velho)
  // Código (.js/.css) é pedido com a versão do app na URL: o Cloudflare guarda cada arquivo por horas e, logo depois de publicar,
  // ainda entregava a cópia antiga (o PDF saía sem as correções). Com a versão na URL, cada publicação busca o arquivo novo.
  let alvo = req;
  if (/\.(?:m?js|css)$/i.test(url.pathname)) {
    const u = new URL(url.href);
    u.searchParams.set('__v', CACHE_NAME);
    alvo = u.href;
  }
  event.respondWith(
    fetch(alvo, { cache: 'no-cache', credentials: 'same-origin' })
      .then((networkRes) => {
        if (networkRes && networkRes.status === 200) {
          const resClone = networkRes.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(req, resClone);
          }).catch(() => {});
        }
        return networkRes;
      })
      .catch(async () => {
        const cachedRes = await caches.match(req);
        if (cachedRes) return cachedRes;

        // Se for navegação de página e estiver offline, entrega o index.html
        if (req.mode === 'navigate') {
          const indexFallback = await caches.match('./index.html') || await caches.match('/');
          if (indexFallback) return indexFallback;
        }

        return new Response('Offline — Athenes está offline e o recurso solicitado não está em cache.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      })
  );
});
