// Vstupný bod verejného Workera (src/index.ts) v Node.js s falošným `caches`, R2 a ASSETS (Strážca N2): zlyhané
// otvorenie Cache API sa nezapamätá, ďalšie čítanie ju otvorí znova a cache aj záloha potom fungujú.
// The Worker entry point: a failed Cache API open is not remembered; the next read opens it again.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, it, mock } from 'node:test';
import { vytvorWorker } from '../packages/verejna/src/index.ts';
import { DOMAIN, FalosnaKes, FalosneR2, Hodiny, vytlac } from '../packages/verejna/test/support/tlac.ts';

// Súbor .mjs: src/index.ts potrebuje typy Workers (Env, caches), ktoré testy balíka nemajú. / Needs Workers types.
const globalne = globalThis;
const povodne = globalne.caches;
beforeEach(() => mock.method(console, 'error', () => undefined));
afterEach(() => {
  globalne.caches = povodne;
  mock.restoreAll();
});

it('a failed or stuck caches.open() affects only its own read – cache and backup keep working (N2, V-1)', async () => {
  const kes = new FalosnaKes(new Hodiny());
  let otvoreni = 0;
  let uviazne = 0;
  const mena = new Set();
  globalne.caches = {
    open: (meno) => {
      otvoreni += 1;
      mena.add(meno);
      if (otvoreni === 1) return Promise.reject(new Error('cache down'));
      return otvoreni === uviazne ? new Promise(() => undefined) : Promise.resolve(kes);
    },
  };
  const r2 = new FalosneR2();
  for (const [kluc, bajty] of vytlac('kniznica', ['sk']).objekty) r2.objekty.set(kluc, bajty);
  const worker = vytvorWorker({
    schema: 1,
    portals: [{ slug: 'kniznica', status: 'published', languages: ['sk'], defaultLanguage: 'sk', name: { sk: 'Knižnica' } }],
  });
  const env = {
    ASSETS: { fetch: () => Promise.resolve(new Response('404', { status: 404 })) },
    PLATFORM_DOMAIN: DOMAIN,
    ZVEREJNENE: r2,
  };
  const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined, props: {} };
  const get = () => worker.fetch(new Request('https://kniznica.prometeum.app/novinky/'), env, ctx);
  // Prvé otvorenie (manifest) zlyhá, druhé (objekt v tej istej požiadavke) uspeje a objekt sa uloží do cache.
  // The first open (manifest) fails, the second one (object, same request) succeeds and the object is cached.
  assert.equal((await get()).status, 200);
  await new Promise((hotovo) => setImmediate(hotovo)); // uloženie cez waitUntil / the waitUntil store
  assert.equal(otvoreni, 2);
  // Číslo verzie nie je natvrdo: núdzové stiahnutie obsahu ho zvýši (v1 → v2) a test pri tom nesmie zdržať nasadenie.
  // The version is not pinned – an emergency takedown bumps it and must not be held up by this test.
  assert.equal(mena.size, 1, 'obe otvorenia toho istého priestoru');
  assert.match([...mena][0], /^prometeum-tlac-v[1-9][0-9]*$/);
  assert.ok(kes.zaznamy.size > 0);
  const poPrvej = r2.celkom;
  for (let i = 0; i < 5; i += 1) assert.equal((await get()).status, 200);
  assert.equal(r2.celkom, poPrvej, 'ďalšie požiadavky z cache, bez R2');
  // Bez opravy by izolát zostal bez cache: každá požiadavka by čítala R2. / Without the fix every request reads R2.
  // Uviaznuté otvorenie zdrží len svoju požiadavku (stránku prečíta z R2). / A stuck open holds up its own request only.
  uviazne = otvoreni + 1;
  const uviaznuta = get();
  assert.equal((await get()).status, 200);
  assert.equal(r2.celkom, poPrvej, 'súbežná požiadavka ide z cache');
  assert.equal((await uviaznuta).status, 200);
  assert.equal(r2.celkom, poPrvej + 1);
});
