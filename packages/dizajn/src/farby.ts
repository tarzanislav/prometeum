// Farby OKLCH: prevod do sRGB, kontrola gamutu a kontrast podľa WCAG 2.2. Vlastný kód (kruh 1, ADR-0003).
// OKLCH colours: conversion to sRGB (Björn Ottosson's OKLab matrices), gamut check and WCAG 2.2 contrast.

/** Farba OKLCH: `l` svetlosť 0–1, `c` sýtosť (chroma) ≥ 0, `h` odtieň 0–360°. */
export interface Oklch {
  readonly l: number;
  readonly c: number;
  readonly h: number;
}

/** Trojica kanálov R, G, B. / An R, G, B triple. */
export type Rgb = readonly [number, number, number];

/** Skratka na zápis farby ako v CSS: `oklch(52, 0.17, 42)` = `oklch(52% 0.17 42)`. */
export function oklch(percent: number, c: number, h: number): Oklch {
  for (const value of [percent, c, h]) {
    if (!Number.isFinite(value)) throw new RangeError('OKLCH: hodnota musí byť konečné číslo');
  }
  if (percent < 0 || percent > 100 || c < 0 || h < 0 || h >= 360) throw new RangeError('OKLCH: hodnota mimo rozsahu');
  return Object.freeze({ l: percent / 100, c, h });
}

/** OKLCH → lineárne sRGB (bez orezania; mimo gamutu vychádzajú hodnoty mimo 0–1). */
export function naLinearneSrgb({ l, c, h }: Oklch): Rgb {
  const uhol = (h * Math.PI) / 180;
  const a = c * Math.cos(uhol);
  const b = c * Math.sin(uhol);
  const l1 = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m1 = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s1 = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l1 - 3.3077115913 * m1 + 0.2309699292 * s1,
    -1.2684380046 * l1 + 2.6097574011 * m1 - 0.3413193965 * s1,
    -0.0041960863 * l1 - 0.7034186147 * m1 + 1.707614701 * s1,
  ];
}

// Tolerancia na zaokrúhľovacie chyby výpočtu (zlomok jedného kroku z 255).
// Tolerance for floating-point error, well below one 8-bit step.
const TOLERANCIA_GAMUTU = 0.0002;

function zakoduj(kanal: number): number {
  const x = Math.abs(kanal);
  const v = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
  return Math.sign(kanal) * v;
}

/** Je farba zobraziteľná v sRGB (bez orezania)? / Is the colour inside the sRGB gamut? */
export function vGamute(farba: Oklch): boolean {
  return naLinearneSrgb(farba)
    .map(zakoduj)
    .every((v) => v >= -TOLERANCIA_GAMUTU && v <= 1 + TOLERANCIA_GAMUTU);
}

/** Farba v 8-bitovom sRGB (0–255), ako ju zobrazí bežný displej. Mimo gamutu je chyba. */
export function naSrgb8(farba: Oklch): Rgb {
  if (!vGamute(farba)) throw new RangeError('Farba je mimo gamutu sRGB');
  const [r, g, b] = naLinearneSrgb(farba).map((k) => Math.round(Math.min(1, Math.max(0, zakoduj(k))) * 255));
  return [r ?? 0, g ?? 0, b ?? 0];
}

/** `#rrggbb` – záložná hodnota pre prehliadače bez OKLCH. / Hex fallback for browsers without OKLCH. */
export function naHex(farba: Oklch): string {
  return `#${naSrgb8(farba).map((k) => k.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Relatívny jas podľa WCAG 2.2 (z 8-bitových hodnôt sRGB, prah linearizácie 0,04045).
 * WCAG 2.2 relative luminance, computed from the 8-bit sRGB value that is actually displayed.
 */
export function relativnyJas(farba: Oklch): number {
  const [r, g, b] = naSrgb8(farba).map((k) => {
    const v = k / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

/** Kontrastný pomer 1–21 podľa WCAG 2.2 (nezáleží na poradí). / WCAG contrast ratio, order-independent. */
export function kontrast(a: Oklch, b: Oklch): number {
  const ja = relativnyJas(a);
  const jb = relativnyJas(b);
  return (Math.max(ja, jb) + 0.05) / (Math.min(ja, jb) + 0.05);
}

/**
 * Najvyššia sýtosť (zaokrúhlená nadol na 0,001), pri ktorej je farba ešte v gamute sRGB.
 * Highest chroma (floored to 0.001) that keeps the given lightness and hue inside sRGB.
 */
export function maxSytost(l: number, h: number, horna = 0.4): number {
  let dole = 0;
  let hore = horna;
  if (vGamute({ l, c: hore, h })) return hore;
  for (let i = 0; i < 24; i++) {
    const stred = (dole + hore) / 2;
    if (vGamute({ l, c: stred, h })) dole = stred;
    else hore = stred;
  }
  return Math.floor(dole * 1000) / 1000;
}

/** Číslo pre CSS: najviac `miesta` desatinných miest, bez zbytočných núl a bez „-0“. */
export function cislo(hodnota: number, miesta = 4): string {
  if (!Number.isFinite(hodnota)) throw new RangeError('CSS: číslo musí byť konečné');
  const zaokruhlene = Number(hodnota.toFixed(miesta));
  return Object.is(zaokruhlene, -0) ? '0' : String(zaokruhlene);
}

/** Zápis pre CSS, napr. `oklch(52% 0.17 42)`. / CSS serialisation. */
export function formatujOklch({ l, c, h }: Oklch): string {
  return `oklch(${cislo(l * 100, 2)}% ${cislo(c, 3)} ${cislo(c === 0 ? 0 : h, 2)})`;
}
