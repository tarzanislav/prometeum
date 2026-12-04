// Vlastnostné testy (fuzzing) s deterministickým generátorom: tisíce náhodných dokumentov so zákerným Unicode
// a znakmi < " ' & `. Vlastnosti: overenie nikdy nespadne, výstup obsahuje len povolené značky a atribúty,
// v atribútoch nie je neescapovaná úvodzovka a text prejde renderom nezmenený (okrem nezlomiteľných medzier).
// Property-based tests with a deterministic generator; the same seeds always produce the same cases.
import assert from 'node:assert/strict';
import { LINEARNE, pomerRastu } from './support/cas.ts';
import { describe, it } from 'node:test';
import { parseDocument, renderDocument } from '../src/blocks/document.ts';
import type { RenderContext } from '../src/blocks/document.ts';
import { ISSUE_CODES, RENDER_ERROR_CODES, RenderError } from '../src/blocks/issues.ts';
import { LIMITS, MARKS } from '../src/blocks/model.ts';
import type { Inline, InlineContent } from '../src/blocks/model.ts';
import { parseHref } from '../src/blocks/url.ts';
import { LANGUAGES } from '../src/languages.ts';
import { typeset } from '../src/typography.ts';
import { checkHtml, checkUrls, textContent } from './support/html.ts';
import { plain } from './support/plain.ts';
import { FORBIDDEN_PIECES, Random, TEXT_PIECES, URL_PIECES } from './support/random.ts';

const RUNS = 1500;
const NBSP = /\u00A0/g;
const OUTPUT_FORBIDDEN = /[\u0000-\u0009\u000B-\u001F\u007F-\u009F\p{Bidi_Control}\u2028\u2029]/u;
const VALID_HREFS = ['https://example.com/a?b=1&c=2#d', 'http://example.org', '/clanky/uvod', '#kotva', 'mailto:info@skola.sk', "/o'brien"];
const RESOLVED = ['/subory/a.jpg', 'https://cdn.example.com/b.png?w=1', '/súbor.jpg', 'javascript:alert(1)', '"><img src=x onerror=alert(1)>', '//evil.example/x.jpg', null];

// Väčšinou platné vstupy (aby sa renderer naozaj skúšal), občas úmyselne chybné. / Mostly valid, sometimes broken.
function randomText(r: Random): string {
  const value = r.pick(TEXT_PIECES) + r.string(TEXT_PIECES, 7);
  return r.chance(0.02) ? value + r.pick(FORBIDDEN_PIECES) : value;
}

function randomMarks(r: Random): unknown {
  if (r.chance(0.03)) return [r.pick(MARKS), r.pick([...MARKS, 'underline'])];
  const marks = MARKS.filter(() => r.chance(0.3));
  return marks.includes('sub') ? marks.filter((mark) => mark !== 'sup') : marks;
}

const URL_PREFIXES = ['https://example.com/', 'HTTPS://cdn.example.com', 'HTTP://x.sk', '/', '/subory/', '#', 'mailto:a@b.sk', ''];

/** Náhodná adresa: často s platným začiatkom, potom zákerné kúsky. / A random URL: often a valid start, then nasty pieces. */
function randomUrl(r: Random): string {
  return (r.chance(0.6) ? r.pick(URL_PREFIXES) : '') + r.string(URL_PIECES, 7);
}

function randomHref(r: Random): string {
  return r.chance(0.8) ? r.pick(VALID_HREFS) : randomUrl(r);
}

function randomInline(r: Random, insideLink: boolean): unknown {
  const kind = r.int(insideLink ? 4 : 6);
  if (kind === 3) return { type: 'break' };
  if (kind >= 4) return { type: 'link', href: randomHref(r), content: randomContent(r, true) };
  return r.chance(0.6) ? { type: 'text', text: randomText(r) } : { type: 'text', text: randomText(r), marks: randomMarks(r) };
}

function randomContent(r: Random, insideLink = false): unknown[] {
  return Array.from({ length: 1 + r.int(5) }, () => randomInline(r, insideLink));
}

function randomList(r: Random, depth: number): unknown {
  return {
    ordered: r.chance(0.5),
    items: Array.from({ length: 1 + r.int(3) }, () =>
      depth < LIMITS.listDepth + 1 && r.chance(0.3) ? { content: randomContent(r), list: randomList(r, depth + 1) } : { content: randomContent(r) },
    ),
  };
}

function randomBlock(r: Random, index: number): unknown {
  const id = r.chance(0.98) ? `b${index}` : r.pick(['', 'b0', '<x>', 5]);
  const block = ((): Record<string, unknown> => {
    switch (r.int(7)) {
      case 0:
        return { id, type: 'heading', level: r.chance(0.95) ? 2 + r.int(3) : r.pick([1, 5, '2']), content: randomContent(r) };
      case 1:
        return { id, type: 'list', ...(randomList(r, 1) as object) };
      case 2:
        return r.chance(0.5) ? { id, type: 'quote', content: randomContent(r) } : { id, type: 'quote', content: randomContent(r), source: randomContent(r) };
      case 3: {
        const described = r.chance(0.2) ? { decorative: true } : { alt: randomText(r) || 'x' };
        const caption = r.chance(0.5) ? { caption: randomContent(r) } : {};
        return { id, type: 'image', file: r.chance(0.97) ? r.pick(['f1', 'F_2']) : '../x', width: 1 + r.int(4000), height: 1 + r.int(4000), ...described, ...caption };
      }
      case 4:
        return { id, type: 'divider' };
      default:
        return { id, type: 'paragraph', content: randomContent(r) };
    }
  })();
  if (r.chance(0.02)) block[r.pick(['html', 'style', 'onclick', '__proto__'])] = '<b>';
  if (r.chance(0.01)) block['type'] = r.pick(['script', 'raw', 'constructor']);
  return block;
}

function randomDocument(r: Random): unknown {
  return {
    schema: r.chance(0.99) ? 1 : 2,
    language: r.chance(0.99) ? r.pick(LANGUAGES) : 'cz',
    blocks: Array.from({ length: r.int(8) }, (_, index) => randomBlock(r, index)),
  };
}

/** Náhodná hodnota podobná JSON (aj nezmysly). / A random JSON-like value, garbage included. */
function randomValue(r: Random, depth: number): unknown {
  switch (r.int(depth > 3 ? 5 : 8)) {
    case 0:
      return null;
    case 1:
      return r.chance(0.5);
    case 2:
      return r.pick([0, -1, 1.5, 2, Number.NaN, 1e308]);
    case 3:
      return r.string([...TEXT_PIECES, ...FORBIDDEN_PIECES, 'paragraph', 'text', 'link'], 4);
    case 4:
      return undefined;
    case 5:
      return Array.from({ length: r.int(4) }, () => randomValue(r, depth + 1));
    default: {
      const keys = ['schema', 'language', 'blocks', 'id', 'type', 'content', 'text', 'marks', 'href', 'items', 'list', 'level', 'alt', '__proto__'];
      const object: Record<string, unknown> = {};
      for (let i = r.int(5); i > 0; i -= 1) object[r.pick(keys)] = randomValue(r, depth + 1);
      return object;
    }
  }
}

function context(r: Random): RenderContext {
  const prioritizeFirstImage = r.chance(0.5);
  if (r.chance(0.03)) return { resolveFile: () => { throw new Error('storage down'); }, prioritizeFirstImage };
  const url = r.chance(0.7) ? r.pick(RESOLVED.slice(0, 3)) : r.chance(0.5) ? r.pick(RESOLVED) : randomUrl(r);
  return { resolveFile: () => url, prioritizeFirstImage };
}

function assertIssuesWellFormed(issues: readonly { readonly path: string; readonly code: string }[]): void {
  assert.ok(issues.length > 0 && issues.length <= LIMITS.issues + 1);
  for (const issue of issues) {
    assert.ok((ISSUE_CODES as readonly string[]).includes(issue.code), issue.code);
    assert.ok(issue.path === '' || issue.path.startsWith('/'), issue.path);
  }
}

describe('fuzzing', () => {
  it('random documents: validation never throws and output stays within the allowlist', () => {
    const r = new Random(0x5eed_0001);
    let rendered = 0;
    for (let run = 0; run < RUNS; run += 1) {
      const result = parseDocument(randomDocument(r));
      if (!result.ok) {
        assertIssuesWellFormed(result.issues);
        continue;
      }
      let html: string;
      try {
        html = renderDocument(result.document, context(r));
      } catch (error) {
        assert.ok(error instanceof RenderError, String(error));
        assert.ok((RENDER_ERROR_CODES as readonly string[]).includes(error.code));
        continue;
      }
      checkUrls(checkHtml(html));
      assert.doesNotMatch(html, OUTPUT_FORBIDDEN);
      rendered += 1;
    }
    assert.ok(rendered > RUNS / 4, `only ${rendered} of ${RUNS} documents were rendered – the generator is too hostile`);
  });

  it('random text survives rendering unchanged apart from no-break spaces', () => {
    const r = new Random(0x5eed_0002);
    let accepted = 0;
    for (let run = 0; run < RUNS; run += 1) {
      const value = randomText(r);
      const language = r.pick(LANGUAGES);
      const result = parseDocument({ schema: 1, language, blocks: [{ id: 'p', type: 'paragraph', content: [{ type: 'text', text: value }] }] });
      if (!result.ok) {
        for (const issue of result.issues) assert.ok(['text.forbiddenChar', 'text.empty', 'content.empty'].includes(issue.code), issue.code);
        continue;
      }
      const html = renderDocument(result.document);
      checkHtml(html);
      assert.ok(html.startsWith('<p>') && html.endsWith('</p>'));
      const normalised = value.normalize('NFC');
      const output = textContent(html);
      assert.equal(output.replace(NBSP, ' '), normalised.replace(NBSP, ' '));
      if (language === 'en') assert.equal(output, normalised);
      accepted += 1;
    }
    assert.ok(accepted > RUNS / 2);
  });

  it('random attribute values never break out of their quotes', () => {
    const r = new Random(0x5eed_0003);
    for (let run = 0; run < RUNS; run += 1) {
      const alt = r.string(TEXT_PIECES, 10) || '"';
      const result = parseDocument({ schema: 1, language: 'sk', blocks: [{ id: 'i', type: 'image', file: 'f', alt, width: 1, height: 1 }] });
      if (!result.ok) continue;
      const html = renderDocument(result.document, { resolveFile: () => '/f.jpg' });
      const [tag] = checkHtml(html);
      assert.equal(tag?.attributes.get('alt'), alt.normalize('NFC'));
      assert.equal(html.split('"').length, 13, 'six attributes, twelve quotes – none from the data');
    }
  });

  it('random URLs: accepted ones are safe, normalised and idempotent', () => {
    const r = new Random(0x5eed_0004);
    let accepted = 0;
    for (let run = 0; run < RUNS * 4; run += 1) {
      const result = parseHref(randomUrl(r));
      if (!result.ok) {
        assert.ok(['link.invalid', 'link.schemeNotAllowed', 'link.tooLong'].includes(result.code));
        continue;
      }
      accepted += 1;
      assert.match(result.url, /^[\x21-\x7e]+$/, 'only printable ASCII');
      assert.doesNotMatch(result.url, /[\\"<>`\s]/);
      assert.match(result.url, /^(?:https:\/\/|http:\/\/|mailto:|#|\/(?![/\\]))/);
      assert.deepEqual(parseHref(result.url), result);
      const tags = checkHtml(`<a href="${result.url.replaceAll('&', '&amp;').replaceAll("'", '&#39;')}">x</a>`);
      checkUrls(tags);
    }
    assert.ok(accepted > RUNS / 4, `only ${accepted} URLs were accepted`);
  });

  it('typography only ties single-letter words and is idempotent', () => {
    const r = new Random(0x5eed_0006);
    const pieces = ['a ', 'v ', ' z ', 'K ', 'I ', 's', 'u', 'o', ' ', '  ', '(', '„', '"', 'slovo', 'x', '\u00A0', '-', '.', ...TEXT_PIECES];
    const inline = (insideLink: boolean): unknown => {
      const kind = r.int(insideLink ? 5 : 7);
      if (kind === 4) return { type: 'break' };
      if (kind >= 5) return { type: 'link', href: '/x', content: [inline(true), inline(true)] };
      const text = r.pick(pieces) + r.string(pieces, 5);
      return r.chance(0.3) ? { type: 'text', text, marks: [r.pick(['bold', 'code', 'italic'])] } : { type: 'text', text };
    };
    let checked = 0;
    for (let run = 0; run < RUNS; run += 1) {
      const result = parseDocument({ schema: 1, language: 'sk', blocks: [{ id: 'p', type: 'paragraph', content: Array.from({ length: 1 + r.int(5) }, () => inline(false)) }] });
      if (!result.ok) continue;
      const block = result.document.blocks[0];
      assert.ok(block?.type === 'paragraph');
      const language = r.pick(['sk', 'cs'] as const);
      const tied = typeset(language, block.content);
      assert.deepEqual(plain(typeset(language, tied)), plain(tied), 'typeset is idempotent');
      assert.equal(typeset('en', block.content), block.content, 'English is never changed');
      const before = spans(block.content);
      const after = spans(tied);
      assert.equal(after.length, before.length);
      // Behy medzi zalomeniami; zmeniť sa smie len medzera za jednopísmenovým slovom mimo kódu.
      // Runs between line breaks; only a space after a single-letter word outside code may change.
      let joined = '';
      let original = '';
      for (const [index, span] of after.entries()) {
        const source = before[index];
        assert.ok(source !== undefined);
        if (span === null || source === null) {
          assert.equal(span, source);
          joined = '';
          original = '';
          continue;
        }
        assert.equal(span.text.length, source.text.length);
        if (source.code) assert.equal(span.text, source.text, 'code is never changed');
        for (let k = 0; k < span.text.length; k += 1) {
          const at = joined.length + k;
          if (span.text[k] === source.text[k]) continue;
          assert.equal(source.text[k], ' ');
          assert.equal(span.text[k], '\u00A0');
          const letter = (original + source.text).charAt(at - 1);
          assert.ok('aiksouvzAIKSOUVZ'.includes(letter), `tied after ${JSON.stringify(letter)}`);
          assert.ok(at < 2 || /[\s([{„‚“‘«‹"']/.test((original + source.text).charAt(at - 2)));
        }
        joined += span.text;
        original += source.text;
      }
      checked += 1;
    }
    assert.ok(checked > RUNS / 2);
  });

  // Bez absolútneho časového limitu (audit S9): zaseknutie zachytí časový limit testu, rast času pomer nižšie.
  // No absolute time limit: a hang hits the test timeout, growth is checked by the ratio below.
  it('hostile input structures are rejected quickly and safely', { timeout: 30_000 }, () => {
    const cyclicItem: Record<string, unknown> = { content: [{ type: 'text', text: 'x' }] };
    cyclicItem['list'] = { ordered: true, items: [cyclicItem] };
    const cyclicLink: Record<string, unknown> = { type: 'link', href: '/', content: [] };
    (cyclicLink['content'] as unknown[]).push(cyclicLink);
    let deep: unknown = [];
    for (let i = 0; i < 100_000; i += 1) deep = [deep];
    let flips = 0;
    const flipping = new Proxy({ id: 'a', type: 'paragraph', content: [{ type: 'text', text: 'x' }] }, {
      get: (target, key, receiver) => (key === 'type' ? (flips++ % 2 === 0 ? 'paragraph' : 'image') : Reflect.get(target, key, receiver)),
    });
    const manyKeys = Object.fromEntries(Array.from({ length: 100_000 }, (_, i) => [`k${i}`, i]));
    const para = (content: unknown): unknown => ({ schema: 1, language: 'sk', blocks: [{ id: 'p', type: 'paragraph', content }] });
    const cases: readonly [string, unknown, string][] = [
      ['cyclic list', { schema: 1, language: 'sk', blocks: [{ id: 'l', type: 'list', ordered: false, items: [cyclicItem] }] }, 'list.tooDeep'],
      ['cyclic link', para([cyclicLink]), 'inline.nestedLink'],
      ['100 000 nested arrays', para(deep), 'type.notObject'],
      ['huge sparse block list', { schema: 1, language: 'sk', blocks: new Array(2 ** 32 - 1) }, 'document.tooManyBlocks'],
      ['huge sparse marks', para([{ type: 'text', text: 'x', marks: new Array(2 ** 32 - 1) }]), 'document.tooManyIssues'],
      ['100 000 unknown keys', { schema: 1, language: 'sk', blocks: [], ...manyKeys }, 'document.tooManyIssues'],
      ['typed array as blocks', { schema: 1, language: 'sk', blocks: new Uint8Array(10) }, 'type.notArray'],
      ['10 MB text', para([{ type: 'text', text: 'x'.repeat(10_000_000) }]), 'text.tooLong'],
    ];
    for (const [name, input, code] of cases) {
      const result = parseDocument(input);
      assert.ok(!result.ok, name);
      assert.ok(result.issues.some((issue) => issue.code === code), `${name}: ${JSON.stringify(result.issues.slice(-2))}`);
    }
    const nested = (n: number): unknown => {
      let value: unknown = [];
      for (let i = 0; i < n; i += 1) value = [value];
      return para(value);
    };
    const keys = (n: number): unknown => ({ schema: 1, language: 'sk', blocks: [], ...Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${i}`, i])) });
    const long = (n: number): unknown => para([{ type: 'text', text: 'x'.repeat(n) }]);
    for (const [name, vytvor, n] of [['nested arrays', nested, 25_000], ['unknown keys', keys, 25_000], ['long text', long, 2_500_000]] as const) {
      const pomer = pomerRastu(vytvor, parseDocument, n);
      assert.ok(pomer < LINEARNE, `${name}: pomer ${pomer.toFixed(2)}`);
    }
    const once = parseDocument({ schema: 1, language: 'sk', blocks: [flipping] });
    assert.ok(once.ok && once.document.blocks[0]?.type === 'paragraph', 'type is read exactly once');
  });

  it('random JSON-like garbage never makes validation throw', () => {
    const r = new Random(0x5eed_0005);
    for (let run = 0; run < RUNS * 2; run += 1) {
      const input = r.chance(0.5) ? randomValue(r, 0) : { schema: 1, language: 'sk', blocks: randomValue(r, 1) };
      const result = parseDocument(input);
      if (!result.ok) assertIssuesWellFormed(result.issues);
      else assert.equal(typeof renderDocument(result.document, { resolveFile: () => '/x.jpg' }), 'string');
    }
  });
});

type Span = { readonly text: string; readonly code: boolean } | null;

/** Úseky v poradí čítania; null = zalomenie riadka. / Spans in reading order; null marks a line break. */
function spans(content: InlineContent): Span[] {
  const out: Span[] = [];
  const visit = (nodes: readonly Inline[]): void => {
    for (const node of nodes) {
      if (node.type === 'text') out.push({ text: node.text, code: node.marks?.includes('code') === true });
      else if (node.type === 'break') out.push(null);
      else visit(node.content);
    }
  };
  visit(content);
  return out;
}
