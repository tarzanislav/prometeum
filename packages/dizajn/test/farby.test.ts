import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  cislo, formatujOklch, kontrast, maxSytost, naHex, naLinearneSrgb, naSrgb8, oklch, relativnyJas, vGamute,
} from '../src/farby.ts';

// Sivá s danou 8-bitovou hodnotou: v OKLab má sivá a = b = 0 a lineárny jas = L³.
function siva(hodnota: number) {
  const v = hodnota / 255;
  const linearne = v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  return oklch(Math.cbrt(linearne) * 100, 0, 0);
}

describe('oklch', () => {
  it('stores lightness as a fraction and freezes the value', () => {
    const farba = oklch(52, 0.17, 42);
    assert.deepEqual(farba, { l: 0.52, c: 0.17, h: 42 });
    assert.equal(Object.isFrozen(farba), true);
  });

  it('rejects values that are not finite or out of range', () => {
    for (const [l, c, h] of [[Number.NaN, 0, 0], [50, Infinity, 0], [101, 0, 0], [-1, 0, 0], [50, -0.1, 0], [50, 0.1, 360], [50, 0.1, -5]]) {
      assert.throws(() => oklch(l ?? 0, c ?? 0, h ?? 0), RangeError);
    }
  });
});

describe('prevod do sRGB / conversion to sRGB', () => {
  it('maps white, black and the CSS reference colours exactly', () => {
    assert.equal(naHex(oklch(100, 0, 0)), '#ffffff');
    assert.equal(naHex(oklch(0, 0, 0)), '#000000');
    // Referenčné hodnoty zo špecifikácie CSS Color 4 (red, lime, blue).
    assert.equal(naHex(oklch(62.796, 0.25768, 29.2339)), '#ff0000');
    assert.equal(naHex(oklch(86.644, 0.294827, 142.4953)), '#00ff00');
    assert.equal(naHex(oklch(45.2014, 0.313214, 264.052)), '#0000ff');
  });

  it('keeps neutral greys neutral', () => {
    const [r, g, b] = naLinearneSrgb(oklch(50, 0, 0));
    assert.ok(Math.abs(r - 0.125) < 1e-9 && Math.abs(g - 0.125) < 1e-9 && Math.abs(b - 0.125) < 1e-9);
    assert.deepEqual(naSrgb8(siva(0x76)), [0x76, 0x76, 0x76]);
  });

  it('detects colours outside the sRGB gamut', () => {
    assert.equal(vGamute(oklch(70, 0.37, 145)), false);
    assert.equal(vGamute(oklch(5, 0.2, 260)), false);
    assert.equal(vGamute(oklch(52, 0.15, 42)), true);
    assert.throws(() => naSrgb8(oklch(70, 0.37, 145)), RangeError);
    assert.throws(() => kontrast(oklch(70, 0.37, 145), oklch(100, 0, 0)), RangeError);
  });
});

describe('maxSytost', () => {
  it('finds the gamut edge to 0.001', () => {
    for (const [l, h] of [[0.52, 42], [0.7, 145], [0.45, 262], [0.95, 100], [0.2, 300]] as const) {
      const c = maxSytost(l, h);
      assert.equal(vGamute({ l, c, h }), true, `${l} ${h} ${c}`);
      assert.equal(vGamute({ l, c: c + 0.002, h }), false, `${l} ${h} ${c}`);
      assert.equal(c, Math.floor(c * 1000) / 1000);
    }
  });

  it('returns the upper bound when it already fits', () => {
    assert.equal(maxSytost(0.5, 30, 0.01), 0.01);
  });
});

describe('kontrast podľa WCAG 2.2 / WCAG 2.2 contrast', () => {
  it('spans 1 to 21 and does not depend on order', () => {
    const biela = oklch(100, 0, 0);
    const cierna = oklch(0, 0, 0);
    assert.equal(relativnyJas(biela), 1);
    assert.equal(relativnyJas(cierna), 0);
    assert.equal(kontrast(biela, cierna), 21);
    assert.equal(kontrast(cierna, biela), 21);
    assert.equal(kontrast(biela, biela), 1);
  });

  it('matches the well-known #767676 / #777777 boundary on white', () => {
    const biela = oklch(100, 0, 0);
    assert.equal(Number(kontrast(siva(0x76), biela).toFixed(2)), 4.54);
    assert.equal(Number(kontrast(siva(0x77), biela).toFixed(2)), 4.48);
  });

  it('uses the 0.04045 linearisation threshold of WCAG 2.2', () => {
    // 10/255 = 0,0392 leží pod prahom 0,04045 → lineárna časť krivky.
    assert.ok(Math.abs(relativnyJas(siva(10)) - 10 / 255 / 12.92) < 1e-12);
  });
});

describe('zápis pre CSS / CSS serialisation', () => {
  it('formats numbers without noise', () => {
    assert.equal(cislo(0.1 + 0.2), '0.3');
    assert.equal(cislo(1.23456789), '1.2346');
    assert.equal(cislo(-0.00001), '0');
    assert.equal(cislo(2, 2), '2');
    assert.throws(() => cislo(Number.NaN), RangeError);
    assert.throws(() => cislo(Infinity), RangeError);
  });

  it('writes OKLCH like CSS and drops the hue of greys', () => {
    assert.equal(formatujOklch(oklch(52, 0.156, 42)), 'oklch(52% 0.156 42)');
    assert.equal(formatujOklch(oklch(97.5, 0.008, 75.25)), 'oklch(97.5% 0.008 75.25)');
    assert.equal(formatujOklch(oklch(100, 0, 120)), 'oklch(100% 0 0)');
  });
});
