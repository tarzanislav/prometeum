// Rozhodca pre testy CSS: čo z textu uvidí prehliadač. Doslovný prepis tokenizácie z normy CSS Syntax 3 (kap. 3.3
// a 4.3) nad poľom znakov, zámerne napísaný inak než src/tlac/css.ts – pomaly, bez skratiek a s dekódovaním escape.
// Test referee: a literal transcription of the CSS Syntax 3 tokenizer, written independently of src/tlac/css.ts.

export interface VidiPrehliadac {
  /** ciele `url(…)` – v úvodzovkách aj bez nich / url() targets, quoted or not */
  readonly adresy: readonly string[];
  /** mená funkcií malými písmenami / function names */
  readonly funkcie: readonly string[];
  /** mená za „@“ / at-keywords */
  readonly pravidla: readonly string[];
  /** bad-string, bad-url alebo neukončený reťazec, url či komentár / anything malformed */
  readonly rozbite: boolean;
}

const biely = (z: string | undefined): boolean => z === ' ' || z === '\t' || z === '\n';
const cislica = (z: string | undefined): boolean => z !== undefined && /^[0-9]$/.test(z);
const zaciatokMena = (z: string | undefined): boolean => z !== undefined && (/^[A-Za-z_]$/.test(z) || (z.codePointAt(0) ?? 0) >= 0x80);
const vMene = (z: string | undefined): boolean => zaciatokMena(z) || cislica(z) || z === '-';

export function citajAkoPrehliadac(css: string): VidiPrehliadac {
  // 3.3: CRLF, CR a FF → LF; NUL → U+FFFD. / Input preprocessing.
  const t = [...css.replace(/\r\n|\r|\f/g, '\n').replaceAll('\0', '\uFFFD')];
  const adresy: string[] = [];
  const funkcie: string[] = [];
  const pravidla: string[] = [];
  let rozbite = false;
  let i = 0;
  const escape = (p: number): boolean => t[p] === '\\' && t[p + 1] !== '\n';
  const menoOd = (p: number): boolean =>
    t[p] === '-' ? zaciatokMena(t[p + 1]) || t[p + 1] === '-' || escape(p + 1) : zaciatokMena(t[p]) || escape(p);
  const cisloOd = (p: number): boolean => {
    const q = t[p] === '+' || t[p] === '-' ? p + 1 : p;
    return cislica(t[q]) || (t[q] === '.' && cislica(t[q + 1]));
  };
  /** 4.3.7 – za „\“ / after the backslash */
  const rozvin = (): string => {
    let hex = '';
    while (hex.length < 6 && t[i] !== undefined && /^[0-9a-fA-F]$/.test(t[i] as string)) hex += t[i++];
    if (hex === '') return t[i++] ?? '\uFFFD';
    if (biely(t[i])) i += 1;
    const kod = Number.parseInt(hex, 16);
    return kod === 0 || kod > 0x10ffff || (kod >= 0xd800 && kod <= 0xdfff) ? '\uFFFD' : String.fromCodePoint(kod);
  };
  const meno = (): string => {
    let m = '';
    for (;;) {
      if (vMene(t[i])) m += t[i++];
      else if (escape(i)) {
        i += 1;
        m += rozvin();
      } else return m;
    }
  };
  const komentare = (): void => {
    while (t[i] === '/' && t[i + 1] === '*') {
      i += 2;
      while (i < t.length && !(t[i] === '*' && t[i + 1] === '/')) i += 1;
      if (i >= t.length) rozbite = true;
      i += 2;
    }
  };
  const retazec = (koniec: string): string => {
    let m = '';
    for (;;) {
      const z = t[i++];
      if (z === koniec) return m;
      if (z === undefined || z === '\n') {
        rozbite = true;
        i -= 1;
        return m;
      }
      if (z !== '\\') m += z;
      else if (t[i] === '\n') i += 1;
      else if (t[i] !== undefined) m += rozvin();
    }
  };
  /** 4.3.6 – adresa bez úvodzoviek / an unquoted url token */
  const adresa = (): void => {
    let m = '';
    while (biely(t[i])) i += 1;
    for (;;) {
      const z = t[i++];
      if (z === ')') break;
      if (z === undefined) {
        rozbite = true;
        break;
      }
      if (biely(z)) {
        while (biely(t[i])) i += 1;
        if (t[i] === ')' || t[i] === undefined) continue;
      } else if (z === '\\' && t[i] !== '\n') {
        m += rozvin();
        continue;
      } else if (!/^["'(\\\u0000-\u0008\u000B\u000E-\u001F\u007F]$/.test(z)) {
        m += z;
        continue;
      }
      rozbite = true;
      while (i < t.length && t[i] !== ')') i += escape(i) ? 2 : 1;
      i += 1;
      break;
    }
    adresy.push(m);
  };
  const identifikator = (): void => {
    const m = meno().toLowerCase();
    if (t[i] !== '(') return;
    i += 1;
    if (m !== 'url') {
      funkcie.push(m);
      return;
    }
    let p = i;
    while (biely(t[p])) p += 1;
    if (t[p] !== '"' && t[p] !== "'") return adresa();
    i = p + 1;
    adresy.push(retazec(t[p] as string));
  };
  while (i < t.length) {
    komentare();
    const z = t[i];
    if (z === undefined) break;
    if (z === '"' || z === "'") {
      i += 1;
      retazec(z);
    } else if (z === '#' && (vMene(t[i + 1]) || escape(i + 1))) {
      i += 1;
      meno();
    } else if (cisloOd(i)) {
      if (t[i] === '+' || t[i] === '-') i += 1;
      while (cislica(t[i])) i += 1;
      if (t[i] === '.' && cislica(t[i + 1])) for (i += 2; cislica(t[i]); ) i += 1;
      if (/^e$/i.test(t[i] ?? '')) {
        const q = t[i + 1] === '+' || t[i + 1] === '-' ? i + 2 : i + 1;
        if (cislica(t[q])) for (i = q + 1; cislica(t[i]); ) i += 1;
      }
      if (menoOd(i)) meno();
    } else if (z === '-' && t[i + 1] === '-' && t[i + 2] === '>') i += 3;
    else if (z === '<' && t[i + 1] === '!' && t[i + 2] === '-' && t[i + 3] === '-') i += 4;
    else if (z === '@' && menoOd(i + 1)) {
      i += 1;
      pravidla.push(meno().toLowerCase());
    } else if (menoOd(i)) identifikator();
    else i += 1;
  }
  return { adresy, funkcie, pravidla, rozbite };
}
