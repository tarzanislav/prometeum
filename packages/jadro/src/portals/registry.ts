// Register portálov v1: schéma a overenie „vytlačeného“ dátového súboru (ADR-0013). Verejná časť ho len číta.
// Názvy portálov sú dáta (aj per jazyk), nie kód. Žiadne osobné údaje – schéma ich nemá kam uložiť.
// Portal registry v1: schema and validation of the printed data file. Names are data, never code; no personal data.
import { record } from '../blocks/model.ts';
import { FORBIDDEN_TEXT, HIDDEN_CHARACTER, isInvisible } from '../blocks/unicode.ts';
import { element } from '../blocks/validator.ts';
import { LANGUAGES, isLanguage } from '../languages.ts';
import type { Language } from '../languages.ts';
import { isReservedName } from './reserved.ts';

export const REGISTRY_SCHEMA_VERSION = 1;

/**
 * Stavy portálu: „preparing“ = verejne len zástupná stránka „pripravujeme“, „published“ = vytlačený portál z R2
 * (ADR-0016, bod 11). / Portal states: a coming-soon page, or the printed portal served from R2.
 */
export const PORTAL_STATUSES = Object.freeze(['preparing', 'published'] as const);
export type PortalStatus = (typeof PORTAL_STATUSES)[number];

export const REGISTRY_LIMITS = Object.freeze({
  /** portály v registri / portals per registry */
  portals: 1000,
  /** najkratší a najdlhší slug / shortest and longest slug */
  slugMin: 3,
  slugMax: 32,
  /** znaky názvu portálu / characters of a portal name */
  nameLength: 80,
});

export interface Portal {
  /** Meno subdomény: <slug>.<doména platformy>. / Subdomain name. */
  readonly slug: string;
  readonly status: PortalStatus;
  /** Jazyky portálu v poradí; prvý nemusí byť predvolený. / The portal's languages. */
  readonly languages: readonly Language[];
  readonly defaultLanguage: Language;
  /** Názov v každom jazyku portálu (a v žiadnom inom). / The name in each of the portal's languages, and no other. */
  readonly name: { readonly [L in Language]?: string };
}

export interface PortalRegistry {
  readonly schema: typeof REGISTRY_SCHEMA_VERSION;
  readonly portals: readonly Portal[];
}

export const REGISTRY_ISSUE_CODES = Object.freeze([
  'registry.unreadable',
  'registry.schemaUnsupported',
  'registry.tooManyPortals',
  'type.notObject',
  'type.notArray',
  'field.missing',
  'field.unknown',
  'portal.slugInvalid',
  'portal.slugReserved',
  'portal.slugDuplicate',
  'portal.statusInvalid',
  'portal.languagesInvalid',
  'portal.defaultLanguageInvalid',
  'portal.nameInvalid',
] as const);
export type RegistryIssueCode = (typeof REGISTRY_ISSUE_CODES)[number];

/** Chyba registra; path je JSON Pointer (RFC 6901). / A registry issue; path is a JSON Pointer. */
export interface RegistryIssue {
  readonly path: string;
  readonly code: RegistryIssueCode;
}

export type RegistryResult =
  | { readonly ok: true; readonly registry: PortalRegistry }
  | { readonly ok: false; readonly issues: readonly RegistryIssue[] };

/** Prázdny register – bezpečný stav, keď sa register nedá overiť. / The empty registry, used when validation fails. */
export const EMPTY_REGISTRY: PortalRegistry = record({ schema: REGISTRY_SCHEMA_VERSION, portals: Object.freeze([]) });

const REGISTRY_FIELDS = Object.freeze(['schema', 'portals']);
const PORTAL_FIELDS = Object.freeze(['slug', 'status', 'languages', 'defaultLanguage', 'name']);
// Malé písmená ASCII, číslice a jednoduché pomlčky medzi nimi, začína písmenom. Vylučuje „--“, a teda aj punycode
// (xn--) a iné vyhradené predpony RFC 5891. Lineárny čas: skupiny oddeľuje pomlčka, nie je čo skúšať znova.
// Lowercase ASCII letters and digits with single inner hyphens, starting with a letter; no "--", so no punycode.
const SLUG = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

/** Má hodnota tvar slugu portálu (dĺžka a znaky)? Vyhradené mená rieši register. / Is it shaped like a portal slug? */
export function jeSlugPortalu(value: unknown): value is string {
  return typeof value === 'string' && value.length >= REGISTRY_LIMITS.slugMin && value.length <= REGISTRY_LIMITS.slugMax && SLUG.test(value);
}

type Input = Readonly<Record<string, unknown>>;

class Issues {
  readonly list: RegistryIssue[] = [];

  report(path: string, code: RegistryIssueCode): undefined {
    this.list.push(record({ path, code }));
    return undefined;
  }
}

/** Obyčajný objekt (ako z JSON.parse). / A plain object such as JSON.parse creates. */
function asObject(issues: Issues, value: unknown, path: string): Input | undefined {
  if (value === undefined) return issues.report(path, 'field.missing');
  const prototype: unknown = typeof value === 'object' && value !== null ? Object.getPrototypeOf(value) : undefined;
  if (Array.isArray(value) || (prototype !== Object.prototype && prototype !== null)) return issues.report(path, 'type.notObject');
  return value as Input;
}

/** Každé pole sa prečíta raz; zdedené sa ignorujú, neznáme (aj symboly) sú chyba. / Reads each own field once. */
function readFields(issues: Issues, input: Input, path: string, allowed: readonly string[]): Map<string, unknown> {
  const fields = new Map<string, unknown>();
  for (const key of Reflect.ownKeys(input)) {
    if (typeof key === 'string' && allowed.includes(key)) fields.set(key, input[key]);
    else issues.report(typeof key === 'string' && /^[A-Za-z0-9_$.-]{1,64}$/.test(key) ? `${path}/${key}` : path, 'field.unknown');
  }
  return fields;
}

/**
 * Overí nedôveryhodný vstup (výsledok JSON.parse) a vráti nový, hlboko zmrazený register bez prototypov,
 * alebo zoznam chýb so stabilnými kódmi. Pri chybe nikdy nevráti časť registra. Nikdy nevyhodí výnimku.
 * Validates untrusted input and returns a new deeply frozen registry or a list of issues. Never throws.
 */
export function parseRegistry(input: unknown): RegistryResult {
  const issues = new Issues();
  let registry: PortalRegistry | undefined;
  try {
    registry = readRegistry(issues, input);
  } catch {
    // Getter alebo Proxy, ktorý vyhodí výnimku = odmietnutie. / Anything thrown while reading means reject.
    issues.report('', 'registry.unreadable');
  }
  if (registry === undefined || issues.list.length > 0) return record({ ok: false, issues: Object.freeze(issues.list) });
  return record({ ok: true, registry });
}

function readRegistry(issues: Issues, input: unknown): PortalRegistry | undefined {
  const object = asObject(issues, input, '');
  if (!object) return undefined;
  const fields = readFields(issues, object, '', REGISTRY_FIELDS);
  const schema = fields.get('schema');
  if (schema !== REGISTRY_SCHEMA_VERSION) {
    return issues.report('/schema', schema === undefined ? 'field.missing' : 'registry.schemaUnsupported');
  }
  const items = fields.get('portals');
  if (items === undefined) return issues.report('/portals', 'field.missing');
  if (!Array.isArray(items)) return issues.report('/portals', 'type.notArray');
  const length = items.length;
  if (length > REGISTRY_LIMITS.portals) return issues.report('/portals', 'registry.tooManyPortals');
  const slugs = new Set<string>();
  const portals: Portal[] = [];
  for (let index = 0; index < length; index += 1) {
    const portal = readPortal(issues, element(items, index), `/portals/${index}`, slugs);
    if (portal) portals.push(portal);
  }
  return record({ schema: REGISTRY_SCHEMA_VERSION, portals: Object.freeze(portals) });
}

function readPortal(issues: Issues, value: unknown, path: string, slugs: Set<string>): Portal | undefined {
  const object = asObject(issues, value, path);
  if (!object) return undefined;
  const before = issues.list.length;
  const fields = readFields(issues, object, path, PORTAL_FIELDS);
  const slug = readSlug(issues, fields.get('slug'), `${path}/slug`, slugs);
  const status = fields.get('status');
  if (!(PORTAL_STATUSES as readonly unknown[]).includes(status)) {
    issues.report(`${path}/status`, status === undefined ? 'field.missing' : 'portal.statusInvalid');
  }
  const languages = readLanguages(issues, fields.get('languages'), `${path}/languages`);
  const defaultLanguage = fields.get('defaultLanguage');
  if (!isLanguage(defaultLanguage) || (languages !== undefined && !languages.includes(defaultLanguage))) {
    issues.report(`${path}/defaultLanguage`, defaultLanguage === undefined ? 'field.missing' : 'portal.defaultLanguageInvalid');
  }
  const name = languages && readName(issues, fields.get('name'), `${path}/name`, languages);
  if (issues.list.length > before || !slug || !languages || !name || !isLanguage(defaultLanguage)) return undefined;
  return record({ slug, status: status as PortalStatus, languages, defaultLanguage, name });
}

function readSlug(issues: Issues, value: unknown, path: string, slugs: Set<string>): string | undefined {
  if (value === undefined) return issues.report(path, 'field.missing');
  if (!jeSlugPortalu(value)) return issues.report(path, 'portal.slugInvalid');
  if (isReservedName(value)) return issues.report(path, 'portal.slugReserved');
  if (slugs.has(value)) return issues.report(path, 'portal.slugDuplicate');
  slugs.add(value);
  return value;
}

function readLanguages(issues: Issues, value: unknown, path: string): readonly Language[] | undefined {
  if (value === undefined) return issues.report(path, 'field.missing');
  if (!Array.isArray(value)) return issues.report(path, 'type.notArray');
  const languages: Language[] = [];
  const length = value.length;
  if (length === 0 || length > LANGUAGES.length) return issues.report(path, 'portal.languagesInvalid');
  for (let index = 0; index < length; index += 1) {
    const language = element(value, index);
    if (!isLanguage(language) || languages.includes(language)) return issues.report(path, 'portal.languagesInvalid');
    languages.push(language);
  }
  return Object.freeze(languages);
}

function readName(issues: Issues, value: unknown, path: string, languages: readonly Language[]): Portal['name'] | undefined {
  const object = asObject(issues, value, path);
  if (!object) return undefined;
  const before = issues.list.length;
  const fields = readFields(issues, object, path, languages);
  const name: { [L in Language]?: string } = {};
  for (const language of languages) {
    const text = readText(fields.get(language));
    if (text === undefined) issues.report(`${path}/${language}`, fields.has(language) ? 'portal.nameInvalid' : 'field.missing');
    else name[language] = text;
  }
  return issues.list.length > before ? undefined : record(name);
}

/**
 * Názov: neprázdny, bez okrajových medzier, bez riadiacich, bidi a tag znakov (FORBIDDEN_TEXT) a bez akéhokoľvek
 * skrytého či formátovacieho znaku (HIDDEN_CHARACTER) – pravidlá zdieľa s overením blokov; normalizovaný na NFC.
 * A name: not blank, no surrounding spaces, no forbidden and no hidden character anywhere (shared rules); NFC.
 */
function readText(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > REGISTRY_LIMITS.nameLength || value !== value.trim()) return undefined;
  if (!value.isWellFormed() || FORBIDDEN_TEXT.test(value) || HIDDEN_CHARACTER.test(value) || isInvisible(value)) return undefined;
  const text = value.normalize('NFC');
  return text.length > REGISTRY_LIMITS.nameLength ? undefined : text;
}

/** Portál podľa slugu, inak undefined. / The portal with this slug, if any. */
export function findPortal(registry: PortalRegistry, slug: string): Portal | undefined {
  return registry.portals.find((portal) => portal.slug === slug);
}

/** Názov portálu v jazyku; pre jazyk mimo portálu vráti slug. / The portal name, or the slug for a foreign language. */
export function portalName(portal: Portal, language: Language): string {
  return portal.name[language] ?? portal.slug;
}
