// Integračný test tlače a podávania vo workerd (ADR-0016, bod 12 b): ovládač vytlačí skutočným rendererom ukážku
// ukazky/kniznica a vlastné malé testovacie dáta druhého portálu (galeria), test nimi naplní lokálne R2 (Miniflare, cez
// čítač – verejný Worker väzbu R2 nemá) a oba skutočné Workery s produkčnou konfiguráciou (väzba služby, assets,
// run_worker_first, Cache API) a testovacím registrom ich podávajú. Produkčný portaly/register.json ostáva „preparing“.
// Bez siete. Integration test in workerd: printed portals served by the real public Worker through the real reader.
import assert from 'node:assert/strict';
import { readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createTestHarness } from 'wrangler';
import { spustiOvladac } from '../../tlac/scripts/tlac.ts';
import { testovaciRegister } from '../../tlac/test/support/portal.ts';
import { docasnyPriecinok } from '../../tlac/test/support/priecinok.ts';
import { ASSETS } from '../../dizajn/src/assets.ts';
import { SECURITY_HEADERS } from '../src/headers.ts';

process.env['CLOUDFLARE_CF_FETCH_ENABLED'] = 'false';
process.env['WRANGLER_SEND_METRICS'] = 'false';

// Čítač JSONC politiky (ADR-0018) – ten istý, ktorým CI kontroluje wrangler.jsonc. / The policy's JSONC reader.
const { parseJsonc } = (await import(String(new URL('../../../scripts/retazec.mjs', import.meta.url)))) as { parseJsonc(text: string): unknown };
const verejna = fileURLToPath(new URL('../', import.meta.url));
async function produkcna(balik: string): Promise<Record<string, unknown>> {
  const { $schema: _schema, ...config } = parseJsonc(await readFile(join(verejna, '..', balik, 'wrangler.jsonc'), 'utf8')) as Record<string, unknown>;
  return config;
}
const server = createTestHarness({
  root: verejna,
  workers: [
    { config: { ...(await produkcna('verejna')), main: 'test/support/worker-tlac.mjs' } },
    { config: { ...(await produkcna('citac')), main: 'test/support/citac-porucha.mjs' } },
  ],
});
const koren = await docasnyPriecinok(['galeria']);
const UKAZKA = fileURLToPath(new URL('../../../ukazky/kniznica/', import.meta.url));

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

let manifesty: Record<string, { subory: Record<string, { hash: string; typ: string }>; nenajdene?: Record<string, { hash: string; typ: string }> }> = {};

before(async () => {
  await server.listen();
  const register = join(koren, 'register.json');
  await writeFile(register, JSON.stringify(testovaciRegister()));
  const env = (await server.getWorker('prometeum-citac').getEnv()) as { ZVEREJNENE: R2 };
  for (const [slug, vstup] of [['kniznica', UKAZKA], ['galeria', join(koren, 'vstup', 'galeria')]] as const) {
    const vystup = join(koren, `vystup-${slug}`);
    // Predvolené hodnoty: skutočný renderer, vytvorCssTemy, vzhladTemy, ASSETS. / The real defaults.
    const result = await spustiOvladac({ vstup, vystup, datum: '2026-12-04', domena: 'prometeum.app', register });
    assert.ok(result.ok, JSON.stringify(result));
    for (const key of await subory(vystup)) await env.ZVEREJNENE.put(key, new Uint8Array(await readFile(join(vystup, key))));
    manifesty[slug] = JSON.parse(await readFile(join(vystup, slug, 'manifest.json'), 'utf8'));
    if (slug !== 'kniznica') continue;
    // „odchod“ a „netrpezlivi“: kópie knižnice, ktoré pred testom odchodu nikto nečítal; „pretrhnuty“ potrebuje len
    // manifest. / Unread copies for the V-1 tests; the broken-stream portal needs a manifest only.
    for (const key of await subory(join(vystup, slug))) {
      const bajty = await readFile(join(vystup, slug, key));
      const manifest = (portal: string): Uint8Array => Buffer.from(bajty.toString('utf8').replace('"portal":"kniznica"', `"portal":"${portal}"`));
      for (const portal of ['odchod', 'netrpezlivi']) await env.ZVEREJNENE.put(`${portal}/${key}`, new Uint8Array(key === 'manifest.json' ? manifest(portal) : bajty));
      if (key === 'manifest.json') await env.ZVEREJNENE.put(`pretrhnuty/${key}`, new Uint8Array(manifest('pretrhnuty')));
    }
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

/** Čo čítač čítal z úložiska (support/citac-porucha.mjs). / What the reader read from the storage. */
async function citac(): Promise<{ citania: Record<string, number>; zrusene: number }> {
  const sluzba = (await server.getWorker('prometeum-citac').getExport()) as unknown as { stav(): Promise<{ citania: Record<string, number>; zrusene: number }> };
  return sluzba.stav();
}

function assertSecurityHeaders(result: Result, label: string): void {
  for (const [name, value] of SECURITY_HEADERS) assert.equal(result.headers.get(name), value, `${label}: ${name}`);
}

describe('printed portals in workerd (Miniflare R2 filled by the print driver)', () => {
  const hash = (slug: string, cesta: string): string => manifesty[slug]?.subory[cesta]?.hash ?? '';
  const cestaTypu = (slug: string, typ: string): string => Object.keys(manifesty[slug]?.subory ?? {}).find((cesta) => cesta.endsWith(`.${typ}`)) ?? '';

  it('serves the library sample in sk, cs and en with ETag, language, cache and security headers', async () => {
    for (const [cesta, jazyk] of [['/', 'sk'], ['/cs/', 'cs'], ['/en/', 'en'], ['/novinky/', 'sk'], ['/cs/maturanti/', 'cs'], ['/en/casopis/', 'en']] as const) {
      const page = await get(`https://kniznica.prometeum.app${cesta}`);
      assert.equal(page.status, 200, cesta);
      assert.match(page.body, new RegExp(`^<!doctype html>\\s*<html lang="${jazyk}"`), cesta);
      assert.ok(page.body.includes(`<link rel="stylesheet" href="${ASSETS.css[0]}">`), cesta);
      assert.equal(page.headers.get('Content-Type'), 'text/html; charset=utf-8');
      assert.equal(page.headers.get('Content-Language'), jazyk);
      assert.equal(page.headers.get('Cache-Control'), 'public, max-age=60');
      assert.equal(page.headers.get('ETag'), `"${hash('kniznica', cesta)}"`);
      assert.equal(page.headers.get('Vary'), null);
      assertSecurityHeaders(page, cesta);
    }
  });

  it('serves the theme CSS and images as immutable objects, and the shared CSS statically', async () => {
    const theme = await get(`https://kniznica.prometeum.app${cestaTypu('kniznica', 'css')}`);
    assert.equal(theme.status, 200);
    assert.equal(theme.headers.get('Content-Type'), 'text/css; charset=utf-8');
    assert.equal(theme.headers.get('Cache-Control'), 'public, max-age=31536000, immutable');
    assert.match(theme.body, /@layer tema/);
    for (const typ of ['webp', 'jpg', 'png']) {
      const image = await get(`https://kniznica.prometeum.app${cestaTypu('kniznica', typ)}`);
      assert.equal(image.status, 200, typ);
      assert.equal(image.headers.get('Content-Type'), typ === 'jpg' ? 'image/jpeg' : `image/${typ}`);
    }
    const shared = await get(`https://kniznica.prometeum.app${ASSETS.css[0]}`);
    assert.equal(shared.status, 200);
    assert.equal(shared.headers.get('Cache-Control'), 'public, max-age=31536000, immutable');
  });

  it('redirects to canonical paths, answers 304 from the manifest and serves the portal 404', async () => {
    const redirect = await get('https://kniznica.prometeum.app/SK/Novinky?fbclid=1');
    assert.equal(redirect.status, 301);
    assert.equal(redirect.headers.get('Location'), '/novinky/');
    const cached = await get('https://kniznica.prometeum.app/novinky/', { headers: { 'If-None-Match': `"${hash('kniznica', '/novinky/')}"` } });
    assert.equal(cached.status, 304);
    assertSecurityHeaders(cached, '304');
    for (const [cesta, jazyk] of [['/nic/', 'sk'], ['/cs/nic/', 'cs'], ['/en/nic/', 'en']] as const) {
      const missing = await get(`https://kniznica.prometeum.app${cesta}`);
      assert.equal(missing.status, 404, cesta);
      assert.match(missing.body, new RegExp(`<html lang="${jazyk}">[\\s\\S]*<meta name="robots" content="noindex">`), cesta);
      assert.equal(missing.headers.get('Content-Language'), jazyk);
      assertSecurityHeaders(missing, cesta);
    }
  });

  it('never serves unpublished sample content', async () => {
    for (const cesta of Object.keys(manifesty['kniznica']?.subory ?? {}).filter((c) => c.endsWith('/'))) {
      assert.doesNotMatch((await get(`https://kniznica.prometeum.app${cesta}`)).body, /NEZVEREJNEN/, cesta);
    }
  });

  it('T21: two hosts with the same paths never get each other’s body (Cache API keyed by host)', async () => {
    // Telo musí byť presne objekt z tlače toho istého portálu. / The body must be exactly the host's own printed object.
    const expected = async (slug: string, path: string): Promise<string> => {
      const polozka = manifesty[slug]?.subory[path] ?? manifesty[slug]?.nenajdene?.[path.startsWith('/en/') ? 'en' : 'sk'];
      assert.ok(polozka, `${slug} ${path}`);
      return readFile(join(koren, `vystup-${slug}`, slug, 'o', `${polozka.hash}.${polozka.typ}`), 'utf8');
    };
    for (let round = 0; round < 2; round += 1) {
      for (const path of ['/', '/en/', '/novinky/', '/en/novinky/', '/nic/', '/en/nic/']) {
        const a = await get(`https://kniznica.prometeum.app${path}`);
        const b = await get(`https://galeria.prometeum.app${path}`);
        assert.equal(a.body, await expected('kniznica', path), `kniznica ${path}`);
        assert.equal(b.body, await expected('galeria', path), `galeria ${path}`);
        assert.notEqual(a.body, b.body, path);
      }
    }
    assert.equal((await get(`https://galeria.prometeum.app${cestaTypu('kniznica', 'css')}`)).status, 404);
  });

  it('V-1: a visitor whose request ends during the read affects nobody else, on the manifest and on the page', async () => {
    // Najprv zanikne čítanie manifestu, potom stránok – počas volania čítača aj uprostred tela; ďalší návštevník dostane
    // vždy čerstvý obsah, nie 503. / First the manifest read dies, then page reads, during the call and mid-body.
    const stranka = (cesta: string): string => `odchod/o/${hash('kniznica', cesta)}.html`;
    for (const [cesta, kluc, kedy] of [['/novinky/', 'odchod/manifest.json', 'telo'], ['/en/', stranka('/en/'), 'volanie'], ['/cs/', stranka('/cs/'), 'telo']] as const) {
      const prvy = await get(`https://odchod.prometeum.app${cesta}`, { headers: { 'X-Test-Odide': kedy } });
      assert.equal(prvy.body, kluc, 'odišiel počas tohto čítania');
      for (const druhy of await Promise.all([1, 2, 3].map(() => get(`https://odchod.prometeum.app${cesta}`)))) {
        assert.equal(druhy.status, 200, cesta);
        assert.equal(druhy.headers.get('ETag'), `"${hash('kniznica', cesta)}"`);
        assert.equal(druhy.headers.get('Cache-Control'), 'public, max-age=60', 'nie je to záloha');
      }
    }
  });

  it('V-1: twenty visitors in a row who leave during the call of the reader do not leave the page cold', async () => {
    const adresa = 'https://netrpezlivi.prometeum.app/novinky/';
    for (let i = 0; i < 20; i += 1) {
      await get(adresa, { headers: { 'X-Test-Odide': 'dobehne' } });
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const nacitane = async (): Promise<number> => Object.entries((await citac()).citania).reduce((n, [kluc, pocet]) => (kluc.startsWith('netrpezlivi/') ? n + pocet : n), 0);
    // V ideálnom prípade manifest a stránka raz; rezerva je pre pomalý stroj, bez dobehnutia je ich 20.
    // Ideally one manifest and one page read; the margin is for a slow machine, without waitUntil there are 20.
    const pocet = await nacitane();
    assert.ok(pocet >= 2 && pocet <= 6, `${pocet} čítaní`);
    const dalsi = await get(adresa);
    assert.deepEqual([dalsi.status, dalsi.headers.get('ETag')], [200, `"${hash('kniznica', '/novinky/')}"`]);
    assert.equal(await nacitane(), pocet, 'ďalší návštevník číta z cache');
  });

  it('keeps preparing portals on the coming-soon page and fails closed without a manifest', async () => {
    const preparing = await get('https://ucebne.prometeum.app/');
    assert.match(preparing.body, /Učebne – pripravujeme/);
    const empty = await get('https://prazdny.prometeum.app/');
    assert.equal(empty.status, 503);
    assert.equal(empty.headers.get('Retry-After'), '120');
    assert.equal(empty.headers.get('Cache-Control'), 'no-store');
    assert.match(empty.body, /Stránka je dočasne nedostupná/);
    assertSecurityHeaders(empty, '503');
  });

  it('T20: an unreachable, slow, broken or oversized read through the reader is a 503 without details', async () => {
    const pred = (await citac()).zrusene;
    for (const slug of ['vypadok', 'pomaly', 'pretrhnuty', 'velky']) {
      const zaciatok = performance.now();
      const odpoved = await get(`https://${slug}.prometeum.app/`);
      const ms = performance.now() - zaciatok;
      assert.equal(odpoved.status, 503, slug);
      assert.equal(odpoved.headers.get('Retry-After'), '120');
      assert.equal(odpoved.headers.get('Cache-Control'), 'no-store');
      assert.doesNotMatch(odpoved.body, /detail|citac|r2\./i, slug);
      assertSecurityHeaders(odpoved, slug);
      // Limit 1,5 s platí pre volanie čítača aj telo; vložené oneskorenie je 5 s. / The 1.5 s limit covers the call.
      if (slug === 'pomaly') assert.ok(ms >= 1400 && ms < 5000, `${Math.round(ms)} ms`);
    }
    const { citania, zrusene } = await citac();
    assert.equal(zrusene - pred, 1, 'neprečítané telo priveľkého objektu sa zrušilo až v úložisku');
    // Odklad: hneď druhá požiadavka už čítač nevolá. / Back-off: the next request does not call the reader.
    for (const slug of ['vypadok', 'pomaly', 'pretrhnuty', 'velky']) assert.equal((await get(`https://${slug}.prometeum.app/`)).status, 503);
    assert.deepEqual((await citac()).citania, citania);
    // Porucha jedného portálu sa iného nedotkne. / A faulty portal does not affect another one.
    assert.equal((await get('https://kniznica.prometeum.app/')).status, 200);
    const zaznamy = server.getLogs().map(({ message }) => String(message));
    assert.ok(['citac: r2.error', 'tlac: r2.error', 'tlac: r2.timeout', 'tlac: object.tooLarge'].every((kod) => zaznamy.includes(kod)), JSON.stringify(zaznamy));
    assert.ok(zaznamy.every((zaznam) => /^(?:tlac|citac): [a-zA-Z0-9., ]+$/.test(zaznam)), JSON.stringify(zaznamy));
  });

  it('T22: only keys from the manifest reach the reader; HEAD, 304 and unknown paths read no object', async () => {
    await get('https://kniznica.prometeum.app/');
    await get('https://kniznica.prometeum.app/nic/');
    const pred = JSON.stringify((await citac()).citania);
    const cesta = '/cs/novinky/';
    const etag = `"${hash('kniznica', cesta)}"`;
    const head = await get(`https://kniznica.prometeum.app${cesta}`, { method: 'HEAD' });
    assert.deepEqual([head.status, head.body, head.headers.get('ETag')], [200, '', etag]);
    assert.equal((await get(`https://kniznica.prometeum.app${cesta}`, { headers: { 'If-None-Match': etag } })).status, 304);
    for (const zla of ['/../galeria/manifest.json', '/%2e%2e/galeria/', '/manifest.json', '/o/', `/o/${'a'.repeat(64)}.html`, '/_platforma/register.json', '/kniznica/manifest.json']) {
      assert.equal((await get(`https://kniznica.prometeum.app${zla}`)).status, 404, zla);
    }
    const { citania } = await citac();
    assert.equal(JSON.stringify(citania), pred, 'ani jedno čítanie navyše');
    for (const kluc of Object.keys(citania)) assert.match(kluc, /^[a-z]+\/(?:manifest\.json|o\/[0-9a-f]{64}\.[a-z]+)$/);
  });

  it('never accepts a write method on a printed portal', async () => {
    for (const method of ['PUT', 'POST', 'DELETE']) assert.equal((await get('https://kniznica.prometeum.app/novinky/', { method })).status, 405, method);
  });
});
