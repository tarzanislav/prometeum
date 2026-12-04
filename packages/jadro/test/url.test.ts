// Odkazy a adresy obrázkov: povolené tvary, normalizácia a každá známa obchádzka (ADR-0011).
// URL allowlist: accepted forms, normalisation and every known bypass attempt.
import assert from 'node:assert/strict';
import { LINEARNE, pomerRastu } from './support/cas.ts';
import { describe, it } from 'node:test';
import { LIMITS } from '../src/blocks/model.ts';
import { parseHref, parseImageSource } from '../src/blocks/url.ts';

const accepted = (raw: string): string => {
  const result = parseHref(raw);
  assert.ok(result.ok, `expected ${JSON.stringify(raw)} to be accepted, got ${result.ok ? '' : result.code}`);
  return result.url;
};
const rejected = (raw: string): string => {
  const result = parseHref(raw);
  assert.ok(!result.ok, `expected ${JSON.stringify(raw)} to be rejected, got ${result.ok ? result.url : ''}`);
  return result.code;
};

describe('parseHref – accepted forms', () => {
  it('keeps simple https, http, root-relative, fragment and mailto links', () => {
    for (const href of [
      'https://example.com',
      'https://example.com/',
      'http://example.com/a/b?c=d&e=f#g',
      'https://sub.example.co.uk:8443/path;x=1/%C5%A0?q=a+b&r=%20#frag/ment?x',
      'https://192.168.0.1/intranet',
      'https://xn--kola-z5a.sk/',
      '/',
      '/clanky/uvod',
      '/a/../b/./c?x=1#y',
      '/%2F%2Fevil.example',
      "/o'brien/(1)!*$,;=:@~",
      '#zaciatok',
      '#a/b?c',
      'mailto:info@skola.sk',
      'mailto:jan.novak+tag_1@mail.skola.sk',
    ]) {
      assert.equal(accepted(href), href);
    }
  });

  it('normalises scheme and host case and the port', () => {
    assert.equal(accepted('HTTPS://Example.COM/Path?Q=1#Frag'), 'https://example.com/Path?Q=1#Frag');
    assert.equal(accepted('HtTp://EXAMPLE.org:080/'), 'http://example.org:80/');
    assert.equal(accepted('MAILTO:Jan.Novak@Skola.SK'), 'mailto:Jan.Novak@skola.sk');
  });

  it('percent-encodes non-ASCII characters in path, query and fragment (after NFC)', () => {
    assert.equal(
      accepted('https://sk.wikipedia.org/wiki/Ľudovít_Štúr'),
      'https://sk.wikipedia.org/wiki/%C4%BDudov%C3%ADt_%C5%A0t%C3%BAr',
    );
    assert.equal(accepted('/hľadať?q=čaj#kapitola-é'), '/h%C4%BEada%C5%A5?q=%C4%8Daj#kapitola-%C3%A9');
    assert.equal(accepted('#e\u0301'), '#%C3%A9');
    assert.equal(accepted('/\u{1F600}'), '/%F0%9F%98%80');
  });

  it('is idempotent', () => {
    for (const href of ['HTTPS://Example.COM/Štúr', '/hľadať?q=čaj', 'MAILTO:A@B.SK']) {
      const once = accepted(href);
      assert.equal(accepted(once), once);
    }
  });
});

describe('parseHref – rejected bypass attempts', () => {
  it('rejects dangerous and unknown schemes in any letter case', () => {
    for (const href of [
      'javascript:alert(1)',
      'JAVASCRIPT:alert(1)',
      'JaVaScRiPt:alert(1)',
      'javascript://example.com/%0Aalert(1)',
      'data:text/html,<script>alert(1)</script>',
      'DATA:text/html;base64,PHNjcmlwdD4=',
      'vbscript:msgbox(1)',
      'VBScript:msgbox(1)',
      'file:///etc/passwd',
      'ftp://example.com/',
      'blob:https://example.com/x',
      'about:blank',
      'chrome://settings',
      'tel:+421900000000',
      'https+x://example.com',
      'c:\\windows',
      'localhost:8080',
    ]) {
      assert.equal(rejected(href), 'link.schemeNotAllowed', href);
    }
  });

  it('rejects whitespace and control characters anywhere', () => {
    for (const href of [
      ' javascript:alert(1)',
      'javascript :alert(1)',
      'java\tscript:alert(1)',
      'java\nscript:alert(1)',
      'java\rscript:alert(1)',
      'java\u0000script:alert(1)',
      '\u0001javascript:alert(1)',
      'javascript\u200B:alert(1)',
      '\u00A0https://example.com',
      'https://example.com ',
      'https://exa mple.com',
      'https://example.com/a b',
      'https://example.com/\u2028',
      'https://example.com/\u202Egnp.exe',
      'https://example.com/\uFEFF',
      '/a\u0085b',
      '#\u200E',
    ]) {
      assert.equal(rejected(href), 'link.invalid', JSON.stringify(href));
    }
  });

  it('rejects entity tricks, look-alikes, protocol-relative and backslash forms', () => {
    for (const href of [
      '&#106;avascript:alert(1)',
      '&#x6A;avascript:alert(1)',
      'javascript&colon;alert(1)',
      'javascript&#58;alert(1)',
      '%6Aavascript:alert(1)',
      '\uFF4A\uFF41\uFF56\uFF41\uFF53\uFF43\uFF52\uFF49\uFF50\uFF54\uFF1Aalert(1)',
      '//evil.example',
      '///evil.example',
      '/\\evil.example',
      '\\\\evil.example',
      '\\/evil.example',
      'https:evil.example',
      'https:/evil.example',
      'https:\\\\evil.example',
      'https:/\\evil.example',
      'https://evil.example\\@good.example',
      'relative/path',
      'page.html',
      '?q=1',
      '',
      '#',
      ':',
      ':alert(1)',
    ]) {
      assert.equal(rejected(href), 'link.invalid', href);
    }
  });

  it('rejects credentials, odd hosts and ports', () => {
    for (const href of [
      'https://user:pass@example.com/',
      'https://good.example@evil.example/',
      'https://@example.com',
      'https://',
      'https:///path',
      'https://[::1]/',
      'https://exam_ple.com/',
      'https://-example.com/',
      'https://example-.com/',
      'https://example..com/',
      'https://example.com./',
      `https://${'a'.repeat(64)}.com/`,
      `https://${'a.'.repeat(127)}a/`,
      'https://škola.sk/',
      'https://example.com:/',
      'https://example.com:0/',
      'https://example.com:65536/',
      'https://example.com:99999/',
      'https://example.com:80:80/',
      'https://example.com:8a/',
    ]) {
      assert.equal(rejected(href), 'link.invalid', href);
    }
  });

  it('rejects characters that must be encoded and broken percent escapes', () => {
    for (const href of [
      'https://example.com/"onmouseover="alert(1)',
      'https://example.com/<script>',
      'https://example.com/a>b',
      'https://example.com/a`b',
      'https://example.com/a^b',
      'https://example.com/a|b',
      'https://example.com/{a}',
      'https://example.com/?a[]=1',
      'https://example.com/a\\b',
      'https://example.com/#a#b',
      '/a%zz',
      '/a%2',
      '/a%',
      '#%G0',
    ]) {
      assert.equal(rejected(href), 'link.invalid', href);
    }
  });

  it('accepts only a single plain mailto address', () => {
    for (const href of [
      'mailto:',
      'mailto:@skola.sk',
      'mailto:info@',
      'mailto:info',
      'mailto:a@b@c.sk',
      'mailto:.info@skola.sk',
      'mailto:info.@skola.sk',
      'mailto:in..fo@skola.sk',
      'mailto:info@skola.sk?subject=x',
      'mailto:info@skola.sk,iny@skola.sk',
      'mailto:"x"@skola.sk',
      'mailto:%69nfo@skola.sk',
      `mailto:${'a'.repeat(65)}@skola.sk`,
      'mailto:javascript:alert(1)',
      'mailto://skola.sk',
    ]) {
      assert.equal(rejected(href), 'link.invalid', href);
    }
  });

  it('rejects malformed UTF-16', () => {
    assert.equal(rejected('/a\uD800'), 'link.invalid');
    assert.equal(rejected('#\uDC00'), 'link.invalid');
  });

  it('rejects hidden tag characters and long combining-mark runs before NFC', () => {
    assert.equal(rejected('https://example.com/\u{E0041}\u{E0049}'), 'link.invalid');
    assert.equal(rejected('/\u{E0000}'), 'link.invalid');
    assert.equal(rejected(`/x${'\u0301'.repeat(31)}`), 'link.invalid');
    assert.equal(accepted(`/x${'\u0316'.repeat(30)}`).length, 2 + 30 * 6); // "/x" + 30 × "%CC%96"
  });

  it('enforces the length limit before and after encoding', () => {
    const base = 'https://example.com/';
    assert.equal(accepted(base + 'a'.repeat(LIMITS.urlLength - base.length)).length, LIMITS.urlLength);
    assert.equal(rejected(base + 'a'.repeat(LIMITS.urlLength - base.length + 1)), 'link.tooLong');
    assert.equal(rejected(base + 'š'.repeat(400)), 'link.tooLong'); // 400 × "%C5%A1" = 2400 characters
  });

  it('stays linear on hostile input (growth ratio, no absolute limit – audit S9)', () => {
    const vzory = [(n: number) => `https://${'a-'.repeat(n)}`, (n: number) => `/${'%'.repeat(n)}`, (n: number) => `${'a'.repeat(n)}:`, (n: number) => `mailto:${'a.'.repeat(n)}@x`];
    for (const [index, vzor] of vzory.entries()) {
      const pomer = pomerRastu(vzor, parseHref, 500);
      assert.ok(pomer < LINEARNE, `vzor ${index}: pomer ${pomer.toFixed(2)}`);
    }
  });
});

describe('parseImageSource', () => {
  it('accepts https and root-relative sources only', () => {
    assert.deepEqual(parseImageSource('https://cdn.example.com/a.jpg'), { ok: true, url: 'https://cdn.example.com/a.jpg' });
    assert.deepEqual(parseImageSource('/subory/obrázok.jpg'), { ok: true, url: '/subory/obr%C3%A1zok.jpg' });
  });

  it('rejects http, mailto, fragments, data and protocol-relative sources', () => {
    assert.deepEqual(parseImageSource('http://cdn.example.com/a.jpg'), { ok: false, code: 'link.schemeNotAllowed' });
    assert.deepEqual(parseImageSource('mailto:a@b.sk'), { ok: false, code: 'link.schemeNotAllowed' });
    assert.deepEqual(parseImageSource('data:image/png;base64,AAAA'), { ok: false, code: 'link.schemeNotAllowed' });
    assert.deepEqual(parseImageSource('#x'), { ok: false, code: 'link.invalid' });
    assert.deepEqual(parseImageSource('//cdn.example.com/a.jpg'), { ok: false, code: 'link.invalid' });
    assert.deepEqual(parseImageSource('"><script>'), { ok: false, code: 'link.invalid' });
  });
});
