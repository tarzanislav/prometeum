// Balík verejného Workera (audit S1): s `"sideEffects": false` v jadre esbuild vynechá nepoužité moduly – stránky
// zo sekcií, vykreslenie portálu, tlač a brána tlače do Workera nepatria. Zostaví sa ako v CI (`wrangler deploy
// --dry-run`, bez siete a bez nasadenia) do dočasného priečinka, ktorý sa potom zmaže.
// The public Worker bundle leaves out the page model, portal rendering and the print gate (jadro is side-effect free).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));

it('the Worker bundle contains serving code only, not the page model, rendering or the print gate', { timeout: 60_000 }, async () => {
  const out = await mkdtemp(join(tmpdir(), 'prometeum-bundle-'));
  try {
    const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', CLOUDFLARE_CF_FETCH_ENABLED: 'false' };
    const args = [join(root, 'node_modules/wrangler/bin/wrangler.js'), 'deploy', '--dry-run', '--outdir', out, '-c', 'packages/verejna/wrangler.jsonc'];
    const run = spawnSync(process.execPath, args, { cwd: root, env, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    const bundle = await readFile(join(out, 'index.js'), 'utf8');
    for (const used of ['routeRequest', 'parseRegistry', 'parseManifest', 'resolvePath', 'renderPage', 'ROBOTS_TXT']) assert.match(bundle, new RegExp(`\\b${used}\\b`), used);
    for (const unused of ['SECTIONS', 'parsePage', 'renderPortalPage', 'checkOutput', 'tokenizeHtml', 'parsePolozky', 'checkStaticHtml', 'PAGE_ISSUE_CODES', 'BLOCKS', 'parseDocument', 'writeDocument', 'parseHref', 'parseDnes', 'vyberDna', 'DAILY_CATALOGS', 'dailyMessage', 'udajLicencie']) {
      assert.doesNotMatch(bundle, new RegExp(`\\b${unused}\\b`), unused);
    }
    // Pred „sideEffects: false“ 118,5 KiB, bez vykresľovača článkov a zlučovania čítaní (22. 12. 2026) 70,6 KiB – strážime,
    // aby sa nepoužitý kód nevrátil. / Size guard: unused code must not creep back in.
    assert.ok(Buffer.byteLength(bundle) < 75 * 1024, `${Math.round(Buffer.byteLength(bundle) / 1024)} KiB`);
    // Druhá vrstva za T34 (Strážca S2): hotový balík, nie zdrojový text. Väzba R2 v ňom nie je, číta sa len cez
    // env.CITAC.get(…); put a delete len na známych objektoch (Cache API, mapy v izoláte) – nový príjemca = revízia R3.
    // The finished bundle: no R2 binding, reads only through env.CITAC.get(…), put/delete only on known receivers.
    for (const zakazane of ['.list(', 'createMultipartUpload', 'resumeMultipartUpload', 'cloudflare:workers', 'cloudflare:']) {
      assert.ok(!bundle.includes(zakazane), zakazane);
    }
    // Mená poskladané za behu (Strážca R2-N1: env[atob('…')][atob('cHV0')]) – v balíku ani dekódovanie, ani väzba
    // s vypočítaným menom. / Names built at run time: no decoding helpers and no computed access on env.
    for (const zakazane of ['atob(', 'fromCharCode', 'fromCodePoint']) assert.ok(!bundle.includes(zakazane), zakazane);
    assert.doesNotMatch(bundle, /\benv\d*\s*(?:\?\.\s*)?\[/, 'env[…]');
    const prijemcovia = (metoda: string): string[] => [...bundle.matchAll(new RegExp(`([\\w$.]+)\\s*\\.${metoda}\\(`, 'g'))].map((m) => m[1] ?? '').sort();
    assert.deepEqual([...new Set(prijemcovia('put'))], ['kes']);
    // kes.delete – poškodený záznam Cache API (Strážca R2-N2); `kes` je otvorená Cache API, nie väzba R2.
    assert.deepEqual([...new Set(prijemcovia('delete'))], ['bezManifestu', 'kes', 'manifesty', 'neuspechy', 'zdroje.pamat.neuspechy']);
    assert.doesNotMatch(bundle, /ZVEREJNENE/);
    const sluzba = [...bundle.matchAll(/CITAC/g)].map((m) => bundle.slice(m.index - 4, m.index + 10));
    assert.deepEqual(sluzba, ['env.CITAC.get(']);
    // Nasadenie vypíše väzby: žiadny bucket. / The deploy output lists the bindings: no bucket among them.
    assert.match(run.stdout, /env\.CITAC \(prometeum-citac\)/);
    assert.doesNotMatch(run.stdout, /R2 Bucket/);
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});
