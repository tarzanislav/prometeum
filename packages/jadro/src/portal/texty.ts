// Texty stránky portálu: výber jazyka (náhrada predvoleným jazykom s atribútom lang), typografia krátkych textov,
// dátumy a veľkosti súborov z katalógov sk/cs/en. Bez Intl – výstup je rovnaký v každom prostredí (deterministický).
// Portal page texts: language fallback, typography of short texts, dates and file sizes from the catalogs, without Intl.
import { record } from '../blocks/model.ts';
import type { InlineContent } from '../blocks/model.ts';
import type { Language } from '../languages.ts';
import { message } from '../messages.ts';
import type { MessageKey } from '../messages.ts';
import type { Localized } from '../stranky/model.ts';
import { typeset } from '../typography.ts';

/** Text vo zvolenom jazyku; `lang` je vyplnený, ak ide o náhradu iným jazykom. / A value and its fallback language. */
export interface Picked<T> {
  readonly value: T;
  readonly lang: Language | undefined;
}

/**
 * Hodnota v jazyku stránky, inak v predvolenom jazyku portálu (ten je po parsePage() vždy prítomný).
 * The value in the page language, otherwise in the portal's default language (always present after parsing).
 */
export function pick<T>(value: Localized<T>, language: Language, fallback: Language): Picked<T> {
  const own = Object.hasOwn(value, language) ? value[language] : undefined;
  if (own !== undefined) return { value: own, lang: undefined };
  const other = Object.hasOwn(value, fallback) ? value[fallback] : undefined;
  if (other === undefined) throw new TypeError('pick: default language missing');
  return { value: other, lang: fallback };
}

/** Typografia krátkeho textu (nezlomiteľné medzery v sk a cs). / Typography of a plain short text. */
export function typesetText(language: Language, text: string): string {
  const [node] = typeset(language, [record({ type: 'text' as const, text })]);
  return node !== undefined && node.type === 'text' ? node.text : text;
}

/** Obyčajný text vnútorného textu (pre meta description). / The plain text of inline content. */
export function plainText(content: InlineContent): string {
  return content.map((node) => (node.type === 'text' ? node.text : node.type === 'break' ? ' ' : plainText(node.content))).join('');
}

/** Zoznam z katalógu oddelený „|“ (mesiace, dni). / A “|”-separated list from the catalog. */
export function list(language: Language, key: MessageKey): readonly string[] {
  return message(language, key).split('|');
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH = /^(\d{4})-(\d{2})$/;

export interface CalendarDate {
  readonly year: number;
  /** 1 – 12 */
  readonly month: number;
  readonly day: number;
}

/** Skutočný dátum `YYYY-MM-DD`, inak `undefined`. / A real calendar date, otherwise undefined. */
export function parseDate(value: unknown): CalendarDate | undefined {
  if (typeof value !== 'string') return undefined;
  const match = DATE.exec(value);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1000 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return undefined;
  return { year, month, day };
}

/** Mesiac `YYYY-MM`, inak `undefined`. / A month `YYYY-MM`, otherwise undefined. */
export function parseMonth(value: unknown): { readonly year: number; readonly month: number } | undefined {
  if (typeof value !== 'string') return undefined;
  const match = MONTH.exec(value);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  return year >= 1000 && month >= 1 && month <= 12 ? { year, month } : undefined;
}

export function daysInMonth(year: number, month: number): number {
  if (month === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** Deň v týždni 0 = pondelok … 6 = nedeľa (gregoriánsky kalendár). / Weekday, Monday = 0. */
export function weekday(year: number, month: number, day: number): number {
  // Zellerova kongruencia (0 = sobota) prevedená na pondelok = 0. / Zeller's congruence shifted to Monday = 0.
  const m = month < 3 ? month + 12 : month;
  const y = month < 3 ? year - 1 : year;
  const k = y % 100;
  const j = Math.floor(y / 100);
  const h = (day + Math.floor((13 * (m + 1)) / 5) + k + Math.floor(k / 4) + Math.floor(j / 4) + 5 * j) % 7;
  return (h + 5) % 7;
}

const pad = (value: number): string => String(value).padStart(2, '0');

/** `YYYY-MM-DD` / ISO date */
export function isoDate(date: CalendarDate): string {
  return `${date.year}-${pad(date.month)}-${pad(date.day)}`;
}

/** 28. novembra 2026 / 28 November 2026 */
export function formatDate(language: Language, date: CalendarDate): string {
  const month = list(language, 'date.monthsGenitive')[date.month - 1] ?? '';
  return message(language, 'date.full', { day: String(date.day), month, year: String(date.year) });
}

/** 9. 12. / 9 Dec */
export function formatShortDate(language: Language, date: CalendarDate): string {
  const month = list(language, 'date.monthsShort')[date.month - 1] ?? '';
  return message(language, 'date.short', { day: String(date.day), month });
}

/** december 2026 / December 2026 */
export function formatMonth(language: Language, year: number, month: number): string {
  const name = list(language, 'date.months')[month - 1] ?? '';
  return message(language, 'date.monthYear', { month: name, year: String(year) });
}

/** Veľkosť súboru: kB do 1 MB, inak MB s jedným desatinným miestom. / File size in kB or MB. */
export function formatSize(language: Language, bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} kB`;
  const tenths = Math.round((bytes / (1024 * 1024)) * 10);
  const whole = Math.floor(tenths / 10);
  const rest = tenths % 10;
  return `${whole}${rest === 0 ? '' : `${message(language, 'number.decimal')}${rest}`} MB`;
}
