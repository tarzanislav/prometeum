// Vlastnostné testy (fuzzing) s deterministickým generátorom: tisíce náhodných dokumentov so zákerným Unicode
// a znakmi < " ' & `. Vlastnosti: overenie nikdy nespadne, výstup obsahuje len povolené značky a atribúty,
// v atribútoch nie je neescapovaná úvodzovka a text prejde renderom nezmenený (okrem nezlomiteľných medzier).
// Property-based tests with a deterministic generator; the same seeds always produce the same cases.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseDocument, renderDocument } from '../src/blocks/document.ts';
import type { RenderContext } from '../src/blocks/document.ts';
import { ISSUE_CODES, RENDER_ERROR_CODES, RenderError } from '../src/blocks/issues.ts';
import { LIMITS, MARKS } from '../src/blocks/model.ts';
import { parseHref } from '../src/blocks/url.ts';
import { LANGUAGES } from '../src/languages.ts';
import { checkHtml, checkUrls, textContent } from './support/html.ts';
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

function randomHref(r: Random): string {
  return r.chance(0.9) ? r.pick(VALID_HREFS) : r.string(URL_PIECES, 6);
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
  const url = r.chance(0.8) ? r.pick(RESOLVED.slice(0, 3)) : r.pick(RESOLVED);
  return { resolveFile: () => url, prioritizeFirstImage: r.chance(0.5) };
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
      const prefix = r.chance(0.5) ? r.pick(['https://example.com/', 'HTTP://x.sk', '/', '#', 'mailto:a@b.sk', '']) : '';
      const raw = prefix + r.string(URL_PIECES, 7);
      const result = parseHref(raw);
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
