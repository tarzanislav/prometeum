// Generátor súboru css/tokeny.css z tokenov v TypeScripte. Čistá funkcia bez Node.js a DOM.
// Turns the TypeScript tokens into CSS. Every value is produced by our own formatters from numbers or
// constants, so no outside text can ever reach the stylesheet (portal input is numbers only).
import { formatujOklch, naHex, type Oklch } from './farby.ts';
import { MIERKY, POHYB, POHYB_ZNIZENY, SKUPINY_TOKENOV } from './skala.ts';
import { FAREBNE_TOKENY, TEMY, jeTmava, type FarebnyToken, type TemaId, type Temy } from './temy.ts';
import { nemenne } from './zaznam.ts';

/** Poradie vrstiev; rovnaký riadok je na začiatku tokeny.css aj zaklad.css. / Cascade layer order. */
export const PORADIE_VRSTIEV = '@layer tokeny, zaklad, rozlozenie, komponenty, pomocky;';

/** Režim nútených farieb (Windows – kontrastné motívy): tokeny prevezmú systémové farby. */
export const SYSTEMOVE_FARBY: Readonly<Record<FarebnyToken, string>> = nemenne({
  pozadie: 'Canvas',
  plocha: 'Canvas',
  'plocha-tlmena': 'Canvas',
  text: 'CanvasText',
  'text-tlmeny': 'CanvasText',
  okraj: 'CanvasText',
  'okraj-ovladac': 'CanvasText',
  akcent: 'Highlight',
  'akcent-na': 'HighlightText',
  'akcent-plocha': 'Canvas',
  odkaz: 'LinkText',
  zameranie: 'Highlight',
  zvyraznenie: 'Mark',
  vyber: 'Highlight',
  uspech: 'CanvasText',
  'uspech-plocha': 'Canvas',
  varovanie: 'CanvasText',
  'varovanie-plocha': 'Canvas',
  chyba: 'CanvasText',
  'chyba-plocha': 'Canvas',
});

// Poradie pravidiel tém. Výber atribútom `data-tema` má vyššiu špecifickosť (0,2,0) než `:root`
// v mediálnych dotazoch, preto vždy vyhrá voľba používateľa; bez atribútu rozhodne systém.
// Explicit `data-tema` beats the media-query defaults by specificity; without it the OS decides.
const PRAVIDLA_TEM: readonly { readonly tema: TemaId; readonly selektory: readonly string[]; readonly media?: string }[] = [
  { tema: 'svetla', selektory: [':root', ':root[data-tema="svetla"]'] },
  { tema: 'tmava', selektory: [':root'], media: '(prefers-color-scheme: dark)' },
  { tema: 'kontrast', selektory: [':root'], media: '(prefers-contrast: more)' },
  { tema: 'kontrast-tmava', selektory: [':root'], media: '(prefers-contrast: more) and (prefers-color-scheme: dark)' },
  { tema: 'tmava', selektory: [':root[data-tema="tmava"]'] },
  { tema: 'kontrast', selektory: [':root[data-tema="kontrast"]'] },
  { tema: 'kontrast-tmava', selektory: [':root[data-tema="kontrast-tmava"]'] },
];

const NAZVY_TEM: Readonly<Record<TemaId, string>> = {
  svetla: 'svetlá (predvolená) / light (default)',
  tmava: 'tmavá / dark',
  kontrast: 'vysoký kontrast / high contrast',
  'kontrast-tmava': 'vysoký kontrast, tmavá / high contrast, dark',
};

function pravidlo(selektory: readonly string[], deklaracie: readonly string[], odsadenie: number): string[] {
  const o = ' '.repeat(odsadenie);
  return [
    ...selektory.map((selektor, i) => `${o}${selektor}${i < selektory.length - 1 ? ',' : ' {'}`),
    ...deklaracie.map((deklaracia) => (deklaracia ? `${o}  ${deklaracia}` : '')),
    `${o}}`,
  ];
}

function obal(hlavicka: string, vnutro: readonly string[], odsadenie: number): string[] {
  const o = ' '.repeat(odsadenie);
  return [`${o}${hlavicka} {`, ...vnutro, `${o}}`];
}

function pravidlaTem(temy: Temy, format: (farba: Oklch) => string, odsadenie: number): string[] {
  const riadky: string[] = [];
  for (const { tema, selektory, media } of PRAVIDLA_TEM) {
    const deklaracie = [
      `color-scheme: ${jeTmava(tema) ? 'dark' : 'light'};`,
      ...FAREBNE_TOKENY.map((token) => `--farba-${token}: ${format(temy[tema][token])};`),
    ];
    riadky.push('', `${' '.repeat(odsadenie)}/* Téma: ${NAZVY_TEM[tema]} */`);
    if (media) riadky.push(...obal(`@media ${media}`, pravidlo(selektory, deklaracie, odsadenie + 2), odsadenie));
    else riadky.push(...pravidlo(selektory, deklaracie, odsadenie));
  }
  return riadky;
}

/**
 * Vytvorí celý obsah súboru tokeny.css. Rovnaký vstup dá vždy rovnaký výstup (test to overuje).
 * Builds the whole tokeny.css; deterministic for the same input.
 */
export function vytvorCss(temy: Temy = TEMY): string {
  const koren = SKUPINY_TOKENOV.flatMap(({ nazov, tokeny }, i) => [
    ...(i > 0 ? [''] : []),
    `/* ${nazov} */`,
    ...tokeny.map(([meno, hodnota]) => `--${meno}: ${hodnota};`),
  ]);
  const riadky = [
    '/* Prometeum – dizajnové tokeny v1 (ADR-0012). VYGENEROVANÝ SÚBOR – needitujte ho ručne.',
    '   Zdroj: packages/dizajn/src/*.ts · Nové vygenerovanie: pnpm --filter @prometeum/dizajn run generuj',
    '   Generated from the TypeScript sources; edit those and regenerate. */',
    PORADIE_VRSTIEV,
    '',
    '@layer tokeny {',
    ...pravidlo([':root'], koren, 2),
    ...Object.entries(MIERKY).flatMap(([nazov, hodnota]) => [
      '',
      ...pravidlo([`:root[data-mierka="${nazov}"]`], [`--mierka-korena: ${hodnota};`], 2),
    ]),
    '',
    ...obal(
      '@media (prefers-reduced-motion: reduce)',
      pravidlo([':root'], Object.keys(POHYB).map((nazov) => `--pohyb-${nazov}: ${POHYB_ZNIZENY};`), 4),
      2,
    ),
    ...pravidlaTem(temy, formatujOklch, 2),
    '',
    '  /* Prehliadače bez OKLCH (napr. staršie školské PC) dostanú tie isté farby v sRGB. */',
    ...obal('@supports not (color: oklch(0% 0 0))', pravidlaTem(temy, naHex, 4).slice(1), 2),
    '',
    '  /* Nútené farby (kontrastné motívy Windows): systémové farby. / Forced colours: system colours. */',
    ...obal(
      '@media (forced-colors: active)',
      pravidlo([':root', ':root[data-tema]'], FAREBNE_TOKENY.map((token) => `--farba-${token}: ${SYSTEMOVE_FARBY[token]};`), 4),
      2,
    ),
    '}',
    '',
  ];
  return riadky.join('\n');
}
