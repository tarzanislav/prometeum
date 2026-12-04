// Obrázky výstupu tlače (ADR-0016, bod 7): podpis súboru (magické bajty) musí sedieť s typom a rozmery v hlavičke
// s údajmi súboru. Číta sa len hlavička, ohraničeným prechodom; poškodený súbor = null, nikdy výnimka. SVG nikdy.
// Print images: the signature must match the type and the header dimensions the declared ones. Bounded reads only.
import type { TypObrazka } from './manifest.ts';

export interface Rozmery {
  readonly sirka: number;
  readonly vyska: number;
}

const ascii = (bytes: Uint8Array, at: number, text: string): boolean => {
  if (at < 0 || at + text.length > bytes.length) return false;
  for (let i = 0; i < text.length; i += 1) if (bytes[at + i] !== text.charCodeAt(i)) return false;
  return true;
};
const u16be = (b: Uint8Array, at: number): number => ((b[at] ?? 0) << 8) | (b[at + 1] ?? 0);
const u16le = (b: Uint8Array, at: number): number => (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8);
const u24le = (b: Uint8Array, at: number): number => u16le(b, at) | ((b[at + 2] ?? 0) << 16);
const u32be = (b: Uint8Array, at: number): number => ((b[at] ?? 0) * 0x1000000) + (((b[at + 1] ?? 0) << 16) | ((b[at + 2] ?? 0) << 8) | (b[at + 3] ?? 0));

/** Sedí podpis súboru s typom? / Does the file signature match the type? */
export function maPodpis(bajty: Uint8Array, typ: TypObrazka): boolean {
  switch (typ) {
    case 'png':
      return ascii(bajty, 0, '\x89PNG\r\n\x1a\n');
    case 'jpg':
      return bajty[0] === 0xff && bajty[1] === 0xd8 && bajty[2] === 0xff;
    case 'webp':
      return ascii(bajty, 0, 'RIFF') && ascii(bajty, 8, 'WEBP');
    case 'avif':
      return avifBrand(bajty);
  }
}

/** Rozmery z hlavičky, alebo null (iný podpis, poškodená hlavička). / Header dimensions, or null. */
export function rozmeryObrazka(bajty: Uint8Array, typ: TypObrazka): Rozmery | null {
  if (!maPodpis(bajty, typ)) return null;
  const rozmery = typ === 'png' ? png(bajty) : typ === 'jpg' ? jpeg(bajty) : typ === 'webp' ? webp(bajty) : avif(bajty);
  return rozmery && rozmery.sirka > 0 && rozmery.vyska > 0 ? rozmery : null;
}

function png(b: Uint8Array): Rozmery | null {
  // Prvý blok je IHDR s dĺžkou 13: šírka a výška (big-endian). / The first chunk is IHDR.
  return u32be(b, 8) === 13 && ascii(b, 12, 'IHDR') ? { sirka: u32be(b, 16), vyska: u32be(b, 20) } : null;
}

function jpeg(b: Uint8Array): Rozmery | null {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1] ?? 0;
    if (marker === 0xff) {
      i += 1; // výplň / fill byte
      continue;
    }
    // SOF0 – SOF15 okrem DHT (C4), JPG (C8) a DAC (CC): výška a šírka. / Start-of-frame markers carry the size.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { sirka: u16be(b, i + 7), vyska: u16be(b, i + 5) };
    }
    if (marker === 0xd9 || marker === 0xda) return null; // koniec alebo dáta pred rámcom / no frame header
    const length = u16be(b, i + 2);
    if (length < 2) return null;
    i += 2 + length;
  }
  return null;
}

function webp(b: Uint8Array): Rozmery | null {
  if (ascii(b, 12, 'VP8X')) return { sirka: u24le(b, 24) + 1, vyska: u24le(b, 27) + 1 };
  if (ascii(b, 12, 'VP8L')) {
    if (b[20] !== 0x2f || b.length < 25) return null;
    const bits = (b[21] ?? 0) | ((b[22] ?? 0) << 8) | ((b[23] ?? 0) << 16) | ((b[24] ?? 0) << 24);
    return { sirka: (bits & 0x3fff) + 1, vyska: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (ascii(b, 12, 'VP8 ')) {
    // Kľúčový snímok: 3 bajty značky, štartovací kód 9D 01 2A, potom šírka a výška (14 bitov). / Key frame.
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
    return { sirka: u16le(b, 26) & 0x3fff, vyska: u16le(b, 28) & 0x3fff };
  }
  return null;
}

/** ISOBMFF: `ftyp` s hlavnou alebo kompatibilnou značkou avif/avis. / An ftyp box naming avif or avis. */
function avifBrand(b: Uint8Array): boolean {
  if (!ascii(b, 4, 'ftyp')) return false;
  const size = Math.min(u32be(b, 0), b.length, 256);
  for (let at = 8; at + 4 <= size; at += 4) {
    if (at === 12) continue; // menšia verzia / minor version
    if (ascii(b, at, 'avif') || ascii(b, at, 'avis')) return true;
  }
  return false;
}

/** Prvý `ispe` v meta → iprp → ipco (prechod boxov, nie hľadanie bajtov). / The first ispe, by walking boxes. */
function avif(b: Uint8Array): Rozmery | null {
  const meta = child(b, 0, b.length, 'meta');
  const iprp = meta && child(b, meta.start + 4, meta.end, 'iprp'); // meta je „full box“ (verzia a príznaky)
  const ipco = iprp && child(b, iprp.start, iprp.end, 'ipco');
  const ispe = ipco && child(b, ipco.start, ipco.end, 'ispe');
  return ispe && ispe.end - ispe.start >= 12 ? { sirka: u32be(b, ispe.start + 4), vyska: u32be(b, ispe.start + 8) } : null;
}

function child(b: Uint8Array, start: number, end: number, type: string): { start: number; end: number } | null {
  let at = start;
  while (at + 8 <= end) {
    const size = u32be(b, at);
    if (size < 8 || at + size > end) return null;
    if (ascii(b, at + 4, type)) return { start: at + 8, end: at + size };
    at += size;
  }
  return null;
}
