// Načíta každý modul v packages/*/src, aby meranie pokrytia videlo aj súbory bez testov (nález Strážcu S2, M1-1).
// Imports every source module so that coverage also counts files no test imports yet.
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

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
    if (pkg.isDirectory()) files.push(...(await sources(join(packagesDir, pkg.name, 'src'))));
  }
  assert.ok(files.length > 0, 'no source modules found');
  for (const file of files) await import(pathToFileURL(file).href);
});
