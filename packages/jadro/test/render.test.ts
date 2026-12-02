// Renderer: presný výstup každého bloku, escapovanie, odkazy, obrázky, typografia a bezpečný stav pri chybe.
// Renderer: exact output per block, escaping, links, images, typography and failing safely.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseDocument, renderDocument } from '../src/blocks/document.ts';
import type { RenderContext } from '../src/blocks/document.ts';
import { renderContent } from '../src/blocks/inline.ts';
import { HtmlWriter } from '../src/html.ts';
import { RenderError } from '../src/blocks/issues.ts';
import type { RenderErrorCode } from '../src/blocks/issues.ts';
import type { ContentDocument } from '../src/blocks/model.ts';
import type { Language } from '../src/languages.ts';
import { checkHtml, checkUrls } from './support/html.ts';

type Json = Record<string, unknown>;
const NBSP = '\u00A0';
const text = (value: string, marks?: string[]): Json => (marks ? { type: 'text', text: value, marks } : { type: 'text', text: value });
const link = (href: string, ...content: Json[]): Json => ({ type: 'link', href, content });
const para = (...content: Json[]): Json => ({ id: 'p', type: 'paragraph', content });
const image = (fields: Json = {}): Json => ({ id: 'i', type: 'image', file: 'f1', alt: 'Opis', width: 640, height: 480, ...fields });
const files: RenderContext = { resolveFile: (id) => `/subory/${id}.webp` };

function load(blocks: unknown[], language: Language = 'en'): ContentDocument {
  const result = parseDocument({ schema: 1, language, blocks });
  assert.ok(result.ok, JSON.stringify(result.ok ? [] : result.issues));
  return result.document;
}

function render(blocks: unknown[], context: RenderContext = files, language: Language = 'en'): string {
  const html = renderDocument(load(blocks, language), context);
  checkUrls(checkHtml(html));
  return html;
}

function renderError(document: ContentDocument, context: RenderContext): RenderError {
  try {
    renderDocument(document, context);
  } catch (error) {
    assert.ok(error instanceof RenderError);
    return error;
  }
  assert.fail('expected a RenderError');
}

const expectError = (error: RenderError, code: RenderErrorCode, path: string): void => {
  assert.equal(error.code, code);
  assert.equal(error.path, path);
  assert.equal(error.name, 'RenderError');
};

describe('renderDocument – blocks', () => {
  it('renders paragraphs and headings with anchors', () => {
    assert.equal(
      render([
        { id: 'uvod', type: 'heading', level: 2, content: [text('Intro')] },
        { id: 'H3_x', type: 'heading', level: 3, content: [text('Part')] },
        { id: 'h4', type: 'heading', level: 4, content: [text('Detail')] },
        para(text('Hello')),
      ]),
      '<h2 id="b-uvod">Intro</h2>\n<h3 id="b-H3_x">Part</h3>\n<h4 id="b-h4">Detail</h4>\n<p>Hello</p>',
    );
  });

  it('renders marks in canonical nesting order and line breaks', () => {
    assert.equal(
      render([para(text('H'), text('2', ['sub']), text('O'), { type: 'break' }, text('x', ['code', 'sup', 'italic', 'bold']))]),
      '<p>H<sub>2</sub>O<br><strong><em><sup><code>x</code></sup></em></strong></p>',
    );
  });

  it('renders links with a safe rel for external targets only', () => {
    assert.equal(
      render([
        para(
          link('https://example.com/a?b=1&c=2', text('ext')),
          text(' '),
          link('http://example.com', text('http')),
          text(' '),
          link('/clanky', text('int', ['bold']), { type: 'break' }, text('2')),
          text(' '),
          link('#kotva', text('anchor')),
          text(' '),
          link('mailto:info@skola.sk', text('mail')),
        ),
      ]),
      '<p><a href="https://example.com/a?b=1&amp;c=2" rel="external noopener noreferrer">ext</a> ' +
        '<a href="http://example.com" rel="external noopener noreferrer">http</a> ' +
        '<a href="/clanky"><strong>int</strong><br>2</a> <a href="#kotva">anchor</a> <a href="mailto:info@skola.sk">mail</a></p>',
    );
  });

  it('renders nested lists', () => {
    assert.equal(
      render([
        {
          id: 'l',
          type: 'list',
          ordered: false,
          items: [
            { content: [text('one')], list: { ordered: true, items: [{ content: [text('a')] }, { content: [text('b')] }] } },
            { content: [text('two')] },
          ],
        },
        { id: 'o', type: 'list', ordered: true, items: [{ content: [text('x')] }] },
      ]),
      '<ul><li>one<ol><li>a</li><li>b</li></ol></li><li>two</li></ul>\n<ol><li>x</li></ol>',
    );
  });

  it('renders quotes with and without a source', () => {
    assert.equal(
      render([
        { id: 'q1', type: 'quote', content: [text('To be')], source: [text('Shakespeare', ['italic'])] },
        { id: 'q2', type: 'quote', content: [text('Anon')] },
      ]),
      '<figure><blockquote><p>To be</p></blockquote><figcaption><em>Shakespeare</em></figcaption></figure>\n' +
        '<blockquote><p>Anon</p></blockquote>',
    );
  });

  it('renders images with dimensions, lazy loading and optional captions', () => {
    assert.equal(
      render([image(), image({ id: 'i2', file: 'f2', caption: [text('Caption')] }), image({ id: 'd', alt: undefined, decorative: true })]),
      '<img src="/subory/f1.webp" alt="Opis" width="640" height="480" loading="lazy" decoding="async">\n' +
        '<figure><img src="/subory/f2.webp" alt="Opis" width="640" height="480" loading="lazy" decoding="async">' +
        '<figcaption>Caption</figcaption></figure>\n' +
        '<img src="/subory/f1.webp" alt="" width="640" height="480" loading="lazy" decoding="async">',
    );
  });

  it('gives priority to the first image only when asked', () => {
    const blocks = [para(text('x')), image(), image({ id: 'i2' })];
    const html = render(blocks, { ...files, prioritizeFirstImage: true });
    assert.deepEqual(
      html.split('\n').slice(1),
      [
        '<img src="/subory/f1.webp" alt="Opis" width="640" height="480" loading="eager" decoding="auto" fetchpriority="high">',
        '<img src="/subory/f1.webp" alt="Opis" width="640" height="480" loading="lazy" decoding="async">',
      ],
    );
    assert.doesNotMatch(render(blocks, { ...files, prioritizeFirstImage: false }), /fetchpriority/);
  });

  it('renders a divider and an empty document', () => {
    assert.equal(render([{ id: 'd', type: 'divider' }]), '<hr>');
    assert.equal(render([]), '');
  });
});

describe('renderDocument – escaping', () => {
  it('escapes text everywhere', () => {
    const evil = `<script>alert("x")</script> & 'y' \`z\``;
    const escaped = '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39; `z`';
    assert.equal(render([para(text(evil))]), `<p>${escaped}</p>`);
    assert.equal(
      render([{ id: 'q', type: 'quote', content: [text(evil)], source: [link('/x', text(evil))] }]),
      `<figure><blockquote><p>${escaped}</p></blockquote><figcaption><a href="/x">${escaped}</a></figcaption></figure>`,
    );
    assert.equal(render([{ id: 'h', type: 'heading', level: 2, content: [text('</h2><h1>')] }]), '<h2 id="b-h">&lt;/h2&gt;&lt;h1&gt;</h2>');
  });

  it('escapes attribute values, which are always double-quoted', () => {
    const html = render([image({ alt: `" onerror="alert(1)' x='<>&` })]);
    assert.equal(
      html,
      '<img src="/subory/f1.webp" alt="&quot; onerror=&quot;alert(1)&#39; x=&#39;&lt;&gt;&amp;" width="640" height="480" loading="lazy" decoding="async">',
    );
    assert.equal(render([para(link("/o'brien?a=1&b=2", text('x')))]), '<p><a href="/o&#39;brien?a=1&amp;b=2">x</a></p>');
  });

  it('does not decode entities written by authors', () => {
    assert.equal(render([para(text('&lt;b&gt; &#60;'))]), '<p>&amp;lt;b&amp;gt; &amp;#60;</p>');
  });

  it('is deterministic', () => {
    const blocks = [para(text('a v b'), link('https://example.com', text('x'))), image()];
    const document = load(blocks, 'sk');
    assert.equal(renderDocument(document, files), renderDocument(document, files));
  });
});

describe('renderDocument – typography', () => {
  it('applies Slovak and Czech no-break spaces but leaves English alone', () => {
    const blocks = [para(text('Bol v '), text('Prahe', ['bold']), text(' a '), link('/x', text('v meste')), text(' '), text('k veci', ['code']))];
    assert.equal(
      render(blocks, files, 'sk'),
      `<p>Bol v${NBSP}<strong>Prahe</strong> a${NBSP}<a href="/x">v${NBSP}meste</a> <code>k veci</code></p>`,
    );
    assert.equal(render([para(text('a v b'))], files, 'cs'), `<p>a${NBSP}v${NBSP}b</p>`);
    assert.equal(render([para(text('a v b'))], files, 'en'), '<p>a v b</p>');
  });

  it('applies typography to captions, sources and list items, never to alt text', () => {
    const html = render(
      [
        image({ alt: 'Dom a strom', caption: [text('Dom a strom')] }),
        { id: 'q', type: 'quote', content: [text('o tom')], source: [text('z knihy')] },
        { id: 'l', type: 'list', ordered: false, items: [{ content: [text('s nami')] }] },
      ],
      files,
      'sk',
    );
    assert.ok(html.includes('alt="Dom a strom"'));
    assert.ok(html.includes(`<figcaption>Dom a${NBSP}strom</figcaption>`));
    assert.ok(html.includes(`<p>o${NBSP}tom</p>`) && html.includes(`<figcaption>z${NBSP}knihy</figcaption>`));
    assert.ok(html.includes(`<li>s${NBSP}nami</li>`));
  });
});

describe('renderDocument – failing safely', () => {
  it('renders only documents created by parseDocument', () => {
    const document = load([para(text('x'))]);
    for (const copy of [structuredClone(document), JSON.parse(JSON.stringify(document)) as ContentDocument, { ...document }]) {
      expectError(renderError(copy, files), 'document.notParsed', '');
    }
    expectError(renderError(null as unknown as ContentDocument, files), 'document.notParsed', '');
  });

  it('cannot be tricked by mutating a parsed document', () => {
    const document = load([para(text('x'))]);
    assert.throws(() => {
      (document.blocks as unknown[]).push({ id: 'x', type: 'raw', html: '<script>' });
    }, TypeError);
    assert.throws(() => {
      ((document.blocks[0] as unknown as Json)['content'] as Json[])[0] = { type: 'text', text: '<b>' };
    }, TypeError);
    assert.equal(renderDocument(document), '<p>x</p>');
  });

  it('throws when an image file cannot be resolved', () => {
    const document = load([para(text('x')), image()]);
    expectError(renderError(document, {}), 'image.fileUnresolved', '/blocks/1/file');
    expectError(renderError(document, { resolveFile: () => undefined }), 'image.fileUnresolved', '/blocks/1/file');
    expectError(renderError(document, { resolveFile: () => null }), 'image.fileUnresolved', '/blocks/1/file');
    expectError(renderError(document, { resolveFile: () => 42 as unknown as string }), 'image.fileUnresolved', '/blocks/1/file');
  });

  it('validates the URL returned by the resolver again', () => {
    const document = load([image()]);
    for (const url of ['javascript:alert(1)', 'data:image/svg+xml,<svg onload=alert(1)>', 'http://cdn.example.com/a.jpg',
      '//cdn.example.com/a.jpg', '"><script>alert(1)</script>', '/a b.jpg', '/a\\b.jpg', 'a.jpg', '']) {
      expectError(renderError(document, { resolveFile: () => url }), 'image.sourceInvalid', '/blocks/0/file');
    }
    assert.ok(renderDocument(document, { resolveFile: () => '/súbory/obrázok.jpg' }).startsWith('<img src="/s%C3%BAbory/obr%C3%A1zok.jpg"'));
    assert.ok(renderDocument(document, { resolveFile: () => 'https://cdn.example.com/a.jpg?w=640' }).includes('src="https://cdn.example.com/a.jpg?w=640"'));
  });

  it('wraps resolver exceptions without leaking their details', () => {
    const document = load([para(text('x')), image()]);
    const error = renderError(document, {
      resolveFile() {
        throw new Error('D1: SELECT * FROM files WHERE id = ? – secret internal detail');
      },
    });
    expectError(error, 'image.resolverFailed', '/blocks/1/file');
    assert.doesNotMatch(error.message, /D1|SELECT|secret/);
    assert.equal(error.cause, undefined);
  });

  it('calls the resolver with the file id only and without exposing the renderer', () => {
    const calls: unknown[][] = [];
    const document = load([image({ file: 'Abc_1-2' })]);
    renderDocument(document, {
      resolveFile(this: unknown, ...args: unknown[]) {
        calls.push([this, ...args]);
        return '/x.jpg';
      },
    });
    assert.deepEqual(calls, [[undefined, 'Abc_1-2']]);
  });

  // Nález S2: znečistený Object.prototype (napr. budúci JSON Patch na /__proto__/caption) nesmie nič pridať.
  // Finding S2: a polluted Object.prototype must not add anything to the output.
  it('ignores a polluted Object.prototype', () => {
    const evil = [{ type: 'link', href: 'javascript:alert(1)', content: [{ type: 'text', text: 'klikni' }] }];
    const document = load([image(), { id: 'q', type: 'quote', content: [text('x')] }, { id: 'l', type: 'list', ordered: false, items: [{ content: [text('a')] }] }, para(text('b'))]);
    const expected = renderDocument(document, files);
    const polluted = Object.prototype as Json;
    const keys = ['caption', 'source', 'list', 'marks', 'alt', 'decorative', 'href', 'content'];
    try {
      for (const key of keys) polluted[key] = key === 'marks' ? ['bold'] : key === 'list' ? { ordered: true, items: [{ content: evil }] } : evil;
      polluted['decorative'] = true;
      const html = renderDocument(document, files);
      assert.equal(html, expected);
      assert.doesNotMatch(html, /javascript|klikni/);
      const reparsed = parseDocument(JSON.parse(JSON.stringify({ schema: 1, language: 'sk', blocks: [image(), para(text('b'))] })));
      assert.ok(reparsed.ok);
      assert.doesNotMatch(renderDocument(reparsed.document, files), /javascript|klikni|figcaption|strong/);
    } finally {
      for (const key of keys) delete polluted[key];
    }
  });

  it('validates every href again while rendering (defence in depth)', () => {
    const forged = (href: string): void => {
      renderContent(new HtmlWriter(), [{ type: 'link', href, content: [{ type: 'text', text: 'x' }] }], '/blocks/7');
    };
    for (const href of ['javascript:alert(1)', 'HTTPS://Example.com', '//evil.example', '/a b']) {
      assert.throws(() => forged(href), (error: unknown) => error instanceof RenderError && error.code === 'link.hrefInvalid' && error.path === '/blocks/7');
    }
    assert.doesNotThrow(() => forged('https://example.com'));
  });

  it('does not put document data into error messages', () => {
    const document = load([image({ file: 'secret-file' })]);
    const error = renderError(document, { resolveFile: () => 'javascript:steal()' });
    assert.doesNotMatch(error.message, /secret|steal/);
  });
});
