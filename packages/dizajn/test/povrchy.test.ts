// Povrchy a kategórie témy šablóny (ADR-0014): každý povrch × každá téma × každá dvojica spĺňa kontrast a gamut,
// zameranie ≥ 3 : 1 voči každému povrchu, úpravy sýtosti, akcent portálu a vlastnostný test s deterministickým generátorom.
// Surfaces: every surface × theme × pair passes contrast and gamut; adjustments, portal accent and a property test.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cislo, kontrast, vGamute } from '../src/farby.ts';
import {
  MAX_KATEGORII, POVRCHY, ROLY_POLARITY, odvodFarby, povrchVyhovuje,
  type FarbyPovrchov, type ParametreFarieb, type Polarita, type RolyPolarity,
} from '../src/povrchy.ts';
import { odvodPovrchy, parseTemaSablony, type TemaSablony } from '../src/sablona.ts';
import { LYCEUM } from '../src/temy-sablon/lyceum.ts';
import {
  AKCENTOVE_TOKENY, DVOJICE, FAREBNE_TOKENY, MIN_KONTRAST_VYSOKY, ROLY, TEMY, TEMY_ID, VYSOKY_KONTRAST, ZAKLAD,
  skontrolujTemu, type Tema, type TemaId,
} from '../src/temy.ts';

const kopia = <T>(hodnota: T): T => JSON.parse(JSON.stringify(hodnota)) as T;
const PLOCHY = ['pozadie', 'plocha', 'plocha-tlmena', 'akcent-plocha'] as const;

function tema(vstup: unknown): TemaSablony {
  const vysledok = parseTemaSablony(vstup);
  assert.ok(vysledok.ok, JSON.stringify(vysledok.ok ? [] : vysledok.issues));
  return vysledok.tema;
}

/** Každý povrch v každej téme: gamut, všetky dvojice ADR-0012, zameranie a zápis presne ako v CSS. */
function overFarby(farby: FarbyPovrchov, pocetKategorii: number, rezervaZamerania = 3): void {
  for (const id of TEMY_ID) {
    const povrchy = farby.temy[id];
    assert.deepEqual(Object.keys(povrchy), POVRCHY.slice(0, 7 + pocetKategorii), id);
    for (const [meno, povrch] of Object.entries(povrchy) as [string, Tema][]) {
      assert.deepEqual(Object.keys(povrch), [...FAREBNE_TOKENY], `${id}/${meno}`);
      for (const token of FAREBNE_TOKENY) {
        const { l, c, h } = povrch[token];
        assert.equal(vGamute(povrch[token]), true, `${id}/${meno}: ${token} mimo sRGB`);
        assert.ok(Math.abs(Number(cislo(l * 100, 2)) - l * 100) < 1e-9 && Number(cislo(c, 3)) === c && Number(cislo(h, 2)) === h, `${id}/${meno}/${token}`);
      }
      const porusenia = skontrolujTemu(povrch, VYSOKY_KONTRAST.has(id));
      assert.deepEqual(porusenia.map((p) => `${p.popredie}/${p.pozadie} ${p.kontrast.toFixed(2)}`), [], `${id}/${meno}`);
      const minimum = VYSOKY_KONTRAST.has(id) ? MIN_KONTRAST_VYSOKY : rezervaZamerania;
      for (const plocha of PLOCHY) {
        assert.ok(kontrast(povrch.zameranie, povrch[plocha]) >= minimum, `${id}/${meno}: zameranie na ${plocha}`);
      }
    }
  }
}

function sRolou(polarita: Polarita, id: TemaId, rola: keyof (typeof ROLY)['svetla'], hodnota: readonly [number, number]): RolyPolarity {
  return { ...ROLY_POLARITY, [polarita]: { ...ROLY_POLARITY[polarita], [id]: { ...ROLY_POLARITY[polarita][id], [rola]: hodnota } } };
}

describe('povrchy – zmluva / contract', () => {
  it('names the surfaces shared with the page model', () => {
    assert.deepEqual(POVRCHY, [
      'stranka', 'plocha', 'tlmeny', 'akcent-plocha', 'akcent', 'tmavy', 'varovanie',
      'kat-0', 'kat-1', 'kat-2', 'kat-3', 'kat-4', 'kat-5', 'kat-6', 'kat-7',
    ]);
    assert.equal(Object.isFrozen(POVRCHY), true);
    assert.equal(POVRCHY.filter((p) => p.startsWith('kat-')).length, MAX_KATEGORII);
  });
});

describe('Lýceum', () => {
  const farby = odvodPovrchy(tema(LYCEUM));

  it('passes every surface × theme × pair without adjustments, focus with margin', () => {
    assert.deepEqual(farby.upravy, []);
    overFarby(farby, 6, 4.5);
  });

  it('checks focus against the background of the same surface, as the two-colour ring (WCAG C40) needs', () => {
    // Renderer kreslí obrys `zameranie` s lemom `pozadie` toho istého povrchu (ADR-0014), takže na rodičovskom
    // povrchu nezáleží. / The ring is drawn with an outer band in the surface's own background colour.
    assert.ok(DVOJICE.some((d) => d.druh === 'ui' && d.popredie === 'zameranie' && d.pozadie === 'pozadie'));
    for (const id of TEMY_ID) {
      for (const [meno, povrch] of Object.entries(farby.temy[id]) as [string, Tema][]) {
        assert.ok(kontrast(povrch.zameranie, povrch.pozadie) >= (VYSOKY_KONTRAST.has(id) ? 7 : 3), `${id}/${meno}`);
      }
    }
  });

  it('keeps the page surface equal to the default ADR-0012 themes', () => {
    for (const id of TEMY_ID) assert.deepEqual({ ...farby.temy[id].stranka }, { ...TEMY[id] });
  });

  it('derives the other surfaces from the theme tokens', () => {
    const { svetla, tmava, kontrast: vysoky } = farby.temy;
    assert.deepEqual(svetla.tlmeny?.pozadie, TEMY.svetla['plocha-tlmena']);
    assert.deepEqual(svetla['akcent-plocha']?.pozadie, TEMY.svetla['akcent-plocha']);
    assert.deepEqual(svetla.varovanie?.pozadie, TEMY.svetla['varovanie-plocha']);
    // Tmavý povrch = plocha tmavej témy (aj v tmavej téme); vo vysokom kontraste plocha tmavého vysokého kontrastu.
    assert.deepEqual({ ...svetla.tmavy }, { ...TEMY.tmava, pozadie: TEMY.tmava.plocha });
    assert.deepEqual({ ...tmava.tmavy }, { ...tmava.plocha });
    assert.deepEqual({ ...vysoky.tmavy }, { ...TEMY['kontrast-tmava'], pozadie: TEMY['kontrast-tmava'].plocha });
  });

  it('builds the accent band with an inverted button and the focus ring in the band text colour', () => {
    for (const id of TEMY_ID) {
      const pas = farby.temy[id].akcent as Tema;
      assert.deepEqual(pas.pozadie, TEMY[id].akcent);
      assert.deepEqual([pas.text, pas.odkaz, pas.zameranie, pas.akcent], Array(4).fill(TEMY[id]['akcent-na']));
      assert.deepEqual(pas['akcent-na'], TEMY[id].akcent);
      assert.notDeepEqual(pas.vyber, pas.pozadie);
      assert.ok(kontrast(pas.zameranie, pas.pozadie) >= 4.5);
    }
  });

  it('colours each category surface with its hue', () => {
    const svetla = farby.temy.svetla;
    LYCEUM.kategorie.odtiene.forEach((odtien, i) => {
      const povrch = svetla[`kat-${i}` as 'kat-0'] as Tema;
      for (const token of AKCENTOVE_TOKENY) assert.equal(povrch[token].h, odtien);
      assert.deepEqual(povrch.pozadie, povrch['akcent-plocha']);
    });
    // Prvá rubrika má odtieň akcentu, takže jej povrch = povrch akcent-plocha. / Category 0 shares the accent hue.
    assert.deepEqual({ ...svetla['kat-0'] }, { ...svetla['akcent-plocha'] });
  });

  it('returns frozen colour records without prototypes', () => {
    assert.equal(Object.isFrozen(farby), true);
    assert.equal(Object.getPrototypeOf(farby.temy), null);
    for (const id of TEMY_ID) {
      assert.equal(Object.getPrototypeOf(farby.temy[id]), null);
      assert.equal(Object.isFrozen(farby.temy[id].stranka), true);
      assert.equal(Object.getPrototypeOf(farby.temy[id].akcent), null);
    }
    assert.equal(Object.isFrozen(farby.upravy), true);
  });
});

describe('parametre farieb / colour parameters', () => {
  it('dark text on the accent changes only the light theme', () => {
    const svetla = odvodPovrchy(tema({ ...kopia(LYCEUM), akcent: { odtien: 42, sytost: 0.17, polarita: 'tmavy-text' } }));
    const { akcent, 'akcent-na': na } = svetla.temy.svetla.stranka as Tema;
    assert.equal(akcent.l, 0.61);
    assert.ok(na.l < 0.2 && kontrast(na, akcent) >= 4.5);
    for (const id of ['tmava', 'kontrast', 'kontrast-tmava'] as const) assert.deepEqual({ ...svetla.temy[id].stranka }, { ...TEMY[id] });
    overFarby(svetla, 6);
  });

  it('applies template neutrals: background hue and chroma, text hue and lightness', () => {
    const neutraly = { odtien: 95, sytost: 0.035, odtienTextu: 278, svetlostTextu: 12 };
    const farby = odvodPovrchy(tema({ schema: 1, id: 'iskrisko', neutraly }));
    const { svetla, tmava, kontrast: vysoky } = farby.temy;
    assert.deepEqual(farby.upravy, []);
    assert.equal(svetla.stranka?.pozadie.h, 95);
    assert.ok(Math.abs((svetla.stranka?.pozadie.c ?? 0) - 0.035) < 0.001);
    assert.deepEqual([svetla.stranka?.text.l, svetla.stranka?.text.h], [0.12, 278]);
    assert.equal(vysoky.stranka?.text.l, 0.12);
    assert.equal(tmava.stranka?.text.l, ZAKLAD.tmava.text.l);
    assert.deepEqual([vysoky.stranka?.pozadie.l, vysoky.stranka?.pozadie.c], [1, 0]); // biela ostáva biela / white stays white
    assert.equal(odvodPovrchy(tema({ schema: 1, id: 'svetly', neutraly: { svetlostTextu: 30 } })).temy.kontrast.stranka?.text.l, 0.15);
    overFarby(farby, 0);
  });

  it('lowers the accent chroma when a surface would fail and reports it', () => {
    const farby = odvodPovrchy(tema({ schema: 1, id: 'cervena', akcent: { odtien: 0, sytost: 0.37, polarita: 'tmavy-text' } }));
    const uprava = farby.upravy.find((u) => u.druh === 'sytost' && u.ciel === 'akcent' && u.tema === 'svetla');
    assert.ok(uprava && uprava.druh === 'sytost' && uprava.na < uprava.z && uprava.z === 0.37, JSON.stringify(farby.upravy));
    assert.equal(farby.temy.svetla.stranka?.akcent.c, uprava.na);
    overFarby(farby, 0);
  });

  it('lowers a category chroma when its surface would fail and reports it', () => {
    const farby = odvodPovrchy(tema({
      schema: 1, id: 'kategorie', akcent: { polarita: 'tmavy-text' }, kategorie: { odtiene: [42, 150], sytost: 0.37 },
    }));
    assert.deepEqual(kopia(farby.upravy), [{ druh: 'sytost', tema: 'svetla', ciel: 'kat-1', z: 0.37, na: 0.148 }]);
    assert.equal(farby.temy.svetla['kat-1']?.akcent.c, 0.148);
    overFarby(farby, 2);
  });

  it('lowers the neutral chroma step by step when tinted neutrals fail (injected roles)', () => {
    const roly = sRolou('svetly-text', 'svetla', 'akcent-plocha', [87, 0.2]);
    const p: ParametreFarieb = {
      akcent: { odtien: 0, sytost: 0, polarita: 'svetly-text' },
      neutraly: { odtien: 150, sytost: 0.04, odtienTextu: 150, svetlostTextu: 25 },
      kategorie: { odtiene: [], sytost: 0 },
    };
    const farby = odvodFarby(p, p.akcent, roly);
    assert.ok(farby);
    // Stačí prvý krok (0,04 → 0,036), nie hneď sivá. / One step is enough, not straight to grey.
    assert.deepEqual(kopia(farby.upravy), [{ druh: 'sytost', tema: 'svetla', ciel: 'neutraly', z: 0.04, na: 0.036 }]);
    assert.equal(farby.temy.svetla.stranka?.pozadie.c, 0.036);
    assert.ok(Object.values(farby.temy.svetla).every((povrch) => povrchVyhovuje(povrch, 'svetla')));
  });

  it('lowers the neutral chroma when a category fails even as grey (case found by the deterministic generator)', () => {
    const farby = odvodPovrchy(tema({
      schema: 1, id: 'n2', neutraly: { odtien: 351.66, sytost: 0.037, odtienTextu: 272.65, svetlostTextu: 14 },
      kategorie: { odtiene: [137.92], sytost: 0.345 },
    }));
    assert.deepEqual(kopia(farby.upravy), [
      { druh: 'sytost', tema: 'tmava', ciel: 'neutraly', z: 0.037, na: 0.033 },
      { druh: 'sytost', tema: 'tmava', ciel: 'kat-0', z: 0.345, na: 0.104 },
    ]);
    overFarby(farby, 1);
  });

  it('returns null when even grey fails (fail-safe)', () => {
    const p: ParametreFarieb = { akcent: { odtien: 42, sytost: 0.17, polarita: 'svetly-text' }, neutraly: null, kategorie: { odtiene: [], sytost: 0 } };
    assert.equal(odvodFarby(p, p.akcent, sRolou('svetly-text', 'tmava', 'akcent', [25, 1])), null);
    // Akcent prejde len vďaka sýtej modrej, sivá ani žltá kategória už nie. / Only saturated blue passes.
    const roly = sRolou('svetly-text', 'svetla', 'akcent', [57, 1]);
    const modra = { ...p, akcent: { ...p.akcent, odtien: 264, sytost: 0.3 } };
    assert.ok(odvodFarby(modra, modra.akcent, roly));
    assert.equal(odvodFarby({ ...modra, kategorie: { odtiene: [90], sytost: 0.2 } }, modra.akcent, roly), null);
  });
});

describe('odvodPovrchy – akcent portálu / portal accent', () => {
  const lyceum = tema(LYCEUM);

  it('prefers a valid portal accent over the template accent', () => {
    const farby = odvodPovrchy(lyceum, { odtien: 200, sytost: 0.12 });
    for (const id of TEMY_ID) {
      for (const token of AKCENTOVE_TOKENY) {
        const { c, h } = farby.temy[id].stranka?.[token] ?? { c: -1, h: -1 };
        assert.ok(c === 0 || h === 200, `${id} ${token}`);
      }
    }
    assert.deepEqual({ ...farby.temy.svetla['kat-1'] }, { ...odvodPovrchy(lyceum).temy.svetla['kat-1'] });
    overFarby(farby, 6);
  });

  it('returns the cached colours without a portal accent', () => {
    assert.equal(odvodPovrchy(lyceum), odvodPovrchy(lyceum, undefined));
    assert.equal(odvodPovrchy(lyceum), odvodPovrchy(lyceum, null));
  });

  it('rejects an invalid portal accent and keeps the template accent', () => {
    const proto = Object.prototype as Record<string, unknown>;
    const zle: unknown[] = [
      'oklch(50% 0.1 40)', 42, {}, { odtien: '200' }, { odtien: Number.NaN }, { odtien: 360 }, { odtien: 200, sytost: 0.5 },
      { get odtien(): number { throw new Error('getter'); } },
    ];
    try {
      proto['sytost'] = 'zlé'; // zdedená sýtosť sa ignoruje / an inherited chroma is ignored
      const farby = odvodPovrchy(lyceum, { odtien: 200 });
      assert.deepEqual(farby.upravy, []);
      assert.equal(farby.temy.svetla.stranka?.akcent.h, 200);
    } finally {
      delete proto['sytost'];
    }
    for (const vstup of zle) {
      const farby = odvodPovrchy(lyceum, vstup);
      assert.deepEqual(kopia(farby.upravy), [{ druh: 'akcent-portalu-odmietnuty' }], String(vstup));
      assert.equal(farby.temy, odvodPovrchy(lyceum).temy);
    }
  });

  it('accepts only themes returned by parseTemaSablony', () => {
    assert.throws(() => odvodPovrchy(LYCEUM), TypeError);
    assert.throws(() => odvodPovrchy(kopia(lyceum)), TypeError);
  });
});

describe('vlastnostný test / property test', () => {
  let stav = 2026;
  const nahodne = (): number => (stav = (Math.imul(stav, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const cele = (od: number, po: number): number => od + Math.floor(nahodne() * (po - od + 1));
  const odtien = (): number => cele(0, 35999) / 100;

  it('derives valid colours for random valid themes and portal accents', () => {
    for (let i = 0; i < 60; i += 1) {
      const pocet = cele(0, MAX_KATEGORII);
      const vstup = {
        schema: 1,
        id: `nahodna-${i}`,
        akcent: { odtien: odtien(), sytost: cele(0, 370) / 1000, polarita: nahodne() < 0.5 ? 'svetly-text' : 'tmavy-text' },
        neutraly: nahodne() < 0.3 ? null : { odtien: odtien(), sytost: cele(0, 40) / 1000, odtienTextu: odtien(), svetlostTextu: cele(10, 30) },
        kategorie: { odtiene: Array.from({ length: pocet }, odtien), sytost: cele(0, 370) / 1000 },
      };
      const t = tema(vstup);
      overFarby(odvodPovrchy(t), pocet);
      if (i % 4 === 0) overFarby(odvodPovrchy(t, { odtien: odtien(), sytost: cele(0, 370) / 1000 }), pocet);
    }
  });

  it('always gives a valid result when the theme with grey neutrals and grey categories passes', () => {
    let platnych = 0;
    for (let i = 0; i < 80; i += 1) {
      const p: ParametreFarieb = {
        akcent: { odtien: odtien(), sytost: cele(0, 370) / 1000, polarita: nahodne() < 0.5 ? 'svetly-text' : 'tmavy-text' },
        neutraly: nahodne() < 0.2 ? null : { odtien: odtien(), sytost: cele(20, 40) / 1000, odtienTextu: odtien(), svetlostTextu: cele(10, 30) },
        kategorie: { odtiene: Array.from({ length: cele(1, MAX_KATEGORII) }, odtien), sytost: cele(0, 370) / 1000 },
      };
      const sive: ParametreFarieb = { ...p, neutraly: p.neutraly && { ...p.neutraly, sytost: 0 }, kategorie: { ...p.kategorie, sytost: 0 } };
      if (!odvodFarby(sive)) continue;
      platnych += 1;
      const farby = odvodFarby(p);
      assert.ok(farby, JSON.stringify(p));
      overFarby(farby, p.kategorie.odtiene.length);
    }
    assert.ok(platnych > 70, `platných ${platnych}`);
  });

  it('never needs to reject at the corners of the neutral ranges', () => {
    for (const polarita of ['svetly-text', 'tmavy-text'] as const) {
      for (const sytost of [0, 0.04]) {
        for (const svetlostTextu of [10, 30]) {
          for (let h = 0; h < 360; h += 45) {
            const p: ParametreFarieb = {
              akcent: { odtien: h, sytost: 0.37, polarita },
              neutraly: { odtien: h, sytost, odtienTextu: (h + 180) % 360, svetlostTextu },
              kategorie: { odtiene: [(h + 90) % 360], sytost: 0.37 },
            };
            assert.ok(odvodFarby(p), JSON.stringify(p));
          }
        }
      }
    }
  });
});
