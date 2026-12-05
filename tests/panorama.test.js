// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calcularPanorama, eixosDoRegistro, termosDoEixo, mediana, palavrasChaveProprias,
  buscarPaisesOpenAlex, normalizarDoi, sugerirEixos, svgRegistrosPorAno, svgRegistrosPorEixo
} from '../src/core/athenes_panorama.js';

const reg = (id, { ano, titulo = '', kw = [], tags = [], resumo = '', venue = '', doi = '', pastas = ['p1'] } = {}) => ({
  id, label: titulo,
  fields: { year: ano ? String(ano) : '', title: titulo, keywords: kw, tags, venue, doi, folder: [] },
  meta: { folderIds: pastas, year: ano ? String(ano) : '' },
  text: { title: titulo, abstract: resumo }
});

const EIXOS = [
  { nome: 'acústica', termos: 'acoustic, reverberation' },
  { nome: 'otimização', termos: 'optimization, genetic algorithm' },
  { nome: 'decisão', termos: 'MCDA; decision' }
];

test('termos do eixo: separadores, acentos e nome como termo quando não há termos', () => {
  assert.deepEqual(termosDoEixo({ nome: 'x', termos: 'Acústica; reverb\nRT60, ' }), ['acustica', 'reverb', 'rt60']);
  assert.deepEqual(termosDoEixo({ nome: 'Decisão' }), ['decisao']);
  assert.deepEqual(termosDoEixo({}), []);
});

test('eixos tocados por início de palavra, sem acento e sem diferenciar caixa', () => {
  const r = reg('a', { titulo: 'Acoustical optimization of rooms', resumo: 'A multi-criteria DECISION approach' });
  assert.deepEqual(eixosDoRegistro(r, EIXOS), [0, 1, 2]);
  const r2 = reg('b', { titulo: 'Nonacoustic paper about walls' });
  assert.deepEqual(eixosDoRegistro(r2, EIXOS), []);
  const r3 = reg('c', { kw: ['Otimização'] });
  assert.deepEqual(eixosDoRegistro(r3, [{ nome: 'otimização' }]), [0]);
});

test('mediana', () => {
  assert.equal(mediana([2020, 2018, 2024]), 2020);
  assert.equal(mediana([2020, 2022]), 2021);
  assert.equal(mediana([]), null);
});

test('panorama: contagens, pertinentes, elite, exclusivos, recentes, ritmo e séries', () => {
  const registros = [
    reg('1', { ano: 2016, titulo: 'acoustic optimization', pastas: ['p1'] }),
    reg('2', { ano: 2018, titulo: 'acoustic decision optimization', pastas: ['p1', 'p1a'] }),
    reg('3', { ano: 2020, titulo: 'genetic algorithm only', pastas: ['p1', 'outra'] }),
    reg('4', { ano: 2025, titulo: 'reverberation and decision', pastas: ['p1'] }),
    reg('5', { ano: 2026, titulo: 'acoustic', pastas: ['p1'] }),
    reg('6', { ano: 2026, titulo: 'unrelated', pastas: ['p1'] }),
    reg('7', { titulo: 'sem ano acoustic optimization', pastas: ['p1'] })
  ];
  const p = calcularPanorama(registros, { eixos: EIXOS, idsSubarvore: new Set(['p1', 'p1a']), anoAtual: 2026 });
  assert.equal(p.total, 7);
  assert.equal(p.exclusivos, 6, 'só o registro 3 está também fora da subárvore');
  assert.equal(p.pertinentes, 4, 'registros 1, 2, 4 e 7 tocam 2+ eixos');
  assert.equal(p.pertinentesPct, 57);
  assert.equal(p.elite, 1, 'só o registro 2 toca 3 eixos');
  assert.equal(p.anoMediano, 2023, 'mediana de 2016, 2018, 2020, 2025, 2026, 2026 = 2022,5');
  assert.equal(p.recentesDesde, 2024);
  assert.equal(p.recentesPct, 43);
  assert.equal(p.semAno, 1);
  // base 2016–2023 (8 anos) com 3 registros; recentes 2024–2026 com 3 → (3/3)/(3/8) = 2,7
  assert.equal(p.ritmo, 2.7);
  assert.equal(p.porAno[0].ano, 2016);
  assert.equal(p.porAno.at(-1).ano, 2026);
  assert.equal(p.porAno.length, 11, 'anos sem registros aparecem zerados');
  assert.deepEqual(p.porAno.find(a => a.ano === 2026), { ano: 2026, pertinentes: 0, outros: 2 });
  assert.deepEqual(p.porEixo.map(e => [e.nome, e.n]), [['acústica', 5], ['otimização', 4], ['decisão', 2]]);
  assert.deepEqual(p.semEixo, { n: 1, pct: 14 });
});

test('panorama: janela de anos filtra tudo e sem eixos não há pertinentes', () => {
  const registros = [reg('1', { ano: 2010 }), reg('2', { ano: 2015 }), reg('3', { ano: 2020 }), reg('4', {})];
  const p = calcularPanorama(registros, { janela: { de: 2012, ate: 2026 }, anoAtual: 2026 });
  assert.equal(p.total, 2);
  assert.equal(p.foraDaJanela, 2);
  assert.equal(p.pertinentes, null);
  assert.equal(p.elite, null);
  assert.equal(p.exclusivos, null);
  assert.equal(p.porAno[0].ano, 2015);
});

test('palavras-chave próprias preferem termos característicos da pasta', () => {
  const pasta = [1, 2, 3, 4].map(i => reg(`p${i}`, { kw: ['transfer matrix method', 'building'] }));
  const resto = [1, 2, 3, 4, 5, 6, 7, 8].map(i => reg(`r${i}`, { kw: ['building'] }));
  const proprias = palavrasChaveProprias(pasta, [...pasta, ...resto]);
  assert.equal(proprias[0], 'transfer matrix method');
  assert.deepEqual(palavrasChaveProprias(pasta, pasta), ['building', 'transfer matrix method']);
});

test('frentes, periódicos e sugestão de eixos', () => {
  const registros = [
    reg('1', { tags: ['F2 Acústica'], venue: 'Applied Acoustics', kw: ['room'] }),
    reg('2', { tags: ['F2 Acústica', 'F4'], venue: 'Applied Acoustics', kw: ['room'] }),
    reg('3', { tags: ['F15'], venue: 'Buildings', kw: ['absorber'] })
  ];
  const p = calcularPanorama(registros, { campoFrentes: 'tags', anoAtual: 2026 });
  assert.deepEqual(p.frentes[0], { rotulo: 'F2 Acústica', n: 2, pct: 67 });
  assert.deepEqual(p.periodicos.map(v => [v.rotulo, v.n]), [['Applied Acoustics', 2], ['Buildings', 1]]);
  assert.deepEqual(sugerirEixos(registros, { limite: 1 }), [{ nome: 'F2 Acústica', termos: 'F2 Acústica' }]);
});

test('países e Brasil a partir do mapa de DOIs', () => {
  const registros = [
    reg('1', { doi: 'https://doi.org/10.1/A', titulo: 'acoustic optimization' }),
    reg('2', { doi: '10.1/b' }),
    reg('3', { doi: '10.1/c' }),
    reg('4', {})
  ];
  const mapa = new Map([
    ['10.1/a', { paises: ['BR', 'IT'], instituicoesBR: ['Univ Fortaleza'] }],
    ['10.1/b', { paises: ['CN'], instituicoesBR: [] }]
  ]);
  const p = calcularPanorama(registros, { eixos: EIXOS, paisesPorDoi: mapa, anoAtual: 2026 });
  assert.equal(p.paises.comDoi, 3);
  assert.equal(p.paises.comDados, 2);
  assert.deepEqual(p.paises.lista.map(x => x.codigo).sort(), ['BR', 'CN', 'IT']);
  assert.equal(p.paises.brasil.n, 1);
  assert.equal(p.paises.brasil.pct, 25);
  assert.equal(p.paises.brasil.pertinentes, 1);
  assert.deepEqual(p.paises.brasil.instituicoes, [{ rotulo: 'Univ Fortaleza', n: 1 }]);
});

test('OpenAlex: lotes, normalização de DOI, instituições brasileiras e DOIs não encontrados', async () => {
  const urls = [];
  const fetchImpl = async url => {
    urls.push(url);
    return {
      ok: true,
      json: async () => ({
        results: [{
          doi: 'https://doi.org/10.1/a',
          authorships: [
            { countries: ['BR'], institutions: [{ display_name: 'Univ Fortaleza', country_code: 'BR' }] },
            { countries: [], institutions: [{ display_name: 'Politecnico di Milano', country_code: 'IT' }] }
          ]
        }]
      })
    };
  };
  const mapa = await buscarPaisesOpenAlex(['10.1/A', 'https://doi.org/10.1/a', '10.1/b', 'lixo', '10.1/x|y'], { fetchImpl, lote: 50 });
  assert.equal(urls.length, 1);
  assert.match(urls[0], /^https:\/\/api\.openalex\.org\/works\?filter=doi:10\.1%2Fa\|10\.1%2Fb&/);
  assert.deepEqual(mapa.get('10.1/a'), { paises: ['BR', 'IT'], instituicoesBR: ['Univ Fortaleza'] });
  assert.deepEqual(mapa.get('10.1/b'), { paises: [], instituicoesBR: [], naoEncontrado: true });
  assert.equal(normalizarDoi('DOI: 10.5/X'), '10.5/x');
  await assert.rejects(buscarPaisesOpenAlex(['10.1/a'], { fetchImpl: async () => ({ ok: false, status: 429 }) }), /429/);
});

test('gráficos SVG: escapam texto e trazem as séries', () => {
  const svgAno = svgRegistrosPorAno([{ ano: 2025, pertinentes: 2, outros: 1 }, { ano: 2026, pertinentes: 0, outros: 3 }]);
  assert.match(svgAno, /^<svg /);
  assert.match(svgAno, /2025: 2 pertinentes/);
  assert.match(svgAno, /pertinentes \(2\+ eixos\)/);
  const svgEixo = svgRegistrosPorEixo([{ nome: '<script>', pct: 40, cor: '#123456' }], { pct: 5 });
  assert.ok(!svgEixo.includes('<script>'));
  assert.match(svgEixo, /nenhum eixo/);
  assert.match(svgEixo, /40%/);
});
