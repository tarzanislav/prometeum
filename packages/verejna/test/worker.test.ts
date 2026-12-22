// Integračné testy skutočného Workera prometeum-verejna v lokálnom workerd cez Wrangler (createTestHarness,
// ADR-0013): jeho produkčný packages/verejna/wrangler.jsonc, statické súbory zo site/, _headers a run_worker_first.
// Hostiteľa určuje absolútna adresa požiadavky. Harness podáva Workeru adresu ako http:// – smerovanie od schémy
// nezávisí. Nič sa nesťahuje zo siete (CLOUDFLARE_CF_FETCH_ENABLED=false) a nič sa nenasadzuje.
// V produkcii podáva prometeum.app statický Worker z koreňového wrangler.jsonc; tu sa brána overuje cez kód
// Workera (rovnaké súbory a hlavičky), statickú bránu kontroluje scripts/check-site.mjs.
// Integration tests of the prometeum-verejna Worker in local workerd with its production config.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createTestHarness } from 'wrangler';
import { ASSETS } from '../../dizajn/src/assets.ts';
import { SECURITY_HEADERS } from '../src/headers.ts';

// Spoločné CSS s hashom v mene (ADR-0016, bod 9) – bez neho by sa test viazal na starý súbor. / The hashed shared CSS.
const CSS = ASSETS.css[0] ?? '';

// Bez sťahovania objektu Request.cf z internetu (súkromie, rýchlosť, CI bez siete). / No network fetch of Request.cf.
process.env['CLOUDFLARE_CF_FETCH_ENABLED'] = 'false';
process.env['WRANGLER_SEND_METRICS'] = 'false';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const server = createTestHarness({ root, workers: [{ configPath: './packages/verejna/wrangler.jsonc' }, { configPath: './packages/citac/wrangler.jsonc' }] });

before(async () => {
  await server.listen();
});

after(async () => {
  await server.close();
});

interface Result {
  readonly status: number;
  readonly headers: Headers;
  readonly body: string;
}

async function get(url: string, init: { method?: string; headers?: Record<string, string> } = {}): Promise<Result> {
  const response = await server.fetch(url, { ...init, redirect: 'manual' });
  return { status: response.status, headers: response.headers as unknown as Headers, body: await response.text() };
}

function assertSecurityHeaders(result: Result, label: string): void {
  for (const [name, value] of SECURITY_HEADERS) assert.equal(result.headers.get(name), value, `${label}: ${name}`);
}

describe('public Worker (workerd)', () => {
  it('serves the gateway (coming-soon page) on prometeum.app through the Worker code', async () => {
    const home = await get('https://prometeum.app/');
    assert.equal(home.status, 200);
    assert.match(home.headers.get('Content-Type') ?? '', /^text\/html/);
    assert.match(home.body, /<html lang="sk">/);
    assert.equal(home.body, await readFile(new URL('../../../site/index.html', import.meta.url), 'utf8'));
    const czech = await get('https://prometeum.app/cs/');
    assert.match(czech.body, /<html lang="cs">/);
    const missing = await get('https://prometeum.app/neexistuje');
    assert.equal(missing.status, 404);
    assert.match(missing.body, /<h1>404<\/h1>/);
  });

  it('serves security.txt as text/plain; charset=utf-8 on prometeum.app', async () => {
    const result = await get('https://prometeum.app/.well-known/security.txt');
    assert.equal(result.status, 200);
    assert.equal(result.headers.get('Content-Type'), 'text/plain; charset=utf-8');
    assert.match(result.body, /^Contact: /m);
    assert.match(result.body, /^Canonical: https:\/\/prometeum\.app\/\.well-known\/security\.txt$/m);
  });

  it('redirects www and subdomain security.txt permanently to https://prometeum.app', async () => {
    const www = await get('https://www.prometeum.app/cs/?a=1');
    assert.equal(www.status, 301);
    assert.equal(www.headers.get('Location'), 'https://prometeum.app/cs/?a=1');
    const security = await get('https://kniznica.prometeum.app/.well-known/security.txt');
    assert.equal(security.status, 301);
    assert.equal(security.headers.get('Location'), 'https://prometeum.app/.well-known/security.txt');
  });

  it('redirects a portal host with a port or a trailing dot to its canonical address', async () => {
    for (const host of ['kniznica.prometeum.app:8443', 'kniznica.prometeum.app.']) {
      const result = await get(`https://${host}/cs/?a=1`);
      assert.equal(result.status, 301, host);
      assert.equal(result.headers.get('Location'), 'https://kniznica.prometeum.app/cs/?a=1', host);
      assertSecurityHeaders(result, host);
    }
    assert.equal((await get('https://neznamy.prometeum.app:8443/')).status, 404);
  });

  it('serves the kniznica coming-soon page in the language of the path, without Vary', async () => {
    const cases = [
      ['/', 'sk', 'Knižnica – pripravujeme'],
      ['/cs/', 'cs', 'Knihovna – připravujeme'],
      ['/en/', 'en', 'Library – coming soon'],
    ] as const;
    for (const [path, language, title] of cases) {
      const result = await get(`https://kniznica.prometeum.app${path}`, { headers: { 'Accept-Language': 'de' } });
      assert.equal(result.status, 200, path);
      assert.equal(result.headers.get('Content-Type'), 'text/html; charset=utf-8');
      assert.equal(result.headers.get('Content-Language'), language);
      assert.equal(result.headers.get('Vary'), null);
      assert.match(result.body, new RegExp(`<html lang="${language}">`));
      assert.ok(result.body.includes(`<title>${title}</title>`), title);
      assert.doesNotMatch(result.body, /<script|\sstyle=|<style/i);
    }
    const prefix = await get('https://kniznica.prometeum.app/sk/');
    assert.equal(prefix.status, 301);
    assert.equal(prefix.headers.get('Location'), '/');
  });

  it('serves robots.txt from the core on portal hosts and the same text statically on the gateway', async () => {
    const portal = await get('https://kniznica.prometeum.app/robots.txt');
    assert.equal(portal.status, 200);
    assert.equal(portal.body, await readFile(new URL('../../../site/robots.txt', import.meta.url), 'utf8'));
    assert.equal((await get('https://prometeum.app/robots.txt')).body, portal.body);
  });

  it('T18: /assets/* and /favicon.svg are served without the Worker (run_worker_first exclusions)', async () => {
    // Pre cudzieho hostiteľa by Worker vrátil 421 – statické súbory idú mimo neho. / The Worker would answer 421.
    assert.equal((await get('https://example.org/')).status, 421);
    const css = await get(`https://example.org${CSS}`);
    assert.equal(css.status, 200);
    assert.match(css.headers.get('Content-Type') ?? '', /^text\/css/);
    assertSecurityHeaders(css, 'static css (site/_headers)');
    assert.equal((await get('https://example.org/favicon.svg')).status, 200);
  });

  it('serves the shared stylesheet and icon on the portal host', async () => {
    const css = await get(`https://kniznica.prometeum.app${CSS}`);
    assert.equal(css.headers.get('Cache-Control'), 'public, max-age=31536000, immutable');
    assert.equal(css.status, 200);
    assert.match(css.headers.get('Content-Type') ?? '', /^text\/css/);
    const icon = await get('https://kniznica.prometeum.app/favicon.svg');
    assert.equal(icon.status, 200);
    assert.match(icon.headers.get('Content-Type') ?? '', /^image\/svg\+xml/);
  });

  it('gives reserved names, unknown names and missing pages one identical 404', async () => {
    // Chýbajúci súbor z /assets/ lokálne (Miniflare) prejde do Workera a dostane všeobecnú 404 – v produkcii overí T33.
    // A missing /assets/ file reaches the Worker locally and gets the generic 404; production is checked by T33.
    const bodies = new Set<string>();
    for (const url of ['https://sprava.prometeum.app/', 'https://api.prometeum.app/', 'https://neznamy.prometeum.app/', 'https://kniznica.prometeum.app/nic', 'https://kniznica.prometeum.app/assets/nic.css', 'https://kniznica.prometeum.app/nic.html']) {
      const result = await get(url, { headers: { 'Accept-Language': 'sk' } });
      assert.equal(result.status, 404, url);
      bodies.add(result.body);
    }
    assert.equal(bodies.size, 1);
    assert.match([...bodies][0] ?? '', /<title>Stránka sa nenašla – Prometeum<\/title>/);
  });

  it('rejects foreign and deeper hosts with 421 and write methods with 405', async () => {
    for (const url of ['https://example.org/', 'https://a.kniznica.prometeum.app/', 'https://prometeum.app.evil.example/', 'http://127.0.0.1/']) {
      assert.equal((await get(url)).status, 421, url);
    }
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS']) {
      const result = await get('https://prometeum.app/', { method });
      assert.equal(result.status, 405, method);
      assert.equal(result.headers.get('Allow'), 'GET, HEAD');
    }
  });

  it('sets the same security headers on every kind of response', async () => {
    const urls = [
      'https://prometeum.app/', // brána / gateway (HTML)
      `https://prometeum.app${CSS}`, // statický súbor / static asset
      'https://prometeum.app/.well-known/security.txt',
      'https://prometeum.app/cs', // presmerovanie statických súborov / asset redirect
      'https://prometeum.app/neexistuje', // statická 404 / static 404
      'https://www.prometeum.app/', // presmerovanie www / www redirect
      'https://kniznica.prometeum.app/', // portál / portal
      'https://kniznica.prometeum.app/favicon.svg', // spoločný súbor / shared file
      'https://neznamy.prometeum.app/', // všeobecná 404 / generic 404
      'https://example.org/', // 421
    ];
    for (const url of urls) assertSecurityHeaders(await get(url), url);
    assertSecurityHeaders(await get('https://prometeum.app/', { method: 'POST' }), 'POST');
    assertSecurityHeaders(await get('https://kniznica.prometeum.app/', { method: 'HEAD' }), 'HEAD');
  });
});
