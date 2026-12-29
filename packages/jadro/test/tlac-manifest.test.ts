// Manifest v1 a v2 a cesta → položka (ADR-0016, body 2 a 3; ADR-0019, bod 3): každý kód chyby, kanonické cesty, presmerovania a vlastnostné
// testy s deterministickým generátorom (nepriateľské cesty nikdy nevrátia nič mimo manifestu – T22).
// Manifest v1 and v2 and path resolution: every issue code, canonical paths, redirects and property tests.
import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';
import {
  LIMITY_TLACE, MANIFEST_ISSUE_CODES, PRAVIDLA_VYBERU, REGISTRY_LIMITS, TYPY_OBSAHU, TYPY_SUBOROV, cestaObjektu, jeCestaStranky, jeKlucTlace, klucManifestu, klucObjektu,
  limitTypu, oknoTlace, parseManifest, resolvePath, uvodJazyka,
} from '../src/index.ts';
import type { Manifest } from '../src/index.ts';
import { LINEARNE, pomerRastu } from './support/cas.ts';
import { Random } from './support/random.ts';
import { DOMENA, H, chyby, manifest, portal, vstupManifestu, vstupManifestuDni } from './support/tlac.ts';

const s = (zmena: (vstup: Record<string, unknown>) => void): string => {
  const vstup = vstupManifestu();
  zmena(vstup);
  return JSON.stringify(vstup);
};
const subory = (vstup: Record<string, unknown>): Record<string, unknown> => vstup['subory'] as Record<string, unknown>;

/** Najmenší čas procesora z piatich pokusov po desať volaní. / The least CPU time of five tries, ten calls each. */
const cpu = (f: () => unknown): number => {
  let najmenej = Number.POSITIVE_INFINITY;
  for (let i = 0; i < 5; i += 1) {
    const start = process.cpuUsage();
    for (let j = 0; j < 10; j += 1) f();
    const { user, system } = process.cpuUsage(start);
    najmenej = Math.min(najmenej, user + system);
  }
  return najmenej;
};

describe('parseManifest()', () => {
  it('accepts a valid manifest and returns a frozen, prototype-free copy', () => {
    const m = manifest();
    assert.equal(m.portal, 'kniznica');
    assert.deepEqual([...m.jazyky], ['sk', 'cs', 'en']);
    assert.equal(m.subory['/']?.hash, H('1'));
    assert.equal(m.nenajdene.cs?.hash, H('8'));
    assert.ok(Object.isFrozen(m) && Object.isFrozen(m.subory) && Object.isFrozen(m.subory['/']) && Object.isFrozen(m.nenajdene));
    assert.equal(Object.getPrototypeOf(m), null);
    assert.equal(Object.getPrototypeOf(m.subory), null);
    assert.equal(m.subory['toString'], undefined);
  });

  it('accepts a single-language portal without a language prefix', () => {
    const sk = portal({ languages: ['sk'], name: { sk: 'Knižnica' } });
    const vstup = { ...vstupManifestu(), jazyky: ['sk'], subory: { '/': { hash: H('1'), typ: 'html', velkost: 1 } }, nenajdene: { sk: { hash: H('7'), typ: 'html', velkost: 1 } } };
    assert.ok(parseManifest(JSON.stringify(vstup), { portal: sk, domena: DOMENA }).ok);
  });

  it('rejects text that is not a small ASCII JSON object', () => {
    assert.deepEqual(chyby(42), [' type.notString']);
    assert.deepEqual(chyby('{'), [' manifest.unreadable']);
    assert.deepEqual(chyby('[]'), [' type.notObject']);
    assert.deepEqual(chyby('null'), [' type.notObject']);
    assert.deepEqual(chyby(s((v) => { v['portal'] = 'knižnica'; })), [' manifest.notAscii']);
    assert.deepEqual(chyby(`﻿${s(() => undefined)}`), [' manifest.notAscii']);
    assert.deepEqual(chyby(' '.repeat(LIMITY_TLACE.manifest + 1)), [' manifest.tooLarge']);
    assert.deepEqual(chyby(s(() => undefined), { portal: null as never, domena: DOMENA }), [' manifest.contextInvalid']);
  });

  // K1-N4: dvojitý kľúč by iný nástroj mohol prečítať opačne; tlač zapisuje presne JSON.stringify. / Canonical only.
  it('accepts canonical JSON only: no duplicate keys, spacing or other spellings of the same value', () => {
    const text = s(() => undefined);
    assert.ok(parseManifest(text, { portal: portal(), domena: DOMENA }).ok);
    const uvod = `"/":{"hash":"${H('1')}"`;
    assert.ok(text.includes(uvod));
    const nekanonicke = [
      text.replace('{"schema":1', '{"schema":2,"schema":1'),
      text.replace('{"schema":1', '{"schema":1,"schema":1'),
      text.replace(uvod, `"/":{"hash":"${H('9')}","typ":"html","velkost":1},${uvod}`),
      text.replace('{"schema":1', '{ "schema":1'),
      text.replace('{"schema":1', '{"schema":1.0'),
      text.replace('{"schema":1', '{"schema":1e0'),
      text.replace('"portal"', '"\\u0070ortal"'),
      text.replace('"/"', '"\\/"'),
      `${text}\n`,
      ` ${text}`,
      JSON.stringify(JSON.parse(text), null, 2),
    ];
    for (const zly of nekanonicke) {
      assert.notEqual(zly, text);
      assert.deepEqual(chyby(zly), [' manifest.notCanonical'], zly.slice(0, 80));
    }
  });

  it('checks the schema and unknown fields, also __proto__', () => {
    assert.deepEqual(chyby(s((v) => { v['schema'] = 3; })), ['/schema manifest.schemaUnsupported']);
    assert.deepEqual(chyby(s((v) => { delete v['schema']; })), ['/schema field.missing']);
    assert.deepEqual(chyby(s((v) => { v['x'] = 1; })), ['/x field.unknown']);
    assert.deepEqual(chyby(s(() => undefined).replace(/^\{/, '{"__proto__":{"a":1},')), ['/__proto__ field.unknown']);
    assert.deepEqual(chyby(s((v) => { v['n e'] = 1; })), [' field.unknown']);
  });

  it('must match the registry portal and the platform domain', () => {
    assert.deepEqual(chyby(s((v) => { v['portal'] = 'galeria'; })), ['/portal manifest.portalMismatch']);
    assert.deepEqual(chyby(s((v) => { delete v['portal']; })), ['/portal field.missing']);
    assert.deepEqual(chyby(s((v) => { v['domena'] = 'evil.example'; })), ['/domena manifest.domainMismatch']);
    assert.deepEqual(chyby(s((v) => { delete v['domena']; })), ['/domena field.missing']);
    assert.deepEqual(chyby(s((v) => { v['jazyky'] = ['sk', 'en', 'cs']; })), ['/jazyky manifest.languagesMismatch']);
    assert.deepEqual(chyby(s((v) => { v['jazyky'] = 'sk'; })), ['/jazyky manifest.languagesMismatch']);
    assert.deepEqual(chyby(s((v) => { delete v['jazyky']; })), ['/jazyky field.missing']);
    assert.deepEqual(chyby(s((v) => { v['predvolenyJazyk'] = 'cs'; })), ['/predvolenyJazyk manifest.defaultLanguageMismatch']);
    assert.deepEqual(chyby(s((v) => { delete v['predvolenyJazyk']; })), ['/predvolenyJazyk field.missing']);
  });

  it('checks the print time as a real UTC date', () => {
    for (const vytlacene of ['2026-02-31T00:00:00Z', '2026-12-04', '2026-12-04T00:00:00.000Z', '2026-12-04T25:00:00Z', 1]) {
      assert.deepEqual(chyby(s((v) => { v['vytlacene'] = vytlacene; })), ['/vytlacene manifest.printedInvalid'], String(vytlacene));
    }
    assert.deepEqual(chyby(s((v) => { delete v['vytlacene']; })), ['/vytlacene field.missing']);
  });

  it('checks every entry: hash, type and size limit', () => {
    const entry = (zmena: Record<string, unknown>): string => s((v) => { subory(v)['/novinky/'] = { hash: H('4'), typ: 'html', velkost: 100, ...zmena }; });
    assert.deepEqual(chyby(entry({ hash: H('A') })), ['/subory/~1novinky~1/hash manifest.hashInvalid']);
    assert.deepEqual(chyby(entry({ hash: undefined })), ['/subory/~1novinky~1/hash field.missing']);
    assert.deepEqual(chyby(entry({ typ: 'svg' })), ['/subory/~1novinky~1/typ manifest.typeInvalid', '/subory/~1novinky~1/velkost manifest.sizeInvalid']);
    assert.deepEqual(chyby(entry({ typ: undefined })), ['/subory/~1novinky~1/typ field.missing', '/subory/~1novinky~1/velkost manifest.sizeInvalid']);
    for (const velkost of [0, -1, 1.5, '1', LIMITY_TLACE.html + 1]) {
      assert.deepEqual(chyby(entry({ velkost })), ['/subory/~1novinky~1/velkost manifest.sizeInvalid'], String(velkost));
    }
    assert.deepEqual(chyby(entry({ velkost: undefined })), ['/subory/~1novinky~1/velkost field.missing']);
    assert.deepEqual(chyby(entry({ extra: 1 })), ['/subory/~1novinky~1/extra field.unknown']);
    assert.deepEqual(chyby(s((v) => { subory(v)['/novinky/'] = [1]; })), ['/subory/~1novinky~1 type.notObject']);
    const css = s((v) => { subory(v)[`/o/${H('c')}.css`] = { hash: H('c'), typ: 'css', velkost: LIMITY_TLACE.css + 1 }; });
    assert.deepEqual(chyby(css), [`/subory/~1o~1${H('c')}.css/velkost manifest.sizeInvalid`]);
    assert.equal(limitTypu('png'), LIMITY_TLACE.obrazok);
  });

  it('allows only canonical page paths and content addresses', () => {
    const page = (cesta: string): string[] => chyby(s((v) => { subory(v)[cesta] = { hash: H('4'), typ: 'html', velkost: 1 }; }));
    for (const cesta of ['/Novinky/', '/novinky', '/novinky/index.html', '/sk/novinky/', '/xx/', '/o/', '/assets/x/', '/cdn-cgi/', '/a/b/c/d/', '//', '/a b/', '/.well-known/', `/${'a'.repeat(65)}/`, `/${'a/'.repeat(130)}`]) {
      assert.ok(page(cesta).every((issue) => issue.endsWith('manifest.pathInvalid')), cesta);
    }
    const object = (cesta: string, typ = 'png', hash = H('d')): string[] => chyby(s((v) => { subory(v)[cesta] = { hash, typ, velkost: 1 }; }));
    assert.deepEqual(object(`/o/${H('e')}.png`), [`/subory/~1o~1${H('e')}.png manifest.pathTypeMismatch`]);
    assert.deepEqual(object(`/o/${H('d')}.jpg`), [`/subory/~1o~1${H('d')}.jpg manifest.pathTypeMismatch`]);
    assert.deepEqual(object('/obrazok.png'), ['/subory/~1obrazok.png manifest.pathInvalid']);
    assert.deepEqual(object('/novinky/x/', 'css', H('c')), ['/subory/~1novinky~1x~1 manifest.pathInvalid']);
  });

  it('requires a home page and a 404 page in every language', () => {
    assert.deepEqual(chyby(s((v) => { delete subory(v)['/cs/']; })), ['/subory/~1cs~1 manifest.homeMissing']);
    assert.deepEqual(chyby(s((v) => { subory(v)['/'] = { hash: H('c'), typ: 'css', velkost: 1 }; })), ['/subory/~1 manifest.pathInvalid', '/subory/~1 manifest.homeMissing']);
    assert.deepEqual(chyby(s((v) => { delete (v['nenajdene'] as Record<string, unknown>)['en']; })), ['/nenajdene/en field.missing']);
    assert.deepEqual(chyby(s((v) => { (v['nenajdene'] as Record<string, unknown>)['en'] = { hash: H('c'), typ: 'css', velkost: 1 }; })), ['/nenajdene/en/typ manifest.typeInvalid']);
    assert.deepEqual(chyby(s((v) => { (v['nenajdene'] as Record<string, unknown>)['hu'] = {}; })), ['/nenajdene/hu field.unknown']);
    assert.deepEqual(chyby(s((v) => { v['nenajdene'] = []; })), ['/nenajdene type.notObject']);
    assert.deepEqual(chyby(s((v) => { v['subory'] = 'x'; })), ['/subory type.notObject']);
  });

  // Strážca S1: manifest na limite sa prečíta aj dvakrát v jednej požiadavke hlboko pod cpu_ms: 50. Bez absolútneho
  // času: rast je lineárny a celé čítanie stojí najviac 20× JSON.parse toho istého textu (dnes ≈ 6×).
  // A manifest at the limits parses linearly and costs at most 20 × JSON.parse of the same text.
  it('parses a manifest at the limits linearly and within 20 × JSON.parse (Strážca S1)', () => {
    const naLimite = (n: number): string => s((v) => {
      const zaklad = Object.keys(subory(v)).length;
      for (let i = 0; i < n - zaklad; i += 1) subory(v)[`/clanky/clanok-${String(i).padStart(4, '0')}-${'x'.repeat(48)}/`] = { hash: H('1'), typ: 'html', velkost: 123_456 };
    });
    const citaj = (t: string): boolean => parseManifest(t, { portal: portal(), domena: DOMENA }).ok;
    const text = naLimite(LIMITY_TLACE.cesty);
    assert.ok(citaj(text));
    assert.ok(text.length <= LIMITY_TLACE.manifest, `${text.length} B`);
    const pomer = pomerRastu((n) => naLimite(n), citaj, LIMITY_TLACE.cesty / 4);
    assert.ok(pomer < LINEARNE, `rast ${pomer.toFixed(2)}`);
    const rozpocet = cpu(() => citaj(text)) / Math.max(cpu(() => JSON.parse(text)), 1);
    assert.ok(rozpocet < 20, `${rozpocet.toFixed(1)} × JSON.parse`);
    assert.deepEqual(chyby(naLimite(LIMITY_TLACE.cesty + 1)), ['/subory manifest.tooManyPaths']);
  });

  // To isté pre v2: 256 KiB s 1 000 stránkami a zvyškom vo variantoch dní má najviac položiek. / The same for v2.
  it('parses a v2 manifest at the limits linearly and within 20 × JSON.parse', () => {
    const naLimite = (stranok: number): string => {
      const vstup = vstupManifestuDni();
      const cesty = Array.from({ length: stranok }, (_, i) => `/s-${i}/`);
      const polozka = { hash: H('1'), typ: 'html', velkost: 9999 };
      for (const cesta of cesty.slice(Object.keys(subory(vstup)).length)) subory(vstup)[cesta] = polozka;
      const volne = Math.floor(LIMITY_TLACE.manifest * (stranok / LIMITY_TLACE.cesty)) - JSON.stringify({ ...vstup, dni: {} }).length;
      const okno = oknoTlace(String(vstup['vytlacene']));
      const naDen = Math.floor(volne / okno.length / JSON.stringify({ [cesty.at(-1) ?? '']: polozka }).length) - 1;
      return JSON.stringify({ ...vstup, dni: Object.fromEntries(okno.map((den) => [den, Object.fromEntries(cesty.slice(-naDen).map((cesta) => [cesta, polozka]))])) });
    };
    const citaj = (t: string): boolean => parseManifest(t, { portal: portal(), domena: DOMENA }).ok;
    const text = naLimite(LIMITY_TLACE.cesty);
    assert.ok(citaj(text));
    assert.ok(text.length <= LIMITY_TLACE.manifest && text.length > 0.95 * LIMITY_TLACE.manifest, `${text.length} B`);
    const pomer = pomerRastu(naLimite, citaj, LIMITY_TLACE.cesty / 4);
    assert.ok(pomer < LINEARNE, `rast ${pomer.toFixed(2)}`);
    const rozpocet = cpu(() => citaj(text)) / Math.max(cpu(() => JSON.parse(text)), 1);
    assert.ok(rozpocet < 20, `${rozpocet.toFixed(1)} × JSON.parse`);
  });

  it('limits the number of paths before reading them and stops after 100 issues', () => {
    const many = s((v) => {
      for (let i = 0; i < LIMITY_TLACE.cesty; i += 1) subory(v)[`/p${i}/`] = { hash: H('1'), typ: 'html', velkost: 1 };
    });
    assert.deepEqual(chyby(many), ['/subory manifest.tooManyPaths']);
    const bad = s((v) => {
      for (let i = 0; i < 200; i += 1) subory(v)[`/P${i}/`] = { hash: H('1'), typ: 'html', velkost: 1 };
    });
    const issues = chyby(bad);
    assert.equal(issues.length, 101);
    assert.equal(issues.at(-1), ' manifest.tooManyIssues');
  });

  it('has stable issue codes', () => {
    assert.equal(new Set(MANIFEST_ISSUE_CODES).size, MANIFEST_ISSUE_CODES.length);
    assert.ok(Object.isFrozen(MANIFEST_ISSUE_CODES));
  });
});

describe('parseManifest() – day variants, schema 2 (ADR-0019)', () => {
  type Dni = Record<string, Record<string, unknown>>;
  /** Manifest v2 so zmenenými dňami. / A v2 manifest with changed days. */
  const d = (zmena: (dni: Dni, vstup: Record<string, unknown>) => void): string => {
    const vstup = vstupManifestuDni();
    zmena(vstup['dni'] as Dni, vstup);
    return JSON.stringify(vstup);
  };
  const variant = { hash: H('a'), typ: 'html', velkost: 100 };

  it('accepts days of the window and returns them frozen and prototype-free', () => {
    const m = manifest(vstupManifestuDni());
    assert.ok(m.schema === 2);
    assert.deepEqual(Object.keys(m.dni), ['2026-12-04', '2026-12-18']);
    const dnes = m.dni['2026-12-04'];
    assert.equal(dnes?.['/cs/']?.hash, H('b'));
    assert.equal(dnes?.['/en/'], undefined);
    assert.ok(Object.isFrozen(m) && Object.isFrozen(m.dni) && Object.isFrozen(dnes) && Object.isFrozen(dnes?.['/']));
    for (const o of [m, m.dni, dnes, dnes?.['/']]) assert.equal(Object.getPrototypeOf(o), null);
    // Prázdne `dni` ostane po núdzovom vypnutí. / An empty `dni` is what the emergency switch leaves behind.
    assert.ok(parseManifest(d((_, v) => { v['dni'] = {}; }), { portal: portal(), domena: DOMENA }).ok);
    assert.ok(parseManifest(d((dni) => { dni['2026-12-05'] = {}; }), { portal: portal(), domena: DOMENA }).ok);
  });

  it('resolves paths exactly as without days', () => {
    const v1 = manifest();
    const v2 = manifest(vstupManifestuDni());
    for (const cesta of ['/', '/cs/', '/novinky', '/sk/', '/nic/', '/2026-12-04/', '/.prometeum/den/2026-12-04/']) assert.deepEqual(resolvePath(cesta, v2), resolvePath(cesta, v1), cesta);
  });

  it('ties the field to the schema: mandatory in 2, unknown in 1', () => {
    assert.deepEqual(chyby(d((_, v) => { delete v['dni']; })), ['/dni field.missing']);
    assert.deepEqual(chyby(d((_, v) => { v['schema'] = 1; })), ['/dni field.unknown']);
    assert.deepEqual(chyby(d((_, v) => { v['schema'] = '2'; })), ['/dni field.unknown', '/schema manifest.schemaUnsupported']);
    assert.deepEqual(chyby(d((_, v) => { v['x'] = 1; })), ['/x field.unknown']);
    for (const dni of [[], null, 'x']) assert.deepEqual(chyby(d((_, v) => { v['dni'] = dni; })), ['/dni type.notObject']);
    assert.deepEqual(chyby(d((dni) => { dni['2026-12-04'] = [] as never; })), ['/dni/2026-12-04 type.notObject']);
  });

  it('allows only real days of the window [D0, D0 + 14] in Bratislava', () => {
    const den = (kluc: string, vytlacene?: string): string[] => chyby(d((_, v) => {
      v['dni'] = { [kluc]: { '/': variant } };
      if (vytlacene !== undefined) v['vytlacene'] = vytlacene;
    }));
    for (const kluc of ['2026-12-03', '2026-12-19', '2025-12-04', '2027-12-04']) assert.deepEqual(den(kluc), [`/dni/${kluc} manifest.dayOutOfWindow`]);
    for (const kluc of ['2026-02-30', '2026-12-4', '20261204', 'dnes', '', 'constructor', '0000-00-00']) assert.deepEqual(den(kluc), [`/dni/${kluc} manifest.dayOutOfWindow`]);
    assert.deepEqual(chyby(d(() => undefined).replace('"dni":{', '"dni":{"__proto__":{},')), ['/dni/__proto__ manifest.dayOutOfWindow']);
    // D0 je bratislavský deň: 23:00 UTC je v zime už zajtra, v lete už 22:00. / Late UTC evening is tomorrow.
    assert.deepEqual(den('2026-12-04', '2026-12-04T23:00:00Z'), ['/dni/2026-12-04 manifest.dayOutOfWindow']);
    assert.deepEqual(den('2026-12-20', '2026-12-04T23:00:00Z'), ['/dni/2026-12-20 manifest.dayOutOfWindow']);
    assert.ok(parseManifest(d((_, v) => { v['vytlacene'] = '2026-07-01T22:00:00Z'; v['dni'] = { '2026-07-16': { '/': variant } }; }), { portal: portal(), domena: DOMENA }).ok);
    // Čas mimo rozsahu hodín nemá žiadny deň (I2); chybný čas hlási len seba. / No clock, no days.
    assert.deepEqual(den('1970-01-01', '1970-01-01T00:00:00Z'), ['/dni/1970-01-01 manifest.dayOutOfWindow']);
    assert.deepEqual(den('2026-12-04', 'x'), ['/vytlacene manifest.printedInvalid']);
  });

  it('allows only page variants of known pages', () => {
    const polozka = (cesta: string, zmena: Record<string, unknown> = {}): string[] => chyby(d((_, v) => { v['dni'] = { '2026-12-04': { [cesta]: { ...variant, ...zmena } } }; }));
    const pointer = (cesta: string): string => `/dni/2026-12-04/${cesta.replaceAll('/', '~1')}`;
    for (const cesta of ['/neznama/', '/en/novinky/', '404:sk', '/.prometeum/404/sk', `/o/${H('c')}.css`, `/o/${H('d')}.png`, 'toString']) {
      assert.ok(polozka(cesta).every((issue) => issue.endsWith('manifest.dayPageUnknown')), cesta);
    }
    assert.deepEqual(polozka('/neznama/'), [`${pointer('/neznama/')} manifest.dayPageUnknown`]);
    assert.deepEqual(polozka('/', { typ: 'css' }), [`${pointer('/')}/typ manifest.typeInvalid`]);
    assert.deepEqual(polozka('/', { hash: 'x' }), [`${pointer('/')}/hash manifest.hashInvalid`]);
    assert.deepEqual(polozka('/', { velkost: LIMITY_TLACE.html + 1 }), [`${pointer('/')}/velkost manifest.sizeInvalid`]);
    assert.deepEqual(polozka('/', { x: 1 }), [`${pointer('/')}/x field.unknown`]);
    // Keď neplatia samotné stránky, varianty ich chybu neopakujú. / Broken pages are reported once.
    assert.deepEqual(chyby(d((_, v) => { v['subory'] = []; })), ['/subory type.notObject']);
  });

  it('counts days and entries before reading them', () => {
    const zle = { hash: 0 };
    assert.deepEqual(chyby(d((_, v) => { v['dni'] = Object.fromEntries(Array.from({ length: LIMITY_TLACE.dni + 1 }, (__, i) => [`x${i}`, zle])); })), ['/dni manifest.tooManyDays']);
    const polozky = (pocet: number, polozka: unknown): string => d((_, v) => {
      const cesty = Array.from({ length: Math.ceil(pocet / LIMITY_TLACE.dni) }, (__, i) => `/s-${i}/`);
      for (const cesta of cesty) (v['subory'] as Record<string, unknown>)[cesta] = { hash: H('1'), typ: 'html', velkost: 1 };
      let ostava = pocet;
      v['dni'] = Object.fromEntries(oknoTlace(String(v['vytlacene'])).map((den) => {
        const dnes = cesty.slice(0, ostava);
        ostava -= dnes.length;
        return [den, Object.fromEntries(dnes.map((cesta) => [cesta, polozka]))];
      }));
    });
    assert.ok(parseManifest(polozky(LIMITY_TLACE.polozkyDni, { ...variant, velkost: 1 }), { portal: portal(), domena: DOMENA }).ok);
    assert.deepEqual(chyby(polozky(LIMITY_TLACE.polozkyDni + 1, zle)), ['/dni manifest.tooManyDayEntries']);
  });

  // Strážca N1: kľúče reťazca či poľa sú jeho znaky a prvky – desaťtisíce by minuli strop CPU skôr, než sa overí typ.
  // Počítajú sa vypísané kľúče, nie čas. / Counts listed keys, not time: a long string or array must never be listed.
  it('checks the type of a day before listing its entries', () => {
    const dlhe: [string, unknown][] = [['reťazec', 'x'.repeat(250_000)], ['pole', Array.from({ length: 120_000 }, () => 0)]];
    for (const [co, den] of dlhe) {
      const text = d((_, v) => { v['dni'] = { '2026-12-04': den, '2026-12-05': { '/': variant } }; });
      assert.ok(text.length <= LIMITY_TLACE.manifest, co);
      let klucov = 0;
      const pocitadla = (['keys', 'entries', 'values', 'getOwnPropertyNames'] as const).map((meno) => {
        const povodna = Object[meno] as (o: object) => unknown[];
        return mock.method(Object, meno, (o: object) => {
          const zoznam = povodna(o);
          klucov += zoznam.length;
          return zoznam;
        });
      });
      const ownKeys = Reflect.ownKeys;
      const vlastne = mock.method(Reflect, 'ownKeys', (o: object) => {
        const zoznam = ownKeys(o);
        klucov += zoznam.length;
        return zoznam;
      });
      let vysledok: string[];
      try {
        vysledok = chyby(text);
      } finally {
        for (const pocitadlo of [...pocitadla, vlastne]) pocitadlo.mock.restore();
      }
      assert.deepEqual(vysledok, ['/dni/2026-12-04 type.notObject'], co);
      assert.ok(klucov > 0 && klucov < 200, `${co}: ${klucov} vypísaných kľúčov`);
    }
  });

  it('oknoTlace(): fifteen Bratislava days across months, years and leap days', () => {
    assert.equal(LIMITY_TLACE.dni, PRAVIDLA_VYBERU.okno, 'the manifest window equals the selection window');
    const okno = oknoTlace('2027-12-22T12:00:00Z');
    assert.deepEqual([okno.length, okno[0], okno[9], okno[10], okno[14]], [15, '2027-12-22', '2027-12-31', '2028-01-01', '2028-01-05']);
    assert.equal(oknoTlace('2028-02-15T23:30:00Z')[13], '2028-02-29');
    // Cez zmenu času (28. 3. 2027) sa dni počítajú kalendárom, nie po 24 hodinách. / Calendar days, not 24-hour steps.
    assert.equal(oknoTlace('2027-03-20T22:30:00Z').at(-1), '2027-04-03');
    assert.equal(oknoTlace('9999-12-30T12:00:00Z').length, 2);
    for (const zle of ['1970-01-01T00:00:00Z', 'x', '']) assert.deepEqual(oknoTlace(zle), []);
  });
});

describe('manifest helpers', () => {
  it('builds keys and paths only from validated entries', () => {
    const polozka = { hash: H('a'), typ: 'css' as const };
    assert.equal(cestaObjektu(polozka), `/o/${H('a')}.css`);
    assert.equal(klucObjektu('kniznica', polozka), `kniznica/o/${H('a')}.css`);
    assert.equal(klucManifestu('kniznica'), 'kniznica/manifest.json');
    assert.equal(uvodJazyka('sk', 'sk'), '/');
    assert.equal(uvodJazyka('en', 'sk'), '/en/');
    assert.equal(TYPY_OBSAHU.html, 'text/html; charset=utf-8');
    assert.equal(TYPY_OBSAHU.jpg, 'image/jpeg');
  });

  // Podľa tejto funkcie čítač rozhodne, či R2 vôbec prečíta. / The R2 reader refuses every other key without reading.
  it('accepts exactly the keys that klucManifestu() and klucObjektu() build', () => {
    for (const slug of ['kniznica', 'zs-hlavna', 'a1b', 'a'.repeat(REGISTRY_LIMITS.slugMax)]) {
      assert.ok(jeKlucTlace(klucManifestu(slug)), slug);
      for (const typ of TYPY_SUBOROV) assert.ok(jeKlucTlace(klucObjektu(slug, { hash: H('0'), typ })), `${slug} ${typ}`);
    }
    const objekt = `kniznica/o/${H('a')}.css`;
    assert.ok(jeKlucTlace(objekt));
    for (const zly of [
      '', '/', 'kniznica', 'kniznica/', 'kniznica/o/', 'manifest.json', '/manifest.json', 'kniznica/manifest.json/', '/kniznica/manifest.json',
      'kniznica//manifest.json', 'kniznica/./manifest.json', 'kniznica/../galeria/manifest.json', '../kniznica/manifest.json', 'kniznica/o/../manifest.json',
      'kniznica/o/manifest.json', 'kniznica/x/manifest.json', 'kniznica/manifest.podpisany', 'kniznica/Manifest.json', 'kniznica/manifest.json\n', 'kniznica/manifest.json\0',
      'kniznica%2Fmanifest.json', 'kniznica\\manifest.json', 'kniznica/manifest.json?x=1', ' kniznica/manifest.json',
      // slug podľa registra / the registry's slug rule
      '_platforma/register.json', '_platforma/manifest.json', 'ab/manifest.json', `${'a'.repeat(REGISTRY_LIMITS.slugMax + 1)}/manifest.json`, 'Kniznica/manifest.json',
      '1zs/manifest.json', 'a--b/manifest.json', 'knižnica/manifest.json', 'kniz.nica/manifest.json', 'kniznica\n/manifest.json',
      // hash a typ / hash and type
      `kniznica/o/${H('a')}`, `kniznica/o/${H('a')}.`, `kniznica/o/${H('a')}.svg`, `kniznica/o/${H('a')}.js`, `kniznica/o/${H('a')}.CSS`, `kniznica/o/${H('A')}.css`,
      `kniznica/o/${H('g')}.css`, `kniznica/o/${H('a').slice(1)}.css`, `kniznica/o/${H('a')}a.css`, `kniznica/o/${H('a')}.constructor`, `kniznica/o/${H('a')}.toString`,
      `kniznica/O/${H('a')}.css`, `kniznica/x/${H('a')}.css`, `kniznica//${H('a')}.css`, `${objekt}/`, `${objekt}\n`, `${objekt}/x`, `${objekt}.css`, `x/${objekt}`, `${objekt} `,
    ]) {
      assert.equal(jeKlucTlace(zly), false, JSON.stringify(zly));
    }
    for (const nieText of [undefined, null, 1, true, {}, ['kniznica/manifest.json'], { toString: () => objekt }, new String(objekt), () => objekt]) assert.equal(jeKlucTlace(nieText), false);
  });

  it('recognises canonical page paths', () => {
    const jazyky = ['sk', 'cs', 'en'] as const;
    for (const ok of ['/', '/cs/', '/novinky/', '/en/novinky/strana-2/', '/a/b/c/', '/cs/a/b/c/', '/abc/']) assert.ok(jeCestaStranky(ok, jazyky, 'sk'), ok);
    for (const bad of ['', 'novinky/', '/novinky', '/sk/', '/hu/', '/ab/', '/cs/ab/', '/o/', '/assets/', '/a/b/c/d/', '/cs/a/b/c/d/', '/A/', `/${'a'.repeat(300)}/`]) {
      assert.ok(!jeCestaStranky(bad, jazyky, 'sk'), bad);
    }
    assert.ok(!jeCestaStranky('/cs/', ['sk', 'en'], 'sk'), 'a language outside the portal is no prefix');
  });
});

describe('resolvePath()', () => {
  const m = manifest();
  const r = (cesta: string): unknown => ({ ...resolvePath(cesta, m) });

  it('serves entries of the manifest with the page language', () => {
    assert.deepEqual(r('/'), { kind: 'subor', cesta: '/', polozka: m.subory['/'], jazyk: 'sk' });
    assert.deepEqual(r('/cs/novinky/'), { kind: 'subor', cesta: '/cs/novinky/', polozka: m.subory['/cs/novinky/'], jazyk: 'cs' });
    assert.deepEqual(r(`/o/${H('c')}.css`), { kind: 'subor', cesta: `/o/${H('c')}.css`, polozka: m.subory[`/o/${H('c')}.css`], jazyk: 'sk' });
  });

  it('redirects once to the canonical path, only when it exists', () => {
    const cases: [string, string][] = [
      ['/novinky', '/novinky/'],
      ['/Novinky/', '/novinky/'],
      ['/NOVINKY', '/novinky/'],
      ['/novinky/index.html', '/novinky/'],
      ['/index.html', '/'],
      ['/sk/', '/'],
      ['/sk', '/'],
      ['/SK/Novinky/index.html', '/novinky/'],
      ['/cs', '/cs/'],
      ['/cs/index.html', '/cs/'],
      [`/O/${H('C')}.CSS`, `/o/${H('c')}.css`],
    ];
    for (const [from, to] of cases) assert.deepEqual(r(from), { kind: 'presmerovanie', ciel: to }, from);
    for (const cesta of ['/nic', '/sk/nic/', '/novinky/strana-3', '/o/x.css/', `/o/${H('c')}.css/`]) assert.equal((r(cesta) as { kind: string }).kind, 'nenajdene', cesta);
  });

  it('answers 404 in the prefix language, otherwise in the default one', () => {
    assert.deepEqual(r('/cs/nic/'), { kind: 'nenajdene', jazyk: 'cs' });
    assert.deepEqual(r('/en/x'), { kind: 'nenajdene', jazyk: 'en' });
    assert.deepEqual(r('/hu/x/'), { kind: 'nenajdene', jazyk: 'sk' });
    assert.deepEqual(r('/nic/'), { kind: 'nenajdene', jazyk: 'sk' });
  });

  it('rejects traversal, encodings and odd characters without looking anything up', () => {
    const hostile = ['', 'novinky/', '//', '//novinky/', '/./', '/../', '/novinky/../', '/.env', '/novinky/.git/', '/%2e%2e/', '/novinky%2F', '/%00', '/a b/', '/novinky/?x', '/ž/', `/${'a'.repeat(LIMITY_TLACE.dlzkaCesty)}`, '/a\\b/', '/__proto__/', '/constructor'];
    for (const cesta of hostile) assert.equal((r(cesta) as { kind: string }).kind, 'nenajdene', JSON.stringify(cesta));
    assert.equal(resolvePath(7 as never, m).kind, 'nenajdene');
  });

  it('property: never invents an entry and every redirect lands on one (T22)', () => {
    const random = new Random(0x7e57);
    const pieces = ['/', '/', 'novinky', 'NOVINKY', 'cs', 'sk', 'en', 'o', H('c'), '.css', 'index.html', '.', '..', '%2e', '%2F', '-', '_', 'strana-2', '\\', '?', '#', ' ', 'ž', 'A'];
    const entries = new Set(Object.values(m.subory));
    for (let i = 0; i < 20_000; i += 1) {
      const cesta = random.string(pieces, 8);
      const result = resolvePath(cesta, m);
      if (result.kind === 'subor') {
        assert.ok(entries.has(result.polozka) && Object.hasOwn(m.subory, result.cesta) && result.cesta === cesta, cesta);
      } else if (result.kind === 'presmerovanie') {
        assert.notEqual(result.ciel, cesta);
        assert.equal(resolvePath(result.ciel, m).kind, 'subor', `${cesta} → ${result.ciel}`);
      } else {
        assert.ok(m.jazyky.includes(result.jazyk));
      }
    }
  });

  it('stays linear (or constant) on long hostile paths – growth ratio, no absolute limit', () => {
    const vzory = [(n: number) => '/'.repeat(n), (n: number) => `/${'a/'.repeat(n)}`, (n: number) => `/${'.'.repeat(n)}`, (n: number) => `/${'A'.repeat(n)}`, (n: number) => `/${'a'.repeat(Math.min(n, 200))}/`];
    for (const [index, vzor] of vzory.entries()) {
      const pomer = pomerRastu(vzor, (cesta) => resolvePath(cesta, m as Manifest), 50_000);
      assert.ok(pomer < LINEARNE, `vzor ${index}: pomer ${pomer.toFixed(2)}`);
    }
  });
});
