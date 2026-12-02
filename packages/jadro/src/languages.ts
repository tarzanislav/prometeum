// Jazyky rozhrania a výber jazyka podľa prehliadača (ADR-0008).
// UI languages and choosing one from the browser's Accept-Language header (RFC 9110, section 12.5.4).

/** Podporované jazyky; prvý je hlavný. / Supported languages; the first one is the primary language. */
export const LANGUAGES = Object.freeze(['sk', 'cs', 'en'] as const);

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

interface ParsedHeader {
  readonly preferences: Preference[];
  /** Jazyky výslovne odmietnuté cez q=0. / Languages explicitly refused with q=0. */
  readonly refused: ReadonlySet<string>;
}

function parseAcceptLanguage(header: string): ParsedHeader {
  const preferences: Preference[] = [];
  const refused = new Set<string>();
  const entries = header.slice(0, MAX_HEADER_LENGTH).split(',', MAX_ENTRIES);
  // Orezaná posledná položka by mohla zmeniť význam (napr. „en;q=0“ → „en“), preto ju zahodíme.
  if (header.length > MAX_HEADER_LENGTH) entries.pop();
  entries.forEach((entry, order) => {
    const [rawTag = '', ...params] = entry.split(';').map((part) => part.trim());
    if (!TAG.test(rawTag) || params.length > 1) return; // jediný povolený parameter je q
    const [param] = params;
    if (param !== undefined && !QUALITY.test(param)) return; // neznámy alebo chybný parameter → položku ignorujeme
    const quality = param === undefined ? 1 : Number(param.slice(2));
    const tag = rawTag.toLowerCase();
    if (quality > 0) preferences.push({ tag, quality, order });
    else refused.add(tag.split('-', 1)[0] ?? tag);
  });
  // Stabilné zoradenie: vyššia kvalita skôr, pri zhode poradie z hlavičky.
  preferences.sort((a, b) => b.quality - a.quality || a.order - b.order);
  return { preferences, refused };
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
  const { preferences, refused } = parseAcceptLanguage(header);
  for (const { tag } of preferences) {
    if (tag === '*') {
      // „*“ = hocijaký jazyk okrem odmietnutých; uprednostníme hlavný jazyk portálu.
      const acceptable = [safeFallback, ...available].find((language) => !refused.has(language));
      if (acceptable) return acceptable;
      continue;
    }
    const primary = tag.split('-', 1)[0];
    const match = available.find((language) => language === primary);
    if (match) return match;
  }
  return safeFallback;
}
