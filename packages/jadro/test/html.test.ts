import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HtmlWriter, escapeHtml } from '../src/html.ts';
import type { AttributeName, ContainerTag, VoidTag } from '../src/html.ts';

describe('escapeHtml', () => {
  it('escapes the five special characters', () => {
    assert.equal(escapeHtml(`<a href="x" title='y'>&</a>`), '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
  });

  it('escapes existing entities again instead of trusting them', () => {
    assert.equal(escapeHtml('&amp; &lt; &#60;'), '&amp;amp; &amp;lt; &amp;#60;');
  });

  it('leaves other text unchanged', () => {
    assert.equal(escapeHtml('Štúr a `kód` = \u00A0 \u{1F600}'), 'Štúr a `kód` = \u00A0 \u{1F600}');
    assert.equal(escapeHtml(''), '');
  });
});

describe('HtmlWriter', () => {
  it('writes nested elements with quoted, escaped attributes', () => {
    const out = new HtmlWriter();
    out.open('p');
    out.text('a < b');
    out.open('a', [['href', '/x?a=1&b="2"'], ['rel', 'external']]);
    out.text('odkaz');
    out.close('a');
    out.empty('br');
    out.empty('img', [['alt', `"'<>`]]);
    out.close('p');
    assert.equal(
      out.toString(),
      '<p>a &lt; b<a href="/x?a=1&amp;b=&quot;2&quot;" rel="external">odkaz</a><br><img alt="&quot;&#39;&lt;&gt;"></p>',
    );
  });

  // Typy bránia chybám už pri kompilácii; kontrola za behu je druhá línia obrany. / Runtime checks back up the types.
  it('rejects tags and attributes outside the allowlist at runtime', () => {
    const out = new HtmlWriter();
    assert.throws(() => out.open('script' as ContainerTag), /tag not allowed/);
    assert.throws(() => out.open('img' as ContainerTag), /tag not allowed/);
    assert.throws(() => out.empty('p' as VoidTag), /tag not allowed/);
    assert.throws(() => out.empty('br', [['onerror' as AttributeName, 'x']]), /attribute not allowed/);
    assert.throws(() => out.open('a', [['href', '/'], ['style' as AttributeName, 'x']]), /attribute not allowed/);
    assert.equal(out.toString(), '');
  });

  it('refuses mismatched and unclosed elements', () => {
    const out = new HtmlWriter();
    out.open('ul');
    out.open('li');
    assert.throws(() => out.close('ul'), /mismatched/);
    const unclosed = new HtmlWriter();
    unclosed.open('p');
    assert.throws(() => unclosed.toString(), /unclosed/);
    assert.throws(() => new HtmlWriter().close('p'), /mismatched/);
  });
});
