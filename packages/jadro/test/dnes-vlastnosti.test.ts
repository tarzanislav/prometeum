// Vlastnostné testy „Dnes“ (ADR-0019, bod 9) s vlastným deterministickým generátorom a vymyslenými dátami:
// determinizmus, nezávislosť od poradia vstupu, počty, len publikované, n ≥ 1, 29. 2., pred Kr., hranice mesiaca
// a roka, kalendáre, stabilita rotácie, rok bez prázdneho dňa a pokazené vstupy pre parseDnes().
// Property tests with a seeded generator and made-up data.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ISSUE_CODES } from '../src/blocks/issues.ts';
import { ROKY_DNA, iso, jdn, zJdn } from '../src/dnes/kalendar.ts';
import { DAILY_ISSUE_CODES } from '../src/dnes/model.ts';
import type { DenneUdaje, DnesData, Zaznam } from '../src/dnes/model.ts';
import { parseDnes } from '../src/dnes/parse.ts';
import { NAROD_JAZYKA, vyberDna } from '../src/dnes/vyber.ts';
import { LANGUAGES } from '../src/languages.ts';
import { PAGE_ISSUE_CODES } from '../src/stranky/model.ts';
import {
  anekdota,
  citat,
  data,
  datum,
  dielo,
  ludovy,
  meniny,
  nahodneZaznamy,
  osoba,
  otazka,
  pranostika,
  preklad,
  prislovie,
  rada,
  text,
  zamiesaj,
} from './support/dnes.ts';
import type { Json } from './support/dnes.ts';
import { hasOnlyNullPrototypes, plain } from './support/plain.ts';
import { FORBIDDEN_PIECES, Random, TEXT_PIECES } from './support/random.ts';

const SEMIENKA = 40;
const KNOWN = new Set<string>([...ISSUE_CODES, ...PAGE_ISSUE_CODES, ...DAILY_ISSUE_CODES]);

/** Hraničné dni: prelomy mesiacov a rokov, 29. 2., prechody letného času. / Boundary days. */
const HRANICNE = ['2026-01-01', '2026-02-28', '2026-03-01', '2026-03-29', '2026-10-25', '2026-12-31', '2027-01-01', '2028-02-28', '2028-02-29', '2028-03-01', '2028-12-31', '2100-02-28', '2100-03-01'];

function nahodnyDen(r: Random): string {
  const cislo = jdn(2026, 1, 1) + r.int(3 * 366);
  return iso(zJdn(cislo));
}

function zmrazene(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return true;
  return Object.isFrozen(value) && Object.values(value).every(zmrazene);
}

/** Invarianty jedného výberu. / Invariants of one selection. */
function over(u: DenneUdaje, d: DnesData): void {
  const podlaId = new Map<string, Zaznam>(d.zaznamy.map((z) => [z.id, z]));
  const publikovany = (id: string): boolean => podlaId.get(id)?.stav === 'publikovane';
  assert.ok(hasOnlyNullPrototypes(u) && zmrazene(u));
  // Len publikované. / Published records only.
  const ids = [...u.vyrocia.map((v) => v.id), ...u.pamatneDni.map((p) => p.id), ...u.pranostiky.map((p) => p.id)];
  for (const x of [u.prislovie, u.rada, u.citat, u.otazka, u.anekdota]) if (x) ids.push(x.id);
  assert.ok(ids.every(publikovany), ids.join());
  // Výročia: počty, n ≥ 1, skóre, doplnok. / Anniversaries.
  assert.ok(u.vyrocia.length <= 5);
  const doplnok = u.vyrocia.some((v) => v.posun !== 0);
  if (doplnok) assert.ok(u.vyrocia.length <= 3);
  u.vyrocia.forEach((v, i) => {
    assert.ok(v.n >= 1);
    assert.ok(Math.abs(v.posun) <= 3);
    assert.equal(v.zvyraznene, v.n % 10 === 0 || v.n % 25 === 0);
    if (i >= 3) assert.ok(v.skore >= 6 && v.posun === 0);
    if (i > 0 && v.posun === 0) assert.equal(u.vyrocia[i - 1]?.posun, 0);
    const z = podlaId.get(v.id);
    assert.equal(v.typ, z?.typ);
    if (z?.typ === 'osoba') assert.equal(v.meno, z.mena.find((m) => m.jazyk === u.jazyk)?.text);
    else assert.equal(v.nazov?.jazyk, u.jazyk);
    if (v.popis) assert.equal(v.popis.jazyk, u.jazyk);
  });
  // Pranostiky: najviac 6, cudzí národ najviac raz, vždy text v jazyku stránky. / Weather lore.
  assert.ok(u.pranostiky.length <= 6);
  assert.equal(new Set(u.pranostiky.map((p) => p.id)).size, u.pranostiky.length);
  const narod = NAROD_JAZYKA[u.jazyk];
  const cudzie = u.pranostiky.map((p) => p.original.jazyk).filter((j) => j !== narod);
  assert.equal(new Set(cudzie).size, cudzie.length);
  for (const p of u.pranostiky) assert.equal(p.preklad?.jazyk ?? p.original.jazyk, u.jazyk);
  for (const x of [u.prislovie, u.citat]) if (x) assert.equal(x.preklad?.jazyk ?? x.original.jazyk, u.jazyk);
  if (u.rada) assert.equal(u.rada.vysvetlenie.jazyk, u.jazyk);
  if (u.anekdota) assert.equal(u.anekdota.text.jazyk, u.jazyk);
  if (u.otazka) assert.equal(u.otazka.znenie.jazyk, u.jazyk);
}

describe('vyberDna() – vlastnosti', () => {
  it('is deterministic, independent of input order and keeps its invariants', () => {
    for (let semienko = 1; semienko <= SEMIENKA; semienko += 1) {
      const r = new Random(semienko);
      const zaznamy = nahodneZaznamy(r, 150);
      const a = data(zaznamy);
      const b = data(zamiesaj(r, zaznamy));
      for (const den of [nahodnyDen(r), r.pick(HRANICNE)]) {
        for (const jazyk of LANGUAGES) {
          const u = vyberDna(den, jazyk, a);
          over(u, a);
          assert.deepEqual(plain(vyberDna(den, jazyk, b)), plain(u), `${semienko} ${den} ${jazyk}`);
          assert.deepEqual(plain(vyberDna(den, jazyk, a)), plain(u));
        }
      }
    }
  });

  it('keeps its invariants on month and year boundaries, 29 February and daylight-saving days', () => {
    const r = new Random(2026);
    const d = data(nahodneZaznamy(r, 400));
    for (const den of HRANICNE) for (const jazyk of LANGUAGES) over(vyberDna(den, jazyk, d), d);
  });

  it('counts anniversaries before Christ without a year zero', () => {
    const r = new Random(7);
    for (let i = 0; i < 200; i += 1) {
      const rok = -(1 + r.int(3000));
      const d = data([osoba('o', { narodenie: { datum: datum(rok, 6, 1, { kalendar: 'juliansky' }), denVyrocia: { mesiac: 6, den: 1 } } })]);
      const R = 1583 + r.int(1000);
      assert.equal(vyberDna(`${R}-06-01`, 'sk', d).vyrocia[0]?.n, R - rok - 1);
    }
  });

  it('shows every 29 February anniversary exactly once a year', () => {
    const d = data([osoba('o', { narodenie: { datum: datum(1896, 2, 29), denVyrocia: { mesiac: 2, den: 29 } } })]);
    for (let rok = 2026; rok <= 2104; rok += 1) {
      const dni: string[] = [];
      for (let cislo = jdn(rok, 2, 20); cislo <= jdn(rok, 3, 10); cislo += 1) {
        const den = iso(zJdn(cislo));
        if (vyberDna(den, 'sk', d).vyrocia.some((v) => v.posun === 0)) dni.push(den);
      }
      assert.deepEqual(dni, [rok % 4 === 0 && rok !== 2100 ? `${rok}-02-29` : `${rok}-02-28`], String(rok));
    }
  });

  it('keeps every frozen day of a rotation and shows N records on N days', () => {
    const r = new Random(11);
    const zaznamy: Json[] = [dielo()];
    for (let i = 0; i < 20; i += 1) zaznamy.push(prislovie(`p${i}`, r.chance(0.3) ? { sezona: [{ typ: 'mesiac', mesiac: 1 + r.int(12) }] } : {}));
    for (let i = 0; i < 6; i += 1) zaznamy.push(anekdota(`a${i}`), otazka(`q${i}`), rada(`r${i}`), citat(`c${i}`));
    const rozpis: Json[] = [];
    const videne: string[] = [];
    const start = jdn(2026, 12, 1);
    for (let i = 0; i < 120; i += 1) {
      const den = iso(zJdn(start + i));
      const u = vyberDna(den, 'sk', data(zaznamy, rozpis));
      const id = u.prislovie?.id as string;
      videne.push(id);
      rozpis.push({ druh: 'prislovie', jazyk: 'sk', kluc: den, id, pripnute: false });
      if (i % 7 === 0) rozpis.push({ druh: 'anekdota', jazyk: 'sk', kluc: u.anekdota?.tyzden, id: u.anekdota?.id, pripnute: false });
    }
    // Pri 20 nesezónnych či sezónnych zápisoch sa za 20 dní neopakuje žiadny. / No repeats within 20 days.
    for (let i = 0; i + 20 <= videne.length; i += 1) assert.equal(new Set(videne.slice(i, i + 20)).size, 20, String(i));
    // Nový záznam ani zmena poradia nezmenia zmrazené dni. / Frozen days never change.
    const neskor = data(zamiesaj(r, [...zaznamy, prislovie('novy')]), zamiesaj(r, rozpis));
    for (let i = 0; i < 120; i += 1) assert.equal(vyberDna(iso(zJdn(start + i)), 'sk', neskor).prislovie?.id, videne[i]);
  });

  it('leaves no day of a year empty when the data cover it', () => {
    const zaznamy: Json[] = [dielo()];
    const r = new Random(5);
    for (let cislo = jdn(2028, 1, 1); cislo <= jdn(2028, 12, 31); cislo += 1) {
      const d = zJdn(cislo);
      const id = `${d.mesiac}-${d.den}`;
      zaznamy.push(osoba(`o${id}`, { narodenie: { datum: datum(d.mesiac === 2 && d.den === 29 ? 1896 : 1800 + r.int(200), d.mesiac, d.den), denVyrocia: { mesiac: d.mesiac, den: d.den } } }));
      zaznamy.push(meniny(`m${id}`, d.mesiac, d.den, [`Meno${id}`]), meniny(`c${id}`, d.mesiac, d.den, [`Jméno${id}`], { kalendar: 'cs' }));
    }
    // Slovenské aj české pranostiky – cudzí národ ide len po jednej. / Both nations; other nations one each.
    const ceska = (id: string, vazba: Json): Json => pranostika(id, [vazba], { original: ludovy('cs', `Pranostika ${id}`), preklady: [preklad('sk', `Pranostika ${id} sk`, 'cs'), preklad('en', `Saying ${id}`, 'cs')] });
    for (let i = 0; i < 30; i += 1) {
      const vazba = { typ: 'den', mesiac: 1 + r.int(12), den: 1 + r.int(28), kalendar: 'gregoriansky' };
      zaznamy.push(i % 2 === 0 ? pranostika(`d${i}`, [vazba]) : ceska(`d${i}`, vazba));
    }
    for (let m = 1; m <= 12; m += 1) zaznamy.push(pranostika(`mes${m}`, [{ typ: 'mesiac', mesiac: m }]), ceska(`mes-cs${m}`, { typ: 'mesiac', mesiac: m }));
    zaznamy.push(prislovie('p'), rada('r'), anekdota('a'), citat('c'), otazka('q'));
    zaznamy.push({ id: 'pd', typ: 'pamatny-den', stav: 'publikovane', krajina: 'medzinarodny', vazba: { typ: 'mesiac', mesiac: 1 }, nazov: [text('sk', 'X'), text('cs', 'X'), text('en', 'X')] });
    const d = data(zaznamy);
    for (const rok of [2027, 2028]) {
      for (let cislo = jdn(rok, 1, 1); cislo <= jdn(rok, 12, 31); cislo += 1) {
        const den = iso(zJdn(cislo));
        for (const jazyk of LANGUAGES) {
          const u = vyberDna(den, jazyk, d);
          assert.ok(u.vyrocia.length >= 3 && u.pranostiky.length >= 3, `${den} ${jazyk}`);
          assert.ok(u.meniny !== null && u.prislovie && u.rada && u.anekdota && u.citat && u.otazka, `${den} ${jazyk}`);
        }
      }
    }
  });

  it('accepts every day of the supported range', () => {
    const d = data(nahodneZaznamy(new Random(3), 60));
    for (const den of [`${ROKY_DNA.od}-01-01`, `${ROKY_DNA.od}-12-31`, `${ROKY_DNA.do}-12-31`, `${ROKY_DNA.do}-01-01`]) over(vyberDna(den, 'sk', d), d);
  });
});

describe('parseDnes() – vlastnosti', () => {
  const KLUCE = ['id', 'typ', 'stav', 'mena', 'text', 'jazyk', 'povod', 'vazby', 'datum', 'rok', 'licencia', '__proto__', 'constructor', 'html'];

  function hostile(r: Random, hlbka = 0): unknown {
    switch (r.int(10)) {
      case 0:
        return null;
      case 1:
        return r.pick([0, -1, 1.5, 13, 71, 10_000, Number.NaN, -0, Number.MAX_SAFE_INTEGER + 2]);
      case 2:
        return r.chance(0.5);
      case 3:
        return r.string(r.chance(0.5) ? TEXT_PIECES : FORBIDDEN_PIECES, 4);
      case 4:
        return [];
      case 5:
        return JSON.parse('{"__proto__":{"stav":"publikovane"},"x":1}') as unknown;
      case 6:
        return hlbka < 3 ? Array.from({ length: r.int(3) }, () => hostile(r, hlbka + 1)) : 'x';
      case 7:
        return hlbka < 3 ? { [r.pick(KLUCE)]: hostile(r, hlbka + 1) } : {};
      case 8:
        return r.pick(['publikovane', 'sk', 'la', 'den', 'velka-noc', 'CC-BY', '2026-02-29', 'Q1', 'ludova']);
      default:
        return {};
    }
  }

  /** Náhodne pokazí hodnotu do hĺbky. / Randomly damages a value. */
  function pokaz(r: Random, hodnota: unknown, hlbka = 0): unknown {
    if (typeof hodnota !== 'object' || hodnota === null || hlbka > 4) return r.chance(0.15) ? hostile(r) : hodnota;
    if (Array.isArray(hodnota)) return hodnota.map((x) => pokaz(r, x, hlbka + 1));
    const kopia: Json = {};
    for (const [k, v] of Object.entries(hodnota)) if (!r.chance(0.05)) kopia[k] = pokaz(r, v, hlbka + 1);
    if (r.chance(0.05)) kopia[r.pick(KLUCE)] = hostile(r);
    return kopia;
  }

  it('never throws, reports only known codes and keeps only records that re-validate', () => {
    for (let semienko = 1; semienko <= 300; semienko += 1) {
      const r = new Random(semienko);
      const vstup = { zaznamy: nahodneZaznamy(r, 25).map((z) => pokaz(r, z)), rozpis: [] };
      const result = parseDnes(vstup);
      assert.ok(result.ok);
      for (const issue of result.issues) assert.ok(KNOWN.has(issue.code), issue.code);
      assert.ok(hasOnlyNullPrototypes(result.data));
      const znova = parseDnes(plain(result.data));
      assert.ok(znova.ok);
      assert.deepEqual(znova.issues, []);
      assert.deepEqual(plain(znova.data), plain(result.data));
      for (const jazyk of LANGUAGES) over(vyberDna(nahodnyDen(r), jazyk, result.data), result.data);
    }
  });
});
