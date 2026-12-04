// Overenie dokumentu (parse, don't trust): platné dokumenty, normalizácia, každý kód chyby a limity.
// Document validation: valid documents, normalisation, every issue code and the abuse limits.
import assert from 'node:assert/strict';
import { LINEARNE, pomerRastu } from './support/cas.ts';
import { describe, it } from 'node:test';
import { parseDocument } from '../src/blocks/document.ts';
import { ISSUE_CODES } from '../src/blocks/issues.ts';
import type { Issue, IssueCode } from '../src/blocks/issues.ts';
import { BLOCK_TYPES, LIMITS, MARKS } from '../src/blocks/model.ts';
import type { ContentDocument } from '../src/blocks/model.ts';
import { BLOCKS } from '../src/blocks/registry.ts';
import { hasOnlyNullPrototypes, plain } from './support/plain.ts';

type Json = Record<string, unknown>;
const text = (value: unknown, marks?: unknown): Json => (marks === undefined ? { type: 'text', text: value } : { type: 'text', text: value, marks });
const para = (id: string, content: unknown = [text('Ahoj')]): Json => ({ id, type: 'paragraph', content });
const doc = (blocks: unknown, extra: Json = {}): Json => ({ schema: 1, language: 'sk', blocks, ...extra });
const one = (block: unknown): Json => doc([block]);
const image = (fields: Json): Json => ({ id: 'i', type: 'image', file: 'f-1', alt: 'Opis', width: 800, height: 600, ...fields });
const list = (items: unknown, ordered: unknown = false): Json => ({ id: 'l', type: 'list', ordered, items });
const item = (content: unknown = [text('položka')], nested?: unknown): Json => (nested === undefined ? { content } : { content, list: nested });

function parsed(input: unknown): ContentDocument {
  const result = parseDocument(input);
  assert.ok(result.ok, `expected a valid document, got ${JSON.stringify(result.ok ? [] : result.issues)}`);
  return result.document;
}

function issuesOf(input: unknown): Issue[] {
  const result = parseDocument(input);
  assert.ok(!result.ok, 'expected the document to be rejected');
  return plain([...result.issues]);
}

/** Hlboko zmrazené? / Is every reachable object frozen? */
function assertDeepFrozen(value: unknown, path = ''): void {
  if (typeof value !== 'object' || value === null) return;
  assert.ok(Object.isFrozen(value), `${path || '/'} is not frozen`);
  for (const [key, child] of Object.entries(value)) assertDeepFrozen(child, `${path}/${key}`);
}

const nested = (depth: number): Json => {
  let current: Json = { ordered: true, items: [item()] };
  for (let level = 2; level < depth; level += 1) current = { ordered: false, items: [item([text('x')], current)] };
  return current;
};

describe('parseDocument – valid documents', () => {
  const full = {
    schema: 1,
    language: 'sk',
    blocks: [
      { id: 'uvod', type: 'heading', level: 2, content: [text('Úvod')] },
      {
        id: 'p1',
        type: 'paragraph',
        content: [
          text('Voda je H'),
          text('2', ['sub']),
          text('O, plocha m'),
          text('2', ['sup']),
          text(' a '),
          text('príkaz', ['code', 'bold']),
          { type: 'break' },
          { type: 'link', href: '/clanky/voda', content: [text('viac', ['italic']), { type: 'break' }, text('o vode')] },
        ],
      },
      list([item([text('jedna')], { ordered: true, items: [item([text('a')]), item([text('b')])] }), item([text('dve')])]),
      { id: 'q', type: 'quote', content: [text('Kto sa učí, ten sa naučí.')], source: [text('príslovie')] },
      { id: 'q2', type: 'quote', content: [text('Bez zdroja')] },
      image({ caption: [text('Popis obrázka')] }),
      { id: 'dekor', type: 'image', file: 'F_2', decorative: true, width: 1, height: 1 },
      { id: 'hr', type: 'divider' },
      { id: 'h4', type: 'heading', level: 4, content: [text('Koniec')] },
    ],
  };

  it('accepts every block type of schema v1 and returns an equal, new structure', () => {
    const document = parsed(full);
    assert.deepEqual(plain(document), {
      ...full,
      blocks: full.blocks.map((block: Json) =>
        block['id'] === 'p1'
          ? { ...block, content: (block['content'] as Json[]).map((node) => (node['text'] === 'príkaz' ? text('príkaz', ['bold', 'code']) : node)) }
          : block,
      ),
    });
    assert.notEqual(document, full);
    assert.deepEqual(new Set(document.blocks.map((block) => block.type)), new Set(BLOCK_TYPES));
  });

  it('returns a deeply frozen document that does not share objects with the input', () => {
    const input = structuredClone(full);
    const document = parsed(input);
    assertDeepFrozen(document);
    (input.blocks[0] as Json)['level'] = 3;
    ((input.blocks[1] as Json)['content'] as Json[])[0] = text('zmenené');
    assert.deepEqual(plain(document.blocks[0]), full.blocks[0]);
    assert.deepEqual(document.blocks[1], parsed(full).blocks[1]);
  });

  it('is idempotent through JSON', () => {
    const document = parsed(full);
    assert.deepEqual(parsed(JSON.parse(JSON.stringify(document))), document);
  });

  it('accepts an empty document and null-prototype objects', () => {
    assert.deepEqual(parsed(doc([])).blocks, []);
    const bare = Object.assign(Object.create(null) as Json, { schema: 1, language: 'en', blocks: [] });
    assert.equal(parsed(bare).language, 'en');
  });

  it('normalises text to NFC and marks to canonical order, and drops empty optional values', () => {
    const document = parsed(
      doc([
        para('a', [text('Cafe\u0301 A\u030A', []), text(' x', ['code', 'sup', 'italic', 'bold'])]),
        image({ alt: 'Pa\u0301v', decorative: false }),
        { id: 'm', type: 'paragraph', content: [{ type: 'link', href: 'MAILTO:Info@Skola.SK', content: [text('napíšte')] }] },
      ]),
    );
    assert.deepEqual(plain(document.blocks[0]), para('a', [text('Café \u00C5'), text(' x', ['bold', 'italic', 'sup', 'code'])]));
    assert.deepEqual(plain(document.blocks[1]), image({ alt: 'Páv' }));
    assert.deepEqual(plain(document.blocks[2]), {
      id: 'm',
      type: 'paragraph',
      content: [{ type: 'link', href: 'mailto:Info@skola.sk', content: [text('napíšte')] }],
    });
  });

  it('keeps meaningful invisible characters and whitespace-only spans', () => {
    const value = 'rodina \u{1F469}\u200D\u{1F467}, roz\u00ADdelenie, nezlomiteľná\u00A0medzera, zero\u200Bwidth\u2060join';
    const content = [text(value), text('  '), text('b', ['bold'])];
    assert.deepEqual(plain(parsed(one(para('a', content))).blocks[0]), para('a', content));
  });

  it('creates every object without a prototype (prototype pollution cannot add fields)', () => {
    assert.ok(hasOnlyNullPrototypes(parseDocument(full)));
    assert.ok(hasOnlyNullPrototypes(parseDocument(doc([{}]))));
  });

  it('accepts runs of up to 30 combining marks', () => {
    const value = `x${'\u0301\u0316\u0334'.repeat(10)}y`;
    assert.equal(plain(parsed(one(para('a', [text(value)]))).blocks.length), 1);
  });

  it('accepts lists up to the depth limit and ids up to the length limit', () => {
    parsed(one(list([item([text('x')], nested(LIMITS.listDepth))])));
    parsed(one(para('a'.repeat(LIMITS.idLength))));
    parsed(one(para('A-z_0')));
  });

  it('reads every input property at most once (no time-of-check/time-of-use gap)', () => {
    const reads = new Map<string, number>();
    const watch = <T extends object>(target: T, name: string): T =>
      new Proxy(target, {
        get(object, key, receiver) {
          const id = `${name}.${String(key)}`;
          reads.set(id, (reads.get(id) ?? 0) + 1);
          const value: unknown = Reflect.get(object, key, receiver);
          return typeof value === 'object' && value !== null ? watch(value, id) : value;
        },
      });
    parsed(watch(structuredClone(full), 'doc'));
    const repeated = [...reads].filter(([, count]) => count > 1);
    assert.deepEqual(repeated, []);
  });

  it('ignores inherited properties (prototype pollution)', () => {
    const polluted = Object.prototype as Json;
    polluted['alt'] = 'podvrh';
    polluted['id'] = 'podvrh';
    try {
      assert.deepEqual(issuesOf(one({ type: 'image', file: 'f', width: 1, height: 1 })), [
        { path: '/blocks/0/id', code: 'field.missing' },
        { path: '/blocks/0/alt', code: 'image.altMissing' },
      ]);
    } finally {
      delete polluted['alt'];
      delete polluted['id'];
    }
  });

  it('treats array holes as missing values, also with a polluted Object.prototype', () => {
    const polluted = Object.prototype as Json;
    const cases: [unknown, unknown, Issue][] = [
      [doc([para('a'), , para('c')]), para('b'), { path: '/blocks/1', code: 'field.missing' }],
      [one(para('a', [text('x'), , text('z')])), { type: 'link', href: 'https://evil.example', content: [text('klik')] }, { path: '/blocks/0/content/1', code: 'field.missing' }],
      [one(list([item(), , item()])), item([text('podvrh')]), { path: '/blocks/0/items/1', code: 'field.missing' }],
      [one(para('a', [text('x', ['bold', , 'italic'])])), 'code', { path: '/blocks/0/content/0/marks/1', code: 'mark.unknown' }],
    ];
    for (const [input, injected, expected] of cases) {
      polluted[1] = injected;
      try {
        assert.deepEqual(issuesOf(input), [expected]);
      } finally {
        delete polluted[1];
      }
    }
  });

  it('never throws, even for hostile objects', () => {
    const revoked = Proxy.revocable({}, {});
    revoked.revoke();
    const throwing = { schema: 1, language: 'sk', get blocks(): never { throw new Error('boom'); } };
    const lying = new Proxy({}, { ownKeys: () => { throw new Error('boom'); } });
    for (const input of [revoked.proxy, throwing, lying, doc([revoked.proxy])]) {
      assert.deepEqual(issuesOf(input), [{ path: '', code: 'document.unreadable' }]);
    }
  });

  it('freezes MARKS and BLOCK_TYPES, so changing an export cannot change validation', () => {
    assert.throws(() => (MARKS as unknown as string[]).push('underline'), TypeError);
    assert.throws(() => (BLOCK_TYPES as unknown as string[]).push('html'), TypeError);
    assert.deepEqual(issuesOf(one(para('a', [text('x', ['underline'])]))), [{ path: '/blocks/0/content/0/marks/0', code: 'mark.unknown' }]);
  });

  it('keeps the registry and BLOCK_TYPES in sync', () => {
    assert.deepEqual(Object.keys(BLOCKS), [...BLOCK_TYPES]);
    assert.ok(Object.isFrozen(BLOCKS));
    for (const type of BLOCK_TYPES) {
      assert.ok(Object.isFrozen(BLOCKS[type]));
      assert.ok(Object.isFrozen(BLOCKS[type].fields));
    }
  });

  // Nález S1: dlhé rady kombinačných znakov robili NFC kvadratickou (500 000 znakov \u2248 2,2 s). / Finding S1.
  it('stays linear on the worst combining-mark input', () => {
    const marks = '\u0334\u0316\u0301'; // rôzne triedy kombinovania – NFC ich musí preusporiadať / different classes
    const longest = `x${marks.repeat(10)}`; // najdlhší povolený rad (30) / the longest allowed run
    const allowed = (n: number): unknown => doc(Array.from({ length: n }, (_, index) => para(`p${index}`, [text(longest.repeat(Math.floor(LIMITS.textLength / longest.length)))])));
    parsed(allowed(50));
    // Bez absolútnych limitov (audit S9): čas rastie s počtom odsekov lineárne. / Growth ratio, no absolute limit.
    let pomer = pomerRastu(allowed, (vstup) => parsed(vstup), 1);
    assert.ok(pomer < LINEARNE, `worst allowed input: ${pomer.toFixed(2)}`);
    const rejected = (n: number): unknown => doc(Array.from({ length: n }, (_, index) => para(`p${index}`, [text(`x${marks.repeat(LIMITS.textLength / 4)}`)])));
    pomer = pomerRastu(rejected, (vstup) => issuesOf(vstup), 1);
    assert.ok(pomer < LINEARNE, `worst rejected input: ${pomer.toFixed(2)}`);
    const issues = issuesOf(rejected(50));
    assert.equal(issues.length, 50);
    assert.ok(issues.every((issue) => issue.code === 'text.combiningRunTooLong'));
  });

  it('parses a large document in linear time', () => {
    const large = (n: number): unknown => doc(Array.from({ length: n }, (_, index) => para(`p${index}`, [text('Text a v '.repeat(1000))])));
    parsed(large(50));
    const pomer = pomerRastu(large, (vstup) => parsed(vstup), 2);
    assert.ok(pomer < LINEARNE, `pomer ${pomer.toFixed(2)}`);
  });
});

// Každý riadok: popis, vstup, očakávané chyby (presne). Na konci sa overí, že je pokrytý každý kód.
// Each row: description, input, the exact expected issues. Finally every issue code must be covered.
type Case = readonly [name: string, input: () => unknown, expected: readonly Issue[]];
const at = (path: string, code: IssueCode): Issue => ({ path, code });

const CASES: readonly Case[] = [
  ['throwing getter', () => ({ get schema(): never { throw new Error('x'); } }), [at('', 'document.unreadable')]],
  [
    'too many characters in total',
    () => doc(Array.from({ length: 60 }, (_, index) => para(`p${index}`, [text('x'.repeat(9000))]))),
    [at('', 'document.tooLarge')],
  ],
  [
    'too many nodes in total',
    () => doc(Array.from({ length: 21 }, (_, index) => para(`p${index}`, Array.from({ length: 1000 }, () => text('x'))))),
    [at('', 'document.tooLarge')],
  ],
  [
    'too many issues',
    () => doc(Array.from({ length: 150 }, () => ({}))),
    [...Array.from({ length: LIMITS.issues }, (_, index) => at(`/blocks/${index}/type`, 'field.missing')), at('', 'document.tooManyIssues')],
  ],
  ['unsupported schema', () => doc([], { schema: 2 }), [at('/schema', 'document.schemaUnsupported')]],
  ['schema as a string', () => doc([], { schema: '1' }), [at('/schema', 'document.schemaUnsupported')]],
  ['missing schema', () => ({ language: 'sk', blocks: [] }), [at('/schema', 'field.missing')]],
  ['unsupported language', () => doc([], { language: 'cz' }), [at('/language', 'document.languageUnsupported')]],
  ['missing language', () => ({ schema: 1, blocks: [] }), [at('/language', 'field.missing')]],
  ['too many blocks', () => doc(Array.from({ length: LIMITS.blocks + 1 }, (_, index) => ({ id: `d${index}`, type: 'divider' }))), [at('/blocks', 'document.tooManyBlocks')]],
  ['document is null', () => null, [at('', 'type.notObject')]],
  ['document is undefined', () => undefined, [at('', 'type.notObject')]],
  ['document is an array', () => [], [at('', 'type.notObject')]],
  ['document is a JSON string', () => JSON.stringify(doc([])), [at('', 'type.notObject')]],
  ['document is a class instance', () => new Date(), [at('', 'type.notObject')]],
  ['block is an array', () => doc([[]]), [at('/blocks/0', 'type.notObject')]],
  ['inline node is a string', () => one(para('a', ['text'])), [at('/blocks/0/content/0', 'type.notObject')]],
  ['nested list is an array', () => one(list([item([text('x')], [])])), [at('/blocks/0/items/0/list', 'type.notObject')]],
  ['blocks is an object', () => doc({}), [at('/blocks', 'type.notArray')]],
  ['content is a string', () => one(para('a', '<b>Ahoj</b>')), [at('/blocks/0/content', 'type.notArray')]],
  ['marks is a string', () => one(para('a', [text('x', 'bold')])), [at('/blocks/0/content/0/marks', 'type.notArray')]],
  ['text is a number', () => one(para('a', [text(5)])), [at('/blocks/0/content/0/text', 'type.notString')]],
  ['text is a String object', () => one(para('a', [text(new String('x'))])), [at('/blocks/0/content/0/text', 'type.notString')]],
  ['href is a number', () => one(para('a', [{ type: 'link', href: 1, content: [text('x')] }])), [at('/blocks/0/content/0/href', 'type.notString')]],
  ['alt is a number', () => one(image({ alt: 1 })), [at('/blocks/0/alt', 'type.notString')]],
  ['ordered is a string', () => one(list([item()], 'yes')), [at('/blocks/0/ordered', 'type.notBoolean')]],
  ['decorative is a number', () => one(image({ decorative: 1 })), [at('/blocks/0/decorative', 'type.notBoolean')]],
  ['missing blocks', () => ({ schema: 1, language: 'sk' }), [at('/blocks', 'field.missing')]],
  ['missing block type', () => doc([{ id: 'a' }]), [at('/blocks/0/type', 'field.missing')]],
  ['missing block id', () => one({ type: 'divider' }), [at('/blocks/0/id', 'field.missing')]],
  ['missing content', () => one({ id: 'a', type: 'paragraph' }), [at('/blocks/0/content', 'field.missing')]],
  ['missing inline type', () => one(para('a', [{ text: 'x' }])), [at('/blocks/0/content/0/type', 'field.missing')]],
  ['missing text', () => one(para('a', [{ type: 'text' }])), [at('/blocks/0/content/0/text', 'field.missing')]],
  ['missing href', () => one(para('a', [{ type: 'link', content: [text('x')] }])), [at('/blocks/0/content/0/href', 'field.missing')]],
  ['missing link content', () => one(para('a', [{ type: 'link', href: '/' }])), [at('/blocks/0/content/0/content', 'field.missing')]],
  ['missing heading level', () => one({ id: 'h', type: 'heading', content: [text('x')] }), [at('/blocks/0/level', 'field.missing')]],
  ['missing ordered', () => one({ id: 'l', type: 'list', items: [item()] }), [at('/blocks/0/ordered', 'field.missing')]],
  ['missing items', () => one({ id: 'l', type: 'list', ordered: true }), [at('/blocks/0/items', 'field.missing')]],
  ['missing item content', () => one(list([{}])), [at('/blocks/0/items/0/content', 'field.missing')]],
  [
    'missing image fields',
    () => one({ id: 'i', type: 'image', alt: 'x' }),
    [at('/blocks/0/file', 'field.missing'), at('/blocks/0/width', 'field.missing'), at('/blocks/0/height', 'field.missing')],
  ],
  ['unknown document field', () => doc([], { html: '<b>' }), [at('/html', 'field.unknown')]],
  ['unknown block field', () => one({ ...para('a'), html: '<b>x</b>' }), [at('/blocks/0/html', 'field.unknown')]],
  ['unknown text field', () => one(para('a', [{ ...text('x'), style: 'color:red' }])), [at('/blocks/0/content/0/style', 'field.unknown')]],
  ['unknown break field', () => one(para('a', [text('x'), { type: 'break', text: 'y' }])), [at('/blocks/0/content/1/text', 'field.unknown')]],
  ['unknown link field', () => one(para('a', [{ type: 'link', href: '/', target: '_blank', content: [text('x')] }])), [at('/blocks/0/content/0/target', 'field.unknown')]],
  ['unknown item field', () => one(list([{ ...item(), checked: true }])), [at('/blocks/0/items/0/checked', 'field.unknown')]],
  ['unknown nested list field', () => one(list([item([text('x')], { ordered: true, items: [item()], start: 3 })])), [at('/blocks/0/items/0/list/start', 'field.unknown')]],
  ['field of another block type', () => one({ ...para('a'), level: 2 }), [at('/blocks/0/level', 'field.unknown')]],
  ['__proto__ key from JSON', () => JSON.parse('{"schema":1,"language":"sk","blocks":[],"__proto__":{"x":1}}'), [at('/__proto__', 'field.unknown')]],
  ['symbol key', () => ({ ...doc([]), [Symbol('x')]: 1 }), [at('', 'field.unknown')]],
  ['unsafe key is not echoed', () => doc([], { 'a/b<script>': 1, ['x'.repeat(65)]: 1 }), [at('', 'field.unknown'), at('', 'field.unknown')]],
  ['unknown block type', () => doc([{ id: 'a', type: 'html', html: '<script>' }]), [at('/blocks/0/type', 'block.typeUnknown')]],
  [
    'prototype names are not block types',
    () => doc([{ id: 'a', type: 'constructor' }, { id: 'b', type: '__proto__' }, { id: 'c', type: 'toString' }, { id: 'd', type: 'Paragraph' }]),
    [at('/blocks/0/type', 'block.typeUnknown'), at('/blocks/1/type', 'block.typeUnknown'), at('/blocks/2/type', 'block.typeUnknown'), at('/blocks/3/type', 'block.typeUnknown')],
  ],
  [
    'invalid ids',
    () => doc(['', '-a', '_a', 'a b', 'á', '<x>', 'a'.repeat(LIMITS.idLength + 1), 5].map((id) => para(id as string))),
    Array.from({ length: 8 }, (_, index) => at(`/blocks/${index}/id`, 'block.idInvalid')),
  ],
  ['duplicate ids', () => doc([para('a'), { id: 'a', type: 'divider' }]), [at('/blocks/1/id', 'block.idDuplicate')]],
  ['other issues are reported even with a bad id', () => one(para('', [])), [at('/blocks/0/id', 'block.idInvalid'), at('/blocks/0/content', 'content.empty')]],
  ['empty text span', () => one(para('a', [text('x'), text('')])), [at('/blocks/0/content/1/text', 'text.empty')]],
  ['text too long', () => one(para('a', [text('x'.repeat(LIMITS.textLength + 1))])), [at('/blocks/0/content/0/text', 'text.tooLong')]],
  // NFC môže text predĺžiť (U+FB2C → 3 znaky). / NFC may lengthen text.
  ['text too long after NFC', () => one(para('a', [text('\uFB2C'.repeat(LIMITS.textLength))])), [at('/blocks/0/content/0/text', 'text.tooLong')]],
  ['alt too long', () => one(image({ alt: 'x'.repeat(LIMITS.altLength + 1) })), [at('/blocks/0/alt', 'text.tooLong')]],
  ['control character', () => one(para('a', [text('a\u0000b')])), [at('/blocks/0/content/0/text', 'text.forbiddenChar')]],
  ['bidi override in alt', () => one(image({ alt: 'gpj.\u202Eexe' })), [at('/blocks/0/alt', 'text.forbiddenChar')]],
  ['hidden tag characters', () => one(para('a', [text('Ahoj\u{E0001}\u{E0049}\u{E0067}\u{E006E}')])), [at('/blocks/0/content/0/text', 'text.forbiddenChar')]],
  ['31 combining marks in a row', () => one(para('a', [text(`x${'\u0301'.repeat(31)}`)])), [at('/blocks/0/content/0/text', 'text.combiningRunTooLong')]],
  ['31 combining marks in alt', () => one(image({ alt: `x${'\u0316'.repeat(31)}` })), [at('/blocks/0/alt', 'text.combiningRunTooLong')]],
  ['empty content', () => one(para('a', [])), [at('/blocks/0/content', 'content.empty')]],
  ['blank content', () => one(para('a', [text('  \u00A0'), { type: 'break' }, text('\u3000', ['bold'])])), [at('/blocks/0/content', 'content.empty')]],
  ['blank link', () => one(para('a', [text('x'), { type: 'link', href: '/', content: [text(' ')] }])), [at('/blocks/0/content/1/content', 'content.empty')]],
  ['link-only blank content', () => one(para('a', [{ type: 'link', href: '/', content: [{ type: 'break' }] }])), [at('/blocks/0/content/0/content', 'content.empty')]],
  ['blank quote source', () => one({ id: 'q', type: 'quote', content: [text('x')], source: [] }), [at('/blocks/0/source', 'content.empty')]],
  ['blank caption', () => one(image({ caption: [text(' ')] })), [at('/blocks/0/caption', 'content.empty')]],
  ['blank list item', () => one(list([item([text(' ')])])), [at('/blocks/0/items/0/content', 'content.empty')]],
  [
    'invisible-only paragraph',
    () => one(para('a', [text('\u200B\u2060\u00AD\u3164\u2800\u115F\u1160\uFFA0\u034F\u180E')])),
    [at('/blocks/0/content', 'content.empty')],
  ],
  ['invisible-only heading', () => one({ id: 'h', type: 'heading', level: 2, content: [text('\u3164'), text('\u2800', ['bold'])] }), [at('/blocks/0/content', 'content.empty')]],
  ['invisible-only link', () => one(para('a', [text('x'), { type: 'link', href: '/', content: [text('\u200B\u200D')] }])), [at('/blocks/0/content/1/content', 'content.empty')]],
  ['invisible-only alt', () => one(image({ alt: '\u3164\u200B' })), [at('/blocks/0/alt', 'image.altMissing')]],
  ['unknown inline type', () => one(para('a', [{ type: 'html', html: '<b>x</b>' }])), [at('/blocks/0/content/0/type', 'inline.typeUnknown')]],
  ['unknown type inside a link', () => one(para('a', [{ type: 'link', href: '/', content: [{ type: 'image' }] }])), [at('/blocks/0/content/0/content/0/type', 'inline.typeUnknown')]],
  ['too many inline nodes', () => one(para('a', Array.from({ length: LIMITS.inlines + 1 }, () => text('x')))), [at('/blocks/0/content', 'inline.tooMany')]],
  [
    'nested link',
    () => one(para('a', [{ type: 'link', href: '/a', content: [{ type: 'link', href: '/b', content: [text('x')] }] }])),
    [at('/blocks/0/content/0/content/0/type', 'inline.nestedLink')],
  ],
  [
    'unknown marks',
    () => one(para('a', [text('x', ['underline', 5, null, 'Bold'])])),
    [0, 1, 2, 3].map((index) => at(`/blocks/0/content/0/marks/${index}`, 'mark.unknown')),
  ],
  ['duplicate mark', () => one(para('a', [text('x', ['bold', 'italic', 'bold'])])), [at('/blocks/0/content/0/marks/2', 'mark.duplicate')]],
  ['subscript with superscript', () => one(para('a', [text('x', ['sup', 'sub'])])), [at('/blocks/0/content/0/marks', 'mark.conflict')]],
  ['href too long', () => one(para('a', [{ type: 'link', href: `/${'a'.repeat(LIMITS.urlLength)}`, content: [text('x')] }])), [at('/blocks/0/content/0/href', 'link.tooLong')]],
  ['javascript link', () => one(para('a', [{ type: 'link', href: 'javascript:alert(1)', content: [text('x')] }])), [at('/blocks/0/content/0/href', 'link.schemeNotAllowed')]],
  ['protocol-relative link', () => one(para('a', [{ type: 'link', href: '//evil.example', content: [text('x')] }])), [at('/blocks/0/content/0/href', 'link.invalid')]],
  [
    'invalid heading levels',
    () => doc([1, 5, '2', 2.5, null].map((level, index) => ({ id: `h${index}`, type: 'heading', level, content: [text('x')] }))),
    [0, 1, 2, 3, 4].map((index) => at(`/blocks/${index}/level`, 'heading.levelInvalid')),
  ],
  ['empty list', () => one(list([])), [at('/blocks/0/items', 'list.empty')]],
  ['empty nested list', () => one(list([item([text('x')], { ordered: true, items: [] })])), [at('/blocks/0/items/0/list/items', 'list.empty')]],
  ['too many list items', () => one(list(Array.from({ length: LIMITS.listItems + 1 }, () => item()))), [at('/blocks/0/items', 'list.tooManyItems')]],
  [
    'list too deep',
    () => one(list([item([text('x')], nested(LIMITS.listDepth + 1))])),
    [at(`/blocks/0/items/0${'/list/items/0'.repeat(LIMITS.listDepth - 1)}/list`, 'list.tooDeep')],
  ],
  [
    'invalid file ids',
    () => doc(['../x', 'a/b', '', 'https://x', 5].map((file, index) => image({ id: `i${index}`, file }))),
    [0, 1, 2, 3, 4].map((index) => at(`/blocks/${index}/file`, 'image.fileInvalid')),
  ],
  [
    'invalid image sizes',
    () => doc([0, -1, 1.5, '100', LIMITS.imageDimension + 1, Number.NaN, Number.POSITIVE_INFINITY].map((width, index) => image({ id: `i${index}`, width }))),
    [0, 1, 2, 3, 4, 5, 6].map((index) => at(`/blocks/${index}/width`, 'image.sizeInvalid')),
  ],
  ['missing alt', () => one(image({ alt: undefined })), [at('/blocks/0/alt', 'image.altMissing')]],
  ['blank alt is not decorative', () => one(image({ alt: '  ' })), [at('/blocks/0/alt', 'image.altMissing')]],
  ['alt with decorative: false', () => one(image({ alt: '', decorative: false })), [at('/blocks/0/alt', 'image.altMissing')]],
  ['alt on a decorative image', () => one(image({ alt: '', decorative: true })), [at('/blocks/0/alt', 'image.altWithDecorative')]],
];

describe('parseDocument – issues', () => {
  const covered = new Set<IssueCode>();
  for (const [name, input, expected] of CASES) {
    it(name, () => {
      assert.deepEqual(issuesOf(input()), expected);
      for (const issue of expected) covered.add(issue.code);
    });
  }

  it('rejects every forbidden character in text', () => {
    for (const char of ['\u0000', '\t', '\n', '\r', '\u001F', '\u007F', '\u0085', '\u009F', '\u061C', '\u200E', '\u200F',
      '\u202A', '\u202B', '\u202C', '\u202D', '\u202E', '\u2066', '\u2067', '\u2068', '\u2069', '\u2028', '\u2029',
      '\uFDD0', '\uFDEF', '\uFFFE', '\uFFFF', '\u{1FFFE}', '\u{10FFFF}', '\uD800', '\uDBFF', '\uDC00', '\uDFFF',
      '\u{E0000}', '\u{E0001}', '\u{E0020}', '\u{E0041}', '\u{E007F}']) {
      assert.deepEqual(issuesOf(one(para('a', [text(`x${char}y`)]))), [at('/blocks/0/content/0/text', 'text.forbiddenChar')], JSON.stringify(char));
    }
  });

  // Spresnenie ADR-0011 (Strážca, M1-5): skryté texty pre AI. / Hidden text for AI: invisible operators and selectors.
  it('rejects invisible math operators and variation selectors outside emoji', () => {
    const rejected = [
      'f\u2061(x)', 'a\u2062b', 'a\u2063b', 'a\u2064b',
      'Ahoj\u{E0100}\u{E0141}\u{E01EF}', '\u2764\u{E0100}',
      '\uFE0F', 'Ahoj\uFE0F', 'Ahoj\u200B\uFE00\uFE01\uFE02', '\u2764\uFE00', '\u2764\uFE0F\uFE0F', '\u2764\uFE0E\uFE0F',
      '1\uFE0F', 'x\u180B', 'x\u180F',
    ];
    for (const value of rejected) {
      assert.deepEqual(issuesOf(one(para('a', [text(value)]))), [at('/blocks/0/content/0/text', 'text.forbiddenChar')], JSON.stringify(value));
    }
    assert.deepEqual(issuesOf(one(image({ alt: 'Opis\u2063' }))), [at('/blocks/0/alt', 'text.forbiddenChar')]);
  });

  // Nález N1 (Strážca, M1-5): nepriradené „predvolene ignorované“ znaky unesú 12 bitov na znak. / Finding N1.
  it('rejects every invisible range able to carry hidden text, with exact boundaries', () => {
    const forbidden = [
      0x2061, 0x2064, 0x2065, 0x206a, 0x206f, 0xfff0, 0xfff8, 0x1d173, 0x1d17a, 0x1bca0, 0x1bca3,
      0xe0000, 0xe007f, 0xe0080, 0xe00ff, 0xe0100, 0xe01ef, 0xe01f0, 0xe0fff,
    ];
    for (const codePoint of forbidden) {
      const value = `Ahoj${String.fromCodePoint(codePoint)}svet`;
      assert.deepEqual(issuesOf(one(para('a', [text(value)]))), [at('/blocks/0/content/0/text', 'text.forbiddenChar')], codePoint.toString(16));
    }
    // Susedia rozsahov ostávajú povolení. / Neighbours of the ranges stay allowed.
    for (const codePoint of [0x2060, 0x2070, 0xffef, 0xfff9, 0x1d172, 0x1d17b, 0x1bc9f, 0xe1000]) {
      assert.equal(parsed(one(para('a', [text(`Ahoj${String.fromCodePoint(codePoint)}svet`)]))).blocks.length, 1, codePoint.toString(16));
    }
    // 22 znakov stačí na skrytú vetu (12 bitov na znak). / 22 characters hide a whole sentence.
    const payload = Array.from({ length: 22 }, (_, index) => String.fromCodePoint(0xe01f0 + index * 97)).join('');
    assert.deepEqual(issuesOf(one(para('a', [text(`Oznam${payload}`)]))), [at('/blocks/0/content/0/text', 'text.forbiddenChar')]);
  });

  it('keeps emoji with presentation selectors, keycaps and ZWJ sequences', () => {
    const allowed = [
      '\u2764\uFE0F', '\u00A9\uFE0F', '\u2194\uFE0E', '1\uFE0F\u20E3', '#\uFE0F\u20E3',
      '\u{1F469}\u200D\u{1F467}', '\u{1F3F3}\uFE0F\u200D\u{1F308}', '\u{1F9D1}\u{1F3FD}\u200D\u{1F680}',
      '\u{1F1F8}\u{1F1F0}', '\u{1F1E8}\u{1F1FF} \u{1F1EC}\u{1F1E7}',
    ];
    for (const value of allowed) assert.equal(parsed(one(para('a', [text(`Ahoj ${value}`)]))).blocks.length, 1, JSON.stringify(value));
  });

  it('counts format characters (Cf) as invisible when checking for blank text', () => {
    assert.deepEqual(issuesOf(one(para('a', [text('\uFFF9\uFFFA\uFFFB\u0600\u{110BD}')]))), [at('/blocks/0/content', 'content.empty')]);
    assert.deepEqual(issuesOf(one(image({ alt: '\uFFF9 \u0600' }))), [at('/blocks/0/alt', 'image.altMissing')]);
  });

  it('returns frozen issue lists', () => {
    const result = parseDocument(null);
    assert.ok(!result.ok);
    assertDeepFrozen(result);
  });

  // Testy v describe bežia postupne, preto tento beží posledný. / Tests in a suite run in order, so this one runs last.
  it('covers every issue code', () => {
    assert.deepEqual([...ISSUE_CODES].filter((code) => !covered.has(code)), [], 'every issue code needs a test case');
  });
});

describe('issue codes', () => {
  it('are unique and stable', () => {
    assert.equal(new Set(ISSUE_CODES).size, ISSUE_CODES.length);
    assert.equal(ISSUE_CODES.length, 37);
    for (const code of ISSUE_CODES) assert.match(code, /^[a-z]+\.[a-zA-Z]+$/);
  });
});
