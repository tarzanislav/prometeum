// Vstavané ikony a motívy (ADR-0015 `ICONS`, `MOTIFS`) – vlastné kresby Promethea na mriežke 24 × 24 (motívy
// 150 × 120). Súbory SVG v site/assets/ vznikajú z týchto ciest generátorom; stránka ich použije ako masku v CSS
// (farba = currentColor povrchu), nikdy ako vložené SVG. Používateľ dodáva len meno zo sady.
// Built-in icons and motifs drawn for Prometeum; written to site/assets/ as SVG files and used as CSS masks.
import { nemenne } from './zaznam.ts';

/** Ikony: obrys hrúbky 1,75 na mriežke 24 × 24. / Icons: 1.75 stroke on a 24 × 24 grid. */
export const IKONY = nemenne({
  kalendar: 'M6 4.5h12a2 2 0 0 1 2 2V19a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6.5a2 2 0 0 1 2-2zM4 9.5h16M8.5 2.5v4M15.5 2.5v4M8 13.5h2M14 13.5h2M8 17h2',
  kniha: 'M12 6.8C9.8 5.2 6.9 4.7 3.5 5.2v13.2c3.4-.5 6.3 0 8.5 1.6 2.2-1.6 5.1-2.1 8.5-1.6V5.2c-3.4-.5-6.3 0-8.5 1.6zM12 6.8V20',
  knihy: 'M4.5 4h3.5v16H4.5zM10 6.5h3.5V20H10zM15.2 6.1l3-.8 3.3 13.8-3 .8zM3 20.5h18',
  jazyk: 'M5 4.5h14a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5h-7.5L7 19.5V16H5a1.5 1.5 0 0 1-1.5-1.5V6A1.5 1.5 0 0 1 5 4.5zM7.5 8.5h9M7.5 12h5.5',
  ciapka: 'M2.5 9.2 12 4.8l9.5 4.4-9.5 4.5zM6.5 11.3v4.4c3 2.1 8 2.1 11 0v-4.4M21.5 9.2v5.3',
  pero: 'M16.2 3.8a2.1 2.1 0 0 1 3 0l1 1a2.1 2.1 0 0 1 0 3L8.8 19.2 3.5 20.5l1.3-5.3zM14.5 5.5l4 4',
  casopis: 'M5 4h10.5v15.5a1 1 0 0 1-1 1H6.5A1.5 1.5 0 0 1 5 19zM15.5 8.5h3.5v10.5a1.5 1.5 0 0 1-1.5 1.5h-3M8 8h4.5M8 11.5h4.5M8 15h3',
  fotoaparat: 'M4 7.5h3.2l1.6-2.5h6.4l1.6 2.5H20a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 20 19.5H4A1.5 1.5 0 0 1 2.5 18V9A1.5 1.5 0 0 1 4 7.5zM12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 1 0 0-7z',
  mikrofon: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5.8 11a6.2 6.2 0 0 0 12.4 0M12 17.2V21M8.5 21h7',
  lopta: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18zM12 8l3.3 2.4-1.3 3.9h-4l-1.3-3.9zM12 8V3.2M15.3 10.4l4.4-1.6M14 14.3l2.7 3.9M10 14.3l-2.7 3.9M8.7 10.4 4.3 8.8',
  komentar: 'M12 4c4.7 0 8.5 3 8.5 7s-3.8 7-8.5 7c-1 0-2-.1-2.9-.4L4.5 19.8l1.6-4C4.4 14.6 3.5 12.9 3.5 11c0-4 3.8-7 8.5-7zM8.5 11h.01M12 11h.01M15.5 11h.01',
  pocitac: 'M4 4.5h16A1.5 1.5 0 0 1 21.5 6v9.5A1.5 1.5 0 0 1 20 17H4a1.5 1.5 0 0 1-1.5-1.5V6A1.5 1.5 0 0 1 4 4.5zM8.5 20.5h7M12 17v3.5',
  zemegula: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18zM3.3 9.5h17.4M3.3 14.5h17.4M12 3c-2.4 2.4-3.6 5.4-3.6 9s1.2 6.6 3.6 9c2.4-2.4 3.6-5.4 3.6-9S14.4 5.4 12 3z',
  svitok: 'M8 4h10.5a2 2 0 0 1 2 2v1.5h-3.5M8 4a2 2 0 0 1 2 2v12.5a2 2 0 0 1-2 2M8 4a2 2 0 0 0-2 2v1.5h4M8 20.5h8.5a2 2 0 0 0 2-2V7.5M8 20.5a2 2 0 0 1-2-2v-1h4M12.5 10.5h3.5M12.5 14h3.5',
  hodiny: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18zM12 7v5.2l3.5 2.1',
  telefon: 'M6.6 3.5h2.9l1.6 4.3-2.1 1.4a11 11 0 0 0 5.8 5.8l1.4-2.1 4.3 1.6v2.9a2 2 0 0 1-2.2 2C10.7 18.7 5.3 13.3 4.6 5.7a2 2 0 0 1 2-2.2z',
  obalka: 'M4 5.5h16A1.5 1.5 0 0 1 21.5 7v10a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 17V7A1.5 1.5 0 0 1 4 5.5zM3 6.5l9 6.8 9-6.8',
  miesto: 'M12 21.2s-6.8-6.4-6.8-11.4a6.8 6.8 0 0 1 13.6 0c0 5-6.8 11.4-6.8 11.4zM12 7.3a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5z',
  otaznik: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18zM9.4 9.3a2.7 2.7 0 1 1 3.9 2.4c-.8.4-1.3 1-1.3 1.9v.7M12 17.2h.01',
  'plamen-kniha': 'M12 2.8c2.6 3 4 5.2 4 7.5a4 4 0 0 1-8 0c0-1.6.8-3 2-4.1.1 1.5.6 2.5 1.6 3.1-.2-2.3 0-4.4.4-6.5zM3 15.5c3.2-1 6.3-.8 9 1 2.7-1.8 5.8-2 9-1V20c-3.2-1-6.3-.8-9 1-2.7-1.8-5.8-2-9-1z',
  // Ikony rozhrania (nie sú v ICONS stránky). / Interface-only icons, not part of the page enum.
  ponuka: 'M4 7h16M4 12h16M4 17h16',
  sipka: 'M5 12h13.5M13 6.5l5.5 5.5-5.5 5.5',
} as const);
export type MenoIkony = keyof typeof IKONY;

/**
 * Motívy výzvy: vrstva `a` (navrchu) sa vyfarbí farbou textu povrchu, `b` (pod ňou) farbou zvýraznenia; ozdoba.
 * Call-to-action motifs in two layers: `a` takes the surface text colour, `b` the highlight colour.
 */
export const MOTIVY = nemenne({
  'knihy-bublina': {
    a: 'M8 98h104v14H8zM16 83h88v13H16zM12 68h92v13H12zM30 72h22v5H30zM70 87h22v5H70z',
    b: 'M88 6h50a10 10 0 0 1 10 10v28a10 10 0 0 1-10 10h-26l-16 13V54h-8a10 10 0 0 1-10-10V16a10 10 0 0 1 10-10zM108 18a10 10 0 0 0-10 10h6a4 4 0 1 1 5.6 3.7c-2.6 1.1-4.6 3.3-4.6 6.3v2h6v-1.6c0-.8.5-1.4 1.2-1.7A10 10 0 0 0 108 18zM105 44h6v6h-6z',
  },
  'obalka-list': {
    a: 'M14 46h122a6 6 0 0 1 6 6v56a6 6 0 0 1-6 6H14a6 6 0 0 1-6-6V52a6 6 0 0 1 6-6zM16 54v52h118V54L75 88zM24 54l51 29.5L126 54z',
    b: 'M34 8h82a4 4 0 0 1 4 4v56l-45 25-45-25V12a4 4 0 0 1 4-4zM46 22v6h58v-6zM46 36v6h58v-6zM46 50v6h40v-6z',
  },
  'ciapka-kniha': {
    a: 'M75 96c-16-12-38-15-62-10v20c24-5 46-2 62 10 16-12 38-15 62-10V86c-24-5-46-2-62 10zM73 98v16h4V98z',
    b: 'M75 8l60 26-60 26-60-26zM39 48v18c18 12 54 12 72 0V48L75 64zM131 36h5v26h-5z',
  },
  'pero-papier': {
    a: 'M122 10l18 18-56 56-24 6 6-24zM114 26l10 10 6-6-10-10z',
    b: 'M20 14h76a4 4 0 0 1 4 4v88a4 4 0 0 1-4 4H20a4 4 0 0 1-4-4V18a4 4 0 0 1 4-4zM28 30v6h60v-6zM28 46v6h60v-6zM28 62v6h48v-6zM28 78v6h36v-6z',
  },
} as const);
export type MenoMotivu = keyof typeof MOTIVY;

/** Súbor SVG ikony (len cesta s obrysom, bez skriptov a odkazov). / An icon SVG file: one stroked path. */
export function svgIkony(meno: MenoIkony): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${IKONY[meno]}"/></svg>\n`;
}

/** Súbor SVG vrstvy motívu (plná výplň, párny-nepárny pravidlo pre otvory). / One filled motif layer. */
export function svgMotivu(meno: MenoMotivu, vrstva: 'a' | 'b'): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 150 120"><path fill="#000" fill-rule="evenodd" d="${MOTIVY[meno][vrstva]}"/></svg>\n`;
}
