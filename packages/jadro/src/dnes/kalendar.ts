// Kalendárne výpočty „Dnes v Prometeu“ (ADR-0019, body 1, 3 a 4): juliánsky a gregoriánsky kalendár cez číslo
// juliánskeho dňa (JDN), Veľká noc (Meeus/Jones/Butcher), advent, ISO týždeň, bratislavský deň bez Intl a fnv1a.
// Čisté celočíselné výpočty – rovnaký výsledok v každom prostredí, aj pre roky pred Kr. (Date by roky 0 – 99 posunul);
// len bratislavský deň (od roku 1996) počíta s Date v UTC.
// Calendar arithmetic via Julian day numbers, Easter, Advent, ISO weeks, the Bratislava day without Intl, and FNV-1a.
import type { Kalendar, MesiacDen } from './model.ts';

/** Gregoriánsky dátum. / A Gregorian date. */
export interface Den {
  readonly rok: number;
  readonly mesiac: number;
  readonly den: number;
}

const mod = (a: number, b: number): number => ((a % b) + b) % b;
const div = (a: number, b: number): number => Math.floor(a / b);

/** Astronomický rok: 1 pred Kr. (−1) = 0. / Astronomical year numbering. */
export function astronomickyRok(rok: number): number {
  return rok < 0 ? rok + 1 : rok;
}

export function jePrestupny(rok: number, kalendar: Kalendar): boolean {
  const a = astronomickyRok(rok);
  if (kalendar === 'juliansky') return mod(a, 4) === 0;
  return (mod(a, 4) === 0 && mod(a, 100) !== 0) || mod(a, 400) === 0;
}

export function dniMesiaca(rok: number, mesiac: number, kalendar: Kalendar = 'gregoriansky'): number {
  if (mesiac === 2) return jePrestupny(rok, kalendar) ? 29 : 28;
  return mesiac === 4 || mesiac === 6 || mesiac === 9 || mesiac === 11 ? 30 : 31;
}

/** Číslo juliánskeho dňa (rok bez nuly, −1 = 1 pred Kr.). / Julian day number of a date in the given calendar. */
export function jdn(rok: number, mesiac: number, den: number, kalendar: Kalendar = 'gregoriansky'): number {
  const a = div(14 - mesiac, 12);
  const y = astronomickyRok(rok) + 4800 - a;
  const m = mesiac + 12 * a - 3;
  const base = den + div(153 * m + 2, 5) + 365 * y + div(y, 4);
  return kalendar === 'juliansky' ? base - 32083 : base - div(y, 100) + div(y, 400) - 32045;
}

/** Gregoriánsky dátum z JDN (pre roky po Kr.). / The Gregorian date of a Julian day number (AD years). */
export function zJdn(cislo: number): Den {
  const a = cislo + 32044;
  const b = div(4 * a + 3, 146097);
  const c = a - div(146097 * b, 4);
  const d = div(4 * c + 3, 1461);
  const e = c - div(1461 * d, 4);
  const m = div(5 * e + 2, 153);
  return { rok: 100 * b + d - 4800 + div(m, 10), mesiac: m + 3 - 12 * div(m, 10), den: e - div(153 * m + 2, 5) + 1 };
}

/** Deň v týždni podľa ISO 8601: 1 = pondelok … 7 = nedeľa. / ISO weekday. */
export function denTyzdna(cislo: number): number {
  return mod(cislo, 7) + 1;
}

const pad = (value: number, length = 2): string => String(value).padStart(length, '0');

/** `YYYY-MM-DD` */
export function iso(den: Den): string {
  return `${pad(den.rok, 4)}-${pad(den.mesiac)}-${pad(den.den)}`;
}

/** Najmenší a najväčší rok dňa D (rozsah computu Veľkej noci 1583 – 9999). / Year range of a day D. */
export const ROKY_DNA = Object.freeze({ od: 1583, do: 9999 });
const DATUM = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Gregoriánsky deň `YYYY-MM-DD` v rozsahu ROKY_DNA, inak undefined. / A valid day string, otherwise undefined. */
export function citajDen(value: unknown): Den | undefined {
  if (typeof value !== 'string') return undefined;
  const match = DATUM.exec(value);
  if (!match) return undefined;
  const rok = Number(match[1]);
  const mesiac = Number(match[2]);
  const den = Number(match[3]);
  if (rok < ROKY_DNA.od || rok > ROKY_DNA.do || mesiac < 1 || mesiac > 12 || den < 1 || den > dniMesiaca(rok, mesiac)) return undefined;
  return { rok, mesiac, den };
}

/**
 * Deň výročia podľa pravidla jadra (bod 1): juliánsky dátum po 4. 10. 1582 sa prevedie na gregoriánsky
 * („starý štýl“), starší ostáva, gregoriánsky ostáva. Redaktor ho smie zmeniť.
 * The anniversary day: Julian dates after 4 Oct 1582 are converted to Gregorian, older ones stay.
 */
export function pravidloDnaVyrocia(rok: number, mesiac: number, den: number, kalendar: Kalendar): MesiacDen & { readonly rok: number } {
  if (kalendar === 'juliansky' && jdn(rok, mesiac, den, 'juliansky') > jdn(1582, 10, 4, 'juliansky')) {
    const g = zJdn(jdn(rok, mesiac, den, 'juliansky'));
    return { rok: g.rok, mesiac: g.mesiac, den: g.den };
  }
  return { rok, mesiac, den };
}

/** Veľkonočná nedeľa (gregoriánsky computus Meeus/Jones/Butcher, 1583 – 9999). / Gregorian Easter Sunday. */
export function velkaNoc(rok: number): Den {
  const a = rok % 19;
  const b = div(rok, 100);
  const c = rok % 100;
  const d = div(b, 4);
  const e = b % 4;
  const f = div(b + 8, 25);
  const g = div(b - f + 1, 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = div(c, 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = div(a + 11 * h + 22 * l, 451);
  const t = h + l - 7 * m + 114;
  return { rok, mesiac: div(t, 31), den: (t % 31) + 1 };
}

/** Prvá adventná nedeľa = prvá nedeľa od 27. 11. / The first Sunday of Advent. */
export function advent(rok: number): Den {
  const start = jdn(rok, 11, 27);
  return zJdn(start + mod(7 - denTyzdna(start), 7));
}

/** N-tý deň týždňa v mesiaci (poradie −1 = posledný); neexistuje → undefined. / The n-th weekday of a month. */
export function ntyDen(rok: number, mesiac: number, poradie: number, den: number): Den | undefined {
  if (poradie === -1) {
    const koniec = jdn(rok, mesiac, dniMesiaca(rok, mesiac));
    return zJdn(koniec - mod(denTyzdna(koniec) - den, 7));
  }
  const prvy = jdn(rok, mesiac, 1);
  const cislo = prvy + mod(den - denTyzdna(prvy), 7) + 7 * (poradie - 1);
  const vysledok = zJdn(cislo);
  return vysledok.mesiac === mesiac ? vysledok : undefined;
}

/** ISO týždeň `YYYY-Www` a jeho pondelok. / The ISO week key and its Monday. */
export function isoTyzden(den: Den): { readonly kluc: string; readonly pondelok: Den } {
  const cislo = jdn(den.rok, den.mesiac, den.den);
  const pondelok = cislo - denTyzdna(cislo) + 1;
  const stvrtok = pondelok + 3;
  const rok = zJdn(stvrtok).rok;
  const tyzden = div(stvrtok - jdn(rok, 1, 1), 7) + 1;
  return { kluc: `${pad(rok, 4)}-W${pad(tyzden)}`, pondelok: zJdn(pondelok) };
}

const TYZDEN = /^(\d{4})-W(\d{2})$/;

/** Pondelok ISO týždňa `YYYY-Www`, inak undefined. / The Monday of an ISO week key. */
export function pondelokTyzdna(kluc: string): Den | undefined {
  const match = TYZDEN.exec(kluc);
  if (!match) return undefined;
  const rok = Number(match[1]);
  const tyzden = Number(match[2]);
  if (rok < ROKY_DNA.od || rok > ROKY_DNA.do || tyzden < 1) return undefined;
  const stvrtokPrvehoTyzdna = jdn(rok, 1, 4);
  const pondelok = stvrtokPrvehoTyzdna - denTyzdna(stvrtokPrvehoTyzdna) + 1 + 7 * (tyzden - 1);
  const vysledok = zJdn(pondelok);
  return isoTyzden(vysledok).kluc === kluc ? vysledok : undefined;
}

const HODINA = 3_600_000;
/** Pravidlo EÚ platí v Bratislave od roku 1996. / The EU rule applies in Bratislava since 1996. */
const PRVY_ROK_EU = 1996;

/** Zmena času: 01:00 UTC poslednej nedele marca alebo októbra (oba majú 31 dní). / The EU clock change, 01:00 UTC. */
function zmenaCasu(rok: number, mesiac: 3 | 10): number {
  const koniec = Date.UTC(rok, mesiac - 1, 31, 1);
  return koniec - new Date(koniec).getUTCDay() * 24 * HODINA;
}

/**
 * Najviac `pocet` po sebe idúcich dní `YYYY-MM-DD` od bratislavského dňa (Europe/Bratislava) času UTC v ms, bez Intl
 * (ADR-0019, bod 3): letný čas UTC+2 podľa pravidla EÚ, inak UTC+1. Čas pred rokom 1996 (aj čas 0), dni po roku 9999
 * a nečíselný vstup nedajú nič – volajúci podá základný variant. Beží aj vo verejnom Workeri, preto len malý Date v UTC.
 * Up to `pocet` consecutive days starting with the Bratislava day of a UTC instant, by the EU rule; none before 1996,
 * after 9999 or for bad input. Also part of the public Worker, hence plain UTC dates and no other calendar code.
 */
export function bratislavskeDni(ms: unknown, pocet: number): string[] {
  if (typeof ms !== 'number') return [];
  const rok = new Date(ms).getUTCFullYear();
  if (!(rok >= PRVY_ROK_EU && rok <= ROKY_DNA.do)) return [];
  const miestny = ms + (ms >= zmenaCasu(rok, 3) && ms < zmenaCasu(rok, 10) ? 2 : 1) * HODINA;
  const dni = Array.from({ length: pocet }, (_, i) => new Date(miestny + i * 24 * HODINA));
  return dni.filter((den) => den.getUTCFullYear() <= ROKY_DNA.do).map((den) => den.toISOString().slice(0, 10));
}

/** Bratislavský deň `YYYY-MM-DD` z času UTC v ms, inak undefined (I2). / The Bratislava day of a UTC instant. */
export function bratislavskyDen(ms: unknown): string | undefined {
  return bratislavskeDni(ms, 1)[0];
}

/**
 * FNV-1a (32 bitov) nad kódovými jednotkami UTF-16 – pre ASCII (id a dátumy) zhodné s bajtovou verziou.
 * Rozhoduje zhody vo výbere; nie je to kryptografická funkcia.
 * 32-bit FNV-1a over UTF-16 code units (equal to the byte version for ASCII); a tie-breaker, not a crypto hash.
 */
export function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}
