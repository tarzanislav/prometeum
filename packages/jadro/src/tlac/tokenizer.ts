// Tokenizér HTML pre bránu tlače a kontroly statických stránok (ADR-0016, bod 7) – nie regulárne výrazy nad celým
// dokumentom. Dva režimy: „prísny“ prijme len presne to, čo zapíše HtmlWriter (atribúty v úvodzovkách, päť
// escapovaných znakov, bez komentárov) – medzi naším čítaním a prehliadačom tak nemôže vzniknúť rozdiel; „voľný“
// číta ručne písané stránky zo site/ podľa pravidiel tokenizácie WHATWG HTML (úvodzovky, komentáre, RCDATA), aby
// kontrola videla každú značku, ktorú uvidí prehliadač. Lineárny čas: len indexOf a prechod po znakoch.
// HTML tokenizer for the print gate and the static-site checks. Strict mode accepts exactly HtmlWriter output;
// lenient mode follows the WHATWG tokenizer closely enough to see every tag a browser sees. Linear time.

/** Atribút: meno malými písmenami a hodnota po dekódovaní entít. / Lower-case name and decoded value. */
export type HtmlAttribute = readonly [name: string, value: string];

export type HtmlToken =
  | { readonly typ: 'doctype'; readonly text: string }
  | { readonly typ: 'zaciatok'; readonly meno: string; readonly atributy: readonly HtmlAttribute[] }
  | { readonly typ: 'koniec'; readonly meno: string }
  | { readonly typ: 'text'; readonly text: string }
  | { readonly typ: 'komentar' };

/** Výsledok; pri chybe len kód a pozícia (nikdy obsah dokumentu). / The result; errors carry no document data. */
export type TokenizeResult =
  | { readonly ok: true; readonly tokeny: readonly HtmlToken[] }
  | { readonly ok: false; readonly kod: 'html.syntax' | 'html.entity'; readonly pozicia: number };

// Prvky, ktorých obsah prehliadač nečíta ako značky (noscript pri zapnutých skriptoch – Strážca N1).
// Elements whose content is not parsed as markup (noscript with scripting enabled).
const RAWTEXT = new Set(['script', 'style', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript']);
const RCDATA = new Set(['title', 'textarea']);
const STRICT_ENTITIES = new Map([
  ['&amp;', '&'],
  ['&lt;', '<'],
  ['&gt;', '>'],
  ['&quot;', '"'],
  ['&#39;', "'"],
]);
// Voľný režim: číselné odkazy a pár mien, ktoré menia význam adresy (dvojbodka, tabulátor, nový riadok, lomka).
// Lenient mode decodes numeric references and the few names that can change a URL; other names are reported.
const NAMED = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
  ['nbsp', ' '],
  ['colon', ':'],
  ['tab', '\t'],
  ['newline', '\n'],
  ['sol', '/'],
]);
// Bez bodkočiarky prehliadač v atribúte dekóduje len staré mená; z nich adresu nezmení žiadne okrem týchto.
const LEGACY = new Set(['amp', 'lt', 'gt', 'quot']);

const isSpace = (c: string): boolean => c === ' ' || c === '\n' || c === '\t' || c === '\r' || c === '\f';
const isAsciiLetter = (c: string): boolean => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
const STRICT_NAME = /^[a-z][a-z0-9]*$/;
const STRICT_ATTRIBUTE = /^[a-z][a-z0-9-]*$/;

class Stop {
  readonly kod: 'html.syntax' | 'html.entity';
  readonly pozicia: number;
  constructor(kod: 'html.syntax' | 'html.entity', pozicia: number) {
    this.kod = kod;
    this.pozicia = pozicia;
  }
}

/**
 * Rozloží HTML na tokeny. Prísny režim (`prisny = true`) odmietne čokoľvek, čo HtmlWriter nevytvorí; voľný číta
 * aj ručne písané HTML. Nikdy nevyhodí výnimku. / Splits HTML into tokens; never throws.
 */
export function tokenizeHtml(html: string, prisny: boolean): TokenizeResult {
  try {
    return { ok: true, tokeny: prisny ? strict(html) : lenient(html) };
  } catch (error) {
    if (error instanceof Stop) return { ok: false, kod: error.kod, pozicia: error.pozicia };
    throw error;
  }
}

// ——— Prísny režim: presne gramatika HtmlWriter. / Strict mode: exactly the HtmlWriter grammar. ———

function strict(html: string): HtmlToken[] {
  const tokens: HtmlToken[] = [];
  const length = html.length;
  let i = 0;
  if (html.startsWith('<!doctype html>')) {
    tokens.push({ typ: 'doctype', text: 'html' });
    i = 15;
  }
  while (i < length) {
    const lt = html.indexOf('<', i);
    const end = lt === -1 ? length : lt;
    if (end > i) tokens.push({ typ: 'text', text: strictText(html, i, end) });
    if (lt === -1) break;
    const gt = html.indexOf('>', lt + 1);
    if (gt === -1) throw new Stop('html.syntax', lt);
    tokens.push(strictTag(html, lt, gt));
    i = gt + 1;
  }
  return tokens;
}

/** Text a hodnota atribútu: bez < > " ' a & len ako jedna z piatich entít. / Escaped text or attribute value. */
function strictText(html: string, start: number, end: number): string {
  // Hľadá sa len v úseku – indexOf nad celým dokumentom by pri mnohých hodnotách bol kvadratický.
  // Search within the span only: indexOf over the whole document would be quadratic for many values.
  const span = html.slice(start, end);
  let out = '';
  let i = 0;
  while (i < span.length) {
    const amp = span.indexOf('&', i);
    const stop = amp === -1 ? span.length : amp;
    const chunk = span.slice(i, stop);
    if (/[<>"']/.test(chunk)) throw new Stop('html.syntax', start + i);
    out += chunk;
    if (stop === span.length) break;
    const semicolon = span.indexOf(';', amp);
    const entity = semicolon === -1 || semicolon - amp > 6 ? undefined : STRICT_ENTITIES.get(span.slice(amp, semicolon + 1));
    if (entity === undefined) throw new Stop('html.entity', start + amp);
    out += entity;
    i = semicolon + 1;
  }
  return out;
}

function strictTag(html: string, lt: number, gt: number): HtmlToken {
  const inner = html.slice(lt + 1, gt);
  if (inner.startsWith('/')) {
    const meno = inner.slice(1);
    if (!STRICT_NAME.test(meno)) throw new Stop('html.syntax', lt);
    return { typ: 'koniec', meno };
  }
  const space = inner.indexOf(' ');
  const meno = space === -1 ? inner : inner.slice(0, space);
  if (!STRICT_NAME.test(meno)) throw new Stop('html.syntax', lt);
  const atributy: HtmlAttribute[] = [];
  let i = space === -1 ? inner.length : space;
  while (i < inner.length) {
    // Presne: medzera, meno, =", hodnota, ". / Exactly: space, name, =", value, ".
    const equals = inner.indexOf('="', i);
    if (inner[i] !== ' ' || equals === -1) throw new Stop('html.syntax', lt + 1 + i);
    const name = inner.slice(i + 1, equals);
    const close = inner.indexOf('"', equals + 2);
    if (!STRICT_ATTRIBUTE.test(name) || close === -1) throw new Stop('html.syntax', lt + 1 + i);
    atributy.push([name, strictText(html, lt + 1 + equals + 2, lt + 1 + close)]);
    i = close + 1;
  }
  return { typ: 'zaciatok', meno, atributy };
}

// ——— Voľný režim: tokenizácia podľa WHATWG v rozsahu, ktorý kontrola potrebuje. / Lenient WHATWG-style mode. ———

function lenient(html: string): HtmlToken[] {
  const tokens: HtmlToken[] = [];
  const length = html.length;
  let i = 0;
  let text = 0;
  const flush = (end: number): void => {
    if (end > text) tokens.push({ typ: 'text', text: html.slice(text, end) });
  };
  while (i < length) {
    const lt = html.indexOf('<', i);
    if (lt === -1) break;
    const next = html.charAt(lt + 1);
    if (html.startsWith('<!--', lt)) {
      flush(lt);
      i = commentEnd(html, lt);
      tokens.push({ typ: 'komentar' });
    } else if (next === '!' || next === '?') {
      flush(lt);
      const gt = html.indexOf('>', lt + 2);
      if (gt === -1) throw new Stop('html.syntax', lt);
      const body = html.slice(lt + 2, gt);
      tokens.push(next === '!' && /^doctype(?:\s|$)/i.test(body) ? { typ: 'doctype', text: body.slice(7).trim().toLowerCase() } : { typ: 'komentar' });
      i = gt + 1;
    } else if (next === '/' && isAsciiLetter(html.charAt(lt + 2))) {
      flush(lt);
      const tag = readTag(html, lt + 2);
      tokens.push({ typ: 'koniec', meno: tag.meno });
      i = tag.end;
    } else if (next === '/') {
      // „</>“ prehliadač zahodí, „</ …>“ je falošný komentár. / "</>" is dropped, "</ …>" is a bogus comment.
      flush(lt);
      const gt = html.indexOf('>', lt + 2);
      if (gt === -1) throw new Stop('html.syntax', lt);
      i = gt + 1;
    } else if (isAsciiLetter(next)) {
      flush(lt);
      const tag = readTag(html, lt + 1);
      tokens.push({ typ: 'zaciatok', meno: tag.meno, atributy: tag.atributy });
      i = tag.end;
      if (RAWTEXT.has(tag.meno) || RCDATA.has(tag.meno) || tag.meno === 'plaintext') {
        const close = tag.meno === 'plaintext' ? length : closingTag(html, i, tag.meno);
        if (close > i) tokens.push({ typ: 'text', text: html.slice(i, close) });
        i = close;
      }
    } else {
      i = lt + 1;
      continue;
    }
    text = i;
  }
  flush(length);
  return tokens;
}

/** Koniec komentára vrátane „<!-->“, „<!--->“ a „--!>“; neukončený = chyba. / End of a comment. */
function commentEnd(html: string, lt: number): number {
  if (html.startsWith('<!-->', lt)) return lt + 5;
  if (html.startsWith('<!--->', lt)) return lt + 6;
  const a = html.indexOf('-->', lt + 4);
  const b = html.indexOf('--!>', lt + 4);
  if (a === -1 && b === -1) throw new Stop('html.syntax', lt);
  return a !== -1 && (b === -1 || a < b) ? a + 3 : b + 4;
}

/** Pozícia „</meno“ nasledovaného medzerou, „/“ alebo „>“ (bez ohľadu na veľkosť písmen). / Closing tag position. */
function closingTag(html: string, from: number, name: string): number {
  let at = html.indexOf('</', from);
  while (at !== -1) {
    const after = html.charAt(at + 2 + name.length);
    const same = html.slice(at + 2, at + 2 + name.length).toLowerCase() === name;
    if (same && (after === '' || after === '>' || after === '/' || isSpace(after))) return at;
    at = html.indexOf('</', at + 2);
  }
  return html.length;
}

interface Tag {
  readonly meno: string;
  readonly atributy: HtmlAttribute[];
  readonly end: number;
}

/** Meno a atribúty značky od prvého znaku mena po „>“. / Name and attributes up to the closing ">". */
function readTag(html: string, start: number): Tag {
  const length = html.length;
  let i = start;
  while (i < length && !isSpace(html.charAt(i)) && html.charAt(i) !== '/' && html.charAt(i) !== '>') i += 1;
  const meno = html.slice(start, i).toLowerCase();
  const atributy: HtmlAttribute[] = [];
  for (;;) {
    while (i < length && (isSpace(html.charAt(i)) || html.charAt(i) === '/')) i += 1;
    if (i >= length) throw new Stop('html.syntax', start);
    if (html.charAt(i) === '>') return { meno, atributy, end: i + 1 };
    const nameStart = i;
    i += 1; // prvý znak mena môže byť aj „=“ / the first character of a name may even be "="
    while (i < length && !isSpace(html.charAt(i)) && !'/>='.includes(html.charAt(i))) i += 1;
    const name = html.slice(nameStart, i).toLowerCase();
    while (i < length && isSpace(html.charAt(i))) i += 1;
    let value = '';
    if (html.charAt(i) === '=') {
      i += 1;
      while (i < length && isSpace(html.charAt(i))) i += 1;
      const quote = html.charAt(i);
      if (quote === '"' || quote === "'") {
        const close = html.indexOf(quote, i + 1);
        if (close === -1) throw new Stop('html.syntax', nameStart);
        value = html.slice(i + 1, close);
        i = close + 1;
      } else {
        const valueStart = i;
        while (i < length && !isSpace(html.charAt(i)) && html.charAt(i) !== '>') i += 1;
        value = html.slice(valueStart, i);
      }
    }
    atributy.push([name, decodeLenient(value, nameStart)]);
  }
}

/**
 * Dekóduje číselné odkazy, mená z NAMED a bez bodkočiarky len amp, lt, gt, quot (ako prehliadač v atribúte).
 * Iná pomenovaná entita s bodkočiarkou je chyba – mohla by zmeniť adresu. / Decodes references like a browser
 * would in an attribute value; any other named reference ending with ";" is an error.
 */
function decodeLenient(value: string, position: number): string {
  if (!value.includes('&')) return value;
  // Číselné odkazy s ľubovoľným počtom číslic (aj nuly na začiatku) – prehliadač ich dekóduje všetky (Strážca N1).
  // Numeric references of any length, as browsers decode them; values above U+10FFFF become U+FFFD.
  return value.replace(/&(#[0-9]+;?|#[xX][0-9a-fA-F]+;?|[A-Za-z][A-Za-z0-9]{0,31};?)/g, (match: string, body: string) => {
    if (body.startsWith('#')) {
      const hex = body[1] === 'x' || body[1] === 'X';
      const code = Number.parseInt(body.slice(hex ? 2 : 1).replace(';', ''), hex ? 16 : 10);
      return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : '\uFFFD';
    }
    const terminated = body.endsWith(';');
    const name = (terminated ? body.slice(0, -1) : body).toLowerCase();
    const decoded = NAMED.get(name);
    if (terminated) {
      if (decoded === undefined) throw new Stop('html.entity', position);
      return decoded;
    }
    return LEGACY.has(name) && decoded !== undefined ? decoded : match;
  });
}
