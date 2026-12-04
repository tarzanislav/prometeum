// Vnútorný text: úseky so značkami, odkazy a zalomenia riadka – štruktúra, nikdy HTML (ADR-0001, ADR-0011).
// Inline content: marked text spans, links and line breaks. Parsed from untrusted input, rendered with escaping.
import type { Attribute, ContainerTag, HtmlWriter } from '../html.ts';
import { RenderError } from './issues.ts';
import { LIMITS, MARKS, record } from './model.ts';
import type { Inline, InlineContent, LineBreak, Link, LinkInline, Mark, TextSpan } from './model.ts';
import { isInvisible } from './unicode.ts';
import { parseHref } from './url.ts';
import { asArray, asRecord, asText, checkFields, element, field } from './validator.ts';
import type { InputRecord, Validator } from './validator.ts';

const TEXT_FIELDS = Object.freeze(['type', 'text', 'marks']);
const BREAK_FIELDS = Object.freeze(['type']);
const LINK_FIELDS = Object.freeze(['type', 'href', 'content']);

const MARK_TAGS = {
  bold: 'strong',
  italic: 'em',
  sub: 'sub',
  sup: 'sup',
  code: 'code',
} as const satisfies Record<Mark, ContainerTag>;

/** Externý odkaz: bez odovzdania okna a adresy stránky. / External links: no opener, no referrer, marked external. */
const EXTERNAL_REL = 'external noopener noreferrer';

/** Overí vnútorný text bloku (s odkazmi). / Validates a block's inline content, links allowed. */
export function parseContent(v: Validator, value: unknown, path: string): InlineContent | undefined {
  return parseFlow(v, value, path, parseInline);
}

function parseFlow<T extends Inline>(
  v: Validator,
  value: unknown,
  path: string,
  parseItem: (v: Validator, value: unknown, path: string) => T | undefined,
): readonly T[] | undefined {
  const items = asArray(v, value, path);
  if (!items) return undefined;
  const length = items.length;
  if (length > LIMITS.inlines) return v.report(path, 'inline.tooMany');
  const before = v.count;
  const nodes: T[] = [];
  for (let index = 0; index < length; index += 1) {
    const node = parseItem(v, element(items, index), `${path}/${index}`);
    if (node) nodes.push(node);
  }
  if (v.count !== before) return undefined;
  if (isBlank(nodes)) return v.report(path, 'content.empty');
  return Object.freeze(nodes);
}

function parseInline(v: Validator, value: unknown, path: string): Inline | undefined {
  const input = asRecord(v, value, path);
  if (!input) return undefined;
  const type = field(input, 'type');
  return type === 'link' ? parseLink(v, input, path) : parseLeaf(v, input, path, type);
}

/** Obsah odkazu: text a zalomenia, odkaz v odkaze nie. / Link content: text and breaks, never another link. */
function parseLinkInline(v: Validator, value: unknown, path: string): LinkInline | undefined {
  const input = asRecord(v, value, path);
  if (!input) return undefined;
  return parseLeaf(v, input, path, field(input, 'type'));
}

function parseLeaf(v: Validator, input: InputRecord, path: string, type: unknown): LinkInline | undefined {
  if (type === 'text') return parseText(v, input, path);
  if (type === 'break') return parseBreak(v, input, path);
  if (type === undefined) return v.report(`${path}/type`, 'field.missing');
  return v.report(`${path}/type`, type === 'link' ? 'inline.nestedLink' : 'inline.typeUnknown');
}

function parseText(v: Validator, input: InputRecord, path: string): TextSpan | undefined {
  const before = v.count;
  checkFields(v, input, path, TEXT_FIELDS);
  const text = asText(v, field(input, 'text'), `${path}/text`, LIMITS.textLength);
  if (text === '') v.report(`${path}/text`, 'text.empty');
  const marks = parseMarks(v, field(input, 'marks'), `${path}/marks`);
  v.node();
  if (text === undefined || marks === undefined || v.count !== before) return undefined;
  return record(marks.length > 0 ? { type: 'text', text, marks } : { type: 'text', text });
}

function parseBreak(v: Validator, input: InputRecord, path: string): LineBreak | undefined {
  const before = v.count;
  checkFields(v, input, path, BREAK_FIELDS);
  v.node();
  return v.count === before ? record({ type: 'break' }) : undefined;
}

function parseLink(v: Validator, input: InputRecord, path: string): Link | undefined {
  const before = v.count;
  checkFields(v, input, path, LINK_FIELDS);
  const href = parseHrefField(v, field(input, 'href'), `${path}/href`);
  const content = parseFlow(v, field(input, 'content'), `${path}/content`, parseLinkInline);
  v.node();
  if (href === undefined || content === undefined || v.count !== before) return undefined;
  return record({ type: 'link', href, content });
}

function parseHrefField(v: Validator, value: unknown, path: string): string | undefined {
  if (value === undefined) return v.report(path, 'field.missing');
  if (typeof value !== 'string') return v.report(path, 'type.notString');
  const result = parseHref(value);
  if (!result.ok) return v.report(path, result.code);
  v.characters(result.url.length);
  return result.url;
}

function isMark(value: unknown): value is Mark {
  return typeof value === 'string' && (MARKS as readonly string[]).includes(value);
}

/** Značky: známe, bez opakovania, nie sub so sup; výsledok v kanonickom poradí. / Marks in canonical order. */
function parseMarks(v: Validator, value: unknown, path: string): readonly Mark[] | undefined {
  if (value === undefined) return [];
  const items = asArray(v, value, path);
  if (!items) return undefined;
  const length = items.length;
  const before = v.count;
  const seen = new Set<Mark>();
  for (let index = 0; index < length; index += 1) {
    const mark = element(items, index);
    if (!isMark(mark)) v.report(`${path}/${index}`, 'mark.unknown');
    else if (seen.has(mark)) v.report(`${path}/${index}`, 'mark.duplicate');
    else seen.add(mark);
  }
  if (seen.has('sub') && seen.has('sup')) v.report(path, 'mark.conflict');
  return v.count === before ? Object.freeze(MARKS.filter((mark) => seen.has(mark))) : undefined;
}

/** Prázdny aj vtedy, keď obsahuje len neviditeľné znaky (nález N1). / Blank also when only invisible characters. */
function isBlank(nodes: readonly Inline[]): boolean {
  return nodes.every((node) => {
    if (node.type === 'text') return isInvisible(node.text);
    return node.type === 'break' || isBlank(node.content);
  });
}

/**
 * Vykreslí vnútorný text; každý znak textu prejde escapovaním. `path` je miesto bloku pre prípadnú chybu.
 * Renders inline content; all text is escaped. `path` locates the block in a possible RenderError.
 */
export function renderContent(out: HtmlWriter, content: InlineContent, path: string): void {
  for (const node of content) {
    if (node.type === 'text') {
      const marks = node.marks ?? [];
      for (const mark of marks) out.open(MARK_TAGS[mark]);
      out.text(node.text);
      for (const mark of marks.toReversed()) out.close(MARK_TAGS[mark]);
    } else if (node.type === 'break') {
      out.empty('br');
    } else {
      out.open('a', linkAttributes(node.href, path));
      renderContent(out, node.content, path);
      out.close('a');
    }
  }
}

/** Adresu overí znova – obrana do hĺbky (nález S2). / Validates the href again as defence in depth. */
function linkAttributes(href: string, path: string): Attribute[] {
  const checked = parseHref(href);
  if (!checked.ok || checked.url !== href) throw new RenderError('link.hrefInvalid', path);
  const external = href.startsWith('https://') || href.startsWith('http://');
  return external ? [['href', href], ['rel', EXTERNAL_REL]] : [['href', href]];
}
