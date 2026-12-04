// Zmluva medzi témou šablóny (ADR-0014, @prometeum/dizajn) a modelom stránky (ADR-0015, @prometeum/jadro).
// Balíky na seba nezávisia, preto súlad mien povrchov a počtu kategórií stráži tento test.
// Contract between the template theme and the page model: the packages are independent, so this test keeps them in sync.
import assert from 'node:assert/strict';
import { it } from 'node:test';

import { MAX_KATEGORII, POVRCHY } from '../packages/dizajn/src/index.ts';
import { SURFACES } from '../packages/jadro/src/index.ts';
import { MAX_CATEGORIES } from '../packages/jadro/src/stranky/model.ts';

it('povrchy témy a stránky sú rovnaké a v rovnakom poradí / surfaces match', () => {
  assert.deepEqual([...SURFACES], [...POVRCHY]);
});

it('najväčší počet kategórií je rovnaký / the category limit matches', () => {
  assert.equal(MAX_CATEGORIES, MAX_KATEGORII);
  assert.equal(POVRCHY.filter((p) => p.startsWith('kat-')).length, MAX_KATEGORII);
});

it('kresby ikon a motívov pokrývajú sady stránky / icon and motif drawings match the page sets', async () => {
  const { IKONY, MOTIVY } = await import('../packages/dizajn/src/ikony.ts');
  const { ICONS, MOTIFS } = await import('../packages/jadro/src/index.ts');
  assert.deepEqual(Object.keys(IKONY).filter((meno) => !['ponuka', 'sipka'].includes(meno)), [...ICONS]);
  assert.deepEqual(Object.keys(MOTIVY), [...MOTIFS]);
});

it('vzhľad témy je platný kontext vykreslenia / the theme look is a valid rendering context', async () => {
  const { LYCEUM, parseTemaSablony, vzhladTemy } = await import('../packages/dizajn/src/index.ts');
  const tema = parseTemaSablony(JSON.parse(JSON.stringify(LYCEUM)));
  assert.ok(tema.ok);
  const vzhlad = vzhladTemy(tema.tema);
  for (const povrch of [vzhlad.hlavicka, vzhlad.pata, vzhlad.lista]) assert.ok(povrch === null || SURFACES.includes(povrch), String(povrch));
  assert.equal(vzhlad.kategorie, LYCEUM.kategorie.odtiene.length);
});
