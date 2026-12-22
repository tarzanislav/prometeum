// Brána tlače (ADR-0016, bod 7), tokenizér HTML a obrázky: každé pravidlo „prejde“ aj „zlyhá“ a vlastnostné testy
// s deterministickým generátorom (T23: nepriateľské HTML a CSS – skript, štýl, cudzí zdroj nikdy neprejdú).
// The print gate, the HTML tokenizer and images: every rule passes and fails; property tests for hostile input (T23).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HtmlWriter } from '../src/html.ts';
import { JAZYKY_TEXTOV, OUTPUT_ISSUE_CODES, checkCss, checkOutput, maPodpis, parseManifest, rozmeryObrazka, utf8Length } from '../src/index.ts';
import type { Language, OutputIssueCode, TypObrazka } from '../src/index.ts';
import { checkHtml } from '../src/tlac/brana.ts';
import { tokenizeHtml } from '../src/tlac/tokenizer.ts';
import { LINEARNE, pomerRastu } from './support/cas.ts';
import { Random } from './support/random.ts';
import { DOMENA, H, portal } from './support/tlac.ts';

const CSS_HASH = H('c');
const PNG_HASH = H('d');

/** Platná stránka cez HtmlWriter; `telo` dopíše obsah <body>. / A valid page written through HtmlWriter. */
function stranka(jazyk: Language, telo: (w: HtmlWriter<'page'>) => void = () => undefined, noindex = false): string {
  const w = HtmlWriter.page();
  w.text('\n');
  w.open('html', [['lang', jazyk]]);
  w.open('head');
  w.empty('meta', [['charset', 'utf-8']]);
  w.open('title');
  w.text('Knižnica <&> "titulok"');
  w.close('title');
  if (noindex) w.empty('meta', [['name', 'robots'], ['content', 'noindex']]);
  w.empty('link', [['rel', 'stylesheet'], ['href', `/o/${CSS_HASH}.css`]]);
  w.empty('link', [['rel', 'stylesheet'], ['href', '/assets/zaklad.0123abcd.css']]);
  w.empty('link', [['rel', 'icon'], ['href', '/favicon.svg'], ['type', 'image/svg+xml']]);
  w.empty('link', [['rel', 'canonical'], ['href', `https://kniznica.${DOMENA}/`]]);
  w.close('head');
  w.open('body');
  w.open('main');
  w.open('h2', [['id', 's-uvod']]);
  w.text('Nadpis');
  w.close('h2');
  w.open('p');
  w.open('a', [['href', '/novinky/']]);
  w.text('Novinky');
  w.close('a');
  w.open('a', [['href', '#s-uvod']]);
  w.text('hore');
  w.close('a');
  w.open('a', [['href', 'https://example.org/a?b=1&c=2'], ['rel', 'external noopener noreferrer']]);
  w.text('von');
  w.close('a');
  w.open('a', [['href', 'mailto:info@skola.sk']]);
  w.text('pošta');
  w.close('a');
  w.close('p');
  w.empty('img', [['src', `/o/${PNG_HASH}.png`], ['alt', ''], ['width', '10'], ['height', '20']]);
  telo(w);
  w.close('main');
  w.close('body');
  w.close('html');
  return w.toString();
}

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 10, 0, 0, 0, 20]);
const CSS = '@layer komponenty { .karta { color: var(--text); } } /* komentár s url( */ @media (min-width: 40rem) { a { color: red } }';

interface Vystup {
  html?: Record<string, string>;
  nenajdene?: Partial<Record<Language, string>>;
  css?: string;
  png?: Uint8Array;
  navyse?: Record<string, string>;
  /** deň → cesta → HTML variantu (manifest v2) / day → path → variant HTML */
  dni?: Record<string, Record<string, string>>;
}

/** Celý výstup s manifestom z obsahu (hash je len meno, brána ho nepočíta). / A whole output built from contents. */
function vystup(zmena: Vystup = {}): Parameters<typeof checkOutput>[0] {
  const html = zmena.html ?? { '/': stranka('sk'), '/cs/': stranka('cs'), '/en/': stranka('en'), '/novinky/': stranka('sk') };
  const nenajdene = zmena.nenajdene ?? { sk: stranka('sk', undefined, true), cs: stranka('cs', undefined, true), en: stranka('en', undefined, true) };
  const objekty = new Map<string, string | Uint8Array>();
  const subory: Record<string, unknown> = {};
  let n = 0;
  const pridaj = (obsah: string): { hash: string; typ: 'html'; velkost: number } => {
    n += 1;
    const hash = n.toString(16).padStart(64, '0');
    objekty.set(`${hash}.html`, obsah);
    return { hash, typ: 'html', velkost: utf8Length(obsah) };
  };
  for (const [cesta, obsah] of Object.entries(html)) subory[cesta] = pridaj(obsah);
  const css = zmena.css ?? CSS;
  subory[`/o/${CSS_HASH}.css`] = { hash: CSS_HASH, typ: 'css', velkost: utf8Length(css) };
  objekty.set(`${CSS_HASH}.css`, css);
  const png = zmena.png ?? PNG;
  subory[`/o/${PNG_HASH}.png`] = { hash: PNG_HASH, typ: 'png', velkost: png.length };
  objekty.set(`${PNG_HASH}.png`, png);
  for (const [kluc, obsah] of Object.entries(zmena.navyse ?? {})) objekty.set(kluc, obsah);
  const dni = zmena.dni && Object.fromEntries(Object.entries(zmena.dni).map(([den, stranky]) => [den, Object.fromEntries(Object.entries(stranky).map(([cesta, obsah]) => [cesta, pridaj(obsah)]))]));
  const text = JSON.stringify({
    schema: dni ? 2 : 1, portal: 'kniznica', domena: DOMENA, vytlacene: '2026-12-04T00:00:00Z', jazyky: ['sk', 'cs', 'en'], predvolenyJazyk: 'sk', subory,
    nenajdene: Object.fromEntries(Object.entries(nenajdene).map(([jazyk, obsah]) => [jazyk, pridaj(obsah)])),
    ...(dni && { dni }),
  });
  const parsed = parseManifest(text, { portal: portal(), domena: DOMENA });
  assert.ok(parsed.ok, JSON.stringify(parsed));
  return { manifest: parsed.manifest, objekty };
}

const ASSETS: ReadonlySet<string> = new Set(['/assets/zaklad.0123abcd.css']);

function kody(v: Parameters<typeof checkOutput>[0], assets = ASSETS): string[] {
  const result = checkOutput(v, { assets });
  return result.ok ? [] : [...new Set(result.issues.map((issue) => issue.code))];
}

/** Kódy pre jednu stránku `/novinky/` s daným HTML. / Issue codes for one page. */
function html(text: string, jazyk: Language = 'sk'): string[] {
  const base = vystup();
  return checkHtml(text, { manifest: base.manifest, jazyk, nenajdene: false, assets: ASSETS });
}

describe('checkOutput()', () => {
  it('accepts a whole output written through HtmlWriter', () => {
    assert.deepEqual(kody(vystup()), []);
  });

  // K1-N9: bez zoznamu by sa odkazy na /assets/ overili len tvarom. / Without the list only the shape is checked.
  it('fails without the list of existing shared assets', () => {
    for (const kontext of [undefined, {}, { assets: undefined }, { assets: ['/assets/zaklad.0123abcd.css'] }]) {
      const vysledok = checkOutput(vystup(), kontext as never);
      assert.deepEqual(vysledok.ok ? [] : vysledok.issues.map((i) => i.code), ['output.assetsMissing'], JSON.stringify(kontext));
    }
  });

  it('requires every object exactly once, of the right kind and size', () => {
    const v = vystup();
    const objekty = new Map(v.objekty);
    objekty.delete(`${CSS_HASH}.css`);
    assert.deepEqual(kody({ ...v, objekty }), ['output.objectMissing']);
    assert.deepEqual(kody(vystup({ navyse: { [`${H('e')}.html`]: 'x' } })), ['output.objectUnused']);
    const wrongKind = new Map(v.objekty);
    wrongKind.set(`${PNG_HASH}.png`, 'not bytes');
    assert.deepEqual(kody({ ...v, objekty: wrongKind }), ['output.objectMissing']);
    const resized = new Map(v.objekty);
    resized.set(`${CSS_HASH}.css`, `${CSS} `);
    assert.deepEqual(kody({ ...v, objekty: resized }), ['output.sizeMismatch']);
    const broken = new Map(v.objekty);
    broken.set(`${CSS_HASH}.css`, `${CSS.slice(0, -2)}\uD800`);
    assert.ok(kody({ ...v, objekty: broken }).includes('output.sizeMismatch'));
  });

  it('checks images by signature and shared assets against the known list', () => {
    assert.deepEqual(kody(vystup({ png: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]) })), ['image.signature']);
    assert.deepEqual(kody(vystup(), new Set(['/assets/ine.css'])), ['html.urlNotAllowed']);
  });

  it('requires noindex on the portal 404 and the language of the page', () => {
    assert.deepEqual(kody(vystup({ nenajdene: { sk: stranka('sk'), cs: stranka('cs', undefined, true), en: stranka('en', undefined, true) } })), ['html.noindex']);
    assert.deepEqual(kody(vystup({ html: { '/': stranka('sk'), '/cs/': stranka('en'), '/en/': stranka('en'), '/novinky/': stranka('sk') } })), ['html.language']);
  });

  // N2 (ADR-0019): variant nesie práve svoj deň, základná stránka a 404 žiadny. / A variant names its own day only.
  it('ties every day variant to its day in the manifest and keeps the base pages free of days', () => {
    const variant = (den: string, jazyk: Language = 'sk'): string => stranka(jazyk, (w) => {
      w.open('time', [['class', 'den-variantu'], ['datetime', den]]);
      w.text(den);
      w.close('time');
    });
    const chyby = (zmena: Vystup): unknown[] => {
      const vysledok = checkOutput(vystup(zmena), { assets: ASSETS });
      return vysledok.ok ? [] : vysledok.issues.map((issue) => ({ ...issue }));
    };
    const [D, E] = ['2026-12-04', '2026-12-05'];
    assert.deepEqual(chyby({ dni: { [D]: { '/': variant(D), '/cs/': variant(D, 'cs') }, [E]: { '/': variant(E) } } }), []);
    // Iný deň, žiadny deň, cudzí jazyk – chyba patrí len svojmu dňu. / The issue names the day it belongs to.
    assert.deepEqual(chyby({ dni: { [D]: { '/': variant(D) }, [E]: { '/': variant(D) } } }), [{ objekt: '/', code: 'html.dayMismatch', den: E }]);
    assert.deepEqual(chyby({ dni: { [D]: { '/': stranka('sk') } } }), [{ objekt: '/', code: 'html.dayMismatch', den: D }]);
    assert.deepEqual(chyby({ dni: { [D]: { '/': variant(D).replace(` datetime="${D}"`, '').replaceAll('time', 'span') } } }), [{ objekt: '/', code: 'html.dayMismatch', den: D }]);
    assert.deepEqual(chyby({ dni: { [D]: { '/': variant(D).replace('</main>', `<time class="x den-variantu" datetime="${E}">x</time></main>`) } } }), [{ objekt: '/', code: 'html.dayMismatch', den: D }]);
    assert.deepEqual(chyby({ dni: { [D]: { '/cs/': variant(D) } } }), [{ objekt: '/cs/', code: 'html.language', den: D }]);
    assert.deepEqual(chyby({ html: { '/': variant(D), '/cs/': stranka('cs'), '/en/': stranka('en'), '/novinky/': stranka('sk') } }), [{ objekt: '/', code: 'html.dayMismatch' }]);
    // Značka bez datetime je v základe chyba tiež (Strážca N4). / A mark without a date is no base page either.
    for (const cesta of ['/', '/novinky/']) {
      const html = { '/': stranka('sk'), '/cs/': stranka('cs'), '/en/': stranka('en'), '/novinky/': stranka('sk') };
      assert.deepEqual(chyby({ html: { ...html, [cesta]: stranka('sk').replace('</main>', '<time class="den-variantu">x</time></main>') } }), [{ objekt: cesta, code: 'html.dayMismatch' }], cesta);
    }
    // Bežný dátum v texte dňom variantu nie je. / An ordinary date is no day marker.
    assert.deepEqual(chyby({ dni: { [D]: { '/': variant(D).replace('</main>', `<time datetime="${E}">x</time></main>`) } } }), []);
    const v = vystup({ dni: { [D]: { '/': variant(D) } } });
    const polozka = v.manifest.schema === 2 ? v.manifest.dni[D]?.['/'] : undefined;
    const bez = new Map(v.objekty);
    bez.delete(`${polozka?.hash}.html`);
    const vysledok = checkOutput({ ...v, objekty: bez }, { assets: ASSETS });
    assert.deepEqual(vysledok.ok ? [] : vysledok.issues.map((issue) => ({ ...issue })), [{ objekt: '/', code: 'output.objectMissing', den: D }]);
    const ina = new Map(v.objekty).set(`${polozka?.hash}.html`, `${variant(D)}\n`);
    const inaVelkost = checkOutput({ ...v, objekty: ina }, { assets: ASSETS });
    assert.deepEqual(inaVelkost.ok ? [] : inaVelkost.issues.map((issue) => ({ ...issue })), [{ objekt: '/', code: 'output.sizeMismatch', den: D }]);
  });

  it('reports a thrown error as a failure, never as success', () => {
    const v = vystup();
    const objekty = { get: () => { throw new Error('boom'); }, keys: () => [] } as unknown as Map<string, string>;
    const vysledok = checkOutput({ manifest: v.manifest, objekty }, { assets: ASSETS });
    assert.equal(vysledok.ok, false);
    // Vlastný kód, nie html.syntax (audit N6). / Its own code, never html.syntax.
    assert.deepEqual(vysledok.ok ? [] : vysledok.issues.map((i) => i.code), ['output.internal']);
  });

  it('has stable issue codes', () => {
    assert.equal(new Set(OUTPUT_ISSUE_CODES).size, OUTPUT_ISSUE_CODES.length);
  });
});

describe('checkHtml() – one page', () => {
  const insert = (fragment: string): string => stranka('sk').replace('</main>', `${fragment}</main>`);

  it('rejects scripts, styles, frames and other forbidden tags, also in odd spelling', () => {
    for (const tag of ['<script></script>', '<style></style>', '<iframe></iframe>', '<object></object>', '<embed>', '<svg></svg>', '<math></math>', '<template></template>', '<base>', '<form></form>', '<noscript></noscript>']) {
      assert.ok(html(insert(tag)).some((code) => code === 'html.forbiddenTag' || code === 'html.syntax'), tag);
    }
    for (const tag of ['<SCRIPT></SCRIPT>', '<script >', '<script\n>', '<scr<script>ipt>', '<!-- x -->', '<![CDATA[x]]>', '<?php ?>']) {
      assert.ok(html(insert(tag)).length > 0, tag);
    }
    assert.deepEqual(html(insert('<marquee></marquee>')), ['html.tagNotAllowed']);
    assert.ok(html(insert('<input>')).includes('html.forbiddenTag'));
  });

  it('accepts the portal page structure of HTML_ALLOWLIST with checkable attribute values', () => {
    const ok = [
      '<header data-povrch="stranka"><nav aria-labelledby="s-uvod" aria-label="Ponuka"><a href="/cs/" hreflang="cs" lang="cs" aria-current="page">CS</a></nav></header>',
      '<section id="s-x" data-povrch="kat-7"><div class="karta mala" data-povrch="akcent-plocha"><span aria-hidden="true"></span></div></section>',
      '<details><summary>Ponuka</summary><aside></aside></details><article></article>',
      '<div class="tabulka-obal" role="region" aria-labelledby="t-1" tabindex="0"><table><caption id="t-1">Materiály</caption><thead><tr><th scope="col">Názov</th></tr></thead><tbody><tr><td class="">x</td></tr></tbody></table></div>',
      '<dl><dt>Po</dt><dd><time datetime="2026-12-04">4. 12.</time><time datetime="2026-12-04T10:00Z">10.00</time></dd></dl>',
      '<a href="/novinky/" rel="prev">x</a><a href="/novinky/" rel="next">y</a>',
    ];
    for (const fragment of ok) assert.deepEqual(html(insert(fragment)), [], fragment);
    const head = (link: string): string[] => html(stranka('sk').replace('</head>', `${link}</head>`));
    assert.deepEqual(head('<link rel="preload" href="/assets/zaklad.0123abcd.css" as="font" type="font/woff2" crossorigin="anonymous"><link rel="alternate" hreflang="x-default" href="/">'), []);
    assert.deepEqual(head('<meta name="description" content="x"><meta name="color-scheme" content="light dark">'), []);
  });

  // Originály pranostík a citátov (ADR-0019, bod 8): uzavretý zoznam jazykov textov, koreň len v jazyku portálu.
  it('accepts inner texts in every daily text language, but the root element only in a page language', () => {
    for (const jazyk of JAZYKY_TEXTOV) assert.deepEqual(html(insert(`<p lang="${jazyk}">x</p>`)), [], jazyk);
    assert.deepEqual(html(stranka('sk').replace('<html lang="sk">', '<html lang="la">')), ['html.attributeValue', 'html.language']);
  });

  it('rejects attribute values it can check: surfaces, roles, tabindex, aria-*, scope, dates, languages, tokens', () => {
    const bad = [
      '<div data-povrch="neznamy"></div>', '<div data-povrch="kat-8"></div>', '<div role="button"></div>', '<div role="alert"></div>',
      '<div tabindex="5"></div>', '<span aria-hidden="yes"></span>', '<a href="/" aria-current="x">x</a>', '<div aria-labelledby="nic"></div>',
      '<div aria-labelledby="s-uvod nic"></div>', '<div aria-label=" "></div>', '<td scope="col"></td>', '<time datetime="zajtra"></time>',
      '<span datetime="2026-12-04"></span>', '<a href="/cs/" hreflang="de">x</a>', '<p lang="xx">x</p>', '<p lang="sk-SK">x</p>', '<a href="/" rel="nofollow">x</a>',
      '<p class="Karta">x</p>', '<p class="a  b">x</p>', '<p id="-x">x</p>', '<a href="/" as="font">x</a>',
    ];
    for (const fragment of bad) assert.deepEqual(html(insert(fragment)), ['html.attributeValue'], fragment);
    const head = (link: string): string[] => html(stranka('sk').replace('</head>', `${link}</head>`));
    assert.deepEqual(head('<link rel="preload" href="/assets/zaklad.0123abcd.css" as="script">'), ['html.attributeValue']);
    assert.deepEqual(head('<link rel="preload" href="/assets/zaklad.0123abcd.css" crossorigin="use-credentials">'), ['html.attributeValue']);
    assert.deepEqual(head('<link rel="icon" href="/favicon.svg" type="text/javascript">'), ['html.attributeValue']);
    assert.deepEqual(head('<meta name="referrer" content="unsafe-url">'), ['html.attributeValue']);
    assert.deepEqual(head('<meta charset="iso-8859-2">'), ['html.attributeValue']);
  });

  it('rejects event handlers, inline styles and other forbidden attributes', () => {
    for (const attribute of ['onclick', 'onerror', 'style', 'srcdoc', 'target', 'formaction', 'xmlns', 'ping']) {
      assert.deepEqual(html(insert(`<p ${attribute}="x"></p>`)), ['html.forbiddenAttribute'], attribute);
    }
    assert.deepEqual(html(insert('<p data-x="1"></p>')), ['html.attributeNotAllowed']);
    assert.deepEqual(html(insert('<p id="a" id="b"></p>')), ['html.attributeDuplicate']);
    assert.deepEqual(html(insert('<p src="/favicon.svg"></p>')), ['html.attributeNotAllowed']);
    assert.deepEqual(html(insert('<p href="/novinky/"></p>')), ['html.attributeNotAllowed']);
  });

  it('accepts only the HtmlWriter grammar', () => {
    for (const bad of ["<p id='x'></p>", '<p id=x></p>', '<p  id="x"></p>', '<p id="x" ></p>', '<p/>', '<P></P>', '<p id="a&b"></p>', '<p id="&#x3C;"></p>', 'a > b', 'a "b"', '<p id="a>b"></p>', '<p', '<a href="x\'y">x</a>']) {
      assert.ok(html(insert(bad)).some((code) => code === 'html.syntax' || code === 'html.entity'), bad);
    }
    assert.deepEqual(html(insert('\t')), ['html.character']);
    assert.deepEqual(html(insert('\u0007')), ['html.character']);
  });

  it('checks nesting, the single root, the doctype and the title', () => {
    assert.deepEqual(html(insert('<p><em></p></em>')), ['html.structure']);
    assert.deepEqual(html(insert('<p>')), ['html.structure']);
    assert.deepEqual(html(`${stranka('sk')}<html lang="sk"></html>`), ['html.structure']);
    assert.deepEqual(html(`${stranka('sk')}<p></p>`), ['html.structure']);
    assert.deepEqual(html(stranka('sk').replace('<!doctype html>', '')), ['html.doctype']);
    assert.deepEqual(html(stranka('sk').replace('<!doctype html>', '<p></p>')), ['html.doctype', 'html.structure']);
    assert.deepEqual(html(stranka('sk').replace(/<title>[^<]*<\/title>/, '<title> </title>')), ['html.title']);
    assert.deepEqual(html(stranka('sk').replace(' lang="sk"', '')), ['html.language']);
  });

  it('allows URLs only to objects and pages of the output, shared assets and checked external links', () => {
    const bad = [
      '<img src="https://evil.example/x.png" alt="" width="1" height="1">',
      '<img src="//evil.example/x.png" alt="" width="1" height="1">',
      `<img src="/o/${CSS_HASH}.css" alt="" width="1" height="1">`,
      `<img src="/o/${H('e')}.png" alt="" width="1" height="1">`,
      '<img src="/assets/../x.png" alt="" width="1" height="1">',
      '<img alt="" width="1" height="1">',
      '<a href="/nic/">x</a>',
      '<a href="/novinky">x</a>',
      '<a href="#">x</a>',
      '<a href="#nic">x</a>',
      '<a href="ftp://example.org/">x</a>',
      '<a href="HTTPS://Example.org/">x</a>',
      '<a href="//evil.example/">x</a>',
      '<a href="data:text/html,x">x</a>',
      '<a href="https://example.org/ž">x</a>',
    ];
    for (const fragment of bad) assert.ok(html(insert(fragment)).length > 0, fragment);
    for (const fragment of ['<a href="javascript:alert(1)">x</a>', '<a href="JAVASCRIPT:alert(1)">x</a>', '<a href="java&#115;cript:x">x</a>']) {
      assert.ok(html(insert(fragment)).length > 0, fragment);
    }
    assert.deepEqual(html(insert('<a href="/novinky/#s-uvod">x</a><a href="/cs/">y</a>')), []);
  });

  // Väčší obrázok galérie (ADR-0015, dodatok 22. 12. 2026): odkaz presne na obrázok výstupu, na nič iné z `/o/`.
  it('allows a link to an image of the output, but to no other object, foreign hash or variant of the address', () => {
    assert.deepEqual(html(insert(`<a class="galeria-odkaz" href="/o/${PNG_HASH}.png">x</a>`)), []);
    const bad = [
      `/o/${CSS_HASH}.css`, `/o/${H('e')}.png`, `/o/${PNG_HASH}.webp`, `/o/${PNG_HASH}.svg`, `/o/${PNG_HASH}.png/`, `/o/${PNG_HASH}.png#x`, `/o/${PNG_HASH}.png?x=1`,
      `/O/${PNG_HASH}.png`, `/o/${PNG_HASH.toUpperCase()}.png`, `/o//${PNG_HASH}.png`, `/o/../o/${PNG_HASH}.png`, `//o/${PNG_HASH}.png`, `/galeria/o/${PNG_HASH}.png`,
      '/o/', '/manifest.json', '/assets/zaklad.0123abcd.css', '/favicon.svg', '/__proto__', '/constructor',
    ];
    for (const href of bad) assert.deepEqual(html(insert(`<a href="${href}">x</a>`)), ['html.urlNotAllowed'], href);
    // Obrázok nie je jazyková verzia stránky. / An image is no language version of a page.
    assert.deepEqual(html(insert(`<a href="/o/${PNG_HASH}.png" hreflang="cs">x</a>`)), ['html.urlNotAllowed']);
  });

  it('allows link href only to output objects, shared files and – for canonical and alternates – this portal', () => {
    const head = (link: string): string[] => html(stranka('sk').replace('</head>', `${link}</head>`));
    assert.deepEqual(head('<link rel="alternate" href="https://kniznica.prometeum.app/cs/">'), []);
    assert.deepEqual(head('<link rel="alternate" href="/cs/">'), []);
    assert.deepEqual(head('<link rel="canonical" href="https://galeria.prometeum.app/">'), ['html.urlNotAllowed']);
    assert.deepEqual(head('<link rel="canonical" href="https://kniznica.prometeum.app/nic/">'), ['html.urlNotAllowed']);
    assert.deepEqual(head('<link rel="stylesheet" href="https://cdn.example/x.css">'), ['html.urlNotAllowed']);
    assert.deepEqual(head('<link rel="stylesheet">'), ['html.urlNotAllowed']);
    assert.deepEqual(head(`<link rel="preload" href="/o/${PNG_HASH}.png">`), []);
    assert.deepEqual(head('<link rel="icon" href="/favicon.ico">'), ['html.urlNotAllowed']);
    assert.deepEqual(head('<meta name="robots" content="noindex, nofollow">'), []);
  });

  // K1-N9: hodnota meta podľa mena a nič okrem odsadenia mimo <body>. / Exact meta values; only spacing outside <body>.
  it('accepts only known meta values and a visible description without hidden characters', () => {
    const head = (meta: string): string[] => html(stranka('sk').replace('</head>', `${meta}</head>`));
    for (const ok of ['name="viewport" content="width=device-width, initial-scale=1"', 'name="color-scheme" content="light dark"', 'name="robots" content="noindex"', 'name="description" content="Knihy &amp; „podujatia“ – všetko"']) {
      assert.deepEqual(head(`<meta ${ok}>`), [], ok);
    }
    const zle = [
      'name="viewport" content="width=1"', 'name="viewport"', 'name="viewport" content="width=device-width, initial-scale=1, user-scalable=no"',
      'name="color-scheme" content="x"', 'name="robots" content="all"', 'name="robots" content="index, noindex"', 'name="robots" content=""',
      'name="description" content=""', 'name="description" content=" "', 'name="description" content="a\nb"', 'name="description" content="a\u202Eb"', 'name="description" content="a\u{E0041}b"',
      'content="x"', 'charset="utf-8" content="x"', 'charset="utf-8" name="description"', 'name="description" content="x" class="a"', '',
    ];
    for (const meta of zle) assert.deepEqual(head(meta === '' ? '<meta>' : `<meta ${meta}>`), ['html.attributeValue'], meta);
  });

  it('rejects text before <html>, after </html> and directly in <html> or <head>', () => {
    const dobra = stranka('sk');
    for (const zla of [
      dobra.replace('<!doctype html>', '<!doctype html>text'), dobra.replace('<!doctype html>', '<!doctype html>\u00A0'), `${dobra}text`,
      dobra.replace('<head>', 'text<head>'), dobra.replace('</head>', 'text</head>'), dobra.replace('</head>', '</head>text'),
    ]) {
      assert.deepEqual(html(zla), ['html.structure'], zla.slice(0, 60));
    }
    assert.deepEqual(html(`${dobra.replace('<head>', '\n  <head>')}\n`), []);
  });

  it('requires image dimensions', () => {
    for (const size of ['width="0" height="1"', 'width="1"', 'width="1px" height="1"', 'width="100000" height="1"']) {
      assert.deepEqual(html(insert(`<img src="/favicon.svg" alt="" ${size}>`)), ['html.imageSize'], size);
    }
  });
});

describe('checkCss()', () => {
  it('accepts plain theme CSS with @layer, @media and @supports', () => {
    assert.deepEqual(checkCss(CSS), []);
    assert.deepEqual(checkCss('@supports (display: grid) { a { b: c } }'), []);
    assert.deepEqual(checkCss('html { scroll-behavior: smooth }'), []);
  });

  it('rejects loading, escapes, comments that do not end and other at-rules', () => {
    const cases: [string, OutputIssueCode][] = [
      ['a { background: url(/x.png) }', 'css.forbidden'],
      ['a { background: URL(x) }', 'css.forbidden'],
      ['@import "x.css";', 'css.forbidden'],
      ['a { b: expression(alert(1)) }', 'css.forbidden'],
      ['a { b: image-set("x.png" 1x) }', 'css.forbidden'],
      ['a { b: u\\72l(x) }', 'css.forbidden'],
      ['a { b: "</style>" }', 'css.forbidden'],
      ['a { -moz-binding: x }', 'css.forbidden'],
      ['a { behavior: x }', 'css.forbidden'],
      ['@font-face { font-family: x }', 'css.atRule'],
      ['@im/**/port "x";', 'css.atRule'],
      ['@container (min-width: 1px) { a { b: c } }', 'css.atRule'],
      ['a { content: "@" }', 'css.atRule'],
      ['a { b: c } /* bez konca', 'css.comment'],
      ['a { b: c }\u0000', 'css.character'],
      ['a { b: "\uD800" }', 'css.character'],
    ];
    for (const [css, code] of cases) assert.ok(checkCss(css).includes(code), css);
  });
});

describe('tokenizeHtml()', () => {
  it('strict mode reads HtmlWriter output and decodes the five entities', () => {
    const result = tokenizeHtml('<!doctype html><p id="&amp;&lt;&gt;&quot;&#39;">a &amp; b</p>', true);
    assert.ok(result.ok);
    assert.deepEqual(result.tokeny[1], { typ: 'zaciatok', meno: 'p', atributy: [['id', '&<>"\'']] });
    assert.deepEqual(result.tokeny[2], { typ: 'text', text: 'a & b' });
    assert.deepEqual(tokenizeHtml('<p>&nbsp;</p>', true), { ok: false, kod: 'html.entity', pozicia: 3 });
    assert.deepEqual(tokenizeHtml('<p>&ampx</p>', true), { ok: false, kod: 'html.entity', pozicia: 3 });
    assert.deepEqual(tokenizeHtml('</ p>', true), { ok: false, kod: 'html.syntax', pozicia: 0 });
  });

  // Strážca N1: číselné odkazy s ľubovoľným počtom číslic ako prehliadač; nad U+10FFFF a nula → U+FFFD; noscript
  // je surový text (prehliadač so skriptmi). / Numeric references of any length; noscript is raw text.
  it('lenient mode decodes numeric references of any length and reads noscript as raw text', () => {
    const atribut = (hodnota: string): string | undefined => {
      const result = tokenizeHtml(`<a href="${hodnota}">`, false);
      assert.ok(result.ok);
      const token = result.tokeny[0];
      return token?.typ === 'zaciatok' ? token.atributy[0]?.[1] : undefined;
    };
    assert.equal(atribut('&#0000000106;&#x00000003A;'), 'j:');
    assert.equal(atribut(`&#${'0'.repeat(1000)}47;`), '/');
    assert.equal(atribut('&#99999999999;&#x110000;&#0;&#xD800;'), '\uFFFD\uFFFD\uFFFD\uFFFD');
    const result = tokenizeHtml('<noscript><p title="</noscript><img src=x onerror=alert(1)>"></p></noscript>', false);
    assert.ok(result.ok);
    assert.deepEqual(result.tokeny.filter((t) => t.typ === 'zaciatok').map((t) => t.typ === 'zaciatok' && t.meno), ['noscript', 'img']);
  });

  it('lenient mode follows the browser: quotes, comments, RCDATA, bogus tags', () => {
    const tokens = (text: string): unknown[] => {
      const result = tokenizeHtml(text, false);
      assert.ok(result.ok, text);
      return result.tokeny.filter((token) => token.typ === 'zaciatok').map((token) => (token.typ === 'zaciatok' ? [token.meno, token.atributy] : []));
    };
    assert.deepEqual(tokens('<A HREF=x Title=\'a"b\' =y/>'), [['a', [['href', 'x'], ['title', 'a"b'], ['=y', '']]]]);
    assert.deepEqual(tokens('<!--<script>--><p>'), [['p', []]]);
    assert.deepEqual(tokens('<!--><script>'), [['script', []]]);
    assert.deepEqual(tokens('<!---><b>'), [['b', []]]);
    assert.deepEqual(tokens('<!-- a --!><i>'), [['i', []]]);
    assert.deepEqual(tokens('<title><script></title><b>'), [['title', []], ['b', []]]);
    assert.deepEqual(tokens('<textarea></textarea x><i>'), [['textarea', []], ['i', []]]);
    assert.deepEqual(tokens('<style>a</STYLE ><p>'), [['style', []], ['p', []]]);
    assert.deepEqual(tokens('<plaintext><script>'), [['plaintext', []]]);
    assert.deepEqual(tokens('</ p><?x><p></><a\thref="y">'), [['p', []], ['a', [['href', 'y']]]]);
    assert.deepEqual(tokens('a < b <1'), []);
    assert.deepEqual(tokens('<a href="java&#115;cript&colon;x&#x3a;&Tab;&amp&gt;&q">'), [['a', [['href', 'javascript:x:\t&>&q']]]]);
    assert.deepEqual(tokens('<a href="&#0;&#xD800;">'), [['a', [['href', '\uFFFD\uFFFD']]]]);
    const doctype = tokenizeHtml('<!DOCTYPE html><!x>', false);
    assert.ok(doctype.ok && doctype.tokeny[0]?.typ === 'doctype' && doctype.tokeny[1]?.typ === 'komentar');
  });

  it('lenient mode reports unterminated constructs and unknown named references', () => {
    for (const text of ['<!-- x', '<p', '<p a="x', '<!x', '</>x</ x', '<title>x</title']) assert.equal(tokenizeHtml(text, false).ok, false, text);
    assert.deepEqual(tokenizeHtml('<a href="&unknown;">', false), { ok: false, kod: 'html.entity', pozicia: 3 });
  });

  it('runs in linear time on hostile input (growth ratio, no absolute limit)', () => {
    const vzory = [
      (n: number) => '<title>'.repeat(n), (n: number) => '</'.repeat(n), (n: number) => `<a ${'b="c" '.repeat(n)}>`, (n: number) => '&amp;'.repeat(n), (n: number) => '<!--'.repeat(n),
      (n: number) => `<a b="&#${'0'.repeat(n)}47;">`, (n: number) => `<a b="${'&#x0000002F;'.repeat(n)}">`, (n: number) => `<noscript>${'</noscrip'.repeat(n)}`,
    ];
    for (const strict of [true, false]) {
      for (const [index, vzor] of vzory.entries()) {
        const pomer = pomerRastu(vzor, (html) => tokenizeHtml(html, strict), 4000);
        assert.ok(pomer < LINEARNE, `vzor ${index}, prísny ${String(strict)}: pomer ${pomer.toFixed(2)}`);
      }
    }
  });
});

describe('images', () => {
  const webp = (chunk: string, data: number[]): Uint8Array => new Uint8Array([...'RIFF'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [...'WEBP'].map((c) => c.charCodeAt(0)), [...chunk].map((c) => c.charCodeAt(0)), [0, 0, 0, 0], data));
  const box = (type: string, payload: number[]): number[] => {
    const size = 8 + payload.length;
    return [size >>> 24, (size >>> 16) & 255, (size >>> 8) & 255, size & 255, ...[...type].map((c) => c.charCodeAt(0)), ...payload];
  };
  const u32 = (n: number): number[] => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

  it('reads PNG, JPEG, WebP and AVIF headers', () => {
    assert.deepEqual(rozmeryObrazka(PNG, 'png'), { sirka: 10, vyska: 20 });
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xff, 0xc0, 0, 17, 8, 0, 30, 0, 40, 3, 0, 0, 0]);
    assert.deepEqual(rozmeryObrazka(jpeg, 'jpg'), { sirka: 40, vyska: 30 });
    assert.deepEqual(rozmeryObrazka(webp('VP8X', [0, 0, 0, 0, 9, 0, 0, 19, 0, 0]), 'webp'), { sirka: 10, vyska: 20 });
    const bits = (10 - 1) | ((20 - 1) << 14);
    assert.deepEqual(rozmeryObrazka(webp('VP8L', [0x2f, bits & 255, (bits >>> 8) & 255, (bits >>> 16) & 255, (bits >>> 24) & 255]), 'webp'), { sirka: 10, vyska: 20 });
    assert.deepEqual(rozmeryObrazka(webp('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, 10, 0, 20, 0]), 'webp'), { sirka: 10, vyska: 20 });
    const ftyp = box('ftyp', [...[...'mif1'].map((c) => c.charCodeAt(0)), 0, 0, 0, 0, ...[...'avif'].map((c) => c.charCodeAt(0))]);
    const avif = new Uint8Array([...ftyp, ...box('meta', [0, 0, 0, 0, ...box('iprp', box('ipco', box('ispe', [0, 0, 0, 0, ...u32(10), ...u32(20)])))])]);
    assert.ok(maPodpis(avif, 'avif'));
    assert.deepEqual(rozmeryObrazka(avif, 'avif'), { sirka: 10, vyska: 20 });
  });

  it('rejects other signatures and damaged headers', () => {
    const types: TypObrazka[] = ['png', 'jpg', 'webp', 'avif'];
    for (const typ of types) {
      assert.equal(rozmeryObrazka(new Uint8Array([60, 115, 118, 103, 62]), typ), null, typ);
      assert.equal(maPodpis(new Uint8Array(), typ), false, typ);
    }
    assert.equal(rozmeryObrazka(PNG.slice(0, 12), 'png'), null);
    assert.equal(rozmeryObrazka(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 0, 0, 0, 0, 0, 0, 0]), 'jpg'), null);
    assert.equal(rozmeryObrazka(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]), 'jpg'), null);
    assert.equal(rozmeryObrazka(new Uint8Array([0xff, 0xd8, 0x00, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]), 'jpg'), null);
    assert.equal(rozmeryObrazka(new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x10, 0, 0, 0, 0, 0, 0, 0]), 'jpg'), null);
    assert.equal(rozmeryObrazka(webp('VP8L', [0x00, 0, 0, 0, 0]), 'webp'), null);
    assert.equal(rozmeryObrazka(webp('VP8 ', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), 'webp'), null);
    assert.equal(rozmeryObrazka(webp('XXXX', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), 'webp'), null);
    const noIspe = new Uint8Array([...box('ftyp', [...[...'avif'].map((c) => c.charCodeAt(0)), 0, 0, 0, 0]), ...box('meta', [0, 0, 0, 0])]);
    assert.equal(rozmeryObrazka(noIspe, 'avif'), null);
    const bad = new Uint8Array([...box('ftyp', [...[...'avif'].map((c) => c.charCodeAt(0)), 0, 0, 0, 0]), 0, 0, 0, 3, 0x6d, 0x65, 0x74, 0x61]);
    assert.equal(rozmeryObrazka(bad, 'avif'), null);
    assert.equal(maPodpis(new Uint8Array([...box('ftyp', [...[...'mif1'].map((c) => c.charCodeAt(0)), 0, 0, 0, 0, ...[...'heic'].map((c) => c.charCodeAt(0))])]), 'avif'), false);
  });
});

describe('T23 – hostile HTML and CSS never pass the gate (property)', () => {
  const PIECES = [
    '<script>', '</script>', '<style>', '<img src=x onerror=a()>', '<a href="javascript:a()">', '<iframe>', '<svg onload=a()>', ' style="x"',
    '<p>', '</p>', '<em>', '</em>', '<a href="https://evil.example/">', '</a>', '<img src="https://evil.example/x.png" alt="" width="1" height="1">',
    '&lt;', '&amp;', '&#106;', '"', "'", '<', '>', '<!--', '-->', 'text', ' ', '\n', '<base href="/">', '<meta http-equiv="refresh" content="0">',
    '<link rel="stylesheet" href="https://cdn.example/x.css">', '<form>', '<p onclick="a()">', '<p id="x">', '<a href="#x">', '<object data="x">',
  ];
  const FORBIDDEN = /<script|<style|\son[a-z]+=|javascript:|<iframe|<svg|<base|http-equiv|<form|<object|evil\.example|cdn\.example|\sstyle=/i;

  it('random fragments: anything the gate accepts is free of scripts, styles and foreign sources', () => {
    const random = new Random(0xb4a1);
    let accepted = 0;
    for (let i = 0; i < 3000; i += 1) {
      const fragment = random.string(PIECES, 6);
      const page = stranka('sk').replace('</main>', `${fragment}</main>`);
      const codes = html(page);
      if (codes.length === 0) {
        accepted += 1;
        assert.doesNotMatch(page, FORBIDDEN, fragment);
      }
    }
    assert.ok(accepted > 50, `aspoň niektoré náhodné stránky majú prejsť (${accepted})`);
  });

  it('random CSS: anything accepted loads nothing and has only the three at-rules', () => {
    const random = new Random(0xc55);
    const pieces = ['a{b:c}', 'url(', 'URL (', '@import', '@layer x{', '}', '@media (x){', '@font-face{', '/*', '*/', '\\75', 'expression(', '</style>', '"', ';', ' ', 'image-set(', '@supports (x){'];
    for (let i = 0; i < 3000; i += 1) {
      const css = random.string(pieces, 6);
      if (checkCss(css).length === 0) {
        const plain = css.replace(/\/\*[\s\S]*?\*\//g, ' ').toLowerCase();
        assert.doesNotMatch(plain, /url\(|@import|expression|<\/|\\|image-set|@font-face/, css);
      }
    }
  });
});
