// Katalógy textov a ich formátovanie. Výsledok je obyčajný text – escapuje ho až renderer (ADR-0002).
// Message catalogs and formatting. The result is plain text; only the renderer escapes it for HTML.
import type { Language } from './languages.ts';
import { sk } from './messages/sk.ts';
import { cs } from './messages/cs.ts';
import { en } from './messages/en.ts';

export type MessageKey = keyof typeof sk;

/** Každý jazyk musí mať presne tie isté kľúče ako slovenčina (kontroluje TypeScript aj test). */
export type Catalog = { readonly [K in MessageKey]: string };

export type MessageParams = Readonly<Record<string, string | number>>;

export const CATALOGS: Readonly<Record<Language, Catalog>> = { sk, cs, en };

/** Zástupný symbol {$meno}. / A {$name} placeholder. */
export const PLACEHOLDER = /\{\$([A-Za-z_][A-Za-z0-9_-]*)\}/g;

const numberFormats = new Map<Language, Intl.NumberFormat>();

function formatNumber(language: Language, value: number): string {
  let format = numberFormats.get(language);
  if (!format) {
    format = new Intl.NumberFormat(language);
    numberFormats.set(language, format);
  }
  return format.format(value);
}

/**
 * Vráti text v danom jazyku s doplnenými hodnotami. Chýbajúca hodnota je chyba (nie prázdny text).
 * Returns the message with placeholders filled in; a missing parameter throws instead of rendering silently.
 */
export function message(language: Language, key: MessageKey, params: MessageParams = {}): string {
  const template = CATALOGS[language][key];
  return template.replace(PLACEHOLDER, (_whole, name: string) => {
    if (!Object.hasOwn(params, name)) {
      throw new Error(`Missing message parameter "${name}" for "${key}" (${language})`);
    }
    const value = params[name];
    return typeof value === 'number' ? formatNumber(language, value) : String(value);
  });
}
