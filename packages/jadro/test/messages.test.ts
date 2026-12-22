// Úplnosť a kvalita prekladov – chýbajúci preklad je chyba, nie upozornenie (CLAUDE.md, kap. 4).
// Translation completeness and basic typography checks for every catalog.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HIDDEN_CHARACTER } from '../src/blocks/unicode.ts';
import { LANGUAGES } from '../src/languages.ts';
import type { Language } from '../src/languages.ts';
import { CATALOGS, message, placeholderNames } from '../src/messages.ts';
import { JAZYKY_TEXTOV } from '../src/dnes/model.ts';
import { DAILY_CATALOGS, dailyMessage } from '../src/messages/dnes.ts';

/** Prečo text nesmie do katalógu: nie je NFC, má skrytý alebo riadiaci znak. / Why a text may not be in a catalog. */
const chybyZnakov = (text: string): string[] => [
  ...(text === text.normalize('NFC') ? [] : ['nfc']),
  ...(HIDDEN_CHARACTER.test(text) ? ['hidden'] : []),
  ...(/\p{Cc}/u.test(text) ? ['control'] : []),
];
const placeholders = (text: string): string[] => placeholderNames(text).sort();
const KATALOGY: readonly (readonly [string, Readonly<Record<Language, Readonly<Record<string, string>>>>])[] = [['message catalogs', CATALOGS], ['daily message catalogs', DAILY_CATALOGS]];

for (const [meno, katalogy] of KATALOGY) describe(meno, () => {
  const source = katalogy.sk;
  const keys = Object.keys(source).sort();
  for (const language of LANGUAGES) {
    const catalog = katalogy[language];

    it(`${language}: has exactly the Slovak keys`, () => {
      assert.deepEqual(Object.keys(catalog).sort(), keys);
    });

    it(`${language}: every text is filled in and uses the same placeholders`, () => {
      for (const key of keys) {
        const text = catalog[key] ?? '';
        assert.notEqual(text.trim(), '', `${language}/${key} is empty`);
        assert.equal(text, text.trim(), `${language}/${key} has surrounding whitespace`);
        assert.deepEqual(placeholders(text), placeholders(source[key] ?? ''), `${language}/${key} placeholders differ`);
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

describe('dailyMessage()', () => {
  it('fills in placeholders, throws on a missing one and is frozen', () => {
    assert.equal(dailyMessage('sk', 'daily.nameDay.one', { names: 'Adam' }), 'meniny má Adam');
    assert.throws(() => dailyMessage('cs', 'daily.nameDay.one'), /Missing message parameter "names" for "daily.nameDay.one" \(cs\)/);
    assert.ok(Object.isFrozen(DAILY_CATALOGS) && LANGUAGES.every((language) => Object.isFrozen(DAILY_CATALOGS[language])));
  });

  it('names every daily text language in both forms, in the order of JAZYKY_TEXTOV', () => {
    for (const language of LANGUAGES) {
      for (const key of ['daily.languages', 'daily.languages.from'] as const) {
        const mena = dailyMessage(language, key).split('|');
        assert.equal(mena.length, JAZYKY_TEXTOV.length, `${language}/${key}`);
        assert.equal(new Set(mena).size, mena.length);
      }
    }
    assert.equal(dailyMessage('sk', 'daily.languages.from').split('|')[JAZYKY_TEXTOV.indexOf('la')], 'z latinčiny');
  });

  it('keeps the daily texts out of the shared catalogs, which the public Worker bundles', () => {
    assert.deepEqual(Object.keys(CATALOGS.sk).filter((key) => key.startsWith('daily.')), []);
  });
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
