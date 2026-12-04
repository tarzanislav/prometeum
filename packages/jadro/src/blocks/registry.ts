// Register typov blokov: každý typ má na jednom mieste zoznam polí, overenie a vykreslenie (ADR-0011).
// Nový typ = nová položka tu a v BLOCK_TYPES; TypeScript vynúti, že žiadny typ nechýba.
// Block type registry: each type pairs its fields, validator and renderer. Adding a type means adding an entry here.
import type { Attribute, ContainerTag, HtmlWriter } from '../html.ts';
import { parseContent } from './inline.ts';
import { LIMITS, record } from './model.ts';
import type {
  Block,
  BlockType,
  DividerBlock,
  HeadingBlock,
  ImageBlock,
  InlineContent,
  List,
  ListBlock,
  ListItem,
  ParagraphBlock,
  QuoteBlock,
} from './model.ts';
import { isInvisible } from './unicode.ts';
import { asArray, asBoolean, asRecord, asText, checkFields, element, field, isIdentifier } from './validator.ts';
import type { InputRecord, Validator } from './validator.ts';

/** Služby, ktoré renderer bloku smie použiť. / Capabilities a block renderer may use. */
export interface RenderServices {
  /** Vykreslí vnútorný text s typografiou jazyka dokumentu. / Renders inline content with the document's typography. */
  content(out: HtmlWriter, content: InlineContent): void;
  /** Overená adresa obrázka pre id súboru, inak RenderError. / A validated image URL for a file id, or RenderError. */
  imageSource(fileId: string): string;
  /** true práve raz, ak sa má prvý obrázok načítať prednostne. / True once if the first image gets priority. */
  takePriority(): boolean;
}

export interface BlockDefinition<B extends Block> {
  /** Polia bloku okrem id a type. / Fields besides id and type. */
  readonly fields: readonly string[];
  /** Overí vlastné polia bloku; volá sa s už prečítaným id. / Validates the block's own fields. */
  parse(v: Validator, input: InputRecord, path: string, id: string): B | undefined;
  render(out: HtmlWriter, block: B, services: RenderServices): void;
}

type Registry = { readonly [T in BlockType]: BlockDefinition<Extract<Block, { readonly type: T }>> };

/** Predpona id nadpisov – nekoliduje s id šablóny a nedá sa zameniť s premennou. / Heading id prefix. */
const ANCHOR_PREFIX = 'b-';

const HEADING_TAGS = { 2: 'h2', 3: 'h3', 4: 'h4' } as const satisfies Record<HeadingBlock['level'], ContainerTag>;
const LIST_FIELDS = Object.freeze(['ordered', 'items']);
const ITEM_FIELDS = Object.freeze(['content', 'list']);

/** Zmrazí definíciu aj zoznam jej polí (nález N4). / Freezes a definition together with its field list. */
function define<B extends Block>(definition: BlockDefinition<B>): BlockDefinition<B> {
  return Object.freeze({ ...definition, fields: Object.freeze([...definition.fields]) });
}

function isHeadingLevel(value: unknown): value is HeadingBlock['level'] {
  return value === 2 || value === 3 || value === 4;
}

const paragraph = define<ParagraphBlock>({
  fields: ['content'],
  parse(v, input, path, id) {
    const content = parseContent(v, field(input, 'content'), `${path}/content`);
    return content && { id, type: 'paragraph', content };
  },
  render(out, block, services) {
    out.open('p');
    services.content(out, block.content);
    out.close('p');
  },
});

const heading = define<HeadingBlock>({
  fields: ['level', 'content'],
  parse(v, input, path, id) {
    const level = field(input, 'level');
    if (!isHeadingLevel(level)) v.report(`${path}/level`, level === undefined ? 'field.missing' : 'heading.levelInvalid');
    const content = parseContent(v, field(input, 'content'), `${path}/content`);
    return content && isHeadingLevel(level) ? { id, type: 'heading', level, content } : undefined;
  },
  render(out, block, services) {
    const tag = HEADING_TAGS[block.level];
    out.open(tag, [['id', `${ANCHOR_PREFIX}${block.id}`]]);
    services.content(out, block.content);
    out.close(tag);
  },
});

function parseList(v: Validator, input: InputRecord, path: string, depth: number): List | undefined {
  const ordered = asBoolean(v, field(input, 'ordered'), `${path}/ordered`);
  const items = parseItems(v, field(input, 'items'), `${path}/items`, depth);
  return ordered === undefined || items === undefined ? undefined : record({ ordered, items });
}

function parseItems(v: Validator, value: unknown, path: string, depth: number): readonly ListItem[] | undefined {
  const items = asArray(v, value, path);
  if (!items) return undefined;
  const length = items.length;
  if (length === 0) return v.report(path, 'list.empty');
  if (length > LIMITS.listItems) return v.report(path, 'list.tooManyItems');
  const before = v.count;
  const result: ListItem[] = [];
  for (let index = 0; index < length; index += 1) {
    const item = parseItem(v, element(items, index), `${path}/${index}`, depth);
    if (item) result.push(item);
  }
  return v.count === before ? Object.freeze(result) : undefined;
}

function parseItem(v: Validator, value: unknown, path: string, depth: number): ListItem | undefined {
  const input = asRecord(v, value, path);
  if (!input) return undefined;
  const before = v.count;
  v.node();
  checkFields(v, input, path, ITEM_FIELDS);
  const content = parseContent(v, field(input, 'content'), `${path}/content`);
  const nested = field(input, 'list');
  let list: List | undefined;
  if (nested !== undefined) {
    // Hĺbka sa kontroluje pred rekurziou, takže zásobník je vždy malý. / Depth is checked before recursing.
    if (depth >= LIMITS.listDepth) {
      v.report(`${path}/list`, 'list.tooDeep');
    } else {
      const listInput = asRecord(v, nested, `${path}/list`);
      if (listInput) {
        checkFields(v, listInput, `${path}/list`, LIST_FIELDS);
        list = parseList(v, listInput, `${path}/list`, depth + 1);
      }
    }
  }
  if (content === undefined || v.count !== before) return undefined;
  return record(list ? { content, list } : { content });
}

function renderList(out: HtmlWriter, list: List, services: RenderServices): void {
  const tag = list.ordered ? 'ol' : 'ul';
  out.open(tag);
  for (const item of list.items) {
    out.open('li');
    services.content(out, item.content);
    if (item.list) renderList(out, item.list, services);
    out.close('li');
  }
  out.close(tag);
}

const list = define<ListBlock>({
  fields: LIST_FIELDS,
  parse(v, input, path, id) {
    const body = parseList(v, input, path, 1);
    return body && { id, type: 'list', ordered: body.ordered, items: body.items };
  },
  render(out, block, services) {
    renderList(out, block, services);
  },
});

const quote = define<QuoteBlock>({
  fields: ['content', 'source'],
  parse(v, input, path, id) {
    const before = v.count;
    const content = parseContent(v, field(input, 'content'), `${path}/content`);
    const sourceValue = field(input, 'source');
    const source = sourceValue === undefined ? undefined : parseContent(v, sourceValue, `${path}/source`);
    if (content === undefined || v.count !== before) return undefined;
    return source ? { id, type: 'quote', content, source } : { id, type: 'quote', content };
  },
  render(out, block, services) {
    // Citát so zdrojom: <figure> + <figcaption> (HTML Living Standard). / A sourced quote uses figure + figcaption.
    if (block.source) out.open('figure');
    out.open('blockquote');
    out.open('p');
    services.content(out, block.content);
    out.close('p');
    out.close('blockquote');
    if (block.source) {
      out.open('figcaption');
      services.content(out, block.source);
      out.close('figcaption');
      out.close('figure');
    }
  },
});

function dimension(v: Validator, value: unknown, path: string): number | undefined {
  if (value === undefined) return v.report(path, 'field.missing');
  const valid = typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= LIMITS.imageDimension;
  return valid ? value : v.report(path, 'image.sizeInvalid');
}

const image = define<ImageBlock>({
  fields: ['file', 'alt', 'decorative', 'width', 'height', 'caption'],
  parse(v, input, path, id) {
    const before = v.count;
    const file = field(input, 'file');
    if (file === undefined) v.report(`${path}/file`, 'field.missing');
    else if (!isIdentifier(file)) v.report(`${path}/file`, 'image.fileInvalid');
    const decorativeValue = field(input, 'decorative');
    const decorative = decorativeValue === undefined ? false : asBoolean(v, decorativeValue, `${path}/decorative`);
    const altValue = field(input, 'alt');
    let alt: string | undefined;
    if (decorative === true) {
      // Dekoratívny obrázok nemá alt – prázdny alt doplní renderer. / Decorative images carry no alt in the data.
      if (altValue !== undefined) v.report(`${path}/alt`, 'image.altWithDecorative');
    } else if (altValue === undefined) {
      v.report(`${path}/alt`, 'image.altMissing');
    } else {
      alt = asText(v, altValue, `${path}/alt`, LIMITS.altLength);
      if (alt !== undefined && isInvisible(alt)) v.report(`${path}/alt`, 'image.altMissing');
    }
    const width = dimension(v, field(input, 'width'), `${path}/width`);
    const height = dimension(v, field(input, 'height'), `${path}/height`);
    const captionValue = field(input, 'caption');
    const caption = captionValue === undefined ? undefined : parseContent(v, captionValue, `${path}/caption`);
    if (!isIdentifier(file) || width === undefined || height === undefined || v.count !== before) return undefined;
    const base = { id, type: 'image', file } as const;
    const described = alt === undefined ? { ...base, decorative: true as const } : { ...base, alt };
    const sized = { ...described, width, height };
    return caption ? { ...sized, caption } : sized;
  },
  render(out, block, services) {
    const attributes: Attribute[] = [
      ['src', services.imageSource(block.file)],
      ['alt', 'alt' in block ? block.alt : ''],
      ['width', String(block.width)],
      ['height', String(block.height)],
    ];
    if (services.takePriority()) attributes.push(['loading', 'eager'], ['decoding', 'auto'], ['fetchpriority', 'high']);
    else attributes.push(['loading', 'lazy'], ['decoding', 'async']);
    if (!block.caption) {
      out.empty('img', attributes);
      return;
    }
    out.open('figure');
    out.empty('img', attributes);
    out.open('figcaption');
    services.content(out, block.caption);
    out.close('figcaption');
    out.close('figure');
  },
});

const divider = define<DividerBlock>({
  fields: [],
  parse(_v, _input, _path, id) {
    return { id, type: 'divider' };
  },
  render(out) {
    out.empty('hr');
  },
});

export const BLOCKS: Registry = Object.freeze({ paragraph, heading, list, quote, image, divider });

/** Len vlastné kľúče registra (nie „constructor“, „__proto__“…). / Own registry keys only. */
export function isBlockType(value: unknown): value is BlockType {
  return typeof value === 'string' && Object.hasOwn(BLOCKS, value);
}
