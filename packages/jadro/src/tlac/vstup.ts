// Vstup tlače (ADR-0016, formát v ukazky/README.md): portál, zoznam stránok, rubriky, položky dotazov a súbory.
// Každý súbor je nedôveryhodný vstup – „parse, don't trust“ ako ADR-0011/0015 a tie isté sloty (texty, odkazy,
// kategórie), nie ich kópia. Stav `zverejnene` sa len prečíta; čo je verejné, rozhoduje tlač (práva verejnosti).
// Print input: portal, page list, rubrics, query items and files, validated with the very same slots as pages.
import { LIMITS, record } from '../blocks/model.ts';
import { StopValidation } from '../blocks/validator.ts';
import { isLanguage } from '../languages.ts';
import type { Language } from '../languages.ts';
import { findPortal } from '../portals/registry.ts';
import type { Portal, PortalRegistry } from '../portals/registry.ts';
import { Checker, readContext } from '../stranky/checker.ts';
import type { LocalizedText, PageContext, PageIssueCode, PageLink, QuerySource } from '../stranky/model.ts';
import { Fields, altText, bool, category, identifier, integer, label, link, list, localized, object, plainText, title } from '../stranky/slots.ts';
import type { Slot } from '../stranky/slots.ts';
import { TYPY_OBRAZKOV } from './manifest.ts';
import type { TypObrazka } from './manifest.ts';

/** Limity vstupu tlače. / Print input limits. */
export const LIMITY_VSTUPU = record({
  stranky: 200,
  rubriky: 100,
  polozky: 1000,
  subory: 1000,
  zaradenie: 20,
  /** krátky popis položky / short item description */
  popis: 200,
});

export const VSTUP_ISSUE_CODES = Object.freeze([
  'input.portalUnknown',
  'input.portalMismatch',
  'input.accentInvalid',
  'input.idDuplicate',
  'input.pathInvalid',
  'input.pathReserved',
  'input.pathDuplicate',
  'input.homeCount',
  'input.dateInvalid',
  'input.formatInvalid',
  'input.fileNameInvalid',
  'input.fileNameDuplicate',
  'input.fileTypeMismatch',
  'input.fieldNotAllowed',
] as const);
export type VstupIssueCode = (typeof VSTUP_ISSUE_CODES)[number];

/** Chyba vstupu: JSON Pointer v rámci súboru a kód. / An input issue: pointer within the file and code. */
export interface VstupIssue {
  readonly path: string;
  readonly code: PageIssueCode | VstupIssueCode;
}

export type VstupResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly issues: readonly VstupIssue[] };

export interface PortalTlace {
  readonly portal: Portal;
  /** akcent portálu (ADR-0012) – rozsahy overí dizajn / the portal accent; ranges are checked by the design package */
  readonly akcent: { readonly odtien: number; readonly sytost: number } | null;
}

/** Stránka portálu: id a slug cesty (`""` = úvod). / A portal page: id and path slug. */
export interface StrankaPortalu {
  readonly id: string;
  readonly cesta: string;
}

export interface Rubrika {
  readonly id: string;
  readonly nazov: LocalizedText;
}

export type ObrazokPolozky = { readonly subor: string; readonly alt: LocalizedText } | { readonly subor: string; readonly decorative: true };

export interface MaterialPolozky {
  readonly predmet?: LocalizedText;
  readonly rocnik?: LocalizedText;
  readonly velkost: number;
  readonly format: string;
}

/** Položka dotazu zo vstupu (aj nezverejnená – filtruje tlač). / A query item as read, published or not. */
export interface PolozkaVstupu {
  readonly id: string;
  readonly zverejnene: boolean;
  readonly nazov: LocalizedText;
  readonly popis?: LocalizedText;
  readonly datum?: string;
  readonly odkaz: PageLink;
  readonly obrazok?: ObrazokPolozky;
  readonly kategoria?: number;
  readonly stitok?: LocalizedText;
  readonly podpis?: LocalizedText;
  readonly zaradenie?: readonly string[];
  readonly material?: MaterialPolozky;
}

export interface SuborVstupu {
  readonly id: string;
  /** meno v priečinku `subory/` / file name in the files folder */
  readonly subor: string;
  readonly typ: TypObrazka;
  readonly sirka: number;
  readonly vyska: number;
  readonly zverejnene: boolean;
}

const SLUG = /^[a-z0-9-]{1,64}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const FORMAT = /^[A-Z0-9]{1,8}$/;
const FILE_NAME = /^[a-z0-9][a-z0-9-]{0,63}\.(jpg|png|webp|avif)$/;
// Prvé segmenty vyhradené adresám (ADR-0016, bod 2) a predpony variantov stránok (stránkovanie, rubriky).
// Reserved first segments and the prefixes of printed page variants.
const RESERVED = new Set(['o', 'assets', 'cdn-cgi']);
const VARIANT_PREFIXES = ['strana-', 'rubrika-'];

/** Skutočný dátum `YYYY-MM-DD`. / A real calendar date. */
export function jeDatum(value: unknown): value is string {
  return typeof value === 'string' && DATE.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value);
}

class Reader {
  readonly c: Checker;

  constructor(context: PageContext) {
    const checked = readContext(context, true);
    if (!checked) throw new TypeError('invalid context');
    this.c = new Checker(checked);
  }

  /**
   * Chyba vstupu do spoločného zoznamu kontrolóra – započíta sa ako každá iná, takže objekt s ňou neprejde.
   * Records an input issue in the checker's list, so the enclosing object fails like with any other issue.
   */
  report(path: string, code: VstupIssueCode): undefined {
    (this.c.issues as VstupIssue[]).push(record({ path, code }));
    return undefined;
  }

  /** Spustí čítanie; výnimka zo vstupu = `document.unreadable`. / Runs a read; anything thrown means reject. */
  run<T>(read: () => T | undefined): VstupResult<T> {
    let value: T | undefined;
    try {
      value = read();
    } catch (error) {
      if (!(error instanceof StopValidation)) this.c.issues.push(record({ path: '', code: 'document.unreadable' }));
    }
    const issues: VstupIssue[] = [...this.c.issues];
    if (value === undefined || issues.length > 0) return record({ ok: false, issues: Object.freeze(issues) });
    return record({ ok: true, value });
  }

  custom<T>(code: VstupIssueCode, test: (value: unknown) => value is T): Slot<T> {
    return (_c, value, path) => (test(value) ? value : this.report(path, code));
  }
}

function start(context: PageContext): Reader | VstupResult<never> {
  try {
    return new Reader(context);
  } catch {
    const issue: VstupIssue = record({ path: '', code: 'context.invalid' });
    return record({ ok: false as const, issues: Object.freeze([issue]) });
  }
}

/** Jedinečné id v zozname. / Ids must be unique. */
function unique<T extends { readonly id: string }>(r: Reader, items: readonly T[] | undefined): void {
  const seen = new Set<string>();
  items?.forEach((item, index) => {
    if (seen.has(item.id)) r.report(`/${index}/id`, 'input.idDuplicate');
    seen.add(item.id);
  });
}

const PORTAL_FIELDS = Object.freeze(['slug', 'jazyky', 'predvolenyJazyk', 'akcent']);

/**
 * `portal.json`: slug, jazyky a predvolený jazyk sa musia zhodovať s registrom (ADR-0013). / The portal file.
 */
export function parsePortalTlace(vstup: unknown, register: PortalRegistry): VstupResult<PortalTlace> {
  const r = new Reader({ languages: ['sk'], defaultLanguage: 'sk', categories: 0 });
  return r.run(() => {
    const input = r.c.object(vstup, '');
    if (!input) return undefined;
    r.c.fields(input, '', PORTAL_FIELDS);
    const f = new Fields(r.c, input, '');
    const slug = f.need('slug', r.custom('input.portalUnknown', (value): value is string => typeof value === 'string'));
    const portal = slug === undefined ? undefined : findPortal(register, slug);
    if (slug !== undefined && !portal) r.report('/slug', 'input.portalUnknown');
    const jazyky = f.need('jazyky', (c, value, path) => (Array.isArray(value) ? (value as unknown[]) : c.report(path, 'type.notArray')));
    const predvoleny = f.need('predvolenyJazyk', r.custom('input.portalMismatch', isLanguage));
    const akcent = f.need('akcent', r.custom('input.accentInvalid', isAccent));
    if (portal && jazyky !== undefined && !sameLanguages(jazyky, portal.languages)) r.report('/jazyky', 'input.portalMismatch');
    if (portal && predvoleny !== undefined && predvoleny !== portal.defaultLanguage) r.report('/predvolenyJazyk', 'input.portalMismatch');
    if (!portal || akcent === undefined) return undefined;
    return record({ portal, akcent: akcent === null ? null : record({ odtien: akcent.odtien, sytost: akcent.sytost }) });
  });
}

function sameLanguages(value: readonly unknown[], languages: readonly Language[]): boolean {
  return value.length === languages.length && languages.every((language, index) => Object.hasOwn(value, index) && value[index] === language);
}

function isAccent(value: unknown): value is { odtien: number; sytost: number } | null {
  if (value === null) return true;
  if (typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) return false;
  const input = value as Readonly<Record<string, unknown>>;
  const own = (key: string): boolean => Object.hasOwn(input, key) && Number.isFinite(input[key]);
  return Reflect.ownKeys(value).length === 2 && own('odtien') && own('sytost');
}

/**
 * `stranky.json`: `[{ id, cesta }]` – id podľa syntaxe id bloku, cesta slug bez lomiek (úvod `""`), jedinečné,
 * práve jeden úvod, bez vyhradených prvých segmentov a predpôn variantov. / The page list.
 */
export function parseZoznamStranok(vstup: unknown, context: PageContext): VstupResult<readonly StrankaPortalu[]> {
  const r = start(context);
  if (!(r instanceof Reader)) return r;
  const page = object<StrankaPortalu>(['id', 'cesta'], (f) => ({
    id: f.need('id', identifier('section.idInvalid')),
    cesta: f.need('cesta', r.custom('input.pathInvalid', (value): value is string => value === '' || (typeof value === 'string' && SLUG.test(value)))),
  }));
  return r.run(() => {
    const pages = list(page, 1, LIMITY_VSTUPU.stranky)(r.c, vstup, '');
    unique(r, pages);
    const paths = new Set<string>();
    pages?.forEach(({ cesta }, index) => {
      const reserved = cesta.length === 2 || RESERVED.has(cesta) || VARIANT_PREFIXES.some((prefix) => cesta.startsWith(prefix));
      if (reserved) r.report(`/${index}/cesta`, 'input.pathReserved');
      if (paths.has(cesta)) r.report(`/${index}/cesta`, 'input.pathDuplicate');
      paths.add(cesta);
    });
    if (pages && !paths.has('')) r.report('', 'input.homeCount');
    return pages;
  });
}

/** `rubriky.json`: `[{ id, nazov }]`. / Rubrics for list filters. */
export function parseRubriky(vstup: unknown, context: PageContext): VstupResult<readonly Rubrika[]> {
  const r = start(context);
  if (!(r instanceof Reader)) return r;
  const rubric = object<Rubrika>(['id', 'nazov'], (f) => ({
    id: f.need('id', identifier('section.idInvalid')),
    nazov: f.need('nazov', label),
  }));
  return r.run(() => {
    const items = list(rubric, 0, LIMITY_VSTUPU.rubriky)(r.c, vstup, '');
    unique(r, items);
    return items;
  });
}

const ITEM_FIELDS = Object.freeze(['id', 'zverejnene', 'nazov', 'popis', 'datum', 'odkaz', 'obrazok', 'kategoria', 'stitok', 'podpis', 'zaradenie', 'material']);
const description = localized(plainText(LIMITY_VSTUPU.popis));

/**
 * `polozky/<zdroj>.json`: položky dotazov podľa ukazky/README.md; `material` len v zdroji `materialy`. Odkaz „#…“
 * mieri na kotvu stránky, kde sa položka zobrazí – overí ho brána tlače na každej stránke. / Query items of one source;
 * a fragment link targets the page that shows the item and is checked by the print gate.
 */
export function parsePolozky(vstup: unknown, zdroj: QuerySource, context: PageContext): VstupResult<readonly PolozkaVstupu[]> {
  const r = start(context);
  if (!(r instanceof Reader)) return r;
  const date = r.custom('input.dateInvalid', jeDatum);
  const image: Slot<ObrazokPolozky> = (c, value, path) => {
    const input = c.object(value, path);
    if (!input) return undefined;
    c.fields(input, path, ['subor', 'alt', 'decorative']);
    const f = new Fields(c, input, path);
    const subor = f.need('subor', identifier('image.fileInvalid'));
    const decorative = f.may('decorative', bool);
    if (decorative === true) {
      if (f.has('alt')) return c.report(`${path}/alt`, 'image.altWithDecorative');
      return subor === undefined ? undefined : record({ subor, decorative: true as const });
    }
    const alt = f.need('alt', altText);
    return subor === undefined || alt === undefined ? undefined : record({ subor, alt });
  };
  const material = object<MaterialPolozky>(['predmet', 'rocnik', 'velkost', 'format'], (f) => ({
    predmet: f.may('predmet', label),
    rocnik: f.may('rocnik', label),
    velkost: f.need('velkost', integer(1, Number.MAX_SAFE_INTEGER)),
    format: f.need('format', r.custom('input.formatInvalid', (value): value is string => typeof value === 'string' && FORMAT.test(value))),
  }));
  const item = object<PolozkaVstupu>(ITEM_FIELDS, (f, _c, path) => ({
    id: f.need('id', identifier('section.idInvalid')),
    zverejnene: f.need('zverejnene', bool),
    nazov: f.need('nazov', title),
    popis: f.may('popis', description),
    datum: f.may('datum', date),
    odkaz: f.need('odkaz', link),
    obrazok: f.may('obrazok', image),
    kategoria: f.may('kategoria', category),
    stitok: f.may('stitok', label),
    podpis: f.may('podpis', title),
    zaradenie: f.may('zaradenie', list(identifier('option.invalid'), 1, LIMITY_VSTUPU.zaradenie)),
    material: zdroj === 'materialy' ? f.may('material', material) : f.has('material') ? r.report(`${path}/material`, 'input.fieldNotAllowed') : undefined,
  }));
  return r.run(() => {
    const items = list(item, 0, LIMITY_VSTUPU.polozky)(r.c, vstup, '');
    unique(r, items);
    return items;
  });
}

const FILE_FIELDS = ['id', 'subor', 'typ', 'sirka', 'vyska', 'zverejnene'];

/**
 * `subory.json`: obrázky `{ id, subor, typ, sirka, vyska, zverejnene }`; meno súboru bez cesty, prípona = typ.
 * SVG nikdy. / Image files; a plain file name whose extension equals the type, never SVG.
 */
export function parseSubory(vstup: unknown, context: PageContext): VstupResult<readonly SuborVstupu[]> {
  const r = start(context);
  if (!(r instanceof Reader)) return r;
  const dimension = integer(1, LIMITS.imageDimension, 'image.sizeInvalid');
  const file = object<SuborVstupu>(FILE_FIELDS, (f) => ({
    id: f.need('id', identifier('image.fileInvalid')),
    subor: f.need('subor', r.custom('input.fileNameInvalid', (value): value is string => typeof value === 'string' && FILE_NAME.test(value))),
    typ: f.need('typ', r.custom('input.fileTypeMismatch', (value): value is TypObrazka => (TYPY_OBRAZKOV as readonly unknown[]).includes(value))),
    sirka: f.need('sirka', dimension),
    vyska: f.need('vyska', dimension),
    zverejnene: f.need('zverejnene', bool),
  }));
  return r.run(() => {
    const files = list(file, 0, LIMITY_VSTUPU.subory)(r.c, vstup, '');
    unique(r, files);
    const names = new Set<string>();
    files?.forEach(({ subor, typ }, index) => {
      if (!subor.endsWith(`.${typ}`)) r.report(`/${index}/typ`, 'input.fileTypeMismatch');
      if (names.has(subor)) r.report(`/${index}/subor`, 'input.fileNameDuplicate');
      names.add(subor);
    });
    return files;
  });
}
