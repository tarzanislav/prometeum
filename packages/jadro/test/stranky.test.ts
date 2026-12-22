// Stránka zo sekcií a údaje webu (ADR-0015): stránky knižnice, každý kód chyby, limity a nepriateľské vstupy.
// Pages made of sections and site data: the library pages, every issue code, limits and hostile input.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ISSUE_CODES } from '../src/blocks/issues.ts';
import { LIMITS } from '../src/blocks/model.ts';
import { readContext } from '../src/stranky/checker.ts';
import * as pageModel from '../src/stranky/model.ts';
import { COLUMN_TYPES, DAILY_SOURCES, PAGE_ISSUE_CODES, PAGE_LIMITS, SECTION_TYPES, SURFACES } from '../src/stranky/model.ts';
import type { Page, PageContext, PageIssue, PageIssueCode, Section, SectionType, Web } from '../src/stranky/model.ts';
import { parsePage, parseWeb } from '../src/stranky/parse.ts';
import { SECTIONS } from '../src/stranky/sections.ts';
import { KNIZNICA_CONTEXT, strankyKniznice, text, webKniznice } from './support/kniznica.ts';
import { hasOnlyNullPrototypes, plain } from './support/plain.ts';

type Json = Record<string, unknown>;
const CONTEXT: PageContext = KNIZNICA_CONTEXT;
const sk = (value: unknown): Json => ({ sk: value });
const intro = (extra: Json = {}): Json => ({ typ: 'uvod', variant: 'jednoduchy', nadpis: sk('Úvod'), ...extra });
/** Stránka s úvodom na indexe 0; testované sekcie začínajú indexom 1. / Intro first, tested sections from index 1. */
const pageOf = (...sections: unknown[]): Json => ({ schema: 1, sekcie: [intro(), ...sections] });
const grid = (extra: Json = {}): Json => ({ typ: 'mriezka', karta: 'ikona-hore', polozky: [{ nazov: sk('Karta') }], ...extra });
const list = (extra: Json = {}): Json => ({ typ: 'zoznam', variant: 'riadky', dotaz: { zdroj: 'clanky' }, ...extra });
const call = (extra: Json = {}): Json => ({ typ: 'vyzva', tlacidla: [{ odkaz: '/kontakt/', text: sk('Napíšte') }], ...extra });
const columns = (hlavny: unknown, bocny: unknown = list(), extra: Json = {}): Json => ({ typ: 'dvojstlpec', pomer: '2:1', hlavny, bocny, ...extra });
const doc = (blocks: unknown[], language = 'sk'): Json => ({ schema: 1, language, blocks });
const heading = (id: string): Json => ({ id, type: 'heading', level: 2, content: [text('Nadpis')] });
const textSection = (dokument: unknown, extra: Json = {}): Json => ({ typ: 'text', dokument, ...extra });
const image = (extra: Json = {}): Json => ({ subor: 'f-1', sirka: 800, vyska: 600, alt: sk('Opis'), ...extra });
const facts = (extra: Json = {}): Json => ({ typ: 'fakty', variant: 'cisla', polozky: [{ hodnota: sk('5'), nazov: sk('dní') }], ...extra });
const gallery = (...polozky: unknown[]): Json => ({ typ: 'galeria', polozky });
const question = (extra: Json = {}): Json => ({ otazka: sk('Prečo?'), moznosti: [sk('Áno'), sk('Nie')], spravna: 0, ...extra });
const quiz = (...otazky: unknown[]): Json => ({ typ: 'kviz', otazky });
const lesson = (extra: Json = {}): Json => ({ nazov: sk('Dejepis'), ...extra });
const timetable = (extra: Json = {}): Json => ({
  typ: 'tabulka', variant: 'rozvrh', popis: sk('Rozvrh'), hlavicky: [sk('Po'), sk('Ut')], riadky: [{ nazov: sk('1.'), bunky: [lesson(), null] }], ...extra,
});
const web = (extra: Json = {}): Json => ({ ...webKniznice(), ...extra });

function parsedPage(input: unknown, context: PageContext = CONTEXT): Page {
  const result = parsePage(input, context);
  assert.ok(result.ok, `expected a valid page, got ${JSON.stringify(result.ok ? [] : result.issues)}`);
  return result.page;
}

function parsedWeb(input: unknown, context: PageContext = CONTEXT): Web {
  const result = parseWeb(input, context);
  assert.ok(result.ok, `expected valid site data, got ${JSON.stringify(result.ok ? [] : result.issues)}`);
  return result.web;
}

function pageIssues(input: unknown, context: PageContext = CONTEXT): PageIssue[] {
  const result = parsePage(input, context);
  assert.ok(!result.ok, 'expected the page to be rejected');
  return plain([...result.issues]);
}

function webIssues(input: unknown, context: PageContext = CONTEXT): PageIssue[] {
  const result = parseWeb(input, context);
  assert.ok(!result.ok, 'expected the site data to be rejected');
  return plain([...result.issues]);
}

function assertDeepFrozen(value: unknown, path = ''): void {
  if (typeof value !== 'object' || value === null) return;
  assert.ok(Object.isFrozen(value), `${path || '/'} is not frozen`);
  for (const [key, child] of Object.entries(value)) assertDeepFrozen(child, `${path}/${key}`);
}

/** Proxy, ktoré počíta čítania každej vlastnosti. / A proxy counting reads of every property. */
function watched<T extends object>(target: T, reads: Map<string, number>, name = 'root'): T {
  return new Proxy(target, {
    get(object, key, receiver) {
      const id = `${name}.${String(key)}`;
      reads.set(id, (reads.get(id) ?? 0) + 1);
      const value: unknown = Reflect.get(object, key, receiver);
      return typeof value === 'object' && value !== null ? watched(value, reads, id) : value;
    },
  });
}

describe('parsePage – the library pages', () => {
  for (const [name, input] of Object.entries(strankyKniznice())) {
    it(`accepts ${name}`, () => {
      const page = parsedPage(input);
      assertDeepFrozen(page);
      assert.ok(hasOnlyNullPrototypes(page));
      assert.deepEqual(plain(page), plain(input), 'valid input passes unchanged');
      assert.deepEqual(parsedPage(JSON.parse(JSON.stringify(page))), page, 'idempotent through JSON');
    });
  }

  it('uses every v1 section type and every column type', () => {
    const used = new Set<string>();
    const visit = (section: Section): void => {
      used.add(section.typ);
      if (section.typ === 'dvojstlpec') [section.hlavny, section.bocny].forEach(visit);
    };
    for (const input of Object.values(strankyKniznice())) parsedPage(input).sekcie.forEach(visit);
    assert.deepEqual([...used].sort(), [...SECTION_TYPES].sort());
  });

  it('accepts the site data', () => {
    const site = parsedWeb(webKniznice());
    assertDeepFrozen(site);
    assert.ok(hasOnlyNullPrototypes(site));
    assert.deepEqual(plain(site), plain(webKniznice()));
    assert.deepEqual(parsedWeb(JSON.parse(JSON.stringify(site))), site);
  });

  it('reads every input property at most once, .length of arrays and the context included', () => {
    for (const input of [...Object.values(strankyKniznice()), webKniznice()]) {
      const reads = new Map<string, number>();
      const proxy = watched(input, reads);
      const context = watched({ languages: ['sk', 'cs', 'en'], defaultLanguage: 'sk', categories: 6 }, reads, 'context');
      if ('sekcie' in input) parsedPage(proxy, context as PageContext);
      else parsedWeb(proxy, context as PageContext);
      assert.deepEqual([...reads].filter(([, count]) => count > 1), [], 'no time-of-check/time-of-use gap');
      assert.ok(reads.has('root.sekcie.length') || reads.has('root.ponuka.length'), 'array lengths are watched');
      assert.equal(reads.get('context.languages.length'), 1);
    }
  });

  it('returns new objects that do not share anything with the input', () => {
    const input = strankyKniznice().domov;
    const page = parsedPage(input);
    ((input['sekcie'] as Json[])[0] as Json)['variant'] = 'periodikum';
    assert.equal(page.sekcie[0]?.typ === 'uvod' && page.sekcie[0].variant, 'delene');
  });
});

describe('parsePage – normalisation and structure', () => {
  it('normalises texts to NFC, links like ADR-0011 and localized keys to LANGUAGES order', () => {
    const page = parsedPage({
      schema: 1,
      sekcie: [intro({ nadpis: { en: 'Cafe\u0301', sk: 'Pa\u0301v' }, tlacidla: [{ odkaz: 'HTTPS://Example.COM/škola', text: sk('x') }] })],
    });
    assert.deepEqual(plain(page.sekcie[0]), {
      typ: 'uvod',
      nadpis: { sk: 'Páv', en: 'Café' },
      variant: 'jednoduchy',
      tlacidla: [{ odkaz: 'https://example.com/%C5%A1kola', text: { sk: 'x' } }],
    });
    assert.deepEqual(Object.keys(page.sekcie[0]?.nadpis ?? {}), ['sk', 'en']);
  });

  it('stores -0 as 0, so the result survives JSON unchanged', () => {
    const input = pageOf({ typ: 'kalendar', dotaz: { zdroj: 'udalosti' }, mesiace: -0 }, grid({ polozky: [{ nazov: sk('x'), kategoria: -0 }] }));
    const page = parsedPage(input);
    const [, calendar, cards] = page.sekcie;
    assert.ok(calendar?.typ === 'kalendar' && cards?.typ === 'mriezka');
    assert.ok(Object.is(calendar.mesiace, 0));
    assert.ok(Object.is(cards.polozky?.[0]?.kategoria, 0));
    assert.deepEqual(parsedPage(JSON.parse(JSON.stringify(page))), page);
    assert.ok(Object.is(readContext({ ...CONTEXT, categories: -0 }, true)?.categories, 0));
  });

  it('keeps emoji in short texts (presentation selector, keycap, ZWJ sequence)', () => {
    const nadpis = 'Čítame \u2764\uFE0F 1\uFE0F\u20E3 \u{1F469}\u200D\u{1F467} \u{1F3F3}\uFE0F\u200D\u{1F308}';
    const page = parsedPage(pageOf(call({ nadpis: sk(nadpis) })));
    assert.equal(page.sekcie[1]?.nadpis?.sk, nadpis);
  });

  it('accepts null-prototype input objects', () => {
    const bare = Object.assign(Object.create(null) as Json, { schema: 1, sekcie: [Object.assign(Object.create(null) as Json, intro())] });
    assert.equal(parsedPage(bare).sekcie.length, 1);
  });

  it('accepts limits exactly at the edge', () => {
    const items = Array.from({ length: PAGE_LIMITS.items }, (_, index) => ({ nazov: sk(`Karta ${index}`) }));
    const sections = Array.from({ length: PAGE_LIMITS.sections - 1 }, () => grid({ polozky: items }));
    assert.equal(parsedPage(pageOf(...sections)).sekcie.length, PAGE_LIMITS.sections);
    parsedPage(pageOf(grid({ nadpis: sk('x'.repeat(PAGE_LIMITS.titleLength)), minSirka: 400, maxStlpcov: 1 })));
    parsedPage(pageOf(list({ dotaz: { zdroj: 'oznamy', pocet: PAGE_LIMITS.queryCount } }), { typ: 'kalendar', dotaz: { zdroj: 'udalosti', pocet: 10 }, mesiace: 0 }));
  });

  it('allows contiguous groups, one-section groups and a frame only on the first section', () => {
    parsedPage(pageOf(call({ skupina: 'a', povrch: 'tlmeny', ram: 'okraj', sirkaPozadia: 'cela' }), call({ skupina: 'a' }), call({ skupina: 'b' }), call(), call({ skupina: 'c' })));
  });

  it('accepts category surfaces below the theme category count only', () => {
    parsedPage(pageOf(call({ povrch: 'kat-5' }), grid({ polozky: [{ nazov: sk('x'), kategoria: 5 }] })));
    assert.deepEqual(pageIssues(pageOf(call({ povrch: 'kat-0' })), { ...CONTEXT, categories: 0 }), [{ path: '/sekcie/1/povrch', code: 'category.outOfRange' }]);
  });

  it('resolves anchors to sections (nested too) and to headings of text sections', () => {
    parsedPage(
      pageOf(
        call({ tlacidla: [{ odkaz: '#s-vnoreny', text: sk('a') }, { odkaz: '#b-h1', text: sk('b') }], perex: { sk: [{ type: 'link', href: '#s-vnoreny', content: [text('c')] }] } }),
        columns(textSection({ sk: doc([heading('h1')]), en: doc([heading('h1')], 'en') }), list({ id: 'vnoreny' })),
        textSection({ sk: doc([heading('h2'), { id: 'p', type: 'paragraph', content: [{ type: 'link', href: '#b-h1', content: [text('hore')] }] }]) }),
      ),
    );
  });

  it('accepts decorative images and images with decorative: false', () => {
    const page = parsedPage(pageOf(grid({ polozky: [{ nazov: sk('a'), obrazok: image({ alt: undefined, decorative: true }) }, { nazov: sk('b'), obrazok: image({ decorative: false }) }] })));
    const section = page.sekcie[1];
    assert.ok(section?.typ === 'mriezka');
    assert.deepEqual(plain(section.polozky?.map((entry) => entry.obrazok)), [
      { subor: 'f-1', sirka: 800, vyska: 600, decorative: true },
      { subor: 'f-1', sirka: 800, vyska: 600, alt: { sk: 'Opis' } },
    ]);
  });

  it('works with a single-language portal', () => {
    const context: PageContext = { languages: ['en'], defaultLanguage: 'en', categories: 0 };
    parsedPage({ schema: 1, sekcie: [intro({ nadpis: { en: 'Home' } })] }, context);
  });

  it('creates every object without a prototype, also issues', () => {
    assert.ok(hasOnlyNullPrototypes(parsePage(pageOf({}), CONTEXT)));
    assert.ok(hasOnlyNullPrototypes(parseWeb({}, CONTEXT)));
  });

  it('ignores inherited properties (prototype pollution)', () => {
    const polluted = Object.prototype as Json;
    polluted['variant'] = 'periodikum';
    polluted['nadpis'] = { sk: 'podvrh' };
    polluted['sk'] = 'podvrh';
    try {
      assert.deepEqual(pageIssues({ schema: 1, sekcie: [{ typ: 'uvod', nadpis: { cs: 'x' } }] }), [
        { path: '/sekcie/0/nadpis/sk', code: 'language.defaultMissing' },
        { path: '/sekcie/0/variant', code: 'field.missing' },
      ]);
      assert.equal(Object.keys(parsedPage(pageOf())).length, 2);
    } finally {
      delete polluted['variant'];
      delete polluted['nadpis'];
      delete polluted['sk'];
    }
  });

  it('treats array holes as missing values, also with a polluted Object.prototype', () => {
    const polluted = Object.prototype as Json;
    const evil = { odkaz: 'https://evil.example', text: sk('Klikni') };
    const cases: [unknown, unknown, PageIssue][] = [
      [{ schema: 1, sekcie: [intro(), , call()] }, call({ tlacidla: [evil] }), { path: '/sekcie/1', code: 'field.missing' }],
      [pageOf(call({ tlacidla: [evil, , ] })), evil, { path: '/sekcie/1/tlacidla/1', code: 'field.missing' }],
    ];
    for (const [input, injected, expected] of cases) {
      polluted[1] = injected;
      try {
        assert.deepEqual(pageIssues(input), [expected]);
      } finally {
        delete polluted[1];
      }
    }
  });

  it('never throws, even for hostile objects', () => {
    const revoked = Proxy.revocable({}, {});
    revoked.revoke();
    const lying = new Proxy({}, { ownKeys: () => { throw new Error('boom'); } });
    const throwing = { schema: 1, get sekcie(): never { throw new Error('boom'); } };
    const throwingText = { typ: 'vyzva', tlacidla: [{ odkaz: '/', text: sk('x') }], get text(): never { throw new Error('x'); } };
    for (const input of [revoked.proxy, lying, throwing, pageOf(revoked.proxy), pageOf(throwingText)]) {
      assert.deepEqual(pageIssues(input), [{ path: '', code: 'document.unreadable' }]);
    }
    assert.deepEqual(webIssues({ schema: 1, get nazov(): never { throw new Error('x'); } }), [{ path: '', code: 'document.unreadable' }]);
  });

  it('keeps the registry, SECTION_TYPES and COLUMN_TYPES in sync and frozen', () => {
    assert.deepEqual(Object.keys(SECTIONS), [...SECTION_TYPES]);
    assert.ok(Object.isFrozen(SECTIONS));
    for (const type of SECTION_TYPES) {
      assert.ok(Object.isFrozen(SECTIONS[type]));
      assert.ok(Object.isFrozen(SECTIONS[type].fields));
    }
    assert.ok(COLUMN_TYPES.every((type) => (SECTION_TYPES as readonly string[]).includes(type)));
    assert.ok(!(COLUMN_TYPES as readonly string[]).includes('dvojstlpec'), 'nesting stays one level deep');
  });

  it('freezes every exported list, so changing an export cannot change validation', () => {
    for (const [name, value] of Object.entries(pageModel)) {
      if (typeof value === 'object') assert.ok(Object.isFrozen(value), name);
    }
    const attempts: (() => unknown)[] = [
      () => (COLUMN_TYPES as unknown as string[]).push('uvod'),
      () => (pageModel.ICONS as unknown as string[]).push('javascript:'),
      () => (SURFACES as unknown as string[]).push('cervena'),
      () => (pageModel.QUERY_SOURCES as unknown as string[]).push('heslá'),
      () => ((PAGE_LIMITS as unknown as Json)['sections'] = 10_000),
    ];
    for (const attempt of attempts) assert.throws(attempt, TypeError);
    assert.deepEqual(pageIssues(pageOf(columns(intro()))), [{ path: '/sekcie/1/hlavny/typ', code: 'section.childTypeInvalid' }]);
  });

  it('keeps the surface contract with ADR-0014', () => {
    assert.deepEqual(SURFACES, ['stranka', 'plocha', 'tlmeny', 'akcent-plocha', 'akcent', 'tmavy', 'varovanie', 'kat-0', 'kat-1', 'kat-2', 'kat-3', 'kat-4', 'kat-5', 'kat-6', 'kat-7']);
  });
});

describe('readContext()', () => {
  it('accepts a portal-like object and copies it', () => {
    const portal = { slug: 'kniznica', languages: ['sk', 'cs'], defaultLanguage: 'cs', categories: 8, name: {} };
    assert.deepEqual(plain(readContext(portal, true)), { languages: ['sk', 'cs'], defaultLanguage: 'cs', categories: 8 });
    assert.deepEqual(plain(readContext({ languages: ['en'], defaultLanguage: 'en' }, false)), { languages: ['en'], defaultLanguage: 'en', categories: 0 });
  });

  it('rejects unusable contexts for pages and site data', () => {
    const bad: unknown[] = [
      null,
      'sk',
      {},
      { ...CONTEXT, languages: [] },
      { ...CONTEXT, languages: ['sk', 'sk'] },
      { ...CONTEXT, languages: ['sk', 'cz'] },
      { ...CONTEXT, languages: ['sk', 'cs', 'en', 'hu'] },
      { ...CONTEXT, languages: 'sk' },
      { ...CONTEXT, defaultLanguage: 'hu' },
      { ...CONTEXT, languages: ['cs'], defaultLanguage: 'sk' },
      { ...CONTEXT, categories: 9 },
      { ...CONTEXT, categories: -1 },
      { ...CONTEXT, categories: 1.5 },
      { ...CONTEXT, categories: '6' },
      { languages: ['sk'], defaultLanguage: 'sk' },
      { ...CONTEXT, get categories(): never { throw new Error('x'); } },
    ];
    bad.forEach((context, index) => {
      assert.deepEqual(pageIssues(pageOf(), context as PageContext), [{ path: '', code: 'context.invalid' }], `context ${index}`);
    });
    assert.deepEqual(webIssues(webKniznice(), { languages: [], defaultLanguage: 'sk', categories: 0 }), [{ path: '', code: 'context.invalid' }]);
  });

  it('reads own fields and elements only (prototype pollution)', () => {
    const polluted = Object.prototype as Json;
    try {
      polluted['categories'] = 8;
      polluted['defaultLanguage'] = 'sk';
      polluted[1] = 'cs';
      assert.equal(readContext({ languages: ['sk'], defaultLanguage: 'sk' }, true), undefined);
      assert.equal(readContext({ languages: ['sk'], categories: 0 }, true), undefined);
      assert.equal(readContext({ languages: ['sk', , ], defaultLanguage: 'sk', categories: 0 }, true), undefined);
      assert.deepEqual(pageIssues(pageOf(), { languages: ['sk'], defaultLanguage: 'sk' } as unknown as PageContext), [{ path: '', code: 'context.invalid' }]);
    } finally {
      delete polluted['categories'];
      delete polluted['defaultLanguage'];
      delete polluted[1];
    }
  });
});

// Každý riadok: popis, vstup, očakávané chyby (presne). Na konci sa overí, že je pokrytý každý kód stránky.
// Each row: description, input, the exact expected issues. Finally every page issue code must be covered.
type Case = readonly [name: string, input: () => unknown, expected: readonly PageIssue[], context?: PageContext];
const at = (path: string, code: PageIssueCode): PageIssue => ({ path, code });
const s1 = '/sekcie/1';

const PAGE_CASES: readonly Case[] = [
  // Koreň a schéma / root and schema
  ['page is null', () => null, [at('', 'type.notObject')]],
  ['page is undefined', () => undefined, [at('', 'type.notObject')]],
  ['page is an array', () => [], [at('', 'type.notObject')]],
  ['page is a class instance', () => new Date(), [at('', 'type.notObject')]],
  ['missing schema', () => ({ sekcie: [] }), [at('/schema', 'field.missing')]],
  ['unsupported schema', () => ({ schema: 2, sekcie: [] }), [at('/schema', 'document.schemaUnsupported')]],
  ['schema as a string', () => ({ schema: '1', sekcie: [] }), [at('/schema', 'document.schemaUnsupported')]],
  ['missing sections', () => ({ schema: 1 }), [at('/sekcie', 'field.missing')]],
  ['sections is an object', () => ({ schema: 1, sekcie: {} }), [at('/sekcie', 'type.notArray')]],
  ['unknown page field', () => ({ ...pageOf(), tema: 'lyceum' }), [at('/tema', 'field.unknown')]],
  ['__proto__ key from JSON', () => JSON.parse('{"schema":1,"sekcie":[],"__proto__":{"x":1}}'), [at('/__proto__', 'field.unknown'), at('/sekcie', 'page.introCount')]],
  ['symbol key', () => ({ ...pageOf(), [Symbol('x')]: 1 }), [at('', 'field.unknown')]],
  ['too many sections', () => pageOf(...Array.from({ length: PAGE_LIMITS.sections }, () => call())), [at('/sekcie', 'page.tooManySections')]],
  ['no intro', () => ({ schema: 1, sekcie: [call()] }), [at('/sekcie', 'page.introCount')]],
  ['two intros', () => pageOf(intro()), [at('/sekcie', 'page.introCount')]],
  ['broken intro still counts as one', () => ({ schema: 1, sekcie: [intro({ variant: 'x' })] }), [at('/sekcie/0/variant', 'option.invalid')]],
  // Sekcia / section
  ['section is an array', () => pageOf([]), [at(s1, 'type.notObject')]],
  ['missing section type', () => pageOf({ nadpis: sk('x') }), [at(`${s1}/typ`, 'field.missing')]],
  [
    'section types outside v1 and prototype names',
    () => pageOf(...['hladanie', 'video', 'anketa', 'odber', 'constructor', '__proto__', 'Uvod', 5].map((typ) => ({ typ }))),
    [1, 2, 3, 4, 5, 6, 7, 8].map((index) => at(`/sekcie/${index}/typ`, 'section.typeUnknown')),
  ],
  ['unknown section field', () => pageOf(call({ style: 'color:red' })), [at(`${s1}/style`, 'field.unknown')]],
  ['field of another section type', () => pageOf(call({ karta: 'obalka' })), [at(`${s1}/karta`, 'field.unknown')]],
  ['unsafe key is not echoed', () => pageOf(call({ 'a/b<x>': 1 })), [at(s1, 'field.unknown')]],
  ['invalid section ids', () => pageOf(...['', '-a', 'a b', 's-é', 5].map((id) => call({ id }))), [1, 2, 3, 4, 5].map((index) => at(`/sekcie/${index}/id`, 'section.idInvalid'))],
  ['duplicate section ids', () => pageOf(call({ id: 'a' }), call({ id: 'a' })), [at('/sekcie/2/id', 'section.idDuplicate')]],
  ['duplicate section id in a column', () => pageOf(call({ id: 'a' }), columns(list({ id: 'a' }))), [at('/sekcie/2/hlavny/id', 'section.idDuplicate')]],
  ['missing intro heading', () => ({ schema: 1, sekcie: [{ typ: 'uvod', variant: 'jednoduchy' }] }), [at('/sekcie/0/nadpis', 'field.missing')]],
  ['missing variant', () => ({ schema: 1, sekcie: [{ typ: 'uvod', nadpis: sk('x') }] }), [at('/sekcie/0/variant', 'field.missing')]],
  ['unknown variant', () => pageOf(list({ variant: 'karty' })), [at(`${s1}/variant`, 'option.invalid')]],
  ['variant is a number', () => pageOf(list({ variant: 1 })), [at(`${s1}/variant`, 'type.notString')]],
  [
    'unknown shared options',
    () => pageOf(call({ povrch: 'cervena', ram: 'tien', sirkaPozadia: '100%', rozostup: 'obrovsky', pismo: 'Comic Sans' })),
    ['povrch', 'ram', 'sirkaPozadia', 'rozostup', 'pismo'].map((key) => at(`${s1}/${key}`, 'option.invalid')),
  ],
  ['CSS colour as a surface', () => pageOf(call({ povrch: '#ff0000' })), [at(`${s1}/povrch`, 'option.invalid')]],
  ['category surface beyond the theme', () => pageOf(call({ povrch: 'kat-6' })), [at(`${s1}/povrch`, 'category.outOfRange')]],
  ['category surface beyond eight', () => pageOf(call({ povrch: 'kat-8' })), [at(`${s1}/povrch`, 'option.invalid')]],
  // Varianty a polia, ktoré sem nepatria / variant-specific fields
  ['image on a simple intro', () => ({ schema: 1, sekcie: [intro({ obrazok: image() })] }), [at('/sekcie/0/obrazok', 'section.fieldNotAllowed')]],
  ['split intro needs an image', () => ({ schema: 1, sekcie: [intro({ variant: 'delene' })] }), [at('/sekcie/0/obrazok', 'field.missing')]],
  [
    'periodical fields on a split intro',
    () => ({ schema: 1, sekcie: [intro({ variant: 'delene', obrazok: image(), emblem: 'casopis', vydanie: sk('x'), podponuka: [] })] }),
    ['emblem', 'vydanie', 'podponuka'].map((key) => at(`/sekcie/0/${key}`, 'section.fieldNotAllowed')),
  ],
  [
    'split fields on a periodical',
    () => ({ schema: 1, sekcie: [intro({ variant: 'periodikum', obrazokStrana: 'vlavo', pomer: '1:1' })] }),
    [at('/sekcie/0/obrazokStrana', 'section.fieldNotAllowed'), at('/sekcie/0/pomer', 'section.fieldNotAllowed')],
  ],
  ['unknown variant does not add noise', () => ({ schema: 1, sekcie: [intro({ variant: 'video', obrazok: image(), emblem: 'kniha' })] }), [at('/sekcie/0/variant', 'option.invalid')]],
  [
    'initial on a panel',
    () => pageOf({ typ: 'zvyraznene', variant: 'panel', dotaz: { zdroj: 'kniha-mesiaca' }, iniciala: true }),
    [at(`${s1}/iniciala`, 'section.fieldNotAllowed')],
  ],
  // Dvojstĺpec / two columns
  ['group and background width in a column', () => pageOf(columns(list({ skupina: 'a', sirkaPozadia: 'cela' }))), [at(`${s1}/hlavny/sirkaPozadia`, 'section.fieldNotAllowed'), at(`${s1}/hlavny/skupina`, 'section.fieldNotAllowed')]],
  ['intro and call in columns', () => pageOf(columns(intro(), call())), [at(`${s1}/hlavny/typ`, 'section.childTypeInvalid'), at(`${s1}/bocny/typ`, 'section.childTypeInvalid')]],
  ['nested two columns', () => pageOf(columns(columns(list()))), [at(`${s1}/hlavny/typ`, 'section.nestedTooDeep')]],
  ['missing columns', () => pageOf({ typ: 'dvojstlpec', pomer: '1:1' }), [at(`${s1}/hlavny`, 'field.missing'), at(`${s1}/bocny`, 'field.missing')]],
  ['unknown column ratio', () => pageOf(columns(list(), list(), { pomer: '3:1' })), [at(`${s1}/pomer`, 'option.invalid')]],
  // Skupiny / groups
  ['non-contiguous group', () => pageOf(call({ skupina: 'a' }), call(), call({ skupina: 'a' })), [at('/sekcie/3/skupina', 'section.groupNotContiguous')]],
  ['group interrupted by another group', () => pageOf(call({ skupina: 'a' }), call({ skupina: 'b' }), call({ skupina: 'a' })), [at('/sekcie/3/skupina', 'section.groupNotContiguous')]],
  [
    'frame on a later group member',
    () => pageOf(call({ skupina: 'a' }), call({ skupina: 'a', povrch: 'tmavy', ram: 'okraj', sirkaPozadia: 'cela' })),
    ['povrch', 'ram', 'sirkaPozadia'].map((key) => at(`/sekcie/2/${key}`, 'section.fieldNotAllowed')),
  ],
  ['invalid group name', () => pageOf(call({ skupina: 'a b' })), [at(`${s1}/skupina`, 'option.invalid')]],
  ['unreadable section does not break a group', () => pageOf(call({ skupina: 'a' }), { typ: 'x', skupina: 'a' }, call({ skupina: 'a' })), [at('/sekcie/2/typ', 'section.typeUnknown')]],
  // Polia typov / type fields
  ['grid with items and a query', () => pageOf(grid({ dotaz: { zdroj: 'clanky' } })), [at(s1, 'fields.exactlyOne')]],
  ['grid with neither items nor a query', () => pageOf(grid({ polozky: undefined })), [at(s1, 'fields.exactlyOne')]],
  ['feature with neither item nor query', () => pageOf({ typ: 'zvyraznene', variant: 'velke' }), [at(s1, 'fields.exactlyOne')]],
  ['too many items', () => pageOf(grid({ polozky: Array.from({ length: PAGE_LIMITS.items + 1 }, () => ({ nazov: sk('x') })) })), [at(`${s1}/polozky`, 'items.countInvalid')]],
  ['empty item list', () => pageOf(grid({ polozky: [] })), [at(`${s1}/polozky`, 'items.countInvalid')]],
  ['items is a string', () => pageOf(grid({ polozky: 'karty' })), [at(`${s1}/polozky`, 'type.notArray')]],
  ['one step only', () => pageOf({ typ: 'cislovany-zoznam', variant: 'rebricek', polozky: [{ nazov: sk('x') }] }), [at(`${s1}/polozky`, 'items.countInvalid')]],
  ['three buttons', () => pageOf(call({ tlacidla: Array.from({ length: 3 }, () => ({ odkaz: '/', text: sk('x') })) })), [at(`${s1}/tlacidla`, 'items.countInvalid')]],
  ['call without buttons', () => pageOf(call({ tlacidla: [] })), [at(`${s1}/tlacidla`, 'items.countInvalid')]],
  ['unknown button kind', () => pageOf(call({ tlacidla: [{ odkaz: '/', text: sk('x'), druh: 'cerveny' }] })), [at(`${s1}/tlacidla/0/druh`, 'option.invalid')]],
  ['button with an action (not in v1)', () => pageOf(call({ tlacidla: [{ akcia: 'rezervovat', text: sk('x') }] })), [at(`${s1}/tlacidla/0/akcia`, 'field.unknown'), at(`${s1}/tlacidla/0/odkaz`, 'field.missing')]],
  ['unknown item field', () => pageOf(grid({ polozky: [{ nazov: sk('x'), svg: '<svg/>' }] })), [at(`${s1}/polozky/0/svg`, 'field.unknown')]],
  ['missing item name', () => pageOf(grid({ polozky: [{ ikona: 'kniha' }] })), [at(`${s1}/polozky/0/nazov`, 'field.missing')]],
  ['icons and motifs only from the built-in set', () => pageOf(grid({ polozky: [{ nazov: sk('x'), ikona: 'M0 0L10 10' }] }), call({ motiv: '/obrazky/x.svg' })), [at(`${s1}/polozky/0/ikona`, 'option.invalid'), at('/sekcie/2/motiv', 'option.invalid')]],
  [
    'invalid categories',
    () => pageOf(grid({ polozky: [-1, 1.5, '1', null].map((kategoria) => ({ nazov: sk('x'), kategoria })) })),
    [0, 1, 2, 3].map((index) => at(`${s1}/polozky/${index}/kategoria`, 'number.invalid')),
  ],
  ['category beyond the theme', () => pageOf(grid({ polozky: [{ nazov: sk('x'), kategoria: 6 }] })), [at(`${s1}/polozky/0/kategoria`, 'category.outOfRange')]],
  [
    'numbers out of range',
    () => pageOf(grid({ minSirka: 119, maxStlpcov: 7 }), grid({ minSirka: 401, maxStlpcov: 0 }), grid({ minSirka: '200px', maxStlpcov: 2.5 })),
    [1, 2, 3].flatMap((index) => [at(`/sekcie/${index}/minSirka`, 'number.invalid'), at(`/sekcie/${index}/maxStlpcov`, 'number.invalid')]),
  ],
  ['boolean as a string', () => pageOf(list({ filtre: 'ano' })), [at(`${s1}/filtre`, 'type.notBoolean')]],
  ['daily sources', () => pageOf({ typ: 'pas-dnes', zdroje: ['meniny', 'kviz', 'meniny'] }), [at(`${s1}/zdroje/1`, 'option.invalid')]],
  ['duplicate daily source', () => pageOf({ typ: 'pas-dnes', zdroje: ['meniny', 'citat-dna', 'meniny'] }), [at(`${s1}/zdroje/2`, 'option.duplicate')]],
  ['no daily source', () => pageOf({ typ: 'pas-dnes', zdroje: [] }), [at(`${s1}/zdroje`, 'items.countInvalid')]],
  ['five sources in the daily strip', () => pageOf({ typ: 'pas-dnes', zdroje: DAILY_SOURCES.slice(0, 5) }), [at(`${s1}/zdroje`, 'items.countInvalid')]],
  ['daily section without a source', () => pageOf({ typ: 'dnes', zdroje: [] }), [at(`${s1}/zdroje`, 'items.countInvalid')]],
  ['daily section with a repeated source', () => pageOf({ typ: 'dnes', zdroje: ['meniny', 'meniny'] }), [at(`${s1}/zdroje/1`, 'option.duplicate')]],
  ['daily section with an unknown source and field', () => pageOf({ typ: 'dnes', zdroje: ['meniny', 'pocasie'], datum: '2026-12-22' }), [at(`${s1}/datum`, 'field.unknown'), at(`${s1}/zdroje/1`, 'option.invalid')]],
  // Dotazy / queries
  ['missing query', () => pageOf(list({ dotaz: undefined })), [at(`${s1}/dotaz`, 'field.missing')]],
  ['unknown query source', () => pageOf(list({ dotaz: { zdroj: 'najcitanejsie' } })), [at(`${s1}/dotaz/zdroj`, 'option.invalid')]],
  ['query source of another type', () => pageOf({ typ: 'kalendar', dotaz: { zdroj: 'clanky' } }), [at(`${s1}/dotaz/zdroj`, 'option.invalid')]],
  [
    'query options',
    () => pageOf(list({ dotaz: { zdroj: 'clanky', poradie: 'nahodne', filter: '../x', pocet: PAGE_LIMITS.queryCount + 1, sql: 'DROP' } })),
    [at(`${s1}/dotaz/sql`, 'field.unknown'), at(`${s1}/dotaz/filter`, 'option.invalid'), at(`${s1}/dotaz/poradie`, 'option.invalid'), at(`${s1}/dotaz/pocet`, 'number.invalid')],
  ],
  [
    'query counts per type',
    () => pageOf({ typ: 'kalendar', dotaz: { zdroj: 'udalosti', pocet: 11 }, mesiace: 4 }, { typ: 'zvyraznene', variant: 'panel', dotaz: { zdroj: 'kniha-mesiaca', pocet: 2 } }, list({ dotaz: { zdroj: 'clanky', pocet: 0 } })),
    [at(`${s1}/dotaz/pocet`, 'number.invalid'), at(`${s1}/mesiace`, 'number.invalid'), at('/sekcie/2/dotaz/pocet', 'number.invalid'), at('/sekcie/3/dotaz/pocet', 'number.invalid')],
  ],
  // Tabuľka / table
  ['table columns', () => pageOf({ typ: 'tabulka', popis: sk('x'), stlpce: ['nazov'], dotaz: { zdroj: 'materialy' } }), [at(`${s1}/stlpce`, 'items.countInvalid')]],
  ['duplicate table column', () => pageOf({ typ: 'tabulka', popis: sk('x'), stlpce: ['nazov', 'typ', 'nazov'], dotaz: { zdroj: 'materialy' } }), [at(`${s1}/stlpce/2`, 'option.duplicate')]],
  [
    'secondary columns outside the table',
    () => pageOf({ typ: 'tabulka', popis: sk('x'), stlpce: ['nazov', 'typ'], vedlajsie: ['subor'], dotaz: { zdroj: 'materialy' } }),
    [at(`${s1}/vedlajsie/0`, 'option.invalid')],
  ],
  [
    'every column secondary',
    () => pageOf({ typ: 'tabulka', popis: sk('x'), stlpce: ['nazov', 'typ'], vedlajsie: ['typ', 'nazov'], dotaz: { zdroj: 'materialy' } }),
    [at(`${s1}/vedlajsie`, 'items.countInvalid')],
  ],
  ['table without a caption', () => pageOf({ typ: 'tabulka', stlpce: ['nazov', 'typ'], dotaz: { zdroj: 'materialy' } }), [at(`${s1}/popis`, 'field.missing')]],
  [
    'a table with an unknown variant adds no noise about fields',
    () => pageOf(timetable({ variant: 'graf' }), { typ: 'tabulka', variant: 5, popis: sk('x'), stlpce: ['nazov', 'typ'], dotaz: { zdroj: 'materialy' } }),
    [at(`${s1}/variant`, 'option.invalid'), at('/sekcie/2/variant', 'type.notString')],
  ],
  ['materials columns are still required without a variant', () => pageOf({ typ: 'tabulka', popis: sk('x') }), [at(`${s1}/stlpce`, 'field.missing'), at(`${s1}/dotaz`, 'field.missing')]],
  [
    'timetable fields in a materials table and the other way round',
    () => pageOf(
      { typ: 'tabulka', variant: 'materialy', popis: sk('x'), stlpce: ['nazov', 'typ'], dotaz: { zdroj: 'materialy' }, hlavicky: [sk('Po')], riadky: [] },
      timetable({ stlpce: ['nazov', 'typ'], vedlajsie: ['typ'], dotaz: { zdroj: 'materialy' } }),
    ),
    [
      at(`${s1}/hlavicky`, 'section.fieldNotAllowed'),
      at(`${s1}/riadky`, 'section.fieldNotAllowed'),
      at('/sekcie/2/stlpce', 'section.fieldNotAllowed'),
      at('/sekcie/2/vedlajsie', 'section.fieldNotAllowed'),
      at('/sekcie/2/dotaz', 'section.fieldNotAllowed'),
    ],
  ],
  ['timetable without headers and rows', () => pageOf({ typ: 'tabulka', variant: 'rozvrh', popis: sk('x') }), [at(`${s1}/hlavicky`, 'field.missing'), at(`${s1}/riadky`, 'field.missing')]],
  [
    'timetable rows need exactly one cell per column, a free slot is an explicit null',
    () => pageOf(timetable({ riadky: [{ nazov: sk('1.'), bunky: [null] }, { nazov: sk('2.'), bunky: [null, null, null] }, { nazov: sk('3.'), bunky: [null, undefined] }, { nazov: sk('4.'), bunky: [null, {}] }] })),
    [
      at(`${s1}/riadky/0/bunky`, 'items.countInvalid'),
      at(`${s1}/riadky/1/bunky`, 'items.countInvalid'),
      at(`${s1}/riadky/2/bunky/1`, 'field.missing'),
      at(`${s1}/riadky/3/bunky/1/nazov`, 'field.missing'),
    ],
  ],
  [
    'timetable sizes and cell fields',
    () => pageOf(
      timetable({ hlavicky: Array.from({ length: PAGE_LIMITS.timetableColumns + 1 }, () => sk('Po')) }),
      timetable({ riadky: Array.from({ length: PAGE_LIMITS.timetableRows + 1 }, () => ({ nazov: sk('1.'), bunky: [null, null] })) }),
      timetable({ hlavicky: [] }),
      timetable({ riadky: [{ nazov: sk('1.'), bunky: [lesson({ kategoria: 6, ucitel: 'x' }), null] }] }),
    ),
    [
      at(`${s1}/hlavicky`, 'items.countInvalid'),
      at('/sekcie/2/riadky', 'items.countInvalid'),
      at('/sekcie/3/hlavicky', 'items.countInvalid'),
      at('/sekcie/4/riadky/0/bunky/0/ucitel', 'field.unknown'),
      at('/sekcie/4/riadky/0/bunky/0/kategoria', 'category.outOfRange'),
    ],
  ],
  // Úvod na pozadí a typografický, mozaika a čiary / background and typographic intros, mosaic and ruled cells
  ['background intro needs an image', () => ({ schema: 1, sekcie: [intro({ variant: 'na-pozadi' })] }), [at('/sekcie/0/obrazok', 'field.missing')]],
  [
    'background intro has no frame, group or fields of other variants',
    () => ({ schema: 1, sekcie: [intro({ variant: 'na-pozadi', obrazok: image(), ram: 'okraj', skupina: 'a', obrazokStrana: 'vlavo', pomer: '1:1', emblem: 'kniha' })] }),
    [
      at('/sekcie/0/ram', 'section.fieldNotAllowed'),
      at('/sekcie/0/skupina', 'section.fieldNotAllowed'),
      at('/sekcie/0/obrazokStrana', 'section.fieldNotAllowed'),
      at('/sekcie/0/pomer', 'section.fieldNotAllowed'),
      at('/sekcie/0/emblem', 'section.fieldNotAllowed'),
    ],
  ],
  [
    'background video and overlay are not part of the model',
    () => ({ schema: 1, sekcie: [intro({ variant: 'na-pozadi', obrazok: image(), video: 'v', prekrytie: 0.5 })] }),
    [at('/sekcie/0/video', 'field.unknown'), at('/sekcie/0/prekrytie', 'field.unknown')],
  ],
  ['image on a typographic intro', () => ({ schema: 1, sekcie: [intro({ variant: 'typograficky', obrazok: image() })] }), [at('/sekcie/0/obrazok', 'section.fieldNotAllowed')]],
  [
    'mosaic with book covers or widths',
    () => pageOf(grid({ karta: 'obalka', rozvrhnutie: 'mozaika' }), grid({ karta: 'obalka-vedla', rozvrhnutie: 'mozaika' }), grid({ rozvrhnutie: 'mozaika', minSirka: 200, maxStlpcov: 3 })),
    [
      at(`${s1}/rozvrhnutie`, 'option.invalid'),
      at('/sekcie/2/rozvrhnutie', 'option.invalid'),
      at('/sekcie/3/minSirka', 'section.fieldNotAllowed'),
      at('/sekcie/3/maxStlpcov', 'section.fieldNotAllowed'),
    ],
  ],
  ['unknown grid gaps', () => pageOf(grid({ medzery: '4px solid red' })), [at(`${s1}/medzery`, 'option.invalid')]],
  // Fakty, galéria, kvíz / facts, gallery, quiz
  ['facts without a variant or items', () => pageOf({ typ: 'fakty' }), [at(`${s1}/variant`, 'field.missing'), at(`${s1}/polozky`, 'field.missing')]],
  [
    'fact counts, value length and fields',
    () => pageOf(
      facts({ polozky: [] }),
      facts({ polozky: Array.from({ length: PAGE_LIMITS.items + 1 }, () => ({ hodnota: sk('5'), nazov: sk('dní') })) }),
      facts({ variant: 'casova-os' }),
      facts({ polozky: [{ hodnota: sk('9'.repeat(PAGE_LIMITS.factLength + 1)), nazov: sk('x'), farba: 'red' }, { hodnota: 1935, nazov: sk('x') }] }),
    ),
    [
      at(`${s1}/polozky`, 'items.countInvalid'),
      at('/sekcie/2/polozky', 'items.countInvalid'),
      at('/sekcie/3/polozky', 'items.countInvalid'),
      at('/sekcie/4/polozky/0/farba', 'field.unknown'),
      at('/sekcie/4/polozky/0/hodnota/sk', 'text.tooLong'),
      at('/sekcie/4/polozky/1/hodnota', 'type.notObject'),
    ],
  ],
  ['empty and oversized galleries', () => pageOf(gallery(), gallery(...Array.from({ length: PAGE_LIMITS.items + 1 }, () => ({ obrazok: image() })))), [at(`${s1}/polozky`, 'items.countInvalid'), at('/sekcie/2/polozky', 'items.countInvalid')]],
  [
    'gallery images need alt or decorative, larger files are ids and never decorative',
    () => pageOf(gallery(
      { obrazok: image({ alt: undefined }) },
      { autor: sk('x') },
      { obrazok: image(), vacsi: 'https://evil.example/x.png' },
      { obrazok: image({ alt: undefined, decorative: true }), vacsi: 'f-2' },
      { obrazok: image(), href: 'javascript:alert(1)' },
    )),
    [
      at(`${s1}/polozky/0/obrazok/alt`, 'image.altMissing'),
      at(`${s1}/polozky/1/obrazok`, 'field.missing'),
      at(`${s1}/polozky/2/vacsi`, 'image.fileInvalid'),
      at(`${s1}/polozky/3/vacsi`, 'section.fieldNotAllowed'),
      at(`${s1}/polozky/4/href`, 'field.unknown'),
    ],
  ],
  ['quiz without questions and with eleven', () => pageOf(quiz(), quiz(...Array.from({ length: PAGE_LIMITS.questions + 1 }, () => question()))), [at(`${s1}/otazky`, 'items.countInvalid'), at('/sekcie/2/otazky', 'items.countInvalid')]],
  [
    'quiz options and the correct answer',
    () => pageOf(quiz(
      question({ moznosti: [sk('Áno')] }),
      question({ moznosti: Array.from({ length: PAGE_LIMITS.questionOptions + 1 }, (_, index) => sk(`${index}`)) }),
      question({ spravna: 2 }),
      question({ spravna: -1 }),
      question({ spravna: '1' }),
      question({ spravna: undefined, body: 5 }),
      question({ moznosti: [{ sk: 'Áno', en: 'Yes' }, { sk: 'Nie', en: 'Yes' }, sk('Áno')] }),
      question({ otazka: sk('x'.repeat(PAGE_LIMITS.questionLength + 1)) }),
    )),
    [
      at(`${s1}/otazky/0/moznosti`, 'items.countInvalid'),
      at(`${s1}/otazky/1/moznosti`, 'items.countInvalid'),
      at(`${s1}/otazky/2/spravna`, 'number.invalid'),
      at(`${s1}/otazky/3/spravna`, 'number.invalid'),
      at(`${s1}/otazky/4/spravna`, 'number.invalid'),
      at(`${s1}/otazky/5/body`, 'field.unknown'),
      at(`${s1}/otazky/5/spravna`, 'field.missing'),
      at(`${s1}/otazky/6/moznosti/1/en`, 'option.duplicate'),
      at(`${s1}/otazky/6/moznosti/2/sk`, 'option.duplicate'),
      at(`${s1}/otazky/7/otazka/sk`, 'text.tooLong'),
    ],
  ],
  [
    // Strážca N3: česká stránka by ukázala A aj B „Slnko“ – druhé je náhrada zo slovenčiny. / A fallback repeats a translation.
    'quiz options that look the same once fallbacks and white space are applied',
    () => pageOf(
      quiz(question({ moznosti: [{ sk: 'Mesiac', cs: 'Slnko' }, sk('Slnko')] })),
      quiz(question({ moznosti: [sk('Slnko'), { sk: 'Mesiac', en: 'Slnko' }] })),
      quiz(question({ moznosti: [sk('5 km'), sk('5\u00A0km'), sk('5  km ')] })),
      quiz(question({ moznosti: [{ sk: 'Áno', en: 'Yes' }, { sk: 'Nie', en: 'Yes ' }] })),
    ),
    [
      at(`${s1}/otazky/0/moznosti/1/cs`, 'option.duplicate'),
      at('/sekcie/2/otazky/0/moznosti/1/en', 'option.duplicate'),
      at('/sekcie/3/otazky/0/moznosti/1/sk', 'option.duplicate'),
      at('/sekcie/3/otazky/0/moznosti/2/sk', 'option.duplicate'),
      at('/sekcie/4/otazky/0/moznosti/1/en', 'option.duplicate'),
    ],
  ],
  [
    'quiz options are compared only in the languages of the portal',
    () => ({ schema: 1, sekcie: [intro(), quiz(question({ moznosti: [sk('Slnko'), sk('slnko')] })), quiz(question({ moznosti: [sk('A'), sk('A')] }))] }),
    [at('/sekcie/2/otazky/0/moznosti/1/sk', 'option.duplicate')],
    { ...CONTEXT, languages: ['sk'] },
  ],
  [
    'anchors inside the new types are checked too',
    () => {
      const anchor = sk([{ type: 'link', href: '#s-x', content: [text('x')] }]);
      return pageOf(facts({ polozky: [{ hodnota: sk('5'), nazov: sk('dní'), popis: anchor }] }), gallery({ obrazok: image({ popis: anchor }) }), quiz(question({ vysvetlenie: anchor })));
    },
    [
      at(`${s1}/polozky/0/popis/sk/0/href`, 'link.anchorMissing'),
      at('/sekcie/2/polozky/0/obrazok/popis/sk/0/href', 'link.anchorMissing'),
      at('/sekcie/3/otazky/0/vysvetlenie/sk/0/href', 'link.anchorMissing'),
    ],
  ],
  ['new types are not allowed as columns yet', () => pageOf(columns(facts(), quiz(question()))), [at(`${s1}/hlavny/typ`, 'section.childTypeInvalid'), at(`${s1}/bocny/typ`, 'section.childTypeInvalid')]],
  // Texty a jazyky / texts and languages
  ['localized text is a string', () => pageOf(call({ nadpis: 'Ahoj' })), [at(`${s1}/nadpis`, 'type.notObject')]],
  ['missing default language', () => pageOf(call({ nadpis: { cs: 'Ahoj' } })), [at(`${s1}/nadpis/sk`, 'language.defaultMissing')]],
  ['language outside the portal', () => pageOf(call({ nadpis: { sk: 'Ahoj', en: 'Hi' } })), [at(`${s1}/nadpis/en`, 'language.notInPortal')], { ...CONTEXT, languages: ['sk', 'cs'] }],
  ['unknown language key', () => pageOf(call({ nadpis: { sk: 'Ahoj', cz: 'Ahoj', hu: 'Szia' } })), [at(`${s1}/nadpis/cz`, 'field.unknown'), at(`${s1}/nadpis/hu`, 'field.unknown')]],
  ['blank heading', () => pageOf(call({ nadpis: sk(' \u200B\u3164') })), [at(`${s1}/nadpis/sk`, 'text.empty')]],
  ['heading too long', () => pageOf(call({ nadpis: sk('x'.repeat(PAGE_LIMITS.titleLength + 1)) })), [at(`${s1}/nadpis/sk`, 'text.tooLong')]],
  ['label too long', () => pageOf(call({ nadtitulok: sk('x'.repeat(PAGE_LIMITS.labelLength + 1)) })), [at(`${s1}/nadtitulok/sk`, 'text.tooLong')]],
  ['line break and bidi in a heading', () => pageOf(call({ nadpis: { sk: 'a\nb', cs: 'gpj.\u202Eexe' } })), [at(`${s1}/nadpis/sk`, 'text.forbiddenChar'), at(`${s1}/nadpis/cs`, 'text.forbiddenChar')]],
  ['31 combining marks', () => pageOf(call({ nadpis: sk(`x${'\u0301'.repeat(31)}`) })), [at(`${s1}/nadpis/sk`, 'text.combiningRunTooLong')]],
  [
    'hidden characters in short texts',
    () => pageOf(call({ nadpis: { sk: 'Kni\u00ADžnica', cs: 'Knihovna\u200B', en: 'Libr\u2060ary' }, nadtitulok: sk('a\u3164b') }), call({ nadpis: sk('Ahoj\u200D'), tlacidla: [{ odkaz: '/', text: sk('\u2800x') }] })),
    [
      at(`${s1}/nadpis/sk`, 'text.forbiddenChar'),
      at(`${s1}/nadpis/cs`, 'text.forbiddenChar'),
      at(`${s1}/nadpis/en`, 'text.forbiddenChar'),
      at(`${s1}/nadtitulok/sk`, 'text.forbiddenChar'),
      at('/sekcie/2/nadpis/sk', 'text.forbiddenChar'),
      at('/sekcie/2/tlacidla/0/text/sk', 'text.forbiddenChar'),
    ],
  ],
  [
    'a hidden payload after a short text',
    () => pageOf(call({ nadpis: sk(`Knižnica\u200B${'\uFE00\uFE01\uFE0F'.repeat(5)}`), nadtitulok: sk('Novinky\u{E0100}\u{E0101}'), perex: sk([text('Ahoj\u2062\u2064')]) })),
    [at(`${s1}/nadpis/sk`, 'text.forbiddenChar'), at(`${s1}/nadtitulok/sk`, 'text.forbiddenChar'), at(`${s1}/perex/sk/0/text`, 'text.forbiddenChar')],
  ],
  [
    'unassigned ignorable characters in long and short texts',
    () => pageOf(call({ perex: sk([text('Ahoj\u{E0080}\u{E0FFF}')]), text: sk([text('x\u{1D173}')]), nadpis: sk('Novinky\u{1BCA0}') })),
    [at(`${s1}/nadpis/sk`, 'text.forbiddenChar'), at(`${s1}/perex/sk/0/text`, 'text.forbiddenChar'), at(`${s1}/text/sk/0/text`, 'text.forbiddenChar')],
  ],
  ['hidden character in alt text', () => pageOf(grid({ polozky: [{ nazov: sk('a'), obrazok: image({ alt: sk('Opis\u200B') }) }] })), [at(`${s1}/polozky/0/obrazok/alt/sk`, 'text.forbiddenChar')]],
  ['heading is a number', () => pageOf(call({ nadpis: sk(5) })), [at(`${s1}/nadpis/sk`, 'type.notString')]],
  ['blank inline text', () => pageOf(call({ text: sk([text(' ')]) })), [at(`${s1}/text/sk`, 'content.empty')]],
  ['HTML as inline text', () => pageOf(call({ text: sk('<b>x</b>') })), [at(`${s1}/text/sk`, 'type.notArray')]],
  ['inline rules of ADR-0011 apply', () => pageOf(call({ perex: sk([{ type: 'html', html: '<script>' }]) })), [at(`${s1}/perex/sk/0/type`, 'inline.typeUnknown')]],
  // Odkazy / links
  ['javascript link', () => pageOf(call({ tlacidla: [{ odkaz: 'JavaScript:alert(1)', text: sk('x') }] })), [at(`${s1}/tlacidla/0/odkaz`, 'link.schemeNotAllowed')]],
  ['protocol-relative link', () => pageOf(call({ tlacidla: [{ odkaz: '//evil.example', text: sk('x') }] })), [at(`${s1}/tlacidla/0/odkaz`, 'link.invalid')]],
  ['link too long', () => pageOf(call({ tlacidla: [{ odkaz: `/${'a'.repeat(LIMITS.urlLength)}`, text: sk('x') }] })), [at(`${s1}/tlacidla/0/odkaz`, 'link.tooLong')]],
  ['link is a number', () => pageOf(call({ tlacidla: [{ odkaz: 5, text: sk('x') }] })), [at(`${s1}/tlacidla/0/odkaz`, 'type.notObject')]],
  [
    'invalid internal pages',
    () => pageOf(call({ tlacidla: [{ odkaz: { stranka: '../admin' }, text: sk('x') }, { odkaz: { stranka: 5 }, text: sk('y') }] })),
    [at(`${s1}/tlacidla/0/odkaz/stranka`, 'link.pageInvalid'), at(`${s1}/tlacidla/1/odkaz/stranka`, 'link.pageInvalid')],
  ],
  ['internal page with extra fields', () => pageOf(call({ tlacidla: [{ odkaz: { stranka: 'a', url: 'https://x' }, text: sk('x') }] })), [at(`${s1}/tlacidla/0/odkaz/url`, 'field.unknown')]],
  ['internal page without id', () => pageOf(call({ tlacidla: [{ odkaz: {}, text: sk('x') }] })), [at(`${s1}/tlacidla/0/odkaz/stranka`, 'field.missing')]],
  [
    'anchors without a target',
    () => pageOf(call({ tlacidla: [{ odkaz: '#s-nikde', text: sk('a') }, { odkaz: '#obsah', text: sk('b') }], perex: sk([{ type: 'link', href: '#b-nic', content: [text('c')] }]) })),
    [at(`${s1}/perex/sk/0/href`, 'link.anchorMissing'), at(`${s1}/tlacidla/0/odkaz`, 'link.anchorMissing'), at(`${s1}/tlacidla/1/odkaz`, 'link.anchorMissing')],
  ],
  ['anchor in a document without a target', () => pageOf(textSection(sk(doc([{ id: 'p', type: 'paragraph', content: [{ type: 'link', href: '#s-x', content: [text('x')] }] }])))), [at(`${s1}/dokument/sk/blocks/0/content/0/href`, 'link.anchorMissing')]],
  [
    'anchors are checked in every block type of a document',
    () => {
      const anchor = (label: string): Json[] => [text(label), { type: 'link', href: '#s-x', content: [text('x'), { type: 'break' }] }];
      return pageOf(
        textSection(
          sk(
            doc([
              { id: 'l', type: 'list', ordered: false, items: [{ content: anchor('a'), list: { ordered: true, items: [{ content: anchor('b') }] } }] },
              { id: 'i', type: 'image', file: 'f', width: 1, height: 1, alt: 'Opis', caption: anchor('c') },
              { id: 'd', type: 'image', file: 'f', width: 1, height: 1, decorative: true },
              { id: 'q', type: 'quote', content: [text('Citát')], source: anchor('d') },
              { id: 'r', type: 'divider' },
            ]),
          ),
        ),
      );
    },
    [
      at(`${s1}/dokument/sk/blocks/0/items/0/content/1/href`, 'link.anchorMissing'),
      at(`${s1}/dokument/sk/blocks/0/items/0/list/items/0/content/1/href`, 'link.anchorMissing'),
      at(`${s1}/dokument/sk/blocks/1/caption/1/href`, 'link.anchorMissing'),
      at(`${s1}/dokument/sk/blocks/3/source/1/href`, 'link.anchorMissing'),
    ],
  ],
  // Obrázky / images
  [
    'image rules of ADR-0011',
    () => pageOf(grid({ polozky: [
      { nazov: sk('a'), obrazok: image({ subor: '../x', sirka: 0, vyska: 1.5 }) },
      { nazov: sk('b'), obrazok: image({ alt: undefined }) },
      { nazov: sk('c'), obrazok: image({ decorative: true }) },
      { nazov: sk('d'), obrazok: image({ alt: sk('\u200B') }) },
      { nazov: sk('e'), obrazok: { alt: sk('x') } },
    ] })),
    [
      at(`${s1}/polozky/0/obrazok/subor`, 'image.fileInvalid'),
      at(`${s1}/polozky/0/obrazok/sirka`, 'image.sizeInvalid'),
      at(`${s1}/polozky/0/obrazok/vyska`, 'image.sizeInvalid'),
      at(`${s1}/polozky/1/obrazok/alt`, 'image.altMissing'),
      at(`${s1}/polozky/2/obrazok/alt`, 'image.altWithDecorative'),
      at(`${s1}/polozky/3/obrazok/alt/sk`, 'image.altMissing'),
      at(`${s1}/polozky/4/obrazok/subor`, 'field.missing'),
      at(`${s1}/polozky/4/obrazok/sirka`, 'field.missing'),
      at(`${s1}/polozky/4/obrazok/vyska`, 'field.missing'),
    ],
  ],
  ['image URL instead of a file id', () => pageOf(grid({ polozky: [{ nazov: sk('a'), obrazok: image({ subor: 'https://evil.example/x.png' }) }] })), [at(`${s1}/polozky/0/obrazok/subor`, 'image.fileInvalid')]],
  // Sekcia text / text section
  ['document rules of ADR-0011 apply', () => pageOf(textSection(sk(doc([{ id: 'a', type: 'html' }])))), [at(`${s1}/dokument/sk/blocks/0/type`, 'block.typeUnknown')]],
  ['unreadable document', () => pageOf(textSection(sk({ schema: 1, language: 'sk', get blocks(): never { throw new Error('x'); } }))), [at('', 'document.unreadable')]],
  ['document language differs from its key', () => pageOf(textSection({ sk: doc([], 'cs') })), [at(`${s1}/dokument/sk/language`, 'language.mismatch')]],
  [
    'heading ids repeat across text sections',
    () => pageOf(textSection(sk(doc([heading('a')]))), columns(textSection({ sk: doc([heading('b')]), en: doc([heading('a')], 'en') }))),
    [at('/sekcie/2/hlavny/dokument/en/blocks/0/id', 'block.idDuplicate')],
  ],
  // Limity celej stránky / whole-page limits
  ['too many characters on the page', () => pageOf(call({ perex: sk(Array.from({ length: 60 }, () => text('x'.repeat(9000)))) })), [at('', 'document.tooLarge')]],
  [
    'documents count towards the page limit',
    () => pageOf(call({ perex: sk(Array.from({ length: 20 }, () => text('x'.repeat(9000)))) }), textSection(sk(doc(Array.from({ length: 40 }, (_, index) => ({ id: `p${index}`, type: 'paragraph', content: [text('y'.repeat(9000))] })))))),
    [at('', 'document.tooLarge')],
  ],
  [
    'too many issues',
    () => pageOf(grid({ polozky: Array.from({ length: 12 }, () => ({ nazov: sk('x'), a: 1, b: 1, c: 1, d: 1, e: 1, f: 1, g: 1, h: 1, i: 1, j: 1 })) })),
    [
      ...Array.from({ length: LIMITS.issues }, (_, index) => at(`${s1}/polozky/${Math.floor(index / 10)}/${'abcdefghij'.charAt(index % 10)}`, 'field.unknown')),
      at('', 'document.tooManyIssues'),
    ],
  ],
];

describe('parsePage – issues', () => {
  const covered = new Set<PageIssueCode>();
  for (const [name, input, expected, context] of PAGE_CASES) {
    it(name, () => {
      assert.deepEqual(pageIssues(input(), context), expected);
      for (const issue of expected) covered.add(issue.code);
    });
  }

  it('applies the page limits while reading documents, across languages', () => {
    const big = (language: string): Json => doc(Array.from({ length: 30 }, (_, index) => ({ id: `p${index}`, type: 'paragraph', content: [text('x'.repeat(9000))] })), language);
    let touched = false;
    const third = new Proxy(big('en'), { get: (target, key, receiver): unknown => { touched = true; return Reflect.get(target, key, receiver); } });
    assert.deepEqual(pageIssues(pageOf(textSection({ sk: big('sk'), cs: big('cs'), en: third }))), [at('', 'document.tooLarge')]);
    assert.equal(touched, false, 'the third document must not be read once the limit is exceeded');
  });

  it('stops at the issue limit also inside reused ADR-0011 rules', () => {
    const issues = pageIssues(pageOf(call({ perex: sk(Array.from({ length: 150 }, () => ({ type: 'x' }))) })));
    assert.equal(issues.length, LIMITS.issues + 1);
    assert.deepEqual(issues.at(-1), at('', 'document.tooManyIssues'));
    assert.equal(issues.filter((issue) => issue.code === 'document.tooManyIssues').length, 1);
  });

  it('rejects huge arrays before reading them', () => {
    const huge = new Array<unknown>(10_000_000);
    assert.deepEqual(pageIssues({ schema: 1, sekcie: huge }), [at('/sekcie', 'page.tooManySections')]);
    assert.deepEqual(pageIssues(pageOf(grid({ polozky: huge }))), [at(`${s1}/polozky`, 'items.countInvalid')]);
  });

  it('returns frozen issue lists', () => {
    const result = parsePage(null, CONTEXT);
    assert.ok(!result.ok);
    assertDeepFrozen(result);
  });

  it('covers every page issue code with pages and site data', () => {
    for (const [, input, expected, context] of WEB_CASES) {
      assert.deepEqual(webIssues(input(), context), expected);
      for (const issue of expected) covered.add(issue.code);
    }
    covered.add('context.invalid'); // readContext() má vlastné testy vyššie / tested above
    assert.deepEqual([...PAGE_ISSUE_CODES].filter((code) => !covered.has(code)), [], 'every page issue code needs a test case');
  });
});

const WEB_CASES: readonly Case[] = [
  ['site data is null', () => null, [at('', 'type.notObject')]],
  ['unsupported schema', () => web({ schema: 2 }), [at('/schema', 'document.schemaUnsupported')]],
  [
    'platform links cannot be part of the data',
    () => web({ pristupnost: '/x', copyright: 'x', povinneOdkazy: false }),
    [at('/pristupnost', 'field.unknown'), at('/copyright', 'field.unknown'), at('/povinneOdkazy', 'field.unknown')],
  ],
  ['missing name and menu', () => ({ schema: 1 }), [at('/nazov', 'field.missing'), at('/ponuka', 'field.missing')]],
  ['empty menu', () => web({ ponuka: [] }), [at('/ponuka', 'items.countInvalid')]],
  ['too many menu items', () => web({ ponuka: Array.from({ length: PAGE_LIMITS.menuItems + 1 }, () => ({ odkaz: '/', text: sk('x') })) }), [at('/ponuka', 'items.countInvalid')]],
  ['too many footer columns', () => web({ pata: Array.from({ length: PAGE_LIMITS.footerColumns + 1 }, () => ({ nadpis: sk('x'), odkazy: [{ odkaz: '/', text: sk('x') }] })) }), [at('/pata', 'items.countInvalid')]],
  ['too many footer links', () => web({ pata: [{ nadpis: sk('x'), odkazy: Array.from({ length: PAGE_LIMITS.footerLinks + 1 }, () => ({ odkaz: '/', text: sk('x') })) }] }), [at('/pata/0/odkazy', 'items.countInvalid')]],
  ['anchors have no target in site data', () => web({ ponuka: [{ odkaz: '#s-novinky', text: sk('Novinky') }] }), [at('/ponuka/0/odkaz', 'link.anchorMissing')]],
  ['logo with an emblem and an image', () => web({ logo: { emblem: 'kniha', subor: 'logo' } }), [at('/logo', 'fields.exactlyOne')]],
  ['logo emblem outside the set', () => web({ logo: { emblem: '<svg onload=alert(1)>' } }), [at('/logo/emblem', 'option.invalid')]],
  ['logo image needs size and alt', () => web({ logo: { subor: 'logo', sirka: 0 } }), [at('/logo/sirka', 'image.sizeInvalid'), at('/logo/vyska', 'field.missing'), at('/logo/alt', 'field.missing')]],
  ['decorative logo image', () => web({ logo: { subor: 'logo', sirka: 52, vyska: 52, decorative: true } }), [at('/logo/decorative', 'field.unknown'), at('/logo/alt', 'field.missing')]],
  [
    'invalid phone numbers',
    () => web({ kontakt: { telefon: '+421 2 1234 5678 ext. 5' } }),
    [at('/kontakt/telefon', 'contact.phoneInvalid')],
  ],
  ['e-mail without mailto', () => web({ kontakt: { email: 'kniznica@skola.example' } }), [at('/kontakt/email', 'link.invalid')]],
  ['e-mail as a web address', () => web({ kontakt: { email: 'https://skola.example' } }), [at('/kontakt/email', 'link.schemeNotAllowed')]],
  ['e-mail with parameters', () => web({ kontakt: { email: 'mailto:a@b.sk?subject=x' } }), [at('/kontakt/email', 'link.invalid')]],
  ['e-mail is a number', () => web({ kontakt: { email: 5, telefon: 5 } }), [at('/kontakt/telefon', 'type.notString'), at('/kontakt/email', 'type.notString')]],
  ['hidden characters in the address', () => web({ kontakt: { adresa: 'Hlavná\u200B 1' } }), [at('/kontakt/adresa', 'text.forbiddenChar')]],
  ['unassigned ignorable characters in site data', () => web({ popis: sk('Knihy\u{E01F0}\u{E0100}\uFFF0') }), [at('/popis/sk', 'text.forbiddenChar')]],
  ['unknown contact field', () => web({ kontakt: { meno: '[Meno knihovníčky]' } }), [at('/kontakt/meno', 'field.unknown')]],
  [
    'name in a language outside the portal',
    () => ({ schema: 1, nazov: { sk: 'Knižnica', en: 'Library' }, ponuka: [{ odkaz: '/', text: sk('Domov') }] }),
    [at('/nazov/en', 'language.notInPortal')],
    { ...CONTEXT, languages: ['sk'] },
  ],
];

describe('parseWeb – phone numbers', () => {
  it('accepts digits with single spaces and an optional plus', () => {
    for (const telefon of ['+421 2 1234 5678', '0905 123 456', '021234567', '+420 123 456 789']) parsedWeb(web({ kontakt: { telefon } }));
  });

  it('rejects everything else', () => {
    for (const telefon of ['', '12345', '+421  2 123 456', ' 0905 123 456', '0905-123-456', '(02) 1234 5678', '+421 2 1234 5678 9012', '++421 212345', '0905 123 456 ', '1'.repeat(16), '٠٩٠٥١٢٣٤٥٦']) {
      assert.deepEqual(webIssues(web({ kontakt: { telefon } })), [at('/kontakt/telefon', 'contact.phoneInvalid')], telefon);
    }
  });

  it('accepts a logo image and an empty footer', () => {
    const site = parsedWeb(web({ logo: { subor: 'logo', sirka: 52, vyska: 52, alt: sk('Logo knižnice') }, pata: [] }));
    assert.deepEqual(plain(site.logo), { subor: 'logo', sirka: 52, vyska: 52, alt: { sk: 'Logo knižnice' } });
  });
});

describe('page issue codes', () => {
  it('are unique, stable and do not repeat ADR-0011 codes', () => {
    assert.equal(new Set(PAGE_ISSUE_CODES).size, PAGE_ISSUE_CODES.length);
    assert.equal(PAGE_ISSUE_CODES.length, 22);
    assert.deepEqual(PAGE_ISSUE_CODES.filter((code) => (ISSUE_CODES as readonly string[]).includes(code)), []);
    for (const code of PAGE_ISSUE_CODES) assert.match(code, /^[a-z]+\.[a-zA-Z]+$/);
    assert.ok(Object.isFrozen(PAGE_ISSUE_CODES));
  });
});

// Typ sekcie z únie Section sa musí zhodovať so zoznamom SECTION_TYPES. / Section['typ'] must equal SectionType.
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const sectionTypesMatch: Equal<Section['typ'], SectionType> = true;
void sectionTypesMatch;
