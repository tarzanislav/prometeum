// Vykreslenie „Dnes v Prometeu“ (ADR-0019, body 5, 6, 8 a 9): sekcie `dnes` a `pas-dnes`, deň v lište, slovné tvary
// v sk, cs a en, popis obrázka, uvedenie prekladov, prázdne bloky, 29. 2., pred Kr., XSS a skryté znaky vo všetkých
// poliach, determinizmus. Každá stránka prejde bránou tlače aj nezávislou kontrolou. Všetky dáta sú vymyslené.
// Rendering of the daily content on made-up data; every page passes the print gate and the independent checker.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FORBIDDEN_TEXT } from '../src/blocks/unicode.ts';
import { iso, jdn, zJdn } from '../src/dnes/kalendar.ts';
import type { DatumUdalosti, DnesData } from '../src/dnes/model.ts';
import { parseDnes } from '../src/dnes/parse.ts';
import { vyberDna } from '../src/dnes/vyber.ts';
import { LANGUAGES } from '../src/languages.ts';
import type { Language } from '../src/languages.ts';
import { castiDna, datumText, denZo, inyDen, jednaBodka, poradove, rokText, strojovyDatum } from '../src/portal/dnes-texty.ts';
import { renderPortalNotFound, renderPortalPage } from '../src/portal/kontext.ts';
import type { PortalRenderContext } from '../src/portal/kontext.ts';
import { DAILY_SOURCES } from '../src/stranky/model.ts';
import type { DailySource } from '../src/stranky/model.ts';
import { checkHtml } from '../src/tlac/brana.ts';
import type { Manifest } from '../src/tlac/manifest.ts';
import {
  anekdota, citat, data, datum, dielo, ludovy, meniny, nahodneZaznamy, nahodnyRozpis, obrazok, obsah, osoba, otazka, pranostika, prekladInfo, preklad, prislovie, rada, text, udalost, zamiesaj,
} from './support/dnes.ts';
import type { Json } from './support/dnes.ts';
import { textContent } from './support/html.ts';
import { ASSET_CSS, ASSET_PISMO, checkAnchors, checkDocument, kontext, pageOf, withClass } from './support/portal.ts';
import { Random } from './support/random.ts';

const D = '2026-12-22';
const VZHLAD = { hlavicka: 'stranka', lista: 'tlmeny', den: true, pata: 'tmavy', kategorie: 6 } as const;
const OBRAZOK = { src: `/o/${'cd'.repeat(32)}.webp`, sirka: 800, vyska: 600 };
const NBSP = '\u00A0';

const dnesDen = { typ: 'den', mesiac: 12, den: 22, kalendar: 'gregoriansky' };
const stranka = (sekcie: Json[]): ReturnType<typeof pageOf> => pageOf({ schema: 1, sekcie: [{ typ: 'uvod', variant: 'jednoduchy', nadpis: { sk: 'Skúška' } }, ...sekcie] });
const sekcia = (zdroje: readonly DailySource[], zmena: Json = {}): Json => ({ typ: 'dnes', zdroje: [...zdroje], ...zmena });

/** Dáta s položkou v každom zdroji pre 22. 12. / Data with an item in every source for 22 December. */
function vsetko(): Json[] {
  return [
    dielo(),
    obrazok('img'),
    osoba('o1', { kategorie: ['literatura', 'jazyk'], slovensko: 'slovenska', vaha: 3, obrazok: 'img', popis: [text('sk', obsah('Popis osoby.')), preklad('cs', obsah('Popis osoby cs.')), preklad('en', obsah('About the person.'))], narodenie: { datum: datum(1826, 12, 22), denVyrocia: { mesiac: 12, den: 22 } }, umrtie: { datum: datum(1895, 5, 1), denVyrocia: { mesiac: 5, den: 1 } } }),
    udalost('u1', { datum: datum(1893, 12, 22), denVyrocia: { mesiac: 12, den: 22 }, druh: 'dielo' }),
    osoba('o2', { obrazok: 'img', narodenie: { datum: datum(1950, 12, 24), denVyrocia: { mesiac: 12, den: 24 } } }),
    meniny('m1', 12, 22, ['Adela', 'Eva']),
    meniny('m2', 12, 22, ['Šimon'], { kalendar: 'cs' }),
    { id: 'p1', typ: 'pamatny-den', stav: 'publikovane', krajina: 'medzinarodny', vazba: dnesDen, nazov: [text('sk', 'Deň skúšok'), preklad('cs', 'Den zkoušek'), preklad('en', 'Day of Tests')] },
    pranostika('pr1', [dnesDen]),
    prislovie('pv1'),
    rada('r1'),
    citat('c1', { rok: 1649 }),
    otazka('q1'),
    anekdota('a1'),
  ];
}

function moznosti(zaznamy: Json[] | DnesData, jazyk: Language = 'sk', den = D, zmena: Partial<PortalRenderContext> = {}): PortalRenderContext {
  const vstup = Array.isArray(zaznamy) ? data(zaznamy) : (zaznamy as DnesData);
  return kontext('dnes', jazyk, { datum: den, denne: vyberDna(den, jazyk, vstup), suborDna: () => OBRAZOK, vzhlad: VZHLAD, ...zmena });
}

/**
 * Manifest, ktorý pozná stránky odkazované zo základného variantu – aby brána overila aj denný obsah. Bez značky dňa je
 * stránka základná, inak musí niesť deň `den` (rovnako rozhoduje tlač). / Without a day mark the page is a base page.
 */
function overBranou(html: string, page: ReturnType<typeof pageOf>, jazyk: Language, den: string): void {
  const polozka = (typ: string): unknown => ({ typ, hash: 'ab'.repeat(32), velkost: 1 });
  const subory: Record<string, unknown> = { [`/o/${'ab'.repeat(32)}.css`]: polozka('css'), [OBRAZOK.src]: { typ: 'webp', hash: 'cd'.repeat(32), velkost: 1 }, '/dnes/': polozka('html') };
  for (const j of LANGUAGES) for (const [, cesta = ''] of renderPortalPage(page, kontext('dnes', j)).matchAll(/href="(?:https:\/\/kniznica\.prometeum\.app)?(\/(?!o\/|assets\/|favicon)[^"#]*)/g)) subory[cesta] = polozka('html');
  const manifest = { portal: 'kniznica', domena: 'prometeum.app', jazyky: LANGUAGES, predvolenyJazyk: 'sk', subory } as unknown as Manifest;
  assert.deepEqual(checkHtml(html, { manifest, jazyk, nenajdene: false, assets: new Set([ASSET_CSS, ASSET_PISMO]), ...(html.includes('class="den-variantu"') && { den }) }), []);
  checkAnchors(checkDocument(html));
}

function vykresli(zaznamy: Json[] | DnesData, sekcie: Json[] = [sekcia(DAILY_SOURCES)], jazyk: Language = 'sk', den = D, zmena: Partial<PortalRenderContext> = {}): string {
  const page = stranka(sekcie);
  const html = renderPortalPage(page, moznosti(zaznamy, jazyk, den, zmena));
  overBranou(html, page, jazyk, den);
  return html;
}

const hlavna = (html: string): string => html.slice(html.indexOf('<main'), html.indexOf('</main>'));
const texty = (html: string, trieda: string): string[] => [...html.matchAll(new RegExp(`<(p|span|strong|figcaption)(?: class="${trieda}")(?: lang="[a-z]+")?>(.*?)</\\1>`, 'g'))].map(([, , vnutro = '']) => textContent(vnutro));
const zlyha = (code: string, beh: () => unknown): void => {
  assert.throws(beh, (error: unknown) => (error as { code?: string }).code === code, code);
};

describe('denné údaje v kontexte / daily data in the context', () => {
  const page = stranka([sekcia(['meniny'], { id: 'dnes' })]);

  it('accepts only vyberDna() output for the very day and language of the page', () => {
    const k = moznosti(vsetko());
    assert.match(renderPortalPage(page, k), /Adela a\u00A0Eva/);
    const { denne } = k;
    assert.ok(denne);
    for (const zle of [{ ...denne }, JSON.parse(JSON.stringify(denne)), Object.create(denne), {}, 'dnes', []]) zlyha('context.invalid', () => renderPortalPage(page, { ...k, denne: zle }));
    zlyha('context.invalid', () => renderPortalPage(page, { ...k, datum: '2026-12-23' }));
    zlyha('context.invalid', () => renderPortalPage(page, { ...moznosti(vsetko(), 'cs'), denne }));
  });

  it('never renders a 404 with daily data', () => {
    zlyha('context.invalid', () => renderPortalNotFound('sk', moznosti(vsetko())));
    assert.match(renderPortalNotFound('sk', kontext('dnes', 'sk', { vzhlad: VZHLAD, odkazDnes: '/dnes/' })), /<a href="\/dnes\/">Dnes v\u00A0Prometeu<\/a>/);
  });

  it('keeps the base variant byte for byte the same except for the link in the bar', () => {
    const zaklad = renderPortalPage(page, kontext('dnes'));
    assert.equal(renderPortalPage(page, kontext('dnes', 'sk', { vzhlad: VZHLAD })), zaklad);
    assert.equal(renderPortalPage(page, kontext('dnes', 'sk', { vzhlad: VZHLAD, odkazDnes: null })), zaklad);
    assert.equal(renderPortalPage(page, kontext('dnes', 'sk', { odkazDnes: '/dnes/' })), zaklad, 'lista.den is off');
    const sOdkazom = renderPortalPage(page, kontext('dnes', 'sk', { vzhlad: VZHLAD, odkazDnes: '/dnes/#s-dnes' }));
    const odkaz = '<p class="lista-den"><a href="/dnes/#s-dnes" aria-current="page">Dnes v\u00A0Prometeu</a></p>';
    assert.equal(sOdkazom.replace(odkaz, ''), zaklad);
    assert.ok(sOdkazom.includes(`<div class="obal lista-obsah">${odkaz}<nav class="jazyky"`));
    assert.ok(zaklad.includes('<div id="s-dnes"></div>\n'), 'the anchor stays');
    assert.doesNotMatch(zaklad, /den-variantu|Dnes v/);
  });
});

describe('lista.den', () => {
  const page = stranka([]);
  const lista = (html: string): string => /<p class="lista-den">(.*?)<\/p>/.exec(html)?.[1] ?? '';

  it('shows the date and name days of the variant in every language', () => {
    const v = (jazyk: Language): string => lista(renderPortalPage(page, moznosti(vsetko(), jazyk)));
    assert.equal(v('sk'), `<time class="den-variantu" datetime="2026-12-22">utorok 22.${NBSP}decembra 2026</time> · <span class="lista-meniny">meniny majú Adela a${NBSP}Eva</span>`);
    assert.equal(v('cs'), `<time class="den-variantu" datetime="2026-12-22">úterý 22.${NBSP}prosince 2026</time> · <span class="lista-meniny">svátek má Šimon</span>`);
    assert.equal(v('en'), '<time class="den-variantu" datetime="2026-12-22">Tuesday 22 December 2026</time> · <span class="lista-meniny">Slovak name days: Adela and Eva</span>');
  });

  it('shows the holiday of a day without a name, or only the date', () => {
    assert.match(lista(renderPortalPage(page, moznosti([meniny('m', 12, 22, [], { sviatok: [text('sk', 'Skúšobný sviatok')] })]))), /<\/time> · <span class="lista-meniny">Skúšobný sviatok<\/span>$/);
    assert.match(lista(renderPortalPage(page, moznosti([meniny('m', 12, 23, ['Iné'])]))), /2026<\/time>$/);
  });

  it('writes nothing without a bar', () => {
    assert.doesNotMatch(renderPortalPage(page, moznosti(vsetko(), 'sk', D, { vzhlad: { ...VZHLAD, lista: null } })), /lista-den|den-variantu/);
  });
});

describe('sekcia dnes / the daily section', () => {
  it('renders all nine sources in the order of the author, the leading name days on the calendar leaf', () => {
    const poradie: DailySource[] = ['meniny', 'pamatny-den', 'vyrocie-dna', 'anekdota-tyzdna', 'pranostika-dna', 'citat-dna', 'rada-dna', 'otazka-dna', 'prislovie-dna'];
    const html = hlavna(vykresli(vsetko(), [sekcia(poradie, { id: 'dnes', nadpis: { sk: 'Dnes' } })]));
    assert.deepEqual([...html.matchAll(/class="dnes-blok dnes-blok-([a-z-]+)"/g)].map(([, zdroj]) => zdroj), poradie);
    assert.ok(html.includes(`<div class="dnes-listok" data-povrch="plocha"><p class="dnes-den"><time class="den-variantu" datetime="2026-12-22"><span class="dnes-tyzdenny">utorok</span> <span class="dnes-cislo">22.</span> <span class="dnes-mesiac">decembra 2026</span></time></p><div class="dnes-blok dnes-blok-meniny"><h3 class="dnes-nadpis">Meniny</h3>`));
    assert.ok(html.indexOf('dnes-blok-pamatny-den') < html.indexOf('class="dnes-bloky"') && html.indexOf('class="dnes-bloky"') < html.indexOf('dnes-blok-vyrocie-dna'));
    assert.deepEqual([...html.matchAll(/<h3 class="dnes-nadpis">(.*?)<\/h3>/g)].map(([, nadpis]) => nadpis), ['Meniny', 'Významný deň', 'Výročia', 'Anekdota týždňa', 'Pranostika', 'Citát dňa', 'Jazyková rada dňa', 'Otázka dňa', 'Príslovie dňa']);
    // Meniny až za iným zdrojom ostanú na svojom mieste. / Name days after another source keep their place.
    const inak = hlavna(vykresli(vsetko(), [sekcia(['vyrocie-dna', 'meniny'])]));
    assert.ok(inak.indexOf('class="dnes-bloky"') < inak.indexOf('dnes-blok-vyrocie-dna') && inak.indexOf('dnes-blok-vyrocie-dna') < inak.indexOf('dnes-blok-meniny'));
    assert.ok(inak.includes('<h2 class="dnes-nadpis">Výročia</h2>'), 'blocks are h2 without a section heading');
  });

  it('writes the person line in every language: number, kind, name, years, fields', () => {
    const riadok = (jazyk: Language): string => {
      const html = hlavna(vykresli(vsetko(), [sekcia(['vyrocie-dna'])], jazyk));
      return html.slice(html.indexOf('<p class="dnes-kolke">'), html.indexOf('</li>'));
    };
    const osobaV = (kolke: string, meno: string, oblast: string, popis: string): string =>
      `<p class="dnes-kolke">${kolke}</p><p class="dnes-meno"><strong>${meno}</strong> <span class="dnes-roky"><time datetime="1826-12-22">1826</time> – <time datetime="1895-05-01">1895</time></span></p><p class="dnes-oblast">${oblast}</p><p class="dnes-popis">${popis}</p>`;
    assert.equal(riadok('sk'), osobaV('<span class="dnes-n">200.</span> výročie narodenia', 'Osoba o1', 'literatúra · jazyk', 'Popis osoby.'));
    assert.equal(riadok('cs'), osobaV('<span class="dnes-n">200.</span> výročí narození', 'Osoba o1', 'literatura · jazyk', 'Popis osoby cs.'));
    assert.equal(riadok('en'), osobaV('<span class="dnes-n">200th</span> anniversary of birth', 'Person o1', 'literature · language', 'About the person.'));
  });

  it('marks round anniversaries, shows the image only with the first one and dates the fill-in items', () => {
    const html = hlavna(vykresli(vsetko(), [sekcia(['vyrocie-dna'])]));
    assert.deepEqual([...html.matchAll(/<li class="(dnes-vyrocie[^"]*)">/g)].map(([, trieda]) => trieda), ['dnes-vyrocie dnes-okruhle dnes-s-obrazom', 'dnes-vyrocie', 'dnes-vyrocie']);
    assert.equal(html.split('<img ').length - 1, 1);
    assert.deepEqual(texty(html, 'dnes-kedy'), [`24.${NBSP}decembra (o${NBSP}2${NBSP}dni)`]);
    assert.ok(html.includes('<time datetime="2026-12-24">24.'), 'only the day of the variant carries den-variantu');
    assert.deepEqual(texty(html, 'dnes-roky').slice(1), ['1893', 'nar. 1950']);
    assert.deepEqual(texty(html, 'dnes-kolke'), ['200. výročie narodenia', '133. výročie diela', '76. výročie narodenia']);
  });

  it('leaves out empty sources; an empty section keeps only its anchor', () => {
    const vsetky = vsetko();
    const bez = (...typy: string[]): Json[] => vsetky.filter((z) => !typy.includes(z['typ'] as string));
    const pripady: [DailySource, string[]][] = [
      ['meniny', ['meniny']], ['pamatny-den', ['pamatny-den']], ['vyrocie-dna', ['osoba', 'udalost']], ['pranostika-dna', ['pranostika']], ['prislovie-dna', ['prislovie']],
      ['rada-dna', ['rada']], ['citat-dna', ['citat']], ['otazka-dna', ['otazka']], ['anekdota-tyzdna', ['anekdota']],
    ];
    for (const [zdroj, typy] of pripady) {
      const html = hlavna(vykresli(bez(...typy)));
      assert.doesNotMatch(html, new RegExp(`dnes-blok-${zdroj}`), zdroj);
      assert.equal(html.split('class="dnes-blok ').length - 1, 8, zdroj);
      const prazdna = hlavna(vykresli(bez(...typy), [sekcia([zdroj], { id: 'kotva', nadpis: { sk: 'Nadpis sekcie' } }), { typ: 'pas-dnes', zdroje: [zdroj], nadpis: { sk: 'Pás' } }]));
      assert.ok(prazdna.includes('<div id="s-kotva"></div>'), zdroj);
      assert.doesNotMatch(prazdna, /Nadpis sekcie|Pás|class="dnes/, zdroj);
    }
    assert.doesNotMatch(hlavna(vykresli([])), /class="dnes/);
  });

  it('works inside a group and with a frame of the theme', () => {
    const html = vykresli(vsetko(), [sekcia(['meniny'], { skupina: 'g', povrch: 'tlmeny' }), sekcia(['citat-dna'], { skupina: 'g', id: 'c' }), sekcia(['prislovie-dna'], { povrch: 'tmavy', sirkaPozadia: 'cela' })]);
    assert.ok(html.includes('<section class="sekcia s-dnes" id="s-c"><div class="dnes">'));
    assert.ok(html.includes('<section class="sekcia s-dnes pas" data-povrch="tmavy">'));
  });
});

describe('pas-dnes / the daily strip', () => {
  it('shows the date and only the first item of every source, never an image', () => {
    const html = hlavna(vykresli(vsetko(), [{ typ: 'pas-dnes', id: 'pas', nadpis: { sk: 'Dnes' }, zdroje: ['vyrocie-dna', 'pranostika-dna', 'meniny', 'otazka-dna'] }]));
    assert.ok(html.includes(`<p class="dnes-datum"><time class="den-variantu" datetime="2026-12-22">utorok 22.${NBSP}decembra 2026</time></p><div class="dnes-pas">`));
    assert.equal(html.split('<li class="dnes-vyrocie').length - 1, 1);
    assert.ok(html.includes('<h3 class="dnes-nadpis">Výročie dňa</h3>'));
    assert.doesNotMatch(html, /<img|dnes-listok/);
  });
});

describe('dátumy a roky / dates and years', () => {
  const den = (rok: number, mesiac: number, d: number, zmena: Json = {}): Json => ({ datum: datum(rok, mesiac, d, zmena), denVyrocia: { mesiac, den: d } });
  const polozky = (zaznam: Json, jazyk: Language, kedy: string): string => hlavna(vykresli([zaznam], [sekcia(['vyrocie-dna'])], jazyk, kedy));

  it('shows a 29 February anniversary on 28 February with its exact date', () => {
    const o = osoba('o', { narodenie: den(1904, 2, 29) });
    const html = polozky(o, 'sk', '2027-02-28');
    assert.deepEqual(texty(html, 'dnes-poznamka'), [`Presný dátum: 29.${NBSP}februára 1904.`]);
    assert.deepEqual(texty(html, 'dnes-kedy'), []);
    assert.deepEqual(texty(polozky(o, 'en', '2027-02-28'), 'dnes-poznamka'), ['Exact date: 29 February 1904.']);
    assert.deepEqual(texty(polozky(o, 'sk', '2028-02-29'), 'dnes-poznamka'), []);
    assert.ok(html.includes('<time datetime="1904-02-29">nar. 1904</time>'));
  });

  it('writes BC years in words and without <time>, and counts them without a year zero', () => {
    const o = osoba('o', { narodenie: { datum: datum(-106, undefined, undefined, { kalendar: 'juliansky' }) }, umrtie: { datum: datum(-43, 12, 22, { kalendar: 'juliansky' }), denVyrocia: { mesiac: 12, den: 22 } } });
    for (const [jazyk, roky, kolke] of [['sk', '106 – 43 pred Kr.', '2068. výročie úmrtia'], ['cs', '106 – 43 př. Kr.', '2068. výročí úmrtí'], ['en', '106 – 43 BC', '2068th anniversary of death']] as const) {
      const html = polozky(o, jazyk, D);
      assert.deepEqual(texty(html, 'dnes-roky'), [roky]);
      assert.deepEqual(texty(html, 'dnes-kolke'), [kolke]);
      assert.ok(html.includes(`<span class="dnes-roky">${roky}</span>`), 'no time element');
      assert.ok(html.includes('class="dnes-n dnes-n-dlhe"'));
    }
    const prelom = osoba('o', { narodenie: { datum: datum(-43, undefined, undefined) }, umrtie: den(17, 12, 22) });
    assert.deepEqual(texty(polozky(prelom, 'sk', D), 'dnes-roky'), ['43 pred Kr. – 17 po Kr.']);
    assert.deepEqual(texty(polozky(prelom, 'en', D), 'dnes-roky'), ['43 BC – AD 17']);
    assert.ok(polozky(prelom, 'en', D).includes('<time datetime="0017-12-22">AD 17</time>'));
  });

  it('ends a sentence with one full stop even after an abbreviation (N2)', () => {
    const unikatne = osoba('o', { narodenie: { datum: datum(-45, 2, 29, { kalendar: 'juliansky', neisty: true, alternativa: datum(-43, 2, 22) }), denVyrocia: { mesiac: 2, den: 28 } }, umrtie: { datum: datum(-10) } });
    assert.deepEqual(texty(polozky(unikatne, 'sk', '2026-02-28'), 'dnes-poznamka'), [`Presný dátum: 29.${NBSP}februára 45 pred Kr. Dátum je neistý, iný údaj: 22.${NBSP}februára 43 pred Kr.`]);
    assert.deepEqual(['Zdroj: A: Diel I..', 'Koniec.', 'Vraj...', 'a.. b.'].map(jednaBodka), ['Zdroj: A: Diel I.', 'Koniec.', 'Vraj...', 'a.. b.']);
  });

  it('explains Old Style dates and converts them for datetime', () => {
    const o = osoba('o', { narodenie: { datum: datum(1750, 12, 11, { kalendar: 'juliansky' }), denVyrocia: { mesiac: 12, den: 22 } } });
    const html = polozky(o, 'sk', D);
    assert.deepEqual(texty(html, 'dnes-poznamka'), [`Podľa juliánskeho kalendára (starý štýl) 11.${NBSP}decembra 1750.`]);
    assert.ok(html.includes('<time datetime="1750-12-22">nar. 1750</time>'));
    // Pred reformou platil juliánsky kalendár všade – bez poznámky. / Before the reform no note is needed.
    assert.deepEqual(texty(polozky(osoba('o', { narodenie: den(1400, 12, 22, { kalendar: 'juliansky' }) }), 'sk', D), 'dnes-poznamka'), []);
  });

  it('says an uncertain date in words and hides the age of a person who may be alive (N5)', () => {
    const neisty = den(1960, 12, 22, { neisty: true, alternativa: datum(1961, 12, 22) });
    const zijuca = polozky(osoba('o', { narodenie: neisty }), 'sk', '2030-12-22');
    assert.deepEqual([texty(zijuca, 'dnes-kolke'), texty(zijuca, 'dnes-poznamka'), texty(zijuca, 'dnes-roky')], [['výročie narodenia'], ['Dátum je neistý.'], []]);
    assert.doesNotMatch(zijuca, /19[56]\d|dnes-okruhle|>70/);
    const historicka = polozky(osoba('o', { narodenie: neisty, umrtie: den(1990, 1, 1) }), 'cs', '2030-12-22');
    assert.deepEqual(texty(historicka, 'dnes-kolke'), ['70. výročí narození']);
    assert.deepEqual(texty(historicka, 'dnes-poznamka'), [`Datum je nejisté, jiný údaj: 22.${NBSP}prosince 1961.`]);
    assert.ok(historicka.includes('<span class="dnes-roky">1960 – <time'), 'an uncertain year has no machine-readable date');
    // Narodený pred viac ako 120 rokmi už nežije – neznáme úmrtie rok neskrýva. / Nobody lives over 120 years.
    const pred = (rok: number): string => polozky(osoba('o', { narodenie: den(rok, 12, 22, { neisty: true }) }), 'sk', D);
    assert.deepEqual([texty(pred(2026 - 120), 'dnes-kolke'), texty(pred(2026 - 120), 'dnes-roky')], [['výročie narodenia'], []]);
    assert.deepEqual([texty(pred(2026 - 121), 'dnes-kolke'), texty(pred(2026 - 121), 'dnes-roky'), texty(pred(1400), 'dnes-roky')], [['121. výročie narodenia'], ['nar. 1905'], ['nar. 1400']]);
  });

  it('formats years by precision, ordinals and relative days in every language', () => {
    const d = (zmena: Partial<DatumUdalosti>): DatumUdalosti => ({ rok: 1435, presnost: 'rok', kalendar: 'gregoriansky', ...zmena });
    assert.deepEqual(LANGUAGES.map((j) => rokText(j, d({ presnost: 'desatrocie' }))), ['okolo 1430', 'kolem 1430', 'c. 1430']);
    assert.deepEqual(LANGUAGES.map((j) => rokText(j, d({ presnost: 'storocie' }))), ['15. storočie', '15. století', '15th century']);
    assert.deepEqual(LANGUAGES.map((j) => rokText(j, d({ neisty: true }))), ['okolo 1435', 'kolem 1435', 'c. 1435']);
    assert.equal(rokText('sk', d({ rok: -350, presnost: 'storocie' })), '4. storočie pred Kr.');
    assert.equal(rokText('en', d({ rok: -43, presnost: 'desatrocie' })), 'c. 40 BC');
    // Prelom letopočtu: „po Kr.“ patrí k roku, v angličtine za storočie. / AD goes before a year, after a century.
    assert.deepEqual(LANGUAGES.map((j) => rokText(j, d({ rok: 20, neisty: true }), 'po')), ['okolo 20 po Kr.', 'kolem 20 po Kr.', 'c. AD 20']);
    assert.deepEqual(LANGUAGES.map((j) => rokText(j, d({ rok: 20, presnost: 'storocie' }), 'po')), ['1. storočie po Kr.', '1. století po Kr.', '1st century AD']);
    assert.equal(datumText('sk', d({ presnost: 'mesiac', mesiac: 5 })), 'máj 1435');
    assert.deepEqual([d({}), d({ presnost: 'mesiac', mesiac: 5 }), d({ presnost: 'mesiac', mesiac: 5, kalendar: 'juliansky' }), d({ presnost: 'storocie' }), d({ rok: 1, mesiac: 1, den: 1, presnost: 'den', kalendar: 'juliansky' })].map(strojovyDatum), ['1435', '1435-05', '1435', undefined, undefined]);
    assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 100, 101, 111, 112].map((n) => poradove('en', n)), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '100th', '101st', '111th', '112th']);
    const relativne = (j: Language): string[] => [-5, -3, -1, 1, 4, 5].map((posun) => inyDen(j, '2026-05-01', posun).replaceAll(NBSP, ' '));
    assert.deepEqual(relativne('sk'), ['1. mája (pred 5 dňami)', '1. mája (pred 3 dňami)', '1. mája (včera)', '1. mája (zajtra)', '1. mája (o 4 dni)', '1. mája (o 5 dní)']);
    assert.deepEqual(relativne('cs'), ['1. května (před 5 dny)', '1. května (před 3 dny)', '1. května (včera)', '1. května (zítra)', '1. května (za 4 dny)', '1. května (za 5 dní)']);
    assert.deepEqual(relativne('en'), ['1 May (5 days ago)', '1 May (3 days ago)', '1 May (yesterday)', '1 May (tomorrow)', '1 May (in 4 days)', '1 May (in 5 days)']);
    assert.deepEqual([...castiDna('en', denZo('2026-12-06'))], ['Sunday', '6', 'December 2026']);
    assert.throws(() => denZo('2026-02-30'), TypeError);
  });
});

describe('popis obrázka / the image credit', () => {
  const sObrazkom = (zmena: Json, jazyk: Language = 'sk', k: Partial<PortalRenderContext> = {}): string => {
    const zaznamy = [obrazok('img', zmena), osoba('o', { obrazok: 'img', narodenie: { datum: datum(1826, 12, 22), denVyrocia: { mesiac: 12, den: 22 } } })];
    return hlavna(vykresli(zaznamy, [sekcia(['vyrocie-dna'])], jazyk, D, k));
  };
  const popis = (html: string): string => /<figcaption>(.*?)<\/figcaption>/.exec(html)?.[1] ?? '';
  const rel = 'rel="external noopener noreferrer"';

  it('is always “author · licence · source” with addresses from the core table', () => {
    const zdroj = `<a href="https://commons.wikimedia.org/wiki/File:Vymyslena_kresba.jpg" ${rel}>`;
    assert.equal(popis(sObrazkom({})), `Neznámy kresliar · <a href="https://creativecommons.org/publicdomain/zero/1.0/" ${rel}>CC0 1.0</a> · ${zdroj}zdroj: Wikimedia Commons</a>`);
    assert.equal(
      popis(sObrazkom({ licencia: { kod: 'CC-BY-SA', verzia: '3.0', port: 'cz' }, nazovDiela: 'Kresba', upravene: true }, 'en')),
      `“Kresba”, Neznámy kresliar (modified) · <a href="https://creativecommons.org/licenses/by-sa/3.0/cz/" ${rel}>CC BY-SA 3.0 CZ</a> · ${zdroj}source: Wikimedia Commons</a>`,
    );
    assert.equal(popis(sObrazkom({ licencia: { kod: 'PD', zaklad: { druh: 'autor-zomrel', rok: 1900 } } }, 'cs')), `Neznámy kresliar · volné dílo · ${zdroj}zdroj: Wikimedia Commons</a>`);
    // Text uvedenia zo zbierky má prednosť; názov, ktorý už obsahuje, sa neopakuje. / The collection's credit wins.
    assert.match(popis(sObrazkom({ licencia: { kod: 'CC-BY', verzia: '2.0' }, nazovDiela: 'Kresba', uvedenie: 'Kresba – A. Autor, Archív' })), /^Kresba – A\. Autor, Archív · /);
  });

  it('never loses the title of the work inside the name of its author (N1)', () => {
    const cc = { licencia: { kod: 'CC-BY-SA', verzia: '3.0' } };
    assert.match(popis(sObrazkom({ ...cc, autor: 'Milan Vymyslený ml.', nazovDiela: 'Milan Vymyslený' })), /^„Milan Vymyslený“, Milan Vymyslený ml\. · /);
    assert.match(popis(sObrazkom({ ...cc, autor: 'Milan Vymyslený', nazovDiela: 'Milan', uvedenie: 'Archív' })), /^„Milan“, Archív · /);
  });

  it('writes the image with its alt text and size', () => {
    assert.ok(sObrazkom({}).includes(`<figure class="dnes-figura"><img class="dnes-obraz" src="${OBRAZOK.src}" alt="Kresba" width="800" height="600" loading="eager"`));
  });

  it('stops on a missing resolver, its error, a foreign address or another size', () => {
    const zaznamy = [obrazok('img'), osoba('o', { obrazok: 'img', narodenie: { datum: datum(1826, 12, 22), denVyrocia: { mesiac: 12, den: 22 } } })];
    const page = stranka([sekcia(['vyrocie-dna'])]);
    const { suborDna: _bez, ...bezSuboru } = moznosti(zaznamy);
    zlyha('image.fileUnresolved', () => renderPortalPage(page, bezSuboru));
    zlyha('image.resolverFailed', () => renderPortalPage(page, moznosti(zaznamy, 'sk', D, { suborDna: () => { throw new Error('tajné'); } })));
    for (const zly of [{ ...OBRAZOK, src: 'https://cdn.example/x.webp' }, { ...OBRAZOK, src: '/assets/x.webp' }, { ...OBRAZOK, sirka: 801 }, { ...OBRAZOK, vyska: 1 }]) {
      zlyha('image.sourceInvalid', () => renderPortalPage(page, moznosti(zaznamy, 'sk', D, { suborDna: () => zly })));
    }
    let id = '';
    renderPortalPage(page, moznosti(zaznamy, 'sk', D, { suborDna: (x) => { id = x; return OBRAZOK; }, resolveFile: () => { throw new Error('the portal files are never asked'); } }));
    assert.equal(id, 'subor-img');
  });
});

describe('uvedenie prameňov a prekladov / sources and translation credits', () => {
  const uvedenie = (zaznamy: Json[], zdroj: DailySource, jazyk: Language = 'sk'): string[] => texty(hlavna(vykresli([dielo(), ...zaznamy], [sekcia([zdroj])], jazyk)), 'dnes-uvedenie').map((x) => x.replaceAll(NBSP, ' '));
  const sPrekladom = (info: Json, jazyk = 'sk'): Json => citat('c', { preklady: [text(jazyk, 'Preklad', { povod: 'preklad', preklad: prekladInfo('la', info) })] });

  it('uses the wording of ADR-0019 in every language', () => {
    assert.deepEqual(uvedenie([sPrekladom({})], 'citat-dna'), ['Z latinčiny preložila redakcia Prometea.']);
    assert.deepEqual(uvedenie([sPrekladom({}, 'cs')], 'citat-dna', 'cs'), ['Z latiny přeložila redakce Prometea.']);
    assert.deepEqual(uvedenie([sPrekladom({}, 'en')], 'citat-dna', 'en'), ['Translated from Latin by the Prometeum editors.']);
    assert.deepEqual(uvedenie([sPrekladom({ druh: 'volny' })], 'citat-dna'), ['Voľne preložila redakcia Prometea.']);
  });

  it('credits a named translator, a relay translation, an older translation and an abridged text', () => {
    assert.deepEqual(uvedenie([sPrekladom({ prekladatel: { meno: 'Eva Vzorná' } })], 'citat-dna'), ['Preklad z latinčiny pre Prometeum: Eva Vzorná.']);
    assert.deepEqual(uvedenie([sPrekladom({ prekladatel: { meno: 'Eva Vzorná' }, druh: 'volny' }, 'en')], 'citat-dna', 'en'), ['Freely translated from Latin for Prometeum by Eva Vzorná.']);
    const relay = dielo('relay', { nazov: 'Nemecké vydanie', prekladatel: { meno: 'Hans Muster', rokUmrtia: 1900 }, rokVydania: 1880 });
    assert.deepEqual(uvedenie([relay, sPrekladom({ sprostredkujuci: { jazyk: 'de', dielo: 'relay' } })], 'citat-dna'), ['Z latinčiny preložila redakcia Prometea. Sprostredkujúci preklad (nemčina): Anonym Starý: Nemecké vydanie (1880). Preklad: Hans Muster (1880).']);
    const stary = pranostika('p', [dnesDen], { original: ludovy('la', 'Nix'), preklady: [text('sk', 'Sneh', { povod: 'volne-dielo', dielo: 'relay' })] });
    assert.deepEqual(uvedenie([relay, stary], 'pranostika-dna'), ['Zdroje: Anonym Starý: Vymyslená zbierka; Anonym Starý: Nemecké vydanie (1880). Preklad: Hans Muster (1880).']);
    const skratene = pranostika('p', [dnesDen], { original: ludovy('la', 'Nix'), preklady: [text('sk', 'Sneh', { povod: 'preklad', preklad: prekladInfo('la', { skratene: true }) })] });
    assert.deepEqual(uvedenie([skratene], 'pranostika-dna'), ['Zdroj: Anonym Starý: Vymyslená zbierka – skrátené. Z latinčiny preložila redakcia Prometea.']);
    const bodky = dielo('bodky', { nazov: 'Vymyslené výroky, diel I.', prekladatel: { meno: 'Ján Vzorný st.', rokUmrtia: 1850 } });
    assert.deepEqual(uvedenie([bodky, prislovie('x', { original: ludovy('sk', 'Výrok', 'bodky') })], 'prislovie-dna'), ['Zdroj: Anonym Starý: Vymyslené výroky, diel I. Preklad: Ján Vzorný st.']);
    const vlastny = dielo('vlastny', { prekladatel: { meno: 'Anonym Starý', rokUmrtia: 1850 } });
    assert.deepEqual(uvedenie([vlastny, prislovie('x', { original: ludovy('sk', 'Výrok', 'vlastny') })], 'prislovie-dna'), ['Zdroj: Anonym Starý: Vymyslená zbierka.'], 'a self-translation is not repeated');
    assert.match(hlavna(vykresli([dielo(), sPrekladom({ skratene: true })], [sekcia(['citat-dna'])])), /<span class="dnes-pramen">Vymyslené vydanie, s\. 7 – skrátené<\/span>/);
  });

  it('writes every source and translation line once per block', () => {
    const p = (id: string, jazyk: string): Json => pranostika(id, [dnesDen], { original: ludovy(jazyk, `Originál ${id}`) });
    assert.deepEqual(uvedenie([p('a', 'de'), p('b', 'la'), p('c', 'cs')], 'pranostika-dna').map((x) => x.split('. ').length), [2]);
    const [riadok = ''] = uvedenie([p('a', 'de'), p('b', 'la'), p('c', 'cs')], 'pranostika-dna');
    assert.match(riadok, /^Zdroj: Anonym Starý: Vymyslená zbierka\. Z (?:nemčiny|latinčiny|češtiny), z (?:nemčiny|latinčiny|češtiny) a z (?:nemčiny|latinčiny|češtiny) preložila redakcia Prometea\.$/);
    // Názov dňa preložený redakciou formulku nemá, menovaný prekladateľ áno. / Titles credit only named translators.
    const nazov = (prekladatel: unknown): Json => ({ id: 'p', typ: 'pamatny-den', stav: 'publikovane', krajina: 'medzinarodny', vazba: dnesDen, nazov: [text('sk', 'Deň', { povod: 'preklad', preklad: prekladInfo('en', { prekladatel }) })] });
    assert.deepEqual(uvedenie([nazov('redakcia')], 'pamatny-den'), []);
    assert.deepEqual(uvedenie([nazov({ meno: 'Eva Vzorná' })], 'pamatny-den'), ['Preklad z angličtiny pre Prometeum: Eva Vzorná.']);
  });

  it('shows the translation first and the original with its language, verses on their own lines', () => {
    const html = hlavna(vykresli([dielo(), pranostika('p', [dnesDen], { original: ludovy('la', 'Nix alba, / hiems longa.'), preklady: [preklad('sk', 'Biely sneh, / dlhá zima.', 'la')] })], [sekcia(['pranostika-dna'])]));
    assert.ok(html.includes('<li><p class="dnes-vyrok">Biely sneh,<br>dlhá zima.</p><p class="dnes-original">latinčina: <span lang="la">Nix alba, / hiems longa.</span></p></li>'));
    const vlastna = hlavna(vykresli([dielo(), pranostika('p', [dnesDen])], [sekcia(['pranostika-dna'])]));
    assert.doesNotMatch(vlastna, /dnes-original| lang="/);
  });

  it('retells an anecdote with its source once, in the language of the page', () => {
    assert.deepEqual(uvedenie([anekdota('a')], 'anekdota-tyzdna'), ['Podľa: Vymyslená kniha, s. 3']);
    assert.deepEqual(uvedenie([anekdota('a', { podla: 'Kniha, s. 1' })], 'anekdota-tyzdna', 'en'), ['Based on: Kniha, s. 1', 'Translated from Slovak by the Prometeum editors.']);
  });
});

describe('meniny, otázka a rada / name days, question and tip', () => {
  it('does not repeat a holiday already shown instead of a name', () => {
    const den = (id: string, nazov: string): Json => ({ id, typ: 'pamatny-den', stav: 'publikovane', krajina: 'sk', vazba: dnesDen, nazov: [text('sk', nazov)] });
    const zaznamy = [meniny('m', 12, 22, [], { sviatok: [text('sk', 'Skúšobný sviatok')] }), den('a', 'Skúšobný Sviatok (Iný názov)'), den('b', 'Iný deň')];
    const html = hlavna(vykresli(zaznamy, [sekcia(['meniny', 'pamatny-den'])]));
    assert.ok(html.includes('<h2 class="dnes-nadpis">Sviatok</h2><p class="dnes-mena">Skúšobný sviatok</p>'));
    assert.ok(html.includes('<h2 class="dnes-nadpis">Významný deň</h2><ul class="dnes-dni"><li><span>Iný deň</span></li></ul>'));
    assert.match(hlavna(vykresli(zaznamy, [sekcia(['pamatny-den'])])), /Významné dni.*Skúšobný Sviatok/);
    const oboje = hlavna(vykresli([meniny('m', 12, 22, ['Adela'], { sviatok: [text('sk', 'Sviatok')] })], [sekcia(['meniny'])]));
    assert.ok(oboje.includes('<h2 class="dnes-nadpis">Meniny</h2><p class="dnes-mena">Adela</p><p class="dnes-sviatok">Sviatok</p>'));
  });

  it('shows Easter Sunday before a lesser day of the same date, also in the strip', () => {
    const ucitelov = { id: 'den-ucitelov', typ: 'pamatny-den', stav: 'publikovane', krajina: 'sk', vazba: { typ: 'den', mesiac: 3, den: 28, kalendar: 'gregoriansky' }, nazov: [text('sk', 'Deň učiteľov')] };
    const nedela = (vaha: Json): Json => ({ id: 'nedela', typ: 'pamatny-den', stav: 'publikovane', krajina: 'sk', ...vaha, vazba: { typ: 'pohyblivy', od: 'velka-noc', posun: 0 }, nazov: [text('sk', 'Veľkonočná nedeľa')] });
    const dni = (vaha: Json, sekcie: Json[]): string[] => [...hlavna(vykresli([ucitelov, nedela(vaha)], sekcie, 'sk', '2027-03-28')).matchAll(/<li><span>(.*?)<\/span>/g)].map(([, nazov = '']) => nazov);
    const pas = [{ typ: 'pas-dnes', zdroje: ['pamatny-den'] }];
    assert.deepEqual(dni({}, pas), ['Deň učiteľov'], 'without the weight the tie-breaker picks the other day');
    assert.deepEqual(dni({ vaha: 3 }, pas), ['Veľkonočná nedeľa']);
    assert.deepEqual(dni({ vaha: 3 }, [sekcia(['pamatny-den'])]), ['Veľkonočná nedeľa', 'Deň učiteľov']);
  });

  it('hides the answer in <details>; the order of options is stable and does not give it away', () => {
    const jeden = (id: string, den = D): string => hlavna(vykresli([otazka(id)], [sekcia(['otazka-dna'])], 'sk', den));
    assert.equal(jeden('q'), jeden('q'));
    const miesta = new Set<string>();
    for (let i = 0; i < 40; i += 1) {
      const html = jeden(`q${i}`);
      const spravna = /<p class="spravna">Správna odpoveď: <strong>([ABC]) – áno<\/strong><\/p>/.exec(html)?.[1] ?? '';
      assert.ok(html.includes(`<span class="pismeno">${spravna}</span> <span>áno</span>`));
      miesta.add(spravna);
    }
    assert.deepEqual([...miesta].sort(), ['A', 'B', 'C']);
    assert.match(jeden('q'), /<details class="odpoved"><summary>Ukázať odpoveď<\/summary>/);
    const otvorena = { id: 'q', typ: 'otazka', stav: 'publikovane', znenia: [{ jazyk: 'sk', stav: 'publikovane', povod: 'vlastny', metoda: 'clovek', zadanie: 'Kto som?', odpoved: 'Osoba', vysvetlenie: obsah('Lebo preto.') }] };
    const html = hlavna(vykresli([otvorena], [sekcia(['otazka-dna'])]));
    assert.ok(html.includes('<p class="dnes-zadanie">Kto som?</p><details class="odpoved"><summary>Ukázať odpoveď</summary><div class="odpoved-telo" data-povrch="akcent-plocha"><p class="spravna">Odpoveď: <strong>Osoba</strong></p><p class="vysvetlenie">Lebo preto.</p></div></details>'));
  });

  it('labels right and wrong forms with words and marks Slovak forms on other pages', () => {
    const sk = hlavna(vykresli([rada('r')], [sekcia(['rada-dna'])]));
    assert.ok(sk.includes('<dl class="dnes-tvary"><div class="dnes-spravne"><dt>Správne</dt><dd>tvar-r</dd></div><div class="dnes-nespravne"><dt>Nesprávne</dt><dd>chyba-r</dd></div></dl>'));
    assert.ok(hlavna(vykresli([rada('r')], [sekcia(['rada-dna'])], 'en')).includes('<dt>Correct</dt><dd lang="sk">tvar-r</dd>'));
    assert.doesNotMatch(hlavna(vykresli([rada('r', { tvary: { spravne: ['a', 'b'], nespravne: [] } })], [sekcia(['rada-dna'])])), /Nesprávne/);
  });
});

describe('nedôveryhodné texty / untrusted texts', () => {
  const POLIA = new Set(['text', 'meno', 'nazov', 'pramen', 'zadanie', 'odpoved', 'autor', 'uvedenie', 'nazovDiela', 'podla', 'spravne', 'nespravne', 'mena']);
  const UTOK = `"'><script>alert(1)</script><img src=x onerror=alert(1)>&amp;{$names}`;
  /** Pridá text do každého textového poľa záznamu. / Appends a text to every free-text field of a record. */
  function doplnok(hodnota: unknown, pridaj: string, pole = ''): unknown {
    if (typeof hodnota === 'string') return POLIA.has(pole) ? hodnota + pridaj : hodnota;
    if (Array.isArray(hodnota)) return hodnota.map((x) => doplnok(x, pridaj, pole));
    if (typeof hodnota !== 'object' || hodnota === null) return hodnota;
    return Object.fromEntries(Object.entries(hodnota).map(([k, v]) => [k, k === 'typ' || k === 'type' ? v : doplnok(v, pridaj, k)]));
  }
  const bohate = (): Json[] => [
    ...vsetko().filter((z) => z['id'] !== 'img' && z['id'] !== 'q1'),
    obrazok('img', { licencia: { kod: 'CC-BY', verzia: '2.0' }, nazovDiela: 'Názov', upravene: true }),
    otazka('q1', { znenia: ['sk', 'cs', 'en'].map((jazyk) => ({ jazyk, stav: 'publikovane', povod: 'vlastny', metoda: 'clovek', zadanie: 'Otázka', odpoved: 'áno', nespravne: ['nie', 'možno'], vysvetlenie: obsah('Preto') })) }),
  ];

  it('escapes hostile markup in every field, in every language, in both sections', () => {
    const zaznamy = doplnok(bohate(), UTOK) as Json[];
    for (const jazyk of LANGUAGES) {
      const html = vykresli(zaznamy, [sekcia(DAILY_SOURCES), { typ: 'pas-dnes', zdroje: ['vyrocie-dna', 'citat-dna', 'rada-dna', 'anekdota-tyzdna'] }], jazyk);
      const tags = checkDocument(html);
      assert.doesNotMatch(html, /<script|<img src=x| onerror="/);
      assert.equal(tags.filter((tag) => tag.name === 'img').length, 1);
      // Každé pole sa naozaj vykreslilo – útok je v texte mnohokrát. / Every field really reached the page.
      assert.ok(html.split('&lt;script&gt;alert(1)&lt;/script&gt;').length - 1 > 35, String(html.split('&lt;script&gt;').length));
      assert.equal(withClass(tags, 'den-variantu').length, 3);
    }
  });

  it('never shows hidden characters: such records do not pass parseDnes()', () => {
    for (const znak of ['\u202E', '\u2066', '\u{E0041}', '\u200B', '\u0007']) {
      // Pokazené sú len osoby, ostatné záznamy dňa ostanú. / Only the people are spoiled, the rest of the day stays.
      const vysledok = parseDnes({ zaznamy: bohate().map((z) => (z['typ'] === 'osoba' ? doplnok(z, znak) : z)), rozpis: [] });
      assert.ok(vysledok.ok && vysledok.issues.length > 0);
      const html = vykresli(vysledok.data);
      assert.ok(html.includes('Adela') && !html.includes('Osoba o1') && !html.includes(znak), JSON.stringify(znak));
      assert.doesNotMatch(html.replaceAll('\n', ' '), FORBIDDEN_TEXT);
    }
  });

  it('renders links of inline texts through the ADR-0011 renderer', () => {
    const popis = [text('sk', [{ type: 'link', href: 'https://example.org/a?b=1&c=2', content: obsah('odkaz') }])];
    const html = hlavna(vykresli([osoba('o', { popis, narodenie: { datum: datum(1900, 12, 22), denVyrocia: { mesiac: 12, den: 22 } } })], [sekcia(['vyrocie-dna'])]));
    assert.ok(html.includes('<p class="dnes-popis"><a href="https://example.org/a?b=1&amp;c=2" rel="external noopener noreferrer">odkaz</a></p>'));
  });
});

describe('vlastnosti / properties', () => {
  it('is deterministic, passes the gate and never mixes days or languages on random data', () => {
    const r = new Random(20261222);
    let plne = 0;
    for (let i = 0; i < 40; i += 1) {
      const zaznamy = nahodneZaznamy(r, 60);
      const rozpis = nahodnyRozpis(r, zaznamy, 10);
      const den = iso(zJdn(jdn(2026, 1, 1) + r.int(1100)));
      const jazyk = r.pick(LANGUAGES);
      const sekcie = [sekcia(zamiesaj(r, DAILY_SOURCES).slice(0, 1 + r.int(9)), { id: 'd' }), { typ: 'pas-dnes', zdroje: zamiesaj(r, DAILY_SOURCES).slice(0, 1 + r.int(4)) }];
      const parse = (vstup: Json[]): DnesData => {
        const vysledok = parseDnes({ zaznamy: vstup, rozpis });
        assert.ok(vysledok.ok);
        return vysledok.data;
      };
      const html = vykresli(parse(zaznamy), sekcie, jazyk, den, { suborDna: () => OBRAZOK });
      assert.equal(vykresli(parse(zamiesaj(r, zaznamy)), sekcie, jazyk, den, { suborDna: () => OBRAZOK }), html, 'input order does not matter');
      const variant = [...html.matchAll(/<time class="den-variantu" datetime="([^"]+)">/g)].map(([, d]) => d);
      assert.ok(variant.length >= 1 && variant.every((d) => d === den));
      assert.ok(!html.includes('undefined') && !html.includes('NaN') && !html.includes('[object'));
      if (html.includes('class="dnes"')) plne += 1;
    }
    assert.ok(plne > 25, String(plne));
  });
});
