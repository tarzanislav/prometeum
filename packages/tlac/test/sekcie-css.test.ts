// Vykreslenie a vzhľad patria k sebe: každá trieda, ktorú renderer zapíše v nových sekciách, a každý variant modelu má
// pravidlo v spoločnom CSS – nový variant sa nezobrazí potichu bez vzhľadu (audit S8). Balík tlac vidí oba balíky.
// Every class of the added sections and every model variant has a rule in the shared stylesheet.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { ASSETS } from '@prometeum/dizajn';
import { VRCH_KARTY } from '../../jadro/src/portal/karty.ts';
import { FAKTY } from '../../jadro/src/portal/obsahove-sekcie.ts';
import { KROKY, MEDZERY_MRIEZKY, ROZVRHNUTIA, UVODY, ZOZNAMY, ZVYRAZNENIA } from '../../jadro/src/portal/sekcie.ts';
import { PAGE_LIMITS } from '../../jadro/src/stranky/model.ts';

const css = (await readFile(new URL(`../../../site${ASSETS.css[0] ?? ''}`, import.meta.url), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '');
const maPravidlo = (trieda: string): boolean => new RegExp(`\\.${trieda}(?![a-z0-9-])`).test(css);

describe('triedy variantov / variant classes', () => {
  // Predvolený vzhľad nepotrebuje vlastné pravidlo. / Defaults need no rule of their own.
  const PREDVOLENE = new Set(['rozvrhnutie-rovnomerne', 'zoznam-riadky', 'zoznam-riadky-miniatura']);

  it('have a rule in portal.css', () => {
    const triedy = [
      ...Object.values(UVODY).map((v) => v.trieda),
      ...Object.keys(VRCH_KARTY).map((karta) => `karta-${karta}`),
      ...Object.values(ROZVRHNUTIA),
      ...Object.values(MEDZERY_MRIEZKY).filter((trieda) => trieda !== false),
      ...Object.values(ZOZNAMY).map((v) => v.trieda),
      ...Object.values(ZVYRAZNENIA).map((v) => v.trieda),
      ...Object.values(KROKY).map((v) => v.trieda),
      ...Object.values(FAKTY).map((v) => v.trieda),
      ...Array.from({ length: PAGE_LIMITS.timetableColumns }, (_, index) => `stlpcov-${index + 1}`),
    ];
    assert.deepEqual(triedy.filter((trieda) => !PREDVOLENE.has(trieda) && !maPravidlo(trieda)), []);
  });

  it('cover every class the added sections and the daily content write', async () => {
    const subory = ['obsahove-sekcie.ts', 'dnes.ts'].map((meno) => readFile(new URL(`../../jadro/src/portal/${meno}`, import.meta.url), 'utf8'));
    const zdroj = (await Promise.all(subory)).join('\n');
    const triedy = new Set([...zdroj.matchAll(/cls\(([^\n]*?)\)[\],]/g)].flatMap(([, casti = '']) => [...casti.matchAll(/'([a-z][a-z0-9-]*)'/g)].map(([, trieda = '']) => trieda)));
    assert.ok(triedy.size > 55, String(triedy.size));
    // Bez vlastného pravidla: figúra a autor dedia vzhľad figure a figcaption. / These inherit their look.
    const BEZ_VZHLADU = new Set(['galeria-figura', 'galeria-autor']);
    assert.deepEqual([...triedy].filter((trieda) => !BEZ_VZHLADU.has(trieda) && !maPravidlo(trieda)), []);
  });
});
