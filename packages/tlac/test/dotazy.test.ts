// Dotazy s právami verejnosti: poradia, počty, text v jazyku, položka pre renderer a opätovné overenie.
// Queries with public rights: orders, counts, localized text, the renderer item and the re-check.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PAGE_LIMITS, parsePage, parsePolozky } from '@prometeum/jadro';
import type { PageContext, PolozkaVstupu, Query } from '@prometeum/jadro';
import { naPolozku, navigovatelne, predvolenyPocet, sekcie, sekcieDotazov, text, vyber } from '../src/dotazy.ts';
import type { Odkazy, Verejne } from '../src/dotazy.ts';

const KONTEXT: PageContext = { languages: ['sk', 'en'], defaultLanguage: 'sk', categories: 2 };

function polozky(vstup: unknown[]): readonly PolozkaVstupu[] {
  const result = parsePolozky(vstup, 'materialy', KONTEXT);
  assert.ok(result.ok, JSON.stringify(result));
  return result.value;
}

const zoznam = polozky([
  { id: 'b', zverejnene: true, nazov: { sk: 'Beta' }, datum: '2026-12-10', odkaz: 'https://example.org/b' },
  { id: 'a', zverejnene: true, nazov: { sk: 'Alfa', en: 'Alpha' }, datum: '2026-12-01', odkaz: { stranka: 'domov' }, zaradenie: ['x'] },
  { id: 'c', zverejnene: true, nazov: { sk: 'Cé' }, odkaz: '/x/' },
  { id: 'd', zverejnene: true, nazov: { sk: 'Delta' }, datum: '2026-12-04', odkaz: '/y/', material: { predmet: { sk: 'Dejepis' }, rocnik: { en: 'Year 4', sk: '4. ročník' }, velkost: 10, format: 'PDF' }, obrazok: { subor: 'obr', decorative: true } },
]);
const verejne: Verejne = { polozky: new Map([['materialy', zoznam]]), povolene: new Set(zoznam), rubriky: [], datum: '2026-12-04', predvoleny: 'sk' };
const odkazy: Odkazy = {
  cestaStranky: (id, jazyk) => (id === 'domov' ? (jazyk === 'sk' ? '/' : `/${jazyk}/`) : null),
  subor: (id) => (id === 'obr' ? { src: `/o/${'a'.repeat(64)}.png`, sirka: 1, vyska: 1 } : null),
};
const ids = (q: Query, jazyk: 'sk' | 'en' = 'sk'): string[] => vyber(verejne, q, jazyk).map((p) => p.id);

describe('vyber()', () => {
  it('orders by date and title (code points), items without a date last', () => {
    assert.deepEqual(ids({ zdroj: 'materialy' }), ['b', 'a', 'c', 'd']);
    assert.deepEqual(ids({ zdroj: 'materialy', poradie: 'najnovsie' }), ['b', 'd', 'a', 'c']);
    assert.deepEqual(ids({ zdroj: 'materialy', poradie: 'najstarsie' }), ['a', 'd', 'b', 'c']);
    assert.deepEqual(ids({ zdroj: 'materialy', poradie: 'abecedne' }), ['a', 'b', 'c', 'd']);
    assert.deepEqual(ids({ zdroj: 'materialy', poradie: 'abecedne' }, 'en'), ['a', 'b', 'c', 'd']);
    assert.deepEqual(ids({ zdroj: 'materialy', poradie: 'najblizsie' }), ['d', 'b']);
    assert.deepEqual(ids({ zdroj: 'materialy', filter: 'x' }), ['a']);
    assert.deepEqual(ids({ zdroj: 'clanky' }), []);
  });
});

describe('naPolozku()', () => {
  it('builds the renderer item in the page language or, whole, in the default one', () => {
    const [b, a, , d] = zoznam;
    assert.ok(a && b && d);
    assert.deepEqual({ ...naPolozku(a, 'en', verejne, odkazy) }, { id: 'a', nazov: 'Alpha', odkaz: '/en/', datum: '2026-12-01' });
    assert.deepEqual({ ...naPolozku(b, 'en', verejne, odkazy) }, { id: 'b', nazov: 'Beta', odkaz: 'https://example.org/b', lang: 'sk', datum: '2026-12-10' });
    const material = naPolozku(d, 'sk', verejne, odkazy);
    assert.deepEqual({ ...material.material }, { velkost: 10, format: 'PDF', predmet: 'Dejepis', rocnik: '4. ročník' });
    assert.equal(material.obrazok?.alt, null);
    assert.deepEqual({ ...naPolozku(d, 'en', verejne, odkazy).material }, { velkost: 10, format: 'PDF', predmet: 'Dejepis', rocnik: '4. ročník' });
  });

  it('refuses anything that is not published, unknown pages and unpublished files', () => {
    const [b, a, , d] = zoznam;
    assert.ok(a && b && d);
    assert.throws(() => naPolozku({ ...b }, 'sk', verejne, odkazy), /not public/);
    assert.throws(() => naPolozku({ ...b, zverejnene: false }, 'sk', { ...verejne, povolene: new Set([{ ...b, zverejnene: false }]) }, odkazy), /not public/);
    assert.throws(() => naPolozku(a, 'sk', verejne, { ...odkazy, cestaStranky: () => null }), /page not public/);
    assert.throws(() => naPolozku(d, 'sk', verejne, { ...odkazy, subor: () => null }), /file not public/);
  });
});

describe('page helpers', () => {
  it('finds sections, queries, navigable lists and default counts', () => {
    const result = parsePage({
      schema: 1,
      sekcie: [
        { typ: 'uvod', variant: 'jednoduchy', nadpis: { sk: 'X' } },
        { typ: 'dvojstlpec', pomer: '2:1', hlavny: { typ: 'zoznam', variant: 'riadky', dotaz: { zdroj: 'clanky' }, strankovanie: true }, bocny: { typ: 'kalendar', dotaz: { zdroj: 'udalosti' } } },
        { typ: 'tabulka', popis: { sk: 'T' }, stlpce: ['nazov', 'typ'], dotaz: { zdroj: 'materialy' } },
      ],
    }, KONTEXT);
    assert.ok(result.ok, JSON.stringify(result));
    assert.deepEqual(sekcie(result.page).map((s) => s.typ), ['uvod', 'dvojstlpec', 'zoznam', 'kalendar', 'tabulka']);
    const mapa = sekcieDotazov(result.page);
    assert.deepEqual([...mapa.values()].map((s) => s.typ), ['zoznam', 'kalendar', 'tabulka']);
    assert.deepEqual(navigovatelne(result.page).map((s) => s.typ), ['zoznam']);
    assert.deepEqual([...mapa.values()].map(predvolenyPocet), [PAGE_LIMITS.queryCount, 10, PAGE_LIMITS.queryCount]);
    assert.equal(predvolenyPocet(undefined), PAGE_LIMITS.queryCount);
    assert.equal(predvolenyPocet(sekcie(result.page)[0]), PAGE_LIMITS.queryCount);
    assert.equal(text(undefined, 'sk', 'sk'), undefined);
    assert.equal(text({ sk: 'a' }, 'en', 'sk'), 'a');
  });
});
