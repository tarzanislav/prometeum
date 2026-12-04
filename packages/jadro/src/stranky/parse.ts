// Vstupné body: parsePage() overí stránku zo sekcií, parseWeb() údaje webu pre hlavičku a pätu (ADR-0015).
// Parse, don't trust – ako ADR-0011: nikdy nevyhodia výnimku, pri chybe nevrátia nič z výsledku.
// Entry points for pages and site data. They never throw and never return a partial result.
import { LIMITS, record } from '../blocks/model.ts';
import { parseHref } from '../blocks/url.ts';
import { StopValidation, asArray, element, field } from '../blocks/validator.ts';
import type { InputRecord } from '../blocks/validator.ts';
import { Checker, readContext } from './checker.ts';
import { PAGE_LIMITS, PAGE_SCHEMA_VERSION } from './model.ts';
import type { Contact, FooterColumn, Logo, Page, PageContext, PageIssue, PageResult, Section, Web, WebContext, WebResult } from './model.ts';
import { readSection } from './sections.ts';
import type { SectionMeta } from './sections.ts';
import { Fields, altText, compact, icon, identifier, integer, label, linkItem, list, object, plainText, title } from './slots.ts';
import type { Slot } from './slots.ts';

const PAGE_FIELDS = Object.freeze(['schema', 'sekcie']);
const WEB_FIELDS = Object.freeze(['schema', 'nazov', 'podnadpis', 'popis', 'logo', 'ponuka', 'kontakt', 'pata']);

// Vykresliť sa smú len stránky a údaje webu z parsePage()/parseWeb() (obrana do hĺbky ako WeakSet dokumentov, ADR-0011).
// Only pages and site data created by parsePage()/parseWeb() may be rendered; they are deeply frozen.
const PARSED_PAGES = new WeakSet<Page>();
const PARSED_WEBS = new WeakSet<Web>();

/** Vznikla stránka v parsePage()? Interné pre renderer. / Was the page created by parsePage()? */
export function isParsedPage(page: unknown): page is Page {
  return typeof page === 'object' && page !== null && PARSED_PAGES.has(page as Page);
}

/** Vznikli údaje webu v parseWeb()? Interné pre renderer. / Was the site data created by parseWeb()? */
export function isParsedWeb(web: unknown): web is Web {
  return typeof web === 'object' && web !== null && PARSED_WEBS.has(web as Web);
}

function failure(issues: readonly PageIssue[]): { readonly ok: false; readonly issues: readonly PageIssue[] } {
  return record({ ok: false, issues: Object.freeze([...issues]) });
}

/** Spustí čítanie; výnimka zo vstupu (getter, Proxy…) = odmietnutie. / Anything thrown while reading means reject. */
function run<T>(c: Checker, read: () => T | undefined): T | undefined {
  try {
    const result = read();
    return c.count === 0 ? result : undefined;
  } catch (error) {
    if (!(error instanceof StopValidation)) c.issues.push(record({ path: '', code: 'document.unreadable' }));
    return undefined;
  }
}

/** Koreňový objekt a verzia schémy. / The root object and its schema version. */
function readRoot(c: Checker, input: unknown, allowed: readonly string[]): InputRecord | undefined {
  const root = input === undefined ? c.report('', 'type.notObject') : c.object(input, '');
  if (!root) return undefined;
  c.fields(root, '', allowed);
  const schema = field(root, 'schema');
  // Inú verziu schémy podľa pravidiel v1 neoverujeme. / Other schema versions are not checked against v1 rules.
  if (schema !== PAGE_SCHEMA_VERSION) return c.report('/schema', schema === undefined ? 'field.missing' : 'document.schemaUnsupported');
  return root;
}

/**
 * Overí nedôveryhodnú stránku (výsledok JSON.parse) v kontexte portálu a témy. Vráti nový, hlboko zmrazený
 * objekt bez prototypov, alebo chyby so stabilnými kódmi (JSON Pointer). Nikdy nevyhodí výnimku.
 * Validates an untrusted page in the context of the portal and theme. Never throws.
 */
export function parsePage(input: unknown, context: PageContext): PageResult {
  const checked = readContext(context, true);
  if (!checked) return failure([record({ path: '', code: 'context.invalid' })]);
  const c = new Checker(checked);
  const page = run(c, () => readPage(c, input));
  if (!page) return failure(c.issues);
  PARSED_PAGES.add(page);
  return record({ ok: true, page });
}

function readPage(c: Checker, input: unknown): Page | undefined {
  const root = readRoot(c, input, PAGE_FIELDS);
  if (!root) return undefined;
  const items = c.block((v) => asArray(v, field(root, 'sekcie'), '/sekcie'));
  if (!items) return undefined;
  const length = items.length;
  if (length > PAGE_LIMITS.sections) return c.report('/sekcie', 'page.tooManySections');
  const sections: Section[] = [];
  const closed = new Set<string>();
  let group: string | undefined;
  let intros = 0;
  for (let index = 0; index < length; index += 1) {
    const path = `/sekcie/${index}`;
    const meta: SectionMeta = { frame: [] };
    const section = readSection(c, element(items, index), path, false, meta);
    if (section) sections.push(section);
    if (meta.typ === undefined) continue; // nečitateľná sekcia skupinu neprerušuje / unreadable sections are skipped
    if (meta.typ === 'uvod') intros += 1;
    if (meta.skupina !== undefined && meta.skupina === group) {
      // Rám skupiny určuje prvá sekcia. / The first section of a group defines its frame.
      for (const key of meta.frame) c.report(`${path}/${key}`, 'section.fieldNotAllowed');
    } else {
      if (group !== undefined) closed.add(group);
      if (meta.skupina !== undefined && closed.has(meta.skupina)) c.report(`${path}/skupina`, 'section.groupNotContiguous');
    }
    group = meta.skupina;
  }
  // Práve jeden úvod = práve jeden h1. / Exactly one intro means exactly one h1.
  if (intros !== 1) c.report('/sekcie', 'page.introCount');
  c.resolveFragments();
  return record({ schema: PAGE_SCHEMA_VERSION, sekcie: Object.freeze(sections) });
}

/**
 * Overí údaje webu (hlavička a päta) v kontexte portálu. Odkazy „#…“ tu nemajú cieľ (hlavička je na každej
 * stránke), preto sa odmietnu. Nikdy nevyhodí výnimku.
 * Validates untrusted site data; fragment links have no target here and are rejected. Never throws.
 */
export function parseWeb(input: unknown, context: WebContext): WebResult {
  const checked = readContext(context, false);
  if (!checked) return failure([record({ path: '', code: 'context.invalid' })]);
  const c = new Checker(checked);
  const web = run(c, () => readWeb(c, input));
  if (!web) return failure(c.issues);
  PARSED_WEBS.add(web);
  return record({ ok: true, web });
}

// Telefón: nepovinné „+“, skupiny číslic oddelené jednou medzerou (lineárne, bez spätného prehľadávania).
// Phone: optional "+", digit groups separated by single spaces; linear-time pattern.
const PHONE = /^\+?[0-9]+(?: [0-9]+)*$/;
const PHONE_LENGTH = 20;

const phone: Slot<string> = (c, value, path) => {
  if (typeof value !== 'string') return c.report(path, 'type.notString');
  const digits = value.replaceAll(' ', '').replace('+', '').length;
  const valid = value.length <= PHONE_LENGTH && PHONE.test(value) && digits >= 6 && digits <= 15;
  return valid ? value : c.report(path, 'contact.phoneInvalid');
};

/** E-mail len ako `mailto:` podľa ADR-0011. / An e-mail address only as an ADR-0011 mailto: link. */
const email: Slot<string> = (c, value, path) => {
  if (typeof value !== 'string') return c.report(path, 'type.notString');
  const result = parseHref(value);
  if (!result.ok) return c.report(path, result.code);
  return result.url.startsWith('mailto:') ? result.url : c.report(path, 'link.schemeNotAllowed');
};

const contact = object<Contact>(['adresa', 'telefon', 'email'], (f) => ({
  adresa: f.may('adresa', plainText(PAGE_LIMITS.titleLength)),
  telefon: f.may('telefon', phone),
  email: f.may('email', email),
}));

const footerColumn = object<FooterColumn>(['nadpis', 'odkazy'], (f) => ({
  nadpis: f.need('nadpis', label),
  odkazy: f.need('odkazy', list(linkItem, 1, PAGE_LIMITS.footerLinks)),
}));

const LOGO_FIELDS = Object.freeze(['emblem', 'subor', 'sirka', 'vyska', 'alt']);
const IMAGE_LOGO_FIELDS = Object.freeze(['subor', 'sirka', 'vyska', 'alt']);
const fileId = identifier('image.fileInvalid');
const dimension = integer(1, LIMITS.imageDimension, 'image.sizeInvalid');

/** Logo: emblém zo sady, alebo obrázok s rozmermi a alt – nie oboje. / An emblem or an image, never both. */
const logo: Slot<Logo> = (c, value, path) => {
  const input = c.object(value, path);
  if (!input) return undefined;
  const before = c.count;
  c.fields(input, path, LOGO_FIELDS);
  const f = new Fields(c, input, path);
  if (f.has('emblem')) {
    if (IMAGE_LOGO_FIELDS.some((key) => f.has(key))) c.report(path, 'fields.exactlyOne');
    const emblem = f.need('emblem', icon);
    return emblem !== undefined && c.count === before ? record({ emblem }) : undefined;
  }
  const image = { subor: f.need('subor', fileId), sirka: f.need('sirka', dimension), vyska: f.need('vyska', dimension), alt: f.need('alt', altText) };
  return c.count === before ? (compact(image) as Logo) : undefined;
};

function readWeb(c: Checker, input: unknown): Web | undefined {
  const root = readRoot(c, input, WEB_FIELDS);
  if (!root) return undefined;
  const f = new Fields(c, root, '');
  const web = {
    schema: PAGE_SCHEMA_VERSION,
    nazov: f.need('nazov', title),
    podnadpis: f.may('podnadpis', title),
    popis: f.may('popis', title),
    logo: f.may('logo', logo),
    ponuka: f.need('ponuka', list(linkItem, 1, PAGE_LIMITS.menuItems)),
    kontakt: f.may('kontakt', contact),
    pata: f.may('pata', list(footerColumn, 0, PAGE_LIMITS.footerColumns)),
  };
  c.resolveFragments();
  return compact(web) as Web;
}
