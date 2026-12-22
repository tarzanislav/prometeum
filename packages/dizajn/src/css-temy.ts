// CSS témy a portálu (ADR-0014, ADR-0016 bod 7): z overenej témy (`parseTemaSablony`) a voliteľného akcentu
// portálu vznikne samostatný súbor `/o/<sha256>.css` – povrchy `[data-povrch]` vo štyroch témach (OKLCH aj sRGB,
// rovnako ako `vytvorCss`) a tokeny tvarov a typografie z čísel témy. Každý znak výstupu pochádza z našich konštánt
// a formátovačov čísel; text z témy sa do CSS nikdy nedostane. Výstup prejde bránou tlače: bez `@import`, `url(`,
// `expression`, `</`; len `@layer`, `@media`, `@supports`.
// The theme stylesheet: surfaces in four themes plus shape and type tokens, built only from our constants and numbers.
import { cislo, formatujOklch, naHex, type Oklch } from './farby.ts';
import { POVRCHY, type Povrch, type PovrchyTemy } from './povrchy.ts';
import { odvodPovrchy, type TemaSablony } from './sablona.ts';
import { SYSTEMOVE_FARBY } from './css.ts';
import { FAREBNE_TOKENY, type Tema, type TemaId } from './temy.ts';

/**
 * Poradie vrstiev stránky portálu: téma (`tema`) prepíše tokeny, no ostáva pod základom a komponentmi. Rovnaký riadok
 * je na začiatku spoločného CSS portálu. / Layer order of portal pages; the theme layer follows the tokens.
 */
export const PORADIE_VRSTIEV_PORTALU = '@layer tokeny, tema, zaklad, rozlozenie, komponenty, pomocky;';

/** To, čo z témy mení štruktúru HTML (pre `vzhlad` v kontexte vykreslenia). / Theme choices that change HTML. */
export interface VzhladTemy {
  readonly hlavicka: Povrch;
  readonly lista: Povrch | null;
  /** ukázať v lište deň (dátum a meniny, inak odkaz „Dnes v Prometeu“) / show the day in the bar */
  readonly den: boolean;
  readonly pata: Povrch;
  readonly kategorie: number;
}

/**
 * Vzhľad pre kontext vykreslenia jadra (`PortalRenderContext.vzhlad`); prijme len overenú tému.
 * The `vzhlad` part of the core rendering context; accepts only a parsed theme.
 */
export function vzhladTemy(tema: TemaSablony): VzhladTemy {
  odvodPovrchy(tema); // overí, že téma prešla parseTemaSablony / checks that the theme was parsed
  return Object.freeze({
    hlavicka: tema.hlavicka.povrch,
    lista: tema.hlavicka.lista === null ? null : tema.hlavicka.lista.povrch,
    den: tema.hlavicka.lista?.den === true,
    pata: tema.pata.povrch,
    kategorie: tema.kategorie.odtiene.length,
  });
}

const PX = 16;
const rem = (px: number): string => `${cislo(px / PX)}rem`;

// Mierka nadpisov → kroky typografickej škály (h1, h2, h3). / Heading scale → type steps.
const MIERKY_NADPISOV = Object.freeze({
  kompaktna: [5, 3, 1],
  normalna: [5, 4, 2],
  vyrazna: [6, 5, 3],
} as const);

const CIARY_SEKCII = Object.freeze({
  ziadna: 'none',
  tenka: 'var(--tema-okraj) solid var(--farba-okraj)',
  hruba: '0.1875rem solid var(--farba-text)',
  dvojita: '0.3125rem double var(--farba-text)',
} as const);

const TIENE = Object.freeze({
  ziadny: 'none',
  makky: '0 0.75rem 1.75rem color-mix(in oklch, var(--farba-text) 13%, transparent)',
  tvrdy: '0.25rem 0.25rem 0 var(--farba-text)',
  'farebny-spodny': '0 0.375rem 0 var(--farba-akcent)',
} as const);

/** Pravidlá vybraných variantov (konštanty, nie dáta). / Rules of the chosen variants – constants, never data. */
const AKTIVNA_POLOZKA = Object.freeze({
  podciarknutie: ['.ponuka-siroka a[aria-current="page"] { box-shadow: inset 0 -0.1875rem 0 var(--farba-akcent); }'],
  vyplna: ['.ponuka-siroka a[aria-current="page"] { background: var(--farba-plocha-tlmena); }'],
  pilulka: ['.ponuka-siroka a[aria-current="page"] { background: var(--farba-akcent); color: var(--farba-akcent-na); border-radius: var(--zaoblenie-plne); }'],
} as const);

const JAZYKY = Object.freeze({
  text: [] as string[],
  kruhy: ['.jazyky a { border-radius: var(--zaoblenie-plne); min-inline-size: var(--tema-ciel); justify-content: center; }', '.jazyky a[aria-current="page"] { background: var(--farba-text); color: var(--farba-pozadie); }'],
} as const);

function pravidlo(selektor: string, deklaracie: readonly string[], o: string): string[] {
  return [`${o}${selektor} {`, ...deklaracie.map((d) => `${o}  ${d}`), `${o}}`];
}

/** Tokeny tvarov a typografie z čísel a enumov témy. / Shape and type tokens from the theme's numbers. */
function tokenyTvarov(tema: TemaSablony): string[] {
  const z = tema.zaoblenie;
  const p = tema.pisma;
  const [h1, h2, h3] = MIERKY_NADPISOV[p.nadpisy.mierka];
  const rodina = (meno: 'kniha' | 'rozhranie' | 'kod'): string => `var(--pismo-${meno})`;
  const ano = (hodnota: boolean, pravda: string, nepravda: string): string => (hodnota ? pravda : nepravda);
  return [
    `--tema-zaoblenie-ovladac: ${z.ovladac === 'pilulka' ? 'var(--zaoblenie-plne)' : rem(z.ovladac)};`,
    `--tema-zaoblenie-karta: ${rem(z.karta)};`,
    `--tema-zaoblenie-sekcia: ${rem(z.sekcia)};`,
    `--tema-zaoblenie-obrazok: ${rem(z.obrazok)};`,
    `--tema-okraj: ${rem(tema.okraj.hrubka)};`,
    `--tema-zdvih: ${tema.pohyb.hover === 'zdvih' ? '-0.125rem' : '0'};`,
    `--tema-hustota: ${cislo(tema.hustota)};`,
    `--tema-sirka: ${cislo(tema.sirka)}rem;`,
    `--tema-ciel: ${rem(tema.ciel.min)};`,
    `--tema-pismo-nadpisy: ${rodina(p.nadpisy.rodina)};`,
    `--tema-hrubka-nadpisov: ${p.nadpisy.hrubka};`,
    `--tema-nadpisy-pismena: ${ano(p.nadpisy.velkePismena, 'uppercase', 'none')};`,
    `--tema-nadpisy-prestrkanie: ${cislo(p.nadpisy.prestrkanie)}em;`,
    `--tema-nadpisy-riadkovanie: ${cislo(p.nadpisy.riadkovanie)};`,
    `--tema-h1: var(--typo-${h1});`,
    `--tema-h2: var(--typo-${h2});`,
    `--tema-h3: var(--typo-${h3});`,
    `--tema-displej: ${p.displej ? 'clamp(3.5rem, 1.4rem + 8vw, 8rem)' : 'var(--typo-6)'};`,
    `--tema-pismo-telo: ${rodina(p.telo.rodina)};`,
    `--tema-telo: calc(var(--typo-0) * ${cislo(p.telo.mierka)});`,
    `--tema-pismo-meta: ${rodina(p.meta.rodina)};`,
    `--tema-nadtitulok-pismena: ${ano(p.nadtitulok.velkePismena, 'uppercase', 'none')};`,
    `--tema-nadtitulok-prestrkanie: ${cislo(p.nadtitulok.prestrkanie)}em;`,
    `--tema-pismo-citat: ${rodina(p.citat.rodina)};`,
    `--tema-citat-styl: ${ano(p.citat.kurziva, 'italic', 'normal')};`,
    `--tema-tlacidla-hrubka: ${p.tlacidla.hrubka};`,
    `--tema-tlacidla-pismena: ${ano(p.tlacidla.velkePismena, 'uppercase', 'none')};`,
    `--tema-tlacidla-prestrkanie: ${cislo(p.tlacidla.prestrkanie)}em;`,
    `--tema-popis-obrazka: ${tema.obrazky.popis === 'kurziva' ? 'italic' : 'normal'};`,
    `--tema-ponuka-riadok: ${tema.hlavicka.variant === 'dva-riadky' ? '100%' : 'auto'};`,
    `--tema-pata-stlpce: ${tema.pata.stlpce};`,
    `--tema-pata-zaoblenie: ${tema.pata.zaoblenieHore ? 'var(--tema-zaoblenie-sekcia)' : '0'};`,
  ];
}

/**
 * Tokeny, ktoré berú farbu z povrchu. Vlastnosť s `var()` sa vyhodnotí na prvku, kde je zapísaná, preto musia byť na
 * každom povrchu – inak by nadtitulok na tmavom paneli mal farbu odkazu zo stránky (kontrast pod 4,5 : 1).
 * Tokens that take a surface colour: `var()` resolves where it is declared, so every surface declares them again.
 */
function tokenyZFariebPovrchu(tema: TemaSablony): string[] {
  return [
    `--tema-okraj-farba: ${tema.okraj.farba === 'kontrastna' ? 'var(--farba-text)' : 'var(--farba-okraj)'};`,
    `--tema-ciara-sekcii: ${CIARY_SEKCII[tema.ciara.sekcie]};`,
    `--tema-tien: ${TIENE[tema.tien]};`,
    `--tema-nadtitulok-farba: ${tema.pisma.nadtitulok.farba === 'akcent' ? 'var(--farba-odkaz)' : 'var(--farba-text-tlmeny)'};`,
    `--tema-ram-obrazka: ${tema.obrazky.ram === 'tenky' ? 'var(--tema-okraj) solid var(--farba-okraj)' : 'none'};`,
  ];
}

/** Pravidlá variantov témy (aktívna položka, jazyky, číslo sekcie, dekor päty). / Variant rules. */
function pravidlaVariantov(tema: TemaSablony, kategorie: readonly Oklch[]): string[] {
  const riadky: string[] = [...AKTIVNA_POLOZKA[tema.hlavicka.aktivna], ...JAZYKY[tema.hlavicka.jazyky]];
  if (tema.pisma.nadtitulok.styl === 'cislo-sekcie') {
    riadky.push('main { counter-reset: sekcia; }', 'main > .sekcia, main > .skupina > .obal > * > .sekcia { counter-increment: sekcia; }');
    riadky.push('.sekcia-hlavicka .nadtitulok::before { content: counter(sekcia, decimal-leading-zero) " · "; }');
  }
  if (tema.pata.dekor === 'zvisle-ciary') riadky.push('.pata-stlpec { border-inline-start: var(--tema-okraj) solid var(--farba-okraj); padding-inline-start: var(--medzera-4); }');
  if (tema.pata.dekor === 'pruh-kategorii' && kategorie.length > 0) {
    // Farby kategórií ako čísla z výpočtu, nie z dát. / Category colours as computed numbers.
    const krok = 100 / kategorie.length;
    const zastavky = kategorie.map((farba, i) => `${formatujOklch(farba)} ${cislo(i * krok, 2)}% ${cislo((i + 1) * krok, 2)}%`).join(', ');
    riadky.push(`.pata { border-block-start: 0.5rem solid; border-image: linear-gradient(90deg, ${zastavky}) 1; }`);
  }
  return riadky;
}

// Poradie pravidiel tém ako `vytvorCss`: predvolená a potom systémové voľby. Výslovná voľba `data-tema` tu nie je:
// vytlačená stránka je statická a atribút nemá kto nastaviť (súbor je tak o polovicu menší).
// Theme rule order as in vytvorCss, without the explicit `data-tema` choice: printed pages are static.
const PRAVIDLA: readonly { readonly tema: TemaId; readonly media?: string }[] = [
  { tema: 'svetla' },
  { tema: 'tmava', media: '(prefers-color-scheme: dark)' },
  { tema: 'kontrast', media: '(prefers-contrast: more)' },
  { tema: 'kontrast-tmava', media: '(prefers-contrast: more) and (prefers-color-scheme: dark)' },
];

/** Jeden riadok pravidla povrchu (súbor je vygenerovaný, nie na čítanie). / One line per surface rule. */
const riadokFarieb = (selektor: string, tokeny: Tema, format: (farba: Oklch) => string): string =>
  `${selektor} { color-scheme: ${tokeny.pozadie.l < 0.5 ? 'dark' : 'light'}; ${FAREBNE_TOKENY.map((token) => `--farba-${token}: ${format(tokeny[token])};`).join(' ')} }`;

function pravidlaFarieb(temy: Readonly<Record<TemaId, PovrchyTemy>>, format: (farba: Oklch) => string, o: string): string[] {
  const riadky: string[] = [];
  for (const { tema, media } of PRAVIDLA) {
    const povrchy = temy[tema];
    const vo = media ? `${o}  ` : o;
    // Koreň dokumentu = povrch `stranka`. / The document root is the `stranka` surface.
    const vnutro = POVRCHY.flatMap((povrch) => {
      const tokeny = povrchy[povrch];
      if (!tokeny) return [];
      return [`${vo}${riadokFarieb(povrch === 'stranka' ? ':root, [data-povrch="stranka"]' : `[data-povrch="${povrch}"]`, tokeny, format)}`];
    });
    riadky.push('', `${o}/* ${tema}${media ? ` – ${media}` : ''} */`);
    riadky.push(...(media ? [`${o}@media ${media} {`, ...vnutro, `${o}}`] : vnutro));
  }
  return riadky;
}

/**
 * Vytvorí CSS témy a portálu. Prijme len tému z `parseTemaSablony`; akcent portálu (ADR-0012) má prednosť, neplatný
 * sa ignoruje (ako `odvodPovrchy`). Rovnaký vstup dá vždy rovnaký výstup.
 * Builds the theme and portal stylesheet; deterministic. Accepts only a parsed theme.
 */
export function vytvorCssTemy(tema: TemaSablony, akcentPortalu?: unknown): string {
  const farby = odvodPovrchy(tema, akcentPortalu);
  const svetle = farby.temy.svetla;
  const kategorie = POVRCHY.filter((p) => p.startsWith('kat-')).flatMap((p) => (svetle[p] ? [(svetle[p] as Tema).akcent] : []));
  const riadky = [
    `/* Prometeum – téma „${tema.id}“ (ADR-0014). VYGENEROVANÝ SÚBOR – zdroj: tema.json, vytvorCssTemy(). */`,
    PORADIE_VRSTIEV_PORTALU,
    '',
    '@layer tema {',
    ...pravidlo(':root', tokenyTvarov(tema), '  '),
    ...pravidlo(':root, [data-povrch]', tokenyZFariebPovrchu(tema), '  '),
    ...pravidlaVariantov(tema, kategorie).map((r) => `  ${r}`),
    ...pravidlaFarieb(farby.temy, formatujOklch, '  '),
    '',
    '  /* Prehliadače bez OKLCH: tie isté farby v sRGB. / Browsers without OKLCH get the same colours in sRGB. */',
    '  @supports not (color: oklch(0% 0 0)) {',
    ...pravidlaFarieb(farby.temy, naHex, '    ').slice(1),
    '  }',
    '',
    '  /* Nútené farby: systémové farby na každom povrchu. / Forced colours on every surface. */',
    '  @media (forced-colors: active) {',
    ...pravidlo(':root, [data-povrch]', FAREBNE_TOKENY.map((token) => `--farba-${token}: ${SYSTEMOVE_FARBY[token]};`), '    '),
    '  }',
    '}',
    '',
  ];
  return riadky.join('\n');
}
