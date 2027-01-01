// Ukážka „Dnes v Prometeu“ (ADR-0019, bod 9): vymyslené záznamy ukazky/dnes prejdú overením a variant dňa ukážky
// knižnice prejde skutočnou tlačou, CSS témy aj bránou vo všetkých jazykoch. Základná tlač ostáva bez denných údajov
// a v lište odkazuje na prvú stránku so sekciou `dnes`.
// The invented daily sample passes validation, the real printer and the gate in every language.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { LANGUAGES, parseManifest, rozmeryObrazka } from '@prometeum/jadro';
import type { Language } from '@prometeum/jadro';
import { nacitajVstup } from '../scripts/tlac.ts';
import { tlacPortal } from '../src/index.ts';
import type { VysledokTlace } from '../src/index.ts';
import { DEN_UKAZKY, ukazkaDna, vytlacDen } from './support/dnes.ts';
import { DOMENA, moznosti, register, vstup, vstupneSubory } from './support/portal.ts';

const KNIZNICA = fileURLToPath(new URL('../../../ukazky/kniznica', import.meta.url));
const uvod = (jazyk: Language): string => (jazyk === 'sk' ? '/' : `/${jazyk}/`);

/** Stránky vytlačeného portálu podľa cesty. / Printed pages by path. */
function stranky(vysledok: VysledokTlace): Map<string, string> {
  assert.ok(vysledok.ok, JSON.stringify(vysledok));
  const portal = register().portals.find(({ slug }) => slug === vysledok.slug);
  assert.ok(portal);
  const manifest = parseManifest(vysledok.manifest, { portal, domena: DOMENA });
  assert.ok(manifest.ok);
  return new Map(
    Object.entries(manifest.manifest.subory)
      .filter(([, polozka]) => polozka.typ === 'html')
      .map(([cesta, polozka]) => [cesta, new TextDecoder().decode(vysledok.objekty.get(`${vysledok.slug}/o/${polozka.hash}.html`))]),
  );
}

describe('ukazky/dnes', () => {
  it('is obviously invented and carries no real source, person or address', async () => {
    const zaznamy = await readFile(new URL('../../../ukazky/dnes/zaznamy.json', import.meta.url), 'utf8');
    assert.doesNotMatch(zaznamy, /https?:|webnode|"zdroje"|"qid"/);
    for (const { typ, id } of (JSON.parse(zaznamy) as { zaznamy: { typ: string; id: string }[] }).zaznamy) assert.match(id, /ukazka|silueta/, typ);
    const bajty = new Uint8Array(await readFile(new URL('../../../ukazky/dnes/subory/silueta.webp', import.meta.url)));
    assert.deepEqual({ ...rozmeryObrazka(bajty, 'webp') }, { sirka: 480, vyska: 600 });
  });

  it('prints the day variant with all nine sources, one credited image and the strip in every language', async () => {
    const vytlacene = stranky(await vytlacDen(DEN_UKAZKY, await ukazkaDna()));
    for (const jazyk of LANGUAGES) {
      const dnes = vytlacene.get(`${uvod(jazyk)}dnes/`) ?? '';
      assert.equal(dnes.split('class="dnes-blok ').length - 1, 9, jazyk);
      assert.equal(dnes.split('class="dnes-figura"').length - 1, 1, jazyk);
      assert.ok(dnes.includes('href="https://creativecommons.org/licenses/by/3.0/"'), jazyk);
      assert.equal(dnes.split(`<time class="den-variantu" datetime="${DEN_UKAZKY}">`).length - 1, 2, 'the bar and the leaf');
      const domov = vytlacene.get(uvod(jazyk)) ?? '';
      const [pred = '', pas = ''] = domov.split('<div class="dnes-pas">');
      assert.doesNotMatch(pred, /class="dnes-blok /, jazyk);
      assert.equal(pas.split('class="dnes-blok ').length - 1, 4, jazyk);
      // Ostatné stránky variant nemajú – len odkaz. / Other pages have no day variant, only the link.
      const novinky = vytlacene.get(`${uvod(jazyk)}novinky/`) ?? '';
      assert.doesNotMatch(novinky, /den-variantu/);
      assert.ok(novinky.includes(`<p class="lista-den"><a href="${uvod(jazyk)}dnes/#s-dnes">`), jazyk);
    }
  });

  it('another day has no sample content, only what does not depend on the day', async () => {
    const dnes = stranky(await vytlacDen('2026-07-15', await ukazkaDna())).get('/dnes/') ?? '';
    assert.doesNotMatch(dnes, /dnes-blok-(?:vyrocie-dna|meniny|pamatny-den)/);
    assert.match(dnes, /dnes-blok-citat-dna/);
  });
});

describe('základná tlač / the base print', () => {
  it('keeps the daily sections empty and links the daily page from every bar', async () => {
    const vytlacene = stranky(await tlacPortal(await nacitajVstup(KNIZNICA), { register: register(), domena: DOMENA, vytlacene: `${DEN_UKAZKY}T00:00:00Z` }));
    for (const [cesta, html] of vytlacene) {
      assert.doesNotMatch(html, /den-variantu|class="dnes/, cesta);
      const jazyk = LANGUAGES.find((j) => j !== 'sk' && cesta.startsWith(`/${j}/`)) ?? 'sk';
      assert.ok(html.includes(`<a href="${uvod(jazyk)}dnes/#s-dnes"${cesta.endsWith('/dnes/') ? ' aria-current="page"' : ''}>`), cesta);
    }
    assert.ok(vytlacene.get('/dnes/')?.includes('<div id="s-dnes"></div>'));
  });

  it('links the first page in stranky.json order, without an anchor when the section has no id', async () => {
    const odkazy = new Set<string | null | undefined>();
    const subory = vstupneSubory() as Record<string, { sekcie: unknown[] }>;
    for (const id of ['domov', 'novinky']) subory[`stranky/${id}.json`]?.sekcie.push({ typ: 'dnes', ...(id === 'novinky' ? { id: 'dnes' } : {}), zdroje: ['meniny'] });
    const spy = moznosti();
    const vysledok = await tlacPortal(vstup(subory), { ...spy, vykresliStranku: (stranka, kontext) => { odkazy.add(kontext.odkazDnes); return spy.vykresliStranku?.(stranka, kontext) ?? ''; } });
    assert.ok(vysledok.ok, JSON.stringify(vysledok));
    assert.deepEqual([...odkazy], ['/', '/cs/', '/en/']);
  });
});
