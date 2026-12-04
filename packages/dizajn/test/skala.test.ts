import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MEDZERY, MIERKY, OKNO, SKUPINY_TOKENOV, TYPOGRAFIA, plynulaVelkost, velkostKroku, zasobnikPisma } from '../src/skala.ts';

// Vyhodnotí náš zápis clamp(a, b ± c·vw, d) pri danej šírke okna (px). / Evaluates our clamp() output.
function vyhodnot(clamp: string, oknoPx: number): number {
  const m = /^clamp\((-?[\d.]+)rem, (-?)([\d.]+)rem ([+-]) ([\d.]+)vw, ([\d.]+)rem\)$/.exec(clamp);
  assert.ok(m, clamp);
  const [, min, znamienko, posun, operator, sklon, max] = m;
  const stred = (znamienko ? -1 : 1) * Number(posun) * 16 + (operator === '-' ? -1 : 1) * (Number(sklon) / 100) * oknoPx;
  return Math.min(Number(max) * 16, Math.max(Number(min) * 16, stred));
}

describe('plynulaVelkost', () => {
  it('writes a rem-based clamp() between the two viewport widths', () => {
    assert.equal(plynulaVelkost(16, 20), 'clamp(1rem, 0.9167rem + 0.3704vw, 1.25rem)');
    assert.equal(plynulaVelkost(16, 16), '1rem');
  });

  it('handles a negative intercept and a shrinking size', () => {
    assert.equal(plynulaVelkost(10, 100), 'clamp(0.625rem, -1.25rem + 8.3333vw, 6.25rem)');
    assert.equal(plynulaVelkost(20, 16), 'clamp(1rem, 1.3333rem - 0.3704vw, 1.25rem)');
  });

  it('reaches the bounds exactly at the viewport limits', () => {
    const clamp = plynulaVelkost(17, 20);
    assert.ok(Math.abs(vyhodnot(clamp, OKNO.min) - 17) < 0.01);
    assert.ok(Math.abs(vyhodnot(clamp, OKNO.max) - 20) < 0.01);
    assert.equal(vyhodnot(clamp, 200), 17);
    assert.equal(vyhodnot(clamp, 3840), 20);
  });
});

describe('typografická škála / type scale', () => {
  it('keeps body text at 17 px on phones and 20 px on PCs', () => {
    assert.deepEqual(velkostKroku(0), [17, 20]);
    const [mobil] = velkostKroku(0);
    assert.ok(mobil >= 16 && mobil <= 18);
  });

  it('grows with every step and never goes below 14 px', () => {
    let predosla = [0, 0];
    for (const krok of TYPOGRAFIA.kroky) {
      const [min, max] = velkostKroku(krok);
      assert.ok(min > (predosla[0] ?? 0) && max > (predosla[1] ?? 0));
      assert.ok(min >= 14, `krok ${krok}: ${min}px`);
      predosla = [min, max];
    }
  });

  it('lets 200 % zoom still double the text (max ≤ 2.5 × min, WCAG 1.4.4)', () => {
    for (const krok of TYPOGRAFIA.kroky) {
      const [min, max] = velkostKroku(krok);
      assert.ok(max / min <= 2.5, `krok ${krok}`);
    }
  });

  it('scales the whole page for projectors through the root size', () => {
    assert.deepEqual({ ...MIERKY }, { velka: '125%', projektor: '150%' });
    assert.ok(velkostKroku(0)[1] * 1.5 >= 30);
  });
});

describe('zásobník písiem / font stacks', () => {
  it('quotes family names and leaves generic families alone', () => {
    assert.equal(zasobnikPisma(['Atkinson Hyperlegible Next', 'system-ui', 'sans-serif']), '"Atkinson Hyperlegible Next", system-ui, sans-serif');
  });

  it('refuses names that could break out of the declaration', () => {
    for (const zly of ['Evil"; } body { color: red', 'a;b', '', ' Arial', 'url(x)']) {
      assert.throws(() => zasobnikPisma([zly]), RangeError, zly);
    }
  });
});

describe('tokeny bez témy / theme-independent tokens', () => {
  const vsetky = SKUPINY_TOKENOV.flatMap((s) => s.tokeny);

  it('have unique, valid names and safe values', () => {
    const mena = vsetky.map(([meno]) => meno);
    assert.equal(new Set(mena).size, mena.length);
    for (const [meno, hodnota] of vsetky) {
      assert.match(meno, /^[a-z][a-z0-9-]*$/);
      assert.doesNotMatch(hodnota, /[;{}<>\\]|url\(|!important/i, meno);
    }
  });

  it('contain the full scale, spacing and motion tokens', () => {
    const mena = new Set(vsetky.map(([meno]) => meno));
    for (const meno of ['typo-m1', 'typo-0', 'typo-6', 'medzera-1', `medzera-${MEDZERY.length}`, 'pismo-rozhranie', 'pismo-kniha', 'pismo-kod', 'pohyb-rychly', 'mierka-korena', 'zameranie-hrubka']) {
      assert.ok(mena.has(meno), meno);
    }
  });

  it('use a focus ring of at least 2 CSS pixels (WCAG 2.4.13)', () => {
    const hrubka = vsetky.find(([meno]) => meno === 'zameranie-hrubka')?.[1] ?? '';
    assert.ok(Number.parseFloat(hrubka) * 16 >= 2);
  });
});
