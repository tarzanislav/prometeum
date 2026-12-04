// Blokový model obsahu v1 (ADR-0011): dokument = verzia schémy + jazyk + bloky. Text je štruktúra, nikdy HTML.
// Content block model v1. The types describe documents that passed parseDocument(); never build them by hand.
import type { Language } from '../languages.ts';

/** Verzia schémy dokumentu. / Document schema version. */
export const SCHEMA_VERSION = 1;

/** Typy blokov v1 (register v registry.ts). / Block types of schema v1. */
export const BLOCK_TYPES = Object.freeze(['paragraph', 'heading', 'list', 'quote', 'image', 'divider'] as const);
export type BlockType = (typeof BLOCK_TYPES)[number];

/** Značky textu v kanonickom poradí (vonkajšia → vnútorná). / Text marks in canonical order, outermost first. */
export const MARKS = Object.freeze(['bold', 'italic', 'sub', 'sup', 'code'] as const);
export type Mark = (typeof MARKS)[number];

/**
 * Limity proti zneužitiu (OWASP A10). Dĺžky sú v kódových jednotkách UTF-16 po normalizácii NFC.
 * Abuse limits; lengths count UTF-16 code units after NFC normalisation.
 */
export const LIMITS = Object.freeze({
  /** bloky v dokumente / blocks per document */
  blocks: 1000,
  /** uzly v jednom vnútornom texte / inline nodes per text flow */
  inlines: 1000,
  /** znaky v jednom textovom úseku / characters per text span */
  textLength: 10_000,
  /** znaky alternatívneho textu / characters of image alt text */
  altLength: 1000,
  /** znaky adresy (aj po zakódovaní) / characters of a URL, also after percent-encoding */
  urlLength: 2048,
  /** znaky id bloku alebo súboru / characters of a block or file id */
  idLength: 64,
  /** položky v jednom zozname / items per list */
  listItems: 500,
  /** úrovne zoznamu vrátane hlavnej / list levels including the top one */
  listDepth: 4,
  /** najväčšia šírka a výška obrázka v pixeloch / maximum image width and height in pixels */
  imageDimension: 16_384,
  /** všetky uzly dokumentu (bloky, položky, vnútorné uzly) / all nodes of a document */
  nodes: 20_000,
  /** všetky znaky dokumentu (texty, alt, adresy) / all characters of a document */
  characters: 500_000,
  /** po toľkých chybách sa overovanie zastaví / validation stops after this many issues */
  issues: 100,
});

/**
 * Vytvorí zmrazený objekt bez prototypu: nič nezdedí z Object.prototype, takže ani jeho znečistenie
 * (prototype pollution) nepridá dokumentu pole. Všetky objekty overeného dokumentu vznikajú takto.
 * Creates a frozen object with a null prototype, so a polluted Object.prototype cannot add fields to it.
 */
export function record<T extends object>(fields: T): Readonly<T> {
  return Object.freeze(Object.assign(Object.create(null) as T, fields));
}

/** Textový úsek; značky sú jedinečné a v kanonickom poradí. / A text span; marks are unique and canonically ordered. */
export interface TextSpan {
  readonly type: 'text';
  readonly text: string;
  readonly marks?: readonly Mark[];
}

/** Zalomenie riadka (<br>). / A line break. */
export interface LineBreak {
  readonly type: 'break';
}

/** Odkaz s overenou adresou; odkazy sa nevnárajú. / A link with a validated href; links never nest. */
export interface Link {
  readonly type: 'link';
  readonly href: string;
  readonly content: readonly LinkInline[];
}

export type LinkInline = TextSpan | LineBreak;
export type Inline = TextSpan | LineBreak | Link;
/** Vnútorný text – nikdy prázdny. / Inline content; never blank. */
export type InlineContent = readonly Inline[];

export interface ParagraphBlock {
  readonly id: string;
  readonly type: 'paragraph';
  readonly content: InlineContent;
}

/** Nadpis úrovne 2–4; h1 patrí šablóne stránky. / Heading levels 2–4; h1 belongs to the page template. */
export interface HeadingBlock {
  readonly id: string;
  readonly type: 'heading';
  readonly level: 2 | 3 | 4;
  readonly content: InlineContent;
}

export interface List {
  readonly ordered: boolean;
  readonly items: readonly ListItem[];
}

export interface ListItem {
  readonly content: InlineContent;
  /** vnorený zoznam (najviac LIMITS.listDepth úrovní) / nested list */
  readonly list?: List;
}

export interface ListBlock extends List {
  readonly id: string;
  readonly type: 'list';
}

export interface QuoteBlock {
  readonly id: string;
  readonly type: 'quote';
  readonly content: InlineContent;
  readonly source?: InlineContent;
}

interface ImageBase {
  readonly id: string;
  readonly type: 'image';
  /** id súboru v úložisku; adresu dodá kontext renderera / storage file id, resolved by the render context */
  readonly file: string;
  readonly width: number;
  readonly height: number;
  readonly caption?: InlineContent;
}

/** Obrázok má alternatívny text, alebo je výslovne dekoratívny. / An image has alt text or is explicitly decorative. */
export type ImageBlock = ImageBase & ({ readonly alt: string } | { readonly decorative: true });

export interface DividerBlock {
  readonly id: string;
  readonly type: 'divider';
}

export type Block = ParagraphBlock | HeadingBlock | ListBlock | QuoteBlock | ImageBlock | DividerBlock;

/** Overený dokument (hlboko zmrazený). / A validated, deeply frozen document. */
export interface ContentDocument {
  readonly schema: typeof SCHEMA_VERSION;
  readonly language: Language;
  readonly blocks: readonly Block[];
}
