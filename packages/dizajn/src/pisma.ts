// Písma portálu (ADR-0012, ADR-0014): vlastné súbory woff2 v site/assets/ (OFL, podmnožiny – postup a SHA-256
// v packages/dizajn/pisma/PISMA.md), `font-display: swap` a záložné systémové písma upravené `size-adjust` a prepísanými
// metrikami, aby sa text pri načítaní písma neposúval (CLS). Metriky sú vypočítané z písiem (pisma/PISMA.md).
// Portal fonts: own woff2 files, swap, and metric-adjusted local fallbacks so text does not jump while loading.
import { nemenne } from './zaznam.ts';

/** Znaky podmnožín (latinka sk, cs, hu, pl, de + interpunkcia a šípky). / The subset's Unicode ranges. */
export const ROZSAH_PISIEM = 'U+0020-007E, U+00A0-017F, U+2010-2027, U+2030-203A, U+20AC, U+2122, U+2190-2193, U+2212';

export interface ReznePisma {
  /** meno súboru bez hashu, napr. `literata` / file stem */
  readonly subor: string;
  readonly rodina: string;
  readonly styl: 'normal' | 'italic';
  /** rozsah variabilnej osi wght / variable weight range */
  readonly hrubka: string;
}

/** Súbory písiem (poradie = poradie @font-face). / The font files. */
export const SUBORY_PISIEM: readonly ReznePisma[] = nemenne([
  { subor: 'atkinson-next', rodina: 'Atkinson Hyperlegible Next', styl: 'normal', hrubka: '400 800' },
  { subor: 'atkinson-next-kurziva', rodina: 'Atkinson Hyperlegible Next', styl: 'italic', hrubka: '400 700' },
  { subor: 'literata', rodina: 'Literata', styl: 'normal', hrubka: '400 800' },
  { subor: 'literata-kurziva', rodina: 'Literata', styl: 'italic', hrubka: '400 700' },
  { subor: 'atkinson-mono', rodina: 'Atkinson Hyperlegible Mono', styl: 'normal', hrubka: '400 700' },
]);

/** Písma, ktoré stránka prednačíta (text nad zlomom). / Fonts preloaded by every page. */
export const PREDNACITAT = nemenne(['atkinson-next', 'literata'] as const);

export interface ZaloznePismo {
  readonly rodina: string;
  readonly styl: 'normal' | 'italic';
  /** lokálne písma s rovnakými metrikami (Arial = Liberation Sans…) / metric-compatible local fonts */
  readonly lokalne: readonly string[];
  readonly sizeAdjust: number;
  readonly ascent: number;
  readonly descent: number;
}

/**
 * Záložné písma: šírka podľa priemeru slovenskej vzorky (pisma/PISMA.md), výška podľa metrík písma.
 * Fallback faces: width from a Slovak sample, vertical metrics from the font.
 */
export const ZALOZNE_PISMA: readonly ZaloznePismo[] = nemenne([
  { rodina: 'Atkinson zaloha', styl: 'normal', lokalne: ['Arial', 'Liberation Sans', 'Helvetica'], sizeAdjust: 98.64, ascent: 99.75, descent: 32.03 },
  { rodina: 'Atkinson zaloha', styl: 'italic', lokalne: ['Arial Italic', 'Liberation Sans Italic', 'Helvetica Oblique'], sizeAdjust: 98.66, ascent: 99.74, descent: 32.03 },
  { rodina: 'Literata zaloha', styl: 'normal', lokalne: ['Times New Roman', 'Liberation Serif', 'Times'], sizeAdjust: 117.76, ascent: 99.95, descent: 26.16 },
  { rodina: 'Literata zaloha', styl: 'italic', lokalne: ['Times New Roman Italic', 'Liberation Serif Italic', 'Times Italic'], sizeAdjust: 112.13, ascent: 104.97, descent: 27.47 },
  { rodina: 'Atkinson Mono zaloha', styl: 'normal', lokalne: ['Courier New', 'Liberation Mono', 'Courier'], sizeAdjust: 105.32, ascent: 93.43, descent: 30 },
]);

/**
 * CSS s @font-face pre súbory písiem s hashom v mene (`cesty`: subor → `/assets/meno.<hash>.woff2`).
 * Builds the @font-face rules; `cesty` maps file stems to their hashed asset paths.
 */
export function vytvorCssPisiem(cesty: Readonly<Record<string, string>>): string {
  // @font-face stojí mimo vrstiev (vrstvy ho neovplyvňujú). / Font faces live outside cascade layers.
  const riadky = ['/* Písma portálu (ADR-0012): vlastné súbory woff2 (OFL), záložné písma so size-adjust. */'];
  for (const pismo of SUBORY_PISIEM) {
    const cesta = cesty[pismo.subor];
    if (cesta === undefined || !/^\/assets\/[a-z0-9-]+\.[0-9a-f]{16}\.woff2$/.test(cesta)) throw new RangeError(`Chýba súbor písma ${pismo.subor}`);
    riadky.push(
      '@font-face {',
      `  font-family: "${pismo.rodina}";`,
      `  src: url("${cesta}") format("woff2");`,
      `  font-style: ${pismo.styl};`,
      `  font-weight: ${pismo.hrubka};`,
      '  font-display: swap;',
      `  unicode-range: ${ROZSAH_PISIEM};`,
      '}',
    );
  }
  for (const pismo of ZALOZNE_PISMA) {
    riadky.push(
      '@font-face {',
      `  font-family: "${pismo.rodina}";`,
      `  src: ${pismo.lokalne.map((meno) => `local("${meno}")`).join(', ')};`,
      `  font-style: ${pismo.styl};`,
      `  size-adjust: ${pismo.sizeAdjust}%;`,
      `  ascent-override: ${pismo.ascent}%;`,
      `  descent-override: ${pismo.descent}%;`,
      '  line-gap-override: 0%;',
      '}',
    );
  }
  riadky.push('');
  return riadky.join('\n');
}
