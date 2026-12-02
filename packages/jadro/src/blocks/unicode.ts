// Pravidlá pre Unicode na jednom mieste: zakázané znaky, dlhé rady kombinačných znakov a „neviditeľný“ text.
// Každý výraz je jedna trieda znakov alebo pevne ohraničené opakovanie – lineárny čas, bez ReDoS.
// Unicode rules in one place: forbidden characters, long combining-mark runs and invisible-only text.

/**
 * Najdlhší povolený rad kombinačných znakov (UAX #15, Stream-Safe Text Format). Dlhší rad by spravil
 * normalizáciu NFC kvadratickou (zoraďovanie znamienok), preto sa odmietne ešte pred ňou.
 * Longest allowed run of combining marks; longer runs make NFC quadratic, so they are rejected before it.
 */
export const MAX_COMBINING_RUN = 30;

// Riadiace znaky, znaky obrátenia smeru textu (Trojan Source), nečíselné kódy, oddeľovače riadkov U+2028/U+2029
// a znaky tag U+E0000–U+E007F (neviditeľný text, napr. skryté pokyny pre AI).
// Control and bidi characters, noncharacters, line/paragraph separators and Unicode tag characters.
export const FORBIDDEN_TEXT = /[\p{Cc}\p{Bidi_Control}\p{Noncharacter_Code_Point}\u2028\u2029\u{E0000}-\u{E007F}]/u;

// Pevne ohraničené opakovanie: pri každej pozícii najviac 31 krokov. / Bounded repetition: at most 31 steps per position.
const LONG_COMBINING_RUN = new RegExp(`\\p{M}{${MAX_COMBINING_RUN + 1}}`, 'u');

// Znaky „predvolene ignorované“ (U+200B, U+00AD, U+2060, U+3164, U+115F, výbery variantov…) a prázdny vzor
// Braillovho písma U+2800 – samy osebe nič nezobrazia. Zdieľajú ich obe pravidlá nižšie.
// Default-ignorable code points and the blank Braille pattern render as nothing; shared by both rules below.
const IGNORABLE = '\\p{Default_Ignorable_Code_Point}\\u2800';
// Biele znaky a neviditeľné znaky – text len z nich čitateľ nevidí. / Whitespace and invisible characters.
const INVISIBLE = new RegExp(`[\\s${IGNORABLE}]`, 'gu');

/**
 * Skrytý znak kdekoľvek v texte: formátovacie znaky \p{Cf} (mäkký rozdeľovník, U+200B–U+200F, U+2060, U+FEFF,
 * bidi, znaky tag…) a tie isté neviditeľné znaky ako v isInvisible(). Pre krátke názvy (napr. portálu), kde nemajú
 * čo hľadať – v bežnom texte blokov sú povolené (ZWJ v emoji, mäkký rozdeľovník).
 * A hidden character anywhere: format characters (Cf) and the invisible ones above. For short names such as a
 * portal name; block text still allows them (ZWJ in emoji, soft hyphen).
 */
export const HIDDEN_CHARACTER = new RegExp(`[\\p{Cf}${IGNORABLE}]`, 'u');

export function hasLongCombiningRun(value: string): boolean {
  return LONG_COMBINING_RUN.test(value);
}

/** Text, ktorý by čitateľ nevidel (prázdny alebo len neviditeľné znaky). / Text a reader would not see. */
export function isInvisible(value: string): boolean {
  return value.replace(INVISIBLE, '') === '';
}
