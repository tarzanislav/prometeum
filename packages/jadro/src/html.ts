// Bezpečné skladanie HTML: len povolené značky a atribúty, text aj hodnoty atribútov sa vždy escapujú,
// atribúty sú vždy v úvodzovkách a vnorenie sa kontroluje. Surové HTML sa sem nedá vložiť (ADR-0002).
// Safe-by-construction HTML writer: allowlisted tags and attributes, every value escaped and quoted, nesting checked.

const CONTAINER_TAGS = [
  'p', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'blockquote', 'figure', 'figcaption',
  'a', 'strong', 'em', 'code', 'sub', 'sup',
] as const;
const VOID_TAGS = ['br', 'hr', 'img'] as const;
const ATTRIBUTE_NAMES = ['id', 'href', 'rel', 'src', 'alt', 'width', 'height', 'loading', 'decoding', 'fetchpriority'] as const;

export type ContainerTag = (typeof CONTAINER_TAGS)[number];
export type VoidTag = (typeof VOID_TAGS)[number];
export type AttributeName = (typeof ATTRIBUTE_NAMES)[number];
export type Attribute = readonly [name: AttributeName, value: string];

const SPECIAL = /[&<>"']/g;

/**
 * Escapuje znaky & < > " ' – bezpečné pre text aj pre hodnotu atribútu v úvodzovkách.
 * Escapes & < > " ' so the result is safe both as text and inside a double-quoted attribute value.
 */
export function escapeHtml(value: string): string {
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

function serialize(attributes: readonly Attribute[]): string {
  let out = '';
  for (const [name, value] of attributes) {
    if (!(ATTRIBUTE_NAMES as readonly string[]).includes(name)) throw new Error('HtmlWriter: attribute not allowed');
    out += ` ${name}="${escapeHtml(value)}"`;
  }
  return out;
}

/** Zapisovač HTML fragmentu; výsledok je vždy dobre vnorený. / Writes a well-formed HTML fragment. */
export class HtmlWriter {
  readonly #parts: string[] = [];
  readonly #open: ContainerTag[] = [];

  open(tag: ContainerTag, attributes: readonly Attribute[] = []): void {
    if (!(CONTAINER_TAGS as readonly string[]).includes(tag)) throw new Error('HtmlWriter: tag not allowed');
    this.#parts.push(`<${tag}${serialize(attributes)}>`);
    this.#open.push(tag);
  }

  close(tag: ContainerTag): void {
    if (this.#open.pop() !== tag) throw new Error('HtmlWriter: mismatched closing tag');
    this.#parts.push(`</${tag}>`);
  }

  /** Prázdny prvok (br, hr, img). / A void element. */
  empty(tag: VoidTag, attributes: readonly Attribute[] = []): void {
    if (!(VOID_TAGS as readonly string[]).includes(tag)) throw new Error('HtmlWriter: tag not allowed');
    this.#parts.push(`<${tag}${serialize(attributes)}>`);
  }

  text(value: string): void {
    this.#parts.push(escapeHtml(value));
  }

  toString(): string {
    if (this.#open.length > 0) throw new Error('HtmlWriter: unclosed tag');
    return this.#parts.join('');
  }
}
