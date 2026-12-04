// Vstupný bod verejného Workera (src/index.ts) v Node.js s falošným `caches`, R2 a ASSETS (Strážca N2): zlyhané
// otvorenie Cache API sa nezapamätá, ďalšia požiadavka ho skúsi znova a cache aj záloha potom fungujú.
// The Worker entry point: a failed Cache API open is not remembered; the next request opens it again.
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

it('a failed caches.open() is retried by the next request – cache and backup keep working (N2)', async () => {
  const kes = new FalosnaKes(new Hodiny());
  let otvoreni = 0;
  globalne.caches = {
    open: (meno) => {
      otvoreni += 1;
      assert.equal(meno, 'prometeum-tlac-v1');
      return otvoreni === 1 ? Promise.reject(new Error('cache down')) : Promise.resolve(kes);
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
  assert.ok(kes.zaznamy.size > 0);
  const poPrvej = r2.celkom;
  for (let i = 0; i < 5; i += 1) assert.equal((await get()).status, 200);
  assert.equal(otvoreni, 2, 'úspešné otvorenie sa pamätá');
  assert.equal(r2.celkom, poPrvej, 'ďalšie požiadavky z cache, bez R2');
  // Bez opravy by izolát zostal bez cache: každá požiadavka by čítala R2. / Without the fix every request reads R2.
});
