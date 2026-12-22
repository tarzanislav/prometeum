// Výpis zmenených citlivých ciest v CI (scripts/citlive-cesty.mjs, K3-N1). Je to upozornenie, nie ochrana – testy
// overujú, že nič nevynechá, nedá sa ním podvrhnúť príkaz do záznamu a že sa k ochrane ani nehlási.
// The CI notice about changed sensitive paths: complete, injection-safe and honest about not being protection.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { citlive, parseZmeny, sprava } from '../scripts/citlive-cesty.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const zmeny = (...cesty) => cesty.map((path) => ({ stav: 'M', path }));

describe('citlivé cesty / sensitive paths (K3-N1)', () => {
  it('kontroly, CI, testy, závislosti, konfigurácie a pravidlá sú citlivé', () => {
    for (const [path, skupina] of [
      ['scripts/check-policy.mjs', 'kontroly'], ['packages/dizajn/scripts/generuj.ts', 'kontroly'], ['.github/workflows/ci.yml', 'CI a GitHub'], ['.github/CODEOWNERS', 'CI a GitHub'],
      ['test/check-policy.test.mjs', 'testy kontrol'], ['package.json', 'závislosti a pnpm'], ['packages/jadro/package.json', 'závislosti a pnpm'], ['pnpm-lock.yaml', 'závislosti a pnpm'],
      ['packages/x/.pnpmfile.cjs', 'závislosti a pnpm'], ['tsconfig.base.json', 'konfigurácie'], ['packages/verejna/wrangler.jsonc', 'konfigurácie'], ['packages/citac/wrangler.jsonc', 'konfigurácie'], ['packages/citac/src/index.ts', 'čítač R2'], ['.gitattributes', 'konfigurácie'],
      ['CLAUDE.md', 'pravidlá'], ['docs/adr/0018-dodavatelsky-retazec-v2.md', 'pravidlá'], ['docs/prevadzka/zona.md', 'pravidlá'], ['site/_headers', 'hlavičky a portály'],
      ['portaly/register.json', 'hlavičky a portály'],
    ]) assert.deepEqual(citlive(zmeny(path)), [{ stav: 'M', path, skupina }], path);
    assert.deepEqual(citlive(zmeny('packages/jadro/src/html.ts', 'packages/jadro/test/html.test.ts', 'site/index.html', 'docs/scripts/x.md', 'README.md')), []);
  });

  it('číta výstup gitu a píše jedno upozornenie s celým zoznamom', () => {
    assert.deepEqual(parseZmeny('M\0scripts/a b.mjs\0D\0test/x\0'), [{ stav: 'M', path: 'scripts/a b.mjs' }, { stav: 'D', path: 'test/x' }]);
    assert.deepEqual(parseZmeny(''), []);
    const [upozornenie, ...riadky] = sprava([{ stav: 'M', path: 'scripts/a.mjs' }, { stav: 'D', path: 'test/b.mjs' }, { stav: 'A', path: 'README.md' }]);
    assert.match(upozornenie, /^::warning title=Zmenené citlivé cesty%3A 2 .*::.*nie ochrana\.%0Ascripts\/a\.mjs – zmenený \(kontroly\)%0Atest\/b\.mjs – zmazaný/);
    assert.deepEqual(riadky, ['- scripts/a.mjs – zmenený (kontroly)', '- test/b.mjs – zmazaný (testy kontrol)']);
    assert.deepEqual(sprava(zmeny('README.md')).length, 1);
    assert.doesNotMatch(sprava(zmeny('README.md'))[0], /::/);
  });

  it('dlhý zoznam sa v upozornení skráti, v zázname je celý', () => {
    const vystup = sprava(zmeny(...Array.from({ length: 100 }, (_, i) => `scripts/s${i}.mjs`)));
    assert.equal(vystup.length, 101);
    assert.match(vystup[0], /a ďalšie: 60 \(celý zoznam/);
  });

  it('meno súboru nepodvrhne príkaz do záznamu CI', () => {
    const vystup = sprava(zmeny('scripts/a\n::error::podvrh', 'scripts/50%0A::error::x', 'scripts/\u001b[2Kx'));
    for (const riadok of vystup) assert.ok(!/[\n\r\u001b]/.test(riadok), JSON.stringify(riadok));
    assert.equal(vystup.filter((r) => r.startsWith('::')).length, 1);
    assert.ok(vystup[0].includes('50%250A'));
  });

  it('skript nad dočasným repozitárom: zlučovací commit oproti main, bez rodiča chyba', { timeout: 60_000 }, async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'prometeum-cesty-'));
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
    const git = (...args) => execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: tmp, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const run = () => spawnSync(process.execPath, [join(tmp, 'scripts', 'citlive-cesty.mjs')], { cwd: tmp, env, encoding: 'utf8' });
    try {
      await mkdir(join(tmp, 'scripts'));
      for (const f of ['citlive-cesty.mjs', 'retazec.mjs', 'tajomstva.mjs']) await copyFile(join(root, 'scripts', f), join(tmp, 'scripts', f));
      git('init', '-q', '-b', 'main');
      git('add', '-A');
      git('commit', '-q', '-m', 'zaklad');
      const prvy = run();
      assert.equal(prvy.status, 1);
      assert.match(prvy.stderr, /^::error::.*fetch-depth: 2/);

      git('checkout', '-q', '-b', 'pr');
      await writeFile(join(tmp, 'scripts', 'novy.mjs'), 'x\n');
      git('add', '-A');
      git('commit', '-q', '-m', 'pr 1');
      await writeFile(join(tmp, 'poznamka.md'), 'x\n');
      git('add', '-A');
      git('commit', '-q', '-m', 'pr 2');
      git('checkout', '-q', 'main');
      await mkdir(join(tmp, 'test'));
      await writeFile(join(tmp, 'test', 'v-maine.mjs'), 'x\n');
      git('add', '-A');
      git('commit', '-q', '-m', 'main medzitym');
      git('merge', '-q', '--no-ff', '-m', 'skusobne zlucenie', 'pr');
      const zlucenie = run();
      assert.equal(zlucenie.status, 0, zlucenie.stderr);
      // Oba commity PR, ale nie to, čo medzitým pribudlo v main. / Every PR commit, nothing already on main.
      assert.match(zlucenie.stdout, /scripts\/novy\.mjs – nový \(kontroly\)/);
      assert.doesNotMatch(zlucenie.stdout, /v-maine|poznamka/);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it('CI ho spúšťa pred politikou a s rodičom commitu; nikde netvrdí, že je to ochrana', async () => {
    const ci = await readFile(join(root, '.github/workflows/ci.yml'), 'utf8');
    const poradie = ['fetch-depth: 2', 'run: node scripts/citlive-cesty.mjs', 'run: node scripts/check-policy.mjs --staticke', 'uses: pnpm/action-setup@', 'run: node scripts/check-policy.mjs\n', 'run: pnpm install '].map((text) => ci.indexOf(text));
    assert.ok(poradie.every((i) => i > 0), JSON.stringify(poradie));
    assert.deepEqual(poradie, poradie.toSorted((a, b) => a - b));
    assert.match(await readFile(join(root, 'scripts/citlive-cesty.mjs'), 'utf8'), /NIE JE TO OCHRANA/);
  });
});
