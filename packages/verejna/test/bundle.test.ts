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
    for (const unused of ['SECTIONS', 'parsePage', 'renderPortalPage', 'checkOutput', 'tokenizeHtml', 'parsePolozky', 'checkStaticHtml', 'PAGE_ISSUE_CODES']) {
      assert.doesNotMatch(bundle, new RegExp(`\\b${unused}\\b`), unused);
    }
    // Pred „sideEffects: false“ 118,5 KiB, po ňom 91,2 KiB – strážime, aby sa nepoužitý kód nevrátil. / Size guard.
    assert.ok(Buffer.byteLength(bundle) < 100 * 1024, `${Math.round(Buffer.byteLength(bundle) / 1024)} KiB`);
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});
