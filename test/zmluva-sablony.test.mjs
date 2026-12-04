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
