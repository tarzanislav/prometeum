// Vstupné body blokového modelu: parseDocument() overí nedôveryhodný vstup, renderDocument() z overeného
// dokumentu vytvorí fragment HTML. Pri akejkoľvek chybe platí bezpečný stav – odmietnuť (OWASP A10).
// Entry points: parseDocument() validates untrusted input ("parse, don't trust"), renderDocument() emits HTML.
import { HtmlWriter } from '../html.ts';
import { isLanguage } from '../languages.ts';
import type { Language } from '../languages.ts';
import { typeset } from '../typography.ts';
import { renderContent } from './inline.ts';
import { RenderError } from './issues.ts';
import type { Issue } from './issues.ts';
import { LIMITS, SCHEMA_VERSION, record } from './model.ts';
import type { Block, ContentDocument, InlineContent } from './model.ts';
import { BLOCKS, isBlockType } from './registry.ts';
import type { BlockDefinition, RenderServices } from './registry.ts';
import { parseImageSource } from './url.ts';
import { StopValidation, Validator, asArray, asRecord, checkFields, element, field, isIdentifier } from './validator.ts';

export type ParseResult =
  | { readonly ok: true; readonly document: ContentDocument }
  | { readonly ok: false; readonly issues: readonly Issue[] };

export interface RenderContext {
  /**
   * Prevedie id súboru na adresu obrázka (https: alebo /…). Musí overiť, že súbor patrí portálu a autor ho smie
   * použiť (IDOR) – id v dokumente je údaj od používateľa. Renderer výsledok znova overí; výnimka sa zabalí.
   * Maps a file id to an image URL. It must check that the file belongs to the portal and may be used (IDOR);
   * the renderer validates the result again and wraps any exception in a RenderError.
   */
  readonly resolveFile?: (fileId: string) => string | null | undefined;
  /** Prvý obrázok dokumentu sa načíta prednostne (LCP). / Load the document's first image with high priority. */
  readonly prioritizeFirstImage?: boolean;
}

const DOCUMENT_FIELDS = Object.freeze(['schema', 'language', 'blocks']);

// Renderovať sa smú len dokumenty z parseDocument(). Sú hlboko zmrazené, takže sa po overení nedajú zmeniť.
// Only documents created by parseDocument() may be rendered; they are deeply frozen, so they cannot change later.
const VALIDATED = new WeakSet<ContentDocument>();

/**
 * Overí nedôveryhodný vstup (napr. výsledok JSON.parse). Vráti nový, normalizovaný (NFC) a zmrazený dokument,
 * alebo zoznam chýb so stabilnými kódmi. Nikdy nevyhodí výnimku.
 * Validates untrusted input and returns a new normalised, frozen document or a list of issues. Never throws.
 */
export function parseDocument(input: unknown): ParseResult {
  const v = new Validator();
  let document: ContentDocument | undefined;
  try {
    document = readDocument(v, input, '');
  } catch (error) {
    // Výnimka zo vstupu (getter, Proxy…) znamená odmietnutie. / Anything thrown while reading the input means reject.
    if (!(error instanceof StopValidation)) v.issues.push(record({ path: '', code: 'document.unreadable' }));
  }
  if (document === undefined || v.count > 0) return record({ ok: false, issues: Object.freeze([...v.issues]) });
  VALIDATED.add(document);
  return record({ ok: true, document });
}

/**
 * Overí dokument vnorený do väčšieho vstupu (sekcia `text` stránky, ADR-0015) na validátore volajúceho: limity
 * uzlov, znakov a chýb sú spoločné s celým vstupom a platia priebežne. Cesty chýb začínajú `path`. Výnimky
 * nezachytáva (rieši ich volajúci). Interné – nie je vo verejnom API jadra.
 * Validates a document nested in a larger input on the caller's validator, so limits are shared; internal.
 */
export function readNestedDocument(v: Validator, input: unknown, path: string): ContentDocument | undefined {
  const document = readDocument(v, input, path);
  if (document) VALIDATED.add(document);
  return document;
}

function readDocument(v: Validator, input: unknown, path: string): ContentDocument | undefined {
  const before = v.count;
  const fields = input === undefined ? v.report(path, 'type.notObject') : asRecord(v, input, path);
  if (!fields) return undefined;
  checkFields(v, fields, path, DOCUMENT_FIELDS);
  const schema = field(fields, 'schema');
  if (schema !== SCHEMA_VERSION) {
    // Inú verziu schémy podľa pravidiel v1 neoverujeme. / Other schema versions are not checked against v1 rules.
    return v.report(`${path}/schema`, schema === undefined ? 'field.missing' : 'document.schemaUnsupported');
  }
  const language = field(fields, 'language');
  if (!isLanguage(language)) v.report(`${path}/language`, language === undefined ? 'field.missing' : 'document.languageUnsupported');
  const blocks = readBlocks(v, field(fields, 'blocks'), `${path}/blocks`);
  if (blocks === undefined || !isLanguage(language) || v.count !== before) return undefined;
  return record({ schema: SCHEMA_VERSION, language, blocks });
}

function readBlocks(v: Validator, value: unknown, path: string): readonly Block[] | undefined {
  const items = asArray(v, value, path);
  if (!items) return undefined;
  const length = items.length;
  if (length > LIMITS.blocks) return v.report(path, 'document.tooManyBlocks');
  const before = v.count;
  const ids = new Set<string>();
  const blocks: Block[] = [];
  for (let index = 0; index < length; index += 1) {
    const block = readBlock(v, element(items, index), `${path}/${index}`, ids);
    if (block) blocks.push(block);
  }
  return v.count === before ? Object.freeze(blocks) : undefined;
}

function readBlock(v: Validator, value: unknown, path: string, ids: Set<string>): Block | undefined {
  const input = asRecord(v, value, path);
  if (!input) return undefined;
  v.node();
  const type = field(input, 'type');
  if (!isBlockType(type)) return v.report(`${path}/type`, type === undefined ? 'field.missing' : 'block.typeUnknown');
  const definition: BlockDefinition<Block> = BLOCKS[type];
  const before = v.count;
  checkFields(v, input, path, ['id', 'type', ...definition.fields]);
  const id = readId(v, field(input, 'id'), `${path}/id`, ids);
  // Aj pri chybnom id overíme zvyšok bloku, aby editor videl všetky chyby naraz. / Report all issues at once.
  const block = definition.parse(v, input, path, id ?? '');
  return block && v.count === before ? record(block) : undefined;
}

function readId(v: Validator, value: unknown, path: string, ids: Set<string>): string | undefined {
  if (value === undefined) return v.report(path, 'field.missing');
  if (!isIdentifier(value)) return v.report(path, 'block.idInvalid');
  if (ids.has(value)) return v.report(path, 'block.idDuplicate');
  ids.add(value);
  return value;
}

class Services implements RenderServices {
  path = '';
  readonly #language: Language;
  readonly #resolveFile: RenderContext['resolveFile'];
  #priority: boolean;

  constructor(language: Language, context: RenderContext) {
    this.#language = language;
    this.#resolveFile = context.resolveFile;
    this.#priority = context.prioritizeFirstImage === true;
  }

  content(out: HtmlWriter, content: InlineContent): void {
    renderContent(out, typeset(this.#language, content), this.path);
  }

  imageSource(fileId: string): string {
    const resolve = this.#resolveFile; // volanie bez `this` / called without exposing this object
    let resolved: unknown;
    try {
      resolved = resolve === undefined ? undefined : resolve(fileId);
    } catch {
      // Chyba úložiska sa nedostane do správy ani do HTML. / Storage errors never reach the message or the HTML.
      throw new RenderError('image.resolverFailed', `${this.path}/file`);
    }
    if (typeof resolved !== 'string') throw new RenderError('image.fileUnresolved', `${this.path}/file`);
    const checked = parseImageSource(resolved);
    if (!checked.ok) throw new RenderError('image.sourceInvalid', `${this.path}/file`);
    return checked.url;
  }

  takePriority(): boolean {
    const priority = this.#priority;
    this.#priority = false;
    return priority;
  }
}

/**
 * Vykreslí overený dokument do fragmentu HTML (bloky oddelené novým riadkom). Výstup je deterministický;
 * pri neoverenom dokumente alebo nevyriešenom obrázku vyhodí RenderError a nevráti nič.
 * Renders a validated document to a deterministic HTML fragment; throws RenderError instead of emitting anything unsafe.
 */
export function renderDocument(document: ContentDocument, context: RenderContext = {}): string {
  return writeDocument(document, context).toString();
}

/**
 * To isté ako renderDocument(), ale vráti uzavretý fragment pre HtmlWriter.append() (šablóna stránky). Interné –
 * nie je vo verejnom API jadra. / Same as renderDocument() but returns a closed fragment writer; internal.
 */
export function writeDocument(document: ContentDocument, context: RenderContext = {}): HtmlWriter {
  if (!VALIDATED.has(document)) throw new RenderError('document.notParsed', '');
  const services = new Services(document.language, context);
  const out = new HtmlWriter();
  document.blocks.forEach((block, index) => {
    services.path = `/blocks/${index}`;
    // Každý blok má vlastný zapisovač – append() overí, že je uzavretý. / Each block must close what it opens.
    const part = new HtmlWriter();
    const definition: BlockDefinition<Block> = BLOCKS[block.type];
    definition.render(part, block, services);
    if (index > 0) out.text('\n');
    out.append(part);
  });
  return out;
}
