// Pravidlá statických stránok presunuté zo scripts/check-site.mjs (ADR-0016, body 7 a 10) a robots.txt (ADR-0017):
// každé pravidlo má prípad „prejde“ a „zlyhá“; dnešné site/ prejde celé (správanie sa nezhoršilo).
// Static-site rules moved from check-site.mjs and robots.txt: every rule passes and fails; today's site/ passes.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  ROBOTS_TXT, checkCsp, checkHeadersFile, checkSecurityTxt, checkStaticHtml, forbiddenCspSource, hasHreflang, parseHeadersFile,
  structureSignature,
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
    assert.ok(checkHeadersFile(headersFile('/x\n  A: 1\n  a: 2\n'), WORKER, TXT).some((e) => e.includes('nastavuje a dvakrát')));
    assert.ok(checkHeadersFile(headersFile('/x\n  ! X-Frame-Options\n'), WORKER, TXT).some((e) => e.includes('odstraňuje hlavičku x-frame-options')));
    assert.ok(checkHeadersFile(headersFile('/x\n  Content-Type: text/html\n'), WORKER, TXT).some((e) => e.includes('mení Content-Type')));
    assert.ok(checkHeadersFile(headersFile('/x\n  X-Frame-Options: SAMEORIGIN\n'), WORKER, TXT).some((e) => e.includes('smie nastaviť len pravidlo /*')));
    assert.ok(checkHeadersFile(headersFile('/*\n  A: b\n'), WORKER, TXT).some((e) => e.includes('práve jedno pravidlo /*')));
    assert.ok(checkHeadersFile(headersFile().replace(`  Content-Type: ${TXT}\n`, ''), WORKER, TXT).some((e) => e.includes('chýba Content-Type')));
    assert.ok(checkHeadersFile(headersFile(), WORKER, 'text/plain').some((e) => e.includes('Content-Type pre security.txt')));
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
    for (const value of ["'strict-dynamic'", "'unsafe-inline'", "'UNSAFE-EVAL'", "'unsafe-hashes'", 'data:', 'blob:', '*', 'https:', 'cdn.example.org', 'localhost', "'self'*"]) {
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
    ];
    for (const [body, message] of cases) assert.ok(errors(page(body)).some((e) => e.includes(message)), `${body} → ${message}: ${JSON.stringify(errors(page(body)))}`);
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
