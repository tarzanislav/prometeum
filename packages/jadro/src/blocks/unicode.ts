// Pravidlá pre Unicode na jednom mieste: zakázané znaky, dlhé rady kombinačných znakov a „neviditeľný“ text.
// Každý výraz je trieda znakov, pevne ohraničené opakovanie alebo pohľad na jeden susedný znak – lineárny čas.
// Spresnenie ADR-0011 (Strážca, M1-5): neviditeľné matematické operátory, výbery variantov mimo emoji a \p{Cf}
// pri kontrole prázdneho textu – zapísané v ADR-0015.
// Unicode rules in one place: forbidden characters, long combining-mark runs and invisible-only text.

/**
 * Najdlhší povolený rad kombinačných znakov (UAX #15, Stream-Safe Text Format). Dlhší rad by spravil
 * normalizáciu NFC kvadratickou (zoraďovanie znamienok), preto sa odmietne ešte pred ňou.
 * Longest allowed run of combining marks; longer runs make NFC quadratic, so they are rejected before it.
 */
export const MAX_COMBINING_RUN = 30;

// Riadiace znaky, znaky obrátenia smeru textu (Trojan Source), nečíselné kódy, oddeľovače riadkov U+2028/U+2029
// a neviditeľné znaky, ktoré by uniesli skrytý text (napr. pokyny pre AI): neviditeľné operátory a zastarané
// formátovacie znaky U+2061–U+206F, nepriradené U+FFF0–U+FFF8, formátovacie znaky notového zápisu U+1D173–U+1D17A
// a tesnopisu U+1BCA0–U+1BCA3 a celý rozsah U+E0000–U+E0FFF (znaky tag, VS17–256 a nepriradené „predvolene
// ignorované“ znaky – 12 bitov na znak). Jedna trieda znakov – lineárny čas.
// Control, bidi, noncharacters, separators and invisible characters able to carry hidden text.
const FORBIDDEN_CHARACTERS =
  '\\p{Cc}\\p{Bidi_Control}\\p{Noncharacter_Code_Point}\\u2028\\u2029\\u2061-\\u206F\\uFFF0-\\uFFF8\\u{1D173}-\\u{1D17A}\\u{1BCA0}-\\u{1BCA3}\\u{E0000}-\\u{E0FFF}';

// Výber variantu je povolený len ako jeden U+FE0E/U+FE0F hneď po piktograme (srdce U+2764 U+FE0F, © U+00A9 U+FE0F)
// alebo U+FE0F v klávesovej čiapočke (číslica, # či * + U+FE0F + U+20E3). Ostatné (U+FE00–U+FE0D, VS17–256
// U+E0100–U+E01EF, mongolské, druhý za sebou) by uniesli skryté bajty.
// A variation selector only as one FE0E/FE0F right after a pictograph, or FE0F in a keycap sequence.
const ALLOWED_SELECTOR = '(?<=\\p{Extended_Pictographic})[\\uFE0E\\uFE0F]|(?<=[#*0-9])\\uFE0F(?=\\u20E3)';

/** Zakázaný znak alebo výber variantu mimo emoji. / A forbidden character or a stray variation selector. */
export const FORBIDDEN_TEXT = new RegExp(`[${FORBIDDEN_CHARACTERS}]|(?!${ALLOWED_SELECTOR})\\p{Variation_Selector}`, 'u');

// Pevne ohraničené opakovanie: pri každej pozícii najviac 31 krokov. / Bounded repetition: at most 31 steps per position.
const LONG_COMBINING_RUN = new RegExp(`\\p{M}{${MAX_COMBINING_RUN + 1}}`, 'u');

// Znaky „predvolene ignorované“ (U+200B, U+00AD, U+2060, U+3164, U+115F, výbery variantov…) a prázdny vzor
// Braillovho písma U+2800 – samy osebe nič nezobrazia. Zdieľajú ich obe pravidlá nižšie.
// Default-ignorable code points and the blank Braille pattern render as nothing; shared by both rules below.
const IGNORABLE = '\\p{Default_Ignorable_Code_Point}\\u2800';
// Biele, formátovacie (\p{Cf}) a neviditeľné znaky – text len z nich čitateľ nevidí. Pri kontrole prázdneho textu sa
// nepočítajú; v texte samotnom ostávajú povolené (mäkký rozdeľovník, ZWJ). / Whitespace, format and invisible characters.
const INVISIBLE = new RegExp(`[\\s\\p{Cf}${IGNORABLE}]`, 'gu');

/**
 * Skrytý znak kdekoľvek v texte: formátovacie znaky \p{Cf} (mäkký rozdeľovník, U+200B–U+200F, U+2060, U+FEFF,
 * bidi, znaky tag…) a tie isté neviditeľné znaky ako v isInvisible(). Pre krátke názvy (napr. portálu), kde nemajú
 * čo hľadať – v bežnom texte blokov sú povolené (ZWJ v emoji, mäkký rozdeľovník).
 * A hidden character anywhere: format characters (Cf) and the invisible ones above. For short names such as a
 * portal name; block text still allows them (ZWJ in emoji, soft hyphen).
 */
export const HIDDEN_CHARACTER = new RegExp(`[\\p{Cf}${IGNORABLE}]`, 'u');

// ZWJ v sekvencii emoji (žena U+1F469 ZWJ dievča U+1F467, dúhová vlajka U+1F3F3 U+FE0F ZWJ U+1F308): pred ním
// piktogram, odtieň pleti alebo U+FE0F, za ním piktogram.
// A zero-width joiner inside an emoji sequence.
const EMOJI_JOINER = '(?<=[\\p{Extended_Pictographic}\\p{Emoji_Modifier}\\uFE0F])\\u200D(?=\\p{Extended_Pictographic})';

/**
 * Skrytý znak v krátkom texte (nadpis, štítok, alt, názov webu…): ako HIDDEN_CHARACTER, ale ZWJ v emoji a povolený
 * výber variantu (FORBIDDEN_TEXT ho už preveril) sú v poriadku. Mäkký rozdeľovník, U+200B či U+2060 nie.
 * A hidden character in a short text: like HIDDEN_CHARACTER, except a ZWJ inside emoji and an allowed selector.
 */
export const HIDDEN_IN_SHORT_TEXT = new RegExp(`(?!${EMOJI_JOINER})(?!\\p{Variation_Selector})[\\p{Cf}${IGNORABLE}]`, 'u');

/**
 * Skrytý znak v dlhom texte „Dnes“ (popis, rada, anekdota, pôvod mena…; ADR-0019, N7): texty z AI a Wikidata
 * nesmú niesť skrytý kanál. Ako v krátkom texte, len mäkký rozdeľovník U+00AD ostáva povolený.
 * A hidden character in a long daily text: like in a short text, except that the soft hyphen stays allowed.
 */
export const HIDDEN_IN_LONG_TEXT = new RegExp(`(?!${EMOJI_JOINER})(?!\\p{Variation_Selector})(?!\\u00AD)[\\p{Cf}${IGNORABLE}]`, 'u');

export function hasLongCombiningRun(value: string): boolean {
  return LONG_COMBINING_RUN.test(value);
}

/** Text, ktorý by čitateľ nevidel (prázdny alebo len neviditeľné znaky). / Text a reader would not see. */
export function isInvisible(value: string): boolean {
  return value.replace(INVISIBLE, '') === '';
}
