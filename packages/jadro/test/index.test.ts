import assert from 'node:assert/strict';
import { it } from 'node:test';
import * as core from '../src/index.ts';
import type { Catalog } from '../src/index.ts';

it('exposes the public API', () => {
  assert.deepEqual(Object.keys(core).sort(), ['CATALOGS', 'DEFAULT_LANGUAGE', 'LANGUAGES', 'isLanguage', 'message', 'negotiateLanguage', 'placeholderNames']);
});

// Kontroly typov: neúplný alebo rozšírený katalóg musí zlyhať už pri `pnpm run typecheck`.
// Type-level checks: an incomplete or extended catalog must fail type checking.
// @ts-expect-error – chýbajúce kľúče / missing keys
const incomplete: Catalog = { 'app.name': 'Prometeum' };
const extended: Catalog = {
  ...core.CATALOGS.sk,
  // @ts-expect-error – kľúč, ktorý slovenčina nepozná / a key Slovak does not define
  'extra.key': 'x',
};
void incomplete;
void extended;
