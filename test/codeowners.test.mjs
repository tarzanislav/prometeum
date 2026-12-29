// CODEOWNERS (audit N9): citlivé súbory triedy R3 sú uvedené zvlášť a každý vzor ukazuje na niečo, čo v repozitári je –
// preklep by vlastníka ticho vynechal. / Sensitive R3 files are listed and every pattern matches something in the repo.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { citlive } from '../scripts/citlive-cesty.mjs';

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
  // Trieda R3 z CLAUDE.md, kap. 3: ku každej položke tabuľky konkrétne súbory (K3-N13). Prihlásenie, oprávnenia,
  // nahrávanie, skóre a zálohy zatiaľ v repozitári nie sú. / The R3 row of CLAUDE.md, item by item.
  const R3 = {
    'renderer a escaping': ['packages/jadro/src/html.ts', 'packages/jadro/src/page.ts', 'packages/jadro/src/blocks/inline.ts', 'packages/jadro/src/blocks/url.ts', 'packages/jadro/src/portal/kostra.ts'],
    úložisko: ['packages/verejna/src/podavanie.ts', 'packages/verejna/src/index.ts', 'packages/citac/src/index.ts', 'packages/tlac/src/tlac.ts', 'packages/jadro/src/tlac/manifest.ts', 'packages/jadro/src/tlac/cesta.ts'],
    'CSP a hlavičky': ['packages/verejna/src/headers.ts', 'packages/jadro/src/tlac/staticke.ts', 'packages/jadro/src/tlac/brana.ts', 'packages/jadro/src/tlac/tokenizer.ts', 'site/_headers'],
    'závislosti a package.json': ['pnpm-workspace.yaml', 'pnpm-lock.yaml', 'package.json', 'packages/jadro/package.json'],
    'tsconfig*.json': ['tsconfig.base.json', 'packages/jadro/tsconfig.json', 'packages/jadro/tsconfig.test.json'],
    'scripts/ a testy kontrol': ['scripts/retazec.mjs', 'packages/dizajn/scripts/generuj.ts', 'test/check-policy.test.mjs'],
    '.github/': ['.github/workflows/ci.yml', '.github/CODEOWNERS', '.github/dependabot.yml'],
    'wrangler.jsonc': ['wrangler.jsonc', 'packages/verejna/wrangler.jsonc', 'packages/verejna/worker-configuration.d.ts', 'packages/citac/wrangler.jsonc', 'packages/citac/worker-configuration.d.ts'],
    'CLAUDE.md, ADR a prevádzka': ['CLAUDE.md', 'docs/adr/0018-dodavatelsky-retazec-v2.md', 'docs/prevadzka/zona.md'],
    'konfigurácie nástrojov': ['.gitattributes', '.gitignore', '.editorconfig'],
    'smerovanie a register': ['portaly/register.json', 'packages/jadro/src/portals/reserved.ts', 'packages/jadro/src/portals/route.ts', 'packages/verejna/src/handler.ts'],
  };
  const vlastne = riadky.filter(([vzor]) => vzor !== '*').map(([vzor]) => regex(vzor));
  for (const [oblast, cesty] of Object.entries(R3)) {
    it(`R3 – ${oblast}: každý súbor má vlastný vzor / its own pattern`, () => {
      for (const cesta of cesty) {
        assert.ok(subory.includes(cesta), `${cesta}: v repozitári nie je`);
        assert.ok(vlastne.some((vzor) => vzor.test(cesta)), `${cesta}: chýba v CODEOWNERS`);
      }
    });
  }

  // Čo CI hlási ako citlivú cestu, má aj vlastníka – zoznamy sa nerozídu. / Both lists stay in step.
  it('každá citlivá cesta z upozornenia CI je aj v CODEOWNERS', () => {
    const citliveSubory = citlive(subory.map((path) => ({ stav: 'M', path }))).map(({ path }) => path);
    assert.ok(citliveSubory.length > 50);
    for (const cesta of citliveSubory) assert.ok(vlastne.some((vzor) => vzor.test(cesta)), cesta);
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
