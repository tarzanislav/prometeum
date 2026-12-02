import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Inline, InlineContent, Mark, TextSpan } from '../src/blocks/model.ts';
import { NO_BREAK_SPACE as NBSP, typeset } from '../src/typography.ts';

const text = (value: string, ...marks: Mark[]): TextSpan =>
  marks.length > 0 ? { type: 'text', text: value, marks } : { type: 'text', text: value };
const link = (href: string, ...content: (TextSpan | { readonly type: 'break' })[]): Inline => ({ type: 'link', href, content });
const br = { type: 'break' } as const;

/** Texty všetkých úsekov v poradí. / Texts of all spans in order. */
const texts = (content: InlineContent): string[] =>
  content.flatMap((node) => {
    if (node.type === 'text') return [node.text];
    if (node.type === 'break') return ['<br>'];
    return node.content.map((child) => (child.type === 'text' ? child.text : '<br>'));
  });
const sk = (...content: Inline[]): string[] => texts(typeset('sk', content));

describe('typeset (sk, cs)', () => {
  it('ties single-letter prepositions and conjunctions to the next word', () => {
    assert.deepEqual(sk(text('Bol som v meste a tam.')), [`Bol som v${NBSP}meste a${NBSP}tam.`]);
    assert.deepEqual(sk(text('k domu, s otcom, z lesa, o tom, u nás, i keď')), [
      `k${NBSP}domu, s${NBSP}otcom, z${NBSP}lesa, o${NBSP}tom, u${NBSP}nás, i${NBSP}keď`,
    ]);
    assert.deepEqual(texts(typeset('cs', [text('Šel k řece a v lese')])), [`Šel k${NBSP}řece a${NBSP}v${NBSP}lese`]);
  });

  it('handles capitals, chains and words after brackets or quotes', () => {
    assert.deepEqual(sk(text('V roku 1918 a v Prahe')), [`V${NBSP}roku 1918 a${NBSP}v${NBSP}Prahe`]);
    assert.deepEqual(sk(text('(v zátvorke) „a potom“ "s nami" \'i tak\'')), [
      `(v${NBSP}zátvorke) „a${NBSP}potom“ "s${NBSP}nami" 'i${NBSP}tak'`,
    ]);
  });

  it('leaves other cases alone', () => {
    for (const value of [
      'dva', // písmeno uprostred slova / a letter inside a word
      'Prof. A. Novák', // iniciála s bodkou / an initial
      'je to a', // na konci textu / at the very end
      'a  dvojitá medzera', // viac medzier / more than one space
      `a${NBSP}už spojené`, // už nezlomiteľná / already tied
      'b, c, e, y nie sú predložky',
      'x-v dome',
      '\u{1F600}a dom',
    ]) {
      assert.deepEqual(sk(text(value)), [value], value);
    }
  });

  it('works across mark and link boundaries', () => {
    assert.deepEqual(sk(text('Bol v '), text('Bratislave', 'bold')), [`Bol v${NBSP}`, 'Bratislave']);
    assert.deepEqual(sk(text('v', 'bold'), text(' meste')), ['v', `${NBSP}meste`]);
    assert.deepEqual(sk(text('Pozri v '), link('/slovnik', text('slovníku'))), [`Pozri v${NBSP}`, 'slovníku']);
    assert.deepEqual(sk(link('/x', text('a b')), text(' a ', 'italic'), text('c')), [`a${NBSP}b`, ` a${NBSP}`, 'c']);
  });

  it('never changes text inside code', () => {
    assert.deepEqual(sk(text('v dome', 'code')), ['v dome']);
    assert.deepEqual(sk(text('x v', 'code'), text(' dome')), ['x v', ' dome']);
    assert.deepEqual(sk(text('je v'), text(' dome', 'code')), ['je v', ' dome']);
    // Medzera je mimo kódu, kód je len nasledujúce slovo. / The space is outside the code span.
    assert.deepEqual(sk(text('príkaz v '), text('ls', 'code')), [`príkaz v${NBSP}`, 'ls']);
  });

  it('treats a line break as the end of a run', () => {
    assert.deepEqual(sk(text('je to a'), br, text('dom')), ['je to a', '<br>', 'dom']);
    assert.deepEqual(sk(text('a'), br, text(' dom')), ['a', '<br>', ' dom']);
    assert.deepEqual(sk(text('x'), br, text('a dom')), ['x', '<br>', `a${NBSP}dom`]);
    assert.deepEqual(sk(link('/x', text('v'), br, text(' a b'))), ['v', '<br>', ` a${NBSP}b`]);
  });

  it('returns new nodes and keeps unchanged ones', () => {
    const unchanged = text('bez zmeny');
    const changed = text(' a b');
    const input = Object.freeze([unchanged, changed, br]);
    const output = typeset('sk', input);
    assert.equal(output[0], unchanged);
    assert.notEqual(output[1], changed);
    assert.equal(output[2], br);
    assert.equal(changed.text, ' a b');
    assert.deepEqual({ ...output[1] }, text(` a${NBSP}b`));
    assert.equal(Object.getPrototypeOf(output[1]), null);
  });
});

describe('typeset (en)', () => {
  it('returns English content unchanged', () => {
    const content = [text('a b and I am at a place')];
    assert.equal(typeset('en', content), content);
  });
});
