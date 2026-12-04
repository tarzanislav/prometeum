// Brána tlače (ADR-0016, bod 7): posledná kontrola celého výstupu pred zápisom. HTML číta prísny tokenizér (len
// gramatika HtmlWriter), značky a atribúty len zo zoznamov v html.ts (jediný zdroj pravdy) a výslovné zákazy navyše;
// adresy len na objekty a stránky výstupu, spoločné súbory a overené externé odkazy (ADR-0011); CSS bez načítania
// cudzích zdrojov; obrázky s podpisom podľa typu. Jediná chyba = žiadny výstup. Chyby nenesú obsah dokumentu.
// The print gate: the last check of the whole output before it is written; one issue means no output at all.
import { record } from '../blocks/model.ts';
import { parseHref } from '../blocks/url.ts';
import { ATTRIBUTE_NAMES, CONTAINER_TAGS, PAGE_ATTRIBUTE_NAMES, PAGE_CONTAINER_TAGS, PAGE_VOID_TAGS, VOID_TAGS } from '../html.ts';
import type { Language } from '../languages.ts';
import { resolvePath } from './cesta.ts';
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
  /** Spoločné súbory `/assets/<meno>` zo site/assets; bez zoznamu sa overí len tvar mena. / Known shared assets. */
  readonly assets?: ReadonlySet<string>;
}

export const OUTPUT_ISSUE_CODES = Object.freeze([
  'output.objectMissing',
  'output.objectUnused',
  'output.sizeMismatch',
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
  'html.urlNotAllowed',
  'html.imageSize',
  'html.language',
  'html.title',
  'html.noindex',
  'css.character',
  'css.comment',
  'css.forbidden',
  'css.atRule',
  'image.signature',
] as const);
export type OutputIssueCode = (typeof OUTPUT_ISSUE_CODES)[number];

/** Chyba výstupu: objekt (cesta v manifeste alebo `<hash>.<typ>`) a kód. / An output issue: object and code. */
export interface OutputIssue {
  readonly objekt: string;
  readonly code: OutputIssueCode;
}

export type OutputResult = { readonly ok: true } | { readonly ok: false; readonly issues: readonly OutputIssue[] };

const ALLOWED_TAGS: ReadonlySet<string> = new Set([...CONTAINER_TAGS, ...PAGE_CONTAINER_TAGS, ...VOID_TAGS, ...PAGE_VOID_TAGS]);
const VOIDS: ReadonlySet<string> = new Set([...VOID_TAGS, ...PAGE_VOID_TAGS]);
const ALLOWED_ATTRIBUTES: ReadonlySet<string> = new Set([...ATTRIBUTE_NAMES, ...PAGE_ATTRIBUTE_NAMES]);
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
// Riadiace znaky okrem nového riadka (C0, DEL, C1). / Control characters except the newline.
const CONTROL = /[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/;
const CSS_CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/;
const CSS_FORBIDDEN = ['url(', '@import', 'expression', 'javascript:', 'image(', 'image-set(', 'src(', 'element(', 'cross-fade(', '-moz-binding', 'behavior'];
const CSS_AT_RULES: ReadonlySet<string> = new Set(['layer', 'media', 'supports']);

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
export function checkOutput(vystup: VystupTlace, kontext: KontextBrany = {}): OutputResult {
  const issues: OutputIssue[] = [];
  const report = (objekt: string, code: OutputIssueCode): void => {
    issues.push(record({ objekt, code }));
  };
  try {
    checkAll(vystup, kontext, report);
  } catch {
    report('', 'html.syntax');
  }
  return issues.length === 0 ? record({ ok: true }) : record({ ok: false, issues: Object.freeze(issues) });
}

type Report = (objekt: string, code: OutputIssueCode) => void;

function checkAll(vystup: VystupTlace, kontext: KontextBrany, report: Report): void {
  const { manifest, objekty } = vystup;
  const used = new Set<string>();
  const checked = new Set<string>();
  const entries: [string, PolozkaManifestu, Language, boolean][] = [];
  for (const [cesta, polozka] of Object.entries(manifest.subory)) {
    const resolved = resolvePath(cesta, manifest);
    entries.push([cesta, polozka, resolved.kind === 'subor' ? resolved.jazyk : manifest.predvolenyJazyk, false]);
  }
  for (const jazyk of manifest.jazyky) {
    const polozka = manifest.nenajdene[jazyk];
    if (polozka) entries.push([`404:${jazyk}`, polozka, jazyk, true]);
  }
  for (const [objekt, polozka, jazyk, nenajdene] of entries) {
    const key = kluc(polozka);
    used.add(key);
    const content = objekty.get(key);
    if (content === undefined || (typeof content === 'string') === isImage(polozka.typ)) {
      report(objekt, 'output.objectMissing');
      continue;
    }
    const size = typeof content === 'string' ? utf8Length(content) : content.length;
    if (size !== polozka.velkost || (typeof content === 'string' && !content.isWellFormed())) report(objekt, 'output.sizeMismatch');
    const once = `${key}\n${jazyk}\n${String(nenajdene)}`;
    if (checked.has(once)) continue;
    checked.add(once);
    if (typeof content !== 'string') {
      if (isImage(polozka.typ) && !maPodpis(content, polozka.typ)) report(objekt, 'image.signature');
    } else if (polozka.typ === 'css') {
      for (const code of checkCss(content)) report(objekt, code);
    } else {
      for (const code of checkHtml(content, { manifest, jazyk, nenajdene, assets: kontext.assets })) report(objekt, code);
    }
  }
  for (const key of objekty.keys()) if (!used.has(key)) report(key, 'output.objectUnused');
}

interface HtmlContext {
  readonly manifest: Manifest;
  readonly jazyk: Language;
  readonly nenajdene: boolean;
  readonly assets: ReadonlySet<string> | undefined;
}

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
  let lang: string | undefined;
  let root = false;
  let title = false;
  let inTitle = false;
  let noindex = false;
  for (const [index, token] of list.entries()) {
    if (token.typ === 'text') {
      if (inTitle && token.text.trim() !== '') title = true;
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
      if (URL_ATTRIBUTES.has(name) && /javascript:|vbscript:|data:/.test(value.replace(/[\s\u0000-\u001F]/g, '').toLowerCase())) {
        codes.add('html.forbiddenAttribute');
      }
      if (name === 'id') ids.add(value);
    }
    checkElement(meno, attributes, context, codes, fragments);
    if (meno === 'html') lang = attributes.get('lang');
    if (meno === 'title') inTitle = true;
    if (meno === 'meta' && attributes.get('name') === 'robots' && /(^|,\s*)noindex(\s*,|$)/.test(attributes.get('content') ?? '')) noindex = true;
    if (!VOIDS.has(meno)) stack.push(meno);
  }
  if (stack.length > 0) codes.add('html.structure');
  if (lang !== context.jazyk) codes.add('html.language');
  if (!title) codes.add('html.title');
  if (context.nenajdene && !noindex) codes.add('html.noindex');
  for (const id of fragments) if (!ids.has(id)) codes.add('html.urlNotAllowed');
  return [...codes];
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
  const shared = (cesta: string): boolean => cesta === ICON || (ASSET.test(cesta) && (context.assets === undefined || context.assets.has(cesta)));
  // Odkaz s hreflang (a canonical/alternate) len na stránku tohto portálu. / hreflang targets only this portal.
  const ownPage = (value: string): boolean => {
    const cesta = value.startsWith(portalUrl) ? value.slice(portalUrl.length) : value;
    return cesta.startsWith('/') && page(cesta);
  };
  if (src !== undefined && meno !== 'img') codes.add('html.attributeNotAllowed');
  if (href !== undefined && meno !== 'a' && meno !== 'link') codes.add('html.attributeNotAllowed');
  if (attributes.has('hreflang') && (href === undefined || !ownPage(href))) codes.add('html.urlNotAllowed');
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
      if (!page(base)) codes.add('html.urlNotAllowed');
    } else {
      // Externé: https, http, mailto podľa gramatiky ADR-0011 a bez zmeny pri normalizácii. / External links.
      const parsed = parseHref(href);
      if (!parsed.ok || parsed.url !== href || !/^(?:https?:\/\/|mailto:)/.test(href)) codes.add('html.urlNotAllowed');
    }
  }
}

/** Pravidlá CSS témy: žiadne načítanie zdrojov ani skryté konštrukcie. / Theme CSS rules. */
export function checkCss(css: string): OutputIssueCode[] {
  const codes = new Set<OutputIssueCode>();
  if (!css.isWellFormed() || CSS_CONTROL.test(css)) codes.add('css.character');
  // Escape „\“ by skryl ktorékoľvek slovo (u\72l = url), „<“ by ukončil štýl či komentár HTML. / No escapes, no "<".
  if (css.includes('\\') || css.includes('<')) codes.add('css.forbidden');
  let text = '';
  let at = 0;
  for (;;) {
    const open = css.indexOf('/*', at);
    if (open === -1) break;
    const close = css.indexOf('*/', open + 2);
    if (close === -1) {
      codes.add('css.comment');
      break;
    }
    text += `${css.slice(at, open)} `;
    at = close + 2;
  }
  text = (text + css.slice(at)).toLowerCase();
  for (const word of CSS_FORBIDDEN) if (text.includes(word)) codes.add('css.forbidden');
  for (const match of text.matchAll(/@([a-z-]*)/g)) if (!CSS_AT_RULES.has(match[1] ?? '')) codes.add('css.atRule');
  return [...codes];
}
