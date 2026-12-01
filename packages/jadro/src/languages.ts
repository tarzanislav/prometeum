// Jazyky rozhrania a výber jazyka podľa prehliadača (ADR-0008).
// UI languages and choosing one from the browser's Accept-Language header (RFC 9110, section 12.5.4).

/** Podporované jazyky; prvý je hlavný. / Supported languages; the first one is the primary language. */
export const LANGUAGES = ['sk', 'cs', 'en'] as const;

export type Language = (typeof LANGUAGES)[number];

export const DEFAULT_LANGUAGE: Language = 'sk';

// Ochrana pred zneužitím: dlhú alebo rozbitú hlavičku nespracúvame celú (OWASP A10 – bezpečný stav).
// Defensive limits: oversized or malformed headers are cut off or ignored, never trusted.
const MAX_HEADER_LENGTH = 1024;
const MAX_ENTRIES = 32;
const TAG = /^(?:\*|[A-Za-z]{1,8}(?:-[A-Za-z0-9]{1,8})*)$/;
const QUALITY = /^q=(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/i;

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && (LANGUAGES as readonly string[]).includes(value);
}

interface Preference {
  readonly tag: string;
  readonly quality: number;
  readonly order: number;
}

function parseAcceptLanguage(header: string): Preference[] {
  const preferences: Preference[] = [];
  const entries = header.slice(0, MAX_HEADER_LENGTH).split(',', MAX_ENTRIES);
  entries.forEach((entry, order) => {
    const [rawTag = '', ...params] = entry.split(';').map((part) => part.trim());
    if (!TAG.test(rawTag)) return;
    let quality = 1;
    for (const param of params) {
      if (!QUALITY.test(param)) return; // neznámy alebo chybný parameter → položku ignorujeme
      quality = Number(param.slice(2));
    }
    if (quality > 0) preferences.push({ tag: rawTag.toLowerCase(), quality, order });
  });
  // Stabilné zoradenie: vyššia kvalita skôr, pri zhode poradie z hlavičky.
  return preferences.sort((a, b) => b.quality - a.quality || a.order - b.order);
}

/**
 * Vyberie najvhodnejší dostupný jazyk. Pri chýbajúcej, chybnej alebo nezhodnej hlavičke vráti `fallback`.
 * Returns the best available language; falls back when the header is missing, malformed or matches nothing.
 */
export function negotiateLanguage(
  header: string | null | undefined,
  available: readonly Language[] = LANGUAGES,
  fallback: Language = DEFAULT_LANGUAGE,
): Language {
  const safeFallback = available.includes(fallback) ? fallback : (available[0] ?? fallback);
  if (typeof header !== 'string' || header === '') return safeFallback;
  for (const { tag } of parseAcceptLanguage(header)) {
    if (tag === '*') return safeFallback;
    const primary = tag.split('-', 1)[0];
    const match = available.find((language) => language === primary);
    if (match) return match;
  }
  return safeFallback;
}
