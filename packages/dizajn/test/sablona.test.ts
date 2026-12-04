// Overenie témy šablóny (ADR-0014): každý kód chyby, neznáme a zdedené polia, getter a Proxy, znečistený
// Object.prototype, limity, NaN/Infinity/−0 a hranice rozsahov; výstup bez prototypu a zmrazený.
// Template theme validation: every issue code, hostile inputs, limits and boundaries; output shape.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ROLY_POLARITY, type RolyPolarity } from '../src/povrchy.ts';
import { SKUPINY_TOKENOV } from '../src/skala.ts';
import {
  KODY_CHYB_TEMY, LIMITY_TEMY, RODINY_PISMA, VOLBY_TEMY, overTemu, parseTemaSablony, type KodChybyTemy, type TemaSablony,
} from '../src/sablona.ts';
import { LYCEUM } from '../src/temy-sablon/lyceum.ts';

const MIN = { schema: 1, id: 'test' } as const;
const kopia = <T>(hodnota: T): T => JSON.parse(JSON.stringify(hodnota)) as T;
const otestovaneKody = new Set<KodChybyTemy>();

function chyby(vstup: unknown): string[] {
  const vysledok = parseTemaSablony(vstup);
  assert.equal(vysledok.ok, false, 'téma mala byť odmietnutá');
  if (vysledok.ok) return [];
  for (const { code } of vysledok.issues) otestovaneKody.add(code);
  return vysledok.issues.map(({ path, code }) => `${path} ${code}`);
}

function tema(vstup: unknown): TemaSablony {
  const vysledok = parseTemaSablony(vstup);
  assert.ok(vysledok.ok, JSON.stringify(vysledok.ok ? [] : vysledok.issues));
  return vysledok.tema;
}

/** Každý objekt výstupu je zmrazený a bez prototypu (polia sú zmrazené). / Frozen, prototype-free output. */
function overVystup(hodnota: unknown, cesta = ''): void {
  if (typeof hodnota !== 'object' || hodnota === null) return;
  assert.equal(Object.isFrozen(hodnota), true, `${cesta} nie je zmrazené`);
  if (!Array.isArray(hodnota)) assert.equal(Object.getPrototypeOf(hodnota), null, `${cesta} má prototyp`);
  for (const [kluc, vnorene] of Object.entries(hodnota)) overVystup(vnorene, `${cesta}/${kluc}`);
}

const PREDVOLENA = {
  schema: 1, id: 'test', charakter: 'vyvazena',
  akcent: { odtien: 42, sytost: 0.17, polarita: 'svetly-text' },
  neutraly: null,
  kategorie: { odtiene: [], sytost: 0.17 },
  zaoblenie: { ovladac: 8, karta: 16, sekcia: 16, obrazok: 8 },
  okraj: { hrubka: 1, farba: 'jemna' }, ciara: { sekcie: 'ziadna' }, tien: 'ziadny', pohyb: { hover: 'ziadny' },
  hustota: 1, sirka: 72, ciel: { min: 44 }, ikony: { hrubka: 2 },
  pisma: {
    nadpisy: { rodina: 'rozhranie', hrubka: 700, velkePismena: false, prestrkanie: 0, riadkovanie: 1.15, mierka: 'normalna' },
    displej: false, telo: { rodina: 'rozhranie', mierka: 1 }, meta: { rodina: 'rozhranie' },
    nadtitulok: { velkePismena: false, prestrkanie: 0, farba: 'tlmeny', styl: 'text' },
    citat: { rodina: 'kniha', kurziva: true }, tlacidla: { hrubka: 700, velkePismena: false, prestrkanie: 0 },
  },
  obrazky: { popis: 'normalny', ram: 'ziadny' },
  hlavicka: { variant: 'jeden-riadok', povrch: 'stranka', lista: null, aktivna: 'podciarknutie', jazyky: 'text' },
  pata: { variant: 'stlpce', stlpce: 3, povrch: 'tlmeny', dekor: 'ziadny', zaoblenieHore: false },
};

describe('parseTemaSablony – platné témy / valid themes', () => {
  it('accepts Lýceum unchanged', () => {
    assert.deepEqual(kopia(tema(LYCEUM)), kopia(LYCEUM));
    assert.equal(Object.isFrozen(LYCEUM.pisma.nadpisy), true);
  });

  it('fills every missing field with its default', () => {
    assert.deepEqual(kopia(tema(MIN)), PREDVOLENA);
    assert.deepEqual(kopia(tema({ ...MIN, neutraly: {}, hlavicka: { lista: {} } })).neutraly, {
      odtien: 60, sytost: 0.008, odtienTextu: 50, svetlostTextu: 25,
    });
    assert.deepEqual(kopia(tema({ ...MIN, hlavicka: { lista: {} } })).hlavicka.lista, { povrch: 'tlmeny', den: false });
  });

  it('returns a new, deeply frozen result without prototypes', () => {
    const vstup = kopia(LYCEUM);
    const vysledok = parseTemaSablony(vstup);
    overVystup(vysledok);
    assert.ok(vysledok.ok);
    assert.notEqual(vysledok.tema.akcent, vstup.akcent);
    overVystup(parseTemaSablony({}));
  });

  it('accepts the boundaries of every range', () => {
    const hranice = [
      { akcent: { odtien: 0, sytost: 0 } }, { akcent: { odtien: 359.99, sytost: 0.37 } },
      { neutraly: { odtien: 0, sytost: 0, odtienTextu: 359.99, svetlostTextu: 10 } },
      { neutraly: { sytost: 0.04, svetlostTextu: 30 } },
      { kategorie: { odtiene: [0, 45, 90, 135, 180, 225, 270, 359.99], sytost: 0.37 } },
      { zaoblenie: { ovladac: 0, karta: 48, sekcia: 0, obrazok: 48 } }, { zaoblenie: { ovladac: 16 } },
      { okraj: { hrubka: 4 } }, { hustota: 0.85, sirka: 60 }, { hustota: 1.25, sirka: 90 }, { ikony: { hrubka: 1.5 } }, { ikony: { hrubka: 3 } },
      { pisma: { nadpisy: { prestrkanie: -0.03, riadkovanie: 1 }, telo: { mierka: 1.2 }, nadtitulok: { prestrkanie: 0.25 } } },
      { pisma: { nadpisy: { prestrkanie: 0.05, riadkovanie: 1.3 }, tlacidla: { prestrkanie: 0.12 } } },
      { ciel: { min: 60 }, pata: { stlpce: 1 } }, { pata: { stlpce: 4, dekor: 'pruh-kategorii' }, kategorie: { odtiene: [10] } },
      { id: 'ab' }, { id: `a${'b-9'.repeat(10)}c` },
    ];
    for (const polia of hranice) tema({ ...MIN, ...polia });
  });

  it('turns −0 into 0 and removes floating-point noise', () => {
    const t = tema({ ...MIN, akcent: { odtien: -0, sytost: 0.1 + 0.2 }, pisma: { nadpisy: { prestrkanie: -0 } } });
    assert.equal(Object.is(t.akcent.odtien, 0), true);
    assert.equal(Object.is(t.pisma.nadpisy.prestrkanie, 0), true);
    assert.equal(t.akcent.sytost, 0.3);
  });
});

describe('parseTemaSablony – kódy chýb / issue codes', () => {
  const pripady: [string, unknown, string[]][] = [
    ['root not an object', [], [' tema.nie-objekt']],
    ['null', null, [' tema.nie-objekt']],
    ['text', '{"schema":1}', [' tema.nie-objekt']],
    ['class instance', new Date(0), [' tema.nie-objekt']],
    ['nested array', { ...MIN, akcent: [] }, ['/akcent tema.nie-objekt']],
    ['null where not allowed', { ...MIN, pisma: { telo: null } }, ['/pisma/telo tema.nie-objekt']],
    ['schema missing', { id: 'test' }, ['/schema tema.pole-chyba']],
    ['schema 2', { ...MIN, schema: 2 }, ['/schema tema.schema-nepodporovana']],
    ['schema as text', { ...MIN, schema: '1' }, ['/schema tema.schema-nepodporovana']],
    ['id missing', { schema: 1 }, ['/id tema.pole-chyba']],
    ['unknown field', { ...MIN, css: 'body{}', akcent: { farba: '#ff0000' } }, ['/css tema.pole-nezname', '/akcent/farba tema.pole-nezname']],
    ['odd key name', { ...MIN, 'a/b': 1, ['x'.repeat(65)]: 1 }, [' tema.pole-nezname', ' tema.pole-nezname']],
    ['__proto__ as own key', JSON.parse('{"schema":1,"id":"test","__proto__":{"tien":"tvrdy"}}'), ['/__proto__ tema.pole-nezname']],
    ['symbol key', { ...MIN, pohyb: { [Symbol('x')]: 1 } }, ['/pohyb tema.pole-nezname']],
    ['not a list', { ...MIN, kategorie: { odtiene: { 0: 42 } } }, ['/kategorie/odtiene tema.nie-zoznam']],
    ['too many categories', { ...MIN, kategorie: { odtiene: [1, 2, 3, 4, 5, 6, 7, 8, 9] } }, ['/kategorie/odtiene tema.privela-kategorii']],
    ['category stripe without categories', { ...MIN, pata: { dekor: 'pruh-kategorii' } }, ['/pata/dekor tema.kategorie-chybaju']],
  ];
  for (const [nazov, vstup, ocakavane] of pripady) {
    it(nazov, () => assert.deepEqual(chyby(vstup), ocakavane));
  }

  it('rejects an invalid id', () => {
    for (const id of ['Lyceum', 'a', '1abc', '-ab', 'a b', 'ab_c', `a${'b'.repeat(32)}`, 42, '', 'lýceum']) {
      assert.deepEqual(chyby({ ...MIN, id }), ['/id tema.id-neplatne'], String(id));
    }
  });

  it('rejects values outside an enum or of the wrong type (no CSS, colours, lengths or URLs)', () => {
    const zle: [object, string][] = [
      [{ tien: 'neon' }, '/tien'], [{ tien: '0 0 4px red' }, '/tien'], [{ akcent: { polarita: 'auto' } }, '/akcent/polarita'],
      [{ akcent: { sytost: '0.17' } }, '/akcent/sytost'], [{ akcent: { odtien: 'oklch(50% 0.1 40)' } }, '/akcent/odtien'],
      [{ ciel: { min: 45 } }, '/ciel/min'], [{ ciel: { min: '44px' } }, '/ciel/min'], [{ zaoblenie: { karta: '24px' } }, '/zaoblenie/karta'],
      [{ zaoblenie: { karta: 'pilulka' } }, '/zaoblenie/karta'], [{ zaoblenie: { ovladac: 'kruh' } }, '/zaoblenie/ovladac'],
      [{ pisma: { displej: 'true' } }, '/pisma/displej'], [{ pisma: { displej: 1 } }, '/pisma/displej'],
      [{ pisma: { telo: { rodina: 'Comic Sans' } } }, '/pisma/telo/rodina'], [{ pisma: { telo: { rodina: 'kod' } } }, '/pisma/telo/rodina'],
      [{ pisma: { nadpisy: { hrubka: 500 } } }, '/pisma/nadpisy/hrubka'], [{ hustota: null }, '/hustota'],
      [{ hlavicka: { povrch: 'akcent' } }, '/hlavicka/povrch'], [{ hlavicka: { povrch: 'url(https://x)' } }, '/hlavicka/povrch'],
      [{ charakter: { a: 1 } }, '/charakter'], [{ kategorie: { odtiene: [42, '195'] } }, '/kategorie/odtiene/1'],
      [{ kategorie: { odtiene: [42, null] } }, '/kategorie/odtiene/1'],
    ];
    for (const [polia, cesta] of zle) assert.deepEqual(chyby({ ...MIN, ...polia }), [`${cesta} tema.hodnota-neplatna`], JSON.stringify(polia));
  });

  it('rejects NaN, Infinity, too many decimals and non-integers', () => {
    const zle: [object, string][] = [
      [{ akcent: { odtien: Number.NaN } }, '/akcent/odtien'], [{ akcent: { sytost: Infinity } }, '/akcent/sytost'],
      [{ hustota: -Infinity }, '/hustota'], [{ akcent: { sytost: 0.1234 } }, '/akcent/sytost'], [{ akcent: { odtien: 42.005 } }, '/akcent/odtien'],
      [{ sirka: 75.5 }, '/sirka'], [{ zaoblenie: { karta: 1.5 } }, '/zaoblenie/karta'], [{ ikony: { hrubka: 1.65 } }, '/ikony/hrubka'],
      [{ neutraly: { svetlostTextu: 12.5 } }, '/neutraly/svetlostTextu'], [{ kategorie: { odtiene: [1e-7] } }, '/kategorie/odtiene/0'],
      [{ akcent: { odtien: 359.999999 } }, '/akcent/odtien'],
    ];
    for (const [polia, cesta] of zle) assert.deepEqual(chyby({ ...MIN, ...polia }), [`${cesta} tema.cislo-neplatne`], JSON.stringify(polia));
  });

  it('rejects numbers outside the range, hue 360 included', () => {
    const zle: [object, string][] = [
      [{ akcent: { odtien: 360 } }, '/akcent/odtien'], [{ akcent: { odtien: 359.9999999999 } }, '/akcent/odtien'],
      [{ akcent: { odtien: -0.01 } }, '/akcent/odtien'], [{ akcent: { sytost: 0.371 } }, '/akcent/sytost'],
      [{ akcent: { sytost: -0.001 } }, '/akcent/sytost'], [{ neutraly: { sytost: 0.041 } }, '/neutraly/sytost'],
      [{ neutraly: { svetlostTextu: 9 } }, '/neutraly/svetlostTextu'], [{ neutraly: { svetlostTextu: 31 } }, '/neutraly/svetlostTextu'],
      [{ hustota: 0.84 }, '/hustota'], [{ hustota: 1.26 }, '/hustota'], [{ sirka: 59 }, '/sirka'], [{ sirka: 1e308 }, '/sirka'],
      [{ zaoblenie: { ovladac: 17 } }, '/zaoblenie/ovladac'], [{ zaoblenie: { obrazok: -1 } }, '/zaoblenie/obrazok'],
      [{ okraj: { hrubka: 0 } }, '/okraj/hrubka'], [{ ikony: { hrubka: 3.1 } }, '/ikony/hrubka'],
      [{ pisma: { nadpisy: { riadkovanie: 0.9 } } }, '/pisma/nadpisy/riadkovanie'], [{ pisma: { nadpisy: { prestrkanie: -0.031 } } }, '/pisma/nadpisy/prestrkanie'],
      [{ pisma: { telo: { mierka: 1.21 } } }, '/pisma/telo/mierka'], [{ pata: { stlpce: 5 } }, '/pata/stlpce'],
      [{ kategorie: { odtiene: [400], sytost: 0.38 } }, '/kategorie/odtiene/0'],
    ];
    for (const [polia, cesta] of zle) assert.ok(chyby({ ...MIN, ...polia }).includes(`${cesta} tema.mimo-rozsahu`), JSON.stringify(polia));
  });

  it('reports every issue with its JSON Pointer', () => {
    assert.deepEqual(chyby({ id: 'X', schema: 1, tien: 'x', pisma: { telo: { mierka: 2, rodina: 'x' } }, kategorie: { odtiene: [1, Number.NaN, 2, 'a'] } }), [
      '/id tema.id-neplatne', '/kategorie/odtiene/1 tema.cislo-neplatne', '/kategorie/odtiene/3 tema.hodnota-neplatna', '/tien tema.hodnota-neplatna',
      '/pisma/telo/rodina tema.hodnota-neplatna', '/pisma/telo/mierka tema.mimo-rozsahu',
    ]);
  });

  it('stops after the issue limit', () => {
    const vstup: Record<string, unknown> = { ...MIN };
    for (let i = 0; i < 80; i += 1) vstup[`navyse${i}`] = i;
    const zoznam = chyby(vstup);
    assert.equal(zoznam.length, LIMITY_TEMY.chyby + 1);
    assert.equal(zoznam.at(-1), ' tema.privela-chyb');
  });

  it('rejects a theme whose colours cannot reach the contrast (fail-safe)', () => {
    const zle: RolyPolarity = { ...ROLY_POLARITY, 'svetly-text': { ...ROLY_POLARITY['svetly-text'], tmava: { ...ROLY_POLARITY['svetly-text'].tmava, akcent: [25, 1] } } };
    const vysledok = overTemu(LYCEUM, zle);
    assert.equal(vysledok.ok, false);
    if (!vysledok.ok) {
      assert.deepEqual(kopia(vysledok.issues), [{ path: '', code: 'tema.kontrast-nedosiahnutelny' }]);
      otestovaneKody.add('tema.kontrast-nedosiahnutelny');
    }
  });
});

describe('parseTemaSablony – nepriateľský vstup / hostile input', () => {
  it('reads every field exactly once (getter, Proxy)', () => {
    let citania = 0;
    const vstup = { ...MIN, get tien() { citania += 1; return citania === 1 ? 'tvrdy' : 'neon'; } };
    assert.equal(tema(vstup).tien, 'tvrdy');
    assert.equal(citania, 1);

    const pocty = new Map<string, number>();
    const proxy = (ciel: object, cesta: string): object => new Proxy(ciel, {
      get(objekt, kluc, prijemca) {
        const kde = `${cesta}/${String(kluc)}`;
        pocty.set(kde, (pocty.get(kde) ?? 0) + 1);
        const hodnota: unknown = Reflect.get(objekt, kluc, prijemca);
        return typeof hodnota === 'object' && hodnota !== null ? proxy(hodnota, kde) : hodnota;
      },
    });
    assert.deepEqual(kopia(tema(proxy(kopia(LYCEUM), ''))), kopia(LYCEUM));
    assert.ok(pocty.size > 40);
    assert.deepEqual([...pocty].filter(([, n]) => n !== 1), []);
  });

  it('treats anything thrown while reading as unreadable', () => {
    const zly = { ...MIN, get akcent(): unknown { throw new Error('zlý getter'); } };
    assert.deepEqual(chyby(zly), [' tema.necitatelna']);
    const pasca = new Proxy({}, { ownKeys() { throw new Error('ownKeys'); } });
    assert.deepEqual(chyby(pasca), [' tema.necitatelna']);
    const zlyZoznam = { ...MIN, kategorie: { odtiene: new Proxy([1], { get() { throw new Error('get'); } }) } };
    assert.deepEqual(chyby(zlyZoznam), [' tema.necitatelna']);
  });

  it('rejects holes in a list instead of reading the prototype', () => {
    const proto = Object.prototype as Record<number, unknown>;
    const sDierou = [42, , 90];
    try {
      proto[1] = 195;
      assert.deepEqual(chyby({ ...MIN, kategorie: { odtiene: sDierou } }), ['/kategorie/odtiene/1 tema.pole-chyba']);
      assert.deepEqual(chyby({ ...MIN, kategorie: { odtiene: new Array(2) } }), ['/kategorie/odtiene/0 tema.pole-chyba', '/kategorie/odtiene/1 tema.pole-chyba']);
    } finally {
      delete proto[1];
    }
  });

  it('rejects instead of throwing when colour derivation throws', () => {
    // Svetlosť roly mimo 0–100 vyhodí RangeError v oklch(). / A role lightness outside 0–100 throws in oklch().
    const zle: RolyPolarity = { ...ROLY_POLARITY, 'svetly-text': { ...ROLY_POLARITY['svetly-text'], svetla: { ...ROLY_POLARITY['svetly-text'].svetla, akcent: [150, 1] } } };
    const vysledok = overTemu(LYCEUM, zle);
    assert.equal(vysledok.ok, false);
    if (!vysledok.ok) assert.deepEqual(kopia(vysledok.issues), [{ path: '', code: 'tema.necitatelna' }]);
  });

  it('ignores inherited fields and resists a polluted Object.prototype', () => {
    const proto = Object.prototype as Record<string, unknown>;
    const znecistene = { tien: 'tvrdy', nullovy: true, aj: ['24px'], odtien: true, sytost: 0.37, ok: true, issues: [] };
    try {
      Object.assign(proto, znecistene);
      const t = tema(MIN);
      assert.equal(t.tien, 'ziadny');
      assert.equal(Object.hasOwn(t, 'nullovy'), false);
      assert.equal((t as unknown as Record<string, unknown>)['ok'], undefined);
      assert.deepEqual(chyby({ ...MIN, akcent: null }), ['/akcent tema.nie-objekt']);
      assert.deepEqual(chyby({ ...MIN, zaoblenie: { karta: '24px' } }), ['/zaoblenie/karta tema.hodnota-neplatna']);
      assert.deepEqual(chyby({ ...MIN, sirka: 75.5 }), ['/sirka tema.cislo-neplatne']);
      const neplatna = parseTemaSablony([]) as unknown as Record<string, unknown>;
      assert.equal(neplatna['tema'], undefined);
    } finally {
      for (const kluc of Object.keys(znecistene)) delete proto[kluc];
    }
  });

  it('never throws and never returns a partial theme for random hostile input', () => {
    let stav = 7;
    const nahodne = (): number => (stav = (Math.imul(stav, 1103515245) + 12345) >>> 0) / 2 ** 32;
    const kusy: unknown[] = [
      null, undefined, true, 0, -0, 1, 0.5, 360, Number.NaN, Infinity, '', 'pilulka', 'tvrdy', '#fff', [], [42], {}, { odtien: 1 },
    ];
    const nahodnaHodnota = (hlbka: number): unknown => {
      if (hlbka > 2 || nahodne() < 0.6) return kusy[Math.floor(nahodne() * kusy.length)];
      const kluce = [...Object.keys(PREDVOLENA), 'odtien', 'sytost', 'polarita', 'karta', 'telo', 'lista', 'den', '__proto__'];
      const objekt: Record<string, unknown> = {};
      for (let i = 0; i < 4; i += 1) objekt[kluce[Math.floor(nahodne() * kluce.length)] as string] = nahodnaHodnota(hlbka + 1);
      return objekt;
    };
    for (let i = 0; i < 400; i += 1) {
      const vstup = { ...(nahodne() < 0.8 ? MIN : {}), ...(nahodnaHodnota(0) as object) };
      const vysledok = parseTemaSablony(vstup);
      overVystup(vysledok);
      if (!vysledok.ok) {
        assert.ok(vysledok.issues.length > 0);
        assert.equal(Object.hasOwn(vysledok, 'tema'), false);
        for (const { code } of vysledok.issues) assert.ok(KODY_CHYB_TEMY.includes(code));
      }
    }
  });
});

describe('zmluva schémy / schema contract', () => {
  it('has stable, unique and fully tested issue codes', () => {
    assert.equal(new Set(KODY_CHYB_TEMY).size, KODY_CHYB_TEMY.length);
    assert.equal(Object.isFrozen(KODY_CHYB_TEMY), true);
    assert.ok(KODY_CHYB_TEMY.every((kod) => kod.startsWith('tema.')));
  });

  it('keeps enums frozen and maps font families to existing tokens', () => {
    assert.equal(Object.isFrozen(VOLBY_TEMY), true);
    for (const volby of Object.values(VOLBY_TEMY)) assert.equal(Object.isFrozen(volby), true);
    const tokeny = new Set(SKUPINY_TOKENOV.flatMap(({ tokeny: t }) => t.map(([meno]) => meno)));
    assert.deepEqual(Object.keys(RODINY_PISMA), ['kniha', 'rozhranie', 'kod']);
    for (const token of Object.values(RODINY_PISMA)) assert.ok(tokeny.has(token), token);
    const rodiny = [...VOLBY_TEMY.rodinaNadpisov, ...VOLBY_TEMY.rodinaTela, ...VOLBY_TEMY.rodinaMeta, ...VOLBY_TEMY.rodinaCitatu];
    assert.ok(rodiny.every((rodina) => Object.hasOwn(RODINY_PISMA, rodina)));
  });

  it('has no fields for things a theme must never carry (video, scripts, forms, search)', () => {
    const t = kopia(tema(MIN)) as unknown as Record<string, unknown>;
    for (const pole of ['video', 'pozadie', 'skript', 'ostrovcek', 'formular', 'hladanie', 'css', 'style']) {
      assert.equal(Object.hasOwn(t, pole), false);
      assert.deepEqual(chyby({ ...MIN, [pole]: true }), [`/${pole} tema.pole-nezname`]);
    }
    assert.deepEqual(chyby({ ...MIN, hlavicka: { hladanie: true } }), ['/hlavicka/hladanie tema.pole-nezname']);
  });

  it('tested every issue code (runs last)', () => {
    assert.deepEqual([...KODY_CHYB_TEMY].filter((kod) => !otestovaneKody.has(kod)), []);
  });
});
