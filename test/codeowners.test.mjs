// CODEOWNERS (audit N9): citlivé súbory triedy R3 sú uvedené zvlášť a každý vzor ukazuje na niečo, čo v repozitári je –
// preklep by vlastníka ticho vynechal. / Sensitive R3 files are listed and every pattern matches something in the repo.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const riadky = (await readFile(join(root, '.github/CODEOWNERS'), 'utf8'))
  .split('\n')
  .map((riadok) => riadok.trim())
  .filter((riadok) => riadok !== '' && !riadok.startsWith('#'))
  .map((riadok) => riadok.split(/\s+/));
const vzory = riadky.map(([vzor]) => vzor);
const subory = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);

/** Vzor CODEOWNERS (len tvary, ktoré tu používame) ako regulárny výraz. / A CODEOWNERS pattern as a regex. */
const regex = (vzor) => {
  const telo = vzor.slice(1).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '[^/]*');
  return new RegExp(`^${telo}${vzor.endsWith('/') ? '' : '$'}`);
};

describe('CODEOWNERS (N9)', () => {
  it('uvádza citlivé súbory R3 / lists the sensitive R3 files', () => {
    for (const vzor of [
      '/portaly/', '/packages/verejna/src/headers.ts', '/packages/jadro/src/html.ts', '/packages/jadro/src/tlac/brana.ts',
      // Strážca I8: tokenizér, cesta, manifest, podávanie a vstupný bod Workera. / Finding I8.
      '/packages/jadro/src/tlac/tokenizer.ts', '/packages/jadro/src/tlac/cesta.ts', '/packages/jadro/src/tlac/manifest.ts',
      '/packages/verejna/src/podavanie.ts', '/packages/verejna/src/index.ts',
    ]) {
      assert.ok(vzory.includes(vzor), vzor);
    }
  });

  it('každý vzor má vlastníka a zodpovedá súboru v repozitári / every pattern has an owner and matches a file', () => {
    assert.equal(vzory[0], '*');
    for (const [vzor, ...vlastnici] of riadky) {
      assert.ok(vlastnici.length > 0 && vlastnici.every((v) => /^@[A-Za-z0-9-]+$/.test(v)), vzor);
      if (vzor === '*') continue;
      assert.ok(vzor.startsWith('/'), `${vzor}: vzor od koreňa`);
      assert.ok(subory.some((subor) => regex(vzor).test(subor)), `${vzor}: nič v repozitári`);
    }
    assert.equal(regex('/packages/*/package.json').test('packages/jadro/package.json'), true);
    assert.equal(regex('/packages/*/package.json').test('packages/jadro/x/package.json'), false);
    assert.equal(regex('/scripts/').test('scripts/x.mjs'), true);
    assert.equal(regex('/LICENSE').test('LICENSE.md'), false);
  });
});
