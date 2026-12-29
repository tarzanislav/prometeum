// Načíta každý modul v packages/*/src, aby meranie pokrytia videlo aj súbory bez testov (nález Strážcu S2, M1-1).
// Imports every source module so that coverage also counts files no test imports yet.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { join } from 'node:path';
import { it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Modul cloudflare:workers je len vo workerd (packages/citac); tu stačí prázdna trieda – správanie čítača overuje
// packages/citac/test/citac.test.ts. / cloudflare:workers exists in workerd only; an empty class is enough to load it.
registerHooks({
  resolve: (meno, kontext, dalej) =>
    meno === 'cloudflare:workers' ? { url: 'data:text/javascript,export class WorkerEntrypoint {}', shortCircuit: true } : dalej(meno, kontext),
});

const packagesDir = fileURLToPath(new URL('../packages/', import.meta.url));

async function sources(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await sources(full)));
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) out.push(full);
  }
  return out;
}

it('every source module loads', async () => {
  const files = [];
  for (const pkg of await readdir(packagesDir, { withFileTypes: true })) {
    const src = join(packagesDir, pkg.name, 'src');
    if (pkg.isDirectory() && existsSync(src)) files.push(...(await sources(src)));
  }
  assert.ok(files.length > 0, 'no source modules found');
  for (const file of files) await import(pathToFileURL(file).href);
});
