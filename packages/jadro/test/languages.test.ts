import assert from 'node:assert/strict';
import { LINEARNE, pomerRastu } from './support/cas.ts';
import { describe, it } from 'node:test';
import { DEFAULT_LANGUAGE, LANGUAGES, isLanguage, negotiateLanguage } from '../src/languages.ts';

describe('isLanguage', () => {
  it('accepts exactly the supported codes', () => {
    for (const language of LANGUAGES) assert.equal(isLanguage(language), true);
    for (const value of ['cz', 'SK', 'sk-SK', '', 'hu', null, undefined, 1, {}]) assert.equal(isLanguage(value), false);
  });

  it('keeps Slovak as the primary language', () => {
    assert.equal(LANGUAGES[0], 'sk');
    assert.equal(DEFAULT_LANGUAGE, 'sk');
  });
});

describe('negotiateLanguage', () => {
  it('falls back to Slovak without a usable header', () => {
    assert.equal(negotiateLanguage(undefined), 'sk');
    assert.equal(negotiateLanguage(null), 'sk');
    assert.equal(negotiateLanguage(''), 'sk');
    assert.equal(negotiateLanguage('de-DE,fr;q=0.8'), 'sk');
  });

  it('matches primary subtags case-insensitively', () => {
    assert.equal(negotiateLanguage('cs-CZ'), 'cs');
    assert.equal(negotiateLanguage('EN-gb'), 'en');
    assert.equal(negotiateLanguage('sk'), 'sk');
  });

  it('respects quality values and keeps header order on ties', () => {
    assert.equal(negotiateLanguage('en;q=0.5, cs;q=0.9, sk;q=0.7'), 'cs');
    assert.equal(negotiateLanguage('de, en, cs'), 'en');
    assert.equal(negotiateLanguage('cs;q=0.8, en;q=0.8'), 'cs');
    assert.equal(negotiateLanguage('en;q=1.000, sk;q=0.999'), 'en');
  });

  it('treats q=0 as "not acceptable"', () => {
    assert.equal(negotiateLanguage('en;q=0, cs;q=0.1'), 'cs');
    assert.equal(negotiateLanguage('en;q=0.000'), 'sk');
  });

  it('maps the wildcard to the fallback unless it was refused', () => {
    assert.equal(negotiateLanguage('de, *;q=0.5'), 'sk');
    assert.equal(negotiateLanguage('*', ['en', 'cs'], 'sk'), 'en');
    assert.equal(negotiateLanguage('sk;q=0, *'), 'cs');
    assert.equal(negotiateLanguage('sk;q=0, cs;q=0, en;q=0, *'), 'sk'); // nič neostalo → hlavný jazyk
  });

  it('ignores malformed entries instead of trusting them', () => {
    assert.equal(negotiateLanguage('en;q=2, cs'), 'cs');
    assert.equal(negotiateLanguage('en;q=abc, cs'), 'cs');
    assert.equal(negotiateLanguage('en;level=1, cs'), 'cs');
    assert.equal(negotiateLanguage('<script>, cs'), 'cs');
    assert.equal(negotiateLanguage('en_US, cs'), 'cs');
    assert.equal(negotiateLanguage(';;;,,,'), 'sk');
    assert.equal(negotiateLanguage('en;q=0.5;q=1, cs'), 'cs'); // duplicitný parameter
    assert.equal(negotiateLanguage('en;q=1;x=1, cs'), 'cs');
  });

  it('stays bounded on oversized headers', () => {
    assert.equal(negotiateLanguage(`${'de,'.repeat(40)}en`), 'sk'); // en is past the entry limit
    assert.equal(negotiateLanguage(`${'x'.repeat(2000)},en`), 'sk'); // en is past the length limit
    // Orezaná posledná položka sa zahodí: „en;q=0“ sa nesmie zmeniť na „en“.
    const cut = `cs;q=0.1,${' '.repeat(1024 - 'cs;q=0.1,en'.length)}en;q=0`;
    assert.equal(cut.length > 1024, true);
    assert.equal(negotiateLanguage(cut), 'cs');
    // Bez absolútneho limitu: dlhšia hlavička nesmie trvať úmerne dlhšie (orezáva sa na 1 KiB). / Growth ratio.
    const pomer = pomerRastu((n) => `${'a-'.repeat(n)}b`, (hlavicka) => negotiateLanguage(hlavicka), 25_000);
    assert.ok(pomer < LINEARNE, `pomer ${pomer.toFixed(2)}`);
  });

  it('only returns languages the portal offers', () => {
    assert.equal(negotiateLanguage('en', ['sk', 'cs']), 'sk');
    assert.equal(negotiateLanguage('en, cs', ['sk', 'cs']), 'cs');
    assert.equal(negotiateLanguage('de', ['en', 'cs'], 'sk'), 'en');
    assert.equal(negotiateLanguage('de', [], 'cs'), 'cs');
  });
});
