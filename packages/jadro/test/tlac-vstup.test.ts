// Vstup tlače (ukazky/README.md): portál, zoznam stránok, rubriky, položky a súbory – „parse, don't trust“ so
// slotmi stránok (ADR-0015). Každý kód chyby má prípad. / Print input parsing; every issue code has a case.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  LIMITY_VSTUPU, VSTUP_ISSUE_CODES, jeDatum, parsePolozky, parsePortalTlace, parseRegistry, parseRubriky, parseSubory, parseZoznamStranok,
} from '../src/index.ts';
import type { PageContext, VstupResult } from '../src/index.ts';

const KONTEXT: PageContext = { languages: ['sk', 'cs', 'en'], defaultLanguage: 'sk', categories: 3 };
const REGISTER = (() => {
  const result = parseRegistry({ schema: 1, portals: [{ slug: 'kniznica', status: 'preparing', languages: ['sk', 'cs', 'en'], defaultLanguage: 'sk', name: { sk: 'K', cs: 'K', en: 'L' } }] });
  assert.ok(result.ok);
  return result.registry;
})();

function chyby<T>(result: VstupResult<T>): string[] {
  assert.equal(result.ok, false, 'vstup mal byť odmietnutý / expected a rejection');
  return result.ok ? [] : result.issues.map((issue) => `${issue.path} ${issue.code}`);
}
function hodnota<T>(result: VstupResult<T>): T {
  assert.ok(result.ok, JSON.stringify(result));
  return result.value;
}

describe('parsePortalTlace()', () => {
  const portal = (zmena: Record<string, unknown> = {}): unknown => ({ slug: 'kniznica', jazyky: ['sk', 'cs', 'en'], predvolenyJazyk: 'sk', akcent: null, ...zmena });

  it('matches the registry and keeps the accent', () => {
    assert.equal(hodnota(parsePortalTlace(portal(), REGISTER)).portal.slug, 'kniznica');
    assert.deepEqual({ ...hodnota(parsePortalTlace(portal({ akcent: { odtien: 200, sytost: 0.1 } }), REGISTER)).akcent }, { odtien: 200, sytost: 0.1 });
  });

  it('rejects other portals, languages and odd accents', () => {
    assert.deepEqual(chyby(parsePortalTlace(portal({ slug: 'galeria' }), REGISTER)), ['/slug input.portalUnknown']);
    assert.deepEqual(chyby(parsePortalTlace(portal({ slug: 1 }), REGISTER)), ['/slug input.portalUnknown']);
    assert.deepEqual(chyby(parsePortalTlace(portal({ jazyky: ['sk'] }), REGISTER)), ['/jazyky input.portalMismatch']);
    assert.deepEqual(chyby(parsePortalTlace(portal({ jazyky: 'sk' }), REGISTER)), ['/jazyky type.notArray']);
    assert.deepEqual(chyby(parsePortalTlace(portal({ predvolenyJazyk: 'cs' }), REGISTER)), ['/predvolenyJazyk input.portalMismatch']);
    assert.deepEqual(chyby(parsePortalTlace(portal({ predvolenyJazyk: 'de' }), REGISTER)), ['/predvolenyJazyk input.portalMismatch']);
    for (const akcent of [{ odtien: 1 }, { odtien: 1, sytost: '0.1' }, { odtien: 1, sytost: Infinity }, [1, 2], 'x', { odtien: 1, sytost: 1, x: 1 }]) {
      assert.deepEqual(chyby(parsePortalTlace(portal({ akcent }), REGISTER)), ['/akcent input.accentInvalid'], JSON.stringify(akcent));
    }
    assert.deepEqual(chyby(parsePortalTlace(portal({ akcent: undefined }), REGISTER)), ['/akcent field.missing']);
    assert.deepEqual(chyby(parsePortalTlace(portal({ x: 1 }), REGISTER)), ['/x field.unknown']);
    assert.deepEqual(chyby(parsePortalTlace([], REGISTER)), [' type.notObject']);
  });
});

describe('parseZoznamStranok()', () => {
  it('accepts unique ids and paths with exactly one home page', () => {
    const value = hodnota(parseZoznamStranok([{ id: 'domov', cesta: '' }, { id: 'novinky', cesta: 'novinky' }], KONTEXT));
    assert.deepEqual(value.map((page) => page.cesta), ['', 'novinky']);
  });

  it('rejects reserved, duplicate and invalid paths and ids', () => {
    const z = (pages: unknown): string[] => chyby(parseZoznamStranok([{ id: 'domov', cesta: '' }, ...(pages as unknown[])], KONTEXT));
    for (const cesta of ['ab', 'o', 'assets', 'cdn-cgi', 'strana-2', 'rubrika-x']) assert.deepEqual(z([{ id: 'x', cesta }]), ['/1/cesta input.pathReserved'], cesta);
    for (const cesta of ['A', 'a/b', 'a.b', ' ', 'a'.repeat(65), 7]) assert.deepEqual(z([{ id: 'x', cesta }]), ['/1/cesta input.pathInvalid'], String(cesta));
    assert.deepEqual(z([{ id: 'x', cesta: '' }]), ['/1/cesta input.pathDuplicate']);
    assert.deepEqual(z([{ id: 'domov', cesta: 'abc' }]), ['/1/id input.idDuplicate']);
    assert.deepEqual(z([{ id: '-x', cesta: 'abc' }]), ['/1/id section.idInvalid']);
    assert.deepEqual(chyby(parseZoznamStranok([{ id: 'a', cesta: 'abc' }], KONTEXT)), [' input.homeCount']);
    assert.deepEqual(chyby(parseZoznamStranok([], KONTEXT)), [' items.countInvalid']);
    assert.deepEqual(chyby(parseZoznamStranok(Array.from({ length: LIMITY_VSTUPU.stranky + 1 }, (_, i) => ({ id: `p${i}`, cesta: `p${i}` })), KONTEXT)), [' items.countInvalid']);
  });

  it('rejects an invalid context and input that throws', () => {
    assert.deepEqual(chyby(parseZoznamStranok([], { ...KONTEXT, categories: 9 })), [' context.invalid']);
    const trap = new Proxy([], { get: () => { throw new Error('x'); } });
    assert.deepEqual(chyby(parseZoznamStranok(trap, KONTEXT)), [' document.unreadable']);
  });
});

describe('parseRubriky()', () => {
  it('accepts localized names and rejects duplicates', () => {
    assert.equal(hodnota(parseRubriky([{ id: 'sutaze', nazov: { sk: 'Súťaže' } }], KONTEXT))[0]?.nazov.sk, 'Súťaže');
    assert.deepEqual(chyby(parseRubriky([{ id: 'a', nazov: { sk: 'A' } }, { id: 'a', nazov: { sk: 'B' } }], KONTEXT)), ['/1/id input.idDuplicate']);
    assert.deepEqual(chyby(parseRubriky([{ id: 'a', nazov: { cs: 'A' } }], KONTEXT)), ['/0/nazov/sk language.defaultMissing']);
    assert.deepEqual(chyby(parseRubriky([], { ...KONTEXT, languages: [] })), [' context.invalid']);
  });
});

describe('parsePolozky()', () => {
  const polozka = (zmena: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: 'clanok-1',
    zverejnene: true,
    nazov: { sk: '[Titulok]', en: '[Title]' },
    popis: { sk: '[Krátky text]' },
    datum: '2026-11-28',
    odkaz: { stranka: 'novinky' },
    obrazok: { subor: 'nahlad-1', alt: { sk: '[Popis]' } },
    kategoria: 1,
    stitok: { sk: 'Súťaže' },
    podpis: { sk: '[Autor]' },
    zaradenie: ['sutaze'],
    ...zmena,
  });

  it('reads a full item and keeps the published flag as it is', () => {
    const [item] = hodnota(parsePolozky([polozka(), polozka({ id: 'b', zverejnene: false, obrazok: { subor: 'x', decorative: true } })], 'clanky', KONTEXT));
    assert.equal(item?.zverejnene, true);
    assert.deepEqual({ ...item?.odkaz as object }, { stranka: 'novinky' });
    const [material] = hodnota(parsePolozky([polozka({ material: { predmet: { sk: 'Dejepis' }, velkost: 524288, format: 'PDF' } })], 'materialy', KONTEXT));
    assert.equal(material?.material?.format, 'PDF');
  });

  it('rejects everything the README forbids', () => {
    const p = (zmena: Record<string, unknown>, zdroj: 'clanky' | 'materialy' = 'clanky'): string[] => chyby(parsePolozky([polozka(zmena)], zdroj, KONTEXT));
    assert.deepEqual(p({ material: { velkost: 1, format: 'PDF' } }), ['/0/material input.fieldNotAllowed']);
    assert.deepEqual(p({ material: { velkost: 1, format: 'pdf' } }, 'materialy'), ['/0/material/format input.formatInvalid']);
    assert.deepEqual(p({ datum: '2026-02-30' }), ['/0/datum input.dateInvalid']);
    // Kotvu „#…“ overí až brána na stránke, kde sa položka zobrazí. / The gate checks the anchor on the page.
    assert.equal(hodnota(parsePolozky([polozka({ odkaz: '#s-cislo' })], 'clanky', KONTEXT))[0]?.odkaz, '#s-cislo');
    assert.deepEqual(p({ odkaz: 'javascript:alert(1)' }), ['/0/odkaz link.schemeNotAllowed']);
    assert.deepEqual(p({ obrazok: { subor: 'x', decorative: true, alt: { sk: 'a' } } }), ['/0/obrazok/alt image.altWithDecorative']);
    assert.deepEqual(p({ obrazok: { subor: 'x' } }), ['/0/obrazok/alt field.missing']);
    assert.deepEqual(p({ obrazok: 'x' }), ['/0/obrazok type.notObject']);
    assert.deepEqual(p({ kategoria: 3 }), ['/0/kategoria category.outOfRange']);
    assert.deepEqual(p({ zverejnene: 'true' }), ['/0/zverejnene type.notBoolean']);
    assert.deepEqual(p({ nazov: { sk: 'a​b' } }), ['/0/nazov/sk text.forbiddenChar']);
    assert.deepEqual(p({ popis: { sk: 'x'.repeat(LIMITY_VSTUPU.popis + 1) } }), ['/0/popis/sk text.tooLong']);
    assert.deepEqual(p({ zaradenie: [] }), ['/0/zaradenie items.countInvalid']);
    assert.deepEqual(p({ tajne: 1 }), ['/0/tajne field.unknown']);
    assert.deepEqual(chyby(parsePolozky([polozka(), polozka()], 'clanky', KONTEXT)), ['/1/id input.idDuplicate']);
    assert.deepEqual(chyby(parsePolozky([], 'clanky', { ...KONTEXT, defaultLanguage: 'de' as never })), [' context.invalid']);
  });

  it('checks real dates', () => {
    for (const ok of ['2026-12-04', '2024-02-29']) assert.ok(jeDatum(ok), ok);
    for (const bad of ['2026-13-01', '2025-02-29', '2026-1-1', '20261204', 1, null]) assert.ok(!jeDatum(bad), String(bad));
  });
});

describe('parseSubory()', () => {
  const subor = (zmena: Record<string, unknown> = {}): Record<string, unknown> => ({ id: 'police', subor: 'police.webp', typ: 'webp', sirka: 1040, vyska: 760, zverejnene: true, ...zmena });

  it('reads image files', () => {
    assert.equal(hodnota(parseSubory([subor(), subor({ id: 'b', subor: 'b.png', typ: 'png', zverejnene: false })], KONTEXT)).length, 2);
  });

  it('rejects paths, SVG, mismatched types and duplicates', () => {
    const f = (zmena: Record<string, unknown>): string[] => chyby(parseSubory([subor(zmena)], KONTEXT));
    for (const name of ['../x.png', 'a/b.png', 'x.svg', 'X.png', '.png', 'x.PNG', 'x.png.exe']) assert.deepEqual(f({ subor: name }), ['/0/subor input.fileNameInvalid'], name);
    assert.deepEqual(f({ typ: 'svg' }), ['/0/typ input.fileTypeMismatch']);
    assert.deepEqual(f({ typ: 'png' }), ['/0/typ input.fileTypeMismatch']);
    assert.deepEqual(f({ sirka: 0 }), ['/0/sirka image.sizeInvalid']);
    assert.deepEqual(chyby(parseSubory([subor(), subor({ id: 'iny' })], KONTEXT)), ['/1/subor input.fileNameDuplicate']);
  });

  it('has stable issue codes', () => {
    assert.equal(new Set(VSTUP_ISSUE_CODES).size, VSTUP_ISSUE_CODES.length);
  });
});
