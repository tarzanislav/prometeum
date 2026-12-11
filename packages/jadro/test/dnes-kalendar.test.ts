// Kalendár „Dnes“ (ADR-0019, body 1, 3, 4 a 9): Veľká noc, advent, n-tý deň, ISO týždeň, juliánsky prevod,
// bratislavský deň proti tz databáze Node.js po pol hodinách 1996 – 2100 a fnv1a.
// Calendar arithmetic, Easter, Advent, ISO weeks, the Julian rule, the Bratislava day against Node's tz data and FNV-1a.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  advent,
  astronomickyRok,
  bratislavskyDen,
  citajDen,
  denTyzdna,
  dniMesiaca,
  fnv1a,
  iso,
  isoTyzden,
  jdn,
  jePrestupny,
  ntyDen,
  pondelokTyzdna,
  pravidloDnaVyrocia,
  velkaNoc,
  zJdn,
} from '../src/dnes/kalendar.ts';

describe('Veľká noc a advent', () => {
  it('matches the known Easter Sundays 2019 – 2028 and the extremes', () => {
    const znamy = ['2019-04-21', '2020-04-12', '2021-04-04', '2022-04-17', '2023-04-09', '2024-03-31', '2025-04-20', '2026-04-05', '2027-03-28', '2028-04-16'];
    assert.deepEqual(znamy.map((_, i) => iso(velkaNoc(2019 + i))), znamy);
    // Popolcová streda 2028 = Veľká noc − 46 dní = 1. 3. / Ash Wednesday 2028.
    const vn = velkaNoc(2028);
    assert.equal(iso(zJdn(jdn(vn.rok, vn.mesiac, vn.den) - 46)), '2028-03-01');
    assert.equal(iso(velkaNoc(2285)), '2285-03-22');
    assert.equal(iso(velkaNoc(2038)), '2038-04-25');
  });

  it('is always a Sunday between 22 March and 25 April (1583 – 9999)', () => {
    for (let rok = 1583; rok <= 9999; rok += 1) {
      const d = velkaNoc(rok);
      assert.equal(denTyzdna(jdn(d.rok, d.mesiac, d.den)), 7, String(rok));
      const md = d.mesiac * 100 + d.den;
      assert.ok(md >= 322 && md <= 425, String(rok));
    }
  });

  it('puts Advent on the first Sunday from 27 November', () => {
    assert.equal(iso(advent(2026)), '2026-11-29');
    assert.equal(iso(advent(2025)), '2025-11-30');
    assert.equal(iso(advent(2024)), '2024-12-01');
    assert.equal(iso(advent(2022)), '2022-11-27');
    for (let rok = 1583; rok <= 2600; rok += 1) {
      const d = advent(rok);
      const cislo = jdn(d.rok, d.mesiac, d.den);
      assert.equal(denTyzdna(cislo), 7);
      assert.ok(cislo - jdn(rok, 11, 27) >= 0 && cislo - jdn(rok, 11, 27) <= 6);
    }
  });
});

describe('dni a týždne', () => {
  it('finds the n-th and the last weekday of a month', () => {
    assert.equal(iso(ntyDen(2026, 5, 2, 7) as never), '2026-05-10');
    assert.equal(iso(ntyDen(2026, 3, -1, 7) as never), '2026-03-29');
    assert.equal(iso(ntyDen(2026, 10, -1, 7) as never), '2026-10-25');
    assert.equal(iso(ntyDen(2026, 6, 1, 1) as never), '2026-06-01');
    assert.equal(ntyDen(2026, 2, 5, 5), undefined);
  });

  it('computes ISO weeks across year boundaries', () => {
    const tyzden = (s: string): string => isoTyzden(citajDen(s) as never).kluc;
    assert.equal(tyzden('2026-12-09'), '2026-W50');
    assert.equal(tyzden('2021-01-03'), '2020-W53');
    assert.equal(tyzden('2024-12-30'), '2025-W01');
    assert.equal(iso(isoTyzden(citajDen('2026-12-13') as never).pondelok), '2026-12-07');
    assert.equal(iso(pondelokTyzdna('2020-W53') as never), '2020-12-28');
    assert.equal(iso(pondelokTyzdna('2025-W01') as never), '2024-12-30');
    assert.equal(iso(pondelokTyzdna('2026-W53') as never), '2026-12-28');
    for (const zle of ['2025-W53', '2026-W00', '2026-W5', '1500-W01', 'x']) assert.equal(pondelokTyzdna(zle), undefined, zle);
    for (let cislo = jdn(1990, 1, 1); cislo < jdn(2040, 1, 1); cislo += 1) {
      const t = isoTyzden(zJdn(cislo));
      const pondelok = pondelokTyzdna(t.kluc) as never;
      assert.equal(iso(pondelok), iso(t.pondelok));
    }
  });

  it('reads only real days within 1583 – 9999', () => {
    assert.deepEqual(citajDen('2028-02-29'), { rok: 2028, mesiac: 2, den: 29 });
    for (const zle of ['2026-02-29', '2100-02-29', '1582-12-31', '2026-13-01', '2026-00-10', '2026-04-31', '2026-1-1', 20260101, null]) assert.equal(citajDen(zle), undefined, String(zle));
  });

  it('knows leap years in both calendars, before Christ too', () => {
    assert.equal(astronomickyRok(-1), 0);
    assert.equal(jePrestupny(-1, 'juliansky'), true);
    assert.equal(jePrestupny(-5, 'juliansky'), true);
    assert.equal(jePrestupny(-2, 'juliansky'), false);
    assert.equal(jePrestupny(1900, 'juliansky'), true);
    assert.equal(jePrestupny(1900, 'gregoriansky'), false);
    assert.equal(jePrestupny(2000, 'gregoriansky'), true);
    assert.equal(dniMesiaca(1900, 2, 'juliansky'), 29);
    assert.equal(dniMesiaca(2026, 4), 30);
  });

  it('round-trips Julian day numbers and converts the Julian calendar', () => {
    for (let cislo = jdn(1583, 1, 1); cislo < jdn(2400, 1, 1); cislo += 7) {
      const d = zJdn(cislo);
      assert.equal(jdn(d.rok, d.mesiac, d.den), cislo);
    }
    // Deň po 4. 10. 1582 (juliánsky) je 15. 10. 1582 (gregoriánsky). / The reform day.
    assert.equal(jdn(1582, 10, 4, 'juliansky') + 1, jdn(1582, 10, 15));
    assert.equal(jdn(1752, 9, 2, 'juliansky') + 1, jdn(1752, 9, 14));
  });
});

describe('pravidloDnaVyrocia()', () => {
  it('converts Julian dates after 4 Oct 1582 and keeps older ones', () => {
    assert.deepEqual({ ...pravidloDnaVyrocia(1582, 10, 4, 'juliansky') }, { rok: 1582, mesiac: 10, den: 4 });
    assert.deepEqual({ ...pravidloDnaVyrocia(1582, 10, 5, 'juliansky') }, { rok: 1582, mesiac: 10, den: 15 });
    assert.deepEqual({ ...pravidloDnaVyrocia(1800, 12, 25, 'juliansky') }, { rok: 1801, mesiac: 1, den: 6 });
    assert.deepEqual({ ...pravidloDnaVyrocia(1900, 2, 29, 'juliansky') }, { rok: 1900, mesiac: 3, den: 13 });
    assert.deepEqual({ ...pravidloDnaVyrocia(1500, 3, 1, 'juliansky') }, { rok: 1500, mesiac: 3, den: 1 });
    assert.deepEqual({ ...pravidloDnaVyrocia(-44, 3, 15, 'juliansky') }, { rok: -44, mesiac: 3, den: 15 });
    assert.deepEqual({ ...pravidloDnaVyrocia(1900, 3, 15, 'gregoriansky') }, { rok: 1900, mesiac: 3, den: 15 });
  });
});

describe('bratislavskyDen()', () => {
  const den = (s: string): string | undefined => bratislavskyDen(Date.parse(s));

  it('switches at 01:00 UTC on the last Sundays of March and October', () => {
    assert.equal(den('2026-03-28T22:59:59.999Z'), '2026-03-28');
    assert.equal(den('2026-03-28T23:00:00Z'), '2026-03-29');
    assert.equal(den('2026-03-29T00:59:59Z'), '2026-03-29');
    assert.equal(den('2026-03-29T22:00:00Z'), '2026-03-30');
    assert.equal(den('2026-10-24T21:59:59Z'), '2026-10-24');
    assert.equal(den('2026-10-24T22:00:00Z'), '2026-10-25');
    assert.equal(den('2026-10-25T22:59:59Z'), '2026-10-25');
    assert.equal(den('2026-10-25T23:00:00Z'), '2026-10-26');
    assert.equal(den('2026-12-31T22:59:59Z'), '2026-12-31');
    assert.equal(den('2026-12-31T23:00:00Z'), '2027-01-01');
    assert.equal(den('2028-02-28T23:00:00Z'), '2028-02-29');
  });

  it('refuses time zero, times before 1996 or after 9999 and non-numbers', () => {
    for (const zle of [0, -1, Date.parse('1995-12-31T22:00:00Z'), Date.parse('9999-12-31T23:00:00Z'), Number.NaN, Number.POSITIVE_INFINITY, '1700000000000', null, undefined]) {
      assert.equal(bratislavskyDen(zle), undefined, String(zle));
    }
    assert.equal(bratislavskyDen(Date.parse('9999-12-31T22:59:59Z')), '9999-12-31');
  });

  it('agrees with the tz database every half hour from 1996 to 2100', () => {
    const tz = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bratislava', year: 'numeric', month: '2-digit', day: '2-digit' });
    const koniec = Date.UTC(2101, 0, 1);
    let rozdiely = 0;
    for (let t = Date.UTC(1996, 0, 1); t < koniec; t += 1_800_000) if (bratislavskyDen(t) !== tz.format(t)) rozdiely += 1;
    assert.equal(rozdiely, 0);
  });

  it('agrees with the tz database every minute around each transition', () => {
    const tz = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bratislava', year: 'numeric', month: '2-digit', day: '2-digit' });
    for (let rok = 1996; rok <= 2100; rok += 1) {
      for (const mesiac of [3, 10]) {
        const nedela = ntyDen(rok, mesiac, -1, 7) as never as { rok: number; mesiac: number; den: number };
        const stred = Date.UTC(nedela.rok, nedela.mesiac - 1, nedela.den, 1);
        for (let t = stred - 26 * 3_600_000; t <= stred + 26 * 3_600_000; t += 60_000) assert.equal(bratislavskyDen(t), tz.format(t));
      }
    }
  });
});

describe('fnv1a()', () => {
  it('matches the reference FNV-1a 32-bit values', () => {
    assert.equal(fnv1a(''), 0x811c9dc5);
    assert.equal(fnv1a('a'), 0xe40c292c);
    assert.equal(fnv1a('foobar'), 0xbf9cf968);
    assert.notEqual(fnv1a('id2026-12-09'), fnv1a('id2026-12-10'));
  });
});
