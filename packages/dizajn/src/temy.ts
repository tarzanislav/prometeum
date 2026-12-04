// Farebné témy „Prometeov oheň“ a ich kontrola kontrastu (WCAG 2.2, ADR-0012).
// Colour themes: warm ash neutrals, an ember accent derived from one hue, fixed status colours.
import { kontrast, maxSytost, oklch, vGamute, type Oklch } from './farby.ts';
import { nemenne, zaznam } from './zaznam.ts';

/** Sémantické farebné tokeny; v CSS ako `--farba-<názov>`. / Semantic colour tokens. */
export const FAREBNE_TOKENY = nemenne([
  'pozadie', // pozadie stránky / page background
  'plocha', // vyvýšená plocha (karta) / raised surface
  'plocha-tlmena', // zapustená plocha (kód, tabuľka) / sunken surface
  'text',
  'text-tlmeny', // vedľajší text (popisy, údaje) / secondary text
  'okraj', // dekoratívne čiary – bez požiadavky na kontrast / decorative lines
  'okraj-ovladac', // hranica ovládacieho prvku (pole, tlačidlo) / control boundary
  'akcent', // výplň hlavného tlačidla, veľký text / accent fill, large text
  'akcent-na', // text na akcente / text on the accent
  'akcent-plocha', // jemný podklad v odtieni akcentu / subtle accent tint
  'odkaz',
  'zameranie', // obrys zamerania klávesnicou / keyboard focus ring
  'zvyraznenie', // <mark> – jantár / amber highlight
  'vyber', // ::selection
  'uspech',
  'uspech-plocha',
  'varovanie',
  'varovanie-plocha',
  'chyba',
  'chyba-plocha',
] as const);

export type FarebnyToken = (typeof FAREBNE_TOKENY)[number];
export type Tema = Readonly<Record<FarebnyToken, Oklch>>;

/** Témy; hodnota atribútu `data-tema` na `<html>`. / Theme ids, used as `data-tema` values. */
export const TEMY_ID = nemenne(['svetla', 'tmava', 'kontrast', 'kontrast-tmava'] as const);
export type TemaId = (typeof TEMY_ID)[number];
export type Temy = Readonly<Record<TemaId, Tema>>;

// Súkromné nemenné zoznamy; množiny nižšie sa nedajú zmraziť, preto ich kontroly nečítajú.
// Private frozen lists; the exported sets cannot be frozen, so no check reads them.
const TMAVE_ID: readonly TemaId[] = nemenne(['tmava', 'kontrast-tmava']);
const VYSOKY_KONTRAST_ID: readonly TemaId[] = nemenne(['kontrast', 'kontrast-tmava']);

/** Je téma tmavá (pre `color-scheme`)? / Is the theme dark? */
export const jeTmava = (id: TemaId): boolean => TMAVE_ID.includes(id);
/** Má téma vysoký kontrast (prísnejšie hranice)? / Is it a high-contrast theme? */
export const jeVysokyKontrast = (id: TemaId): boolean => VYSOKY_KONTRAST_ID.includes(id);

/** Tmavé témy a témy s vysokým kontrastom – len pre kompatibilitu; kód používa `jeTmava` a `jeVysokyKontrast`. */
export const TMAVE: ReadonlySet<TemaId> = new Set(TMAVE_ID);
export const VYSOKY_KONTRAST: ReadonlySet<TemaId> = new Set(VYSOKY_KONTRAST_ID);

/** Tokeny odvodené z odtieňa akcentu (jediné, ktoré si portál mení). / Tokens derived from the accent hue. */
export const AKCENTOVE_TOKENY = nemenne(['akcent', 'akcent-plocha', 'vyber', 'odkaz'] as const);
type AkcentovyToken = (typeof AKCENTOVE_TOKENY)[number];
export type ZakladTemy = Readonly<Record<Exclude<FarebnyToken, AkcentovyToken>, Oklch>>;

/** Rola akcentu v téme: pevná svetlosť (%) a podiel požadovanej sýtosti. / Fixed lightness, chroma share. */
export type RolyAkcentu = Readonly<Record<AkcentovyToken, readonly [svetlost: number, podiel: number]>>;

/** Akcent portálu: odtieň 0–360° a sýtosť 0–0,37. / A portal's accent: hue and chroma. */
export interface Akcent {
  readonly odtien: number;
  readonly sytost: number;
}

/** Žeravá oranžová – predvolený akcent Promethea. / Default ember accent. */
export const PREDVOLENY_AKCENT: Akcent = nemenne({ odtien: 42, sytost: 0.17 });

// Neutrálne farby sú teplá popolavá šedá (odtieň 50–75), stavové farby majú pevný odtieň,
// zameranie je „modré jadro plameňa“ – v teplej palete je najlepšie viditeľné.
// Neutrals are warm ash; status hues are fixed; focus is the blue core of the flame.
export const ZAKLAD: Readonly<Record<TemaId, ZakladTemy>> = nemenne({
  svetla: {
    pozadie: oklch(97.5, 0.008, 75),
    plocha: oklch(99.5, 0.004, 75),
    'plocha-tlmena': oklch(94.5, 0.012, 70),
    text: oklch(25, 0.02, 50),
    'text-tlmeny': oklch(44, 0.03, 55),
    okraj: oklch(88, 0.02, 70),
    'okraj-ovladac': oklch(56, 0.02, 60),
    'akcent-na': oklch(99, 0.005, 75),
    zameranie: oklch(45, 0.18, 262),
    zvyraznenie: oklch(90, 0.1, 85),
    uspech: oklch(45, 0.12, 150),
    'uspech-plocha': oklch(95, 0.035, 150),
    varovanie: oklch(48, 0.1, 70),
    'varovanie-plocha': oklch(95, 0.035, 75),
    chyba: oklch(48, 0.18, 27),
    'chyba-plocha': oklch(95, 0.022, 27),
  },
  tmava: {
    pozadie: oklch(19, 0.012, 50),
    plocha: oklch(23, 0.014, 50),
    'plocha-tlmena': oklch(16, 0.01, 50),
    text: oklch(94, 0.012, 75),
    'text-tlmeny': oklch(78, 0.022, 70),
    okraj: oklch(34, 0.02, 50),
    'okraj-ovladac': oklch(58, 0.02, 60),
    'akcent-na': oklch(18, 0.02, 45),
    zameranie: oklch(80, 0.1, 250),
    zvyraznenie: oklch(45, 0.08, 75),
    uspech: oklch(78, 0.13, 150),
    'uspech-plocha': oklch(28, 0.04, 150),
    varovanie: oklch(82, 0.13, 80),
    'varovanie-plocha': oklch(28, 0.04, 75),
    chyba: oklch(75, 0.14, 25),
    'chyba-plocha': oklch(28, 0.04, 25),
  },
  kontrast: {
    pozadie: oklch(100, 0, 0),
    plocha: oklch(100, 0, 0),
    'plocha-tlmena': oklch(96, 0.008, 75),
    text: oklch(15, 0.015, 50),
    'text-tlmeny': oklch(30, 0.02, 55),
    okraj: oklch(30, 0.02, 55),
    'okraj-ovladac': oklch(15, 0.015, 50),
    'akcent-na': oklch(100, 0, 0),
    zameranie: oklch(36, 0.16, 262),
    zvyraznenie: oklch(90, 0.12, 90),
    uspech: oklch(36, 0.09, 150),
    'uspech-plocha': oklch(96, 0.025, 150),
    varovanie: oklch(38, 0.08, 65),
    'varovanie-plocha': oklch(96, 0.025, 75),
    chyba: oklch(38, 0.15, 27),
    'chyba-plocha': oklch(96, 0.018, 27),
  },
  'kontrast-tmava': {
    pozadie: oklch(0, 0, 0),
    plocha: oklch(15, 0.012, 50),
    'plocha-tlmena': oklch(10, 0.008, 50),
    text: oklch(100, 0, 0),
    'text-tlmeny': oklch(88, 0.02, 70),
    okraj: oklch(80, 0.02, 70),
    'okraj-ovladac': oklch(95, 0.01, 75),
    'akcent-na': oklch(14, 0.02, 45),
    zameranie: oklch(86, 0.07, 250),
    zvyraznenie: oklch(40, 0.08, 85),
    uspech: oklch(84, 0.13, 150),
    'uspech-plocha': oklch(18, 0.03, 150),
    varovanie: oklch(88, 0.12, 85),
    'varovanie-plocha': oklch(18, 0.03, 75),
    chyba: oklch(80, 0.11, 25),
    'chyba-plocha': oklch(18, 0.03, 25),
  },
});

export const ROLY: Readonly<Record<TemaId, RolyAkcentu>> = nemenne({
  svetla: { akcent: [52, 1], 'akcent-plocha': [94, 0.2], vyber: [87, 0.35], odkaz: [46, 0.9] },
  tmava: { akcent: [70, 1], 'akcent-plocha': [30, 0.25], vyber: [40, 0.4], odkaz: [80, 0.7] },
  kontrast: { akcent: [40, 0.9], 'akcent-plocha': [94, 0.18], vyber: [85, 0.4], odkaz: [36, 0.85] },
  'kontrast-tmava': { akcent: [78, 0.9], 'akcent-plocha': [24, 0.3], vyber: [38, 0.45], odkaz: [86, 0.6] },
});

/** Druh dvojice a jej minimálny kontrast (WCAG 2.2: 1.4.3, 1.4.11; vysoký kontrast podľa 1.4.6). */
export type DruhDvojice = 'text' | 'velky-text' | 'ui';
export const MIN_KONTRAST: Readonly<Record<DruhDvojice, number>> = nemenne({ text: 4.5, 'velky-text': 3, ui: 3 });
export const MIN_KONTRAST_VYSOKY = 7;

interface SkupinaDvojic {
  readonly druh: DruhDvojice;
  readonly popredie: readonly FarebnyToken[];
  readonly pozadie: readonly FarebnyToken[];
}

const PLOCHY = ['pozadie', 'plocha', 'plocha-tlmena'] as const;
const STAVOVE_PLOCHY = ['uspech-plocha', 'varovanie-plocha', 'chyba-plocha'] as const;

const SKUPINY: readonly SkupinaDvojic[] = [
  { druh: 'text', popredie: ['text', 'text-tlmeny', 'odkaz', 'uspech', 'varovanie', 'chyba'], pozadie: PLOCHY },
  { druh: 'text', popredie: ['text', 'text-tlmeny', 'odkaz'], pozadie: ['akcent-plocha', ...STAVOVE_PLOCHY] },
  { druh: 'text', popredie: ['text'], pozadie: ['zvyraznenie', 'vyber'] },
  { druh: 'text', popredie: ['akcent-na'], pozadie: ['akcent'] },
  { druh: 'text', popredie: ['uspech'], pozadie: ['uspech-plocha'] },
  { druh: 'text', popredie: ['varovanie'], pozadie: ['varovanie-plocha'] },
  { druh: 'text', popredie: ['chyba'], pozadie: ['chyba-plocha'] },
  { druh: 'velky-text', popredie: ['akcent'], pozadie: PLOCHY },
  { druh: 'ui', popredie: ['akcent', 'okraj-ovladac'], pozadie: PLOCHY },
  { druh: 'ui', popredie: ['zameranie'], pozadie: [...PLOCHY, 'akcent-plocha', ...STAVOVE_PLOCHY] },
];

export interface Dvojica {
  readonly druh: DruhDvojice;
  readonly popredie: FarebnyToken;
  readonly pozadie: FarebnyToken;
}

/** Všetky dvojice, ktorých kontrast sa overuje v každej téme. / Every pair checked in every theme. */
export const DVOJICE: readonly Dvojica[] = nemenne(SKUPINY.flatMap(({ druh, popredie, pozadie }) =>
  popredie.flatMap((p) => pozadie.map((z) => ({ druh, popredie: p, pozadie: z }))),
));

export interface Porusenie extends Dvojica {
  readonly kontrast: number;
  readonly minimum: number;
}

/** Zoznam porušení kontrastu (prázdny = téma je v poriadku). / Contrast violations of a theme. */
export function skontrolujTemu(tema: Tema, vysokyKontrast: boolean): Porusenie[] {
  const porusenia: Porusenie[] = [];
  for (const dvojica of DVOJICE) {
    const minimum = vysokyKontrast ? MIN_KONTRAST_VYSOKY : MIN_KONTRAST[dvojica.druh];
    const pomer = kontrast(tema[dvojica.popredie], tema[dvojica.pozadie]);
    if (pomer < minimum) porusenia.push({ ...dvojica, kontrast: pomer, minimum });
  }
  return porusenia;
}

/** Téma so základom a akcentovými tokenmi z odtieňa a sýtosti (bez kontroly). / Theme from base and accent, unchecked. */
export function odvodTemu(zaklad: ZakladTemy, roly: RolyAkcentu, { odtien, sytost }: Akcent): Tema {
  const farba = ([svetlost, podiel]: readonly [number, number]): Oklch => {
    const c = Math.min(Math.round(sytost * podiel * 1000) / 1000, maxSytost(svetlost / 100, odtien));
    return oklch(svetlost, c, odtien);
  };
  return zaznam({
    ...zaklad,
    akcent: farba(roly.akcent),
    'akcent-plocha': farba(roly['akcent-plocha']),
    vyber: farba(roly.vyber),
    odkaz: farba(roly.odkaz),
  });
}

function temaVyhovuje(tema: Tema, id: TemaId): boolean {
  return Object.values(tema).every(vGamute) && skontrolujTemu(tema, jeVysokyKontrast(id)).length === 0;
}

/**
 * Odvodí všetky témy z akcentu. Ak by niektorá dvojica nesplnila kontrast, sýtosť akcentu sa v téme
 * postupne znižuje až po sivú; ak nevyhovie ani tá, vráti `null` (bezpečný stav – použije sa predvolené).
 * Derives every theme from an accent, lowering chroma until all pairs pass; `null` if even grey fails.
 */
export function vytvorTemy(
  akcent: Akcent,
  zaklad: Readonly<Record<TemaId, ZakladTemy>> = ZAKLAD,
  roly: Readonly<Record<TemaId, RolyAkcentu>> = ROLY,
): Temy | null {
  const temy: Partial<Record<TemaId, Tema>> = {};
  for (const id of TEMY_ID) {
    for (let krok = 10; krok >= 0; krok--) {
      const tema = odvodTemu(zaklad[id], roly[id], { odtien: akcent.odtien, sytost: (akcent.sytost * krok) / 10 });
      if (temaVyhovuje(tema, id)) {
        temy[id] = tema;
        break;
      }
    }
    if (!temy[id]) return null;
  }
  return zaznam(temy as Record<TemaId, Tema>);
}

function predvoleneTemy(): Temy {
  const temy = vytvorTemy(PREDVOLENY_AKCENT);
  if (!temy) throw new Error('Predvolené témy nesplnili kontrast');
  return temy;
}

/** Predvolené témy Promethea. / Default Prometeum themes. */
export const TEMY: Temy = predvoleneTemy();

export type VysledokPrisposobenia =
  | { readonly ok: true; readonly temy: Temy }
  | { readonly ok: false; readonly chyba: 'neplatny-vstup' | 'nedostatocny-kontrast' };

/**
 * Prispôsobenie portálu: prijme len čísla (nikdy CSS ani text), overí ich a vráti témy.
 * Portal customisation: accepts numbers only (never CSS), validates them and returns checked themes.
 */
export function prisposobTemy(vstup: unknown): VysledokPrisposobenia {
  const akcent = overAkcent(vstup);
  if (!akcent) return { ok: false, chyba: 'neplatny-vstup' };
  const temy = vytvorTemy(akcent);
  return temy ? { ok: true, temy } : { ok: false, chyba: 'nedostatocny-kontrast' };
}

/**
 * Overí akcent portálu (len čísla v rozsahu) a zaokrúhli ho na presnosť zápisu v CSS; inak `null`.
 * Validates a portal accent (numbers in range only) and rounds it to CSS precision; `null` otherwise.
 */
export function overAkcent(vstup: unknown): Akcent | null {
  if (typeof vstup !== 'object' || vstup === null) return null;
  // Len vlastné polia: znečistený Object.prototype nesmie dodať sýtosť. / Own fields only (prototype pollution).
  const pole = (kluc: string): unknown => (Object.hasOwn(vstup, kluc) ? (vstup as Record<string, unknown>)[kluc] : undefined);
  const odtien = pole('odtien');
  const zadana = pole('sytost');
  const sytost = zadana === undefined ? PREDVOLENY_AKCENT.sytost : zadana;
  if (typeof odtien !== 'number' || !Number.isFinite(odtien) || odtien < 0 || odtien >= 360) return null;
  if (typeof sytost !== 'number' || !Number.isFinite(sytost) || sytost < 0 || sytost > 0.37) return null;
  // Zaokrúhlenie na presnosť zápisu v CSS, aby sa kontrolovala presne tá farba, ktorá sa zapíše.
  return { odtien: Math.round(odtien * 100) % 36000 / 100, sytost: Math.round(sytost * 1000) / 1000 };
}
