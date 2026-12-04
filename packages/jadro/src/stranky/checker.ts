// Kontrolór stránky a webu: zbiera chyby v poradí vstupu a púšťa pravidlá ADR-0011 (texty, vnútorný text, adresy)
// na jednom spoločnom validátore – limity uzlov a znakov tak platia pre celú stránku. Kód blokov sa nemení.
// Page and site checker: collects issues in input order and runs the ADR-0011 rules on one shared validator,
// so the node and character limits apply to the whole page. The block code itself is reused unchanged.
import { LIMITS, record } from '../blocks/model.ts';
import { StopValidation, Validator, asRecord, checkFields, element, field } from '../blocks/validator.ts';
import type { InputRecord } from '../blocks/validator.ts';
import { LANGUAGES, isLanguage } from '../languages.ts';
import type { Language } from '../languages.ts';
import { MAX_CATEGORIES } from './model.ts';
import type { PageIssue, PageIssueCode } from './model.ts';

/** Overený kontext (kópia). / A validated copy of the context. */
export interface CheckedContext {
  readonly languages: readonly Language[];
  readonly defaultLanguage: Language;
  readonly categories: number;
}

/** Odkaz na kotvu na tejto stránke, overí sa na konci. / A fragment link, resolved once the page is read. */
interface Fragment {
  readonly path: string;
  readonly target: string;
}

export class Checker {
  readonly issues: PageIssue[] = [];
  /** Kotvy stránky bez „#“: `s-<id>` sekcií a `b-<id>` nadpisov. / Anchors: sections and headings. */
  readonly anchors = new Set<string>();
  readonly fragments: Fragment[] = [];
  readonly context: CheckedContext;
  readonly #v = new Validator();

  constructor(context: CheckedContext) {
    this.context = context;
  }

  get count(): number {
    return this.issues.length;
  }

  /** Zaznamená chybu a vráti undefined. / Records an issue and returns undefined. */
  report(path: string, code: PageIssueCode): undefined {
    this.#take(record({ path, code }));
    return undefined;
  }

  /**
   * Spustí pravidlo ADR-0011 na spoločnom validátore a prevezme jeho chyby (aj pri výnimke).
   * Runs an ADR-0011 rule on the shared validator and takes over its issues, also when it throws.
   */
  block<T>(read: (v: Validator) => T): T {
    try {
      return read(this.#v);
    } finally {
      for (const issue of this.#v.issues.splice(0)) this.#take(issue);
    }
  }

  object(value: unknown, path: string): InputRecord | undefined {
    return this.block((v) => asRecord(v, value, path));
  }

  /** Odmietne neznáme polia (aj symboly a __proto__). / Rejects unknown keys, symbols included. */
  fields(input: InputRecord, path: string, allowed: readonly string[]): void {
    this.block((v) => checkFields(v, input, path, allowed));
  }

  /** Započíta uzly a znaky do limitov celej stránky. / Counts towards the whole-page limits. */
  size(nodes: number, characters: number): void {
    this.block((v) => {
      for (let index = 0; index < nodes; index += 1) v.node();
      v.characters(characters);
    });
  }

  /** Odkaz „#…“ si zapamätá na neskoršie overenie. / Remembers a fragment link for later. */
  fragment(href: string, path: string): void {
    if (href.startsWith('#')) this.fragments.push({ path, target: href.slice(1) });
  }

  /** Každý odkaz „#…“ musí mieriť na kotvu tejto stránky. / Every fragment link must hit an anchor of this page. */
  resolveFragments(): void {
    for (const { path, target } of this.fragments) if (!this.anchors.has(target)) this.report(path, 'link.anchorMissing');
  }

  #take(issue: PageIssue): void {
    this.issues.push(issue);
    if (this.issues.length < LIMITS.issues) return;
    this.issues.push(record({ path: '', code: 'document.tooManyIssues' }));
    throw new StopValidation();
  }
}

/**
 * Overí kontext od volajúceho (jazyky portálu, predvolený jazyk, počet kategórií témy) – obrana do hĺbky:
 * chybný kontext by inak pustil `kat-8` alebo jazyk mimo portálu. Číta len vlastné polia a prvky, každé raz
 * (znečistený Object.prototype ho nedoplní).
 * Validates the caller's context once, own fields and elements only; returns undefined when it is unusable.
 */
export function readContext(context: unknown, withCategories: boolean): CheckedContext | undefined {
  try {
    if (typeof context !== 'object' || context === null) return undefined;
    const input = context as InputRecord;
    const languages = field(input, 'languages');
    const defaultLanguage = field(input, 'defaultLanguage');
    const categories = withCategories ? field(input, 'categories') : 0;
    if (!Array.isArray(languages)) return undefined;
    const length = languages.length;
    if (length < 1 || length > LANGUAGES.length) return undefined;
    const list: Language[] = [];
    for (let index = 0; index < length; index += 1) {
      const language = element(languages, index);
      if (!isLanguage(language) || list.includes(language)) return undefined;
      list.push(language);
    }
    if (!isLanguage(defaultLanguage) || !list.includes(defaultLanguage)) return undefined;
    const validCategories = typeof categories === 'number' && Number.isSafeInteger(categories) && categories >= 0 && categories <= MAX_CATEGORIES;
    return validCategories ? Object.freeze({ languages: Object.freeze(list), defaultLanguage, categories: categories === 0 ? 0 : categories }) : undefined;
  } catch {
    return undefined;
  }
}
