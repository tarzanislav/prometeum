// Testovací priečinok portálu (formát ukazky/README.md) v dočasnom adresári – vytvorí ho mkdtemp, test ho zmaže.
// Writes the synthetic portal folder into a temporary directory created with mkdtemp; tests remove it.
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { OBRAZKY, vstupneSubory } from './portal.ts';

/** Vytvorí dočasný koreň a v ňom priečinky portálov; vráti cestu ku koreňu. / Creates a temp root with portals. */
export async function docasnyPriecinok(sluggy: readonly string[] = ['kniznica']): Promise<string> {
  const koren = await mkdtemp(join(tmpdir(), 'prometeum-tlac-'));
  for (const slug of sluggy) {
    const priecinok = join(koren, 'vstup', slug);
    for (const [meno, obsah] of Object.entries(vstupneSubory(slug))) {
      await mkdir(dirname(join(priecinok, meno)), { recursive: true });
      await writeFile(join(priecinok, meno), JSON.stringify(obsah, null, 2));
    }
    await mkdir(join(priecinok, 'subory'), { recursive: true });
    for (const [meno, bajty] of Object.entries(OBRAZKY)) await writeFile(join(priecinok, 'subory', meno), bajty);
  }
  return koren;
}
