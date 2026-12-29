// Overenie kontextu vykreslenia a výsledkov dotazov (obrana do hĺbky). Kontext skladá tlač, ale texty a id v ňom
// pochádzajú od používateľov: adresy, cesty, dátumy a čísla sa overia znova a pri chybe renderer skončí výnimkou
// RenderError bez údajov v správe (ADR-0011, OWASP A10). Escapovanie textov rieši HtmlWriter.
// Defence in depth: the printer builds the context, but its texts and ids come from users, so URLs, paths, dates and
// numbers are validated again; any problem stops rendering with a RenderError that carries no data.
import { RenderError } from '../blocks/issues.ts';
import { LIMITS } from '../blocks/model.ts';
import { parseHref, parseImageSource } from '../blocks/url.ts';
import { isIdentifier } from '../blocks/validator.ts';
import { jeDenneUdaje } from '../dnes/vyber.ts';
import { LANGUAGES, isLanguage } from '../languages.ts';
import type { Language } from '../languages.ts';
import { normalizeHost } from '../portals/host.ts';
import { MAX_CATEGORIES, SURFACES } from '../stranky/model.ts';
import type { Surface } from '../stranky/model.ts';
import { isParsedWeb } from '../stranky/parse.ts';
import type { FilterZoznamu, NavigaciaDotazu, PolozkaDotazu, PortalRenderContext, SuborObrazka } from './kontext.ts';
import { parseDate, parseMonth } from './texty.ts';

const SLUG = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
/** Kanonická cesta stránky: `/`, `/en/`, `/novinky/`, `/novinky/strana-2/` (ADR-0016 bod 2). / A page path. */
const PAGE_PATH = /^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*\/){0,4}$/;
const THEME_CSS = /^\/o\/[0-9a-f]{64}\.css$/;
const ASSET = /^\/assets\/[a-z0-9]+(?:-[a-z0-9]+)*\.[0-9a-f]{16}\.(css|woff2)$/;
const FORMAT = /^[A-Z0-9]{1,8}$/;
const TEXT_LENGTH = 1000;

function fail(path: string): never {
  throw new RenderError('context.invalid', path);
}

function isText(value: unknown, max = TEXT_LENGTH): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max;
}

function isInteger(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}

/** Adresa odkazu podľa ADR-0011 v kanonickom tvare, inak výnimka. / A canonical ADR-0011 link, or a RenderError. */
export function checkHref(value: unknown, path: string): string {
  if (typeof value !== 'string') throw new RenderError('link.hrefInvalid', path);
  const checked = parseHref(value);
  if (!checked.ok || checked.url !== value) throw new RenderError('link.hrefInvalid', path);
  return value;
}

/** Kanonická cesta stránky portálu. / A canonical portal page path. */
export function isPagePath(value: unknown): value is string {
  return typeof value === 'string' && PAGE_PATH.test(value);
}

/** Cesta stránky, prípadne s kotvou sekcie `#s-<id>`. / A page path, optionally with a section anchor. */
function isDailyLink(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const hash = value.indexOf('#');
  if (hash === -1) return isPagePath(value);
  return isPagePath(value.slice(0, hash)) && value.startsWith('#s-', hash) && isIdentifier(value.slice(hash + 3));
}

/** Obrázok: overená adresa (`/…` alebo `https://`) a celé rozmery. / A validated image source and size. */
export function checkImage(value: unknown, path: string): SuborObrazka {
  if (typeof value !== 'object' || value === null) throw new RenderError('image.fileUnresolved', path);
  const { src, sirka, vyska } = value as Partial<SuborObrazka>;
  const checked = typeof src === 'string' ? parseImageSource(src) : undefined;
  if (!checked?.ok || checked.url !== src) throw new RenderError('image.sourceInvalid', path);
  if (!isInteger(sirka, 1, LIMITS.imageDimension) || !isInteger(vyska, 1, LIMITS.imageDimension)) {
    throw new RenderError('image.sourceInvalid', path);
  }
  return { src, sirka, vyska };
}

function isSurface(value: unknown, categories: number): value is Surface {
  if (typeof value !== 'string' || !(SURFACES as readonly string[]).includes(value)) return false;
  return !value.startsWith('kat-') || Number(value.slice(4)) < categories;
}

function checkLanguages(k: PortalRenderContext): void {
  const { jazyky } = k;
  if (!Array.isArray(jazyky) || jazyky.length === 0 || jazyky.length > LANGUAGES.length) fail('/jazyky');
  if (!jazyky.every(isLanguage) || new Set(jazyky).size !== jazyky.length) fail('/jazyky');
  if (!jazyky.includes(k.jazyk)) fail('/jazyk');
  if (!jazyky.includes(k.predvolenyJazyk)) fail('/predvolenyJazyk');
}

/**
 * Overí kontext pred vykreslením (pri 404 sú jazykové verzie úvodné stránky jazykov).
 * Validates the context before rendering; for the 404 page the versions are the language home pages.
 */
export function checkContext(k: PortalRenderContext): void {
  if (typeof k !== 'object' || k === null) fail('');
  if (typeof k.portal !== 'object' || k.portal === null) fail('/portal');
  const { slug, domena } = k.portal;
  if (typeof slug !== 'string' || slug.length < 3 || slug.length > 32 || !SLUG.test(slug)) fail('/portal/slug');
  if (typeof domena !== 'string' || normalizeHost(domena) !== domena) fail('/portal/domena');
  checkLanguages(k);
  if (!isParsedWeb(k.web)) throw new RenderError('page.notParsed', '/web');
  if (!parseDate(k.datum)) fail('/datum');
  for (const name of ['cestaStranky', 'resolveFile', 'dotaz', 'navigacia'] as const) {
    if (typeof k[name] !== 'function') fail(`/${name}`);
  }
  const versions = k.jazykoveVerzie;
  if (!Array.isArray(versions) || versions.length !== k.jazyky.length) fail('/jazykoveVerzie');
  const seen = new Set<Language>();
  versions.forEach((version, index) => {
    if (typeof version !== 'object' || version === null) fail(`/jazykoveVerzie/${index}`);
    if (!k.jazyky.includes(version.jazyk) || seen.has(version.jazyk) || !isPagePath(version.cesta)) fail(`/jazykoveVerzie/${index}`);
    seen.add(version.jazyk);
  });
  if (typeof k.cssTemy !== 'string' || !THEME_CSS.test(k.cssTemy)) fail('/cssTemy');
  const assets = k.assets;
  if (typeof assets !== 'object' || assets === null || !Array.isArray(assets.css) || !Array.isArray(assets.pisma)) fail('/assets');
  if (assets.css.length === 0 || !assets.css.every((href) => typeof href === 'string' && ASSET.test(href) && href.endsWith('.css'))) fail('/assets/css');
  if (!assets.pisma.every((href) => typeof href === 'string' && ASSET.test(href) && href.endsWith('.woff2'))) fail('/assets/pisma');
  // Len výsledok vyberDna() pre tento deň a jazyk – nikdy iný deň ani ručne zložený objekt (ADR-0019, bod 5).
  // Only vyberDna() output for this very day and language, never another day or a hand-made object.
  if (k.denne !== null && !jeDenneUdaje(k.denne, k.datum, k.jazyk)) fail('/denne');
  if (k.suborDna !== undefined && typeof k.suborDna !== 'function') fail('/suborDna');
  if (k.odkazDnes !== undefined && k.odkazDnes !== null && !isDailyLink(k.odkazDnes)) fail('/odkazDnes');
  const v = k.vzhlad;
  if (typeof v !== 'object' || v === null || !isInteger(v.kategorie, 0, MAX_CATEGORIES)) fail('/vzhlad');
  if (!isSurface(v.hlavicka, v.kategorie) || !isSurface(v.pata, v.kategorie)) fail('/vzhlad');
  if (v.lista !== null && !isSurface(v.lista, v.kategorie)) fail('/vzhlad/lista');
  if (v.den !== undefined && typeof v.den !== 'boolean') fail('/vzhlad/den');
}

/** Index kategórie témy, ak je platný. / A valid theme category index. */
export function isCategory(value: unknown, categories: number): value is number {
  return isInteger(value, 0, categories - 1);
}

/**
 * Overí výsledok dotazu: pole položiek do limitu, každá s platnými textami, adresami, obrázkom a číslami.
 * Validates a query result: an array within the limit, every item with valid texts, links, image and numbers.
 */
export function checkItems(value: unknown, limit: number, k: PortalRenderContext, path: string): readonly PolozkaDotazu[] {
  if (!Array.isArray(value) || value.length > limit) throw new RenderError('query.resultInvalid', path);
  return value.map((item: unknown, index) => checkItem(item, k, `${path}/${index}`));
}

function checkItem(value: unknown, k: PortalRenderContext, path: string): PolozkaDotazu {
  const bad = (): never => {
    throw new RenderError('query.resultInvalid', path);
  };
  if (typeof value !== 'object' || value === null) bad();
  const item = value as PolozkaDotazu;
  if (!isIdentifier(item.id) || !isText(item.nazov)) bad();
  if (item.lang !== undefined && !k.jazyky.includes(item.lang)) bad();
  for (const text of [item.popis, item.stitok, item.podpis]) if (text !== undefined && !isText(text)) bad();
  if (item.datum !== undefined && !parseDate(item.datum)) bad();
  checkHref(item.odkaz, `${path}/odkaz`);
  if (item.kategoria !== undefined && !isCategory(item.kategoria, k.vzhlad.kategorie)) bad();
  if (item.obrazok !== undefined) {
    checkImage(item.obrazok, `${path}/obrazok`);
    const alt = item.obrazok.alt;
    if (alt !== null && !isText(alt, LIMITS.altLength)) bad();
  }
  const material = item.material;
  if (material !== undefined) {
    if (typeof material !== 'object' || material === null) bad();
    if (!isInteger(material.velkost, 0, Number.MAX_SAFE_INTEGER) || typeof material.format !== 'string' || !FORMAT.test(material.format)) bad();
    for (const text of [material.predmet, material.rocnik]) if (text !== undefined && !isText(text)) bad();
  }
  return item;
}

/** Overí navigáciu dotazu (filtre, strany, mesiac). / Validates the navigation of a query. */
export function checkNavigation(value: unknown, k: PortalRenderContext, path: string): NavigaciaDotazu | null {
  if (value === null) return null;
  const bad = (): never => {
    throw new RenderError('query.resultInvalid', path);
  };
  if (typeof value !== 'object') bad();
  const nav = value as NavigaciaDotazu;
  if (nav.filtre !== undefined) {
    if (!Array.isArray(nav.filtre) || nav.filtre.length > 20) bad();
    nav.filtre.forEach((filter: FilterZoznamu, index) => {
      if (typeof filter !== 'object' || filter === null || !isText(filter.nazov) || typeof filter.aktivny !== 'boolean') bad();
      if (!isInteger(filter.pocet, 0, Number.MAX_SAFE_INTEGER) || (filter.lang !== undefined && !k.jazyky.includes(filter.lang))) bad();
      checkHref(filter.odkaz, `${path}/filtre/${index}/odkaz`);
    });
  }
  const strana = nav.strana;
  if (strana !== undefined) {
    if (typeof strana !== 'object' || strana === null || !isInteger(strana.pocet, 1, 10_000) || !isInteger(strana.cislo, 1, strana.pocet)) bad();
    for (const link of [strana.novsie, strana.starsie]) if (link !== null) checkHref(link, `${path}/strana`);
  }
  const mesiac = nav.mesiac;
  if (mesiac !== undefined) {
    if (typeof mesiac !== 'object' || mesiac === null || !parseMonth(mesiac.mesiac)) bad();
    for (const link of [mesiac.predchadzajuci, mesiac.nasledujuci]) if (link !== null) checkHref(link, `${path}/mesiac`);
  }
  return nav;
}
