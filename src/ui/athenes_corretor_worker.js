// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Corretor ortográfico em segundo plano (Web Worker de módulo): Hunspell em WebAssembly com os dicionários pt-BR (VERO,
 * LibreOffice) e en-US (SCOWL). Os dicionários são baixados comprimidos só na 1ª vez e ficam guardados no Cache Storage
 * (funcionam sem internet). Mensagens: { id, tipo: 'verificar' | 'sugerir' | 'adicionar' | 'remover', ... } → { id, ok, ... }.
 */
import { loadModule } from '../vendor/hunspell_asm.js';

const CACHE = 'athenes-dic-v1';
const BASE = new URL('../assets/dicionarios/', import.meta.url);
const LINGUAS = ['pt', 'en'];
const ARQ = { pt: 'pt_BR', en: 'en_US' };

let fabrica = null;
const instancias = {}; // lingua -> Promise<hunspell>
const pessoais = new Set();

async function bytes(nome) {
  const url = new URL(nome, BASE).href;
  let res = null;
  try { res = await (await caches.open(CACHE)).match(url); } catch (_) {}
  if (!res) {
    res = await fetch(url);
    if (!res.ok) throw new Error(`dicionário ${nome}: ${res.status}`);
    try { await (await caches.open(CACHE)).put(url, res.clone()); } catch (_) {}
  }
  const fluxo = res.body.pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(fluxo).arrayBuffer());
}

function hunspell(lingua) {
  if (!instancias[lingua]) {
    instancias[lingua] = (async () => {
      fabrica ??= await loadModule();
      const [aff, dic] = await Promise.all([bytes(`${ARQ[lingua]}.aff.gz`), bytes(`${ARQ[lingua]}.dic.gz`)]);
      const h = fabrica.create(fabrica.mountBuffer(aff, `${lingua}.aff`), fabrica.mountBuffer(dic, `${lingua}.dic`));
      for (const p of pessoais) h.addWord(p);
      return h;
    })();
    instancias[lingua].catch(() => { delete instancias[lingua]; });
  }
  return instancias[lingua];
}

const todas = () => Promise.all(LINGUAS.map(hunspell));

/** Palavra certa em alguma das línguas? (texto acadêmico mistura português e inglês) */
async function certa(palavra) {
  const [pt, en] = await todas();
  return pt.spell(palavra) || en.spell(palavra);
}

self.onmessage = async ({ data }) => {
  const { id, tipo } = data || {};
  try {
    if (tipo === 'verificar') {
      const erradas = [];
      for (const p of data.palavras || []) if (!(await certa(p))) erradas.push(p);
      self.postMessage({ id, ok: true, erradas });
    } else if (tipo === 'sugerir') {
      const [pt, en] = await todas();
      const primeira = data.lingua === 'en' ? en : pt;
      const segunda = primeira === pt ? en : pt;
      const vistas = new Set();
      const sugestoes = [...primeira.suggest(data.palavra), ...segunda.suggest(data.palavra)]
        .filter(s => !vistas.has(s.toLowerCase()) && vistas.add(s.toLowerCase())).slice(0, 6);
      self.postMessage({ id, ok: true, sugestoes });
    } else if (tipo === 'lingua') {
      // qual língua tem mais palavras certas neste trecho (para ordenar as sugestões)
      const [pt, en] = await todas();
      let npt = 0, nen = 0;
      for (const p of data.palavras || []) { if (pt.spell(p)) npt++; if (en.spell(p)) nen++; }
      self.postMessage({ id, ok: true, lingua: nen > npt ? 'en' : 'pt' });
    } else if (tipo === 'adicionar' || tipo === 'remover') {
      for (const p of data.palavras || []) { if (tipo === 'adicionar') pessoais.add(p); else pessoais.delete(p); }
      const hs = await Promise.all(Object.values(instancias));
      for (const h of hs) for (const p of data.palavras || []) { if (tipo === 'adicionar') h.addWord(p); else h.removeWord(p); }
      self.postMessage({ id, ok: true });
    } else if (tipo === 'carregar') {
      await todas();
      self.postMessage({ id, ok: true });
    } else {
      self.postMessage({ id, ok: false, erro: 'tipo desconhecido' });
    }
  } catch (e) {
    self.postMessage({ id, ok: false, erro: String(e?.message || e) });
  }
};
