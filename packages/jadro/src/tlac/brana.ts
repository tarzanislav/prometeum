// Brána tlače (ADR-0016, bod 7): posledná kontrola celého výstupu pred zápisom. HTML číta prísny tokenizér (len
// gramatika HtmlWriter), značky a atribúty len zo zoznamov v html.ts (jediný zdroj pravdy) a výslovné zákazy navyše;
// adresy len na objekty a stránky výstupu, spoločné súbory a overené externé odkazy (ADR-0011); CSS bez načítania
// cudzích zdrojov; obrázky s podpisom podľa typu. Jediná chyba = žiadny výstup. Chyby nenesú obsah dokumentu.
// The print gate: the last check of the whole output before it is written; one issue means no output at all.
import { record } from '../blocks/model.ts';
import { FORBIDDEN_TEXT, isInvisible } from '../blocks/unicode.ts';
import { parseHref } from '../blocks/url.ts';
import { HTML_ALLOWLIST } from '../html.ts';
import { JAZYKY_TEXTOV } from '../dnes/model.ts';
import { isLanguage } from '../languages.ts';
import type { Language } from '../languages.ts';
import { SURFACES } from '../stranky/model.ts';
import { resolvePath } from './cesta.ts';
import { citajCss } from './css.ts';
import type { ChybaCss } from './css.ts';
import { TYPY_OBRAZKOV, cestaObjektu } from './manifest.ts';
import type { Manifest, PolozkaManifestu, TypObrazka } from './manifest.ts';
import { maPodpis } from './obrazky.ts';
import { tokenizeHtml } from './tokenizer.ts';

/** Výstup tlače: overený manifest a obsah objektov podľa `<hash>.<typ>`. / Manifest and object contents. */
export interface VystupTlace {
  readonly manifest: Manifest;
  /** HTML a CSS ako text, obrázky ako bajty. / HTML and CSS as text, images as bytes. */
  readonly objekty: ReadonlyMap<string, string | Uint8Array>;
}

export interface KontextBrany {
  /** Existujúce spoločné súbory `/assets/<meno>`; bez zoznamu brána zlyhá (K1-N9). / Existing shared assets, required. */
  readonly assets: ReadonlySet<string>;
}

export const OUTPUT_ISSUE_CODES = Object.freeze([
  'output.assetsMissing',
  'output.objectMissing',
  'output.objectUnused',
  'output.sizeMismatch',
  'output.internal',
  'html.syntax',
  'html.entity',
  'html.character',
  'html.doctype',
  'html.structure',
  'html.tagNotAllowed',
  'html.forbiddenTag',
  'html.attributeNotAllowed',
  'html.forbiddenAttribute',
  'html.attributeDuplicate',
  'html.attributeValue',
  'html.urlNotAllowed',
  'html.imageSize',
  'html.language',
  'html.title',
  'html.noindex',
  'html.dayMismatch',
  'css.character',
  'css.comment',
  'css.string',
  'css.forbidden',
  'css.atRule',
  'image.signature',
] as const);
export type OutputIssueCode = (typeof OUTPUT_ISSUE_CODES)[number];

/**
 * Chyba výstupu: objekt (cesta v manifeste alebo `<hash>.<typ>`) a kód; pri variante dňa aj jeho deň – tlač podľa neho
 * vyradí len tento deň. / An output issue: object, code and, for a day variant, its day.
 */
export interface OutputIssue {
  readonly objekt: string;
  readonly code: OutputIssueCode;
  readonly den?: string;
}

export type OutputResult = { readonly ok: true } | { readonly ok: false; readonly issues: readonly OutputIssue[] };

// Zoznamy celej stránky z HtmlWriter – jediný zdroj pravdy (html.ts). / The page allowlists of HtmlWriter.
const ALLOWED_TAGS: ReadonlySet<string> = new Set([...HTML_ALLOWLIST.page.containers, ...HTML_ALLOWLIST.page.voids]);
const VOIDS: ReadonlySet<string> = new Set(HTML_ALLOWLIST.page.voids);
const ALLOWED_ATTRIBUTES: ReadonlySet<string> = new Set(HTML_ALLOWLIST.page.attributes);

// Hodnoty atribútov, ktoré brána vie overiť: vymenované hodnoty, tokeny a tvar (ADR-0016 bod 7, integrácia C3).
// Attribute values the gate can check: enumerations, tokens and shapes.
const ENUMS: ReadonlyMap<string, ReadonlySet<string>> = new Map<string, ReadonlySet<string>>([
  ['data-povrch', new Set(SURFACES)],
  ['role', new Set(['region', 'group', 'list', 'listitem', 'img', 'note', 'presentation', 'none'])],
  ['tabindex', new Set(['0', '-1'])],
  ['aria-hidden', new Set(['true', 'false'])],
  ['aria-current', new Set(['page', 'step', 'location', 'date', 'time', 'true', 'false'])],
  ['scope', new Set(['row', 'col', 'rowgroup', 'colgroup'])],
  // Vnútorný text smie byť v ktoromkoľvek jazyku textov „Dnes“ (ADR-0019, bod 8), koreň len v jazyku portálu.
  // Inner texts may be in any daily text language; the root element only in a portal language.
  ['lang', new Set(JAZYKY_TEXTOV)],
  ['loading', new Set(['lazy', 'eager'])],
  ['decoding', new Set(['async', 'auto', 'sync'])],
  ['fetchpriority', new Set(['high', 'low', 'auto'])],
  ['charset', new Set(['utf-8'])],
  ['as', new Set(['font'])],
  ['crossorigin', new Set(['anonymous', ''])],
  ['type', new Set(['image/svg+xml', 'font/woff2', 'text/css'])],
  ['name', new Set(['viewport', 'color-scheme', 'description', 'robots'])],
]);
const TOKENS: ReadonlyMap<string, RegExp | ReadonlySet<string>> = new Map<string, RegExp | ReadonlySet<string>>([
  ['rel', new Set(['external', 'noopener', 'noreferrer', 'alternate', 'canonical', 'stylesheet', 'icon', 'preload', 'prev', 'next'])],
  ['class', /^[a-z0-9-]{1,64}$/],
]);
const DATETIME = /^\d{4}(?:-\d{2}(?:-\d{2}(?:T\d{2}:\d{2}(?::\d{2})?Z?)?)?)?$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
// Atribúty len na určitom prvku. / Attributes bound to one element.
const ONLY_ON: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ['as', new Set(['link'])],
  ['crossorigin', new Set(['link'])],
  ['charset', new Set(['meta'])],
  ['name', new Set(['meta'])],
  ['content', new Set(['meta'])],
  ['datetime', new Set(['time'])],
  ['scope', new Set(['th'])],
]);
// Výslovné zákazy platia, aj keby ich niekto pridal do zoznamov HtmlWriter. / Explicit bans beat the allowlists.
const FORBIDDEN_TAGS: ReadonlySet<string> = new Set([
  'script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'svg', 'math', 'template', 'base',
  'form', 'input', 'button', 'textarea', 'select', 'xmp', 'noembed', 'noframes', 'noscript', 'plaintext', 'portal',
]);
const FORBIDDEN_ATTRIBUTES: ReadonlySet<string> = new Set(['style', 'srcdoc', 'target', 'http-equiv', 'formaction', 'action', 'xmlns', 'background', 'ping']);
const URL_ATTRIBUTES: ReadonlySet<string> = new Set(['href', 'src']);
const ASSET = /^\/assets\/[a-z0-9][a-z0-9-]*(?:\.[a-z0-9]+)+$/;
const ICON = '/favicon.svg';
const DIMENSION = /^[1-9][0-9]{0,4}$/;
// Hodnota `content` podľa mena; `description` je voľný text bez skrytých znakov. / Exact `content` values by name.
const META_CONTENT: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ['viewport', new Set(['width=device-width, initial-scale=1'])],
  ['color-scheme', new Set(['light dark', 'light', 'dark'])],
  ['robots', new Set(['noindex', 'noindex, nofollow'])],
]);
// Mimo <body> smie byť len odsadenie: iný text by prehliadač presunul do tela aj so značkami za ním.
// Only spacing outside <body>: a browser would move any other text, and the tags after it, into the body.
const NOT_SPACING = /[^ \n]/;
// Riadiace znaky okrem nového riadka (C0, DEL, C1). / Control characters except the newline.
const CONTROL = /[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/;
const CSS_FORBIDDEN = ['url(', '@import', 'expression', 'javascript:', 'image(', 'image-set(', 'src(', 'element(', 'cross-fade(', '-moz-binding'];
// Vlastnosť IE „behavior“ (scroll-behavior je v poriadku). / The IE behavior property; scroll-behavior is fine.
const CSS_BEHAVIOR = /(?:^|[^a-z0-9-])behavior\s*:/;
const CSS_AT_RULES: ReadonlySet<string> = new Set(['layer', 'media', 'supports']);
const CSS_READING: Readonly<Record<ChybaCss, OutputIssueCode>> = record({
  znak: 'css.character',
  komentar: 'css.comment',
  retazec: 'css.string',
  escape: 'css.forbidden',
  url: 'css.forbidden',
  html: 'css.forbidden',
});

/** Dĺžka textu v bajtoch UTF-8 (bez TextEncoder – jadro je len ECMAScript). / UTF-8 byte length. */
export function utf8Length(text: string): number {
  let bytes = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

const kluc = (polozka: PolozkaManifestu): string => `${polozka.hash}.${polozka.typ}`;
const isImage = (typ: string): typ is TypObrazka => (TYPY_OBRAZKOV as readonly string[]).includes(typ);

/**
 * Skontroluje celý výstup tlače. Vráti `{ ok: true }` alebo všetky chyby; nikdy nevyhodí výnimku.
 * Checks the whole print output; returns every issue and never throws.
 */
export function checkOutput(vystup: VystupTlace, kontext: KontextBrany): OutputResult {
  const issues: OutputIssue[] = [];
  const report: Report = (objekt, code, den) => {
    issues.push(record(den === undefined ? { objekt, code } : { objekt, code, den }));
  };
  try {
    // Typ zoznam vyžaduje, no volajúci z .mjs ho môže vynechať – odkazy by sa potom overili len tvarom. / JS callers.
    if (!((kontext as Partial<KontextBrany> | undefined)?.assets instanceof Set)) report('', 'output.assetsMissing');
    else checkAll(vystup, kontext, report);
  } catch {
    // Vnútorná chyba brány nie je chyba HTML – vlastný kód, aby sa nehľadala vo výstupe (audit N6). / Not an HTML issue.
    report('', 'output.internal');
  }
  return issues.length === 0 ? record({ ok: true }) : record({ ok: false, issues: Object.freeze(issues) });
}

type Report = (objekt: string, code: OutputIssueCode, den?: string) => void;

/** Objekt manifestu na kontrolu a kde sa ukazuje. / A manifest object to check and where it is shown. */
interface Kontrolovany {
  readonly objekt: string;
  readonly polozka: PolozkaManifestu;
  readonly jazyk: Language;
  readonly nenajdene: boolean;
  readonly den?: string;
}

function checkAll(vystup: VystupTlace, kontext: KontextBrany, report: Report): void {
  const { manifest, objekty } = vystup;
  const used = new Set<string>();
  const checked = new Set<string>();
  const entries: Kontrolovany[] = [];
  const jazykCesty = (cesta: string): Language => {
    const resolved = resolvePath(cesta, manifest);
    return resolved.kind === 'subor' ? resolved.jazyk : manifest.predvolenyJazyk;
  };
  for (const [cesta, polozka] of Object.entries(manifest.subory)) entries.push({ objekt: cesta, polozka, jazyk: jazykCesty(cesta), nenajdene: false });
  for (const jazyk of manifest.jazyky) {
    const polozka = manifest.nenajdene[jazyk];
    if (polozka) entries.push({ objekt: `404:${jazyk}`, polozka, jazyk, nenajdene: true });
  }
  for (const [den, varianty] of manifest.schema === 2 ? Object.entries(manifest.dni) : []) {
    for (const [cesta, polozka] of Object.entries(varianty)) entries.push({ objekt: cesta, polozka, jazyk: jazykCesty(cesta), nenajdene: false, den });
  }
  for (const { objekt, polozka, jazyk, nenajdene, den } of entries) {
    const key = kluc(polozka);
    used.add(key);
    const content = objekty.get(key);
    if (content === undefined || (typeof content === 'string') === isImage(polozka.typ)) {
      report(objekt, 'output.objectMissing', den);
      continue;
    }
    const size = typeof content === 'string' ? utf8Length(content) : content.length;
    if (size !== polozka.velkost || (typeof content === 'string' && !content.isWellFormed())) report(objekt, 'output.sizeMismatch', den);
    const once = `${key}\n${jazyk}\n${String(nenajdene)}\n${den ?? ''}`;
    if (checked.has(once)) continue;
    checked.add(once);
    if (typeof content !== 'string') {
      if (isImage(polozka.typ) && !maPodpis(content, polozka.typ)) report(objekt, 'image.signature');
    } else if (polozka.typ === 'css') {
      for (const code of checkCss(content)) report(objekt, code);
    } else {
      for (const code of checkHtml(content, { manifest, jazyk, nenajdene, assets: kontext.assets, ...(den !== undefined && { den }) })) report(objekt, code, den);
    }
  }
  for (const key of objekty.keys()) if (!used.has(key)) report(key, 'output.objectUnused');
}

interface HtmlContext {
  readonly manifest: Manifest;
  readonly jazyk: Language;
  readonly nenajdene: boolean;
  readonly assets: ReadonlySet<string>;
  /** deň variantu podľa manifestu; bez neho základný variant alebo 404 / the day of a day variant */
  readonly den?: string;
}

/** Trieda prvku `<time>`, ktorým variant dňa priznáva svoj deň (ADR-0019, N2). / Marks the day a variant is for. */
const DEN_VARIANTU = 'den-variantu';

/**
 * Pravidlá jedného dokumentu HTML (stránka alebo 404 portálu); vráti kódy chýb bez opakovania.
 * Rules for one HTML document of the output; returns distinct issue codes.
 */
export function checkHtml(html: string, context: HtmlContext): OutputIssueCode[] {
  const codes = new Set<OutputIssueCode>();
  if (CONTROL.test(html)) codes.add('html.character');
  const tokens = tokenizeHtml(html, true);
  if (!tokens.ok) {
    codes.add(tokens.kod);
    return [...codes];
  }
  const list = tokens.tokeny;
  if (list[0]?.typ !== 'doctype') codes.add('html.doctype');
  const stack: string[] = [];
  const ids = new Set<string>();
  const fragments: string[] = [];
  const labelledBy: string[] = [];
  let lang: string | undefined;
  let root = false;
  let title = false;
  let inTitle = false;
  let noindex = false;
  let day = false;
  for (const [index, token] of list.entries()) {
    if (token.typ === 'text') {
      if (inTitle && token.text.trim() !== '') title = true;
      const parent = stack.at(-1);
      if ((parent === undefined || parent === 'html' || parent === 'head') && NOT_SPACING.test(token.text)) codes.add('html.structure');
      continue;
    }
    if (token.typ !== 'zaciatok' && token.typ !== 'koniec') {
      if (index !== 0) codes.add('html.syntax');
      continue;
    }
    const { meno } = token;
    if (token.typ === 'koniec') {
      if (stack.pop() !== meno) codes.add('html.structure');
      if (meno === 'title') inTitle = false;
      continue;
    }
    if (FORBIDDEN_TAGS.has(meno)) codes.add('html.forbiddenTag');
    else if (!ALLOWED_TAGS.has(meno)) codes.add('html.tagNotAllowed');
    // Jediný `html` ako koreň, ostatné len vnútri neho. / One `html` root, everything else inside it.
    if ((meno === 'html') !== (stack.length === 0) || (meno === 'html' && root)) codes.add('html.structure');
    if (meno === 'html') root = true;
    const attributes = new Map<string, string>();
    for (const [name, value] of token.atributy) {
      if (attributes.has(name)) codes.add('html.attributeDuplicate');
      attributes.set(name, value);
      if (name.startsWith('on') || FORBIDDEN_ATTRIBUTES.has(name)) codes.add('html.forbiddenAttribute');
      else if (!ALLOWED_ATTRIBUTES.has(name)) codes.add('html.attributeNotAllowed');
      else if (!validValue(meno, name, value, context.manifest)) codes.add('html.attributeValue');
      if (name === 'aria-labelledby') labelledBy.push(...value.split(' '));
      if (URL_ATTRIBUTES.has(name) && /javascript:|vbscript:|data:/.test(value.replace(/[\s\u0000-\u001F]/g, '').toLowerCase())) {
        codes.add('html.forbiddenAttribute');
      }
      if (name === 'id') ids.add(value);
    }
    checkElement(meno, attributes, context, codes, fragments);
    if (attributes.get('class')?.split(' ').includes(DEN_VARIANTU)) {
      // Základný variant deň nenesie, variant len ten svoj. / Only a day variant names a day, and only its own.
      if (context.den === undefined || meno !== 'time' || attributes.get('datetime') !== context.den) codes.add('html.dayMismatch');
      day = true;
    }
    if (meno === 'html') lang = attributes.get('lang');
    if (meno === 'title') inTitle = true;
    if (meno === 'meta' && attributes.get('name') === 'robots' && /(^|,\s*)noindex(\s*,|$)/.test(attributes.get('content') ?? '')) noindex = true;
    if (!VOIDS.has(meno)) stack.push(meno);
  }
  if (stack.length > 0) codes.add('html.structure');
  if (lang !== context.jazyk) codes.add('html.language');
  if (!title) codes.add('html.title');
  if (context.nenajdene && !noindex) codes.add('html.noindex');
  if (context.den !== undefined && !day) codes.add('html.dayMismatch');
  for (const id of fragments) if (!ids.has(id)) codes.add('html.urlNotAllowed');
  for (const id of labelledBy) if (!ids.has(id)) codes.add('html.attributeValue');
  return [...codes];
}

/**
 * Hodnota povoleného atribútu: vymenované hodnoty (povrch témy, rola, tabindex, aria-*…), tokeny (rel, class),
 * tvar (dátum, id, jazyk odkazu z jazykov portálu) a prvok, na ktorom smie byť. / Checks a value of an allowed attribute.
 */
function validValue(meno: string, name: string, value: string, manifest: Manifest): boolean {
  const only = ONLY_ON.get(name);
  if (only && !only.has(meno)) return false;
  if (name === 'lang' && meno === 'html') return isLanguage(value);
  const allowed = ENUMS.get(name);
  if (allowed) return allowed.has(value);
  const tokens = TOKENS.get(name);
  if (tokens) {
    // Prázdna trieda je neškodná (renderer ju niekedy zapíše). / An empty class is harmless.
    if (name === 'class' && value === '') return true;
    const list = value.split(' ');
    return list.every((token) => (tokens instanceof RegExp ? tokens.test(token) : tokens.has(token)));
  }
  switch (name) {
    case 'hreflang':
      return value === 'x-default' || (manifest.jazyky as readonly string[]).includes(value);
    case 'datetime':
      return DATETIME.test(value);
    case 'id':
      return ID.test(value);
    case 'aria-labelledby':
      return value.split(' ').every((id) => ID.test(id));
    case 'aria-label':
      return value.trim() !== '' && value.length <= 300;
    default:
      return true;
  }
}

/** Adresy a rozmery podľa prvku. / URLs and dimensions by element. */
function checkElement(meno: string, attributes: ReadonlyMap<string, string>, context: HtmlContext, codes: Set<OutputIssueCode>, fragments: string[]): void {
  const href = attributes.get('href');
  const src = attributes.get('src');
  const { manifest } = context;
  const portalUrl = `https://${manifest.portal}.${manifest.domena}`;
  const page = (cesta: string): boolean => manifest.subory[cesta]?.typ === 'html' && Object.hasOwn(manifest.subory, cesta);
  const object = (cesta: string, image: boolean): boolean => {
    const polozka = Object.hasOwn(manifest.subory, cesta) ? manifest.subory[cesta] : undefined;
    return polozka !== undefined && cesta === cestaObjektu(polozka) && isImage(polozka.typ) === image;
  };
  const shared = (cesta: string): boolean => cesta === ICON || (ASSET.test(cesta) && context.assets.has(cesta));
  // Odkaz s hreflang (a canonical/alternate) len na stránku tohto portálu. / hreflang targets only this portal.
  const ownPage = (value: string): boolean => {
    const cesta = value.startsWith(portalUrl) ? value.slice(portalUrl.length) : value;
    return cesta.startsWith('/') && page(cesta);
  };
  if (src !== undefined && meno !== 'img') codes.add('html.attributeNotAllowed');
  if (href !== undefined && meno !== 'a' && meno !== 'link') codes.add('html.attributeNotAllowed');
  if (attributes.has('hreflang') && (href === undefined || !ownPage(href))) codes.add('html.urlNotAllowed');
  if (meno === 'meta' && !validMeta(attributes)) codes.add('html.attributeValue');
  if (meno === 'img') {
    if (src === undefined || !(object(src, true) || shared(src))) codes.add('html.urlNotAllowed');
    if (!DIMENSION.test(attributes.get('width') ?? '') || !DIMENSION.test(attributes.get('height') ?? '')) codes.add('html.imageSize');
  } else if (meno === 'link') {
    const rel = (attributes.get('rel') ?? '').toLowerCase().split(/\s+/);
    const own = rel.includes('canonical') || rel.includes('alternate');
    if (href === undefined || !(own ? ownPage(href) : object(href, false) || object(href, true) || shared(href))) codes.add('html.urlNotAllowed');
  } else if (meno === 'a' && href !== undefined) {
    const hash = href.indexOf('#');
    const base = hash === -1 ? href : href.slice(0, hash);
    if (href.startsWith('#')) {
      if (href.length === 1) codes.add('html.urlNotAllowed');
      else fragments.push(href.slice(1));
    } else if (href.startsWith('/')) {
      // Stránka výstupu, alebo obrázok výstupu (väčší obrázok galérie; bez dotazu a kotvy) – nikdy CSS či cudzí objekt.
      // A page of the output, or exactly one of its images (the gallery's larger file), never CSS or anything else.
      if (!page(base) && !object(href, true)) codes.add('html.urlNotAllowed');
    } else {
      // Externé: https, http, mailto podľa gramatiky ADR-0011 a bez zmeny pri normalizácii. / External links.
      const parsed = parseHref(href);
      if (!parsed.ok || parsed.url !== href || !/^(?:https?:\/\/|mailto:)/.test(href)) codes.add('html.urlNotAllowed');
    }
  }
}

/** `<meta charset>` samotné, alebo presne `name` + `content` s overenou hodnotou. / A lone charset, or name + content. */
function validMeta(attributes: ReadonlyMap<string, string>): boolean {
  if (attributes.has('charset')) return attributes.size === 1;
  const name = attributes.get('name');
  const content = attributes.get('content');
  if (name === undefined || content === undefined || attributes.size !== 2) return false;
  return META_CONTENT.get(name)?.has(content) ?? (name === 'description' && !isInvisible(content) && !FORBIDDEN_TEXT.test(content));
}

/**
 * Pravidlá CSS témy: žiadne načítanie zdrojov ani skryté konštrukcie. Číta spoločné čítanie (css.ts); čo sa nedá
 * prečítať jednoznačne, neprejde. Zakázané slová a „@“ platia aj v reťazcoch – téma ich tam nepotrebuje.
 * Theme CSS rules on top of the shared reader; whatever cannot be read unambiguously is refused.
 */
export function checkCss(css: string): OutputIssueCode[] {
  const codes = new Set<OutputIssueCode>();
  // Escape „\“ by skryl ktorékoľvek slovo (u\72l = url), „<“ by ukončil štýl či komentár HTML. / No escapes, no "<".
  if (css.includes('\\') || css.includes('<')) codes.add('css.forbidden');
  const { chyby, kod, retazce, pravidla } = citajCss(css);
  for (const chyba of chyby) codes.add(CSS_READING[chyba]);
  const text = [kod, ...retazce].join('\n').toLowerCase();
  for (const word of CSS_FORBIDDEN) if (text.includes(word)) codes.add('css.forbidden');
  if (CSS_BEHAVIOR.test(text)) codes.add('css.forbidden');
  if (pravidla.some((meno) => !CSS_AT_RULES.has(meno)) || retazce.some((retazec) => retazec.includes('@'))) codes.add('css.atRule');
  return [...codes];
}
