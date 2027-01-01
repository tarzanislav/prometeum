// tlacPortal() (ADR-0016, body 1, 2 a 7): celý výstup v rozložení R2 alebo nič, deterministicky, s právami verejnosti
// (IDOR – nezverejnené položky, súbory ani stránky sa nikdy nedostanú von), varianty stránok a brána tlače (T23).
// The printer: the whole R2 layout or nothing, deterministic, public rights only, page variants and the gate.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import { ASSETS } from '@prometeum/dizajn';
import { parseManifest, parseRegistry } from '@prometeum/jadro';
import type { Manifest } from '@prometeum/jadro';
import { tlacPortal } from '../src/index.ts';
import type { MoznostiTlace, VysledokTlace, VstupTlace } from '../src/index.ts';
import { DOMENA, OBRAZKY, VYTLACENE, moznosti, png, register, vstup, vstupneSubory, vykresli404, vykresliStranku } from './support/portal.ts';

type Ok = Extract<VysledokTlace, { ok: true }>;

async function vytlac(v: VstupTlace = vstup(), m: MoznostiTlace = moznosti()): Promise<Ok> {
  const result = await tlacPortal(v, m);
  assert.ok(result.ok, JSON.stringify(result));
  return result;
}

async function chyby(v: VstupTlace = vstup(), m: MoznostiTlace = moznosti()): Promise<string[]> {
  const result = await tlacPortal(v, m);
  assert.equal(result.ok, false, 'tlač mala zlyhať / expected a failure');
  return result.ok ? [] : result.chyby.map((chyba) => `${chyba.subor} ${chyba.path} ${chyba.code}`);
}

function manifest(result: Ok): Manifest {
  const portal = register().portals[0];
  assert.ok(portal);
  const parsed = parseManifest(result.manifest, { portal, domena: DOMENA });
  assert.ok(parsed.ok, JSON.stringify(parsed));
  return parsed.manifest;
}

const text = (result: Ok, cesta: string): string => {
  const polozka = manifest(result).subory[cesta];
  assert.ok(polozka, cesta);
  const bajty = result.objekty.get(`kniznica/o/${polozka.hash}.${polozka.typ}`);
  assert.ok(bajty, cesta);
  return new TextDecoder().decode(bajty);
};

const zmen = (meno: string, zmena: (obsah: any) => unknown): VstupTlace => {
  const subory = vstupneSubory();
  subory[meno] = zmena(JSON.parse(JSON.stringify(subory[meno])));
  return vstup(subory);
};

describe('tlacPortal() – output', () => {
  it('prints every page, language and variant into the R2 layout, the manifest last', async () => {
    const result = await vytlac();
    const keys = [...result.objekty.keys()];
    assert.equal(keys.at(-1), 'kniznica/manifest.json');
    for (const key of keys.slice(0, -1)) assert.match(key, /^kniznica\/o\/[0-9a-f]{64}\.(html|css|png)$/);
    // Kanonický JSON – Worker iný tvar odmietne (K1-N4). / Canonical JSON, the only form the Worker accepts.
    assert.equal(new TextDecoder().decode(result.objekty.get('kniznica/manifest.json')), JSON.stringify(JSON.parse(result.manifest)));
    const m = manifest(result);
    const pages = Object.keys(m.subory).filter((cesta) => m.subory[cesta]?.typ === 'html').sort();
    assert.deepEqual(pages, [
      '/', '/cs/', '/cs/novinky/', '/cs/novinky/rubrika-besedy/', '/cs/novinky/rubrika-sutaze/', '/cs/novinky/rubrika-sutaze/strana-2/',
      '/cs/novinky/strana-2/', '/cs/novinky/strana-3/', '/en/', '/en/novinky/', '/en/novinky/rubrika-besedy/', '/en/novinky/rubrika-sutaze/',
      '/en/novinky/rubrika-sutaze/strana-2/', '/en/novinky/strana-2/', '/en/novinky/strana-3/', '/novinky/', '/novinky/rubrika-besedy/',
      '/novinky/rubrika-sutaze/', '/novinky/rubrika-sutaze/strana-2/', '/novinky/strana-2/', '/novinky/strana-3/',
    ].sort());
    assert.deepEqual(Object.keys(m.nenajdene).sort(), ['cs', 'en', 'sk']);
    assert.equal(m.vytlacene, VYTLACENE);
  });

  it('names every object by the SHA-256 of its bytes and stores identical content once', async () => {
    const result = await vytlac();
    for (const [key, bajty] of result.objekty) {
      if (key.endsWith('manifest.json')) continue;
      const [, hash] = /\/o\/([0-9a-f]{64})\./.exec(key) ?? [];
      assert.equal(createHash('sha256').update(bajty).digest('hex'), hash, key);
    }
    const m = manifest(result);
    const objects = new Set([...Object.values(m.subory), ...Object.values(m.nenajdene)].map((polozka) => `${polozka.hash}.${polozka.typ}`));
    assert.equal(result.objekty.size - 1, objects.size);
    for (const polozka of Object.values(m.subory)) assert.equal(result.objekty.get(`kniznica/o/${polozka.hash}.${polozka.typ}`)?.length, polozka.velkost);
  });

  it('is deterministic: the same input gives the very same bytes', async () => {
    const a = await vytlac();
    const b = await vytlac();
    assert.deepEqual([...a.objekty.keys()], [...b.objekty.keys()]);
    for (const [key, bajty] of a.objekty) assert.deepEqual(b.objekty.get(key), bajty, key);
  });

  it('evaluates queries: order, count, pages, rubrics and the default-language fallback', async () => {
    const result = await vytlac();
    const home = text(result, '/');
    assert.match(home, /\[Článok c5\] 2026-11-20[\s\S]*\[Článok c4\] 2026-11-15/);
    assert.doesNotMatch(home, /c3\]|c2\]|c1\]/);
    const page1 = text(result, '/novinky/');
    assert.match(page1, /Všetko \(5\)[\s\S]*Súťaže \(4\)[\s\S]*Besedy \(1\)/);
    assert.doesNotMatch(page1, /Prázdna|Len nezverejnené/);
    assert.match(page1, /href="\/novinky\/strana-2\/" class="strana">strana 1\/3/);
    const page3 = text(result, '/novinky/strana-3/');
    assert.match(page3, /\[Článok c1\]/);
    assert.match(page3, /href="\/novinky\/strana-2\/"/);
    const rubric = text(result, '/en/novinky/rubrika-sutaze/');
    assert.match(rubric, /class="aktivny">Contests \(4\)/);
    assert.match(text(result, '/en/novinky/rubrika-besedy/'), /<li lang="sk"><a href="\/en\/novinky\/">\[Článok c2\]|Besedy/);
    assert.match(text(result, '/en/novinky/strana-2/'), /<li lang="sk">[\s\S]*\[Len po slovensky\]/);
    assert.match(text(result, '/cs/novinky/'), /href="https:\/\/example\.org\/clanok\?a=1&amp;b=2"/);
  });

  it('resolves files only when published and ships only the used ones', async () => {
    const result = await vytlac();
    const m = manifest(result);
    const images = Object.keys(m.subory).filter((cesta) => cesta.endsWith('.png'));
    const hash = (bajty: Uint8Array): string => createHash('sha256').update(bajty).digest('hex');
    assert.deepEqual(images.sort(), [`/o/${hash(OBRAZKY['nahlad.png'] ?? png(1, 1))}.png`, `/o/${hash(OBRAZKY['police.png'] ?? png(1, 1))}.png`].sort());
    assert.match(text(result, '/'), /<img src="\/o\/[0-9a-f]{64}\.png" alt="" width="10" height="20">/);
  });
});

describe('tlacPortal() – public rights only (IDOR, ADR-0015 a)', () => {
  it('never prints an unpublished item, its rubric or its file', async () => {
    const result = await vytlac();
    const tajne = OBRAZKY['tajny.png'] ?? png(1, 1);
    for (const [key, bajty] of result.objekty) {
      const content = new TextDecoder().decode(bajty);
      assert.doesNotMatch(content, /TAJNE|KONCEPT|tajny-clanok|koncept|Len nezverejnené|rubrika-tajna/, key);
      assert.ok(!(bajty.length === tajne.length && bajty.every((byte, index) => byte === tajne[index])), key);
    }
  });

  it('refuses a page that uses an unpublished or unknown file', async () => {
    const v = zmen('stranky/domov.json', (page) => {
      page.sekcie[0].obrazok.subor = 'tajny';
      return page;
    });
    assert.deepEqual(await chyby(v), ['stranky/domov.json / render.failed', 'stranky/domov.json /cs/ render.failed', 'stranky/domov.json /en/ render.failed']);
  });

  it('refuses published items pointing to unpublished files or unknown pages', async () => {
    const v = zmen('polozky/clanky.json', (items) => {
      items[0].obrazok.subor = 'tajny';
      items[1].odkaz = { stranka: 'skryta' };
      return items;
    });
    assert.deepEqual(await chyby(v), ['polozky/clanky.json /0/obrazok/subor input.fileNotPublic', 'polozky/clanky.json /1/odkaz input.pageUnknown']);
  });

  it('re-checks every item it hands to the renderer', async () => {
    let leaked = false;
    const spy: NonNullable<MoznostiTlace['vykresliStranku']> = (stranka, kontext) => {
      for (const sekcia of stranka.sekcie) {
        if ('dotaz' in sekcia && sekcia.dotaz) leaked ||= kontext.dotaz({ ...sekcia.dotaz, filter: 'tajna' }).length > 0;
      }
      assert.throws(() => kontext.resolveFile('tajny'), /not public/);
      assert.throws(() => kontext.resolveFile('neznamy'), /not public/);
      assert.equal(kontext.cestaStranky('neexistuje', 'sk'), null);
      assert.equal(kontext.cestaStranky('domov', 'hu' as never), null);
      assert.equal(kontext.denne, null);
      assert.equal(kontext.odkazDnes, null, 'no page with a `dnes` section');
      return vykresliStranku(stranka, kontext);
    };
    await vytlac(vstup(), moznosti({ vykresliStranku: spy }));
    assert.equal(leaked, false);
  });
});

describe('tlacPortal() – the print gate and failures (nothing or everything)', () => {
  it('rejects a renderer that emits a script, a style or a foreign source', async () => {
    const zly = (vlozka: string): NonNullable<MoznostiTlace['vykresliStranku']> => (stranka, kontext) => vykresliStranku(stranka, kontext).replace('</main>', `${vlozka}</main>`);
    for (const vlozka of ['<script>alert(1)</script>', '<style>a{}</style>', '<p style="x">', '<img src="https://evil.example/x.png" alt="" width="1" height="1">', '<a href="javascript:x">x</a>']) {
      const result = await tlacPortal(vstup(), moznosti({ vykresliStranku: zly(vlozka) }));
      assert.equal(result.ok, false, vlozka);
      assert.ok(!result.ok && result.chyby.every((chyba) => chyba.subor === 'vystup'), vlozka);
    }
    const css = await chyby(vstup(), moznosti({ cssTemy: () => 'a { background: url(https://evil.example/x.png) }' }));
    assert.ok(css.every((chyba) => chyba.endsWith('css.forbidden')), JSON.stringify(css));
  });

  it('checks shared assets against the known list', async () => {
    const m = moznosti({ assets: { css: ['/assets/zaklad.0123abcd.css'], pisma: [] }, znameAssets: ['/assets/ine.css'] });
    assert.ok((await chyby(vstup(), m)).some((chyba) => chyba.endsWith('html.urlNotAllowed')));
    await vytlac(vstup(), { ...m, znameAssets: ['/assets/zaklad.0123abcd.css'] });
  });

  it('uses the real renderer, theme CSS and shared assets by default; renderer exceptions become errors', async () => {
    const { vykresliStranku: _a, vykresli404: _b, cssTemy: _c, vzhlad: _d, ...bez } = moznosti();
    const real = await vytlac(vstup(), bez);
    const home = text(real, '/');
    assert.match(home, /<html lang="sk">/);
    assert.ok(home.includes(`<link rel="stylesheet" href="${ASSETS.css[0]}">`));
    assert.ok(home.includes(`<link rel="preload" href="${ASSETS.pisma[0]}" as="font" type="font/woff2" crossorigin="anonymous">`));
    const css = text(real, Object.keys(manifest(real).subory).find((cesta) => cesta.endsWith('.css')) ?? '');
    assert.match(css, /^\/\* Prometeum – téma „lyceum“/);
    assert.deepEqual(await chyby(vstup(), moznosti({ vykresli404: () => { throw new Error('x'); } })), ['vystup /nenajdene/sk render.failed', 'vystup /nenajdene/cs render.failed', 'vystup /nenajdene/en render.failed']);
    assert.deepEqual(await chyby(vstup(), moznosti({ vykresli404: (jazyk, kontext) => vykresli404(jazyk, kontext).replace(' content="noindex"', ' content="all"') })).then((list) => [...new Set(list.map((c) => c.split(' ').at(-1)))]), ['html.attributeValue', 'html.noindex']);
  });

  it('reports every invalid input file with its name and never returns a partial output', async () => {
    const broken = vstupneSubory();
    broken['portal.json'] = { slug: 'kniznica', jazyky: ['sk'], predvolenyJazyk: 'sk', akcent: null };
    assert.deepEqual(await chyby(vstup(broken)), ['portal.json /jazyky input.portalMismatch']);
    assert.deepEqual(await chyby(zmen('tema.json', () => ({ schema: 9 }))), ['tema.json /schema tema.schema-nepodporovana']);
    assert.deepEqual(await chyby(zmen('web.json', (web) => ({ ...web, ponuka: [] }))), ['web.json /ponuka items.countInvalid']);
    assert.deepEqual(await chyby(zmen('stranky.json', (pages) => [...pages, { id: 'chyba', cesta: 'chyba' }])), ['stranky/chyba.json  field.missing']);
    assert.deepEqual(await chyby(zmen('stranky/novinky.json', (page) => ({ ...page, sekcie: [] }))), ['stranky/novinky.json /sekcie page.introCount']);
    assert.deepEqual(await chyby(zmen('rubriky.json', () => 'x')), ['rubriky.json  type.notArray']);
    assert.deepEqual(await chyby(zmen('polozky/clanky.json', () => [{}])).then((list) => list.slice(0, 1)), ['polozky/clanky.json /0/id field.missing']);
    assert.deepEqual(await chyby(zmen('subory.json', () => [{ id: 'x' }])).then((list) => list.slice(0, 1)), ['subory.json /0/subor field.missing']);
    const extraSource = vstup();
    (extraSource.polozky as Map<string, unknown>).set('tajne', []);
    assert.deepEqual(await chyby(extraSource), ['polozky/tajne.json  input.sourceUnknown']);
  });

  it('checks the files of published images: present, small, matching signature and size', async () => {
    assert.deepEqual(await chyby(vstup(vstupneSubory(), { ...OBRAZKY, 'police.png': png(11, 20) })), ['subory.json /0 input.imageMismatch']);
    assert.deepEqual(await chyby(vstup(vstupneSubory(), { ...OBRAZKY, 'police.png': new Uint8Array([0xff, 0xd8, 0xff]) })), ['subory.json /0 input.imageMismatch']);
    const { 'police.png': _police, ...bez } = OBRAZKY;
    assert.deepEqual(await chyby(vstup(vstupneSubory(), bez)), ['subory.json /0/subor input.fileMissing']);
    assert.deepEqual(await chyby(vstup(vstupneSubory(), { ...OBRAZKY, 'police.png': new Uint8Array(1024 * 1024 + 1) })), ['subory.json /0/subor input.fileTooLarge']);
    // Nezverejnený súbor netreba mať ani v priečinku. / An unpublished file is not needed at all.
    const { 'tajny.png': _tajny, ...bezTajneho } = OBRAZKY;
    await vytlac(vstup(vstupneSubory(), bezTajneho));
  });

  it('allows one navigable list per page and path-safe rubric ids', async () => {
    const two = zmen('stranky/novinky.json', (page) => ({ ...page, sekcie: [...page.sekcie, { ...page.sekcie[1], id: 'druhy' }] }));
    assert.deepEqual(await chyby(two), ['stranky/novinky.json  print.navigationCount']);
    const upper = zmen('rubriky.json', (rubriky) => [{ ...rubriky[0], id: 'Sutaze' }]);
    const items = JSON.parse(JSON.stringify(vstupneSubory()['polozky/clanky.json'])).map((item: Record<string, unknown>) => ({ ...item, zaradenie: ['Sutaze'] }));
    (upper.polozky as Map<string, unknown>).set('clanky', items);
    assert.ok((await chyby(upper)).includes('rubriky.json  input.pathInvalid'));
  });

  it('validates the options: print time, theme appearance, registry', async () => {
    assert.deepEqual(await chyby(vstup(), moznosti({ vytlacene: '2026-12-04' })), ['vystup /vytlacene manifest.printedInvalid']);
    assert.deepEqual(await chyby(vstup(), moznosti({ vzhlad: () => ({ hlavicka: 'stranka', lista: null, pata: 'tmavy', kategorie: 2 }) })), ['tema.json /kategorie tema.vzhladMismatch']);
    const other = parseRegistry({ schema: 1, portals: [] });
    assert.ok(other.ok);
    assert.deepEqual(await chyby(vstup(), moznosti({ register: other.registry })), ['portal.json /slug input.portalUnknown']);
    assert.deepEqual(await chyby(vstup(), moznosti({ cssTemy: () => { throw new Error('x'); } })), ['vystup  print.failed']);
    assert.deepEqual(await chyby(vstup(), moznosti({ domena: 'prometeum.äpp' })), ['manifest.json  manifest.notAscii']);
  });

  it('prints a second portal with its own languages and accent', async () => {
    const result = await tlacPortal(vstup(vstupneSubory('galeria')), moznosti());
    assert.ok(result.ok, JSON.stringify(result));
    assert.ok([...result.objekty.keys()].every((key) => key.startsWith('galeria/')));
    assert.match(result.manifest, /"jazyky":\["sk","en"\]/);
  });
});

describe('T23 – hostile documents through the whole print (property)', () => {
  const HOSTILE = [
    '<script>alert(1)</script>', '"><img src=x onerror=alert(1)>', "' onmouseover='a()", 'javascript:alert(1)', 'JaVaScRiPt:a()',
    '<style>*{}</style>', ' style="x"', 'https://evil.example/x.png', '//evil.example/', 'data:text/html,x', '</title><script>',
    '&lt;script&gt;', '‮', '{{x}}', '<!--', 'url(https://evil.example/)', '@import "x";',
  ];
  // Kontroluje sa len vnútro značiek – text je escapovaný a „<“ v ňom nie je. / Only tags are checked; text is escaped.
  const FORBIDDEN = /^<\/?(?:script|style|iframe|object|embed|svg|base|form)\b|\son[a-z]+=|\sstyle=|="\s*javascript:|src="(?:https?:)?\/\/|^<link[^>]+href="(?!https:\/\/(?:kniznica|galeria)\.prometeum\.app\/|\/)/i;

  /** Deterministický generátor (xorshift32). / A deterministic generator. */
  function generator(seed: number): () => number {
    let x = seed;
    return () => {
      x ^= x << 13;
      x ^= x >>> 17;
      x ^= x << 5;
      return (x >>> 0) / 2 ** 32;
    };
  }

  it('anything printed from hostile input is free of scripts, styles and foreign resources', async () => {
    const random = generator(0x23);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
    let printed = 0;
    for (let run = 0; run < 60; run += 1) {
      const subory = JSON.parse(JSON.stringify(vstupneSubory())) as Record<string, any>;
      const zly = (): string => `${pick(['', '[A] ', 'Názov '])}${pick(HOSTILE)}`;
      const zmeny: (() => void)[] = [
        () => { subory['web.json'].nazov.sk = zly(); },
        () => { subory['stranky/domov.json'].sekcie[0].nadpis.sk = zly(); },
        () => { subory['polozky/clanky.json'][0].nazov.sk = zly(); },
        () => { subory['polozky/clanky.json'][1].odkaz = pick(HOSTILE); },
        () => { subory['rubriky.json'][0].nazov.sk = zly(); },
        () => { subory['web.json'].ponuka[2].odkaz = pick(HOSTILE); },
        () => { subory['stranky/domov.json'].sekcie[0].obrazok.subor = pick(HOSTILE); },
        () => { subory['subory.json'][0].subor = pick(HOSTILE); },
      ];
      for (let i = 0; i < 1 + Math.floor(random() * 3); i += 1) pick(zmeny)();
      const result = await tlacPortal(vstup(subory), moznosti());
      if (!result.ok) continue;
      printed += 1;
      for (const [key, bajty] of result.objekty) {
        if (!/\.(html|css)$/.test(key)) continue;
        for (const [tag] of new TextDecoder().decode(bajty).matchAll(/<[^>]*>/g)) assert.doesNotMatch(tag, FORBIDDEN, `${key}: ${tag}`);
      }
    }
    assert.ok(printed > 5, `aspoň niektoré tlače majú prejsť (${printed})`);
  });
});
