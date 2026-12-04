import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cislo, kontrast, maxSytost, oklch, vGamute } from '../src/farby.ts';
import {
  AKCENTOVE_TOKENY, DVOJICE, FAREBNE_TOKENY, MIN_KONTRAST, MIN_KONTRAST_VYSOKY, PREDVOLENY_AKCENT, ROLY, TEMY,
  TEMY_ID, VYSOKY_KONTRAST, ZAKLAD, prisposobTemy, skontrolujTemu, vytvorTemy, type Tema, type TemaId, type Temy,
} from '../src/temy.ts';

function popisPoruseni(tema: Tema, id: TemaId): string {
  return skontrolujTemu(tema, VYSOKY_KONTRAST.has(id))
    .map((p) => `${id}: ${p.popredie} na ${p.pozadie} = ${p.kontrast.toFixed(2)} < ${p.minimum}`)
    .join('\n');
}

function overTemy(temy: Temy): void {
  for (const id of TEMY_ID) {
    for (const token of FAREBNE_TOKENY) assert.equal(vGamute(temy[id][token]), true, `${id}: ${token} je mimo sRGB`);
    assert.equal(popisPoruseni(temy[id], id), '');
  }
}

describe('hranice kontrastu / contrast thresholds', () => {
  it('follow WCAG 2.2 AA and the high-contrast level', () => {
    assert.deepEqual({ ...MIN_KONTRAST }, { text: 4.5, 'velky-text': 3, ui: 3 });
    assert.equal(MIN_KONTRAST_VYSOKY, 7);
  });

  it('cover every colour token except decorative lines', () => {
    const pouzite = new Set(DVOJICE.flatMap((d) => [d.popredie, d.pozadie]));
    assert.deepEqual(FAREBNE_TOKENY.filter((t) => !pouzite.has(t)), ['okraj']);
  });

  it('check every text colour on every surface', () => {
    for (const popredie of ['text', 'text-tlmeny', 'odkaz', 'uspech', 'varovanie', 'chyba'] as const) {
      for (const pozadie of ['pozadie', 'plocha', 'plocha-tlmena'] as const) {
        assert.ok(DVOJICE.some((d) => d.druh === 'text' && d.popredie === popredie && d.pozadie === pozadie));
      }
    }
    assert.ok(DVOJICE.some((d) => d.druh === 'ui' && d.popredie === 'zameranie' && d.pozadie === 'pozadie'));
  });
});

describe('predvolené témy / default themes', () => {
  it('define every token in every theme', () => {
    assert.deepEqual(Object.keys(TEMY).sort(), [...TEMY_ID].sort());
    for (const id of TEMY_ID) assert.deepEqual(Object.keys(TEMY[id]).sort(), [...FAREBNE_TOKENY].sort());
  });

  it('stay inside sRGB and pass every contrast pair (high contrast ≥ 7 : 1)', () => {
    overTemy(TEMY);
  });

  it('take the ember accent from the default hue', () => {
    for (const id of TEMY_ID) {
      for (const token of AKCENTOVE_TOKENY) assert.equal(TEMY[id][token].h, PREDVOLENY_AKCENT.odtien);
    }
    assert.ok(kontrast(TEMY.svetla['akcent-na'], TEMY.svetla.akcent) >= 4.5);
  });

  it('keep the theme values written exactly as CSS will print them', () => {
    for (const id of TEMY_ID) {
      for (const token of FAREBNE_TOKENY) {
        const { l, c, h } = TEMY[id][token];
        // Rozdiel smie byť len šum výpočtu s plávajúcou čiarkou. / Only floating-point noise is allowed.
        assert.ok(Math.abs(Number(cislo(l * 100, 2)) - l * 100) < 1e-9, `${id} ${token}`);
        assert.equal(Number(cislo(c, 3)), c, `${id} ${token}`);
        assert.equal(Number(cislo(h, 2)), h, `${id} ${token}`);
      }
    }
  });
});

describe('skontrolujTemu', () => {
  it('reports a pair below its minimum', () => {
    const zla = { ...TEMY.svetla, 'text-tlmeny': TEMY.svetla.pozadie };
    const porusenia = skontrolujTemu(zla, false);
    assert.ok(porusenia.length > 0);
    assert.ok(porusenia.some((p) => p.popredie === 'text-tlmeny' && p.pozadie === 'pozadie' && p.kontrast === 1 && p.minimum === 4.5));
  });

  it('uses 7 : 1 for every pair in high contrast', () => {
    const porusenia = skontrolujTemu(TEMY.svetla, true);
    assert.ok(porusenia.length > 0);
    assert.ok(porusenia.every((p) => p.minimum === 7));
  });
});

describe('vytvorTemy', () => {
  it('lowers the accent chroma until the contrast passes', () => {
    // Pri svetlosti 55 % zelený akcent s plnou sýtosťou nesplní 4,5 : 1 s bielym textom, sivý áno.
    const roly = { ...ROLY, svetla: { ...ROLY.svetla, akcent: [55, 1] as const } };
    const temy = vytvorTemy({ odtien: 150, sytost: 0.37 }, ZAKLAD, roly);
    assert.ok(temy);
    const { c } = temy.svetla.akcent;
    assert.ok(c > 0 && c < maxSytost(0.55, 150), `sýtosť ${c}`);
    assert.ok(kontrast(temy.svetla['akcent-na'], temy.svetla.akcent) >= 4.5);
  });

  it('returns null when not even grey passes (fail-safe)', () => {
    const roly = { ...ROLY, tmava: { ...ROLY.tmava, akcent: [25, 1] as const } };
    assert.equal(vytvorTemy(PREDVOLENY_AKCENT, ZAKLAD, roly), null);
  });

  it('works for a neutral grey accent', () => {
    const temy = vytvorTemy({ odtien: 0, sytost: 0 });
    assert.ok(temy);
    overTemy(temy);
    assert.equal(temy.tmava.akcent.c, 0);
  });
});

describe('prisposobTemy – akcent portálu / portal accent', () => {
  it('derives valid themes for any hue and chroma', () => {
    for (let odtien = 0; odtien < 360; odtien += 7.5) {
      for (const sytost of [0, 0.05, 0.17, 0.37]) {
        const vysledok = prisposobTemy({ odtien, sytost });
        assert.ok(vysledok.ok, `${odtien} ${sytost}`);
        overTemy(vysledok.temy);
        for (const token of AKCENTOVE_TOKENY) {
          const farba = vysledok.temy.svetla[token];
          assert.ok(farba.c === 0 || farba.h === odtien);
        }
      }
    }
  });

  it('changes only the accent tokens', () => {
    const vysledok = prisposobTemy({ odtien: 200 });
    assert.ok(vysledok.ok);
    for (const id of TEMY_ID) {
      for (const token of FAREBNE_TOKENY) {
        if ((AKCENTOVE_TOKENY as readonly string[]).includes(token)) continue;
        assert.deepEqual(vysledok.temy[id][token], TEMY[id][token]);
      }
    }
    assert.notDeepEqual(vysledok.temy.svetla.akcent, TEMY.svetla.akcent);
  });

  it('gives the default themes for the default accent', () => {
    const vysledok = prisposobTemy(PREDVOLENY_AKCENT);
    assert.ok(vysledok.ok);
    assert.deepEqual(vysledok.temy, TEMY);
  });

  it('rounds input to the precision written into CSS', () => {
    const vysledok = prisposobTemy({ odtien: 359.999, sytost: 0.12345 });
    assert.ok(vysledok.ok);
    assert.equal(vysledok.temy.svetla.akcent.h, 0);
    assert.equal(vysledok.temy.svetla.akcent.c, 0.123);
  });

  it('rejects anything that is not a plain number in range', () => {
    const zle: unknown[] = [
      null, undefined, 'oklch(50% 0.1 40)', 42, [], {}, { odtien: '42' }, { odtien: Number.NaN }, { odtien: -1 },
      { odtien: 360 }, { odtien: Infinity }, { odtien: 42, sytost: 0.38 }, { odtien: 42, sytost: -0.01 },
      { odtien: 42, sytost: '0.1' }, { odtien: 42, sytost: Number.NaN }, { odtien: 42, sytost: null },
    ];
    for (const vstup of zle) assert.deepEqual(prisposobTemy(vstup), { ok: false, chyba: 'neplatny-vstup' }, String(vstup));
  });
});

describe('základné farby / base colours', () => {
  it('are written with the oklch() helper and stay in gamut', () => {
    for (const id of TEMY_ID) {
      for (const farba of Object.values(ZAKLAD[id])) assert.equal(vGamute(farba), true);
    }
    assert.deepEqual(ZAKLAD.kontrast.pozadie, oklch(100, 0, 0));
  });
});
