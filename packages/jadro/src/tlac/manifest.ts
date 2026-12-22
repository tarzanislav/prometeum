// Manifest v1 vytlačeného portálu (ADR-0016, bod 2): jediný meniteľný objekt portálu v R2. Mapuje kanonické cesty
// na nemenné objekty pomenované hashom obsahu (`<slug>/o/<sha256>.<typ>`). Overuje sa „parse, don't trust“
// (ADR-0011): neznáme polia, cudzí portál, doména či jazyky, nekanonická cesta alebo prekročený limit = odmietnutie.
// Manifest v2 (ADR-0019, bod 3) má navyše povinné pole `dni`: deň okna → cesta stránky → jej variant pre ten deň.
// Manifest of a printed portal: canonical paths → content-addressed objects; strictly validated like ADR-0011.
// Version 2 adds the mandatory `dni` field: a day of the print window → a page path → its variant for that day.
import { record } from '../blocks/model.ts';
import { bratislavskyDen, citajDen, iso, jdn, zJdn } from '../dnes/kalendar.ts';
import { LANGUAGES, isLanguage } from '../languages.ts';
import type { Language } from '../languages.ts';
import { jeSlugPortalu } from '../portals/registry.ts';
import type { Portal } from '../portals/registry.ts';

/** Manifest bez variantov dňa. / A manifest without day variants. */
export const MANIFEST_SCHEMA_VERSION = 1;
/** Manifest s poľom `dni` (ADR-0019, bod 3). / A manifest with the `dni` field. */
export const MANIFEST_SCHEMA_DNI = 2;

/** Typy objektov; SVG nikdy (ADR-0016). / Object types; never SVG. */
export const TYPY_SUBOROV = Object.freeze(['html', 'css', 'avif', 'webp', 'jpg', 'png'] as const);
export type TypSuboru = (typeof TYPY_SUBOROV)[number];
/** Typy obrázkov. / Image types. */
export const TYPY_OBRAZKOV = Object.freeze(['avif', 'webp', 'jpg', 'png'] as const);
export type TypObrazka = (typeof TYPY_OBRAZKOV)[number];

/**
 * `Content-Type` podľa typu – pevná tabuľka, nikdy metadáta úložiska (ADR-0016, bod 10).
 * Content-Type by object type: a fixed table, never storage metadata.
 */
export const TYPY_OBSAHU: Readonly<Record<TypSuboru, string>> = record({
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  avif: 'image/avif',
  webp: 'image/webp',
  jpg: 'image/jpeg',
  png: 'image/png',
});

const KIB = 1024;
const MIB = 1024 * KIB;

/**
 * Limity tlače a manifestu (ADR-0016, bod 2 a 3; dni ADR-0019, bod 3). Manifest na limite sa musí prečítať hlboko pod `cpu_ms: 50` aj
 * dvakrát v jednej požiadavke (Strážca S1): 1 000 ciest / 256 KiB ≈ 3 ms v Node.js. / Print and manifest limits.
 */
export const LIMITY_TLACE = record({
  /** bajty manifestu / manifest bytes */
  manifest: 256 * KIB,
  /** cesty v manifeste / paths in a manifest */
  cesty: 1000,
  /** dni v okne manifestu v2: deň tlače + 14 / days in a v2 manifest: the print day + 14 */
  dni: 15,
  /** položky všetkých dní spolu / entries of all days together */
  polozkyDni: 2000,
  /** najväčší objekt podľa typu / largest object by type */
  html: MIB,
  css: 256 * KIB,
  obrazok: MIB,
  /** dĺžka cesty požiadavky / request path length */
  dlzkaCesty: 256,
  /** úrovne stránky za jazykovou predponou / page levels after the language prefix */
  urovne: 3,
  /** znaky segmentu cesty / characters of a path segment */
  segment: 64,
});

/** Najväčšia veľkosť objektu daného typu. / Size limit of an object type. */
export function limitTypu(typ: TypSuboru): number {
  return typ === 'html' ? LIMITY_TLACE.html : typ === 'css' ? LIMITY_TLACE.css : LIMITY_TLACE.obrazok;
}

export interface PolozkaManifestu {
  /** SHA-256 obsahu, 64 malých hex číslic; zároveň silný ETag / content SHA-256, also the strong ETag */
  readonly hash: string;
  readonly typ: TypSuboru;
  /** bajty / bytes */
  readonly velkost: number;
}

interface ZakladManifestu {
  readonly portal: string;
  readonly domena: string;
  /** čas tlače `YYYY-MM-DDTHH:MM:SSZ` / print time */
  readonly vytlacene: string;
  readonly jazyky: readonly Language[];
  readonly predvolenyJazyk: Language;
  /** kanonická cesta → objekt (objekt bez prototypu) / canonical path → object */
  readonly subory: Readonly<Record<string, PolozkaManifestu>>;
  /** 404 portálu v každom jazyku / the portal's 404 page per language */
  readonly nenajdene: Readonly<Partial<Record<Language, PolozkaManifestu>>>;
}

export interface ManifestV1 extends ZakladManifestu {
  readonly schema: typeof MANIFEST_SCHEMA_VERSION;
}

export interface ManifestV2 extends ZakladManifestu {
  readonly schema: typeof MANIFEST_SCHEMA_DNI;
  /**
   * Bratislavský deň `YYYY-MM-DD` → cesta stránky zo `subory` → variant dňa. Deň ani cesta, ktorá tu nie je, nemá
   * náhradu v inom dni – platí základný variant. / Day → page path → its variant; anything missing means the base page.
   */
  readonly dni: Readonly<Record<string, Readonly<Record<string, PolozkaManifestu>>>>;
}

/** Overený manifest (hlboko zmrazený, bez prototypov). / A validated, deeply frozen manifest. */
export type Manifest = ManifestV1 | ManifestV2;

/** S čím sa manifest musí zhodovať: portál z registra a doména platformy. / What the manifest must match. */
export interface KontextManifestu {
  readonly portal: Portal;
  readonly domena: string;
}

export const MANIFEST_ISSUE_CODES = Object.freeze([
  'manifest.unreadable',
  'manifest.tooLarge',
  'manifest.notAscii',
  'manifest.notCanonical',
  'manifest.schemaUnsupported',
  'manifest.contextInvalid',
  'manifest.tooManyIssues',
  'type.notObject',
  'type.notString',
  'field.missing',
  'field.unknown',
  'manifest.portalMismatch',
  'manifest.domainMismatch',
  'manifest.languagesMismatch',
  'manifest.defaultLanguageMismatch',
  'manifest.printedInvalid',
  'manifest.tooManyPaths',
  'manifest.pathInvalid',
  'manifest.hashInvalid',
  'manifest.typeInvalid',
  'manifest.sizeInvalid',
  'manifest.pathTypeMismatch',
  'manifest.homeMissing',
  'manifest.tooManyDays',
  'manifest.tooManyDayEntries',
  'manifest.dayInvalid',
  'manifest.dayOutOfWindow',
  'manifest.dayPageUnknown',
] as const);
export type ManifestIssueCode = (typeof MANIFEST_ISSUE_CODES)[number];

/** Chyba manifestu; `path` je JSON Pointer (RFC 6901). / A manifest issue; path is a JSON Pointer. */
export interface ManifestIssue {
  readonly path: string;
  readonly code: ManifestIssueCode;
}

export type ManifestResult =
  | { readonly ok: true; readonly manifest: Manifest }
  | { readonly ok: false; readonly issues: readonly ManifestIssue[] };

const HASH = /^[0-9a-f]{64}$/;
const SEGMENT = /^[a-z0-9-]{1,64}$/;
const PRINTED = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
// Prvé segmenty, ktoré stránka nepoužije: jazykové predpony (dva znaky), objekty, spoločné súbory a Cloudflare.
// First segments a page never uses: language prefixes (two characters), objects, shared assets, Cloudflare.
const RESERVED_FIRST = new Set(['o', 'assets', 'cdn-cgi']);
const MANIFEST_FIELDS = Object.freeze(['schema', 'portal', 'domena', 'vytlacene', 'jazyky', 'predvolenyJazyk', 'subory', 'nenajdene']);
const MANIFEST_DNI_FIELDS = Object.freeze([...MANIFEST_FIELDS, 'dni']);
const ENTRY_FIELDS = Object.freeze(['hash', 'typ', 'velkost']);
const MAX_ISSUES = 100;

/** Úvodná stránka jazyka: `/` pre predvolený, inak `/<jazyk>/`. / The home path of a language. */
export function uvodJazyka(jazyk: Language, predvoleny: Language): string {
  return jazyk === predvoleny ? '/' : `/${jazyk}/`;
}

/** Cesta objektu `/o/<hash>.<typ>`. / The public path of an object. */
export function cestaObjektu(polozka: Pick<PolozkaManifestu, 'hash' | 'typ'>): string {
  return `/o/${polozka.hash}.${polozka.typ}`;
}

/** Kľúč R2 objektu – vzniká len z overenej položky, nikdy z požiadavky. / R2 key, only from a validated entry. */
export function klucObjektu(slug: string, polozka: Pick<PolozkaManifestu, 'hash' | 'typ'>): string {
  return `${slug}/o/${polozka.hash}.${polozka.typ}`;
}

/** Kľúč R2 manifestu portálu. / R2 key of a portal's manifest. */
export function klucManifestu(slug: string): string {
  return `${slug}/manifest.json`;
}

/**
 * Dni, pre ktoré smie mať tlač z času `vytlacene` varianty: [D0, D0 + 14], D0 = bratislavský deň toho času. Čas mimo
 * rozsahu hodín (pred rokom 1996, po roku 9999) nemá žiadny. / The days a print made at this time may carry variants for.
 */
export function oknoTlace(vytlacene: string): readonly string[] {
  const d0 = citajDen(bratislavskyDen(Date.parse(vytlacene)));
  if (d0 === undefined) return Object.freeze([]);
  const zaciatok = jdn(d0.rok, d0.mesiac, d0.den);
  const dni = Array.from({ length: LIMITY_TLACE.dni }, (_, posun) => iso(zJdn(zaciatok + posun)));
  return Object.freeze(dni.filter((den) => citajDen(den) !== undefined));
}

const OBJEKT = /^([0-9a-f]{64})\.([a-z]+)$/;

/**
 * Je to presne kľúč, aký vytvorí klucManifestu() alebo klucObjektu()? Kľúč sa rozloží, zloží znova a porovná, takže iný
 * zápis (`..`, `//`, veľké písmená, `_platforma/`, neznámy typ) neprejde. Rozhoduje podľa toho čítač R2 (ADR-0016).
 * Is it exactly a key our own functions build? It is taken apart, rebuilt and compared; the R2 reader accepts no other.
 */
export function jeKlucTlace(kluc: unknown): kluc is string {
  if (typeof kluc !== 'string') return false;
  const [slug, , subor = ''] = kluc.split('/', 3);
  if (!jeSlugPortalu(slug)) return false;
  if (kluc === klucManifestu(slug)) return true;
  const [, hash = '', typ = ''] = OBJEKT.exec(subor) ?? [];
  return Object.hasOwn(TYPY_OBSAHU, typ) && kluc === klucObjektu(slug, { hash, typ: typ as TypSuboru });
}

/**
 * Je to kanonická cesta stránky v jazykoch portálu? `/`, `/<jazyk>/` (nie predvolený) a za nimi najviac tri
 * segmenty `[a-z0-9-]` s koncovou lomkou; prvý segment nemá dva znaky ani nie je `o`, `assets`, `cdn-cgi`.
 * Is this a canonical page path for the portal's languages?
 */
export function jeCestaStranky(cesta: string, jazyky: readonly Language[], predvoleny: Language): boolean {
  if (cesta.length > LIMITY_TLACE.dlzkaCesty || !cesta.startsWith('/') || !cesta.endsWith('/')) return false;
  if (cesta === '/') return true;
  const segmenty = cesta.slice(1, -1).split('/');
  const prvy = segmenty[0] ?? '';
  const predpona = prvy.length === 2 && isLanguage(prvy) && prvy !== predvoleny && jazyky.includes(prvy);
  const stranka = predpona ? segmenty.slice(1) : segmenty;
  if (stranka.length > LIMITY_TLACE.urovne || !stranka.every((segment) => SEGMENT.test(segment))) return false;
  const zaciatok = stranka[0];
  return zaciatok === undefined || (zaciatok.length !== 2 && !RESERVED_FIRST.has(zaciatok));
}

/** JSON Pointer (RFC 6901) pre kľúč – len neškodné kľúče, inak rodič. / A pointer for a plain key, else the parent. */
function pointer(parent: string, key: string): string {
  return key.length <= LIMITY_TLACE.dlzkaCesty && /^[A-Za-z0-9/._-]*$/.test(key) ? `${parent}/${key.replaceAll('/', '~1')}` : parent;
}

class Issues {
  readonly list: ManifestIssue[] = [];

  report(path: string, code: ManifestIssueCode): undefined {
    this.list.push(record({ path, code }));
    if (this.list.length >= MAX_ISSUES) {
      this.list.push(record({ path: '', code: 'manifest.tooManyIssues' }));
      throw new StopManifest();
    }
    return undefined;
  }
}

class StopManifest {}

type Input = Readonly<Record<string, unknown>>;

function asObject(issues: Issues, value: unknown, path: string): Input | undefined {
  if (value === undefined) return issues.report(path, 'field.missing');
  const prototype: unknown = typeof value === 'object' && value !== null ? Object.getPrototypeOf(value) : undefined;
  if (Array.isArray(value) || (prototype !== Object.prototype && prototype !== null)) return issues.report(path, 'type.notObject');
  return value as Input;
}

/** Vlastné polia zo zoznamu, každé prečítané raz; neznáme sú chyba. / Own listed fields, each read once. */
function fields(issues: Issues, input: Input, path: string, allowed: readonly string[]): Map<string, unknown> {
  const out = new Map<string, unknown>();
  for (const key of Reflect.ownKeys(input)) {
    if (typeof key === 'string' && allowed.includes(key)) out.set(key, input[key]);
    else issues.report(typeof key === 'string' ? pointer(path, key) : path, 'field.unknown');
  }
  return out;
}

/**
 * Overí text manifestu (kanonický JSON, len ASCII, ≤ 256 KiB) voči portálu z registra a doméne platformy. Vráti nový,
 * hlboko zmrazený manifest bez prototypov, alebo chyby so stabilnými kódmi. Nikdy nevyhodí výnimku.
 * Validates manifest text against the registry portal and platform domain. Never throws.
 */
export function parseManifest(text: unknown, kontext: KontextManifestu): ManifestResult {
  const issues = new Issues();
  let manifest: Manifest | undefined;
  try {
    manifest = read(issues, text, kontext);
  } catch (error) {
    if (!(error instanceof StopManifest)) issues.list.push(record({ path: '', code: 'manifest.unreadable' }));
  }
  if (manifest === undefined || issues.list.length > 0) return record({ ok: false, issues: Object.freeze([...issues.list]) });
  return record({ ok: true, manifest });
}

function read(issues: Issues, text: unknown, kontext: KontextManifestu): Manifest | undefined {
  const { portal, domena } = kontext;
  if (typeof portal !== 'object' || portal === null || typeof domena !== 'string') return issues.report('', 'manifest.contextInvalid');
  if (typeof text !== 'string') return issues.report('', 'type.notString');
  // Len ASCII: dĺžka v znakoch je potom dĺžka v bajtoch a nič sa nedá skryť. / ASCII only: length = bytes.
  if (text.length > LIMITY_TLACE.manifest) return issues.report('', 'manifest.tooLarge');
  if (/[^\x20-\x7e\n\r\t]/.test(text)) return issues.report('', 'manifest.notAscii');
  // Len kanonický JSON – presne to, čo zapíše JSON.stringify v tlači. Dvojitý kľúč, medzera navyše či iný zápis čísla
  // by iný nástroj (záloha, správa) mohol prečítať inak než Worker (K1-N4). / Exactly what JSON.stringify writes:
  // no duplicate keys, extra spaces or other number forms that another tool could read differently.
  const data = JSON.parse(text) as unknown;
  if (JSON.stringify(data) !== text) return issues.report('', 'manifest.notCanonical');
  const root = asObject(issues, data, '');
  if (!root) return undefined;
  // Pole `dni` pozná len verzia 2; vo verzii 1 je neznáme. / Only version 2 knows `dni`.
  const sDnami = Object.hasOwn(root, 'schema') && root['schema'] === MANIFEST_SCHEMA_DNI;
  const f = fields(issues, root, '', sDnami ? MANIFEST_DNI_FIELDS : MANIFEST_FIELDS);
  const schema = f.get('schema');
  if (!sDnami && schema !== MANIFEST_SCHEMA_VERSION) return issues.report('/schema', schema === undefined ? 'field.missing' : 'manifest.schemaUnsupported');
  const slug = f.get('portal');
  if (slug === undefined) issues.report('/portal', 'field.missing');
  else if (slug !== portal.slug) issues.report('/portal', 'manifest.portalMismatch');
  const domain = f.get('domena');
  if (domain === undefined) issues.report('/domena', 'field.missing');
  else if (domain !== domena) issues.report('/domena', 'manifest.domainMismatch');
  const vytlacene = readPrinted(issues, f.get('vytlacene'));
  const jazyky = readLanguages(issues, f.get('jazyky'), portal);
  const predvoleny = f.get('predvolenyJazyk');
  if (predvoleny === undefined) issues.report('/predvolenyJazyk', 'field.missing');
  else if (predvoleny !== portal.defaultLanguage) issues.report('/predvolenyJazyk', 'manifest.defaultLanguageMismatch');
  const subory = readFiles(issues, f.get('subory'), portal);
  const nenajdene = readNotFound(issues, f.get('nenajdene'), portal);
  const dni = sDnami ? readDays(issues, f.get('dni'), vytlacene, subory) : undefined;
  if (issues.list.length > 0 || vytlacene === undefined || jazyky === undefined || subory === undefined || nenajdene === undefined) return undefined;
  const zaklad = { portal: portal.slug, domena, vytlacene, jazyky, predvolenyJazyk: portal.defaultLanguage, subory, nenajdene };
  if (!sDnami) return record({ schema: MANIFEST_SCHEMA_VERSION, ...zaklad });
  return dni && record({ schema: MANIFEST_SCHEMA_DNI, ...zaklad, dni });
}

function readPrinted(issues: Issues, value: unknown): string | undefined {
  if (value === undefined) return issues.report('/vytlacene', 'field.missing');
  // Skutočný dátum a čas (Date.parse by prijal aj 31. 2. a posunul ho). / A real date and time.
  const valid = typeof value === 'string' && PRINTED.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === `${value.slice(0, -1)}.000Z`;
  return valid ? value : issues.report('/vytlacene', 'manifest.printedInvalid');
}

function readLanguages(issues: Issues, value: unknown, portal: Portal): readonly Language[] | undefined {
  if (value === undefined) return issues.report('/jazyky', 'field.missing');
  // Presne jazyky registra v jeho poradí. / Exactly the registry's languages, in its order.
  const same = Array.isArray(value) && value.length === portal.languages.length && portal.languages.every((jazyk, index) => Object.hasOwn(value, index) && value[index] === jazyk);
  return same ? portal.languages : issues.report('/jazyky', 'manifest.languagesMismatch');
}

function readEntry(issues: Issues, value: unknown, path: string): PolozkaManifestu | undefined {
  const input = asObject(issues, value, path);
  if (!input) return undefined;
  const before = issues.list.length;
  const f = fields(issues, input, path, ENTRY_FIELDS);
  const hash = f.get('hash');
  const typ = f.get('typ');
  const velkost = f.get('velkost');
  if (typeof hash !== 'string' || !HASH.test(hash)) issues.report(`${path}/hash`, hash === undefined ? 'field.missing' : 'manifest.hashInvalid');
  const known = typeof typ === 'string' && (TYPY_SUBOROV as readonly string[]).includes(typ);
  if (!known) issues.report(`${path}/typ`, typ === undefined ? 'field.missing' : 'manifest.typeInvalid');
  const sizeOk = known && typeof velkost === 'number' && Number.isSafeInteger(velkost) && velkost >= 1 && velkost <= limitTypu(typ as TypSuboru);
  if (!sizeOk) issues.report(`${path}/velkost`, velkost === undefined ? 'field.missing' : 'manifest.sizeInvalid');
  if (issues.list.length > before) return undefined;
  return record({ hash: hash as string, typ: typ as TypSuboru, velkost: velkost as number });
}

function readFiles(issues: Issues, value: unknown, portal: Portal): Readonly<Record<string, PolozkaManifestu>> | undefined {
  const input = asObject(issues, value, '/subory');
  if (!input) return undefined;
  const keys = Reflect.ownKeys(input);
  // Počet pred prechodom. / Counted before iterating.
  if (keys.length > LIMITY_TLACE.cesty) return issues.report('/subory', 'manifest.tooManyPaths');
  const out = Object.create(null) as Record<string, PolozkaManifestu>;
  const before = issues.list.length;
  for (const key of keys) {
    if (typeof key !== 'string') {
      issues.report('/subory', 'field.unknown');
      continue;
    }
    const path = pointer('/subory', key);
    const entry = readEntry(issues, input[key], path);
    if (!entry) continue;
    if (entry.typ === 'html') {
      if (!jeCestaStranky(key, portal.languages, portal.defaultLanguage)) issues.report(path, 'manifest.pathInvalid');
    } else if (key !== cestaObjektu(entry)) {
      // Obrázky a CSS len na `/o/<hash>.<typ>` s tým istým hashom a typom. / Only at their own content address.
      issues.report(path, key.startsWith('/o/') ? 'manifest.pathTypeMismatch' : 'manifest.pathInvalid');
    }
    out[key] = entry;
  }
  for (const jazyk of portal.languages) {
    const home = uvodJazyka(jazyk, portal.defaultLanguage);
    if (out[home]?.typ !== 'html') issues.report(pointer('/subory', home), 'manifest.homeMissing');
  }
  return issues.list.length > before ? undefined : Object.freeze(out);
}

function readNotFound(issues: Issues, value: unknown, portal: Portal): Manifest['nenajdene'] | undefined {
  const input = asObject(issues, value, '/nenajdene');
  if (!input) return undefined;
  const before = issues.list.length;
  const f = fields(issues, input, '/nenajdene', portal.languages);
  const out: { [L in Language]?: PolozkaManifestu } = {};
  for (const jazyk of LANGUAGES) {
    if (!portal.languages.includes(jazyk)) continue;
    const entry = readEntry(issues, f.get(jazyk), `/nenajdene/${jazyk}`);
    if (entry && entry.typ !== 'html') issues.report(`/nenajdene/${jazyk}/typ`, 'manifest.typeInvalid');
    else if (entry) out[jazyk] = entry;
  }
  return issues.list.length > before ? undefined : record(out);
}

/**
 * Varianty dní: najprv počty (dni aj všetky položky spolu), až potom prechod. Deň musí byť v okne tlače a cesta musí byť
 * stránka zo `subory` – nie 404 ani objekt. Ak `vytlacene` alebo `subory` samy neplatia, ich chyba stačí.
 * Day variants: counts first, then every entry; a day must lie in the print window and a path must be a page of `subory`.
 */
function readDays(issues: Issues, value: unknown, vytlacene: string | undefined, subory: ManifestV2['subory'] | undefined): ManifestV2['dni'] | undefined {
  const input = asObject(issues, value, '/dni');
  if (!input) return undefined;
  const dni = Object.keys(input);
  if (dni.length > LIMITY_TLACE.dni) return issues.report('/dni', 'manifest.tooManyDays');
  const before = issues.list.length;
  const polozkyDni = dni.map((den) => [den, asObject(issues, input[den], pointer('/dni', den))] as const);
  if (polozkyDni.reduce((spolu, [, polozky]) => spolu + (polozky ? Object.keys(polozky).length : 0), 0) > LIMITY_TLACE.polozkyDni) {
    return issues.report('/dni', 'manifest.tooManyDayEntries');
  }
  const okno = vytlacene === undefined ? undefined : oknoTlace(vytlacene);
  const out = Object.create(null) as Record<string, Readonly<Record<string, PolozkaManifestu>>>;
  for (const [den, polozky] of polozkyDni) {
    const path = pointer('/dni', den);
    if (citajDen(den) === undefined) issues.report(path, 'manifest.dayInvalid');
    else if (okno?.includes(den) === false) issues.report(path, 'manifest.dayOutOfWindow');
    if (!polozky) continue;
    const varianty = Object.create(null) as Record<string, PolozkaManifestu>;
    for (const cesta of Object.keys(polozky)) {
      const cestaPolozky = pointer(path, cesta);
      const entry = readEntry(issues, polozky[cesta], cestaPolozky);
      if (subory !== undefined && subory[cesta]?.typ !== 'html') issues.report(cestaPolozky, 'manifest.dayPageUnknown');
      else if (entry && entry.typ !== 'html') issues.report(`${cestaPolozky}/typ`, 'manifest.typeInvalid');
      if (entry) varianty[cesta] = entry;
    }
    out[den] = Object.freeze(varianty);
  }
  return issues.list.length > before ? undefined : Object.freeze(out);
}
