// Úplnosť vykreslenia (audit S8): každý typ sekcie a každý variant z modelu má položku v tabuľke vykreslenia.
// Kontrola typov to vynucuje cez `satisfies Record<…>`; tento test stráži, že tabuľky nikto neobíde ani nerozšíri.
// Rendering completeness: every section type and variant of the model has an entry in the rendering tables.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DENNE_BLOKY } from '../src/portal/dnes.ts';
import { VRCH_KARTY } from '../src/portal/karty.ts';
import { FAKTY } from '../src/portal/obsahove-sekcie.ts';
import { KROKY, MEDZERY_MRIEZKY, ROZVRHNUTIA, TABULKY as TABULKY_VARIANTY, UVODY, VYKRESLENIE, ZOZNAMY, ZVYRAZNENIA } from '../src/portal/sekcie.ts';
import {
  DAILY_SOURCES, FACTS_VARIANTS, FEATURE_VARIANTS, GRID_CARDS, GRID_GAPS, GRID_LAYOUTS, INTRO_VARIANTS, LIST_VARIANTS, SECTION_TYPES, STEPS_VARIANTS, TABLE_VARIANTS,
} from '../src/stranky/model.ts';
import type { SectionType, StepsVariant } from '../src/stranky/model.ts';

const TABULKY: readonly (readonly [string, object, readonly string[]])[] = [
  ['typy sekcií', VYKRESLENIE, SECTION_TYPES],
  ['denné zdroje', DENNE_BLOKY, DAILY_SOURCES],
  ['uvod', UVODY, INTRO_VARIANTS],
  ['mriezka – karta', VRCH_KARTY, GRID_CARDS],
  ['mriezka – rozvrhnutie', ROZVRHNUTIA, GRID_LAYOUTS],
  ['mriezka – medzery', MEDZERY_MRIEZKY, GRID_GAPS],
  ['tabulka', TABULKY_VARIANTY, TABLE_VARIANTS],
  ['fakty', FAKTY, FACTS_VARIANTS],
  ['zoznam', ZOZNAMY, LIST_VARIANTS],
  ['zvyraznene', ZVYRAZNENIA, FEATURE_VARIANTS],
  ['cislovany-zoznam', KROKY, STEPS_VARIANTS],
];

describe('tabuľky vykreslenia / rendering tables', () => {
  for (const [meno, tabulka, hodnoty] of TABULKY) {
    it(`${meno}: covers exactly the model values and is frozen`, () => {
      assert.deepEqual(Object.keys(tabulka).sort(), [...hodnoty].sort());
      assert.ok(Object.isFrozen(tabulka));
    });
  }
});

// Kontrola typov: neúplná tabuľka musí zlyhať pri `pnpm run typecheck`. / An incomplete table must fail type checking.
const { text: _text, ...bezTextu } = VYKRESLENIE;
// @ts-expect-error – chýba vykreslenie typu `text` / the renderer of `text` is missing
bezTextu satisfies Readonly<Record<SectionType, unknown>>;
const { rebricek: _rebricek, ...bezRebricka } = KROKY;
// @ts-expect-error – chýba variant `rebricek` / the variant `rebricek` is missing
bezRebricka satisfies Readonly<Record<StepsVariant, unknown>>;
