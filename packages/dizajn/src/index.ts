// Verejné rozhranie dizajnového systému. / Public API of the design system (ADR-0012).
export { cislo, formatujOklch, kontrast, maxSytost, naHex, naLinearneSrgb, naSrgb8, oklch, relativnyJas, vGamute } from './farby.ts';
export type { Oklch, Rgb } from './farby.ts';
export {
  AKCENTOVE_TOKENY, DVOJICE, FAREBNE_TOKENY, MIN_KONTRAST, MIN_KONTRAST_VYSOKY, PREDVOLENY_AKCENT, TEMY, TEMY_ID,
  TMAVE, VYSOKY_KONTRAST, prisposobTemy, skontrolujTemu, vytvorTemy,
} from './temy.ts';
export type { Akcent, Dvojica, DruhDvojice, FarebnyToken, Porusenie, Tema, TemaId, Temy, VysledokPrisposobenia } from './temy.ts';
export { MEDZERY, MIERKY, OKNO, PISMA, SKUPINY_TOKENOV, TYPOGRAFIA, plynulaVelkost, velkostKroku, zasobnikPisma } from './skala.ts';
export { PORADIE_VRSTIEV, SYSTEMOVE_FARBY, vytvorCss } from './css.ts';
// Téma šablóny ako dáta a farby povrchov. / Template theme as data and surface colours (ADR-0014).
export { MAX_KATEGORII, POLARITY, POVRCHY } from './povrchy.ts';
export type { FarbyPovrchov, Neutraly, Polarita, Povrch, PovrchyTemy, Uprava } from './povrchy.ts';
export {
  KODY_CHYB_TEMY, LIMITY_TEMY, RODINY_PISMA, SCHEMA_TEMY, VOLBY_TEMY, odvodPovrchy, parseTemaSablony,
} from './sablona.ts';
export type { ChybaTemy, KodChybyTemy, TemaSablony, VysledokTemy } from './sablona.ts';
export { LYCEUM } from './temy-sablon/lyceum.ts';
// CSS témy a portálu a vzhľad pre vykreslenie (ADR-0014, ADR-0016). / Theme stylesheet and rendering choices.
export { PORADIE_VRSTIEV_PORTALU, vytvorCssTemy, vzhladTemy } from './css-temy.ts';
export type { VzhladTemy } from './css-temy.ts';
// Spoločné súbory portálov (vygenerované). / Shared portal assets (generated).
export { ASSETS } from './assets.ts';
