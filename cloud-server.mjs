// SPDX-License-Identifier: GPL-3.0-or-later
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFile,stat } from 'node:fs/promises';
import { createAppHost } from './src/server/athenes_http_host.js';
import pdf from './api/pdf-aberto.js';
import traducao from './api/traduzir-referencia.js';
import { criarRotasDrive } from './src/server/athenes_drive_tokens.js';
import { criarTempoReal } from './src/server/athenes_tempo_real.js';
import { criarRotasIA } from './src/server/athenes_ia_link.js';
import { criarRotasGramatica } from './src/server/athenes_gramatica.js';

const tempoReal = criarTempoReal();

// Vercel sensitive variables cannot be exported. Keep translation on the existing
// endpoint until its key is configured privately on the VPS; no new user store.
export async function translationRoute(req,res,fetchImpl=fetch) {
  if (process.env.GEMINI_API_KEY || process.env.ATHENES_TRANSLATION_LEGACY !== '1') return traducao(req,res);
  if (req.method !== 'POST') return res.status(405).json({erro:'Método não permitido.'});
  const bytes=Buffer.byteLength(JSON.stringify(req.body || {}));
  if(bytes>30000)return res.status(413).json({erro:'Trecho muito grande.'});
  try {
    const response=await fetchImpl('https://athenes.vercel.app/api/traduzir-referencia',{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://athenes.vercel.app'},body:JSON.stringify(req.body),signal:AbortSignal.timeout(35000)});
    const result=await response.json();
    return res.status(response.status).json(result);
  } catch { return res.status(502).json({erro:'Não foi possível conectar ao serviço de tradução.'}); }
}
// A 40 MB PDF may occupy several buffers. Keep one upstream request at a time,
// including the response drain; an aborted client does not release a running fetch.
export function limitPdfRequests(handler) {
  let busy=false;
  return async (req,res)=>{
    if(busy){res.setHeader('Retry-After','10');return res.status(429).json({erro:'Um PDF está sendo carregado. Tente novamente em instantes.'});}
    busy=true;let settled=false,finished=false,released=false;
    const release=()=>{if(!released&&settled&&finished){released=true;busy=false;res.removeListener('finish',onFinish);res.removeListener('close',onFinish);}};
    const onFinish=()=>{finished=true;release();};
    res.once('finish',onFinish);res.once('close',onFinish);
    try {return await handler(req,res);}
    finally {settled=true;finished ||= res.writableFinished || res.destroyed;release();}
  };
}
async function appInfo(req,res) {
  if(req.method!=='GET')return res.status(405).json({erro:'Método não permitido.'});
  const info=JSON.parse(await readFile(new URL('./version.json',import.meta.url),'utf8'));
  const file=await stat(new URL('./athenes.apk',import.meta.url));
  return res.json({...info,tamanhoBytes:file.size,tamanhoFormatado:`${(file.size/1024/1024).toFixed(1)} MB`,atualizadoEm:file.mtime.toISOString(),downloadUrl:'/athenes.apk'});
}
const appDownload=(req,res)=>['GET','HEAD'].includes(req.method)?res.redirect(302,'/athenes.apk'):res.status(405).json({erro:'Método não permitido.'});
function cloudConfigScript(req,res) {
  if(!['GET','HEAD'].includes(req.method))return res.status(405).end();
  res.setHeader('Content-Type','text/javascript; charset=utf-8');
  res.setHeader('Cache-Control','no-store');
  const url=String(process.env.ATHENES_SUPABASE_URL||'').trim().replace(/\/+$/,'');
  const anonKey=String(process.env.ATHENES_SUPABASE_ANON_KEY||'').trim();
  const tabela=String(process.env.ATHENES_SUPABASE_TABLE||'documentos_athenes').trim();
  const payload=url&&anonKey?`window.__ATHENES_CLOUD_CONFIG__=${JSON.stringify({url,anonKey,tabela})};`:'/* default cloud config */';
  return res.status(200).send(req.method==='HEAD'?'':payload);
}
const routes = { '/api/pdf-aberto':limitPdfRequests(pdf), '/api/traduzir-referencia':translationRoute,
  '/api/v1/app/info':appInfo, '/api/v1/app/download':appDownload,
  '/api/cloud-config.js':cloudConfigScript,
  ...criarRotasDrive(), // renovação do token do Drive sem janela (inativa sem ATHENES_GOOGLE_CLIENT_SECRET e ATHENES_DRIVE_TOKEN_KEY)
  ...tempoReal.rotas, // colaboração ao vivo: o servidor repassa as alterações a quem está com o documento aberto
  ...criarRotasGramatica(), // concordância/gramática: repassa o parágrafo ao LanguageTool do mini PC (LANGUAGETOOL_URL)
  ...criarRotasIA({ avisar: (docId, evento) => tempoReal.avisar(docId, evento) }), // link para IA: lê o texto e deixa propostas (viram sugestões/comentários)
  '/api/hora':(req,res)=>res.status(200).json({agora:Date.now()}), // relógio de referência dos aparelhos
  '/api/health':(req,res)=>res.status(200).json({ok:true}) };
export const isPublicPath = path => ['/index.html','/oauth_callback.html','/.well-known/assetlinks.json','/sobre.html','/privacidade.html','/manifest.json','/sw.js','/version.json','/athenes.apk'].includes(path) ||
  (/^\/(src|temas)\/[a-zA-Z0-9_./ -]+\.(js|css|svg|png|jpe?g|webp|json|woff2?|ttf|pdf|geojson)$/.test(path) && !path.startsWith('/src/server/')) ||
  /^\/src\/assets\/dicionarios\/[a-zA-Z_]+\.(aff|dic)\.gz$/.test(path); // dicionários do corretor (comprimidos)
export const createCloudServer = options => createAppHost({root:import.meta.dirname,route:url=>routes[url.pathname],isPublicPath,publicOrigin:process.env.APP_PUBLIC_URL,maxBodyBytes:30000,...options});
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (!process.env.APP_PUBLIC_URL?.startsWith('https://')) throw new Error('Configure APP_PUBLIC_URL com HTTPS.');
  const server=createCloudServer();
  server.listen(Number(process.env.PORT || 3300),'0.0.0.0',()=>console.log('Athenes cloud pronto.'));
  process.on('SIGTERM',()=>server.close(()=>process.exit(0)));
}
