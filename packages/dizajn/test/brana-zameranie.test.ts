// Obrys zamerania na stránkach brány (site/assets/pripravujeme.*.css): aspoň 3 : 1 k pozadiu aj k ploche, vo svetlej
// aj v tmavej téme (WCAG 2.2, 1.4.11). / Focus outline contrast of the gateway pages in both colour schemes.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { it } from 'node:test';
import { kontrast, maxSytost, oklch } from '../src/farby.ts';
import type { Oklch } from '../src/farby.ts';

const ASSETS = new URL('../../../site/assets/', import.meta.url);

it('the focus outline of the gateway pages has at least 3:1 contrast in the light and the dark theme', async () => {
  const mena = (await readdir(ASSETS)).filter((meno) => meno.startsWith('pripravujeme.'));
  assert.equal(mena.length, 1);
  const css = await readFile(new URL(mena[0] ?? '', ASSETS), 'utf8');
  const obrys = /a:focus-visible \{\s*outline: (\d+)px solid var\((--[a-z]+)\);/.exec(css);
  assert.ok(obrys && Number(obrys[1]) >= 2, 'obrys aspoň 2 px farbou tokenu');
  // Prvý blok :root je svetlá téma, druhý (prefers-color-scheme: dark) tmavá. / The first :root is light, the second dark.
  const temy = [...css.matchAll(/:root \{([^}]*)\}/g)].map(([, telo = '']) =>
    new Map([...telo.matchAll(/(--[a-z]+): oklch\(([\d.]+)% ([\d.]+) ([\d.]+)\)/g)].map(([, meno = '', l, c, h]): [string, Oklch] => [meno, oklch(Number(l), Number(c), Number(h))])));
  assert.equal(temy.length, 2);
  for (const [i, farby] of temy.entries()) {
    const farba = (meno: string): Oklch => {
      const hodnota = farby.get(meno);
      assert.ok(hodnota, meno);
      // Mimo sRGB prehliadač zníži sýtosť; jas ostáva. / Out of sRGB the chroma is reduced, lightness stays.
      return { ...hodnota, c: Math.min(hodnota.c, maxSytost(hodnota.l, hodnota.h)) };
    };
    for (const pozadie of ['--popol', '--plocha']) {
      const pomer = kontrast(farba(obrys[2] ?? ''), farba(pozadie));
      assert.ok(pomer >= 3, `${i === 0 ? 'svetlá' : 'tmavá'} téma, ${pozadie}: ${pomer.toFixed(2)} : 1`);
    }
  }
});
