// Sloty – overenie jednotlivých hodnôt stránky a webu (texty, odkazy, obrázky, položky, dotazy). Každý slot
// hodnotu prečíta raz, chybu nahlási so stabilným kódom a vráti nový zmrazený objekt bez prototypu.
// Slots validate single values; each reads its input once, reports stable codes and returns frozen null-prototype data.
import { parseContent } from '../blocks/inline.ts';
import { LIMITS, record } from '../blocks/model.ts';
import type { InlineContent } from '../blocks/model.ts';
import { HIDDEN_CHARACTER, isInvisible } from '../blocks/unicode.ts';
import { parseHref } from '../blocks/url.ts';
import { asArray, asBoolean, asText, element, field, isIdentifier } from '../blocks/validator.ts';
import type { InputRecord } from '../blocks/validator.ts';
import { LANGUAGES } from '../languages.ts';
import type { Language } from '../languages.ts';
import type { Checker } from './checker.ts';
import { BUTTON_KINDS, ICONS, PAGE_LIMITS, QUERY_ORDERS, SURFACES } from './model.ts';
import type {
  Button,
  Icon,
  Item,
  LinkItem,
  Localized,
  LocalizedContent,
  LocalizedText,
  PageImage,
  PageIssueCode,
  PageLink,
  Query,
  QuerySource,
  Surface,
} from './model.ts';

/** Overí jednu hodnotu; undefined = chyba už je nahlásená. / Validates one value; undefined means reported. */
export type Slot<T> = (c: Checker, value: unknown, path: string) => T | undefined;

/** Všetky polia povinne vymenované, nepovinné môžu byť undefined. / Every key listed; optional ones may be undefined. */
export type Loose<T> = { readonly [K in keyof T]-?: T[K] | undefined };

/**
 * Zmrazený objekt bez prototypu bez nedefinovaných polí. Volá sa len vtedy, keď overenie nenahlásilo chybu –
 * povinné polia sú potom definované (need() inak hlási field.missing).
 * Builds a frozen null-prototype object without undefined fields; only called when no issue was reported.
 */
export function compact(fields: object): object {
  const result: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const [key, value] of Object.entries(fields)) if (value !== undefined) result[key] = value;
  return Object.freeze(result);
}

/**
 * Čítanie polí objektu: každé pole sa prečíta najviac raz (hodnota sa zapamätá), zdedené sa ignorujú a pole
 * s hodnotou undefined chýba – rovnako pre has(), need() aj may().
 * Reads each own field at most once (the value is cached); inherited fields are ignored, undefined means absent.
 */
export class Fields {
  readonly #c: Checker;
  readonly #input: InputRecord;
  readonly #path: string;
  readonly #values = new Map<string, unknown>();

  constructor(c: Checker, input: InputRecord, path: string) {
    this.#c = c;
    this.#input = input;
    this.#path = path;
  }

  #value(key: string): unknown {
    if (!this.#values.has(key)) this.#values.set(key, field(this.#input, key));
    return this.#values.get(key);
  }

  /** Je pole prítomné? / Is the field present? */
  has(key: string): boolean {
    return this.#value(key) !== undefined;
  }

  need<T>(key: string, slot: Slot<T>): T | undefined {
    const value = this.#value(key);
    if (value === undefined) return this.#c.report(`${this.#path}/${key}`, 'field.missing');
    return slot(this.#c, value, `${this.#path}/${key}`);
  }

  /** Nepovinné pole; `allowed = false` = pole sem nepatrí (iný variant, stĺpec…). / Optional, or not allowed here. */
  may<T>(key: string, slot: Slot<T>, allowed = true): T | undefined {
    const value = this.#value(key);
    if (value === undefined) return undefined;
    if (!allowed) return this.#c.report(`${this.#path}/${key}`, 'section.fieldNotAllowed');
    return slot(this.#c, value, `${this.#path}/${key}`);
  }
}

/** Objekt s pevným zoznamom polí. / An object with a fixed list of fields. */
export function object<T extends object>(allowed: readonly string[], read: (f: Fields, c: Checker, path: string) => Loose<T>): Slot<T> {
  const fields = Object.freeze([...allowed]);
  return (c, value, path) => {
    const input = c.object(value, path);
    if (!input) return undefined;
    const before = c.count;
    c.size(1, 0);
    c.fields(input, path, fields);
    const result = read(new Fields(c, input, path), c, path);
    return c.count === before ? (compact(result) as T) : undefined;
  };
}

/** Hodnota z vymenovaného zoznamu (len vlastné reťazce zoznamu). / A value from an allowlist. */
export function oneOf<const T extends string>(allowed: readonly T[]): Slot<T> {
  const list = Object.freeze([...allowed]);
  return (c, value, path) => {
    if (typeof value !== 'string') return c.report(path, 'type.notString');
    return (list as readonly string[]).includes(value) ? (value as T) : c.report(path, 'option.invalid');
  };
}

export const bool: Slot<boolean> = (c, value, path) => c.block((v) => asBoolean(v, value, path));

/** −0 ako 0: JSON zapíše −0 ako 0, výsledok tak ostane rovnaký aj po ceste cez JSON. / Canonical zero. */
export function canonical(value: number): number {
  return value === 0 ? 0 : value;
}

/** Celé číslo v rozsahu. / A safe integer within the range. */
export function integer(min: number, max: number, code: PageIssueCode = 'number.invalid'): Slot<number> {
  return (c, value, path) => {
    const valid = typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
    return valid ? canonical(value) : c.report(path, code);
  };
}

/** Id (súboru, stránky, rubriky, skupiny) podľa pravidiel id bloku. / An id with the block id syntax. */
export function identifier(code: PageIssueCode): Slot<string> {
  return (c, value, path) => (isIdentifier(value) ? value : c.report(path, code));
}

/** Jednoriadkový text (pravidlá ADR-0011) – neviditeľný text je prázdny. / Single-line text; invisible means empty. */
export function plainText(max: number, empty: PageIssueCode = 'text.empty'): Slot<string> {
  return (c, value, path) => {
    const text = c.block((v) => asText(v, value, path, max));
    return text !== undefined && isInvisible(text) ? c.report(path, empty) : text;
  };
}

/** Prísny text bez skrytých a formátovacích znakov (ako názov portálu). / Strict text without hidden characters. */
export function strictText(max: number): Slot<string> {
  const text = plainText(max);
  return (c, value, path) => {
    const result = text(c, value, path);
    return result !== undefined && HIDDEN_CHARACTER.test(result) ? c.report(path, 'text.forbiddenChar') : result;
  };
}

/**
 * Lokalizovaná hodnota `{ sk?, cs?, en? }`: len jazyky portálu, predvolený povinný, výstup v poradí LANGUAGES.
 * A localized value: only the portal's languages, the default one required, output in LANGUAGES order.
 */
export function localized<T>(slot: Slot<T>): Slot<Localized<T>> {
  return (c, value, path) => {
    const input = c.object(value, path);
    if (!input) return undefined;
    const before = c.count;
    c.fields(input, path, LANGUAGES);
    const result: { [L in Language]?: T } = {};
    for (const language of LANGUAGES) {
      const item = field(input, language);
      if (item === undefined) {
        if (language === c.context.defaultLanguage) c.report(`${path}/${language}`, 'language.defaultMissing');
      } else if (!c.context.languages.includes(language)) {
        c.report(`${path}/${language}`, 'language.notInPortal');
      } else {
        const parsed = slot(c, item, `${path}/${language}`);
        if (parsed !== undefined) result[language] = parsed;
      }
    }
    return c.count === before ? record(result) : undefined;
  };
}

/** Vnútorný text ADR-0011; odkazy „#…“ sa overia voči kotvám stránky. / ADR-0011 inline content. */
const inline: Slot<InlineContent> = (c, value, path) => {
  const content = c.block((v) => parseContent(v, value, path));
  if (content) visitLinks(c, content, path);
  return content;
};

/** Zapamätá si odkazy „#…“ vo vnútornom texte. / Collects fragment links of inline content. */
export function visitLinks(c: Checker, content: InlineContent, path: string): void {
  content.forEach((node, index) => {
    if (node.type === 'link') c.fragment(node.href, `${path}/${index}/href`);
  });
}

export const title: Slot<LocalizedText> = localized(plainText(PAGE_LIMITS.titleLength));
export const label: Slot<LocalizedText> = localized(plainText(PAGE_LIMITS.labelLength));
export const content: Slot<LocalizedContent> = localized(inline);
export const icon: Slot<Icon> = oneOf(ICONS);

/** Adresa podľa ADR-0011 (url.ts). / A URL checked by the ADR-0011 grammar. */
function href(c: Checker, value: string, path: string): string | undefined {
  const result = parseHref(value);
  if (!result.ok) return c.report(path, result.code);
  c.size(0, result.url.length);
  c.fragment(result.url, path);
  return result.url;
}

const PAGE_LINK_FIELDS = Object.freeze(['stranka']);

/** Odkaz: adresa ADR-0011 (aj `#s-<id>`), alebo `{ stranka: <id> }`. / A URL or an internal page. */
export const link: Slot<PageLink> = (c, value, path) => {
  if (typeof value === 'string') return href(c, value, path);
  const input = c.object(value, path);
  if (!input) return undefined;
  const before = c.count;
  c.fields(input, path, PAGE_LINK_FIELDS);
  // Existenciu stránky overí až tlač (stránky sa menia nezávisle). / Existence is checked when printing.
  const stranka = new Fields(c, input, path).need('stranka', identifier('link.pageInvalid'));
  return stranka !== undefined && c.count === before ? record({ stranka }) : undefined;
};

export const linkItem: Slot<LinkItem> = object<LinkItem>(['odkaz', 'text'], (f) => ({
  odkaz: f.need('odkaz', link),
  text: f.need('text', label),
}));

export const button: Slot<Button> = object<Button>(['odkaz', 'text', 'druh'], (f) => ({
  odkaz: f.need('odkaz', link),
  text: f.need('text', label),
  druh: f.may('druh', oneOf(BUTTON_KINDS)),
}));

/** Zoznam s počtom položiek v rozsahu. / A list with a bounded number of entries. */
export function list<T>(slot: Slot<T>, min: number, max: number): Slot<readonly T[]> {
  return (c, value, path) => {
    const items = c.block((v) => asArray(v, value, path));
    if (!items) return undefined;
    const length = items.length;
    // Počet sa kontroluje pred prechodom – obrovské pole sa neprechádza. / Checked before iterating.
    if (length < min || length > max) return c.report(path, 'items.countInvalid');
    const before = c.count;
    const result: T[] = [];
    for (let index = 0; index < length; index += 1) {
      const item = slot(c, element(items, index), `${path}/${index}`);
      if (item !== undefined) result.push(item);
    }
    return c.count === before ? Object.freeze(result) : undefined;
  };
}

/** Rôzne hodnoty z vymenovaného zoznamu (poradie sa zachová). / Distinct allowlisted values, order kept. */
export function options<const T extends string>(allowed: readonly T[], min: number, max: number): Slot<readonly T[]> {
  const read = list(oneOf(allowed), min, max);
  return (c, value, path) => {
    const values = read(c, value, path);
    if (!values) return undefined;
    const before = c.count;
    values.forEach((item, index) => {
      if (values.indexOf(item) !== index) c.report(`${path}/${index}`, 'option.duplicate');
    });
    return c.count === before ? values : undefined;
  };
}

/** Index kategórie témy: 0 ≤ N < počet kategórií. / A theme category index below the category count. */
export const category: Slot<number> = (c, value, path) => {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return c.report(path, 'number.invalid');
  return value < c.context.categories ? canonical(value) : c.report(path, 'category.outOfRange');
};

const surfaceName = oneOf(SURFACES);

/** Povrch zo zmluvy s témou; `kat-N` len pre existujúcu kategóriu. / A theme surface; kat-N must exist. */
export const surface: Slot<Surface> = (c, value, path) => {
  const result = surfaceName(c, value, path);
  if (result === undefined || !result.startsWith('kat-')) return result;
  return Number(result.slice(4)) < c.context.categories ? result : c.report(path, 'category.outOfRange');
};

const fileId = identifier('image.fileInvalid');
const dimension = integer(1, LIMITS.imageDimension, 'image.sizeInvalid');
export const altText: Slot<LocalizedText> = localized(plainText(LIMITS.altLength, 'image.altMissing'));
const IMAGE_FIELDS = Object.freeze(['subor', 'sirka', 'vyska', 'alt', 'decorative', 'popis']);

/**
 * Obrázok ako blok image (ADR-0011): id súboru, rozmery, `alt` alebo `decorative: true`, nepovinný popis.
 * An image with the ADR-0011 image rules; `resolveFile` checks ownership when printing (IDOR).
 */
export const image: Slot<PageImage> = (c, value, path) => {
  const input = c.object(value, path);
  if (!input) return undefined;
  const before = c.count;
  c.size(1, 0);
  c.fields(input, path, IMAGE_FIELDS);
  const f = new Fields(c, input, path);
  const subor = f.need('subor', fileId);
  const sirka = f.need('sirka', dimension);
  const vyska = f.need('vyska', dimension);
  const decorative = f.may('decorative', bool);
  let alt: LocalizedText | undefined;
  if (decorative === true) {
    if (f.has('alt')) c.report(`${path}/alt`, 'image.altWithDecorative');
  } else if (!f.has('alt')) {
    c.report(`${path}/alt`, 'image.altMissing');
  } else {
    alt = f.need('alt', altText);
  }
  const popis = f.may('popis', content);
  if (subor === undefined || sirka === undefined || vyska === undefined || c.count !== before) return undefined;
  const described = alt === undefined ? { subor, sirka, vyska, decorative: true as const } : { subor, sirka, vyska, alt };
  return compact({ ...described, popis }) as PageImage;
};

const ITEM_FIELDS = ['nazov', 'popis', 'stitok', 'podpis', 'odkaz', 'ikona', 'kategoria', 'obrazok'];

/** Ručná položka (karta, krok, zvýraznená položka). / A manual item. */
export const item: Slot<Item> = object<Item>(ITEM_FIELDS, (f) => ({
  nazov: f.need('nazov', title),
  popis: f.may('popis', content),
  stitok: f.may('stitok', label),
  podpis: f.may('podpis', title),
  odkaz: f.may('odkaz', link),
  ikona: f.may('ikona', icon),
  kategoria: f.may('kategoria', category),
  obrazok: f.may('obrazok', image),
}));

const QUERY_FIELDS = ['zdroj', 'filter', 'poradie', 'pocet'];

/** Dotaz na obsah; vyhodnotí ho tlač (callback v kontexte). / A content query, resolved when printing. */
export function query(sources: readonly QuerySource[], maxCount: number): Slot<Query> {
  const source = oneOf(sources);
  const order = oneOf(QUERY_ORDERS);
  const count = integer(1, maxCount);
  const filter = identifier('option.invalid');
  return object<Query>(QUERY_FIELDS, (f) => ({
    zdroj: f.need('zdroj', source),
    filter: f.may('filter', filter),
    poradie: f.may('poradie', order),
    pocet: f.may('pocet', count),
  }));
}
