// Úplnosť a kvalita prekladov – chýbajúci preklad je chyba, nie upozornenie (CLAUDE.md, kap. 4).
// Translation completeness and basic typography checks for every catalog.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LANGUAGES } from '../src/languages.ts';
import { CATALOGS, PLACEHOLDER, message } from '../src/messages.ts';
import type { MessageKey } from '../src/messages.ts';

const source = CATALOGS.sk;
const keys = Object.keys(source).sort();
const placeholders = (text: string): string[] => [...text.matchAll(PLACEHOLDER)].map((m) => m[1] ?? '').sort();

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

describe('message()', () => {
  it('fills in placeholders', () => {
    assert.equal(message('sk', 'error.notFound.text', { path: '/x' }), 'Adresa /x neexistuje alebo bola presunutá.');
    assert.equal(message('en', 'error.notFound.text', { path: '/x' }), 'The address /x does not exist or has moved.');
  });

  it('formats numbers by language', () => {
    assert.equal(message('sk', 'error.notFound.text', { path: 12345 }), 'Adresa 12 345 neexistuje alebo bola presunutá.');
    assert.equal(message('en', 'error.notFound.text', { path: 12345 }), 'The address 12,345 does not exist or has moved.');
  });

  it('returns plain text and leaves escaping to the renderer', () => {
    assert.equal(message('en', 'error.notFound.text', { path: '<b>' }), 'The address <b> does not exist or has moved.');
  });

  it('throws on a missing parameter instead of rendering a hole', () => {
    assert.throws(() => message('cs', 'error.notFound.text'), /Missing message parameter "path"/);
    assert.throws(() => message('cs', 'error.notFound.text', Object.create({ path: 'inherited' })), /Missing/);
  });

  it('returns texts without placeholders unchanged', () => {
    assert.equal(message('cs', 'nav.skipToContent'), 'Přeskočit na obsah');
  });
});
