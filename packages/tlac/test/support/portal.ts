// Vlastné malé testovacie dáta tlače (formát ukazky/README.md) a jednoduché vykresľovače cez HtmlWriter – testy tlače
// a podávania tak nezávisia od vzhľadu skutočného renderera (ten skúša ukazky.test.ts). Všetko syntetické: zástupné
// texty, žiadne osobné údaje, obrázky sú len hlavičky PNG.
// Small synthetic print input and simple HtmlWriter renderers, so printing tests do not depend on the real renderer.
import { LYCEUM } from '@prometeum/dizajn';
import { parseRegistry } from '@prometeum/jadro';
import type { Language, Page, PortalRegistry, PortalRenderContext } from '@prometeum/jadro';
// HtmlWriter nie je vo verejnom API jadra; test ho berie priamo zo zdroja (vykresľovanie je v M1-5 úloha C3).
import { HtmlWriter } from '../../../jadro/src/html.ts';
import type { MoznostiTlace, VstupTlace } from '../../src/index.ts';

type Json = Record<string, unknown>;

export const DOMENA = 'prometeum.app';
export const VYTLACENE = '2026-12-04T00:00:00Z';

/** Testovací register: dva publikované portály a jeden pripravovaný (produkčný register sa nemení). */
export function testovaciRegister(): Json {
  const portal = (slug: string, status: string, languages: string[], name: Json): Json => ({ slug, status, languages, defaultLanguage: languages[0], name });
  return {
    schema: 1,
    portals: [
      portal('kniznica', 'published', ['sk', 'cs', 'en'], { sk: 'Knižnica', cs: 'Knihovna', en: 'Library' }),
      portal('galeria', 'published', ['sk', 'en'], { sk: 'Galéria', en: 'Gallery' }),
      portal('ucebne', 'preparing', ['sk'], { sk: 'Učebne' }),
    ],
  };
}

export function register(): PortalRegistry {
  const result = parseRegistry(testovaciRegister());
  if (!result.ok) throw new Error('testovací register');
  return result.registry;
}

/** Hlavička PNG (podpis a IHDR) s rozmermi; `znak` odlíši obsah. / A PNG header with the given size. */
export function png(sirka: number, vyska: number, znak = 0): Uint8Array<ArrayBuffer> {
  const u32 = (n: number): number[] => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, ...u32(sirka), ...u32(vyska), 8, 6, 0, 0, 0, znak]);
}

const clanok = (id: string, datum: string, zverejnene: boolean, zmena: Json = {}): Json => ({
  id,
  zverejnene,
  nazov: { sk: `[Článok ${id}]`, cs: `[Článek ${id}]`, en: `[Article ${id}]` },
  datum,
  odkaz: { stranka: 'novinky' },
  zaradenie: ['sutaze'],
  ...zmena,
});

/** Súbory priečinka portálu ako objekty JSON. / The portal folder as JSON values. */
export function vstupneSubory(slug = 'kniznica'): Record<string, unknown> {
  const galeria = slug === 'galeria';
  const jazyky = galeria ? ['sk', 'en'] : ['sk', 'cs', 'en'];
  const nazov = galeria ? { sk: 'Galéria', en: 'Gallery' } : { sk: 'Knižnica', cs: 'Knihovna', en: 'Library' };
  // Galéria nemá češtinu – položky bez českých textov. / The gallery has no Czech, so items drop it.
  const polozky = [
    clanok('c1', '2026-11-01', true, { obrazok: { subor: 'nahlad', alt: { sk: '[Náhľad]' } } }),
    clanok('c2', '2026-11-05', true, { zaradenie: ['besedy'] }),
    clanok('c3', '2026-11-10', true, { nazov: { sk: '[Len po slovensky]' } }),
    clanok('c4', '2026-11-15', true, { odkaz: 'https://example.org/clanok?a=1&b=2' }),
    clanok('c5', '2026-11-20', true),
    clanok('tajny-clanok', '2026-12-01', false, { nazov: { sk: '[TAJNE-NEZVEREJNENE]' }, zaradenie: ['tajna'], obrazok: { subor: 'tajny', decorative: true } }),
    clanok('koncept', '2026-12-02', false, { nazov: { sk: '[KONCEPT-NEZVEREJNENY]' }, odkaz: { stranka: 'neexistuje' } }),
  ].map((polozka) => (galeria ? { ...polozka, nazov: { sk: (polozka['nazov'] as Json)['sk'] } } : polozka));
  return {
    'portal.json': { slug, jazyky, predvolenyJazyk: 'sk', akcent: galeria ? { odtien: 200, sytost: 0.12 } : null },
    'tema.json': JSON.parse(JSON.stringify(LYCEUM)) as unknown,
    'web.json': {
      schema: 1,
      nazov,
      ponuka: [
        { odkaz: { stranka: 'domov' }, text: { sk: 'Domov', en: 'Home' } },
        { odkaz: { stranka: 'novinky' }, text: { sk: 'Novinky', en: 'News' } },
        { odkaz: 'https://example.org/katalog', text: { sk: 'Katalóg' } },
      ],
    },
    'stranky.json': [{ id: 'domov', cesta: '' }, { id: 'novinky', cesta: 'novinky' }],
    'stranky/domov.json': {
      schema: 1,
      sekcie: [
        { typ: 'uvod', variant: 'delene', obrazokStrana: 'vpravo', pomer: '1:1', nadpis: { sk: galeria ? 'Galéria' : 'Vitajte', en: 'Welcome' }, obrazok: { subor: 'police', sirka: 10, vyska: 20, alt: { sk: '[Police]' } } },
        { typ: 'mriezka', karta: 'obraz-hore', nadpis: { sk: 'Najnovšie' }, dotaz: { zdroj: 'clanky', poradie: 'najnovsie', pocet: 2 } },
      ],
    },
    'stranky/novinky.json': {
      schema: 1,
      sekcie: [
        { typ: 'uvod', variant: 'jednoduchy', nadpis: { sk: 'Novinky', en: 'News' } },
        { typ: 'zoznam', id: 'zoznam', variant: 'riadky', dotaz: { zdroj: 'clanky', poradie: 'najnovsie', pocet: 2 }, filtre: true, strankovanie: true },
      ],
    },
    'rubriky.json': [
      { id: 'sutaze', nazov: { sk: 'Súťaže', en: 'Contests' } },
      { id: 'besedy', nazov: { sk: 'Besedy' } },
      { id: 'prazdna', nazov: { sk: 'Prázdna' } },
      { id: 'tajna', nazov: { sk: 'Len nezverejnené' } },
    ],
    'polozky/clanky.json': polozky,
    'subory.json': [
      { id: 'police', subor: 'police.png', typ: 'png', sirka: 10, vyska: 20, zverejnene: true },
      { id: 'nahlad', subor: 'nahlad.png', typ: 'png', sirka: 4, vyska: 3, zverejnene: true },
      { id: 'nepouzity', subor: 'nepouzity.png', typ: 'png', sirka: 1, vyska: 1, zverejnene: true },
      { id: 'tajny', subor: 'tajny.png', typ: 'png', sirka: 5, vyska: 5, zverejnene: false },
    ],
  };
}

export const OBRAZKY: Readonly<Record<string, Uint8Array<ArrayBuffer>>> = {
  'police.png': png(10, 20, 1),
  'nahlad.png': png(4, 3, 2),
  'nepouzity.png': png(1, 1, 3),
  'tajny.png': png(5, 5, 0x77),
};

/** Vstup tlače zo súborov (ako by ho prečítal ovládač). / The print input as the driver would read it. */
export function vstup(subory: Record<string, unknown> = vstupneSubory(), obrazky: Readonly<Record<string, Uint8Array<ArrayBuffer>>> = OBRAZKY): VstupTlace {
  const obsahStranok = new Map<string, unknown>();
  const polozky = new Map<string, unknown>();
  for (const [meno, obsah] of Object.entries(subory)) {
    if (meno.startsWith('stranky/')) obsahStranok.set(meno.slice(8, -5), obsah);
    if (meno.startsWith('polozky/')) polozky.set(meno.slice(8, -5), obsah);
  }
  return {
    portal: subory['portal.json'],
    tema: subory['tema.json'],
    web: subory['web.json'],
    stranky: subory['stranky.json'],
    obsahStranok,
    rubriky: subory['rubriky.json'],
    polozky,
    subory: subory['subory.json'],
    obsahSuborov: new Map(Object.entries(obrazky)),
  };
}

type Writer = HtmlWriter<'page'>;

function hlavicka(w: Writer, kontext: PortalRenderContext, titulok: string, noindex: boolean): void {
  const host = `https://${kontext.portal.slug}.${kontext.portal.domena}`;
  w.open('html', [['lang', kontext.jazyk]]);
  w.open('head');
  w.empty('meta', [['charset', 'utf-8']]);
  w.open('title');
  w.text(titulok);
  w.close('title');
  if (noindex) w.empty('meta', [['name', 'robots'], ['content', 'noindex']]);
  w.empty('link', [['rel', 'stylesheet'], ['href', kontext.cssTemy]]);
  for (const css of kontext.assets.css) w.empty('link', [['rel', 'stylesheet'], ['href', css]]);
  w.empty('link', [['rel', 'icon'], ['href', '/favicon.svg'], ['type', 'image/svg+xml']]);
  const aktualna = kontext.jazykoveVerzie.find((verzia) => verzia.jazyk === kontext.jazyk);
  if (aktualna && !noindex) w.empty('link', [['rel', 'canonical'], ['href', `${host}${aktualna.cesta}`]]);
  for (const verzia of kontext.jazykoveVerzie) w.empty('link', [['rel', 'alternate'], ['href', `${host}${verzia.cesta}`]]);
  w.close('head');
  w.open('body');
  w.open('nav');
  for (const polozka of kontext.web.ponuka) {
    const href = typeof polozka.odkaz === 'string' ? polozka.odkaz : kontext.cestaStranky(polozka.odkaz.stranka, kontext.jazyk);
    if (href === null) throw new Error('page not public');
    w.open('a', [['href', href]]);
    w.text(polozka.text[kontext.jazyk] ?? polozka.text[kontext.predvolenyJazyk] ?? '');
    w.close('a');
  }
  w.close('nav');
}

function koniec(w: Writer): string {
  w.open('footer');
  w.text('© Prometeum');
  w.close('footer');
  w.close('body');
  w.close('html');
  return w.toString();
}

/** Jednoduché vykreslenie stránky – len to, čo test potrebuje overiť. / A minimal page renderer for tests. */
export function vykresliStranku(stranka: Page, kontext: PortalRenderContext): string {
  const w = HtmlWriter.page();
  const nazov = kontext.web.nazov[kontext.jazyk] ?? kontext.web.nazov[kontext.predvolenyJazyk] ?? '';
  hlavicka(w, kontext, nazov, false);
  w.open('main');
  for (const sekcia of stranka.sekcie) {
    if (sekcia.typ === 'uvod') {
      w.open('h1');
      w.text(sekcia.nadpis[kontext.jazyk] ?? sekcia.nadpis[kontext.predvolenyJazyk] ?? '');
      w.close('h1');
      if (sekcia.obrazok) {
        const subor = kontext.resolveFile(sekcia.obrazok.subor);
        w.empty('img', [['src', subor.src], ['alt', ''], ['width', String(subor.sirka)], ['height', String(subor.vyska)]]);
      }
    }
    if ((sekcia.typ === 'mriezka' || sekcia.typ === 'zoznam') && sekcia.dotaz) {
      w.open('ul', [['id', `s-${sekcia.id ?? sekcia.typ}`]]);
      for (const polozka of kontext.dotaz(sekcia.dotaz)) {
        w.open('li', polozka.lang ? [['lang', polozka.lang]] : []);
        w.open('a', [['href', polozka.odkaz]]);
        w.text(`${polozka.nazov} ${polozka.datum ?? ''}`);
        w.close('a');
        if (polozka.obrazok) w.empty('img', [['src', polozka.obrazok.src], ['alt', polozka.obrazok.alt ?? ''], ['width', String(polozka.obrazok.sirka)], ['height', String(polozka.obrazok.vyska)]]);
        w.close('li');
      }
      w.close('ul');
      const navigacia = kontext.navigacia(sekcia.dotaz);
      for (const filter of navigacia?.filtre ?? []) {
        w.open('a', [['href', filter.odkaz], ['class', filter.aktivny ? 'aktivny' : 'filter']]);
        w.text(`${filter.nazov} (${filter.pocet})`);
        w.close('a');
      }
      for (const odkaz of [navigacia?.strana?.novsie, navigacia?.strana?.starsie]) {
        if (!odkaz) continue;
        w.open('a', [['href', odkaz], ['class', 'strana']]);
        w.text(`strana ${navigacia?.strana?.cislo ?? 0}/${navigacia?.strana?.pocet ?? 0}`);
        w.close('a');
      }
    }
  }
  w.close('main');
  return koniec(w);
}

/** Jednoduchá 404 portálu (noindex, odkazy na úvody jazykov). / A minimal portal 404. */
export function vykresli404(jazyk: Language, kontext: PortalRenderContext): string {
  const w = HtmlWriter.page();
  hlavicka(w, kontext, `404 – ${kontext.web.nazov[jazyk] ?? kontext.web.nazov[kontext.predvolenyJazyk] ?? ''}`, true);
  w.open('main');
  w.open('h1');
  w.text('404');
  w.close('h1');
  w.close('main');
  return koniec(w);
}

/** Jednoduché CSS témy na test (predvolene vytvorCssTemy z dizajnu). / A simple theme stylesheet for tests. */
export const cssTemy: NonNullable<MoznostiTlace['cssTemy']> = (tema, akcent) => `@layer tema { :root { --akcent-odtien: ${akcent?.odtien ?? tema.akcent.odtien}; --kategorie: ${tema.kategorie.odtiene.length}; } }\n`;
export const vzhlad: NonNullable<MoznostiTlace['vzhlad']> = (tema) => ({ hlavicka: 'stranka', lista: null, pata: 'tmavy', kategorie: tema.kategorie.odtiene.length });

export function moznosti(zmena: Partial<MoznostiTlace> = {}): MoznostiTlace {
  return { register: register(), domena: DOMENA, vytlacene: VYTLACENE, cssTemy, vzhlad, vykresliStranku, vykresli404, ...zmena };
}
