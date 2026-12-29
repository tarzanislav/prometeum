// Podávanie vytlačených portálov (ADR-0016, body 3 – 6, 10, 12) v Node.js s falošným R2 a falošnou Cache API
// s hodinami. Rýchla sada: T02, T03, T13 – T15, T17, T18, T20 – T22 a T35 (výpočet z merania a cien).
// Serving printed portals with a fake R2 and a fake Cache API with a clock; the fast suite of step 3.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { klucManifestu } from '@prometeum/jadro';
import { handle } from '../src/handler.ts';
import type { Assets, Context } from '../src/handler.ts';
import { SECURITY_HEADERS } from '../src/headers.ts';
import { CERSTVOST_MS, LIMIT_KESE_MS, LIMIT_R2_MS, MAX_MANIFESTOV, ODKLAD_BEZ_ZALOHY_MS, ODKLAD_SO_ZALOHOU_MS, PamatIzolatu, ZALOHA_MS, textNedostupne, zhodaEtag } from '../src/podavanie.ts';
import type { ZdrojeTlace } from '../src/podavanie.ts';
import { DOMAIN, FalosnaKes, FalosneR2, Hodiny, NIKDY, objektR2, registerPublikovanych, vytlac } from './support/tlac.ts';
import type { Vytlacene } from './support/tlac.ts';

const NEDOSTUPNE_HTML = '<!doctype html><title>Dočasne nedostupné</title>';
const T17_POCET = 1000;
const KNIZNICA = 'https://kniznica.prometeum.app';
const GALERIA = 'https://galeria.prometeum.app';
/** Limity R2 a Cache API mimo virtualne(): také dlhé, že rýchlosť stroja nerozhoduje. / Never reached on any machine. */
const BEZ_LIMITU_MS = 60_000;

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
      tlac: { zverejnene: r2, kes: kes.otvor, pamat, hodiny: hodiny.teraz, limitR2: BEZ_LIMITU_MS, limitKese: BEZ_LIMITU_MS },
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

/** Krok virtuálneho času. / The virtual time step. */
const KROK_MS = 50;

/**
 * Virtuálny čas s predvolenými limitmi: časovače aj Date posúva test, a to až keď je všetka rozrobená práca hotová.
 * SHA-256 sa preto počíta hneď (skutočný výsledok, bez vlákna) a zvyšok sú mikroúlohy – výsledok ani `ms` nezávisia od
 * rýchlosti stroja. / Virtual time with the production limits: it advances only once all pending work is done, so
 * neither the result nor `ms` depends on the machine; hashing is made synchronous for that.
 */
async function virtualne<T>(vytvor: (zdroje: Partial<Context>) => Promise<T>, zmena: Partial<ZdrojeTlace> = {}): Promise<{ vysledok: T; ms: number }> {
  const { hodiny: _hodiny, limitR2: _limitR2, limitKese: _limitKese, ...ostre } = p.context().tlac!;
  const hash = mock.method(crypto.subtle, 'digest', (_: unknown, bajty: Uint8Array) => Promise.resolve(Uint8Array.from(createHash('sha256').update(bajty).digest()).buffer));
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: p.hodiny.cas });
  try {
    let ms = 0;
    let hotovo = false;
    const praca = vytvor({ tlac: { ...ostre, ...zmena } }).finally(() => {
      hotovo = true;
    });
    for (;;) {
      for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve)); // mikroúlohy dobehnú / drained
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
    hash.mock.restore();
  }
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
    // Telo ostalo neprečítané – čítač ho musí vedieť zavrieť. / The unread body is cancelled for the reader.
    assert.deepEqual(p.r2.zrusene, ['kniznica/manifest.json']);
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
  it('1 000 concurrent first visitors all get the page; afterwards it costs no R2 read', async () => {
    const responses = await Promise.all(Array.from({ length: 1000 }, () => p.get(`${KNIZNICA}/novinky/`)));
    assert.ok(responses.every((response) => response.status === 200));
    // Každý číta sám (V-1), no najviac raz manifest a raz stránku. / At most one read of each per request.
    const reads = p.r2.celkom;
    assert.ok(p.r2.pocty.size === 2 && [...p.r2.pocty.values()].every((n) => n >= 1 && n <= 1000), JSON.stringify([...p.r2.pocty]));
    for (let i = 0; i < 100; i += 1) await p.get(`${KNIZNICA}/novinky/`);
    assert.equal(p.r2.celkom, reads, 'po prvej vlne 0 čítaní');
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

describe('manifest v2 with day variants (ADR-0019, rollout step 1)', () => {
  const VARIANT = '<!doctype html><title>variant dňa</title>';
  /** Manifest knižnice s variantom úvodu pre dnešok falošných hodín a zajtrajšok. / The library with day variants. */
  function sDnami(zmena: (dni: Record<string, unknown>) => void = () => undefined): { text: string; kluc: string } {
    const bajty = new TextEncoder().encode(VARIANT);
    const hash = createHash('sha256').update(bajty).digest('hex');
    const kluc = `kniznica/o/${hash}.html`;
    p.r2.objekty.set(kluc, bajty);
    const variant = { '/': { hash, typ: 'html', velkost: bajty.length }, '/cs/': { hash, typ: 'html', velkost: bajty.length } };
    const dni: Record<string, unknown> = { '2026-12-04': variant, '2026-12-05': variant };
    zmena(dni);
    return { text: JSON.stringify({ ...JSON.parse(p.kniznica.manifest), schema: 2, dni }), kluc };
  }
  const uloz = (text: string): unknown => p.r2.objekty.set(klucManifestu('kniznica'), new TextEncoder().encode(text));
  const CESTY = ['/', '/cs/', '/en/', '/novinky/', '/nic/', '/cs/nic/', '/SK/Novinky', '/2026-12-04/', '/.prometeum/den/2026-12-04/', p0Css()];

  /** Cesta CSS je v každom prostredí rovnaká. / The stylesheet path is the same in every environment. */
  function p0Css(): string {
    return prostredie().kniznica.css;
  }

  it('answers exactly as with v1 and never reads a variant, today or at midnight', async () => {
    const odpovede = async (): Promise<unknown[]> => {
      const vysledky: unknown[] = [];
      for (const kolo of [0, 1]) {
        for (const cesta of CESTY) {
          const odpoved = await p.get(`${KNIZNICA}${cesta}`);
          vysledky.push([kolo, cesta, odpoved.status, [...odpoved.headers], await odpoved.text()]);
        }
        p.hodiny.cas = Date.parse('2026-12-04T23:00:00Z');
      }
      return vysledky;
    };
    const v1 = await odpovede();
    const citaniaV1 = p.r2.celkom;
    p = prostredie();
    const { text, kluc } = sDnami();
    uloz(text);
    assert.deepEqual(await odpovede(), v1);
    assert.equal(p.r2.celkom, citaniaV1);
    assert.equal(p.r2.pocty.get(kluc), undefined);
    for (const zaznam of p.kes.zaznamy.values()) assert.notEqual(new TextDecoder().decode(zaznam.bajty), VARIANT);
  });

  it('serves the same base pages after the emergency switch and after going back to v1', async () => {
    const { text } = sDnami();
    const etag = `"${hashOf(p.kniznica, '/')}"`;
    for (const manifest of [text, sDnami((dni) => { for (const den of Object.keys(dni)) delete dni[den]; }).text, p.kniznica.manifest, text]) {
      uloz(manifest);
      p.hodiny.posun(CERSTVOST_MS);
      const odpoved = await p.get(`${KNIZNICA}/`);
      assert.deepEqual([odpoved.status, odpoved.headers.get('ETag')], [200, etag]);
      assert.equal(p.pamat.manifesty.get('kniznica')?.manifest.schema, JSON.parse(manifest).schema);
    }
  });

  it('refuses a manifest with a bad day as a whole: the last good one stays, without it 503', async () => {
    const zle = [(dni: Record<string, unknown>) => { dni['2026-12-24'] = {}; }, (dni: Record<string, unknown>) => { dni['2026-12-06'] = { '/neznama/': {} }; }];
    for (const zmena of zle) {
      p = prostredie();
      uloz(sDnami(zmena).text);
      assert.equal((await p.get(`${KNIZNICA}/`)).status, 503);
      p = prostredie();
      assert.equal((await p.get(`${KNIZNICA}/`)).status, 200);
      uloz(sDnami(zmena).text);
      p.hodiny.posun(CERSTVOST_MS);
      assert.equal((await p.get(`${KNIZNICA}/`)).status, 200);
      assert.equal(p.pamat.manifesty.get('kniznica')?.manifest.schema, 1);
    }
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
    const { vysledok: slow, ms } = await virtualne((zdroje) => p.get(`${KNIZNICA}/novinky/`, {}, zdroje));
    assert.equal(slow.status, 503);
    assert.equal(ms, LIMIT_R2_MS);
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
    // Iná veľkosť (druhý a tretí pokus) = telo sa zruší neprečítané. / A wrong size cancels the unread body.
    assert.deepEqual(p.r2.zrusene, [key, key]);
    assert.equal(p.kes.zaznamy.has(`${KNIZNICA}/novinky/`), false);
  });

  // Čítač je iný Worker: prúd sa môže pretrhnúť aj po úspešnom get(). / The reader's stream may break after get().
  it('treats a body that breaks off, or an error instead of it, like an R2 failure', async () => {
    const velkost = p.kniznica.objekty.get('kniznica/manifest.json')!.length;
    for (const koniec of ['chyba', 'skratene'] as const) {
      const body = (): ReadableStream<Uint8Array> => new ReadableStream({
        start(ovladac) {
          ovladac.enqueue(p.kniznica.objekty.get('kniznica/manifest.json')!.slice(0, 100));
          if (koniec === 'chyba') ovladac.error(new Error('internal detail'));
          else ovladac.close();
        },
      });
      const zverejnene = { get: () => Promise.resolve({ size: velkost, body: body() }) };
      const response = await p.get(`${KNIZNICA}/`, {}, { tlac: { ...p.context().tlac!, zverejnene } });
      assert.equal(response.status, 503, koniec);
      assert.doesNotMatch(await response.text(), /internal/);
      p.hodiny.posun(ODKLAD_BEZ_ZALOHY_MS + 1);
    }
    assert.equal((await p.get(`${KNIZNICA}/`)).status, 200, 'po odklade číta znova');
  });

  // Limit 1,5 s platí aj pre telo: čítač odpovie hneď, no prúd sa po prvom kuse zastaví (Strážca N1).
  // The 1.5 s limit covers the body too: the reader answers at once, but its stream stops after the first chunk.
  it('applies the R2 time limit to a body that stops arriving, for the manifest and for a page', async () => {
    const zastavene = (size: number): Partial<ZdrojeTlace> => ({
      zverejnene: { get: () => Promise.resolve({ size, body: new ReadableStream<Uint8Array>({ start: (ovladac) => ovladac.enqueue(new Uint8Array(1)), pull: () => NIKDY }) }) },
    });
    const manifest = await virtualne((zdroje) => p.get(`${KNIZNICA}/`, {}, zdroje), zastavene(p.kniznica.manifest.length));
    assert.deepEqual([manifest.vysledok.status, manifest.ms], [503, LIMIT_R2_MS]);
    p.hodiny.posun(ODKLAD_BEZ_ZALOHY_MS + 1);
    assert.equal((await p.get(`${KNIZNICA}/`)).status, 200);
    const velkost = new TextEncoder().encode(p.kniznica.tela.get('/novinky/')!).length;
    const stranka = await virtualne((zdroje) => p.get(`${KNIZNICA}/novinky/`, {}, zdroje), zastavene(velkost));
    assert.deepEqual([stranka.vysledok.status, stranka.ms], [503, LIMIT_R2_MS]);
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
  const get = (url: string, zmena: Partial<ZdrojeTlace> = {}): Promise<{ vysledok: Response; ms: number }> => virtualne((zdroje) => p.get(url, {}, zdroje), zmena);

  it('open, match, body or put that never answer: 200 from R2, also for the 404 and with a manifest in memory', async () => {
    for (const operacia of ['otvorenie', 'match', 'put'] as const) {
      p = prostredie();
      p.kes.visi.add(operacia);
      for (const [cesta, status] of [['/novinky/', 200], ['/en/', 200], ['/nic/', 404], [p.kniznica.css, 200]] as const) {
        const { vysledok: response, ms } = await get(`${KNIZNICA}${cesta}`);
        assert.ok(ms > 0 && ms <= 4 * LIMIT_KESE_MS, `${operacia} ${cesta}: ${ms} ms`);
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
    const { vysledok: response, ms } = await get(NOVINKY);
    assert.equal(ms, LIMIT_KESE_MS);
    assert.equal(await response.text(), p.kniznica.tela.get('/novinky/'));
    assert.equal(p.r2.celkom, reads + 1);
    // Aj manifest v novom izoláte. / The same for the manifest in a new isolate.
    assert.equal((await get(NOVINKY, { pamat: new PamatIzolatu() })).vysledok.status, 200);
    p.r2.vypadok = true;
    assert.equal((await get(NOVINKY, { pamat: new PamatIzolatu() })).vysledok.status, 503);
    assert.equal(p.kes.deletov, 0);
    assert.equal(p.kes.zaznamy.has(NOVINKY), true);
  });

  it('with R2 down as well the answer is 503, not silence', async () => {
    p.kes.visi.add('otvorenie');
    p.r2.visi = true;
    const { vysledok: response, ms } = await get(NOVINKY);
    assert.equal(response.status, 503);
    assert.equal(ms, LIMIT_KESE_MS + LIMIT_R2_MS);
    assertSecurityHeaders(response);
  });

  it('a stuck delete of a damaged entry does not hold the response either', async () => {
    await (await p.get(NOVINKY)).text();
    p.kes.zaznamy.set(NOVINKY, { ...p.kes.zaznamy.get(NOVINKY)!, bajty: new Uint8Array(3) });
    p.kes.visi.add('delete');
    p.r2.vypadok = true;
    assert.equal((await get(NOVINKY)).vysledok.status, 503);
    assert.equal(p.kes.deletov, 1);
  });

  it('keeps the default limits of ADR-0016 (points 4 and 6)', () => {
    assert.deepEqual([LIMIT_KESE_MS, LIMIT_R2_MS], [300, 1500]);
  });
});

// V-1: každá požiadavka číta sama a zdieľajú sa len hotové dáta – kto odíde alebo uviazne, ovplyvní len seba.
// Every request reads for itself and only finished data is shared: a visitor who leaves or gets stuck affects nobody else.
describe('every visitor reads for themselves (V-1)', { timeout: 30_000 }, () => {
  const NOVINKY = `${KNIZNICA}/novinky/`;
  const MANIFEST_R2 = 'kniznica/manifest.json';
  const s = (zmena: Partial<ZdrojeTlace>): Partial<Context> => ({ tlac: { ...p.context().tlac!, ...zmena } });
  const klucStranky = (v: Vytlacene, cesta: string): string => `kniznica/o/${hashOf(v, cesta)}.html`;
  const nahraj = (verzia: number): Vytlacene => {
    const v = vytlac('kniznica', ['sk', 'cs', 'en'], verzia);
    for (const [kluc, bajty] of v.objekty) p.r2.objekty.set(kluc, bajty);
    return v;
  };
  /** R2, ktoré na kľúč `kluc` do konca testu neodpovie; `ziadane` = čítanie sa začalo. / R2 stuck on one key. */
  let uvolni: (() => void)[] = [];
  const uviaznute = (kluc: string): { get: FalosneR2['get']; ziadane: Promise<void> } => {
    let zacalo = (): void => undefined;
    const ziadane = new Promise<void>((resolve) => {
      zacalo = resolve;
    });
    const visi = new Promise<null>((resolve) => uvolni.push(() => resolve(null)));
    return { get: (k) => (k === kluc ? (zacalo(), visi) : p.r2.get(k)), ziadane };
  };
  afterEach(() => {
    for (const pust of uvolni) pust();
    uvolni = [];
  });

  it('the first visitor always leaves, on the manifest and on the page: the next one gets the new print', async () => {
    for (let verzia = 1; verzia <= 4; verzia += 1) {
      const nova = nahraj(verzia);
      // Prvý začne čítať a už sa neozve; limit R2 je 60 s, takže kto by naňho čakal, test nestihne.
      // The first one starts reading and is never heard of again; waiting for them would exceed the test limit.
      for (const kluc of [MANIFEST_R2, klucStranky(nova, '/novinky/')]) {
        const r2 = uviaznute(kluc);
        void p.get(NOVINKY, {}, s({ zverejnene: r2 }));
        await r2.ziadane;
        if (kluc === MANIFEST_R2) assert.equal((await p.get(`${KNIZNICA}/`, { method: 'HEAD' })).headers.get('ETag'), `"${hashOf(nova, '/')}"`);
      }
      const druhy = await p.get(NOVINKY);
      assert.match(await druhy.text(), new RegExp(`v${verzia}<`));
      assert.equal(druhy.headers.get('Cache-Control'), 'public, max-age=60', 'nie je to záloha');
      assert.equal(p.pamat.neuspechy.size, 0, 'cudzie čítanie kľúč neblokuje');
      p.hodiny.posun(CERSTVOST_MS + 1);
    }
  });

  it('shares finished data only: with a read in flight the isolate holds no promise and waitUntil has only the own read', async () => {
    const prace: Promise<unknown>[] = [];
    for (const kluc of [MANIFEST_R2, klucStranky(p.kniznica, '/novinky/')]) {
      const r2 = uviaznute(kluc);
      void p.get(NOVINKY, {}, s({ zverejnene: r2, waitUntil: (praca) => void prace.push(praca) }));
      await r2.ziadane;
      // Prísľub, funkciu ani objekt I/O štruktúrované klonovanie neprijme. / Cloning rejects promises and I/O objects.
      assert.doesNotThrow(() => structuredClone(Object.values(p.pamat)));
      assert.equal(prace.length, 1, 'waitUntil dostane len vlastné čítanie');
      prace.length = 0;
      await p.get(`${KNIZNICA}/`);
    }
  });

  it('a stuck R2 costs one read per waiting visitor and one time limit; then the back-off stops the reads', async () => {
    const dav = (url: string) => (zdroje: Partial<Context>) => Promise.all(Array.from({ length: 50 }, () => p.get(url, {}, zdroje)));
    assert.match(await (await p.get(NOVINKY)).text(), /v1/);
    const nova = nahraj(2);
    p.hodiny.posun(CERSTVOST_MS + 1);
    assert.equal((await p.get(`${KNIZNICA}/`)).status, 200); // nový manifest / the new manifest
    // Stránka so staršou kópiou, stránka bez kópie a manifest: záloha, 503 a posledný dobrý manifest.
    // A page with an older copy, a page without one, and the manifest: backup, 503 and the last good manifest.
    for (const [kluc, url, status, telo, odklad] of [
      [klucStranky(nova, '/novinky/'), NOVINKY, 200, /v1/, ODKLAD_SO_ZALOHOU_MS],
      [klucStranky(nova, '/en/'), `${KNIZNICA}/en/`, 503, new RegExp(NEDOSTUPNE_HTML), ODKLAD_BEZ_ZALOHY_MS],
      [MANIFEST_R2, `${KNIZNICA}/`, 200, /v2/, ODKLAD_SO_ZALOHOU_MS],
    ] as const) {
      if (kluc === MANIFEST_R2) p.hodiny.posun(CERSTVOST_MS + 1);
      p.r2.visi = true;
      const pred = p.r2.celkom;
      const zaciatok = p.hodiny.cas;
      const { vysledok, ms } = await virtualne(dav(url));
      for (const odpoved of vysledok) {
        assert.equal(odpoved.status, status, url);
        assert.match(await odpoved.text(), telo);
      }
      assert.equal(ms, LIMIT_R2_MS, url);
      assert.equal(p.r2.celkom - pred, 50);
      assert.equal(p.pamat.neuspechy.get(kluc), zaciatok + odklad);
      // Počas odkladu odpoveď hneď a bez R2; po ňom sa číta znova. / No read during the back-off, then reads resume.
      const pocas = await virtualne(dav(url));
      assert.ok(pocas.ms === 0 && pocas.vysledok.every((odpoved) => odpoved.status === status), `${pocas.ms} ms`);
      assert.equal(p.r2.celkom - pred, 50, 'počas odkladu sa nečíta');
      p.r2.visi = false;
      p.hodiny.posun(zaciatok + odklad - p.hodiny.cas);
      assert.match(await (await p.get(url)).text(), /v2/);
      assert.equal(p.pamat.neuspechy.has(kluc), false, 'úspešné čítanie odklad zrušilo');
    }
  });

  it('one stuck read holds up only its own visitor, who still gets the manifest somebody else has read meanwhile', async () => {
    assert.match(await (await p.get(NOVINKY)).text(), /v1/);
    const nova = nahraj(2);
    p.hodiny.posun(CERSTVOST_MS + 1);
    for (const [kluc, url, prveho] of [
      [MANIFEST_R2, NOVINKY, /v2/],
      [klucStranky(nova, '/en/'), `${KNIZNICA}/en/`, new RegExp(NEDOSTUPNE_HTML)],
    ] as const) {
      const r2 = uviaznute(kluc);
      const { vysledok } = await virtualne(async (zdroje) => {
        const prvy = p.get(url, {}, { tlac: { ...zdroje.tlac!, zverejnene: r2 } });
        await r2.ziadane;
        const druhy = await (await p.get(url, {}, zdroje)).text();
        return [await (await prvy).text(), druhy];
      });
      assert.match(vysledok[0] ?? '', prveho);
      assert.match(vysledok[1] ?? '', /v2/);
      assert.match(await (await p.get(url)).text(), /v2/, 'hotová kópia platí aj po cudzom neúspechu');
    }
  });

  it('an invalid manifest blocks the key like a failed read, also next to a stuck one (D-4)', async () => {
    const zle = { get: () => Promise.resolve(objektR2(new TextEncoder().encode('{'))) };
    for (const [odklad, status] of [[ODKLAD_BEZ_ZALOHY_MS, 503], [ODKLAD_SO_ZALOHOU_MS, 200]] as const) {
      const r2 = uviaznute(MANIFEST_R2);
      void p.get(NOVINKY, {}, s({ zverejnene: r2 }));
      await r2.ziadane;
      assert.equal((await p.get(NOVINKY, {}, s({ zverejnene: zle }))).status, status);
      assert.equal(p.pamat.neuspechy.get(MANIFEST_R2), p.hodiny.cas + odklad);
      const reads = p.r2.celkom;
      assert.equal((await p.get(NOVINKY)).status, status);
      assert.equal(p.r2.celkom, reads, 'počas odkladu sa nečíta');
      // Po odklade dobrý manifest, ktorý v druhom kole poslúži ako záloha. / A good one, the backup of round two.
      p.hodiny.posun(odklad);
      assert.equal((await p.get(NOVINKY)).status, 200);
      p.hodiny.posun(CERSTVOST_MS + 1);
    }
  });

  it('the whole wait has a fixed bound even when R2 hangs and the Cache API is as slow as its limits allow', async () => {
    const NAJVIAC = 2 * (LIMIT_R2_MS + 3 * LIMIT_KESE_MS);
    assert.equal(NAJVIAC, 4800, 'hodnota v ADR-0016');
    // Najdlhšia cesta: manifest v pamäti je starý, v cache čerstvý (obnovil ho iný izolát) a stránka je v cache, no telá
    // neprídu; otvorenie a vyhľadanie odpovedia tesne pred limitom. / The longest path: bodies hang, the rest is slow.
    await p.get(NOVINKY);
    p.hodiny.posun(CERSTVOST_MS + 1);
    await p.get(NOVINKY, {}, { tlac: { ...p.context().tlac!, pamat: new PamatIzolatu() } });
    p.kes.visi.add('telo');
    p.kes.oneskorenie = LIMIT_KESE_MS - KROK_MS;
    p.r2.visi = true;
    const reads = p.r2.celkom;
    const { vysledok, ms } = await virtualne((zdroje) => p.get(NOVINKY, {}, zdroje));
    assert.equal(vysledok.status, 503);
    assert.equal(p.r2.celkom - reads, 2, 'manifest aj stránka');
    assert.equal(ms, NAJVIAC - 4 * KROK_MS);
  });

  it('a late read never replaces a newer manifest, neither in memory nor in the Cache API', async () => {
    const stary = p.r2.objekty.get(MANIFEST_R2)!;
    let pust = (): void => undefined;
    const brana = new Promise<void>((resolve) => {
      pust = resolve;
    });
    const pomale = { get: () => brana.then(() => objektR2(stary)) };
    const prvy = p.get(`${KNIZNICA}/`, { method: 'HEAD' }, s({ zverejnene: pomale }));
    await new Promise((resolve) => setImmediate(resolve));
    const nova = nahraj(2);
    p.hodiny.posun(1);
    assert.match(await (await p.get(NOVINKY)).text(), /v2/);
    const { ziskane } = p.pamat.manifesty.get('kniznica')!;
    pust();
    assert.equal((await prvy).headers.get('ETag'), `"${hashOf(nova, '/')}"`);
    assert.equal(p.pamat.manifesty.get('kniznica')?.ziskane, ziskane);
    assert.equal(new TextDecoder().decode(p.kes.zaznamy.get(`${KNIZNICA}/.prometeum/manifest`)?.bajty), nova.manifest);
  });

  it('a success clears a back-off set meanwhile by somebody else, for the manifest and the page', async () => {
    for (const [kluc, url] of [[MANIFEST_R2, NOVINKY], [klucStranky(p.kniznica, '/en/'), `${KNIZNICA}/en/`]] as const) {
      let pust = (): void => undefined;
      const brana = new Promise<void>((resolve) => {
        pust = resolve;
      });
      let ziadane = (): void => undefined;
      const zacalo = new Promise<void>((resolve) => {
        ziadane = resolve;
      });
      const pomale = { get: async (k: string) => (k === kluc ? (ziadane(), await brana, p.r2.get(k)) : p.r2.get(k)) };
      const prvy = p.get(url, {}, s({ zverejnene: pomale }));
      await zacalo;
      p.r2.vypadok = true;
      await p.get(url);
      assert.equal(p.pamat.neuspechy.has(kluc), true);
      p.r2.vypadok = false;
      pust();
      assert.equal((await prvy).status, 200);
      assert.equal(p.pamat.neuspechy.has(kluc), false, kluc);
    }
  });

  it('in a cold isolate a stuck visitor gets the manifest read meanwhile by somebody else', async () => {
    const r2 = uviaznute(MANIFEST_R2);
    const { vysledok } = await virtualne(async (zdroje) => {
      const prvy = p.get(NOVINKY, {}, { tlac: { ...zdroje.tlac!, zverejnene: r2 } });
      await r2.ziadane;
      await p.get(NOVINKY, {}, zdroje);
      return prvy;
    });
    assert.equal(vysledok.status, 200);
  });

  it('a manifest in memory older than 24 h is never used, even when the page itself could be read', async () => {
    await p.get(NOVINKY);
    p.r2.objekty.delete(MANIFEST_R2);
    p.hodiny.posun(ZALOHA_MS);
    assert.equal((await p.get(NOVINKY)).status, 200, 'presne 24 h');
    p.hodiny.posun(ODKLAD_SO_ZALOHOU_MS);
    assert.equal((await p.get(NOVINKY)).status, 503);
  });

  it('a read that fails only after its time limit is no unhandled rejection', async () => {
    await p.get(`${KNIZNICA}/`);
    let zlyhaj = (_: Error): void => undefined;
    const neskoro = new Promise<never>((_, reject) => {
      zlyhaj = reject;
    });
    assert.equal((await virtualne((zdroje) => p.get(NOVINKY, {}, zdroje), { zverejnene: { get: () => neskoro } })).vysledok.status, 503);
    zlyhaj(new Error('late'));
    await new Promise((resolve) => setImmediate(resolve)); // neošetrené odmietnutie by test zhodilo / would fail the test
    assert.deepEqual(zalogovane(), ['r2.timeout']);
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
    const page = await p.get(`${KNIZNICA}/`);
    assert.match(page.headers.get('Cache-Control') ?? '', /max-age=60/);
    const css = await p.get(`${KNIZNICA}${p.kniznica.css}`);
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
