// Integračný test tlače a podávania vo workerd (ADR-0016, bod 12 b): ovládač vytlačí vlastné malé testovacie dáta
// (dva portály), test nimi naplní lokálne R2 (Miniflare, cez getWorker().getEnv()) a skutočný Worker s produkčnou
// konfiguráciou (väzby, assets, run_worker_first, Cache API) a testovacím registrom ich podáva. Bez siete.
// Integration test in workerd: the driver prints test data, the test fills the local R2, the real Worker serves it.
import assert from 'node:assert/strict';
import { readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createTestHarness } from 'wrangler';
import { spustiOvladac } from '../../tlac/scripts/tlac.ts';
import { cssTemy, testovaciRegister, vykresli404, vykresliStranku, vzhlad } from '../../tlac/test/support/portal.ts';
import { docasnyPriecinok } from '../../tlac/test/support/priecinok.ts';
import { SECURITY_HEADERS } from '../src/headers.ts';

process.env['CLOUDFLARE_CF_FETCH_ENABLED'] = 'false';
process.env['WRANGLER_SEND_METRICS'] = 'false';

// Čítač JSONC politiky (ADR-0018) – ten istý, ktorým CI kontroluje wrangler.jsonc. / The policy's JSONC reader.
const { parseJsonc } = (await import(String(new URL('../../../scripts/retazec.mjs', import.meta.url)))) as { parseJsonc(text: string): unknown };
const verejna = fileURLToPath(new URL('../', import.meta.url));
const produkcna = parseJsonc(await readFile(join(verejna, 'wrangler.jsonc'), 'utf8')) as Record<string, unknown>;
const { $schema: _schema, ...config } = produkcna;
const server = createTestHarness({ root: verejna, workers: [{ config: { ...config, main: 'test/support/worker-tlac.mjs' } }] });
const koren = await docasnyPriecinok(['kniznica', 'galeria']);

async function subory(dir: string, prefix = ''): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) out.push(...(await subory(join(dir, entry.name), `${prefix}${entry.name}/`)));
    else out.push(`${prefix}${entry.name}`);
  }
  return out;
}

interface R2 {
  put(key: string, value: Uint8Array): Promise<unknown>;
}

let manifesty: Record<string, { subory: Record<string, { hash: string; typ: string }> }> = {};

before(async () => {
  await server.listen();
  const register = join(koren, 'register.json');
  await writeFile(register, JSON.stringify(testovaciRegister()));
  const env = (await server.getWorker().getEnv()) as { ZVEREJNENE: R2 };
  for (const slug of ['kniznica', 'galeria']) {
    const vystup = join(koren, `vystup-${slug}`);
    const result = await spustiOvladac({ vstup: join(koren, 'vstup', slug), vystup, datum: '2026-12-04', domena: 'prometeum.app', register, cssTemy, vzhlad, vykresliStranku, vykresli404, assetsPriecinok: join(koren, 'ziadne') });
    assert.ok(result.ok, JSON.stringify(result));
    for (const key of await subory(vystup)) await env.ZVEREJNENE.put(key, new Uint8Array(await readFile(join(vystup, key))));
    manifesty[slug] = JSON.parse(await readFile(join(vystup, slug, 'manifest.json'), 'utf8'));
  }
});

after(async () => {
  await server.close();
  await rm(koren, { recursive: true, force: true });
  manifesty = {};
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

describe('printed portals in workerd (Miniflare R2 filled by the print driver)', () => {
  it('serves pages, variants, theme CSS and images with the right headers', async () => {
    const home = await get('https://kniznica.prometeum.app/');
    assert.equal(home.status, 200);
    assert.match(home.body, /^<!doctype html><html lang="sk">/);
    assert.match(home.body, /\[Článok c5\]/);
    assert.equal(home.headers.get('Content-Language'), 'sk');
    assert.equal(home.headers.get('Cache-Control'), 'public, max-age=60');
    assert.equal(home.headers.get('ETag'), `"${manifesty['kniznica']?.subory['/']?.hash}"`);
    assert.equal(home.headers.get('Vary'), null);
    assertSecurityHeaders(home, '/');
    const variant = await get('https://kniznica.prometeum.app/en/novinky/rubrika-sutaze/strana-2/');
    assert.equal(variant.status, 200);
    assert.equal(variant.headers.get('Content-Language'), 'en');
    const css = Object.keys(manifesty['kniznica']?.subory ?? {}).find((cesta) => cesta.endsWith('.css'));
    const theme = await get(`https://kniznica.prometeum.app${css}`);
    assert.equal(theme.headers.get('Content-Type'), 'text/css; charset=utf-8');
    assert.equal(theme.headers.get('Cache-Control'), 'public, max-age=31536000, immutable');
    const png = Object.keys(manifesty['kniznica']?.subory ?? {}).find((cesta) => cesta.endsWith('.png'));
    assert.equal((await get(`https://kniznica.prometeum.app${png}`)).headers.get('Content-Type'), 'image/png');
  });

  it('redirects to canonical paths, answers 304 from the manifest and serves the portal 404', async () => {
    const redirect = await get('https://kniznica.prometeum.app/SK/Novinky?fbclid=1');
    assert.equal(redirect.status, 301);
    assert.equal(redirect.headers.get('Location'), '/novinky/');
    const etag = `"${manifesty['kniznica']?.subory['/novinky/']?.hash}"`;
    const cached = await get('https://kniznica.prometeum.app/novinky/', { headers: { 'If-None-Match': etag } });
    assert.equal(cached.status, 304);
    assertSecurityHeaders(cached, '304');
    const missing = await get('https://kniznica.prometeum.app/cs/nic/');
    assert.equal(missing.status, 404);
    assert.match(missing.body, /<html lang="cs">[\s\S]*noindex[\s\S]*<h1>404<\/h1>/);
    assertSecurityHeaders(missing, '404');
  });

  it('T21: two hosts with the same paths never get each other’s body (Cache API keyed by host)', async () => {
    for (let round = 0; round < 2; round += 1) {
      for (const path of ['/', '/en/', '/novinky/', '/nic/']) {
        const a = await get(`https://kniznica.prometeum.app${path}`);
        const b = await get(`https://galeria.prometeum.app${path}`);
        assert.match(a.body, /Knižnica|Library|Knihovna/, path);
        assert.match(b.body, /Galéria|Gallery/, path);
        assert.doesNotMatch(a.body, /Galéria|Gallery/, path);
        assert.doesNotMatch(b.body, /Knižnica|Library|Knihovna/, path);
      }
    }
    const css = Object.keys(manifesty['kniznica']?.subory ?? {}).find((cesta) => cesta.endsWith('.css'));
    assert.equal((await get(`https://galeria.prometeum.app${css}`)).status, 404);
  });

  it('keeps preparing portals on the coming-soon page and fails closed without a manifest', async () => {
    const preparing = await get('https://ucebne.prometeum.app/');
    assert.match(preparing.body, /Učebne – pripravujeme/);
    const empty = await get('https://prazdny.prometeum.app/');
    assert.equal(empty.status, 503);
    assert.equal(empty.headers.get('Retry-After'), '120');
    assert.equal(empty.headers.get('Cache-Control'), 'no-store');
    assertSecurityHeaders(empty, '503');
  });

  it('never accepts a write method on a printed portal', async () => {
    for (const method of ['PUT', 'POST', 'DELETE']) assert.equal((await get('https://kniznica.prometeum.app/novinky/', { method })).status, 405, method);
  });
});
