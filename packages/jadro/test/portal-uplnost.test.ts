// Úplnosť vykreslenia (audit S8): každý typ sekcie a každý variant z modelu má položku v tabuľke vykreslenia.
// Kontrola typov to vynucuje cez `satisfies Record<…>`; tento test stráži, že tabuľky nikto neobíde ani nerozšíri.
// Rendering completeness: every section type and variant of the model has an entry in the rendering tables.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { VRCH_KARTY } from '../src/portal/karty.ts';
import { KROKY, ROZVRHNUTIA, UVODY, VYKRESLENIE, ZOZNAMY, ZVYRAZNENIA } from '../src/portal/sekcie.ts';
import { FEATURE_VARIANTS, GRID_CARDS, GRID_LAYOUTS, INTRO_VARIANTS, LIST_VARIANTS, SECTION_TYPES, STEPS_VARIANTS } from '../src/stranky/model.ts';
import type { SectionType, StepsVariant } from '../src/stranky/model.ts';

const TABULKY: readonly (readonly [string, object, readonly string[]])[] = [
  ['typy sekcií', VYKRESLENIE, SECTION_TYPES.filter((typ) => typ !== 'pas-dnes')],
  ['uvod', UVODY, INTRO_VARIANTS],
  ['mriezka – karta', VRCH_KARTY, GRID_CARDS],
  ['mriezka – rozvrhnutie', ROZVRHNUTIA, GRID_LAYOUTS],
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
bezTextu satisfies Readonly<Record<Exclude<SectionType, 'pas-dnes'>, unknown>>;
const { rebricek: _rebricek, ...bezRebricka } = KROKY;
// @ts-expect-error – chýba variant `rebricek` / the variant `rebricek` is missing
bezRebricka satisfies Readonly<Record<StepsVariant, unknown>>;
