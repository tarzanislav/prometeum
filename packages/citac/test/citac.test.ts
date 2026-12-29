// Čítač R2 v lokálnom workerd (ADR-0016, bod 8): produkčný packages/citac/wrangler.jsonc a skutočný kód, volaný tak ako
// v prevádzke – iným Workerom cez väzbu služby (support/odberatel.mjs). Druhý čítač má ten istý kód nad falošným R2,
// ktoré počíta čítania, zlyhá alebo pozná zrušený prúd (support/porucha.mjs). Bez siete, nič sa nenasadzuje.
// The R2 reader in workerd with its production config, called by another Worker over a service binding; a second instance
// runs the same code over a fake R2 that counts reads, fails, and notices cancelled streams.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { klucManifestu, klucObjektu } from '@prometeum/jadro';
import { createTestHarness } from 'wrangler';

process.env['CLOUDFLARE_CF_FETCH_ENABLED'] = 'false';
process.env['WRANGLER_SEND_METRICS'] = 'false';

const { parseJsonc } = (await import(String(new URL('../../../scripts/retazec.mjs', import.meta.url)))) as { parseJsonc(text: string): unknown };
const koren = fileURLToPath(new URL('../../../', import.meta.url));
const balik = join(koren, 'packages/citac');
const { $schema: _schema, ...produkcna } = parseJsonc(await readFile(join(balik, 'wrangler.jsonc'), 'utf8')) as Record<string, unknown>;
const skusobna = { compatibility_date: String(produkcna['compatibility_date']), workers_dev: false };
const server = createTestHarness({
  root: balik,
  workers: [
    {
      config: {
        ...skusobna,
        name: 'odberatel',
        main: 'test/support/odberatel.mjs',
        services: [{ binding: 'CITAC', service: 'prometeum-citac' }, { binding: 'PORUCHA', service: 'porucha' }],
      },
    },
    { config: produkcna },
    { config: { ...skusobna, name: 'porucha', main: 'test/support/porucha.mjs' } },
  ],
});

interface R2 {
  put(kluc: string, hodnota: Uint8Array): Promise<unknown>;
}

const obrazok = randomBytes(1024 * 1024);
const hash = createHash('sha256').update(obrazok).digest('hex');
const MANIFEST = klucManifestu('kniznica');
const OBRAZOK = klucObjektu('kniznica', { hash, typ: 'png' });
let adresa: URL;

before(async () => {
  adresa = (await server.listen()).url;
  const env = (await server.getWorker('prometeum-citac').getEnv()) as { ZVEREJNENE: R2 };
  await env.ZVEREJNENE.put(MANIFEST, Buffer.from('{"schema":1}'));
  await env.ZVEREJNENE.put(OBRAZOK, obrazok);
  // Objekty, ktoré v buckete sú, no čítač ich vydať nesmie. / Present in the bucket, yet never to be handed out.
  for (const kluc of ['_platforma/register.json', 'kniznica/tajne.json', `kniznica/o/${hash}.svg`]) await env.ZVEREJNENE.put(kluc, Buffer.from('tajne'));
});

after(() => server.close());

const cesta = (pathname: string, parametre: Record<string, string>): string => `${pathname}?${new URLSearchParams(parametre)}`;
async function volaj(pathname: string, parametre: Record<string, string> = {}): Promise<{ status: number; velkost: string | null; polia: string | null; telo: Buffer }> {
  const odpoved = await server.fetch(cesta(pathname, parametre));
  return { status: odpoved.status, velkost: odpoved.headers.get('X-Velkost'), polia: odpoved.headers.get('X-Polia'), telo: Buffer.from(await odpoved.arrayBuffer()) };
}
const json = async (pathname: string, parametre: Record<string, string> = {}): Promise<unknown> => JSON.parse((await volaj(pathname, parametre)).telo.toString('utf8'));
const pocty = async (): Promise<{ citania: number; kusy: number; zrusenia: number }> => (await json('/pocty')) as { citania: number; kusy: number; zrusenia: number };

describe('the R2 reader over a service binding (workerd)', () => {
  it('hands out a manifest and an object as a stream with the size, nothing more', async () => {
    const manifest = await volaj('/prud', { kluc: MANIFEST });
    assert.deepEqual([manifest.status, manifest.velkost, manifest.polia, manifest.telo.toString('utf8')], [200, '12', 'size,body', '{"schema":1}']);
    const objekt = await volaj('/prud', { kluc: OBRAZOK });
    assert.equal(objekt.velkost, String(obrazok.length));
    assert.equal(createHash('sha256').update(objekt.telo).digest('hex'), hash);
  });

  it('answers null for a missing object', async () => {
    for (const kluc of [klucManifestu('galeria'), klucObjektu('kniznica', { hash: 'a'.repeat(64), typ: 'css' })]) assert.equal((await volaj('/prud', { kluc })).status, 404, kluc);
  });

  it('refuses every other key without reading R2', async () => {
    const pred = await pocty();
    for (const kluc of [
      '', '_platforma/register.json', 'kniznica/tajne.json', `kniznica/o/${hash}.svg`, 'kniznica/', `kniznica/../${MANIFEST}`, `/${MANIFEST}`, `${MANIFEST}/`,
      `kniznica//manifest.json`, 'kniznica/manifest.podpisany', 'Kniznica/manifest.json', `kniznica/o/${hash}`, `kniznica/o/${hash.toUpperCase()}.png`, `${OBRAZOK}?x`,
    ]) {
      assert.equal((await volaj('/prud', { kluc })).status, 404, kluc);
      assert.equal((await volaj('/prud', { sluzba: 'porucha', kluc })).status, 404, kluc);
    }
    for (const sluzba of ['citac', 'porucha']) assert.deepEqual(new Set((await json('/hodnoty', { sluzba })) as unknown[]), new Set([null]), 'nie text / not a string');
    assert.deepEqual(await pocty(), pred, 'falošné R2 nedostalo ani jedno čítanie');
  });

  it('answers nothing over HTTP: 404 without a body, whoever asks', async () => {
    for (const metoda of ['GET', 'HEAD', 'POST', 'PUT', 'DELETE']) {
      assert.deepEqual(await json('/http', { kluc: MANIFEST, metoda }), { status: 404, hlavicky: [], bajty: 0 }, metoda);
      const priamo = await server.getWorker('prometeum-citac').fetch(`https://prometeum.app/${MANIFEST}`, { method: metoda });
      assert.deepEqual([priamo.status, await priamo.text()], [404, ''], metoda);
    }
  });

  it('has no other method: no write, delete or list, and the binding stays inside', async () => {
    for (const metoda of ['put', 'delete', 'list', 'head', 'createMultipartUpload', 'resumeMultipartUpload', 'env', 'ctx', 'ZVEREJNENE']) {
      const { status, telo } = await volaj('/metoda', { metoda, kluc: MANIFEST });
      assert.equal(status, 500, metoda);
      assert.match(telo.toString('utf8'), /does not implement the method/, metoda);
    }
    assert.equal((await volaj('/prud', { kluc: MANIFEST })).status, 200);
  });

  it('an R2 failure is an exception for the caller, with a code instead of the details', async () => {
    const { status, telo } = await volaj('/prud', { sluzba: 'porucha', kluc: 'porucha/manifest.json' });
    assert.deepEqual([status, telo.toString('utf8')], [500, 'Error: citac: r2.error']);
  });

  it('streams with back-pressure and passes a cancellation on to R2', async () => {
    const velky = { sluzba: 'porucha', kluc: 'velky/manifest.json' };
    const cele = await volaj('/prud', velky);
    assert.equal(cele.telo.length, Number(cele.velkost));
    // Volajúci prúd zruší sám. / The caller cancels.
    let pred = await pocty();
    const { precitane } = (await json('/prvy-kus', velky)) as { precitane: number };
    assert.ok(precitane > 0);
    let po = await pocty();
    assert.deepEqual([po.citania - pred.citania, po.zrusenia - pred.zrusenia], [1, 1]);
    assert.ok(po.kusy - pred.kusy < 32, `R2 vydalo ${po.kusy - pred.kusy} z 256 kusov`);
    // Odíde návštevník: spojenie sa zavrie po prvom kuse. / The visitor leaves after the first chunk.
    pred = po;
    await new Promise<void>((hotovo) => {
      const poziadavka = http.get({ host: adresa.hostname, port: adresa.port, path: cesta('/prud', velky) }, (odpoved) => {
        odpoved.once('data', () => poziadavka.destroy());
        odpoved.once('close', () => hotovo());
      });
      poziadavka.on('error', () => undefined);
    });
    for (let i = 0; i < 100 && po.zrusenia === pred.zrusenia; i += 1) {
      await new Promise((dalej) => setTimeout(dalej, 20));
      po = await pocty();
    }
    assert.equal(po.zrusenia - pred.zrusenia, 1, 'zrušenie návštevníkom sa k R2 nedostalo');
    assert.ok(po.kusy - pred.kusy < 256);
    // Skutočné R2 (Miniflare): po zrušených čítaniach čítač slúži ďalej. / The real one keeps serving after cancellations.
    for (let i = 0; i < 20; i += 1) assert.equal(((await json('/prvy-kus', { kluc: OBRAZOK })) as { velkost: number }).velkost, obrazok.length);
    assert.equal((await volaj('/prud', { kluc: OBRAZOK })).telo.length, obrazok.length);
  });

  it('logs codes only – never a key or a foreign error text', () => {
    const zaznamy = server.getLogs().map(({ message }) => String(message));
    assert.deepEqual([...new Set(zaznamy)].sort(), ['citac: key.invalid', 'citac: r2.error']);
  });
});

// Hotový balík, nie zdrojový text (ako packages/verejna/test/bundle.test.ts). / The finished bundle, not the source.
it('the bundle reads R2 in one place and is small', { timeout: 60_000 }, async () => {
  const out = await mkdtemp(join(tmpdir(), 'prometeum-citac-'));
  try {
    const run = spawnSync(process.execPath, [join(koren, 'node_modules/wrangler/bin/wrangler.js'), 'deploy', '--dry-run', '--outdir', out, '-c', 'packages/citac/wrangler.jsonc'], { cwd: koren, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    const bundle = await readFile(join(out, 'index.js'), 'utf8');
    assert.deepEqual([...bundle.matchAll(/[\w.]*env\b[\w.]*\(?/g)].map(([text]) => text), ['this.env.ZVEREJNENE.get(']);
    assert.doesNotMatch(bundle, /\.(?:put|delete|list|head|createMultipartUpload|resumeMultipartUpload)\(/);
    // Dnes 6,3 KiB: rozhranie, tvar kľúča a pravidlo slugu – nič z vykresľovania ani podávania. / Today 6.3 KiB.
    assert.ok(Buffer.byteLength(bundle) < 10 * 1024, `${Buffer.byteLength(bundle)} B`);
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});
