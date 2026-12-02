// Deterministický generátor pre vlastnostné testy (xorshift32, G. Marsaglia 2003): rovnaké semienko = rovnaké prípady.
// Deterministic pseudo-random generator for property tests; a fixed seed makes every failure reproducible.

export class Random {
  #state: number;

  constructor(seed: number) {
    this.#state = seed >>> 0 || 0x9e3779b9;
  }

  /** Celé číslo 0 ≤ n < 2^32. / An unsigned 32-bit integer. */
  next(): number {
    let x = this.#state;
    x = (x ^ (x << 13)) >>> 0;
    x = (x ^ (x >>> 17)) >>> 0;
    x = (x ^ (x << 5)) >>> 0;
    this.#state = x;
    return x;
  }

  /** 0 ≤ n < max */
  int(max: number): number {
    return this.next() % max;
  }

  chance(probability: number): boolean {
    return this.next() / 2 ** 32 < probability;
  }

  pick<T>(items: readonly T[]): T {
    const item = items[this.int(items.length)];
    if (item === undefined) throw new Error('Random.pick: empty list');
    return item;
  }

  /** Reťazec z 0 až `max` náhodných kúskov. / A string of 0 to `max` random pieces. */
  string(pieces: readonly string[], max: number): string {
    let out = '';
    const count = this.int(max + 1);
    for (let i = 0; i < count; i += 1) out += this.pick(pieces);
    return out;
  }
}

/** Zákerné, ale povolené kúsky textu. / Nasty but allowed text pieces. */
export const TEXT_PIECES: readonly string[] = [
  '<', '>', '"', "'", '&', '`', '=', '/', '\\', ' ', '  ', 'a', 'v', 'K', 'z ', ' a ', ' i ', '(s ', '„o ', 'x', '1',
  '\u00A0', '\u200B', '\u200D', '\u00AD', '\u2060', '\u{1F600}', '\u{1F469}\u200D\u{1F467}', 'e\u0301', 'A\u030A',
  '\u212B', '\u01C5', '\uFB03', '\uFF1C', '\uFF02', '\u0130', '\u00DF', 'štúr',
  '<script>', '</p>', '<!--', '-->', '<![CDATA[', ']]>', '&amp;', '&#x3C;', '&lt;', '&#60', '&quot', '"onerror="',
  "' onload='", 'javascript:', 'data:', '{{', '}}', '${', '</script>', '<img src=x>', '\uFFFD',
];

/** Kúsky, ktoré musí overenie odmietnuť. / Pieces the validator must reject. */
export const FORBIDDEN_PIECES: readonly string[] = [
  '\u0000', '\u0009', '\u000A', '\u000D', '\u001B', '\u007F', '\u0085', '\u009B', '\u2028', '\u2029',
  '\u200E', '\u200F', '\u061C', '\u202A', '\u202E', '\u2066', '\u2069', '\uFFFE', '\uFDD0', '\u{1FFFF}', '\uD800', '\uDFFF',
];

/** Kúsky adries vrátane obchádzok. / URL pieces including bypass attempts. */
export const URL_PIECES: readonly string[] = [
  'https:', 'http:', 'HTTPS:', 'mailto:', 'javascript:', 'JaVaScRiPt:', 'data:', 'vbscript:', 'file:', '//', '/', '\\',
  '#', '?', '@', ':', '%', '%2F', '%zz', '%0a', 'example.com', 'EXAMPLE.org', 'xn--kola-z5a.sk', 'škola', 'a', '.',
  '..', '-', '_', '~', '&', '=', '"', "'", '<', '>', '`', ' ', '\t', '\n', '\u0000', '\u00A0', '\u2028', '\u202E',
  '\u200B', '\uFF1A', '&#58;', '&colon;', ':80', ':0', ':99999', 'user:pass@', '[::1]', 'alert(1)', '\uD800',
  '\u{1F600}', 'e\u0301',
];
