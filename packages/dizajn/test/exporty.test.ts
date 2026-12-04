// Nemenné exporty: zmena exportovaného zoznamu či objektu nesmie vypnúť kontrolu kontrastu ani zmeniť CSS
// (podmienka Strážcu k ADR-0014). / Exports are immutable; mutating them cannot switch off a check.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import * as dizajn from '../src/index.ts';
import { ROLY_POLARITY, povrchVyhovuje } from '../src/povrchy.ts';
import { DVOJICE, MIN_KONTRAST, ROLY, TEMY, TMAVE, VYSOKY_KONTRAST, ZAKLAD, skontrolujTemu, type TemaId } from '../src/temy.ts';

const tokenyCss = await readFile(new URL('../css/tokeny.css', import.meta.url), 'utf8');

/** Hlboko zmrazené; obyčajné objekty bez prototypu (farby OKLCH sú zmrazené záznamy l, c, h). */
function overNemenne(hodnota: unknown, cesta: string): void {
  if (typeof hodnota !== 'object' || hodnota === null || hodnota instanceof Set) return;
  assert.equal(Object.isFrozen(hodnota), true, `${cesta} sa dá zmeniť`);
  const farba = Object.keys(hodnota).join() === 'l,c,h';
  if (!Array.isArray(hodnota) && !farba) assert.equal(Object.getPrototypeOf(hodnota), null, `${cesta} má prototyp`);
  for (const [kluc, vnorene] of Object.entries(hodnota)) overNemenne(vnorene, `${cesta}/${kluc}`);
}

describe('nemenné exporty / immutable exports', () => {
  it('freeze every exported constant deeply, without prototypes', () => {
    const exporty = { ...dizajn, ZAKLAD, ROLY, ROLY_POLARITY };
    for (const [meno, hodnota] of Object.entries(exporty)) overNemenne(hodnota, meno);
  });

  it('cannot be changed to switch off the contrast check', () => {
    assert.throws(() => (DVOJICE as unknown as unknown[]).splice(0), TypeError);
    assert.throws(() => { (MIN_KONTRAST as Record<string, number>)['text'] = 1; }, TypeError);
    assert.throws(() => { (DVOJICE[0] as { minimum?: number }).minimum = 0; }, TypeError);
    assert.ok(skontrolujTemu({ ...TEMY.svetla, text: TEMY.svetla.pozadie }, false).length > 0);
  });

  it('never read the exported sets, which cannot be frozen', () => {
    const tmave = TMAVE as Set<TemaId>;
    const vysoky = VYSOKY_KONTRAST as Set<TemaId>;
    try {
      tmave.clear();
      vysoky.clear();
      assert.equal(dizajn.vytvorCss(), tokenyCss);
      assert.equal(povrchVyhovuje(TEMY.svetla, 'kontrast'), false); // 7 : 1 platí ďalej / 7 : 1 still applies
      const tema = dizajn.parseTemaSablony(dizajn.LYCEUM);
      assert.ok(tema.ok);
      assert.deepEqual({ ...dizajn.odvodPovrchy(tema.tema).temy.kontrast.stranka }, { ...TEMY.kontrast });
    } finally {
      for (const id of ['tmava', 'kontrast-tmava'] as const) tmave.add(id);
      for (const id of ['kontrast', 'kontrast-tmava'] as const) vysoky.add(id);
    }
  });
});
