// Vykreslenie sekcií z dodatku ADR-0015 (22. 12. 2026): úvod na pozadí a typografický, mozaika a čiary, fakty, galéria,
// kvíz a rozvrh. Štruktúra a úrovne nadpisov, význam bez farby a bez JS, náhrada jazyka, útoky cez texty a súbory.
// Rendering of the added sections: structure, heading levels, meaning without colour or scripts, fallbacks and attacks.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { RenderError } from '../src/blocks/issues.ts';
import { renderPortalPage } from '../src/index.ts';
import type { PortalRenderContext } from '../src/index.ts';
import type { Language } from '../src/languages.ts';
import { textContent } from './support/html.ts';
import { text } from './support/kniznica.ts';
import { checkAnchors, checkDocument, count, kontext, pageOf, withClass } from './support/portal.ts';
import type { Tag } from './support/portal.ts';

type Json = Record<string, unknown>;
const sk = (value: string): Json => ({ sk: value });
const obrazok = (subor: string, extra: Json = {}): Json => ({ subor, sirka: 640, vyska: 480, alt: sk(`Opis ${subor}`), ...extra });
const UVOD: Json = { typ: 'uvod', variant: 'jednoduchy', nadpis: sk('Skúška') };
/** Každý súbor má vlastnú adresu, aby bolo vidno, ktorý sa použil. / A distinct address for every file id. */
const adresa = (id: string): string => `/o/${Buffer.from(id).toString('hex').padEnd(64, '0').slice(0, 64)}.webp`;
const SUBORY: Partial<PortalRenderContext> = { resolveFile: (id) => ({ src: adresa(id), sirka: 640, vyska: 480 }) };

function vykresli(sekcie: Json[], overrides: Partial<PortalRenderContext> = {}, jazyk: Language = 'sk'): { html: string; tags: Tag[] } {
  const stranka = sekcie[0]?.['typ'] === 'uvod' ? sekcie : [UVOD, ...sekcie];
  const html = renderPortalPage(pageOf({ schema: 1, sekcie: stranka }), kontext('skuska', jazyk, { ...SUBORY, ...overrides }));
  const tags = checkDocument(html);
  checkAnchors(tags);
  assert.equal(count(tags, 'h1'), 1);
  // Značky a atribúty (bez style, on*) stráži checkDocument(); tu ešte ciele odkazov. / Link targets on top of it.
  for (const tag of tags) assert.match(tag.attributes.get('href') ?? '/', /^(?:\/|#|https:\/\/|mailto:)/);
  return { html, tags };
}
const fails = (code: string, run: () => unknown): void => {
  assert.throws(run, (error: unknown) => error instanceof RenderError && error.code === code, code);
};

describe('uvod na-pozadi / background intro', () => {
  const uvod = (extra: Json = {}): Json => ({ typ: 'uvod', variant: 'na-pozadi', id: 'hore', nadpis: sk('Svetlo'), nadtitulok: sk('Ukážka'), obrazok: obrazok('mesto'), ...extra });

  it('puts the text on an opaque theme surface before the image, never on the image itself', () => {
    const { html, tags } = vykresli([uvod()]);
    assert.ok(html.includes('<section class="sekcia s-uvod scena" id="s-hore"><div class="uvod uvod-na-pozadi"><div class="scena-panel"><div class="uvod-text" data-povrch="plocha"><p class="nadtitulok">Ukážka</p><h1>Svetlo</h1></div></div><img class="uvod-obrazok"'));
    // Povrch je len na paneli – sekcia sama pozadie nemá. / Only the panel carries a surface.
    assert.equal(withClass(tags, 'scena')[0]?.attributes.has('data-povrch'), false);
    assert.match(html, /<img class="uvod-obrazok"[^>]* loading="eager"[^>]* fetchpriority="high">/, 'the image is the LCP candidate');
  });

  it('uses povrch for the panel and sirkaPozadia for the image, with a caption when given', () => {
    const { html } = vykresli([uvod({ povrch: 'kat-2', sirkaPozadia: 'cela', rozostup: 'maly', obrazok: obrazok('mesto', { popis: { sk: [text('Ilustrácia')] } }) })]);
    assert.ok(html.includes('<section class="sekcia s-uvod scena scena-cela rozostup-maly" id="s-hore">'));
    assert.ok(html.includes('<div class="uvod-text" data-povrch="kat-2">'));
    assert.match(html, /<figure class="uvod-obrazok-figura"><img class="uvod-obrazok"[^>]*><figcaption>Ilustrácia<\/figcaption><\/figure>/);
  });

  it('refuses a category surface the theme does not have', () => {
    fails('context.invalid', () => vykresli([uvod({ povrch: 'kat-5' })], { vzhlad: { hlavicka: 'stranka', lista: null, pata: 'tmavy', kategorie: 2 } }));
  });
});

describe('uvod typograficky / typographic intro', () => {
  it('has no image and marks only long titles for a smaller size', () => {
    const kratky = vykresli([{ typ: 'uvod', variant: 'typograficky', nadpis: sk('Svetlo a tma'), perex: { sk: [text('Perex')] }, tlacidla: [{ odkaz: 'mailto:a@b.example', text: sk('Píšte') }] }]);
    assert.ok(kratky.html.includes('<div class="uvod uvod-typograficky"><div class="uvod-text"><h1>Svetlo a\u00A0tma</h1><p class="perex">Perex</p><div class="tlacidla">'));
    assert.equal(count(kratky.tags, 'img'), 0);
    assert.ok(vykresli([{ typ: 'uvod', variant: 'typograficky', nadpis: sk('Slovo '.repeat(7).trim()) }]).html.includes('<div class="uvod uvod-typograficky dlhy-nadpis">'));
    // Strážca N1: dlhé slovo pretieklo na mobile; triedu dostane slovo nad 8 znakov, spojovník a medzera ho delia.
    const trieda = (nadpis: string): string => /<div class="uvod (uvod-typograficky[^"]*)">/.exec(vykresli([{ typ: 'uvod', variant: 'typograficky', nadpis: sk(nadpis) }]).html)?.[1] ?? '';
    assert.equal(trieda('Vydavateľstvo'), 'uvod-typograficky dlhe-slovo');
    assert.equal(trieda('Najobľúbenejšie knihy'), 'uvod-typograficky dlhe-slovo');
    assert.equal(trieda('Kniha-kniha a rukopisy'), 'uvod-typograficky dlhe-slovo', 'a tied preposition belongs to the word');
    assert.equal(trieda('Knižnica – svet'), 'uvod-typograficky');
    assert.equal(trieda('Najpozoruhodnejšie medzinárodné podujatie'), 'uvod-typograficky dlhy-nadpis dlhe-slovo');
    // Dĺžka sa berie z textu, ktorý sa naozaj zobrazí. / The length of the text actually shown decides.
    const preklad = { typ: 'uvod', variant: 'typograficky', nadpis: { sk: 'Slovo '.repeat(7).trim(), en: 'Light' } };
    assert.ok(vykresli([preklad], {}, 'en').html.includes('<div class="uvod uvod-typograficky">'));
  });
});

describe('mriezka: mozaika a čiary / mosaic and ruled cells', () => {
  it('adds only classes; the order of cards stays as written', () => {
    const polozky = ['A', 'B', 'C', 'D', 'E'].map((nazov) => ({ nazov: sk(nazov) }));
    const { html, tags } = vykresli([{ typ: 'mriezka', karta: 'obraz-hore', rozvrhnutie: 'mozaika', medzery: 'ciary', polozky }]);
    assert.ok(html.includes('<ul class="mriezka mriezka-obraz-hore rozvrhnutie-mozaika medzery-ciary">'));
    assert.equal(withClass(tags, 'karta').length, 5);
    assert.deepEqual([...html.matchAll(/<h2 class="karta-nazov">(.)<\/h2>/g)].map(([, nazov]) => nazov), ['A', 'B', 'C', 'D', 'E']);
    const bez = vykresli([{ typ: 'mriezka', karta: 'obraz-hore', medzery: 'normalne', polozky }]).html;
    assert.ok(bez.includes('<ul class="mriezka mriezka-obraz-hore rozvrhnutie-rovnomerne">'), 'explicit default changes nothing');
  });
});

describe('fakty / facts', () => {
  const polozky = [{ hodnota: sk('120'), nazov: sk('lampášov'), popis: { sk: [text('Každá trieda jeden.')] } }, { hodnota: sk('4. st. pred n. l.'), nazov: sk('prvé lampy') }];

  it('numbers are an unordered list of paragraphs, longer values get a smaller size', () => {
    const { html, tags } = vykresli([{ typ: 'fakty', variant: 'cisla', nadpis: sk('Čísla'), polozky }]);
    assert.ok(html.includes('<ul class="fakty fakty-cisla"><li class="fakt"><p class="fakt-hodnota">120</p><p class="fakt-nazov">lampášov</p><p class="fakt-popis">Každá trieda jeden.</p></li><li class="fakt"><p class="fakt-hodnota dlha najdlhsia">'));
    assert.equal(count(tags, 'h3'), 0, 'labels of numbers are no headings');
    // Strážca N2: stupeň podľa dĺžky, aby hodnota nevošla do susedného stĺpca. / The size step keeps a value in its column.
    const trieda = (variant: string, hodnota: string): string => /<p class="(fakt-hodnota[^"]*)">/.exec(vykresli([{ typ: 'fakty', variant, polozky: [{ hodnota: sk(hodnota), nazov: sk('x') }, { hodnota: sk('1'), nazov: sk('y') }] }]).html)?.[1] ?? '';
    for (const [hodnota, ocakavana] of [['10\u00A0000', ''], ['999999', ''], ['120\u00A0000', ' dlha'], ['1848/1849', ' dlha'], ['2\u00A0500\u00A0000', ' dlha'], ['10\u00A0000\u00A0000\u00A0€', ' dlha najdlhsia']] as const) {
      assert.equal(trieda('cisla', hodnota), `fakt-hodnota${ocakavana}`, hodnota);
    }
    assert.equal(trieda('casova-os', 'September'), 'fakt-hodnota', 'the timeline keeps its size for month names');
  });

  it('a timeline is an ordered list whose events are headings below the section heading', () => {
    const { html } = vykresli([{ typ: 'fakty', variant: 'casova-os', nadpis: sk('Os'), polozky }]);
    assert.ok(html.includes('<ol class="fakty fakty-os"><li class="fakt"><p class="fakt-hodnota">120</p><h3 class="fakt-nazov">lampášov</h3>'));
    assert.ok(vykresli([{ typ: 'fakty', variant: 'casova-os', polozky }]).html.includes('<h2 class="fakt-nazov">lampášov</h2>'), 'h2 without a section heading');
  });
});

describe('galeria / gallery', () => {
  it('links the larger file with a plain link named by alt and shows caption and author', () => {
    const { html, tags } = vykresli([{ typ: 'galeria', polozky: [
      { obrazok: obrazok('lampa', { popis: { sk: [text('Lampa z čitárne')] } }), autor: sk('[Autor]'), vacsi: 'lampa-velka' },
      { obrazok: obrazok('slnko') },
      { obrazok: { subor: 'ozdoba', sirka: 4, vyska: 3, decorative: true }, autor: sk('[Autor 2]') },
    ] }]);
    assert.ok(html.includes(`<ul class="galeria"><li class="galeria-polozka"><figure class="galeria-figura"><a class="galeria-odkaz" href="${adresa('lampa-velka')}"><img class="galeria-obraz" src="${adresa('lampa')}" alt="Opis lampa" width="640" height="480"`));
    assert.ok(html.includes('<span class="vizualne-skryte"> – Zobraziť väčší obrázok</span><span class="ikona i-sipka galeria-znak" aria-hidden="true"></span></a><figcaption><span class="galeria-popis">Lampa z\u00A0čitárne</span><span class="galeria-autor">Autor: [Autor]</span></figcaption></figure></li>'));
    assert.equal(withClass(tags, 'galeria-odkaz').length, 1, 'no link without a larger file');
    assert.ok(html.includes(`<figure class="galeria-figura"><img class="galeria-obraz" src="${adresa('slnko')}" alt="Opis slnko"`));
    assert.ok(html.includes(`src="${adresa('ozdoba')}" alt=""`));
    assert.equal(html.split('<figcaption>').length - 1, 2, 'no empty captions');
  });

  it('marks fallback texts with their language and keeps interface texts in the page language', () => {
    const { html } = vykresli([{ typ: 'galeria', polozky: [{ obrazok: obrazok('lampa'), autor: sk('[Autor]'), vacsi: 'velka' }] }], {}, 'en');
    assert.match(html, /alt="Opis lampa"[^>]* lang="sk">/);
    assert.ok(html.includes('<span class="vizualne-skryte"> – View larger image</span>'));
    assert.ok(html.includes('<span class="galeria-autor">Author: <span lang="sk">[Autor]</span></span>'));
  });

  it('stops when the larger file is not public or its address is unsafe (IDOR, XSS)', () => {
    const sekcia = { typ: 'galeria', polozky: [{ obrazok: obrazok('lampa'), vacsi: 'cudzi-subor' }] };
    const len = (src: () => string): Partial<PortalRenderContext> => ({ resolveFile: (id) => ({ src: id === 'cudzi-subor' ? src() : adresa(id), sirka: 1, vyska: 1 }) });
    fails('image.resolverFailed', () => vykresli([sekcia], len(() => { throw new Error('not public'); })));
    for (const src of ['javascript:alert(1)', 'data:text/html,x', '//evil.example/x.png', 'http://evil.example/x.png', '#x', '/o/"onclick="x']) {
      fails('image.sourceInvalid', () => vykresli([sekcia], len(() => src)));
    }
    assert.ok(vykresli([sekcia], len(() => 'https://subory.example/v.png')).html.includes('<a class="galeria-odkaz" href="https://subory.example/v.png" rel="external noopener noreferrer">'));
  });
});

describe('kviz / quiz', () => {
  const otazky = [
    { otazka: sk('Čo vznikne?'), moznosti: [sk('Tma'), { sk: 'Biele svetlo', en: 'White light' }], spravna: 1, vysvetlenie: { sk: [text('Svetlá sa sčítavajú.')] } },
    { otazka: sk('Čo treba?'), moznosti: ['A', 'B', 'C', 'D', 'E', 'F'].map((p) => sk(`Možnosť ${p}`)), spravna: 5 },
  ];

  it('hides the answer in <details> and names the correct option in words and by letter', () => {
    const { html, tags } = vykresli([{ typ: 'kviz', nadpis: sk('Kvíz'), otazky }]);
    assert.ok(html.includes('<ol class="kviz"><li class="otazka"><span class="cislo" aria-hidden="true">1</span><div class="otazka-telo"><h3 class="otazka-nazov">Čo vznikne?</h3><ul class="moznosti"><li class="moznost"><span class="pismeno">A</span> <span>Tma</span></li><li class="moznost"><span class="pismeno">B</span> <span>Biele svetlo</span></li></ul>'));
    assert.ok(html.includes('<details class="odpoved"><summary>Ukázať odpoveď<span class="vizualne-skryte"> – otázka 1</span></summary><div class="odpoved-telo" data-povrch="akcent-plocha"><p class="spravna">Správna odpoveď: <strong>B – Biele svetlo</strong></p><p class="vysvetlenie">Svetlá sa sčítavajú.</p></div></details>'));
    assert.ok(html.includes('<strong>F – Možnosť F</strong>'));
    const odpovede = tags.filter((tag) => tag.name === 'details' && tag.attributes.get('class') === 'odpoved');
    assert.equal(odpovede.length, 2);
    assert.ok(odpovede.every((tag) => !tag.attributes.has('open')), 'closed by default');
    assert.equal(tags.some((tag) => ['form', 'input', 'button', 'label'].includes(tag.name)), false);
  });

  it('does not mark the correct option outside the answer', () => {
    const { html } = vykresli([{ typ: 'kviz', otazky }]);
    for (const zoznam of html.matchAll(/<ul class="moznosti">(.*?)<\/ul>/g)) {
      const triedy = [...(zoznam[1] ?? '').matchAll(/<li class="([^"]*)">/g)].map(([, trieda]) => trieda);
      assert.deepEqual([...new Set(triedy)], ['moznost'], 'every option looks the same');
    }
  });

  it('translates the interface and marks fallback texts', () => {
    const { html } = vykresli([{ typ: 'kviz', otazky }], {}, 'en');
    assert.ok(html.includes('<summary>Show answer<span class="vizualne-skryte"> – question 2</span></summary>'));
    assert.ok(html.includes('Correct answer: <strong>B – White light</strong>'));
    assert.ok(html.includes('Correct answer: <strong>F – <span lang="sk">Možnosť F</span></strong>'));
    assert.ok(vykresli([{ typ: 'kviz', otazky }], {}, 'cs').html.includes('Správná odpověď: '));
  });
});

describe('tabulka rozvrh / timetable', () => {
  const rozvrh = (extra: Json = {}): Json => ({
    typ: 'tabulka', variant: 'rozvrh', nadpis: sk('Rozvrh'), popis: sk('Rozvrh triedy'), hlavicky: [sk('Pondelok'), { sk: 'Utorok', en: 'Tuesday' }],
    riadky: [{ nazov: sk('1. hodina'), cas: sk('8.00 – 8.45'), bunky: [{ nazov: sk('Dejepis'), poznamka: sk('Učebňa 5'), kategoria: 3 }, null] }, { nazov: sk('2. hodina'), bunky: [{ nazov: sk('Fyzika') }, null] }],
    ...extra,
  });

  it('is a real table with column and row headers in a named scrollable region', () => {
    const { html, tags } = vykresli([rozvrh()]);
    assert.ok(html.includes('<div class="tabulka-obal" role="region" aria-labelledby="n-1" tabindex="0"><table class="tabulka rozvrh stlpcov-2"><caption id="n-1"><span class="rozvrh-popis">Rozvrh triedy</span></caption><thead><tr><td></td><th scope="col">Pondelok</th><th scope="col">Utorok</th></tr></thead>'));
    assert.ok(html.includes('<tr><th scope="row"><span class="rozvrh-riadok">1. hodina</span> <span class="rozvrh-cas">8.00 – 8.45</span></th><td><div class="rozvrh-bunka" data-povrch="kat-3"><span class="rozvrh-nazov">Dejepis</span> <span class="rozvrh-poznamka">Učebňa 5</span></div></td>'));
    assert.ok(html.includes('<td><span class="volno" aria-hidden="true">–</span><span class="vizualne-skryte">voľno</span></td>'), 'a free slot is said in words');
    assert.ok(html.includes('<div class="rozvrh-bunka" data-povrch="tlmeny"><span class="rozvrh-nazov">Fyzika</span></div>'));
    const hlavicky = tags.filter((tag) => tag.name === 'th');
    assert.deepEqual(hlavicky.map((tag) => tag.attributes.get('scope')), ['col', 'col', 'row', 'row'], 'every header has a scope');
  });

  it('never asks for query results and refuses categories the theme does not have', () => {
    const { html } = vykresli([rozvrh()], { dotaz: () => { throw new Error('no query'); } }, 'en');
    assert.ok(html.includes('<th scope="col" lang="sk">Pondelok</th><th scope="col">Tuesday</th>'));
    assert.ok(html.includes('<span class="vizualne-skryte">free</span>'));
    fails('context.invalid', () => vykresli([rozvrh()], { vzhlad: { hlavicka: 'stranka', lista: null, pata: 'tmavy', kategorie: 2 } }));
  });
});

describe('útoky cez texty / hostile texts', () => {
  it('escapes every text of the added sections', () => {
    const zly = '"><img src=x onerror=alert(1)>\'&<b>';
    const kratky = '"><b x=\'1\'>&';
    const obsah = { sk: [text(zly)] };
    const { html, tags } = vykresli([
      { typ: 'uvod', variant: 'na-pozadi', nadpis: sk(zly), nadtitulok: sk(zly), perex: obsah, obrazok: obrazok('a', { alt: sk(zly), popis: obsah }) },
      { typ: 'fakty', variant: 'casova-os', polozky: [{ hodnota: sk(kratky), nazov: sk(zly), popis: obsah }, { hodnota: sk(kratky), nazov: sk(zly) }] },
      { typ: 'galeria', polozky: [{ obrazok: obrazok('a', { alt: sk(zly), popis: obsah }), autor: sk(zly), vacsi: 'b' }] },
      { typ: 'kviz', otazky: [{ otazka: sk(zly), moznosti: [sk(zly), sk(kratky)], spravna: 0, vysvetlenie: obsah }] },
      { typ: 'tabulka', variant: 'rozvrh', popis: sk(zly), hlavicky: [sk(zly)], riadky: [{ nazov: sk(zly), cas: sk(zly), bunky: [{ nazov: sk(zly), poznamka: sk(zly) }] }] },
    ]);
    // checkDocument() už overil escapovanie a zoznam značiek; navyše: text je celý a obrázky len naše. / Nothing got out.
    assert.equal(count(tags, 'b'), 0);
    assert.deepEqual([...new Set(tags.filter((tag) => tag.name === 'img').map((tag) => tag.attributes.get('src')))], [adresa('a')]);
    assert.ok(textContent(html.slice(html.indexOf('<main'), html.indexOf('</main>'))).split(zly).length - 1 >= 15);
  });
});
