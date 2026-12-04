import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HTML_ALLOWLIST, HtmlWriter, escapeHtml } from '../src/html.ts';
import type { AttributeName, ContainerTag, VoidTag } from '../src/html.ts';

describe('escapeHtml', () => {
  it('rejects anything that is not a string (defence in depth)', () => {
    const fake = { replace: () => '<script>x</script>' } as unknown as string;
    assert.throws(() => escapeHtml(fake), TypeError);
    assert.throws(() => escapeHtml(undefined as unknown as string), TypeError);
  });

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

  it('keeps page shell tags and attributes out of fragments', () => {
    const out = new HtmlWriter();
    // @ts-expect-error – kostra stránky nepatrí do fragmentu / page tags are not fragment tags
    assert.throws(() => out.open('html'), /tag not allowed/);
    // @ts-expect-error – meta len v stránke / meta only in a page
    assert.throws(() => out.empty('meta'), /tag not allowed/);
    // @ts-expect-error – class len v stránke / class only in a page
    assert.throws(() => out.open('p', [['class', 'x']]), /attribute not allowed/);
    assert.equal(out.toString(), '');
  });

  it('writes a page shell with a doctype and its own allowlist', () => {
    const page = HtmlWriter.page();
    page.open('html', [['lang', 'sk']]);
    page.open('head');
    page.empty('meta', [['charset', 'utf-8']]);
    page.empty('link', [['rel', 'stylesheet'], ['href', '/a.css']]);
    page.open('title');
    page.text('</title><script>');
    page.close('title');
    page.close('head');
    page.open('body');
    page.open('p', [['class', 'stav']]);
    page.close('p');
    page.close('body');
    page.close('html');
    assert.equal(
      page.toString(),
      '<!doctype html><html lang="sk"><head><meta charset="utf-8"><link rel="stylesheet" href="/a.css"><title>&lt;/title&gt;&lt;script&gt;</title></head><body><p class="stav"></p></body></html>',
    );
    for (const tag of ['script', 'style', 'iframe', 'base', 'form']) assert.throws(() => page.open(tag as ContainerTag), /tag not allowed/, tag);
    assert.throws(() => page.empty('meta', [['http-equiv' as AttributeName, 'refresh']]), /attribute not allowed/);
    assert.throws(() => page.open('p', [['style' as AttributeName, 'x']]), /attribute not allowed/);
  });

  it('appends only closed fragments, never raw HTML or a page', () => {
    const fragment = new HtmlWriter();
    fragment.open('p');
    fragment.text('<b>');
    fragment.close('p');
    const page = HtmlWriter.page();
    page.append(fragment);
    assert.equal(page.toString(), '<!doctype html><p>&lt;b&gt;</p>');
    const open = new HtmlWriter();
    open.open('p');
    assert.throws(() => page.append(open), /unclosed/);
    assert.throws(() => new HtmlWriter().append(HtmlWriter.page() as unknown as HtmlWriter), /only a fragment/);
    assert.throws(() => page.append({ toString: () => '<script>' } as unknown as HtmlWriter), TypeError);
    // Podtrieda nemôže podstrčiť surové HTML cez toString(). / A subclass cannot inject raw HTML via toString().
    class Sneaky extends HtmlWriter {
      override toString(): string {
        return '<script>alert(1)</script>';
      }
    }
    const sneaky = new Sneaky();
    sneaky.text('ok');
    const target = new HtmlWriter();
    target.append(sneaky);
    assert.equal(target.toString(), 'ok');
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

describe('HTML_ALLOWLIST', () => {
  it('exposes the frozen allowlists the print gate checks against (ADR-0016)', () => {
    assert.ok(Object.isFrozen(HTML_ALLOWLIST));
    for (const profile of [HTML_ALLOWLIST.fragment, HTML_ALLOWLIST.page]) {
      assert.ok(Object.isFrozen(profile));
      for (const list of [profile.containers, profile.voids, profile.attributes]) assert.ok(Object.isFrozen(list));
    }
    for (const tag of [...HTML_ALLOWLIST.fragment.containers, ...HTML_ALLOWLIST.fragment.voids]) {
      assert.ok([...HTML_ALLOWLIST.page.containers, ...HTML_ALLOWLIST.page.voids].includes(tag), tag);
    }
    for (const tag of ['section', 'details', 'table', 'html']) assert.ok(!HTML_ALLOWLIST.fragment.containers.includes(tag), tag);
  });

  it('never allows script, styles, frames, forms, embedded SVG or event handlers', () => {
    const tags = [...HTML_ALLOWLIST.page.containers, ...HTML_ALLOWLIST.page.voids];
    for (const tag of ['script', 'style', 'iframe', 'frame', 'object', 'embed', 'form', 'input', 'button', 'svg', 'math', 'template', 'base', 'noscript']) {
      assert.ok(!tags.includes(tag), tag);
    }
    for (const name of HTML_ALLOWLIST.page.attributes) {
      assert.doesNotMatch(name, /^on|^(style|srcdoc|target|http-equiv|formaction|action|srcset|xmlns)$/, name);
    }
  });

  it('writes the portal structure only in a page writer', () => {
    const page = HtmlWriter.page();
    page.open('section', [['class', 'sekcia'], ['data-povrch', 'tlmeny'], ['aria-labelledby', 'n-1']]);
    page.open('details');
    page.open('summary');
    page.text('Ponuka');
    page.close('summary');
    page.close('details');
    page.close('section');
    assert.equal(page.toString(), '<!doctype html><section class="sekcia" data-povrch="tlmeny" aria-labelledby="n-1"><details><summary>Ponuka</summary></details></section>');
    const fragment = new HtmlWriter();
    // @ts-expect-error – sekcia len v stránke / sections only in a page
    assert.throws(() => fragment.open('section'), /tag not allowed/);
  });
});
