// Tenká vrstva Workera v Node.js s falošnou väzbou ASSETS: odpovede, hlavičky, jazyky a bezpečný stav pri chybe.
// The Worker layer on Node.js with a fake ASSETS binding: responses, headers, languages and the fail-safe path.
import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';
import { readFile } from 'node:fs/promises';
import { EMPTY_REGISTRY, ROBOTS_TXT, checkHeadersFile, parseRegistry } from '@prometeum/jadro';
import type { Portal, PortalRegistry } from '@prometeum/jadro';
import registerData from '../../../portaly/register.json' with { type: 'json' };
import { handle, loadRegistry } from '../src/handler.ts';
import type { Assets, Context } from '../src/handler.ts';
import { SECURITY_HEADERS, SECURITY_TXT_CONTENT_TYPE, secure } from '../src/headers.ts';
import { VSEOBECNE_404, notFoundPage, paragraph, portalPage, serverErrorText } from '../src/pages.ts';
import { vytlac } from './support/tlac.ts';

const DOMAIN = 'prometeum.app';
const registry = loadRegistry(registerData);

/** Falošná väzba ASSETS: zapamätá si požiadavky a vráti pripravenú odpoveď. / A fake ASSETS binding. */
function fakeAssets(reply: (request: Request) => Response | Promise<Response> = () => new Response('asset')): Assets & { seen: string[] } {
  const seen: string[] = [];
  return {
    seen,
    fetch(request) {
      seen.push(request.url);
      return Promise.resolve(reply(request));
    },
  };
}

function context(assets: Assets = fakeAssets(), portals: PortalRegistry = registry): Context {
  return { assets, domain: DOMAIN, registry: portals };
}

async function get(url: string, init: RequestInit = {}, ctx: Context = context()): Promise<Response> {
  return handle(new Request(url, init), ctx);
}

function assertSecurityHeaders(response: Response, label = ''): void {
  for (const [name, value] of SECURITY_HEADERS) assert.equal(response.headers.get(name), value, `${label} ${name}`);
}

/** Základné bezpečnostné vlastnosti vygenerovaného HTML. / Basic safety properties of generated HTML. */
function assertSafeHtml(html: string): void {
  assert.match(html, /^<!doctype html>\n<html lang="(sk|cs|en)">/);
  assert.doesNotMatch(html, /<script|<style|\sstyle=|\son[a-z]+=|javascript:|<iframe|<form|<base/i);
  for (const [, url] of html.matchAll(/\s(?:href|src)="([^"]*)"/g)) {
    assert.ok(url?.startsWith('/') || url === `https://${DOMAIN}/`, `unexpected URL ${url}`);
  }
  assert.doesNotMatch(html, /\{\$|\{\{|TODO|undefined/);
}

describe('portaly/register.json', () => {
  it('passes the registry schema and lists the first portal', () => {
    const result = parseRegistry(registerData);
    assert.ok(result.ok, JSON.stringify(result));
    const portal = result.registry.portals.find((item) => item.slug === 'kniznica');
    assert.ok(portal);
    assert.equal(portal.status, 'preparing');
    assert.deepEqual([...portal.languages], ['sk', 'cs', 'en']);
    assert.equal(portal.defaultLanguage, 'sk');
    assert.deepEqual({ ...portal.name }, { sk: 'Knižnica', cs: 'Knihovna', en: 'Library' });
  });
});

describe('loadRegistry()', () => {
  it('returns the validated registry', () => {
    assert.equal(registry.portals[0]?.slug, 'kniznica');
  });

  it('disables every portal and logs only issue codes when the registry is invalid', () => {
    const error = mock.method(console, 'error', () => undefined);
    try {
      assert.equal(loadRegistry({ schema: 1, portals: [{ slug: 'www' }] }), EMPTY_REGISTRY);
      assert.equal(error.mock.callCount(), 1);
      assert.match(String(error.mock.calls[0]?.arguments[1]), /portal\.slugReserved/);
    } finally {
      error.mock.restore();
    }
  });
});

describe('handle() – gateway', () => {
  it('serves the static site through ASSETS with the security headers', async () => {
    const assets = fakeAssets(() => new Response('<!doctype html>', { status: 200, headers: { 'Content-Type': 'text/html', ETag: '"1"' } }));
    const response = await get('https://prometeum.app/cs/', {}, context(assets));
    assert.equal(response.status, 200);
    assert.equal(await response.text(), '<!doctype html>');
    assert.equal(response.headers.get('ETag'), '"1"');
    assert.equal(response.headers.get('Content-Type'), 'text/html');
    assert.deepEqual(assets.seen, ['https://prometeum.app/cs/']);
    assertSecurityHeaders(response);
  });

  it('keeps the status of static 404s and redirects, and overrides headers the asset set', async () => {
    const missing = fakeAssets(() => new Response('404', { status: 404, headers: { 'X-Frame-Options': 'ALLOWALL' } }));
    const notFound = await get('https://prometeum.app/nic', {}, context(missing));
    assert.equal(notFound.status, 404);
    assert.equal(notFound.headers.get('X-Frame-Options'), 'DENY');
    const moved = fakeAssets(() => new Response(null, { status: 307, headers: { Location: '/cs/' } }));
    const redirect = await get('https://prometeum.app/cs', {}, context(moved));
    assert.equal(redirect.status, 307);
    assert.equal(redirect.headers.get('Location'), '/cs/');
    assertSecurityHeaders(redirect);
  });

  it('serves security.txt as text/plain; charset=utf-8 (RFC 9116)', async () => {
    const assets = fakeAssets(() => new Response('Contact: mailto:x@y.z\n', { headers: { 'Content-Type': 'text/plain' } }));
    const response = await get('https://prometeum.app/.well-known/security.txt', {}, context(assets));
    assert.equal(response.headers.get('Content-Type'), SECURITY_TXT_CONTENT_TYPE);
    assertSecurityHeaders(response);
    const missing = fakeAssets(() => new Response('404', { status: 404, headers: { 'Content-Type': 'text/html' } }));
    const gone = await get('https://prometeum.app/.well-known/security.txt', {}, context(missing));
    assert.equal(gone.headers.get('Content-Type'), 'text/html');
  });
});

describe('handle() – redirects and rejections', () => {
  it('redirects www permanently to the platform domain', async () => {
    const response = await get('https://www.prometeum.app/en/?a=1');
    assert.equal(response.status, 301);
    assert.equal(response.headers.get('Location'), 'https://prometeum.app/en/?a=1');
    assert.equal(response.body, null);
    assertSecurityHeaders(response);
  });

  it('redirects security.txt on subdomains to the platform domain', async () => {
    const response = await get('https://kniznica.prometeum.app/.well-known/security.txt');
    assert.equal(response.status, 301);
    assert.equal(response.headers.get('Location'), 'https://prometeum.app/.well-known/security.txt');
  });

  it('redirects a portal host with a trailing dot or a port to the only canonical address (ADR-0013)', async () => {
    for (const host of ['kniznica.prometeum.app.', 'kniznica.prometeum.app:8443', 'kniznica.prometeum.app.:8443']) {
      for (const method of ['GET', 'HEAD']) {
        const response = await get(`https://${host}/cs/?a=1`, { method });
        assert.equal(response.status, 301, host);
        assert.equal(response.headers.get('Location'), 'https://kniznica.prometeum.app/cs/?a=1');
        assertSecurityHeaders(response);
      }
      assert.equal((await get(`https://${host}/`, { method: 'POST', body: 'x' })).status, 405, host);
    }
    assert.equal((await get('https://kniznica.prometeum.app:443/')).status, 200, 'predvolený port je kanonický');
    assert.equal((await get('https://neznamy.prometeum.app:8443/')).status, 404);
    assert.equal((await get('https://example.org:8443/')).status, 421);
  });

  it('rejects foreign hosts with 421 and other methods with 405, without touching ASSETS', async () => {
    const assets = fakeAssets();
    const foreign = await get('https://example.org/', {}, context(assets));
    assert.equal(foreign.status, 421);
    assert.equal(await foreign.text(), '');
    assertSecurityHeaders(foreign);
    const deep = await get('https://a.kniznica.prometeum.app/', {}, context(assets));
    assert.equal(deep.status, 421);
    const post = await get('https://prometeum.app/', { method: 'POST', body: 'x' }, context(assets));
    assert.equal(post.status, 405);
    assert.equal(post.headers.get('Allow'), 'GET, HEAD');
    assertSecurityHeaders(post);
    assert.deepEqual(assets.seen, []);
  });
});

describe('handle() – portals and the generic 404', () => {
  it('serves the coming-soon page in the language of the path, never by Accept-Language', async () => {
    const cases = [
      ['/', 'sk', 'Knižnica – pripravujeme', 'Pripravujeme'],
      ['/cs/', 'cs', 'Knihovna – připravujeme', 'Připravujeme'],
      ['/en/', 'en', 'Library – coming soon', 'Coming soon'],
    ] as const;
    for (const [path, language, title, status] of cases) {
      const response = await get(`https://kniznica.prometeum.app${path}`, { headers: { 'Accept-Language': 'de-DE, en;q=0.5' } });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('Content-Type'), 'text/html; charset=utf-8');
      assert.equal(response.headers.get('Content-Language'), language);
      assert.equal(response.headers.get('Vary'), null);
      assertSecurityHeaders(response);
      const html = await response.text();
      assertSafeHtml(html);
      assert.match(html, new RegExp(`<html lang="${language}">`));
      assert.ok(html.includes(`<title>${title}</title>`), title);
      assert.ok(html.includes(`<p class="stav">${status}</p>`), status);
      assert.ok(html.includes('<a href="https://prometeum.app/">Prometeum</a>'));
      assert.ok(html.includes(`© ${new Date().getUTCFullYear()} Prometeum`));
      assert.doesNotMatch(html, /noindex/);
    }
    const czech = await get('https://kniznica.prometeum.app/', { headers: { 'Accept-Language': 'cs' } });
    assert.equal(czech.headers.get('Content-Language'), 'sk');
    // Predpona predvoleného jazyka: 301 na kanonickú adresu (ADR-0016, bod 3). / The default prefix redirects.
    const prefix = await get('https://kniznica.prometeum.app/sk/');
    assert.equal(prefix.status, 301);
    assert.equal(prefix.headers.get('Location'), '/');
    assertSecurityHeaders(prefix);
  });

  it('answers HEAD with headers only', async () => {
    const response = await get('https://kniznica.prometeum.app/', { method: 'HEAD' });
    assert.equal(response.status, 200);
    assert.equal(response.body, null);
    assert.equal(response.headers.get('Content-Language'), 'sk');
    const missing = await get('https://nic.prometeum.app/', { method: 'HEAD' });
    assert.equal(missing.status, 404);
    assert.equal(missing.body, null);
  });

  it('gives reserved names, unknown names and missing paths the very same 404', async () => {
    const bodies = new Set<string>();
    for (const url of ['https://sprava.prometeum.app/', 'https://www2.prometeum.app/', 'https://neznamy.prometeum.app/x', 'https://kniznica.prometeum.app/nic.html', 'https://api.prometeum.app/v1/portals']) {
      const response = await get(url, { headers: { 'Accept-Language': 'sk' } });
      assert.equal(response.status, 404, url);
      assert.equal(response.headers.get('Content-Type'), 'text/html; charset=utf-8');
      assertSecurityHeaders(response, url);
      bodies.add(await response.text());
    }
    assert.equal(bodies.size, 1, 'every 404 must be identical');
    const [html = ''] = bodies;
    assertSafeHtml(html);
    assert.ok(html.includes('<title>Stránka sa nenašla – Prometeum</title>'));
    assert.ok(html.includes('<meta name="robots" content="noindex">'));
    assert.doesNotMatch(html, /kniznica|Knižnica|sprava|neznamy/);
    const english = await get('https://neznamy.prometeum.app/en/x', { headers: { 'Accept-Language': 'sk' } });
    assert.ok((await english.text()).includes('<h1>Page not found</h1>'));
    assert.equal(english.headers.get('Content-Language'), 'en');
    assert.equal(english.headers.get('Vary'), null);
  });

  it('serves shared files on subdomains and turns missing ones into the generic 404', async () => {
    const assets = fakeAssets((request) =>
      new URL(request.url).pathname === '/favicon.svg'
        ? new Response('<svg/>', { headers: { 'Content-Type': 'image/svg+xml' } })
        : new Response('static 404', { status: 404 }),
    );
    const icon = await get('https://kniznica.prometeum.app/favicon.svg', {}, context(assets));
    assert.equal(icon.status, 200);
    assert.equal(await icon.text(), '<svg/>');
    assertSecurityHeaders(icon);
    const missing = await get('https://kniznica.prometeum.app/assets/nic.css', {}, context(assets));
    assert.equal(missing.status, 404);
    const unknown = await get('https://neznamy.prometeum.app/nic', {}, context(assets));
    assert.equal(await missing.text(), await unknown.text());
    const cached = fakeAssets(() => new Response(null, { status: 304, headers: { ETag: '"1"' } }));
    const notModified = await get('https://kniznica.prometeum.app/assets/pripravujeme.17618b48be397c0c.css', {}, context(cached));
    assert.equal(notModified.status, 304);
    assertSecurityHeaders(notModified);
  });

  it('serves no portal when the registry is empty', async () => {
    const response = await get('https://kniznica.prometeum.app/', {}, context(fakeAssets(), EMPTY_REGISTRY));
    assert.equal(response.status, 404);
  });
});

describe('handle() – robots.txt and printed portals', () => {
  it('serves the platform robots.txt from the core on every subdomain', async () => {
    for (const url of ['https://kniznica.prometeum.app/robots.txt', 'https://neznamy.prometeum.app/robots.txt']) {
      const response = await get(url);
      assert.equal(response.status, 200);
      assert.equal(await response.text(), ROBOTS_TXT);
      assert.equal(response.headers.get('Content-Type'), 'text/plain; charset=utf-8');
      assertSecurityHeaders(response);
    }
    const head = await get('https://kniznica.prometeum.app/robots.txt', { method: 'HEAD' });
    assert.equal(head.body, null);
  });

  it('fails closed with 503 when a published portal has no printing setup', async () => {
    const published = parseRegistry({ schema: 1, portals: [{ ...registerData.portals[0], status: 'published' }] });
    assert.ok(published.ok);
    const response = await get('https://kniznica.prometeum.app/', {}, context(fakeAssets(() => new Response('404', { status: 404 })), published.registry));
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('Retry-After'), '120');
    assertSecurityHeaders(response);
  });
});

describe('site/_headers = headers.ts (ADR-0013, ADR-0016 bod 10)', () => {
  it('the /* rule of site/_headers equals the Worker set, and the CSP passes the explicit bans', async () => {
    const text = await readFile(new URL('../../../site/_headers', import.meta.url), 'utf8');
    assert.deepEqual(checkHeadersFile(text, SECURITY_HEADERS, SECURITY_TXT_CONTENT_TYPE), []);
    const csp = SECURITY_HEADERS.find(([name]) => name === 'Content-Security-Policy')?.[1] ?? '';
    assert.match(csp, /font-src 'self'/);
    assert.doesNotMatch(csp, /strict-dynamic|unsafe-|data:|blob:|\*|https?:/);
  });
});

describe('handle() – fail-safe', () => {
  it('answers any exception with a generic 500 and no technical details', async (t) => {
    t.mock.method(console, 'error', () => undefined);
    const assets = fakeAssets(() => Promise.reject(new Error('secret internal detail')));
    const response = await get('https://prometeum.app/', {}, context(assets));
    assert.equal(response.status, 500);
    assert.equal(response.headers.get('Content-Type'), 'text/plain; charset=utf-8');
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assertSecurityHeaders(response);
    const text = await response.text();
    assert.equal(text, serverErrorText());
    assert.doesNotMatch(text, /secret|Error|stack/);
    assert.match(text, /Nastala chyba[\s\S]*Nastala chyba[\s\S]*Something went wrong/);
    const head = await get('https://prometeum.app/', { method: 'HEAD' }, context(assets));
    assert.equal(head.status, 500);
    assert.equal(head.body, null);
  });

  // V-2: neočakávanú chybu vidno v záznamoch, ale len ako kód. / An unexpected error is logged, as a code only.
  it('logs an unexpected exception as a bare code – no message, stack, address or header', async (t) => {
    const log = t.mock.method(console, 'error', () => undefined);
    const ostatne = (['log', 'warn', 'info', 'debug', 'trace'] as const).map((uroven) => t.mock.method(console, uroven, () => undefined));
    const assets = fakeAssets((request) => Promise.reject(new Error(`tajne ${request.url} ${request.headers.get('Cookie')}`)));
    for (const method of ['GET', 'HEAD']) {
      const response = await get('https://prometeum.app/cesta?heslo=x', { method, headers: { Cookie: 'relacia=1', 'User-Agent': 'meno' } }, context(assets));
      assert.equal(response.status, 500);
    }
    assert.deepEqual(log.mock.calls.map((call) => call.arguments), [['verejna: 500'], ['verejna: 500']]);
    for (const { mock: m } of ostatne) assert.equal(m.callCount(), 0);
  });

  it('answers with 500 when the asset response cannot be copied', async (t) => {
    t.mock.method(console, 'error', () => undefined);
    const broken = fakeAssets(() => ({ status: 200, headers: null }) as unknown as Response);
    const response = await get('https://prometeum.app/', {}, context(broken));
    assert.equal(response.status, 500);
  });
});

describe('pages', () => {
  it('escapes every inserted value', () => {
    const forged = { ...registry.portals[0], name: { sk: '<script>alert("x")</script> & \'' } } as Portal;
    const html = portalPage(forged, 'sk', DOMAIN);
    assert.ok(html.includes('<h1>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;</h1>'));
    assert.doesNotMatch(html, /<script/);
    assertSafeHtml(notFoundPage('cs', DOMAIN));
  });

  it('renders the content through the block renderer and the heading as plain text', () => {
    const html = notFoundPage('sk', DOMAIN);
    assert.ok(html.includes('<p>Táto adresa neexistuje alebo bola presunutá.</p>'));
    assert.equal(paragraph('sk', 'Ide o test.').blocks.length, 1);
    const forged = { ...registry.portals[0], name: { sk: 'Ide o test' } } as Portal;
    assert.ok(portalPage(forged, 'sk', DOMAIN).includes('<h1>Ide o test</h1>'), 'headings are plain escaped text');
  });

  it('refuses content the block model rejects', () => {
    assert.throws(() => paragraph('en', 'a\u202eb'), /Invalid page content/);
  });

  // Všeobecná 404 sa skladá raz na izolát, jazyk a doménu (Laboratórium). / Composed once per isolate and language.
  it('composes the generic 404 once per language and domain and keeps at most 16', () => {
    const pred = VSEOBECNE_404.size;
    const sk = notFoundPage('sk', 'x0.example');
    assert.equal(VSEOBECNE_404.size, pred + 1);
    assert.equal(notFoundPage('sk', 'x0.example'), sk);
    assert.equal(VSEOBECNE_404.size, pred + 1);
    assert.notEqual(notFoundPage('en', 'x0.example'), sk);
    for (let i = 1; i <= 20; i += 1) notFoundPage('cs', `x${i}.example`);
    assert.ok(VSEOBECNE_404.size <= 16);
    assert.equal(notFoundPage('sk', 'x0.example'), sk);
  });
});

describe('secure()', () => {
  it('copies status, body and headers and adds extra headers before the security headers', async () => {
    const response = secure(new Response('x', { status: 418, statusText: 'Teapot', headers: { A: '1' } }), { B: '2', 'X-Frame-Options': 'SAMEORIGIN' });
    assert.equal(response.status, 418);
    assert.equal(response.statusText, 'Teapot');
    assert.equal(response.headers.get('A'), '1');
    assert.equal(response.headers.get('B'), '2');
    assert.equal(response.headers.get('X-Frame-Options'), 'DENY');
    assert.equal(await response.text(), 'x');
  });

  it('keeps one frozen list of header pairs', () => {
    assert.ok(Object.isFrozen(SECURITY_HEADERS) && SECURITY_HEADERS.every((pair) => Object.isFrozen(pair)));
    assert.equal(new Set(SECURITY_HEADERS.map(([name]) => name.toLowerCase())).size, SECURITY_HEADERS.length);
  });
});

describe('Worker entry point', () => {
  it('wires env.ASSETS, env.PLATFORM_DOMAIN and the bundled registry into handle()', async () => {
    // Dynamický import: index.ts má typy Workers, ktoré v testoch s typmi Node.js nekontrolujeme.
    // Dynamic import: index.ts uses Workers types, which this Node.js-typed test program does not check.
    const entry = String(new URL('../src/index.ts', import.meta.url));
    const worker = (await import(entry)) as { default: { fetch(request: Request, env: unknown): Promise<Response> } };
    const worker2 = worker as unknown as { default: { fetch(request: Request, env: unknown, ctx: unknown): Promise<Response> } };
    const r2 = { get: () => Promise.reject(new Error('not used')), put: () => assert.fail('the Worker must never write') };
    const env = { ASSETS: fakeAssets(), PLATFORM_DOMAIN: DOMAIN, ZVEREJNENE: r2 };
    const ctx = { waitUntil: () => undefined };
    const portal = await worker2.default.fetch(new Request('https://kniznica.prometeum.app/'), env, ctx);
    assert.equal(portal.status, 200);
    const gateway = await worker2.default.fetch(new Request('https://prometeum.app/'), env, ctx);
    assert.equal(await gateway.text(), 'asset');
  });

  it('reads a published portal through the get-only wrapper of the R2 binding, never writing', async () => {
    const entry = String(new URL('../src/index.ts', import.meta.url));
    const { vytvorWorker } = (await import(entry)) as { vytvorWorker(data: unknown): { fetch(request: Request, env: unknown, ctx: unknown): Promise<Response> } };
    const printed = vytlac('kniznica', ['sk', 'cs', 'en']);
    const seen: string[] = [];
    const bucket = {
      get(key: string) {
        seen.push(key);
        const bajty = printed.objekty.get(key);
        return Promise.resolve(bajty ? { size: bajty.length, arrayBuffer: () => Promise.resolve(bajty.slice().buffer) } : null);
      },
      put: () => assert.fail('the Worker must never write'),
      delete: () => assert.fail('the Worker must never delete'),
      list: () => assert.fail('the Worker must never list'),
    };
    const worker = vytvorWorker({ schema: 1, portals: [{ ...registerData.portals[0], status: 'published' }] });
    const waits: Promise<unknown>[] = [];
    const response = await worker.fetch(new Request('https://kniznica.prometeum.app/cs/'), { ASSETS: fakeAssets(), PLATFORM_DOMAIN: DOMAIN, ZVEREJNENE: bucket }, { waitUntil: (p: Promise<unknown>) => waits.push(p) });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), printed.tela.get('/cs/'));
    await Promise.all(waits);
    assert.ok(seen.length === 2 && seen[0] === 'kniznica/manifest.json');
  });
});
