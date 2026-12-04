// Písma, plynulá typografická škála, rozostupy, zaoblenia a pohyb (ADR-0012).
// Fonts, fluid type scale, spacing, radii and motion. Sizes are in rem, so they follow the reader's
// browser settings and the projector scale (`data-mierka`).
import { cislo } from './farby.ts';
import { nemenne } from './zaznam.ts';

/** Plynulé veľkosti rastú medzi šírkou okna 360 px (mobil) a 1440 px (PC). */
export const OKNO = nemenne({ min: 360, max: 1440 } as const);
const PX_NA_REM = 16;

const rem = (px: number): string => `${cislo(px / PX_NA_REM)}rem`;

/**
 * `clamp()` s lineárnym rastom medzi `minPx` (úzke okno) a `maxPx` (široké okno).
 * Fluid size: grows linearly with the viewport width between the two bounds.
 */
export function plynulaVelkost(minPx: number, maxPx: number): string {
  if (minPx === maxPx) return rem(minPx);
  const sklon = (maxPx - minPx) / (OKNO.max - OKNO.min);
  const posun = minPx - sklon * OKNO.min;
  const stred = `${rem(Math.abs(posun))} ${sklon < 0 ? '-' : '+'} ${cislo(Math.abs(sklon) * 100)}vw`;
  return `clamp(${rem(Math.min(minPx, maxPx))}, ${posun < 0 ? `-${stred}` : stred}, ${rem(Math.max(minPx, maxPx))})`;
}

/**
 * Typografická škála: základ 17 px na mobile a 20 px na PC, pomer 1,2 (malá tercia) → 1,25 (veľká tercia).
 * Najväčší krok sa medzi oknami zväčší najviac 2,5-krát, takže 200 % lupa stále funguje (WCAG 1.4.4).
 */
export const TYPOGRAFIA = nemenne({ zaklad: [17, 20], pomer: [1.2, 1.25], kroky: [-1, 0, 1, 2, 3, 4, 5, 6] } as const);

export function velkostKroku(krok: number): readonly [number, number] {
  const [zakladMin, zakladMax] = TYPOGRAFIA.zaklad;
  const [pomerMin, pomerMax] = TYPOGRAFIA.pomer;
  return [zakladMin * pomerMin ** krok, zakladMax * pomerMax ** krok];
}

const nazovKroku = (krok: number): string => `typo-${krok < 0 ? `m${-krok}` : krok}`;

/** Násobky základu pre rozostupy `--medzera-1` až `--medzera-9`. / Spacing multipliers. */
export const MEDZERY = nemenne([0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6] as const);

// Generické rodiny sa nepíšu v úvodzovkách. / Generic families stay unquoted.
const GENERICKE = new Set(['serif', 'sans-serif', 'monospace', 'system-ui', 'ui-monospace', 'ui-serif', 'ui-sans-serif']);

/**
 * Zásobníky písiem: vlastné písmo (site/assets, ADR-0014: kniha = Literata, rozhranie = Atkinson Hyperlegible Next,
 * kod = Atkinson Hyperlegible Mono), hneď za ním metricky prispôsobené záložné písmo (`size-adjust`, pisma.ts),
 * potom systémové písma. / Font stacks: own font, its metric-adjusted fallback, then system fonts.
 */
export const PISMA = nemenne({
  rozhranie: ['Atkinson Hyperlegible Next', 'Atkinson zaloha', 'system-ui', 'Segoe UI', 'Roboto', 'Noto Sans', 'Helvetica Neue', 'Arial', 'sans-serif'],
  kniha: ['Literata', 'Literata zaloha', 'Iowan Old Style', 'Palatino Linotype', 'Palatino', 'Book Antiqua', 'URW Palladio L', 'P052', 'Georgia', 'serif'],
  kod: ['Atkinson Hyperlegible Mono', 'Atkinson Mono zaloha', 'ui-monospace', 'Cascadia Mono', 'Segoe UI Mono', 'Liberation Mono', 'Menlo', 'Consolas', 'monospace'],
} as const);

export function zasobnikPisma(rodiny: readonly string[]): string {
  return rodiny
    .map((rodina) => {
      if (!/^[A-Za-z0-9][A-Za-z0-9 -]*$/.test(rodina)) throw new RangeError(`Neplatný názov písma: ${rodina}`);
      return GENERICKE.has(rodina) ? rodina : `"${rodina}"`;
    })
    .join(', ');
}

/** Mierka koreňa (`data-mierka` na `<html>`): väčšie písmo aj rozostupy, napr. pre projektor. */
export const MIERKY = nemenne({ velka: '125%', projektor: '150%' } as const);

/** Trvanie pohybu pri `prefers-reduced-motion: reduce` (nie 0, aby udalosti `transitionend` prišli). */
export const POHYB_ZNIZENY = '0.01ms';
export const POHYB = nemenne({ rychly: '120ms', stredny: '200ms', pomaly: '350ms' } as const);

export type Token = readonly [nazov: string, hodnota: string];
export interface SkupinaTokenov {
  readonly nazov: string;
  readonly tokeny: readonly Token[];
}

/** Tokeny nezávislé od témy, v poradí zápisu do CSS. / Theme-independent tokens, in output order. */
export const SKUPINY_TOKENOV: readonly SkupinaTokenov[] = nemenne([
  {
    nazov: 'Písma / Fonts',
    tokeny: [
      ['pismo-rozhranie', zasobnikPisma(PISMA.rozhranie)],
      ['pismo-kniha', zasobnikPisma(PISMA.kniha)],
      ['pismo-kod', zasobnikPisma(PISMA.kod)],
    ],
  },
  {
    nazov: 'Typografia / Type scale',
    tokeny: [
      ['mierka-korena', '100%'],
      ...TYPOGRAFIA.kroky.map((krok): Token => [nazovKroku(krok), plynulaVelkost(...velkostKroku(krok))]),
      ['riadkovanie-text', '1.6'],
      ['riadkovanie-tesne', '1.35'],
      ['riadkovanie-nadpis', '1.15'],
      ['miera', '66ch'],
    ],
  },
  {
    nazov: 'Rozostupy / Spacing',
    tokeny: MEDZERY.map((nasobok, i): Token => {
      const [min, max] = TYPOGRAFIA.zaklad;
      return [`medzera-${i + 1}`, plynulaVelkost(min * nasobok, max * nasobok)];
    }),
  },
  {
    nazov: 'Zaoblenia, okraje a zameranie / Radii, borders and focus',
    tokeny: [
      ['zaoblenie-1', '0.25rem'],
      ['zaoblenie-2', '0.5rem'],
      ['zaoblenie-3', '1rem'],
      ['zaoblenie-plne', '999rem'],
      ['okraj-hrubka', '0.0625rem'],
      ['zameranie-hrubka', '0.1875rem'],
      ['zameranie-odsadenie', '0.125rem'],
    ],
  },
  {
    nazov: 'Pohyb / Motion',
    tokeny: [
      ['pohyb-rychly', POHYB.rychly],
      ['pohyb-stredny', POHYB.stredny],
      ['pohyb-pomaly', POHYB.pomaly],
      ['krivka-standard', 'cubic-bezier(0.2, 0, 0, 1)'],
      ['krivka-vystup', 'cubic-bezier(0.3, 0, 0.8, 0.15)'],
    ],
  },
]);
