// Slovné tvary „Dnes v Prometeu“ (ADR-0019, bod 8): roky a dátumy (aj pred Kr.), poradie výročia, relatívny čas,
// zoznam mien, uvedenie diela. Bez Intl – výstup je rovnaký v každom prostredí. Vracia obyčajný text.
// Wording of the daily content: years and dates (BC too), ordinals, relative time, name lists and work credits.
import { jdn, zJdn } from '../dnes/kalendar.ts';
import { JAZYKY_TEXTOV } from '../dnes/model.ts';
import type { DatumUdalosti, DieloDna, JazykTextu } from '../dnes/model.ts';
import type { Language } from '../languages.ts';
import { message } from '../messages.ts';
import { dailyMessage } from '../messages/dnes.ts';
import { formatDate, list, parseDate, weekday } from './texty.ts';
import type { CalendarDate } from './texty.ts';

/** Dátum z `vyberDna()` je vždy skutočný. / A date from vyberDna() is always real. */
export function denZo(iso: string): CalendarDate {
  const den = parseDate(iso);
  if (den === undefined) throw new TypeError('denZo: invalid day');
  return den;
}

/** utorok (bez dátumu) / the weekday name */
export function denTyzdna(jazyk: Language, den: CalendarDate): string {
  return list(jazyk, 'date.weekdays')[weekday(den.year, den.month, den.day)] ?? '';
}

/** utorok 22. decembra 2026 / Tuesday 22 December 2026 */
export function dlhyDatum(jazyk: Language, den: CalendarDate): string {
  return dailyMessage(jazyk, 'daily.date', { weekday: denTyzdna(jazyk, den), date: formatDate(jazyk, den) });
}

function mesiacPad(jazyk: Language, mesiac: number): string {
  return list(jazyk, 'date.monthsGenitive')[mesiac - 1] ?? '';
}

/** Časti kalendárneho listu: utorok | 22. | decembra 2026. / The parts of the calendar leaf. */
export function castiDna(jazyk: Language, den: CalendarDate): readonly [tyzdenny: string, cislo: string, mesiac: string] {
  return [
    denTyzdna(jazyk, den),
    dailyMessage(jazyk, 'daily.leaf.day', { day: String(den.day) }),
    dailyMessage(jazyk, 'daily.leaf.month', { month: mesiacPad(jazyk, den.month), year: String(den.year) }),
  ];
}

/** včera, zajtra, pred 3 dňami, o 5 dní (nikdy pre dnešok) / relative day, never for today */
function relativne(jazyk: Language, posun: number): string {
  if (posun === -1) return dailyMessage(jazyk, 'daily.yesterday');
  if (posun === 1) return dailyMessage(jazyk, 'daily.tomorrow');
  const pocet = Math.abs(posun);
  const tvar = pocet < 5 ? 'few' : 'many';
  return dailyMessage(jazyk, `daily.${posun < 0 ? 'past' : 'future'}.${tvar}`, { days: String(pocet) });
}

/** 19. decembra (pred 3 dňami) – relatívny čas vždy aj s dátumom / the date with its distance from today */
export function inyDen(jazyk: Language, iso: string, posun: number): string {
  const den = denZo(iso);
  const date = dailyMessage(jazyk, 'daily.dayMonth', { day: String(den.day), month: mesiacPad(jazyk, den.month) });
  return dailyMessage(jazyk, 'daily.when', { date, relative: relativne(jazyk, posun) });
}

/** Radová číslovka: 200. / 200th / an ordinal number */
export function poradove(jazyk: Language, n: number): string {
  if (jazyk !== 'en') return `${n}.`;
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return `${n}${teen ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;
}

/** Letopočet pri roku: bez údaja, „pred Kr.“ alebo „po Kr.“ / the era shown with a year */
export type Letopocet = 'ziadny' | 'pred' | 'po';

/** Rok podľa presnosti údaja (okolo 1430, 15. storočie, 44 pred Kr.). / A year as precise as its date. */
export function rokText(jazyk: Language, datum: DatumUdalosti, letopocet: Letopocet = datum.rok < 0 ? 'pred' : 'ziadny'): string {
  const cislo = Math.abs(datum.rok);
  const sLetopoctom = (year: string): string => (letopocet === 'ziadny' ? year : dailyMessage(jazyk, letopocet === 'pred' ? 'daily.year.bc' : 'daily.year.ad', { year }));
  if (datum.presnost === 'storocie') {
    const ordinal = poradove(jazyk, Math.ceil(cislo / 100));
    // Angličtina: „AD 17“, ale „1st century AD“. / English puts AD before a year but after a century.
    return letopocet === 'po' ? dailyMessage(jazyk, 'daily.year.centuryAd', { ordinal }) : sLetopoctom(dailyMessage(jazyk, 'daily.year.century', { ordinal }));
  }
  const desatrocie = datum.presnost === 'desatrocie';
  const year = sLetopoctom(String(desatrocie ? cislo - (cislo % 10) : cislo));
  return desatrocie || (datum.presnost !== 'den' && datum.neisty === true) ? dailyMessage(jazyk, 'daily.year.about', { year }) : year;
}

/** Celý dátum udalosti podľa presnosti (29. februára 1904, máj 1830, 1830). / An event date in full. */
export function datumText(jazyk: Language, datum: DatumUdalosti): string {
  const year = rokText(jazyk, datum);
  if (datum.mesiac === undefined) return year;
  if (datum.den === undefined) return message(jazyk, 'date.monthYear', { month: list(jazyk, 'date.months')[datum.mesiac - 1] ?? '', year });
  return message(jazyk, 'date.full', { day: String(datum.den), month: mesiacPad(jazyk, datum.mesiac), year });
}

const pad = (cislo: number, dlzka: number): string => String(cislo).padStart(dlzka, '0');

/**
 * Hodnota `datetime` (N11): len roky po Kr., štvorciferný rok, juliánsky deň prepočítaný na gregoriánsky; neistý
 * údaj, desaťročie a storočie ju nemajú. / A machine-readable date: AD only, Julian days converted to Gregorian.
 */
export function strojovyDatum(datum: DatumUdalosti): string | undefined {
  if (datum.rok < 1 || datum.neisty === true || datum.presnost === 'desatrocie' || datum.presnost === 'storocie') return undefined;
  if (datum.mesiac !== undefined && datum.den !== undefined) {
    const { rok, mesiac, den } = datum.kalendar === 'juliansky' ? zJdn(jdn(datum.rok, datum.mesiac, datum.den, 'juliansky')) : { rok: datum.rok, mesiac: datum.mesiac, den: datum.den };
    return rok < 1 ? undefined : `${pad(rok, 4)}-${pad(mesiac, 2)}-${pad(den, 2)}`;
  }
  return datum.mesiac !== undefined && datum.kalendar === 'gregoriansky' ? `${pad(datum.rok, 4)}-${pad(datum.mesiac, 2)}` : pad(datum.rok, 4);
}

/** Zoznam v texte: Adam, Eva a Ján. / A list in running text. */
export function zoznam(jazyk: Language, polozky: readonly string[]): string {
  const last = polozky.at(-1) ?? '';
  if (polozky.length < 2) return last;
  return dailyMessage(jazyk, 'daily.and', { rest: polozky.slice(0, -1).join(', '), last });
}

/** Názov jazyka originálu (latinčina), alebo tvar do formulky „z latinčiny“. / A language name, or its credit form. */
export function nazovJazyka(jazyk: Language, originalu: JazykTextu, tvar: 'daily.languages' | 'daily.languages.from' = 'daily.languages'): string {
  return dailyMessage(jazyk, tvar).split('|')[JAZYKY_TEXTOV.indexOf(originalu)] ?? '';
}

/** Prvé písmeno vety veľké. / Capitalizes the first letter of a sentence. */
export function veta(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Veta, ktorej posledná hodnota končí bodkou („pred Kr.“, „st.“), má jednu bodku; tri bodky ostanú. / One full stop. */
export function jednaBodka(text: string): string {
  return text.replace(/(?<!\.)\.\.$/, '.');
}

/** Autor: Názov (rok) – bez poznámok o vydaní, ktoré sú len v slovenčine. / Author: Title (year). */
export function uvedenieDiela(dielo: DieloDna): string {
  const autori = dielo.autori.map((autor) => autor.meno).join(', ');
  return `${autori === '' ? '' : `${autori}: `}${dielo.nazov}${rokVydania(dielo)}`;
}

export function rokVydania(dielo: DieloDna): string {
  return dielo.rokVydania === undefined || dielo.rokVydania < 1 ? '' : ` (${dielo.rokVydania})`;
}
