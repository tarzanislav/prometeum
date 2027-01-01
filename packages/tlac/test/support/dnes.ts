// Variant dňa ukážky (ADR-0019): ukazky/kniznica s dennými údajmi z ukazky/dnes cez skutočnú tlač, CSS témy a bránu.
// Tlač variantov ešte neexistuje (manifest v2 je ďalší krok) – test údaje dňa vloží do kontextu cez `vykresliStranku`
// a obrázok „Dnes“ pridá medzi súbory portálu, ako ho neskôr skopíruje tlač.
// A day variant of the sample through the real printer and gate; the printer itself has no day variants yet.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseDnes, renderPortalPage, vyberDna } from '@prometeum/jadro';
import type { DnesData, Language, Page } from '@prometeum/jadro';
import { nacitajVstup } from '../../scripts/tlac.ts';
import { tlacPortal } from '../../src/index.ts';
import type { VysledokTlace } from '../../src/index.ts';
import { DOMENA, register } from './portal.ts';

const UKAZKY = fileURLToPath(new URL('../../../../ukazky/', import.meta.url));

/** Deň, na ktorý sú ukážkové záznamy. / The day the sample records are written for. */
export const DEN_UKAZKY = '2026-12-04';

export async function ukazkaDna(): Promise<DnesData> {
  const vysledok = parseDnes(JSON.parse(await readFile(`${UKAZKY}dnes/zaznamy.json`, 'utf8')));
  if (!vysledok.ok || vysledok.issues.length > 0) throw new Error(JSON.stringify(vysledok.issues));
  return vysledok.data;
}

const maDenneSekcie = (stranka: Page): boolean => stranka.sekcie.some(({ typ }) => typ === 'dnes' || typ === 'pas-dnes');

/** Vytlačí ukážku knižnice s variantom dňa na stránkach s dennými sekciami. / Prints the sample for one day. */
export async function vytlacDen(datum: string, data: DnesData): Promise<VysledokTlace> {
  const vstup = await nacitajVstup(`${UKAZKY}kniznica`);
  const silueta = { id: 'dnes-silueta', subor: 'dnes-silueta.webp', typ: 'webp', sirka: 480, vyska: 600, zverejnene: true };
  const dni = new Map((['sk', 'cs', 'en'] as const).map((jazyk: Language) => [jazyk, vyberDna(datum, jazyk, data)]));
  return tlacPortal(
    {
      ...vstup,
      subory: [...(vstup.subory as unknown[]), silueta],
      obsahSuborov: new Map([...vstup.obsahSuborov, [silueta.subor, new Uint8Array(await readFile(`${UKAZKY}dnes/subory/silueta.webp`))]]),
    },
    {
      register: register(),
      domena: DOMENA,
      vytlacene: `${datum}T00:00:00Z`,
      vykresliStranku: (stranka, kontext) =>
        renderPortalPage(stranka, maDenneSekcie(stranka) ? { ...kontext, denne: dni.get(kontext.jazyk) ?? null, suborDna: (id) => kontext.resolveFile(`dnes-${id}`) } : kontext),
    },
  );
}
