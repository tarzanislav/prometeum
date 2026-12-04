// Bezpečné skladanie HTML: len povolené značky a atribúty, text aj hodnoty atribútov sa vždy escapujú,
// atribúty sú vždy v úvodzovkách a vnorenie sa kontroluje. Surové HTML sa sem nedá vložiť (ADR-0002).
// Safe-by-construction HTML writer: allowlisted tags and attributes, every value escaped and quoted, nesting checked.

export const CONTAINER_TAGS = [
  'p', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'blockquote', 'figure', 'figcaption',
  'a', 'strong', 'em', 'code', 'sub', 'sup',
] as const;
export const VOID_TAGS = ['br', 'hr', 'img'] as const;
export const ATTRIBUTE_NAMES = ['id', 'href', 'rel', 'src', 'alt', 'width', 'height', 'loading', 'decoding', 'fetchpriority'] as const;

// Kostra stránky (šablóna stránky, ADR-0013) – povolené len v zapisovači z HtmlWriter.page(), nikdy v blokoch.
// Stránka portálu (ADR-0015, ADR-0016) pridáva štruktúru sekcií: orientačné body (header, section, aside),
// karty (article, div, span), ponuku bez JS (details, summary), tabuľky materiálov a kalendára, otváracie hodiny
// (dl) a dátumy (time). Atribúty: jazyk odkazu (hreflang), prístupné mená a stavy (aria-*), povrch témy
// (data-povrch), posuvná oblasť tabuľky (role, tabindex), hlavičky tabuliek (scope), dátum (datetime) a prednačítanie
// písma (as, crossorigin). Nič z toho nespúšťa kód ani nenačíta cudzí zdroj; hodnoty dosadzuje len renderer.
// Page shell tags and attributes, allowed only in a writer from HtmlWriter.page(), never in block output; the portal
// page adds landmarks, cards, a script-free menu, tables, opening hours, dates and the matching attributes.
export const PAGE_CONTAINER_TAGS = [
  'html', 'head', 'title', 'body', 'nav', 'main', 'footer', 'h1',
  'header', 'section', 'aside', 'article', 'div', 'span', 'details', 'summary',
  'table', 'caption', 'thead', 'tbody', 'tr', 'th', 'td', 'dl', 'dt', 'dd', 'time',
] as const;
export const PAGE_VOID_TAGS = ['meta', 'link'] as const;
export const PAGE_ATTRIBUTE_NAMES = [
  'lang', 'charset', 'name', 'content', 'type', 'class',
  'hreflang', 'aria-label', 'aria-labelledby', 'aria-current', 'aria-hidden', 'data-povrch',
  'role', 'tabindex', 'scope', 'datetime', 'as', 'crossorigin',
] as const;

export type ContainerTag = (typeof CONTAINER_TAGS)[number];
export type VoidTag = (typeof VOID_TAGS)[number];
export type AttributeName = (typeof ATTRIBUTE_NAMES)[number];
export type Attribute = readonly [name: AttributeName, value: string];
export type PageContainerTag = (typeof PAGE_CONTAINER_TAGS)[number];
export type PageVoidTag = (typeof PAGE_VOID_TAGS)[number];
export type PageAttribute = readonly [name: AttributeName | (typeof PAGE_ATTRIBUTE_NAMES)[number], value: string];

/** Druh zapisovača: fragment (bloky) alebo celá stránka. / Writer kind: a fragment (blocks) or a whole page. */
export type WriterKind = 'fragment' | 'page';
type ContainerOf<K extends WriterKind> = K extends 'page' ? ContainerTag | PageContainerTag : ContainerTag;
type VoidOf<K extends WriterKind> = K extends 'page' ? VoidTag | PageVoidTag : VoidTag;
type AttributeOf<K extends WriterKind> = K extends 'page' ? PageAttribute : Attribute;

interface Profile {
  readonly containers: readonly string[];
  readonly voids: readonly string[];
  readonly attributes: readonly string[];
}

const FRAGMENT: Profile = Object.freeze({
  containers: Object.freeze([...CONTAINER_TAGS]),
  voids: Object.freeze([...VOID_TAGS]),
  attributes: Object.freeze([...ATTRIBUTE_NAMES]),
});
const PAGE: Profile = Object.freeze({
  containers: Object.freeze([...CONTAINER_TAGS, ...PAGE_CONTAINER_TAGS]),
  voids: Object.freeze([...VOID_TAGS, ...PAGE_VOID_TAGS]),
  attributes: Object.freeze([...ATTRIBUTE_NAMES, ...PAGE_ATTRIBUTE_NAMES]),
});

/**
 * Povolené značky a atribúty – jediný zdroj pravdy aj pre bránu tlače (ADR-0016 bod 7). `fragment` = bloky,
 * `page` = celá stránka (fragment + kostra). Hlboko zmrazené. / The allowlists, shared with the print gate.
 */
export const HTML_ALLOWLIST = Object.freeze({
  fragment: Object.freeze({ containers: FRAGMENT.containers, voids: FRAGMENT.voids, attributes: FRAGMENT.attributes }),
  page: Object.freeze({ containers: PAGE.containers, voids: PAGE.voids, attributes: PAGE.attributes }),
});

const SPECIAL = /[&<>"']/g;

/**
 * Escapuje znaky & < > " ' – bezpečné pre text aj pre hodnotu atribútu v úvodzovkách.
 * Escapes & < > " ' so the result is safe both as text and inside a double-quoted attribute value.
 */
export function escapeHtml(value: string): string {
  // Obrana do hĺbky: iný typ než reťazec (napr. objekt s vlastnou replace()) sa nesmie dostať do výstupu.
  if (typeof value !== 'string') throw new TypeError('escapeHtml expects a string');
  return value.replace(SPECIAL, escapeChar);
}

function escapeChar(char: string): string {
  switch (char) {
    case '&':
      return '&amp;';
    case '<':
      return '&lt;';
    case '>':
      return '&gt;';
    case '"':
      return '&quot;';
    default:
      return '&#39;';
  }
}

function serialize(attributes: readonly (readonly [name: string, value: string])[], allowed: readonly string[]): string {
  let out = '';
  for (const [name, value] of attributes) {
    if (!allowed.includes(name)) throw new Error('HtmlWriter: attribute not allowed');
    out += ` ${name}="${escapeHtml(value)}"`;
  }
  return out;
}

/**
 * Zapisovač HTML; výsledok je vždy dobre vnorený. `new HtmlWriter()` píše fragment (bloky), `HtmlWriter.page()`
 * celú stránku s kostrou. Metóda na surové HTML neexistuje – pripojiť sa dá len iný uzavretý fragment.
 * Writes well-formed HTML: a fragment by default, a whole page from HtmlWriter.page(). There is no raw-HTML method;
 * only another closed fragment writer can be appended.
 */
export class HtmlWriter<K extends WriterKind = 'fragment'> {
  readonly #parts: string[] = [];
  readonly #open: string[] = [];
  #profile: Profile = FRAGMENT;

  /** Zapisovač celej stránky: začne <!doctype html> a povolí aj značky kostry. / A writer for a whole page. */
  static page(): HtmlWriter<'page'> {
    const out = new HtmlWriter<'page'>();
    out.#profile = PAGE;
    out.#parts.push('<!doctype html>');
    return out;
  }

  open(tag: ContainerOf<K>, attributes: readonly AttributeOf<K>[] = []): void {
    if (!this.#profile.containers.includes(tag)) throw new Error('HtmlWriter: tag not allowed');
    this.#parts.push(`<${tag}${serialize(attributes, this.#profile.attributes)}>`);
    this.#open.push(tag);
  }

  close(tag: ContainerOf<K>): void {
    if (this.#open.pop() !== tag) throw new Error('HtmlWriter: mismatched closing tag');
    this.#parts.push(`</${tag}>`);
  }

  /** Prázdny prvok (br, hr, img; v stránke aj meta, link). / A void element. */
  empty(tag: VoidOf<K>, attributes: readonly AttributeOf<K>[] = []): void {
    if (!this.#profile.voids.includes(tag)) throw new Error('HtmlWriter: tag not allowed');
    this.#parts.push(`<${tag}${serialize(attributes, this.#profile.attributes)}>`);
  }

  text(value: string): void {
    this.#parts.push(escapeHtml(value));
  }

  /**
   * Pripojí obsah iného uzavretého fragmentu. Číta jeho vnútorné časti (nie toString(), ktorý by podtrieda mohla
   * prepísať), takže sa pripojí len to, čo vzniklo cez bezpečné metódy. Stránku pripojiť nemožno.
   * Appends another closed fragment writer by reading its private parts, never its (overridable) toString().
   */
  append(fragment: HtmlWriter): void {
    if (fragment.#profile !== FRAGMENT) throw new Error('HtmlWriter: only a fragment can be appended');
    if (fragment.#open.length > 0) throw new Error('HtmlWriter: unclosed tag');
    this.#parts.push(...fragment.#parts);
  }

  toString(): string {
    if (this.#open.length > 0) throw new Error('HtmlWriter: unclosed tag');
    return this.#parts.join('');
  }
}
