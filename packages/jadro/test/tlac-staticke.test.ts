// Pravidlá statických stránok presunuté zo scripts/check-site.mjs (ADR-0016, body 7 a 10) a robots.txt (ADR-0017):
// každé pravidlo má prípad „prejde“ a „zlyhá“; dnešné site/ prejde celé (správanie sa nezhoršilo).
// Static-site rules moved from check-site.mjs and robots.txt: every rule passes and fails; today's site/ passes.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { LINEARNE, pomerRastu } from './support/cas.ts';
import {
  ROBOTS_TXT, checkAssetName, checkCsp, checkHeadersFile, checkPlaceholders, checkSecurityTxt, checkStaticCss, checkStaticHtml, forbiddenCspSource,
  hasHreflang, parseDocument, parseHeadersFile, renderPage, structureSignature,
} from '../src/index.ts';

const site = fileURLToPath(new URL('../../../site/', import.meta.url));
const CSP = "default-src 'none'; img-src 'self'; style-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'; upgrade-insecure-requests";
const WORKER: readonly (readonly [string, string])[] = [
  ['Content-Security-Policy', CSP],
  ['Strict-Transport-Security', 'max-age=63072000; includeSubDomains'],
  ['X-Content-Type-Options', 'nosniff'],
  ['X-Frame-Options', 'DENY'],
  ['Referrer-Policy', 'no-referrer'],
  ['Permissions-Policy', 'camera=(), geolocation=(), microphone=(), payment=(), usb=()'],
  ['Cross-Origin-Opener-Policy', 'same-origin'],
  ['Cross-Origin-Resource-Policy', 'same-origin'],
];
const TXT = 'text/plain; charset=utf-8';
const headersFile = (extra = '', worker = WORKER): string =>
  `# komentár\n/*\n${worker.map(([name, value]) => `  ${name}: ${value}`).join('\n')}\n\n/.well-known/security.txt\n  ! Content-Type\n  Content-Type: ${TXT}\n${extra}`;

describe('_headers', () => {
  it('passes when the /* rule equals the Worker set', () => {
    assert.deepEqual(checkHeadersFile(headersFile(), WORKER, TXT), []);
    assert.equal(parseHeadersFile(headersFile()).rules.length, 2);
  });

  it('reports unreadable lines, duplicates and removals', () => {
    assert.ok(checkHeadersFile(`  X: y\n${headersFile()}`, WORKER, TXT).some((e) => e.includes('hlavička bez pravidla')));
    assert.ok(checkHeadersFile(headersFile('/x\n  nezmysel\n'), WORKER, TXT).some((e) => e.includes('nezrozumiteľný riadok')));
    // Hodnota bez okrajových medzier; zalomenie riadka vnútri hodnoty je chyba (ako predtým s `\s*(.*?)\s*$`).
    // Value without surrounding spaces; a line break inside the value is an error (as with the old regex).
    const hodnoty = parseHeadersFile('/x\n  A :  b c \t\n  B:\n  C:\u2028 d\n');
    assert.deepEqual([...(hodnoty.rules[0]?.set ?? new Map())], [['a', 'b c'], ['b', ''], ['c', 'd']]);
    assert.deepEqual(hodnoty.errors, []);
    assert.ok(parseHeadersFile('/x\n  A: b\rc\n').errors.some((e) => e.includes('nezrozumiteľný riadok')));
    assert.ok(parseHeadersFile('/x\n  A: b\u2029c\n').errors.some((e) => e.includes('nezrozumiteľný riadok')));
    // Lineárny čas aj pri dlhých medzerách za dvojbodkou (CodeQL: polynomiálny regex). / Linear on long runs of spaces.
    assert.ok(pomerRastu((n) => `/x\n  -:a${' '.repeat(n)}\rx\n`, (t) => parseHeadersFile(t), 2_000) < LINEARNE);
    assert.ok(checkHeadersFile(headersFile('/x\n  A: 1\n  a: 2\n'), WORKER, TXT).some((e) => e.includes('nastavuje a dvakrát')));
    assert.ok(checkHeadersFile(headersFile('/x\n  ! X-Frame-Options\n'), WORKER, TXT).some((e) => e.includes('odstraňuje hlavičku x-frame-options')));
    assert.ok(checkHeadersFile(headersFile('/x\n  Content-Type: text/html\n'), WORKER, TXT).some((e) => e.includes('mení Content-Type')));
    assert.ok(checkHeadersFile(headersFile('/x\n  X-Frame-Options: SAMEORIGIN\n'), WORKER, TXT).some((e) => e.includes('smie nastaviť len pravidlo /*')));
    assert.ok(checkHeadersFile(headersFile('/*\n  A: b\n'), WORKER, TXT).some((e) => e.includes('práve jedno pravidlo /*')));
    assert.ok(checkHeadersFile(headersFile().replace(`  Content-Type: ${TXT}\n`, ''), WORKER, TXT).some((e) => e.includes('chýba Content-Type')));
    assert.ok(checkHeadersFile(headersFile(), WORKER, 'text/plain').some((e) => e.includes('Content-Type pre security.txt')));
  });

  // K3-N7: presné dvojice vzor + hlavička + hodnota; všetko ostatné je chyba. / Exact pattern, header and value only.
  it('allows nothing but the immutable cache of /assets/* and the type of security.txt next to the /* rule', () => {
    const chyby = (pravidlo: string): string[] => checkHeadersFile(headersFile(pravidlo), WORKER, TXT);
    assert.deepEqual(chyby('/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n'), []);
    for (const hlavicka of ['Refresh: 0; url=https://evil.example/', 'Set-Cookie: a=b', 'Access-Control-Allow-Origin: *', 'Link: </x.css>; rel=preload', 'Location: https://evil.example/', 'Content-Security-Policy-Report-Only: x', 'Cache-Control: no-store']) {
      const meno = hlavicka.slice(0, hlavicka.indexOf(':')).toLowerCase();
      assert.ok(chyby(`/index.html\n  ${hlavicka}\n`).some((e) => e.includes(`/index.html nesmie nastaviť ${meno}`)), hlavicka);
    }
    for (const hlavicka of ['Refresh: 0', 'Set-Cookie: a=b', 'Access-Control-Allow-Origin: *']) {
      assert.ok(chyby(`/assets/*\n  ${hlavicka}\n`).some((e) => e.includes('/assets/* nesmie nastaviť')), hlavicka);
    }
    assert.ok(chyby('/assets/*\n  Cache-Control: no-store\n').some((e) => e.includes('má nastaviť cache-control')));
    // Vzor musí sedieť na znak, aj bez hlavičiek; dve pravidlá s jedným vzorom by Cloudflare spojil.
    for (const vzor of ['/', '/*/', '/assets/', '/Assets/*', '/assets/*.css', 'https://prometeum.app/*', '/.well-known/*', 'Refresh: 0']) {
      assert.ok(chyby(`${vzor}\n`).some((e) => e.includes(`nepovolené alebo opakované pravidlo ${vzor}`)), vzor);
    }
    const dvakrat = '/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n';
    assert.ok(chyby(`${dvakrat}${dvakrat}`).some((e) => e.includes('opakované pravidlo /assets/*')));
    // Odsadenú adresu číta Cloudflare ako nové pravidlo, my ako hlavičku – neprejde ani tak. / An indented URL rule.
    assert.ok(chyby('/assets/*\n  https://prometeum.app/x\n').some((e) => e.includes('nesmie nastaviť https')));
    assert.ok(chyby('/assets/*\n  /x\n').some((e) => e.includes('nezrozumiteľný riadok')));
  });

  it('requires the very same set as the Worker (headers.ts is the source of truth)', () => {
    const changed = WORKER.map(([name, value]): [string, string] => [name, name === 'X-Frame-Options' ? 'SAMEORIGIN' : value]);
    assert.ok(checkHeadersFile(headersFile(), changed, TXT).some((e) => e.includes('líšia v hlavičke x-frame-options')));
    assert.ok(checkHeadersFile(headersFile(), WORKER.slice(1), TXT).some((e) => e.includes('_headers nastavuje content-security-policy, Worker nie')));
    assert.ok(checkHeadersFile(headersFile(), [...WORKER, ['x-frame-options', 'DENY']], TXT).some((e) => e.includes('dvakrát')));
  });

  it('checks the values of the security headers', () => {
    const set = (name: string, value: string): string[] => {
      const worker = WORKER.map(([n, v]): [string, string] => [n, n === name ? value : v]);
      return checkHeadersFile(headersFile('', worker), worker, TXT);
    };
    assert.ok(set('Strict-Transport-Security', 'max-age=60').some((e) => e.includes('HSTS')));
    assert.ok(set('X-Content-Type-Options', 'x').some((e) => e.includes('x-content-type-options')));
    assert.ok(set('Referrer-Policy', 'unsafe-url').some((e) => e.includes('referrer-policy')));
    assert.ok(set('Permissions-Policy', 'camera=*').some((e) => e.includes('nevypína camera')));
  });
});

describe('CSP', () => {
  it('passes the platform policy', () => {
    assert.deepEqual(checkCsp(CSP), []);
  });

  it('rejects explicitly banned sources, even inside allowed directives', () => {
    for (const value of ["'strict-dynamic'", "'unsafe-inline'", "'UNSAFE-EVAL'", "'unsafe-hashes'", "'wasm-unsafe-eval'", 'data:', 'blob:', '*', 'https:', 'cdn.example.org', 'localhost', "'self'*"]) {
      assert.ok(forbiddenCspSource(value), value);
      assert.ok(checkCsp(`default-src 'none'; img-src 'self' ${value}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`).some((e) => e.includes('zakázanú hodnotu')), value);
    }
    for (const value of ["'none'", "'self'", "'script'"]) assert.ok(!forbiddenCspSource(value), value);
  });

  it('uses an allowlist of directives and values', () => {
    const base = "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
    assert.ok(checkCsp(`${base}; script-src 'self'`).some((e) => e.includes('nepovolená direktíva script-src')));
    assert.ok(checkCsp(`${base}; img-src 'nonce-x'`).some((e) => e.includes('nepovolenú hodnotu')));
    assert.ok(checkCsp(`${base}; upgrade-insecure-requests 'self'`).some((e) => e.includes('nemá mať hodnotu')));
    assert.ok(checkCsp(`${base}; img-src`).some((e) => e.includes('img-src nemá hodnotu')));
    assert.ok(checkCsp(`${base}; default-src 'none'`).some((e) => e.includes('dvakrát')));
    assert.ok(checkCsp("img-src 'self'").some((e) => e.includes('chýba default-src')));
  });
});

describe('security.txt', () => {
  const now = Date.parse('2026-12-04T00:00:00Z');
  const text = 'Contact: mailto:security@prometeum.app\nExpires: 2027-06-01T00:00:00.000Z\n';
  it('accepts a valid file and rejects the rest', () => {
    assert.deepEqual(checkSecurityTxt(text, now), []);
    assert.ok(checkSecurityTxt(`${text}Č`, now).some((e) => e.includes('mimo ASCII')));
    assert.ok(checkSecurityTxt(text.replace('Contact: mailto:', 'Contact: ftp:'), now).some((e) => e.includes('Contact')));
    assert.ok(checkSecurityTxt('Contact: https://x.sk\n', now).some((e) => e.includes('chýba Expires')));
    assert.ok(checkSecurityTxt(text.replace('2027-06-01T00:00:00.000Z', 'zajtra'), now).some((e) => e.includes('platný dátum')));
    assert.ok(checkSecurityTxt(text.replace('2027-06-01', '2026-12-20'), now).some((e) => e.includes('obnov Expires')));
    assert.ok(checkSecurityTxt(text.replace('2027-06-01', '2028-06-01'), now).some((e) => e.includes('rok dopredu')));
  });
});

describe('static HTML', () => {
  const page = (body: string, head = ''): string => `<!doctype html>\n<html lang="sk">\n<head><title>Titulok</title>${head}</head>\n<body>${body}</body>\n</html>\n`;
  const errors = (html: string): string[] => checkStaticHtml('x.html', html);

  it('accepts a plain page', () => {
    assert.deepEqual(errors(page('<p><a href="https://example.org/">x</a> <a href="mailto:a@b.sk">y</a> <a href="/cs/">z</a></p>')), []);
  });

  it('rejects scripts, handlers, styles, forbidden elements and javascript: in every spelling', () => {
    const cases: [string, string][] = [
      ['<script>x</script>', 'obsahuje <script>'],
      ['<SCRIPT >x</SCRIPT>', 'obsahuje <script>'],
      ['<p onclick="x">', 'obsluhu udalosti'],
      ['<p ONLOAD=x>', 'obsluhu udalosti'],
      ['<p style="color:red">', 'vložené štýly'],
      ['<style>p{}</style>', 'vložené štýly'],
      ['<iframe src="/x"></iframe>', 'zakázaný prvok'],
      ['<meta http-equiv="refresh" content="0">', 'zakázaný prvok'],
      ['<base href="/">', 'zakázaný prvok'],
      ['<svg></svg>', 'zakázaný prvok'],
      ['<textarea></textarea>', 'zakázaný prvok'],
      ['<iframe srcdoc="x"></iframe>', 'srcdoc alebo javascript:'],
      ['<a href="java&#115;cript:x">x</a>', 'srcdoc alebo javascript:'],
      ['<a href=" java\tscript:x">x</a>', 'srcdoc alebo javascript:'],
      ['<img src="https://evil.example/x.png">', 'cudzí zdroj'],
      ['<img src=//evil.example/x.png>', 'cudzí zdroj'],
      ['<img srcset="/a.png 1x, https://evil.example/b.png 2x">', 'cudzí zdroj'],
      ['<link rel="stylesheet" href="https://cdn.example/x.css">', 'cudzí zdroj'],
      ['<a href="http://example.org/">x</a>', 'cudzí zdroj'],
      ['<a href="/\\evil.example/">x</a>', 'cudzí zdroj'],
      ['{{ x }}', 'zástupný text'],
      ['<a href="&bogus;">x</a>', 'sa nedá prečítať'],
      // Strážca N1: číselné odkazy s mnohými číslicami, noscript a ping/cite/longdesc. / Finding N1.
      ['<a href="&#0000000106;avascript:alert(1)">x</a>', 'srcdoc alebo javascript:'],
      ['<a href="javascript&#x00000003A;alert(1)">x</a>', 'srcdoc alebo javascript:'],
      ['<img src="&#0000000047;&#0000000047;e.x/a.png" alt="" width="1" height="1">', 'cudzí zdroj'],
      ['<img src="&#x0000000002F;&#x0000000002F;e.x/a.png" alt="" width="1" height="1">', 'cudzí zdroj'],
      ['<noscript><p title="</noscript><img src=x onerror=alert(1)>"></p></noscript>', 'zakázaný prvok'],
      ['<a href="/" ping="https://e.x/">x</a>', 'cudzí zdroj'],
      ['<a href="/" ping="/a https://e.x/">x</a>', 'cudzí zdroj'],
      ['<blockquote cite="https://e.x/"></blockquote>', 'cudzí zdroj'],
      ['<img src="/a.png" longdesc="//e.x/" alt="" width="1" height="1">', 'cudzí zdroj'],
    ];
    for (const [body, message] of cases) assert.ok(errors(page(body)).some((e) => e.includes(message)), `${body} → ${message}: ${JSON.stringify(errors(page(body)))}`);
  });

  it('reports every bracketed placeholder once, even unpaired or in an attribute', () => {
    assert.deepEqual(checkPlaceholders('x.html', page('<p>Text (v zátvorke)</p>')), []);
    const chyby = checkPlaceholders('x.html', page('<a href="mailto:[E-MAIL]">[E-MAIL]</a> [PREVÁDZKOVATEĽ]'));
    assert.deepEqual(chyby.map((e) => /\[[^\]]+\]/.exec(e)?.[0]), ['[E-MAIL]', '[PREVÁDZKOVATEĽ]']);
    assert.ok(checkPlaceholders('x.html', 'a [bez konca\nb').some((e) => e.includes('[bez konca')));
    assert.equal(checkPlaceholders('x.html', 'a ] b').length, 1);
    // Entity, iné zátvorky a meno údaja bez zátvoriek (Strážca P-8). / References, other brackets, bare item names.
    for (const text of [
      '&#91;LEHOTA&#93;', '&#x5b;LEHOTA&#X5D;', '&#0091LEHOTA&#93', '&lsqb;LEHOTA&rsqb;', '&lbrack;x&rbrack;', '&lcub;x&rcub;', '［LEHOTA］', '{LEHOTA}', '｛x｝', '⟦x⟧', '【x】',
      'do LEHOTA od', '<dd>PREVÁDZKOVATEĽ</dd>', '<dd>PREVÁDZKOVATEĽ</dd>'.normalize('NFD'), '&#76;EHOTA',
    ]) assert.equal(checkPlaceholders('x.html', page(`<p>${text}</p>`)).length, 1, text);
    assert.deepEqual(checkPlaceholders('x.html', page('<p>„Citát“ ‚x‘ (čl.&nbsp;6), Lehota a prevádzkovateľ &#40;x&#41; &#99999999;</p>')), []);
    for (const znak of ['[', '&#', '&#9', '&lsqb', '[a']) {
      assert.ok(pomerRastu((n) => znak.repeat(n), (t) => checkPlaceholders('x.html', t), 20_000) < LINEARNE, znak);
    }
  });

  it('requires a known lang and a non-empty title', () => {
    assert.ok(errors(page('').replace(' lang="sk"', '')).some((e) => e.includes('atribút lang')));
    assert.ok(errors(page('').replace(' lang="sk"', ' lang="de"')).some((e) => e.includes('atribút lang')));
    assert.ok(errors(page('').replace('<title>Titulok</title>', '<title> </title>')).some((e) => e.includes('chýba <title>')));
    assert.ok(errors(page('').replace('<title>Titulok</title>', '')).some((e) => e.includes('chýba <title>')));
  });

  it('computes the body structure and finds hreflang alternates', () => {
    assert.equal(structureSignature(page('<p><a href="/">x</a></p>', '<link rel="icon" href="/favicon.svg">')), 'body p a');
    assert.equal(structureSignature('<p'), '');
    const head = '<link rel="alternate" hreflang="cs" href="https://prometeum.app/cs/"><a hreflang="en" href="/en/">';
    assert.ok(hasHreflang(page('', head), 'cs'));
    assert.ok(!hasHreflang(page('', head), 'en'), 'only <link rel="alternate"> counts');
    assert.ok(!hasHreflang('<p', 'cs'));
  });
});

describe('site/assets/ – hashed names and static CSS (ADR-0016, bod 9)', () => {
  const sha = (text: string): string => createHash('sha256').update(text).digest('hex');
  const known = new Set(['/assets/literata.0123456789abcdef.woff2', '/assets/ikona-kniha.fedcba9876543210.svg']);

  it('accepts flat names whose hash is the start of the content SHA-256', () => {
    assert.equal(checkAssetName(`portal.${sha('x').slice(0, 16)}.css`, sha('x')), null);
    assert.match(checkAssetName(`portal.${sha('y').slice(0, 16)}.css`, sha('x')) ?? '', /hash v mene nesedí/);
    for (const name of ['pripravujeme.css', 'Portal.0123456789abcdef.css', 'portal.0123456789ABCDEF.css', 'portal.0123456789abcde.css', 'a--b.0123456789abcdef.css', '.0123456789abcdef.css']) {
      assert.match(checkAssetName(name, sha('x')) ?? '', /nemá tvar/, name);
    }
  });

  it('lets static CSS load only existing hashed assets', () => {
    const ok = `/* !important url(x) @import */ @font-face { src: url("/assets/literata.0123456789abcdef.woff2") format("woff2"); }
.i { --ikona: url('/assets/ikona-kniha.fedcba9876543210.svg'); scroll-behavior: smooth; content: "\\a0→ url(x)"; }
@layer a { @container (min-width: 1px) { b { c: d } } }`;
    assert.deepEqual(checkStaticCss('a.css', ok, known), []);
    const bad: [string, RegExp][] = [
      ['a { b: url(/assets/nic.0123456789abcdef.svg) }', /url\(\) smie viesť/],
      ['a { b: url("https://cdn.example/x.woff2") }', /url\(\) smie viesť/],
      ['a { b: url(/assets/literata.woff2) }', /url\(\) smie viesť/],
      ['a { b: url(data:image/png;base64,AAAA) }', /url\(\) smie viesť/],
      ['a { b: url(', /url\(\) smie viesť/],
      ['@import "x.css";', /@import/],
      ['a { b: u\\72l(x) }', /escape/],
      ['a { b: image-set("x.png" 1x) }', /image-set/],
      ['a { behavior: url(x.htc) }', /behavior/],
      ['a { b: expression(alert(1)) }', /expression/],
      ['a { content: "</style>" }', /„<\/“/],
      ['a { b: c } /* bez konca', /neukončený komentár/],
      ['a { content: "bez konca }', /neukončený reťazec/],
    ];
    for (const [css, pattern] of bad) assert.ok(checkStaticCss('a.css', css, known).some((e) => pattern.test(e)), css);
  });

  it('every file of today’s site/assets/ has a correct hash and every stylesheet passes', async () => {
    const dir = join(site, 'assets');
    const names = await readdir(dir);
    const assets = new Set(names.map((name) => `/assets/${name}`));
    assert.ok(names.length > 30 && !names.includes('pripravujeme.css'));
    for (const name of names) {
      const bytes = await readFile(join(dir, name));
      assert.equal(checkAssetName(name, createHash('sha256').update(bytes).digest('hex')), null, name);
      if (name.endsWith('.css')) assert.deepEqual(checkStaticCss(name, bytes.toString('utf8'), assets), [], name);
    }
    for (const file of ['index.html', '404.html', 'nedostupne.html']) assert.deepEqual(checkStaticHtml(file, await readFile(join(site, file), 'utf8'), assets), [], file);
    assert.ok(checkStaticHtml('x.html', '<html lang="sk"><title>x</title><link rel="stylesheet" href="/assets/pripravujeme.css">', assets).some((e) => /neexistujúci súbor/.test(e)));
  });

  it('the Worker pages (renderPage: coming soon, generic 404) link only existing hashed assets (audit V3)', async () => {
    const dir = join(site, 'assets');
    const names = await readdir(dir);
    const assets = new Set(names.map((name) => `/assets/${name}`));
    const parsed = parseDocument({ schema: 1, language: 'sk', blocks: [{ id: 'a', type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] });
    assert.ok(parsed.ok);
    const html = renderPage({ content: parsed.document, title: 'x', heading: 'x', domain: 'prometeum.app', noindex: true });
    assert.deepEqual(checkStaticHtml('renderPage', html, assets), []);
    const links = [...html.matchAll(/href="(\/assets\/[^"]+)"/g)].map((match) => match[1] ?? '');
    assert.ok(links.length > 0);
    for (const link of links) {
      const name = link.slice('/assets/'.length);
      assert.equal(checkAssetName(name, createHash('sha256').update(await readFile(join(dir, name))).digest('hex')), null, link);
    }
  });
});

describe('today’s site/ and robots.txt', () => {
  async function list(dir: string): Promise<string[]> {
    const out: string[] = [];
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) out.push(...(await list(full)));
      else out.push(full);
    }
    return out;
  }

  it('every HTML page of site/ passes (behaviour did not get worse)', async () => {
    for (const file of (await list(site)).filter((f) => f.endsWith('.html'))) {
      assert.deepEqual(checkStaticHtml(relative(site, file), await readFile(file, 'utf8')), [], file);
    }
  });

  it('site/robots.txt is the core constant (ADR-0017) – ASCII and with the AI training refusal', async () => {
    assert.equal(await readFile(join(site, 'robots.txt'), 'utf8'), ROBOTS_TXT);
    assert.match(ROBOTS_TXT, /^Content-Signal: search=yes, ai-input=yes, ai-train=no$/m);
    assert.match(ROBOTS_TXT, /User-agent: GPTBot\nUser-agent: Meta-ExternalAgent\nDisallow: \/\n$/);
    assert.doesNotMatch(ROBOTS_TXT, /[^\x0a\x20-\x7e]/);
  });
});
