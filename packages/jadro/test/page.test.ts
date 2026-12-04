// Šablóna stránky v1 (ADR-0013): celý dokument cez HtmlWriter.page(), obsah cez renderer, všetko escapované.
// Page template v1: the whole document through HtmlWriter.page(), content through the renderer, everything escaped.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { RenderError, parseDocument, renderPage } from '../src/index.ts';
import type { ContentDocument, Language } from '../src/index.ts';

function content(language: Language, text: string): ContentDocument {
  const parsed = parseDocument({ schema: 1, language, blocks: [{ id: 'a', type: 'paragraph', content: [{ type: 'text', text }] }] });
  assert.ok(parsed.ok);
  return parsed.document;
}

const base = { title: 'T', heading: 'H', domain: 'prometeum.app', noindex: false, year: 2026 } as const;

describe('renderPage()', () => {
  it('writes the whole coming-soon shell around the rendered content', () => {
    const html = renderPage({ ...base, content: content('sk', 'Ide o test.'), title: 'Knižnica – pripravujeme', heading: 'Knižnica', status: 'Pripravujeme' });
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

  it('takes the language from the content and adds noindex on request', () => {
    const html = renderPage({ ...base, content: content('cs', 'Obsah'), noindex: true });
    assert.match(html, /^<!doctype html>\n<html lang="cs">/);
    assert.ok(html.includes('<meta name="robots" content="noindex">'));
    assert.doesNotMatch(html, /class="stav"/);
    assert.ok(html.includes('© 2026 Prometeum'));
    const current = renderPage({ content: content('en', 'x'), title: 't', heading: 'h', domain: 'prometeum.app', noindex: false });
    assert.ok(current.includes(`© ${new Date().getUTCFullYear()} Prometeum`));
  });

  it('escapes title, heading and status', () => {
    const evil = '</title><script>alert("x")</script> & \'';
    const html = renderPage({ ...base, content: content('en', 'x'), title: evil, heading: evil, status: evil });
    assert.doesNotMatch(html, /<script/);
    assert.equal(html.split('&lt;/title&gt;&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;').length, 4);
  });

  it('refuses unparsed content and invalid domains instead of writing a partial page', () => {
    const forged = { schema: 1, language: 'sk', blocks: [] } as unknown as ContentDocument;
    assert.throws(() => renderPage({ ...base, content: forged }), RenderError);
    for (const domain of ['', 'Prometeum.app', 'evil.example/"><script>', 'prometeum.app:443', 'prometeum.app.']) {
      assert.throws(() => renderPage({ ...base, content: content('sk', 'x'), domain }), /invalid domain/, domain);
    }
  });
});
