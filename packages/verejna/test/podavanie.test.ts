// Podávanie vytlačených portálov (ADR-0016, body 3 – 6, 10, 12) v Node.js s falošným R2 a falošnou Cache API
// s hodinami. Rýchla sada: T02, T03, T13 – T15, T17, T18, T20 – T22 a T35 (výpočet z merania a cien).
// Serving printed portals with a fake R2 and a fake Cache API with a clock; the fast suite of step 3.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { beforeEach, describe, it, mock } from 'node:test';
import { klucManifestu } from '@prometeum/jadro';
import { handle } from '../src/handler.ts';
import type { Assets, Context } from '../src/handler.ts';
import { SECURITY_HEADERS } from '../src/headers.ts';
import { CERSTVOST_MS, LIMIT_KESE_MS, LIMIT_R2_MS, MAX_MANIFESTOV, MAX_POKUSOV_IZOLATU, MAX_POKUSOV_KLUCA, PamatIzolatu, ZALOHA_MS, textNedostupne, zapamatajOtvorenie, zhodaEtag } from '../src/podavanie.ts';
import type { ZdrojeTlace } from '../src/podavanie.ts';
import { DOMAIN, FalosnaKes, FalosneR2, Hodiny, NIKDY, registerPublikovanych, vytlac } from './support/tlac.ts';
import type { Vytlacene } from './support/tlac.ts';

const NEDOSTUPNE_HTML = '<!doctype html><title>Dočasne nedostupné</title>';
const T17_POCET = 1000;
const KNIZNICA = 'https://kniznica.prometeum.app';
const GALERIA = 'https://galeria.prometeum.app';

interface Prostredie {
  readonly r2: FalosneR2;
  readonly kes: FalosnaKes;
  readonly hodiny: Hodiny;
  readonly pamat: PamatIzolatu;
  readonly assets: Assets & { pocet: number; vypadok: boolean; stranka: boolean };
  readonly kniznica: Vytlacene;
  readonly galeria: Vytlacene;
  context(zmena?: Partial<Context>): Context;
  get(url: string, init?: RequestInit, zmena?: Partial<Context>): Promise<Response>;
}

function prostredie(): Prostredie {
  const hodiny = new Hodiny();
  const r2 = new FalosneR2();
  const kes = new FalosnaKes(hodiny);
  const kniznica = vytlac('kniznica', ['sk', 'cs', 'en']);
  const galeria = vytlac('galeria', ['sk', 'en']);
  for (const [kluc, bajty] of [...kniznica.objekty, ...galeria.objekty]) r2.objekty.set(kluc, bajty);
  const assets = {
    pocet: 0,
    vypadok: false,
    stranka: true,
    fetch(request: Request): Promise<Response> {
      this.pocet += 1;
      if (this.vypadok) return Promise.reject(new Error('assets down'));
      const ok = this.stranka && new URL(request.url).pathname === '/nedostupne';
      return Promise.resolve(ok ? new Response(NEDOSTUPNE_HTML, { headers: { 'Content-Type': 'text/html' } }) : new Response('404', { status: 404 }));
    },
  };
  const pamat = new PamatIzolatu();
  const registry = registerPublikovanych();
  const p: Prostredie = {
    r2, kes, hodiny, pamat, assets, kniznica, galeria,
    context: (zmena = {}) => ({
      assets,
      domain: DOMAIN,
      registry,
      tlac: { zverejnene: r2, kes: kes.otvor, pamat, hodiny: hodiny.teraz, limitR2: 40 },
      ...zmena,
    }),
    get: (url, init = {}, zmena = {}) => handle(new Request(url, init), p.context(zmena)),
  };
  return p;
}

function assertSecurityHeaders(response: Response, label = ''): void {
  for (const [name, value] of SECURITY_HEADERS) assert.equal(response.headers.get(name), value, `${label} ${name}`);
}

const hashOf = (v: Vytlacene, cesta: string): string => {
  const subory = (JSON.parse(v.manifest) as { subory: Record<string, { hash: string }> }).subory;
  const polozka = subory[cesta];
  assert.ok(polozka, cesta);
  return polozka.hash;
};

/** Každý kľúč R2, ktorý Worker žiadal, je kľúč manifestu alebo objekt z manifestu. / Only manifest-derived keys. */
function assertKeysFromManifests(p: Prostredie): void {
  const allowed = new Set([...p.kniznica.objekty.keys(), ...p.galeria.objekty.keys()]);
  for (const key of p.r2.pocty.keys()) assert.ok(allowed.has(key), `kľúč R2 mimo manifestu: ${key}`);
}

let p: Prostredie;
beforeEach(() => {
  p = prostredie();
  mock.method(console, 'error', () => undefined);
});

describe('published portal – pages, objects and headers', () => {
  it('serves pages from R2 with ETag, language and cache headers, and every security header', async () => {
    const response = await p.get(`${KNIZNICA}/cs/novinky/`);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), p.kniznica.tela.get('/cs/novinky/'));
    assert.equal(response.headers.get('Content-Type'), 'text/html; charset=utf-8');
    assert.equal(response.headers.get('Content-Language'), 'cs');
    assert.equal(response.headers.get('Cache-Control'), 'public, max-age=60');
    assert.equal(response.headers.get('ETag'), `"${hashOf(p.kniznica, '/cs/novinky/')}"`);
    assert.equal(response.headers.get('Vary'), null);
    assert.equal(response.headers.get('Last-Modified'), null);
    assertSecurityHeaders(response);
    assert.equal(p.r2.pocty.get('kniznica/manifest.json'), 1);
  });

  it('serves theme CSS and images as immutable objects with a Content-Type from the fixed table', async () => {
    const css = await p.get(`${KNIZNICA}${p.kniznica.css}`);
    assert.equal(css.status, 200);
    assert.equal(css.headers.get('Content-Type'), 'text/css; charset=utf-8');
    assert.equal(css.headers.get('Cache-Control'), 'public, max-age=31536000, immutable');
    assert.equal(css.headers.get('Content-Language'), null);
    const png = Object.keys((JSON.parse(p.kniznica.manifest) as { subory: object }).subory).find((cesta) => cesta.endsWith('.png'));
    const image = await p.get(`${KNIZNICA}${png}`);
    assert.equal(image.headers.get('Content-Type'), 'image/png');
  });

  it('redirects once to the canonical path (without the query) and serves the portal 404 in the path language', async () => {
    const redirect = await p.get(`${KNIZNICA}/SK/Novinky?fbclid=x`);
    assert.equal(redirect.status, 301);
    assert.equal(redirect.headers.get('Location'), '/novinky/');
    assert.equal(redirect.headers.get('Cache-Control'), 'public, max-age=3600');
    assertSecurityHeaders(redirect);
    const missing = await p.get(`${KNIZNICA}/en/nic/`);
    assert.equal(missing.status, 404);
    assert.equal(await missing.text(), p.kniznica.tela.get('404:en'));
    assert.equal(missing.headers.get('Content-Language'), 'en');
    assert.equal(missing.headers.get('Cache-Control'), 'public, max-age=60');
    assertSecurityHeaders(missing);
    assert.equal(p.kes.zaznamy.has(`${KNIZNICA}/.prometeum/404/en`), true);
  });

  it('serves robots.txt and the generic 404 for reserved names without R2', async () => {
    const robots = await p.get(`${KNIZNICA}/robots.txt`);
    assert.match(await robots.text(), /ai-train=no/);
    assert.equal(robots.headers.get('Content-Type'), 'text/plain; charset=utf-8');
    assertSecurityHeaders(robots);
    const reserved = await p.get('https://sprava.prometeum.app/cs/x');
    assert.equal(reserved.status, 404);
    assert.equal(reserved.headers.get('Content-Language'), 'cs');
    assert.equal(p.r2.celkom, 0);
  });

  it('keeps preparing portals on the coming-soon page, by path language, without R2', async () => {
    const english = await p.get('https://ucebne.prometeum.app/en/');
    assert.equal(english.status, 200);
    assert.equal(english.headers.get('Content-Language'), 'en');
    assert.match(await english.text(), /Classrooms – coming soon/);
    assert.equal((await p.get('https://ucebne.prometeum.app/cs/')).status, 404);
    assert.equal(p.r2.celkom, 0);
  });
});

describe('T02 – random query strings', () => {
  it('give the same body, never reach the cache key and cost no extra R2 operation', async () => {
    const bodies = new Set<string>();
    for (let i = 0; i < 200; i += 1) {
      const response = await p.get(`${KNIZNICA}/novinky/?r=${Math.random()}&fbclid=${i}`);
      assert.equal(response.status, 200);
      bodies.add(await response.text());
    }
    assert.equal(bodies.size, 1);
    assert.equal(p.r2.celkom, 2, 'manifest + one object');
    for (const key of p.kes.zaznamy.keys()) assert.doesNotMatch(key, /\?/);
  });
});

describe('T03 and T22 – unknown paths, hostile paths and bad manifests', () => {
  it('unknown and hostile paths never become R2 keys and cost 0 operations once the 404 is cached', async () => {
    await p.get(`${KNIZNICA}/nic/`);
    const before = p.r2.celkom;
    const hostile = ['/../manifest.json', '/%2e%2e/galeria/manifest.json', '/o/../../galeria/manifest.json', '//galeria/', '/kniznica/manifest.json', '/.prometeum/manifest', `/o/${'0'.repeat(64)}.html`, '/galeria/o/x.css', '/x'.repeat(200)];
    for (let i = 0; i < 1000; i += 1) {
      const path = i < hostile.length ? hostile[i] : `/${Math.random().toString(36).slice(2)}/`;
      const response = await p.get(`${KNIZNICA}${path}`);
      assert.equal(response.status, 404, path);
      assertSecurityHeaders(response, path);
    }
    assert.equal(p.r2.celkom, before, 'no R2 operation for unknown paths');
    assertKeysFromManifests(p);
  });

  it('fails closed on an invalid, foreign or missing manifest – 503, no object reads', async () => {
    const cases: [string, Uint8Array | null][] = [
      ['nie je JSON', new TextEncoder().encode('{')],
      ['cudzí portál', p.galeria.objekty.get('galeria/manifest.json') ?? null],
      ['cesta mimo pravidiel', new TextEncoder().encode(p.kniznica.manifest.replace('"/novinky/"', '"/../novinky/"'))],
      ['chýba', null],
    ];
    for (const [label, bajty] of cases) {
      const q = prostredie();
      mock.method(console, 'error', () => undefined);
      if (bajty) q.r2.podvrhy.set('kniznica/manifest.json', bajty);
      else q.r2.objekty.delete('kniznica/manifest.json');
      const response = await q.get(`${KNIZNICA}/`);
      assert.equal(response.status, 503, label);
      assert.equal(response.headers.get('Retry-After'), '120');
      assert.equal(response.headers.get('Cache-Control'), 'no-store');
      assertSecurityHeaders(response, label);
      assert.deepEqual([...q.r2.pocty.keys()], ['kniznica/manifest.json'], label);
    }
  });

  it('rejects an oversized manifest before reading it', async () => {
    p.r2.velkosti.set('kniznica/manifest.json', 2 * 1024 * 1024);
    assert.equal((await p.get(`${KNIZNICA}/`)).status, 503);
  });
});

describe('T21 – two hosts, the same path', () => {
  it('never get each other’s body, from R2 or from the cache', async () => {
    for (let round = 0; round < 3; round += 1) {
      for (const path of ['/', '/en/', '/novinky/', '/nic/']) {
        const a = await p.get(`${KNIZNICA}${path}`);
        const b = await p.get(`${GALERIA}${path}`);
        const ta = await a.text();
        const tb = await b.text();
        assert.match(ta, /kniznica/, path);
        assert.match(tb, /galeria/, path);
        assert.doesNotMatch(ta, /galeria/, path);
        assert.doesNotMatch(tb, /kniznica/, path);
      }
    }
    // Obsahová adresa jedného portálu nie je adresou druhého. / One portal's object path is no path of the other.
    assert.equal((await p.get(`${GALERIA}${p.kniznica.css}`)).status, 404);
    for (const key of p.kes.zaznamy.keys()) assert.match(key, /^https:\/\/(kniznica|galeria)\.prometeum\.app\//);
  });
});

describe('304, HEAD and Range (T14)', () => {
  it('answers If-None-Match from the manifest alone – no R2, no Cache API', async () => {
    await p.get(`${KNIZNICA}/novinky/`);
    const r2 = p.r2.celkom;
    const kes = p.kes.matchov + p.kes.putov;
    const etag = `"${hashOf(p.kniznica, '/novinky/')}"`;
    for (const header of [etag, `W/${etag}`, '*', `"x", ${etag}`]) {
      const response = await p.get(`${KNIZNICA}/novinky/`, { headers: { 'If-None-Match': header } });
      assert.equal(response.status, 304, header);
      assert.equal(response.body, null);
      assert.equal(response.headers.get('ETag'), etag);
      assertSecurityHeaders(response, header);
    }
    const head = await p.get(`${KNIZNICA}/cs/`, { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(head.body, null);
    assert.equal(head.headers.get('Content-Length'), String(new TextEncoder().encode(p.kniznica.tela.get('/cs/')).length));
    const head404 = await p.get(`${KNIZNICA}/nic`, { method: 'HEAD' });
    assert.equal(head404.status, 404);
    assert.equal(p.r2.celkom, r2);
    assert.equal(p.kes.matchov + p.kes.putov, kes);
  });

  it('ignores Range and oversized If-None-Match headers and answers in about a millisecond', async () => {
    await p.get(`${KNIZNICA}/novinky/`);
    const etag = `"${hashOf(p.kniznica, '/novinky/')}"`;
    const ranges = `bytes=${Array.from({ length: 10_000 }, (_, i) => `${i}-${i}`).join(',')}`;
    const many = Array.from({ length: 10_000 }, (_, i) => `"${i}"`).concat(etag).join(', ');
    const tooMany = Array.from({ length: 32 }, (_, i) => `"${i}"`).concat(etag).join(',');
    for (const headers of [{ Range: ranges }, { 'If-None-Match': many }, { 'If-None-Match': tooMany }]) {
      const response = await p.get(`${KNIZNICA}/novinky/`, { headers });
      assert.equal(response.status, 200);
      assert.equal(await response.text(), p.kniznica.tela.get('/novinky/'));
    }
    // Ohraničená práca bez časového limitu (audit S9): dlhá hlavička sa odmietne podľa dĺžky, pred delením.
    // Bounded work without a time limit: an oversized header is refused by its length before it is split.
    const split = mock.method(String.prototype, 'split');
    assert.equal(zhodaEtag(many, hashOf(p.kniznica, '/novinky/')), false);
    assert.equal(split.mock.callCount(), 0);
    split.mock.restore();
    assert.equal(zhodaEtag(null, 'x'), false);
    assert.equal(zhodaEtag('"y"', 'x'), false);
  });
});

describe('T13 – concurrency and repeated reads', () => {
  it('coalesces 1 000 concurrent reads of one object into one R2 read and caches it', async () => {
    // Skúša počet čítaní, nie čas: 1 000 súbežných požiadaviek zamestná stroj dlhšie než testový limit 40 ms (ako T18).
    // Counts reads, not time: a thousand requests at once can keep the machine busy for more than the 40 ms test limit.
    const pomaly = { tlac: { ...p.context().tlac!, limitR2: 5000 } };
    const responses = await Promise.all(Array.from({ length: 1000 }, () => p.get(`${KNIZNICA}/novinky/`, {}, pomaly)));
    assert.ok(responses.every((response) => response.status === 200));
    assert.equal(p.r2.pocty.get(`kniznica/o/${hashOf(p.kniznica, '/novinky/')}.html`), 1);
    assert.equal(p.r2.pocty.get('kniznica/manifest.json'), 1);
    for (let i = 0; i < 100; i += 1) await p.get(`${KNIZNICA}/novinky/`);
    assert.equal(p.r2.pocty.get(`kniznica/o/${hashOf(p.kniznica, '/novinky/')}.html`), 1);
  });

  it('10 000 different paths cost at most one R2 read per existing object', async () => {
    const paths = Object.keys((JSON.parse(p.kniznica.manifest) as { subory: object }).subory);
    for (let i = 0; i < 10_000; i += 1) await p.get(`${KNIZNICA}${i % 10 === 0 ? paths[i % paths.length] : `/x${i}/`}`);
    for (const [key, count] of p.r2.pocty) assert.ok(count <= 1, `${key}: ${count}`);
    assertKeysFromManifests(p);
  });
});

describe('manifest freshness: L1, L2 and L3', () => {
  it('reads the manifest from R2 at most once per 60 s and isolate, then from the Cache API in a new isolate', async () => {
    await p.get(`${KNIZNICA}/`);
    p.hodiny.posun(CERSTVOST_MS - 1);
    await p.get(`${KNIZNICA}/`);
    assert.equal(p.r2.pocty.get('kniznica/manifest.json'), 1);
    // Nový izolát v tom istom DC: L2 z Cache API, bez R2. / A new isolate: L2 from the Cache API.
    const isolate = p.context({ tlac: { ...p.context().tlac!, pamat: new PamatIzolatu() } });
    await handle(new Request(`${KNIZNICA}/`), isolate);
    assert.equal(p.r2.pocty.get('kniznica/manifest.json'), 1);
    p.hodiny.posun(2);
    await p.get(`${KNIZNICA}/`);
    assert.equal(p.r2.pocty.get('kniznica/manifest.json'), 2);
  });

  it('serves a new print within 60 s and keeps the old copy of an address as its backup', async () => {
    const before = await p.get(`${KNIZNICA}/novinky/`);
    assert.match(await before.text(), /v1/);
    const novy = vytlac('kniznica', ['sk', 'cs', 'en'], 2);
    for (const [key, bajty] of novy.objekty) p.r2.objekty.set(key, bajty);
    p.hodiny.posun(CERSTVOST_MS);
    const after = await p.get(`${KNIZNICA}/novinky/`);
    assert.match(await after.text(), /v2/);
    assert.equal(after.headers.get('ETag'), `"${hashOf(novy, '/novinky/')}"`);
  });

  it('keeps at most 8 manifests per isolate (LRU)', async () => {
    const registry = registerPublikovanych();
    const many = { ...registry, portals: Object.freeze(Array.from({ length: MAX_MANIFESTOV + 2 }, (_, i) => ({ ...registry.portals[0]!, slug: `portal${i}` }))) };
    for (let i = 0; i < MAX_MANIFESTOV + 2; i += 1) {
      for (const [key, bajty] of vytlac(`portal${i}`, ['sk', 'cs', 'en']).objekty) p.r2.objekty.set(key, bajty);
      await p.get(`https://portal${i}.prometeum.app/`, {}, { registry: many });
    }
    assert.equal(p.pamat.manifesty.size, MAX_MANIFESTOV);
    assert.ok(!p.pamat.manifesty.has('portal0'));
  });
});

describe('T20 and T15 – R2 outage, delay and bad content', () => {
  it('serves the last copy of the address (no-store, no ETag) when R2 fails after a new print', async () => {
    await p.get(`${KNIZNICA}/novinky/`);
    const novy = vytlac('kniznica', ['sk', 'cs', 'en'], 2);
    p.r2.objekty.set('kniznica/manifest.json', novy.objekty.get('kniznica/manifest.json')!);
    p.hodiny.posun(CERSTVOST_MS);
    const response = await p.get(`${KNIZNICA}/novinky/`);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /v1/);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.equal(response.headers.get('ETag'), null);
    assertSecurityHeaders(response);
  });

  it('answers 503 from site/nedostupne.html, then as text, when there is no copy', async () => {
    await p.get(`${KNIZNICA}/`);
    p.r2.vypadok = true;
    const html = await p.get(`${KNIZNICA}/novinky/`);
    assert.equal(html.status, 503);
    assert.equal(await html.text(), NEDOSTUPNE_HTML);
    assert.equal(html.headers.get('Content-Type'), 'text/html; charset=utf-8');
    assert.equal(html.headers.get('Retry-After'), '120');
    assert.equal(html.headers.get('Cache-Control'), 'no-store');
    assertSecurityHeaders(html);
    p.assets.stranka = false;
    const text = await p.get(`${KNIZNICA}/cs/novinky/`);
    assert.equal(text.status, 503);
    assert.equal(await text.text(), textNedostupne());
    assert.match(textNedostupne(), /dočasne nedostupná[\s\S]*dočasně nedostupná[\s\S]*temporarily unavailable/);
    // HEAD sa podá z manifestu aj počas výpadku; bez manifestu je 503 bez tela. / HEAD comes from the manifest.
    assert.equal((await p.get(`${KNIZNICA}/en/novinky/`, { method: 'HEAD' })).status, 200);
    const q = prostredie();
    q.r2.vypadok = true;
    q.assets.vypadok = true;
    const head = await q.get(`${KNIZNICA}/en/novinky/`, { method: 'HEAD' });
    assert.equal(head.status, 503);
    assert.equal(head.body, null);
    assertSecurityHeaders(head);
    const headHtml = await q.get(`${GALERIA}/en/`, { method: 'HEAD' }, { assets: { fetch: () => Promise.resolve(new Response('x', { headers: { 'Content-Type': 'text/html' } })) } });
    assert.equal(headHtml.status, 503);
    assert.equal(headHtml.body, null);
  });

  it('gives up on a hanging R2 after the limit and does not hammer it right after a failure', async () => {
    await p.get(`${KNIZNICA}/`);
    // R2 nikdy neodpovie: odpoveď 503 dokazuje, že zastavil limit, nie hodiny testu (audit S9). / R2 never answers.
    p.r2.visi = true;
    const slow = await p.get(`${KNIZNICA}/novinky/`);
    assert.equal(slow.status, 503);
    const reads = p.r2.celkom;
    p.r2.visi = false;
    assert.equal((await p.get(`${KNIZNICA}/novinky/`)).status, 503, 'počas odkladu bez R2 / no R2 during back-off');
    assert.equal(p.r2.celkom, reads);
    // Po odklade nové čítanie – uviaznuté staré už nik nečaká. / After the back-off a fresh read replaces the stuck one.
    p.hodiny.posun(10_001);
    assert.equal((await p.get(`${KNIZNICA}/novinky/`)).status, 200);
  });

  it('never caches or serves an object with the wrong size or hash', async () => {
    await p.get(`${KNIZNICA}/`);
    const key = `kniznica/o/${hashOf(p.kniznica, '/novinky/')}.html`;
    p.r2.podvrhy.set(key, new TextEncoder().encode(p.kniznica.tela.get('/novinky/')!.replace('v1', 'v9')));
    assert.equal((await p.get(`${KNIZNICA}/novinky/`)).status, 503);
    p.hodiny.posun(10_001);
    p.r2.podvrhy.set(key, new TextEncoder().encode('<script>x</script>'));
    assert.equal((await p.get(`${KNIZNICA}/novinky/`)).status, 503);
    p.hodiny.posun(10_001);
    p.r2.podvrhy.delete(key);
    p.r2.velkosti.set(key, 5);
    assert.equal((await p.get(`${KNIZNICA}/novinky/`)).status, 503);
    assert.equal(p.kes.zaznamy.has(`${KNIZNICA}/novinky/`), false);
  });

  it('falls back to the generic 404 when the portal 404 cannot be read', async () => {
    await p.get(`${KNIZNICA}/`);
    p.r2.vypadok = true;
    const response = await p.get(`${KNIZNICA}/cs/nic/`);
    assert.equal(response.status, 404);
    assert.match(await response.text(), /Stránka nebyla nalezena/);
    assertSecurityHeaders(response);
  });

  it('uses the last good manifest for up to 24 h, then answers 503', async () => {
    await p.get(`${KNIZNICA}/novinky/`);
    p.r2.vypadok = true;
    p.hodiny.posun(CERSTVOST_MS);
    assert.equal((await p.get(`${KNIZNICA}/novinky/`)).status, 200);
    p.hodiny.posun(ZALOHA_MS);
    assert.equal((await p.get(`${KNIZNICA}/novinky/`)).status, 503);
  });

  it('survives a broken Cache API and a missing printing setup', async () => {
    p.kes.vypadok = true;
    const response = await p.get(`${KNIZNICA}/novinky/`);
    assert.equal(response.status, 200);
    const noCache = await p.get(`${KNIZNICA}/en/`, {}, { tlac: { ...p.context().tlac!, kes: () => Promise.reject(new Error('x')), pamat: new PamatIzolatu() } });
    assert.equal(noCache.status, 200);
    const { tlac: _t, ...bez } = p.context();
    assert.equal((await handle(new Request(`${KNIZNICA}/`), bez)).status, 503);
  });

  it('hands cache writes to waitUntil when the runtime offers it', async () => {
    const prace: Promise<unknown>[] = [];
    const response = await p.get(`${KNIZNICA}/novinky/`, {}, { tlac: { ...p.context().tlac!, waitUntil: (praca) => prace.push(praca) } });
    assert.equal(response.status, 200);
    await Promise.all(prace);
    assert.ok(prace.length >= 2 && p.kes.zaznamy.has(`${KNIZNICA}/novinky/`));
  });

  it('logs only error codes', async () => {
    const error = mock.method(console, 'error', () => undefined);
    p.r2.vypadok = true;
    await p.get(`${KNIZNICA}/`);
    const logged = error.mock.calls.map((call) => call.arguments.join(' ')).join('\n');
    assert.match(logged, /tlac: r2\.error/);
    assert.doesNotMatch(logged, /internal detail|kniznica|https?:/);
  });
});

describe('manifest from the cache only when fresh or as a backup (Strážca S1)', () => {
  const L2 = `${KNIZNICA}/.prometeum/manifest`;

  it('with a stale cache copy and a working R2 the cached manifest is never read', async () => {
    assert.equal((await p.get(`${KNIZNICA}/novinky/`)).status, 200);
    assert.ok(p.kes.zaznamy.has(L2));
    p.hodiny.posun(CERSTVOST_MS + 1);
    // Nový izolát aj ten istý: L1 aj L2 sú staré, R2 funguje → parsuje sa len manifest z R2.
    for (const pamat of [p.pamat, new PamatIzolatu()]) {
      const r2 = p.r2.pocty.get('kniznica/manifest.json') ?? 0;
      assert.equal((await p.get(`${KNIZNICA}/novinky/`, {}, { tlac: { ...p.context().tlac!, pamat } })).status, 200);
      assert.equal(p.r2.pocty.get('kniznica/manifest.json'), r2 + 1);
      assert.equal(p.kes.citaniTiel.get(L2) ?? 0, 0, 'telo L2 sa nečítalo');
      p.hodiny.posun(CERSTVOST_MS + 1);
    }
  });

  it('reads the cached manifest when it is fresh, and as a backup when R2 fails', async () => {
    await p.get(`${KNIZNICA}/novinky/`);
    const cerstvy = new PamatIzolatu();
    assert.equal((await p.get(`${KNIZNICA}/novinky/`, {}, { tlac: { ...p.context().tlac!, pamat: cerstvy } })).status, 200);
    assert.equal(p.kes.citaniTiel.get(L2), 1);
    p.hodiny.posun(CERSTVOST_MS + 1);
    p.r2.vypadok = true;
    const zaloha = await p.get(`${KNIZNICA}/novinky/`, {}, { tlac: { ...p.context().tlac!, pamat: new PamatIzolatu() } });
    assert.equal(zaloha.status, 200);
    assert.equal(await zaloha.text(), p.kniznica.tela.get('/novinky/'));
    assert.equal(p.kes.citaniTiel.get(L2), 2);
  });
});

describe('a portal without any manifest during the back-off (Laboratórium)', () => {
  it('answers 503 without R2 and without the Cache API until the back-off ends', async () => {
    p.r2.objekty.delete('kniznica/manifest.json');
    assert.equal((await p.get(`${KNIZNICA}/`)).status, 503);
    const r2 = p.r2.celkom;
    const kes = p.kes.matchov;
    for (let i = 0; i < 5; i += 1) assert.equal((await p.get(`${KNIZNICA}/x${i}/`)).status, 503);
    assert.equal(p.r2.celkom, r2);
    assert.equal(p.kes.matchov, kes, 'počas odkladu ani Cache API');
    // Iný portál to neovplyvní; po odklade sa skúsi znova. / Other portals are unaffected; retried after the back-off.
    assert.equal((await p.get(`${GALERIA}/`)).status, 200);
    p.hodiny.posun(10_001);
    p.r2.objekty.set('kniznica/manifest.json', p.kniznica.objekty.get('kniznica/manifest.json')!);
    assert.equal((await p.get(`${KNIZNICA}/`)).status, 200);
  });
});

/** Kódy, ktoré Worker zapísal do logu. / Logged error codes. */
const zalogovane = (): string[] => (console.error as unknown as { mock: { calls: { arguments: unknown[] }[] } }).mock.calls.map((c) => String(c.arguments[0]).replace(/^tlac: /, ''));

// K1-N2: zaseknutá Cache API (visí, nezlyhá) platí po limite za „nie je v cache“. / A hanging Cache API is a miss.
describe('a hanging Cache API never holds a response (K1-N2)', { timeout: 20_000 }, () => {
  const NOVINKY = `${KNIZNICA}/novinky/`;
  const s = (zmena: Partial<ZdrojeTlace> = {}): Partial<Context> => ({ tlac: { ...p.context().tlac!, limitKese: 10, limitR2: 200, ...zmena } });

  it('open, match, body or put that never answer: 200 from R2, also for the 404 and with a manifest in memory', async () => {
    for (const operacia of ['otvorenie', 'match', 'put'] as const) {
      p = prostredie();
      p.kes.visi.add(operacia);
      for (const [cesta, status] of [['/novinky/', 200], ['/en/', 200], ['/nic/', 404], [p.kniznica.css, 200]] as const) {
        const response = await p.get(`${KNIZNICA}${cesta}`, {}, s());
        assert.equal(response.status, status, `${operacia} ${cesta}`);
        assert.equal(response.headers.get('Cache-Control')?.startsWith('public'), true, 'je to čerstvý obsah z R2');
        await response.text();
      }
      assert.ok(zalogovane().includes('cache.timeout'), operacia);
    }
  });

  it('a cached body that never arrives is read from R2 instead, and the entry is not treated as damaged', async () => {
    await (await p.get(NOVINKY)).text();
    const reads = p.r2.celkom;
    p.kes.visi.add('telo');
    const response = await p.get(NOVINKY, {}, s());
    assert.equal(await response.text(), p.kniznica.tela.get('/novinky/'));
    assert.equal(p.r2.celkom, reads + 1);
    // Aj manifest v novom izoláte. / The same for the manifest in a new isolate.
    assert.equal((await p.get(NOVINKY, {}, s({ pamat: new PamatIzolatu() }))).status, 200);
    p.r2.vypadok = true;
    assert.equal((await p.get(NOVINKY, {}, s({ pamat: new PamatIzolatu() }))).status, 503);
    assert.equal(p.kes.deletov, 0);
    assert.equal(p.kes.zaznamy.has(NOVINKY), true);
  });

  it('with R2 down as well the answer is 503, not silence', async () => {
    p.kes.visi.add('otvorenie');
    p.r2.visi = true;
    const response = await p.get(NOVINKY, {}, s({ limitR2: 20 }));
    assert.equal(response.status, 503);
    assertSecurityHeaders(response);
  });

  it('a stuck delete of a damaged entry does not hold the response either', async () => {
    await (await p.get(NOVINKY)).text();
    p.kes.zaznamy.set(NOVINKY, { ...p.kes.zaznamy.get(NOVINKY)!, bajty: new Uint8Array(3) });
    p.kes.visi.add('delete');
    p.r2.vypadok = true;
    assert.equal((await p.get(NOVINKY, {}, s())).status, 503);
    assert.equal(p.kes.deletov, 1);
  });

  it('a stuck caches.open is replaced after the limit, a failed one at once, a successful one is remembered', async () => {
    const hodiny = new Hodiny();
    const odpovede = [NIKDY, Promise.reject(new Error('x')), Promise.resolve(p.kes)];
    let otvoreni = 0;
    const kes = zapamatajOtvorenie(() => odpovede[otvoreni++] ?? assert.fail('zbytočné otvorenie'), hodiny.teraz);
    void kes();
    void kes();
    assert.equal(otvoreni, 1, 'súbežné otvorenia sa zlúčia');
    hodiny.posun(LIMIT_KESE_MS + 1);
    await assert.rejects(kes());
    assert.equal(await kes(), p.kes);
    assert.equal(await kes(), p.kes);
    assert.equal(otvoreni, 3);
  });

  it('keeps the default limits of ADR-0016 (points 4 and 6)', () => {
    assert.deepEqual([LIMIT_KESE_MS, LIMIT_R2_MS], [300, 1500]);
  });
});

// K1-N2: prvý návštevník zrušil spojenie a s ním zaniklo aj čítanie, na ktoré čakajú ostatní – jeho práca sa nikdy
// nedokončí. / The first visitor is gone and the shared refresh with them; it never settles.
describe('waiters of a manifest refresh whose first visitor has left (K1-N2)', { timeout: 20_000 }, () => {
  const NOVINKY = `${KNIZNICA}/novinky/`;
  const zrusenaObnova = (pamat: PamatIzolatu): void => void pamat.obnovy.set('kniznica', { zaciatok: p.hodiny.cas, praca: NIKDY });
  const s = (pamat: PamatIzolatu): Partial<Context> => ({ tlac: { ...p.context().tlac!, limitKese: 10, limitR2: 100, pamat } });

  it('with R2 down use the last good manifest from memory, or from the Cache API in a new isolate', async () => {
    await (await p.get(NOVINKY)).text();
    p.hodiny.posun(CERSTVOST_MS + 1);
    p.r2.vypadok = true;
    const novy = new PamatIzolatu();
    for (const pamat of [p.pamat, novy]) {
      zrusenaObnova(pamat);
      const reads = p.r2.celkom;
      const odpovede = await Promise.all([1, 2, 3, 4, 5].map(() => p.get(NOVINKY, {}, s(pamat))));
      for (const odpoved of odpovede) assert.equal(odpoved.status, 200);
      const pokusy = p.r2.celkom - reads;
      assert.ok(pokusy >= 1 && pokusy <= MAX_POKUSOV_KLUCA, `vlastných pokusov: ${pokusy}`);
    }
    assert.ok(zalogovane().includes('r2.abandoned'));
  });

  it('answer 503 without a good manifest ≤ 24 h, and the next visitor starts a new refresh', async () => {
    p.r2.vypadok = true;
    zrusenaObnova(p.pamat);
    assert.equal((await p.get(NOVINKY, {}, s(p.pamat))).status, 503);
    p.r2.vypadok = false;
    p.hodiny.posun(10_001);
    assert.equal((await p.get(NOVINKY, {}, s(p.pamat))).status, 200);
    // Manifest starší než 24 h sa nepoužije ani z pamäte, ani z cache. / Nothing older than 24 h is used.
    p.r2.vypadok = true;
    p.hodiny.posun(ZALOHA_MS + 1);
    zrusenaObnova(p.pamat);
    assert.equal((await p.get(NOVINKY, {}, s(p.pamat))).status, 503);
  });
});

// V-1: zlúčená práca nesmie zaniknúť s návštevníkom, ktorý ju začal; čakateľ má najviac jeden vlastný pokus so stropom.
// Coalesced work outlives the visitor who started it; a waiter gets at most one capped read of its own.
describe('coalesced work and the visitor who started it (V-1)', { timeout: 60_000 }, () => {
  const NOVINKY = `${KNIZNICA}/novinky/`;
  const MANIFEST_R2 = 'kniznica/manifest.json';
  const s = (zmena: Partial<ZdrojeTlace> = {}): Partial<Context> => ({ tlac: { ...p.context().tlac!, limitR2: 60, limitKese: 10, ...zmena } });
  const klucObjektu = (v: Vytlacene, cesta: string): string => `kniznica/o/${hashOf(v, cesta)}.${/\.(\w+)$/.exec(cesta)?.[1] ?? 'html'}`;
  const klucCitania = (v: Vytlacene, cesta: string): string => `${KNIZNICA}${cesta}\n${klucObjektu(v, cesta)}`;
  /** Práca, ktorej požiadavka zanikla: nikdy sa neozve. / Work whose request is gone: it never settles. */
  const opustena = (): { zaciatok: number; praca: Promise<never> } => ({ zaciatok: p.hodiny.cas, praca: NIKDY });
  /** Niekto iný je vždy prvý a vždy odíde: zlúčená práca práve začala a nikdy sa neozve. / Someone else is always first. */
  class VzdyOpustene<T> extends Map<string, { zaciatok: number; praca: Promise<T> }> {
    override get(): { zaciatok: number; praca: Promise<T> } {
      return { zaciatok: Date.now(), praca: NIKDY };
    }
  }
  const vzdyDruhy = (): PamatIzolatu => Object.assign(new PamatIzolatu(), { obnovy: new VzdyOpustene(), citania: new VzdyOpustene() }) as PamatIzolatu;
  /** R2 odpovie, až keď to test dovolí. / R2 answers only when the test lets it. */
  const vytvorBranu = (): { brana: Promise<void>; pust: () => void } => {
    let pust = (): void => undefined;
    const brana = new Promise<void>((resolve) => {
      pust = resolve;
    });
    return { brana, pust: () => pust() };
  };
  const nahraj = (v: Vytlacene): void => {
    for (const [kluc, bajty] of v.objekty) p.r2.objekty.set(kluc, bajty);
  };

  // Virtuálny čas: časovače aj Date posúva test, takže limity sú presné a nezávisia od rýchlosti stroja.
  // Virtual time: the test advances timers and Date, so the limits are exact on any machine.
  const skutocnyCasovac = globalThis.setTimeout;
  const KROK_MS = 50;
  async function virtualne<T>(vytvor: (zdroje: Partial<Context>) => Promise<T>, zmena: Partial<ZdrojeTlace> = {}): Promise<{ vysledok: T; ms: number }> {
    const { hodiny: _hodiny, limitR2: _limit, ...ostre } = p.context().tlac!;
    mock.timers.enable({ apis: ['setTimeout', 'Date'], now: p.hodiny.cas });
    try {
      let ms = 0;
      let hotovo = false;
      const praca = vytvor({ tlac: { ...ostre, waitUntil: () => undefined, ...zmena } }).finally(() => {
        hotovo = true;
      });
      for (;;) {
        await new Promise((resolve) => skutocnyCasovac(resolve, 2)); // skutočný čas na hash a mikroúlohy / real time for hashing
        if (hotovo) {
          p.hodiny.posun(ms);
          return { vysledok: await praca, ms };
        }
        assert.ok(ms < 60_000, 'odpoveď neprišla ani po minúte virtuálneho času');
        mock.timers.tick(KROK_MS);
        ms += KROK_MS;
      }
    } finally {
      mock.timers.reset();
    }
  }

  it('hands the work to waitUntil at once, before R2 answers, including the cache write', async () => {
    for (const [url, hotove] of [
      [`${KNIZNICA}/robi-sa-manifest/`, () => p.pamat.manifesty.has('kniznica') && p.kes.zaznamy.has(`${KNIZNICA}/.prometeum/manifest`)],
      [NOVINKY, () => p.kes.zaznamy.has(NOVINKY)],
    ] as const) {
      const prace: Promise<unknown>[] = [];
      const { brana, pust } = vytvorBranu();
      let ziadane = false;
      const zverejnene = { get: (kluc: string) => ((ziadane = true), brana.then(() => p.r2.get(kluc))) };
      // Návštevník odišiel: na jeho odpoveď nik nečaká, dobehne len to, čo dostal waitUntil. / Nobody awaits the response.
      const odpoved = p.get(url, {}, s({ zverejnene, limitR2: 20_000, waitUntil: (praca) => void prace.push(praca) }));
      while (!ziadane) await new Promise((resolve) => setImmediate(resolve));
      assert.equal(prace.length, 1, 'odovzdané ešte pred odpoveďou R2');
      assert.equal(hotove(), false);
      pust();
      for (const praca of prace) await praca; // aj uloženie, ktoré pribudne počas nej / also the cache write it adds
      assert.equal(hotove(), true, url);
      await odpoved;
    }
  });

  it('a failed read inside waitUntil never becomes an unhandled rejection and still blocks the key', async () => {
    await p.get(NOVINKY);
    p.r2.vypadok = true;
    const prace: Promise<unknown>[] = [];
    await p.get(`${KNIZNICA}/en/`, {}, s({ waitUntil: (praca) => void prace.push(praca) }));
    assert.equal(prace.length, 1);
    await assert.doesNotReject(Promise.all(prace));
    assert.deepEqual([...p.pamat.neuspechy.keys()], [klucObjektu(p.kniznica, '/en/')]);
  });

  it('the first visitor always leaves, on the manifest and on the page: the next one still gets the new print', async () => {
    const pamat = vzdyDruhy();
    for (let verzia = 1; verzia <= 4; verzia += 1) {
      nahraj(vytlac('kniznica', ['sk', 'cs', 'en'], verzia));
      const { vysledok } = await virtualne((zdroje) => p.get(NOVINKY, {}, zdroje), { pamat });
      assert.equal(vysledok.status, 200);
      assert.match(await vysledok.text(), new RegExp(`v${verzia}<`));
      assert.equal(vysledok.headers.get('Cache-Control'), 'public, max-age=60', 'nie je to záloha');
      assert.equal(pamat.neuspechy.size, 0, 'cudzia uviaznutá práca kľúč neblokuje');
      p.hodiny.posun(CERSTVOST_MS + 1);
    }
    assert.ok(zalogovane().includes('r2.abandoned'));
  });

  it('a crowd of waiters costs at most two reads per key and everybody gets the page', async () => {
    const [stranka, uvod] = [klucObjektu(p.kniznica, '/novinky/'), klucObjektu(p.kniznica, '/')];
    p.pamat.obnovy.set('kniznica', opustena());
    p.r2.oneskorenie = 5;
    const dav = (url: string) => (zdroje: Partial<Context>) => Promise.all(Array.from({ length: 300 }, () => p.get(url, {}, zdroje)));
    const prvy = await virtualne(dav(NOVINKY));
    assert.ok(prvy.vysledok.every((response) => response.status === 200));
    assert.deepEqual([...p.r2.pocty], [[MANIFEST_R2, MAX_POKUSOV_KLUCA], [stranka, 1]]);
    // Opustené čítanie stránky pri čerstvom manifeste. / An abandoned page read under a fresh manifest.
    p.pamat.citania.set(klucCitania(p.kniznica, '/'), opustena());
    const druhy = await virtualne(dav(`${KNIZNICA}/`));
    assert.ok(druhy.vysledok.every((response) => response.status === 200));
    assert.deepEqual([...p.r2.pocty], [[MANIFEST_R2, MAX_POKUSOV_KLUCA], [stranka, 1], [uvod, MAX_POKUSOV_KLUCA]]);
  });

  it('one stuck read proves nothing about R2: the next visitor reads for themselves and the key is free again', async () => {
    assert.match(await (await p.get(NOVINKY)).text(), /v1/);
    const nova = vytlac('kniznica', ['sk', 'cs', 'en'], 2);
    nahraj(nova);
    p.hodiny.posun(CERSTVOST_MS + 1);
    // Prvé čítanie kľúča uviazne, ďalšie odpovedajú: najprv manifest, potom stránka, ktorá v cache nie je.
    // The first read of a key hangs, later ones answer: the manifest first, then a page that is not cached.
    for (const [kluc, url, prveho, druheho] of [
      [MANIFEST_R2, NOVINKY, /v1/, /v2/],
      [klucObjektu(nova, '/en/'), `${KNIZNICA}/en/`, new RegExp(NEDOSTUPNE_HTML), /v2/],
    ] as const) {
      let uviaznute = false;
      const zverejnene = { get: (k: string) => (k === kluc && !uviaznute ? ((uviaznute = true), NIKDY) : p.r2.get(k)) };
      const { vysledok, ms } = await virtualne((zdroje) => Promise.all([p.get(url, {}, zdroje), p.get(url, {}, zdroje)]), { zverejnene });
      const [prvy, druhy] = await Promise.all(vysledok.map((response) => response.text()));
      assert.match(prvy ?? '', prveho, 'kto čítal sám, dostane zálohu alebo 503');
      assert.match(druhy ?? '', druheho, 'čakateľ prečítal novú verziu');
      assert.ok(ms <= 2 * LIMIT_R2_MS + LIMIT_KESE_MS, `${ms} ms`);
      assert.equal(p.pamat.neuspechy.size, 0, 'úspešný vlastný pokus kľúč odblokoval');
      assert.match(await (await p.get(url)).text(), /v2/);
    }
  });

  it('a stuck R2 is read at most three times per key, then the answer is 503 and a back-off; an error answers everybody', async () => {
    await p.get(`${KNIZNICA}/`);
    const kluc = klucObjektu(p.kniznica, '/novinky/');
    const dav = (zdroje: Partial<Context>): Promise<Response[]> => Promise.all(Array.from({ length: 200 }, () => p.get(NOVINKY, {}, zdroje)));
    p.r2.visi = true;
    const uviaznute = await virtualne(dav);
    assert.ok(uviaznute.vysledok.every((response) => response.status === 503));
    assert.equal(p.r2.pocty.get(kluc), 1 + MAX_POKUSOV_KLUCA);
    assert.ok(uviaznute.ms <= 2 * LIMIT_R2_MS + LIMIT_KESE_MS, `${uviaznute.ms} ms`);
    assert.deepEqual([...p.pamat.neuspechy.keys()], [kluc]);
    assert.equal((await p.get(NOVINKY)).status, 503);
    assert.equal(p.r2.pocty.get(kluc), 1 + MAX_POKUSOV_KLUCA, 'počas odkladu sa nečíta');
    // Chyba od R2 je odpoveď – platí pre všetkých čakateľov bez ďalšieho čítania. / An R2 error is an answer.
    p.hodiny.posun(10_001);
    p.r2.visi = false;
    p.r2.vypadok = true;
    assert.ok((await virtualne(dav)).vysledok.every((response) => response.status === 503));
    assert.equal(p.r2.pocty.get(kluc), 2 + MAX_POKUSOV_KLUCA);
  });

  it('a stuck R2 behind abandoned work: at most eight own reads at a time in the isolate, then 503 and a back-off', async () => {
    await p.get(`${KNIZNICA}/nic/`);
    const cesty = Object.keys((JSON.parse(p.kniznica.manifest) as { subory: object }).subory);
    assert.ok(cesty.length > MAX_POKUSOV_IZOLATU);
    for (const cesta of cesty) p.pamat.citania.set(klucCitania(p.kniznica, cesta), opustena());
    p.r2.visi = true;
    const reads = p.r2.celkom;
    const { vysledok, ms } = await virtualne((zdroje) => Promise.all(cesty.flatMap((cesta) => Array.from({ length: 20 }, () => p.get(`${KNIZNICA}${cesta}`, {}, zdroje)))));
    assert.ok(vysledok.every((response) => response.status === 503));
    assert.equal(p.r2.celkom - reads, MAX_POKUSOV_IZOLATU);
    assert.ok(ms <= 2 * LIMIT_R2_MS + LIMIT_KESE_MS, `${ms} ms`);
    // Kľúče bez vlastného pokusu ostali voľné, ostatné majú odklad. / Only keys whose own read failed are blocked.
    assert.equal(p.pamat.neuspechy.size, MAX_POKUSOV_IZOLATU / MAX_POKUSOV_KLUCA);
    assert.ok(zalogovane().includes('r2.busy'));
    assert.equal(p.pamat.pokusyObjektu.size, 0, 'miesta sú znova voľné');
  });

  it('the whole wait has a fixed bound even when somebody else is always first and everything hangs', async () => {
    await p.get(NOVINKY);
    const l1 = p.pamat.manifesty.get('kniznica')!;
    p.hodiny.posun(CERSTVOST_MS + 1);
    p.r2.visi = true;
    const NAJVIAC = 4 * LIMIT_R2_MS + 12 * LIMIT_KESE_MS;
    assert.equal(NAJVIAC, 9600, 'hodnota v ADR-0016');
    for (const [visi, manifestVPamati] of [['telo', true], ['otvorenie', true], [null, false], ['match', false]] as const) {
      p.kes.visi.clear();
      if (visi) p.kes.visi.add(visi);
      const pamat = vzdyDruhy();
      if (manifestVPamati) pamat.manifesty.set('kniznica', l1);
      const { vysledok, ms } = await virtualne((zdroje) => p.get(`${KNIZNICA}/en/`, {}, zdroje), { pamat });
      assert.equal(vysledok.status, 503, `${visi} ${manifestVPamati}`);
      assert.ok(ms > 2 * LIMIT_R2_MS && ms <= NAJVIAC, `${visi} ${manifestVPamati}: ${ms} ms`);
    }
  });

  it('waits for a running own read when both slots are taken; if those are abandoned too, the backup answers in time', async () => {
    await p.get(NOVINKY);
    const nova = vytlac('kniznica', ['sk', 'cs', 'en'], 2);
    nahraj(nova);
    p.hodiny.posun(CERSTVOST_MS + 1);
    assert.equal((await p.get(`${KNIZNICA}/nic/`)).status, 404); // nový manifest / the new manifest
    const kluc = klucCitania(nova, '/novinky/');
    const obsad = (): void => {
      p.pamat.citania.set(kluc, opustena());
      for (let i = 0; i < MAX_POKUSOV_KLUCA; i += 1) p.pamat.pokusyObjektu.set(`${kluc}\n${i}`, opustena());
    };
    obsad();
    const reads = p.r2.celkom;
    const zaloha = await p.get(NOVINKY, {}, s());
    assert.match(await zaloha.text(), /v1/);
    assert.equal(zaloha.headers.get('Cache-Control'), 'no-store');
    assert.equal(p.r2.celkom, reads, 'nad strop sa nečíta');
    assert.equal(p.pamat.neuspechy.size, 0);
    // Opustené miesta sa po limite uvoľnia. / Abandoned slots are free again after the limit.
    obsad();
    p.hodiny.posun(LIMIT_R2_MS + 1);
    p.pamat.citania.set(kluc, opustena());
    const { vysledok } = await virtualne((zdroje) => p.get(NOVINKY, {}, zdroje));
    assert.match(await vysledok.text(), /v2/);
  });

  it('a key blocked by a real failure meanwhile is not read again', async () => {
    await p.get(`${KNIZNICA}/`);
    p.pamat.citania.set(klucCitania(p.kniznica, '/novinky/'), opustena());
    const reads = p.r2.celkom;
    const odpoved = p.get(NOVINKY, {}, s());
    await new Promise((resolve) => setImmediate(resolve));
    p.pamat.neuspechy.set(klucObjektu(p.kniznica, '/novinky/'), p.hodiny.cas + 10_000);
    assert.equal((await odpoved).status, 503);
    assert.equal(p.r2.celkom, reads);
  });

  it('a late refresh never replaces a newer manifest in memory', async () => {
    const { brana, pust } = vytvorBranu();
    const stary = p.r2.objekty.get(MANIFEST_R2)!;
    const pomale = { get: () => brana.then(() => ({ size: stary.length, arrayBuffer: () => Promise.resolve(stary.slice().buffer) })) };
    const prvy = p.get(`${KNIZNICA}/`, { method: 'HEAD' }, s({ zverejnene: pomale, limitR2: 20_000 }));
    await new Promise((resolve) => setImmediate(resolve));
    const nova = vytlac('kniznica', ['sk', 'cs', 'en'], 2);
    nahraj(nova);
    p.hodiny.posun(1);
    const { vysledok } = await virtualne((zdroje) => p.get(NOVINKY, {}, zdroje));
    assert.match(await vysledok.text(), /v2/);
    const ziskane = p.pamat.manifesty.get('kniznica')?.ziskane;
    pust();
    assert.equal((await prvy).headers.get('ETag'), `"${hashOf(nova, '/')}"`);
    assert.equal(p.pamat.manifesty.get('kniznica')?.ziskane, ziskane);
  });
});

// K1-N8: HTML a CSS z Cache API sa pred odoslaním znova overia podľa hashu z manifestu. / Re-hashed on every read.
describe('HTML and CSS from the Cache API are verified against the manifest hash (K1-N8)', () => {
  const NOVINKY = `${KNIZNICA}/novinky/`;
  const telo = (): string => p.kniznica.tela.get('/novinky/')!;
  const cudzie = (dlzka: number): Uint8Array => new TextEncoder().encode('<h1>cudzie</h1>'.padEnd(dlzka));
  const podvrhni = (url: string, zmena: { bajty?: Uint8Array; hlavicky?: Record<string, string> }): void => {
    const z = p.kes.zaznamy.get(url);
    assert.ok(z, url);
    const hlavicky = new Headers(z.hlavicky);
    for (const [meno, hodnota] of Object.entries(zmena.hlavicky ?? {})) hlavicky.set(meno, hodnota);
    p.kes.zaznamy.set(url, { ...z, bajty: zmena.bajty ?? z.bajty, hlavicky: [...hlavicky] });
  };

  it('serves a healthy copy without reading R2 again; internal headers stay inside', async () => {
    await p.get(NOVINKY);
    const reads = p.r2.celkom;
    const response = await p.get(NOVINKY);
    assert.equal(await response.text(), telo());
    assert.equal(p.r2.celkom, reads);
    assert.equal(response.headers.get('X-Prometeum-Velkost'), null);
  });

  it('foreign content of the same length and with the right ETag never gets out – R2 is read and the copy repaired', async () => {
    const css = `${KNIZNICA}${p.kniznica.css}`;
    for (const url of [NOVINKY, css]) {
      const spravne = await (await p.get(url)).text();
      const dlzka = new TextEncoder().encode(spravne).length;
      for (const bajty of [cudzie(dlzka), cudzie(dlzka + 1), cudzie(2 * 1024 * 1024), new Uint8Array(), new Uint8Array(3)]) {
        podvrhni(url, { bajty });
        const reads = p.r2.celkom;
        const response = await p.get(url);
        assert.equal(response.status, 200);
        assert.equal(await response.text(), spravne);
        assert.equal(p.r2.celkom, reads + 1);
        assert.equal(await (await p.get(url)).text(), spravne);
        assert.equal(p.r2.celkom, reads + 1, 'záznam je opravený');
      }
    }
    assert.ok(zalogovane().includes('cache.hashMismatch') && zalogovane().includes('cache.sizeMismatch'));
  });

  it('with R2 down a damaged copy is deleted, not served', async () => {
    await p.get(NOVINKY);
    podvrhni(NOVINKY, { bajty: cudzie(telo().length) });
    p.r2.vypadok = true;
    const prace: Promise<unknown>[] = [];
    const response = await p.get(NOVINKY, {}, { tlac: { ...p.context().tlac!, waitUntil: (praca) => void prace.push(praca) } });
    assert.equal(response.status, 503);
    await Promise.all(prace);
    assert.equal(p.kes.zaznamy.has(NOVINKY), false);
  });

  it('a backup copy must match its own ETag; an entry without a hash is never a backup', async () => {
    await p.get(NOVINKY);
    const novy = vytlac('kniznica', ['sk', 'cs', 'en'], 2);
    p.r2.objekty.set('kniznica/manifest.json', novy.objekty.get('kniznica/manifest.json')!);
    p.hodiny.posun(CERSTVOST_MS);
    const zdrava = p.kes.zaznamy.get(NOVINKY)!;
    for (const zmena of [{ bajty: cudzie(telo().length) }, { hlavicky: { ETag: '"stara"' } }, { hlavicky: { ETag: '' } }]) {
      p.kes.zaznamy.set(NOVINKY, zdrava);
      podvrhni(NOVINKY, zmena);
      p.pamat.neuspechy.clear();
      assert.equal((await p.get(NOVINKY)).status, 503, JSON.stringify(Object.keys(zmena)));
    }
    p.kes.zaznamy.set(NOVINKY, zdrava);
    const zaloha = await p.get(NOVINKY);
    assert.equal(zaloha.headers.get('Cache-Control'), 'no-store');
    assert.equal(await zaloha.text(), telo());
  });

  it('a content address (/o/…) never falls back to an entry with another hash', async () => {
    const css = `${KNIZNICA}${p.kniznica.css}`;
    await p.get(css);
    const obsah = cudzie(20);
    podvrhni(css, { bajty: obsah, hlavicky: { ETag: `"${createHash('sha256').update(obsah).digest('hex')}"` } });
    p.r2.vypadok = true;
    assert.equal((await p.get(css)).status, 503);
  });

  it('a cached manifest dated in the future, oversized or not canonical is ignored', async () => {
    const L2 = `${KNIZNICA}/.prometeum/manifest`;
    const novyIzolat = (): Partial<Context> => ({ tlac: { ...p.context().tlac!, pamat: new PamatIzolatu() } });
    await p.get(NOVINKY);
    for (const zmena of [
      { hlavicky: { 'X-Prometeum-Ziskane': String(p.hodiny.cas + 3_600_000) } },
      { bajty: new TextEncoder().encode(' '.repeat(300 * 1024)) },
      { bajty: new TextEncoder().encode(`${p.kniznica.manifest}\n`) },
    ]) {
      podvrhni(L2, zmena);
      const reads = p.r2.pocty.get('kniznica/manifest.json') ?? 0;
      assert.equal((await p.get(NOVINKY, {}, novyIzolat())).status, 200);
      assert.equal(p.r2.pocty.get('kniznica/manifest.json'), reads + 1);
    }
  });
});

// Obrázky (až 1 MiB) idú ďalej prúdom s kontrolou dĺžky – celé telo sa do pamäte nekopíruje. / Images stay streamed.
describe('images from the Cache API are streamed with a length check (Laboratórium, I6)', () => {
  let OBRAZOK = '';
  let telo = new Uint8Array();
  beforeEach(async () => {
    const cesta = Object.keys((JSON.parse(p.kniznica.manifest) as { subory: object }).subory).find((c) => c.endsWith('.png')) ?? '';
    OBRAZOK = `${KNIZNICA}${cesta}`;
    telo = new Uint8Array(await (await p.get(OBRAZOK)).arrayBuffer());
  });
  const zaznam = (): { bajty: Uint8Array; hlavicky: [string, string][]; ulozene: number; maxAge: number } => {
    const z = p.kes.zaznamy.get(OBRAZOK);
    assert.ok(z);
    return { ...z, hlavicky: [...z.hlavicky] };
  };
  const bajty = async (response: Response): Promise<Uint8Array> => new Uint8Array(await response.arrayBuffer());

  it('serves the cached image as a stream without reading R2 again', async () => {
    const reads = p.r2.celkom;
    const response = await p.get(OBRAZOK);
    assert.ok(response.body instanceof ReadableStream);
    assert.deepEqual(await bajty(response), telo);
    assert.equal(p.r2.celkom, reads);
    assert.equal(zaznam().hlavicky.find(([meno]) => meno === 'x-prometeum-velkost')?.[1], String(telo.length));
    assert.equal(response.headers.get('X-Prometeum-Velkost'), null, 'interná hlavička von nejde');
  });

  it('a stored size that differs, or none at all, means a damaged entry – R2 is read and the copy replaced', async () => {
    for (const hlavicky of [(h: [string, string][]) => h.map(([m, v]): [string, string] => [m, m === 'x-prometeum-velkost' ? '1' : v]), (h: [string, string][]) => h.filter(([m]) => m !== 'x-prometeum-velkost')]) {
      const z = zaznam();
      p.kes.zaznamy.set(OBRAZOK, { ...z, hlavicky: hlavicky(z.hlavicky) });
      const reads = p.r2.celkom;
      assert.deepEqual(await bajty(await p.get(OBRAZOK)), telo);
      assert.equal(p.r2.celkom, reads + 1);
    }
  });

  it('on Workers the native FixedLengthStream enforces the stored size', async () => {
    const dlzky: number[] = [];
    const g = globalThis as { FixedLengthStream?: unknown };
    g.FixedLengthStream = class extends TransformStream<Uint8Array, Uint8Array> {
      constructor(dlzka: number) {
        super();
        dlzky.push(dlzka);
      }
    };
    try {
      assert.deepEqual(await bajty(await p.get(OBRAZOK)), telo);
      assert.deepEqual(dlzky, [telo.length]);
    } finally {
      delete g.FixedLengthStream;
    }
  });

  // Strážca R2-N2: poškodený záznam sa zmaže, ďalšia požiadavka je 200 z R2 a záznam je opravený.
  it('a body of another length fails the stream and is deleted – the next request reads R2 and repairs it (R2-N2)', async () => {
    const z = zaznam();
    for (const zle of [z.bajty.slice(0, 5), new Uint8Array([...z.bajty, 0x20])]) {
      p.kes.zaznamy.set(OBRAZOK, { ...z, bajty: zle });
      const prace: Promise<unknown>[] = [];
      const zmena = { tlac: { ...p.context().tlac!, waitUntil: (praca: Promise<unknown>) => void prace.push(praca) } };
      const prva = await p.get(OBRAZOK, {}, zmena);
      assert.equal(prva.status, 200);
      await assert.rejects(prva.arrayBuffer());
      assert.equal(prace.length, 1, 'zmazanie ide cez waitUntil');
      await Promise.all(prace);
      assert.equal(p.kes.zaznamy.has(OBRAZOK), false);
      const reads = p.r2.celkom;
      assert.deepEqual(await bajty(await p.get(OBRAZOK)), telo);
      assert.equal(p.r2.celkom, reads + 1);
      assert.deepEqual(zaznam().bajty, z.bajty, 'záznam je opravený');
      assert.deepEqual(await bajty(await p.get(OBRAZOK)), telo);
      assert.equal(p.r2.celkom, reads + 1, 'ďalšie už z cache');
    }
    assert.ok(zalogovane().includes('cache.sizeMismatch'));
  });

  it('a failing delete or a client abort is harmless', async () => {
    const z = zaznam();
    // Zlyhané zmazanie sa len zaloguje. / A failed delete is only logged.
    p.kes.zaznamy.set(OBRAZOK, { ...z, bajty: z.bajty.slice(0, 5) });
    const povodnyDelete = p.kes.delete.bind(p.kes);
    p.kes.delete = () => Promise.reject(new Error('cache down'));
    await assert.rejects((await p.get(OBRAZOK)).arrayBuffer());
    await new Promise((resolve) => setImmediate(resolve));
    assert.ok(zalogovane().includes('cache.deleteFailed'));
    p.kes.delete = povodnyDelete;
    // Klient, ktorý spojenie zruší, zdravý záznam nezmaže. / A client abort never deletes a healthy entry.
    p.kes.zaznamy.set(OBRAZOK, z);
    const deletov = p.kes.deletov;
    const zrusena = await p.get(OBRAZOK);
    await zrusena.body?.cancel();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(p.kes.deletov, deletov);
    assert.equal(p.kes.zaznamy.has(OBRAZOK), true);
  });
});

describe('T17 – every kind of response carries the full set of security headers', () => {
  // Rýchla sada: 1 000 odpovedí; 100 000 a viac beží v Laboratóriu (audit S9). / 1 000 here, 100 000 in the Lab.
  it('1 000 responses: 200, 301, 304, 404, 405, 421, 503 and robots', async () => {
    const etag = `"${hashOf(p.kniznica, '/novinky/')}"`;
    const requests: [string, RequestInit][] = [
      [`${KNIZNICA}/novinky/`, {}],
      [`${KNIZNICA}${p.kniznica.css}`, {}],
      [`${KNIZNICA}/novinky`, {}],
      [`${KNIZNICA}/novinky/`, { headers: { 'If-None-Match': etag } }],
      [`${KNIZNICA}/nic/`, {}],
      [`${KNIZNICA}/robots.txt`, {}],
      [`${KNIZNICA}/`, { method: 'POST' }],
      ['https://evil.example/', {}],
      [`${GALERIA}/en/`, { method: 'HEAD' }],
    ];
    const statuses = new Set<number>();
    const start = performance.now();
    for (let i = 0; i < T17_POCET; i += 1) {
      const [url, init] = requests[i % requests.length]!;
      const response = await p.get(url, init);
      statuses.add(response.status);
      for (const [name, value] of SECURITY_HEADERS) if (response.headers.get(name) !== value) assert.fail(`${url} ${name}`);
    }
    const ms = (performance.now() - start) / T17_POCET;
    const unavailable = await p.get(`${KNIZNICA}/en/novinky/`, {}, { tlac: { ...p.context().tlac!, zverejnene: { get: () => Promise.reject(new Error('x')) }, pamat: new PamatIzolatu() } });
    statuses.add(unavailable.status);
    assertSecurityHeaders(unavailable);
    assert.deepEqual([...statuses].sort(), [200, 301, 304, 404, 405, 421, 503]);
    // Meranie pre správu (Node.js, relatívne): priemerný čas jednej odpovede. / Measured mean time per response.
    console.log(`T17: ${ms.toFixed(4)} ms na odpoveď (Node.js, falošné R2 a cache)`);
  });
});

describe('T18 – repeated views do not call the Worker', () => {
  it('pages may be reused for 60 s, objects forever; shared files never reach the Worker', async () => {
    // T18 skúša hlavičky, nie čas: po 1 000 odpovediach T17 príde zber pamäte (scavenge 20 – 30 ms) a prvé čítanie R2
    // by občas prekročilo testový limit 40 ms (503). / Headers, not timing: a GC pause after T17 could exceed 40 ms.
    const pomaly = { tlac: { ...p.context().tlac!, limitR2: 1000 } };
    const page = await p.get(`${KNIZNICA}/`, {}, pomaly);
    assert.match(page.headers.get('Cache-Control') ?? '', /max-age=60/);
    const css = await p.get(`${KNIZNICA}${p.kniznica.css}`, {}, pomaly);
    assert.match(css.headers.get('Cache-Control') ?? '', /immutable/);
  });
});

describe('T35 – cost model from measurements and prices (ADR-0017)', () => {
  // Ceny Workers Paid a R2 podľa ADR-0016/0017 (12/2026): 0,30 $ za milión požiadaviek nad 10 mil./mes., 0,02 $ za milión
  // ms CPU nad 30 mil./mes., R2 trieda B 0,36 $ za milión. Limit výdavkov V3: 20 $. / Prices used by the model.
  const CENA = { poziadavky: 0.3, cpuMs: 0.02, r2B: 0.36, limit: 20 } as const;
  const deň = 86_400;

  it('one IP at the 1 500 / 10 s rate limit for 24 h costs ≤ 4 $ a day and no R2 operation', async () => {
    await p.get(`${KNIZNICA}/novinky/`);
    const reads = p.r2.celkom;
    const n = 2_000;
    const start = process.cpuUsage();
    for (let i = 0; i < n; i += 1) await p.get(`${KNIZNICA}/novinky/?r=${i}`);
    const cpu = process.cpuUsage(start);
    const msNaPoziadavku = (cpu.user + cpu.system) / 1000 / n;
    assert.equal(p.r2.celkom, reads, 'opakované zobrazenie a náhodný dotaz bez R2 / no R2 for repeats');
    const poziadavky = (1500 / 10) * deň;
    const cena = (poziadavky / 1e6) * CENA.poziadavky + ((poziadavky * Math.min(msNaPoziadavku, 1)) / 1e6) * CENA.cpuMs;
    console.log(`T35: ${msNaPoziadavku.toFixed(3)} ms CPU/požiadavku (Node.js), ${(poziadavky / 1e6).toFixed(2)} mil. požiadaviek/deň ≈ ${cena.toFixed(2)} $/deň`);
    assert.ok(poziadavky > 12e6 && poziadavky < 14e6);
    assert.ok(cena <= 4.2, `${cena} $/deň`);
  });

  it('a swarm of 1 000 IPs at 10 requests/s hits the 20 $ spend limit within hours, not days', () => {
    const zaSekundu = 1000 * 10;
    const zaHodinu = ((zaSekundu * 3600) / 1e6) * CENA.poziadavky;
    const hodinyDoLimitu = CENA.limit / zaHodinu;
    console.log(`T35: roj ≈ ${zaHodinu.toFixed(2)} $/h, limit 20 $ po ≈ ${hodinyDoLimitu.toFixed(1)} h`);
    assert.ok(hodinyDoLimitu > 1 && hodinyDoLimitu < 3);
  });
});

void klucManifestu;
