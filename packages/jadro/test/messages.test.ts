// Úplnosť a kvalita prekladov – chýbajúci preklad je chyba, nie upozornenie (CLAUDE.md, kap. 4).
// Translation completeness and basic typography checks for every catalog.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HIDDEN_CHARACTER } from '../src/blocks/unicode.ts';
import { LANGUAGES } from '../src/languages.ts';
import { CATALOGS, message, placeholderNames } from '../src/messages.ts';
import type { MessageKey } from '../src/messages.ts';

const source = CATALOGS.sk;
const keys = Object.keys(source).sort();
/** Prečo text nesmie do katalógu: nie je NFC, má skrytý alebo riadiaci znak. / Why a text may not be in a catalog. */
const chybyZnakov = (text: string): string[] => [
  ...(text === text.normalize('NFC') ? [] : ['nfc']),
  ...(HIDDEN_CHARACTER.test(text) ? ['hidden'] : []),
  ...(/\p{Cc}/u.test(text) ? ['control'] : []),
];
const placeholders = (text: string): string[] => placeholderNames(text).sort();

describe('message catalogs', () => {
  for (const language of LANGUAGES) {
    const catalog: Readonly<Record<string, string>> = CATALOGS[language];

    it(`${language}: has exactly the Slovak keys`, () => {
      assert.deepEqual(Object.keys(catalog).sort(), keys);
    });

    it(`${language}: every text is filled in and uses the same placeholders`, () => {
      for (const key of keys) {
        const text = catalog[key] ?? '';
        assert.notEqual(text.trim(), '', `${language}/${key} is empty`);
        assert.equal(text, text.trim(), `${language}/${key} has surrounding whitespace`);
        assert.deepEqual(placeholders(text), placeholders(source[key as MessageKey]), `${language}/${key} placeholders differ`);
        assert.doesNotMatch(text, /\{(?!\$)|\{\$[^}]*$/, `${language}/${key} has a broken placeholder`);
      }
    });

    // Texty katalógu idú do stránky bez parseDocument(), preto ich skryté znaky a NFC stráži tento test (D-6).
    // Catalog texts bypass parseDocument(), so hidden characters and NFC are checked here.
    it(`${language}: texts are NFC, without hidden or control characters`, () => {
      for (const key of keys) assert.deepEqual(chybyZnakov(catalog[key] ?? ''), [], `${language}/${key}`);
    });

    if (language !== 'en') {
      it(`${language}: follows basic typography (quotes „…“, dash –)`, () => {
        for (const key of keys) {
          const text = catalog[key] ?? '';
          assert.doesNotMatch(text, /["]/, `${language}/${key}: use „…“ instead of straight quotes`);
          assert.doesNotMatch(text, / - /, `${language}/${key}: use an en dash (–) between words`);
        }
      });
    }
  }
});

it('the character check catches hidden, control and decomposed characters and accepts a non-breaking space', () => {
  assert.deepEqual(['a\u200bb', 'a\u202eb', 'a\nb', 'c\u030c', 'v\u00a0knižnici'].map(chybyZnakov), [['hidden'], ['hidden'], ['control'], ['nfc'], []]);
});

describe('placeholderNames()', () => {
  it('lists names in order and is safe to call repeatedly', () => {
    const text = 'a {$x} b {$y-z} {$x}';
    assert.deepEqual(placeholderNames(text), ['x', 'y-z', 'x']);
    assert.deepEqual(placeholderNames(text), ['x', 'y-z', 'x']);
    assert.deepEqual(placeholderNames('{x} {$} {$1a}'), []);
  });
});

describe('message()', () => {
  it('fills in placeholders', () => {
    assert.equal(message('sk', 'footer.copyright', { year: '2026' }), '© 2026 Prometeum');
    assert.equal(message('en', 'footer.copyright', { year: '2026' }), '© 2026 Prometeum');
  });

  it('returns plain text and leaves escaping to the renderer', () => {
    assert.equal(message('cs', 'footer.copyright', { year: '<b>' }), '© <b> Prometeum');
  });

  it('throws on a missing or non-text parameter instead of rendering a hole', () => {
    assert.throws(() => message('cs', 'footer.copyright'), /Missing message parameter "year"/);
    assert.throws(() => message('cs', 'footer.copyright', Object.create({ year: 'inherited' })), /Missing/);
    const loose = (params: unknown) => message('sk', 'footer.copyright', params as Record<string, string>);
    assert.throws(() => loose({ year: undefined }), /Missing/);
    assert.throws(() => loose({ year: 2026 }), /Missing/);
    assert.throws(() => loose({ year: { toString: () => 'x' } }), /Missing/);
  });

  it('ignores prototype keys in parameters', () => {
    assert.equal(message('sk', 'footer.copyright', JSON.parse('{"year":"1","__proto__":{"year":"2"}}')), '© 1 Prometeum');
    assert.throws(() => message('sk', 'footer.copyright', JSON.parse('{"__proto__":{"year":"2"}}')), /Missing/);
  });

  it('keeps catalogs and the language list immutable', () => {
    assert.ok(Object.isFrozen(CATALOGS) && Object.isFrozen(CATALOGS.sk) && Object.isFrozen(LANGUAGES));
    assert.throws(() => {
      (CATALOGS.sk as Record<string, string>)['app.name'] = 'x';
    }, TypeError);
  });

  it('returns texts without placeholders unchanged', () => {
    assert.equal(message('cs', 'nav.skipToContent'), 'Přeskočit na obsah');
  });
});
