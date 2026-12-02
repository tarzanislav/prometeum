import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { PORADIE_VRSTIEV, SYSTEMOVE_FARBY, vytvorCss } from '../src/css.ts';
import { formatujOklch, naHex } from '../src/farby.ts';
import { FAREBNE_TOKENY, TEMY, TEMY_ID, prisposobTemy } from '../src/temy.ts';
import * as verejne from '../src/index.ts';

const tokenyCss = await readFile(new URL('../css/tokeny.css', import.meta.url), 'utf8');
const zakladCss = await readFile(new URL('../css/zaklad.css', import.meta.url), 'utf8');

const bezKomentarov = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');

describe('generátor / generator', () => {
  it('is deterministic', () => {
    assert.equal(vytvorCss(), vytvorCss());
    assert.equal(vytvorCss(TEMY), vytvorCss());
  });

  it('matches the committed css/tokeny.css', () => {
    assert.equal(tokenyCss, vytvorCss(), 'css/tokeny.css je zastaraný – spusti: pnpm --filter @prometeum/dizajn run generuj');
  });

  it('writes every theme in OKLCH, in the sRGB fallback and as system colours', () => {
    for (const token of FAREBNE_TOKENY) {
      const riadky = tokenyCss.split('\n').filter((r) => r.trimStart().startsWith(`--farba-${token}:`));
      // 7 pravidiel tém v OKLCH + 7 v sRGB + 1 nútené farby.
      assert.equal(riadky.length, 15, token);
      for (const id of TEMY_ID) {
        assert.ok(riadky.some((r) => r.includes(formatujOklch(TEMY[id][token]))), `${id} ${token}`);
        assert.ok(riadky.some((r) => r.includes(naHex(TEMY[id][token]))), `${id} ${token} hex`);
      }
      assert.ok(riadky.some((r) => r.endsWith(`: ${SYSTEMOVE_FARBY[token]};`)));
    }
  });

  it('reacts to system preferences and the data-tema attribute', () => {
    for (const casti of [
      '@media (prefers-color-scheme: dark)',
      '@media (prefers-contrast: more)',
      '@media (prefers-contrast: more) and (prefers-color-scheme: dark)',
      '@media (forced-colors: active)',
      '@media (prefers-reduced-motion: reduce)',
      '@supports not (color: oklch(0% 0 0))',
      ':root[data-tema="svetla"]',
      ':root[data-tema="tmava"]',
      ':root[data-tema="kontrast"]',
      ':root[data-tema="kontrast-tmava"]',
      ':root[data-mierka="projektor"]',
    ]) {
      assert.ok(tokenyCss.includes(casti), casti);
    }
  });

  it('builds a portal stylesheet that differs only in accent values', () => {
    const vysledok = prisposobTemy({ odtien: 200, sytost: 0.12 });
    assert.ok(vysledok.ok);
    const portal = vytvorCss(vysledok.temy).split('\n');
    const predvolene = vytvorCss().split('\n');
    assert.equal(portal.length, predvolene.length);
    const rozdiely = portal.filter((riadok, i) => riadok !== predvolene[i]);
    assert.ok(rozdiely.length > 0);
    for (const riadok of rozdiely) assert.match(riadok, /^\s+--farba-(akcent|akcent-plocha|vyber|odkaz): /);
  });
});

describe('súbory CSS / CSS files', () => {
  for (const [nazov, css] of [['tokeny.css', tokenyCss], ['zaklad.css', zakladCss]] as const) {
    it(`${nazov}: declares the layer order first`, () => {
      assert.equal(bezKomentarov(css).trimStart().split('\n')[0], PORADIE_VRSTIEV);
    });

    it(`${nazov}: has no !important, imports, outside resources or scripts`, () => {
      const bez = bezKomentarov(css);
      assert.doesNotMatch(bez, /!important/i);
      assert.doesNotMatch(bez, /@import|url\(|expression\(|javascript:|@font-face/i);
    });

    it(`${nazov}: has balanced braces and clean line ends`, () => {
      let hlbka = 0;
      for (const znak of bezKomentarov(css)) {
        if (znak === '{') hlbka++;
        if (znak === '}') hlbka--;
        assert.ok(hlbka >= 0);
      }
      assert.equal(hlbka, 0);
      assert.doesNotMatch(css, /[ \t]$/m);
      assert.ok(css.endsWith('}\n'));
    });
  }

  it('zaklad.css uses only tokens that exist (a fallback marks a local hook)', () => {
    const definovane = new Set([...tokenyCss.matchAll(/--([a-z0-9-]+):/g)].map((m) => m[1]));
    const pouzite = [...bezKomentarov(zakladCss).matchAll(/var\(--([a-z0-9-]+)(\s*,)?/g)];
    assert.ok(pouzite.length > 20);
    for (const [, meno, zalozna] of pouzite) if (!zalozna) assert.ok(definovane.has(meno), `--${meno} nie je token`);
  });

  it('zaklad.css takes colours only from tokens', () => {
    assert.doesNotMatch(bezKomentarov(zakladCss), /#[0-9a-f]{3,8}\b|\b(?:rgb|hsl|oklch|oklab|lab|lch|color-mix)\(/i);
  });

  it('zaklad.css covers focus, wrapping, hyphenation, containers and motion', () => {
    for (const casti of [':focus-visible', 'text-wrap: pretty', 'text-wrap: balance', 'hyphens: auto', ':where([lang])', 'container: obsah / inline-size', 'prefers-reduced-motion', '@layer zaklad', '@layer rozlozenie', '@layer pomocky']) {
      assert.ok(zakladCss.includes(casti), casti);
    }
  });
});

describe('verejné rozhranie / public API', () => {
  it('exports the generator, the themes and the colour helpers', () => {
    for (const meno of ['vytvorCss', 'prisposobTemy', 'skontrolujTemu', 'vytvorTemy', 'kontrast', 'oklch', 'plynulaVelkost']) {
      assert.equal(typeof (verejne as Record<string, unknown>)[meno], 'function', meno);
    }
    assert.equal(verejne.TEMY, TEMY);
  });
});
