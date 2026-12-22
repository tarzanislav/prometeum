// Šablóna stránky v1 (ADR-0013): celý dokument cez HtmlWriter.page(), všetko escapované.
// Page template v1: the whole document through HtmlWriter.page(), everything escaped.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { renderPage } from '../src/index.ts';
import type { Language } from '../src/index.ts';

const base = { title: 'T', heading: 'H', domain: 'prometeum.app', noindex: false, year: 2026 } as const;

describe('renderPage()', () => {
  it('writes the whole coming-soon shell around one typeset paragraph', () => {
    const html = renderPage({ ...base, language: 'sk', text: 'Ide o test.', title: 'Knižnica – pripravujeme', heading: 'Knižnica', status: 'Pripravujeme' });
    assert.equal(
      html,
      [
        '<!doctype html>',
        '<html lang="sk">',
        '<head>',
        '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        '<title>Knižnica – pripravujeme</title>',
        '<meta name="color-scheme" content="light dark">',
        '<link rel="icon" href="/favicon.svg" type="image/svg+xml">',
        '<link rel="stylesheet" href="/assets/pripravujeme.17618b48be397c0c.css">',
        '</head>',
        '<body>',
        '<nav class="jazyky"><a href="https://prometeum.app/">Prometeum</a></nav>',
        '<main>',
        '<img class="plamen" src="/favicon.svg" alt="" width="56" height="56">',
        '<h1>Knižnica</h1>',
        '<p class="stav">Pripravujeme</p>',
        '<p>Ide o\u00a0test.</p>',
        '</main>',
        '<footer><p>© 2026 Prometeum</p></footer>',
        '</body>',
        '</html>',
        '',
      ].join('\n'),
    );
  });

  it('writes the page language and adds noindex on request', () => {
    const html = renderPage({ ...base, language: 'cs', text: 'Obsah', noindex: true });
    assert.match(html, /^<!doctype html>\n<html lang="cs">/);
    assert.ok(html.includes('<meta name="robots" content="noindex">'));
    assert.doesNotMatch(html, /class="stav"/);
    assert.ok(html.includes('© 2026 Prometeum'));
    const current = renderPage({ language: 'en', text: 'x', title: 't', heading: 'h', domain: 'prometeum.app', noindex: false });
    assert.ok(current.includes(`© ${new Date().getUTCFullYear()} Prometeum`));
  });

  it('escapes title, heading, status and text', () => {
    const evil = '</title><script>alert("x")</script> & \'';
    const html = renderPage({ ...base, language: 'en', text: evil, title: evil, heading: evil, status: evil });
    assert.doesNotMatch(html, /<script/);
    assert.equal(html.split('&lt;/title&gt;&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;').length, 5);
  });

  it('refuses unknown languages and invalid domains instead of writing a partial page', () => {
    for (const language of ['', 'cz', 'SK', 'sk"><script>'] as unknown as Language[]) {
      assert.throws(() => renderPage({ ...base, language, text: 'x' }), /invalid language/, language);
    }
    for (const domain of ['', 'Prometeum.app', 'evil.example/"><script>', 'prometeum.app:443', 'prometeum.app.']) {
      assert.throws(() => renderPage({ ...base, language: 'sk', text: 'x', domain }), /invalid domain/, domain);
    }
  });
});
