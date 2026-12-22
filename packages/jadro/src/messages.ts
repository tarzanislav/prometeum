// Katalógy textov a ich formátovanie. Výsledok je obyčajný text – escapuje ho až renderer (ADR-0002).
// Message catalogs and formatting. The result is plain text; only the renderer escapes it for HTML.
import type { Language } from './languages.ts';
import { sk } from './messages/sk.ts';
import { cs } from './messages/cs.ts';
import { en } from './messages/en.ts';

export type MessageKey = keyof typeof sk;

/** Každý jazyk musí mať presne tie isté kľúče ako slovenčina (kontroluje TypeScript aj test). */
export type Catalog = { readonly [K in MessageKey]: string };

/** Hodnoty sú len texty; čísla a dátumy formátuje volajúci (Intl), kým nepribudne MessageFormat 2. */
export type MessageParams = Readonly<Record<string, string>>;

// Katalógy sú zmrazené – zdieľajú sa medzi požiadavkami a nesmú sa dať zmeniť za behu.
export const CATALOGS: Readonly<Record<Language, Catalog>> = Object.freeze({
  sk: Object.freeze(sk),
  cs: Object.freeze(cs),
  en: Object.freeze(en),
});

/** Zástupný symbol {$meno}. / A {$name} placeholder. */
const PLACEHOLDER = /\{\$([A-Za-z_][A-Za-z0-9_-]*)\}/g;

/** Mená zástupných symbolov v texte (v poradí výskytu). / Placeholder names in order of appearance. */
export function placeholderNames(text: string): string[] {
  return Array.from(text.matchAll(PLACEHOLDER), (match) => match[1] ?? '');
}

/**
 * Vráti text v danom jazyku s doplnenými hodnotami. Chýbajúca hodnota je chyba (nie prázdny text).
 * Returns the message with placeholders filled in; a missing parameter throws instead of rendering silently.
 */
export function message(language: Language, key: MessageKey, params: MessageParams = {}): string {
  return fillMessage(CATALOGS[language][key], params, key, language);
}

/** Doplní zástupné symboly textu z katalógu (aj denného, messages/dnes.ts). / Fills in a catalog text. */
export function fillMessage(template: string, params: MessageParams, key: string, language: Language): string {
  return template.replace(PLACEHOLDER, (_whole, name: string) => {
    const value: unknown = Object.hasOwn(params, name) ? params[name] : undefined;
    if (typeof value !== 'string') {
      throw new Error(`Missing message parameter "${name}" for "${key}" (${language})`);
    }
    return value;
  });
}
