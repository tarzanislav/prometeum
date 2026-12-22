// Koreňový package.json, pnpm-lock.yaml, tsconfig a priečinky balíkov (scripts/baliky.mjs; K3-N4, N5, N10): každé
// pravidlo má prípad „prejde“ aj „zlyhá“ a dnešný repozitár prejde. / Every rule passes and fails; today's repo passes.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { LINEARNE, pomerRastu } from '../packages/jadro/test/support/cas.ts';
import {
  LOCKFILE_SHA256, PACKAGE_MANAGER, ROOT_DEPENDENCIES, SCRIPTS, checkLockfile, checkLockfileHash, checkManifest, checkPackageDirs, checkRootPackage, checkScripts, checkTsconfig, isTsconfig,
} from '../scripts/baliky.mjs';
import { parseJsonc } from '../scripts/retazec.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (f) => readFile(join(root, f), 'utf8');
const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
const ROOT = JSON.parse(await read('package.json'));
const LOCK = await read('pnpm-lock.yaml');
const expectError = (errors, pattern, label) => {
  assert.ok(errors.some((e) => pattern.test(e)), `${label}: očakávaná chyba ${pattern}, dostal som ${JSON.stringify(errors)}`);
};
const replace = (text, from, to) => {
  assert.ok(text.includes(from), `vzor „${from}“ v texte chýba`);
  return text.replace(from, to);
};

describe('koreňový package.json / root manifest (K3-N5)', () => {
  const variant = (change) => {
    const pkg = structuredClone(ROOT);
    change(pkg);
    return checkRootPackage(JSON.stringify(pkg));
  };

  it('dnešný súbor prejde a zoznam mu zodpovedá', async () => {
    assert.deepEqual(checkRootPackage(await readFile(join(root, 'package.json'))), []);
    assert.deepEqual(ROOT.devDependencies, ROOT_DEPENDENCIES);
    assert.equal(ROOT.packageManager, PACKAGE_MANAGER);
  });

  it('závislosť z gitu, súboru, aliasu či adresy zlyhá', () => {
    for (const spec of [
      'git+https://evil.example/x.git', 'github:zly/wrangler', 'zly/wrangler', 'file:../x', 'link:../x', 'npm:evil@1.0.0', 'https://evil.example/x.tgz', '^4.167.0', '~4.167.0', '4.x', '*',
      'latest', '', 4, null, 'workspace:*', '4.167.0-rc.1',
    ]) {
      expectError(variant((p) => { p.devDependencies.wrangler = spec; }), /závislosť „wrangler“ musí mať presnú verziu z registra/, String(spec));
    }
  });

  it('len schválené mená a verzie', () => {
    expectError(variant((p) => { p.devDependencies['left-pad'] = '1.3.0'; }), /závislosť „left-pad“ nie je v zozname schválených/, 'nová');
    expectError(variant((p) => { p.devDependencies.constructor = '1.3.0'; }), /závislosť „constructor“ nie je v zozname/, 'meno z prototypu');
    expectError(variant((p) => { p.devDependencies.wrangler = '4.168.0'; }), /má verziu 4\.168\.0, schválená je 4\.167\.0/, 'verzia');
    expectError(variant((p) => { delete p.devDependencies.typescript; }), /chýba závislosť „typescript“/, 'chýba');
    expectError(variant((p) => { delete p.devDependencies; }), /devDependencies musí byť objekt/, 'bez objektu');
  });

  it('žiadne resolutions, overrides, pnpm ani neznáme pole', () => {
    for (const pole of ['resolutions', 'overrides', 'pnpm']) expectError(variant((p) => { p[pole] = { wrangler: 'npm:evil@1' }; }), new RegExp(`pole „${pole}“ je zakázané`), pole);
    for (const pole of ['dependencies', 'optionalDependencies', 'peerDependencies', 'workspaces', 'bin', 'exports', 'devEngines', 'catalog', 'config']) {
      expectError(variant((p) => { p[pole] = {}; }), new RegExp(`neznáme pole „${pole}“`), pole);
    }
  });

  it('packageManager a engines presne', () => {
    for (const v of ['pnpm@9.0.0', 'pnpm@12.23.0+sha512.abc', 'npm@11.0.0', 'pnpm@https://evil.example/pnpm.tgz', undefined]) {
      expectError(variant((p) => { p.packageManager = v; }), /packageManager musí byť presne „pnpm@12\.23\.0“/, String(v));
    }
    expectError(variant((p) => { p.engines.node = '>=18'; }), /engines musí byť presne/, 'node');
    expectError(variant((p) => { p.engines.pnpm = '9'; }), /engines musí byť presne/, 'pnpm');
  });

  it('nečitateľný či dvojznačný súbor zlyhá', async () => {
    expectError(checkRootPackage('{'), /nedá sa prečítať/, 'JSON');
    expectError(checkRootPackage('[]'), /koreň musí byť objekt/, 'pole');
    expectError(checkRootPackage(Buffer.from([0xff])), /nie je platné UTF-8/, 'UTF-8');
    expectError(checkRootPackage(replace(await read('package.json'), '"packageManager"', '"packageManager": "pnpm@9.0.0",\n  "packageManager"')), /kľúč „packageManager“ je dvakrát/, 'dvakrát');
  });
});

describe('package.json balíkov / package manifests (K3-N4)', () => {
  it('dnešné prejdú, zakázané polia nie', async () => {
    for (const f of files.filter((x) => x.endsWith('package.json'))) assert.deepEqual(checkManifest(await read(f), f).errors, [], f);
    for (const pole of ['resolutions', 'overrides', 'pnpm']) expectError(checkManifest(`{"${pole}": {}}`, 'x').errors, new RegExp(`^x: pole „${pole}“ je zakázané`), pole);
    assert.equal(checkManifest('{"a": 1,}', 'x').value, undefined);
  });

  it('každý priečinok packages/<meno>/ má package.json', () => {
    assert.deepEqual(checkPackageDirs(files), []);
    assert.deepEqual(checkPackageDirs(['packages/a/package.json', 'packages/a/src/x.ts', 'docs/b/x.md', 'packages/README.md']), []);
    assert.deepEqual(checkPackageDirs(['packages/zly/package.yaml', 'packages/a/package.json']), ['packages/zly: chýba package.json (ADR-0018)']);
    assert.deepEqual(checkPackageDirs(['packages/b/src/package.json']), ['packages/b: chýba package.json (ADR-0018)']);
  });
});

describe('skripty v package.json – presné texty / exact script texts (O-1)', () => {
  const manifests = files.filter((x) => x.split('/').at(-1) === 'package.json');

  it('dnešné súbory prejdú a zoznam nemá nič navyše', async () => {
    assert.deepEqual([...SCRIPTS.keys()].sort(), [...manifests].sort());
    for (const f of manifests) {
      const pkg = JSON.parse(await read(f));
      assert.deepEqual(checkScripts(pkg, f), [], f);
      assert.deepEqual(pkg.scripts, SCRIPTS.get(f), f);
    }
  });

  it('iný text pod schváleným menom zlyhá v každom package.json', () => {
    for (const [f, schvalene] of SCRIPTS) {
      for (const [meno, text] of Object.entries(schvalene)) {
        for (const iny of ['true', `true # ${text}`, `${text} `, `${text} && node x.mjs`, '', null, [text]]) {
          assert.deepEqual(checkScripts({ scripts: { ...schvalene, [meno]: iny } }, f), [`${f}: skript „${meno}“ sa líši od schváleného textu (SCRIPTS v scripts/baliky.mjs)`]);
        }
      }
    }
  });

  it('skript navyše, chýbajúci, iný tvar či neznámy package.json zlyhá', () => {
    const f = 'packages/jadro/package.json';
    const schvalene = SCRIPTS.get(f);
    for (const meno of ['postinstall', 'prepare', 'pnpm:devPreinstall', 'pretypecheck', 'constructor', 'lab']) {
      expectError(checkScripts({ scripts: { ...schvalene, [meno]: 'node x.mjs' } }, f), new RegExp(`skript „${meno}“ nie je v zozname povolených pre tento balík`), meno);
    }
    assert.deepEqual(checkScripts({ scripts: {} }, f), [`${f}: chýba skript „typecheck“`]);
    assert.deepEqual(checkScripts({}, f), [`${f}: chýba skript „typecheck“`]);
    for (const scripts of [null, [], 'x']) assert.deepEqual(checkScripts({ scripts }, f), [`${f}: scripts musí byť objekt`]);
    for (const iny of ['docs/package.json', 'packages/novy/package.json']) expectError(checkScripts({}, iny), /package\.json nie je v zozname schválených/, iny);
  });
});

describe('pnpm-lock.yaml (K3-N5)', () => {
  const RESOLUTION = /resolution: \{integrity: (sha512-[A-Za-z0-9+/=]+)\}/.exec(LOCK);

  it('dnešný súbor prejde', () => {
    assert.deepEqual(checkLockfile(LOCK), []);
    assert.deepEqual(checkLockfile(Buffer.from(LOCK, 'utf8')), []);
    assert.ok(RESOLUTION);
  });

  it('tarball, git, priečinok ani adresa neprejdú', () => {
    const [cele, hash] = RESOLUTION;
    for (const [nove, vzor] of [
      ['resolution: {tarball: https://evil.example/x.tgz}', /tarball: .* je zakázaný/],
      [`resolution: {integrity: ${hash}, tarball: x.tgz}`, /tarball: .* je zakázaný/],
      [`resolution: {integrity: ${hash}, 'tarball': x.tgz}`, /tarball: .* je zakázaný/],
      ['resolution: {type: git, repo: x, commit: abc}', /balík z gitu/],
      ['resolution: {commit: abc}', /balík z gitu/],
      ['resolution: {type: directory, directory: ../x}', /balík z priečinka/],
      ['resolution: {integrity: sha1-abc}', /resolution smie mať len integrity/],
      [`resolution: {integrity: ${hash}, url: x}`, /resolution smie mať len integrity/],
      ['resolution:', /resolution smie mať len integrity/],
      ['"resol\\u0075tion": {}', /úvodzovky či „\\“/],
    ]) expectError(checkLockfile(replace(LOCK, cele, nove)), vzor, nove);
    for (const verzia of ['https://codeload.example/x', 'git+ssh', 'git@evil.example', 'github:zly/x', 'file:../x', 'link:../../mimo', 'link:/etc']) {
      assert.notDeepEqual(checkLockfile(replace(LOCK, 'version: link:../jadro', `version: ${verzia}`)), [], verzia);
    }
  });

  it('hlási riadok; text deprecated je voľný; znaky a kódovanie prísne', () => {
    assert.deepEqual(checkLockfile("a:\n    deprecated: pozri https://example.org \"tarball: x\"\n"), []);
    assert.deepEqual(checkLockfile('a: 1\nb: https://x\n', 'l'), ['l:2: adresa (://) je zakázaný – len balíky z registra npm (ADR-0003)']);
    expectError(checkLockfile('    deprecated: >-\n      https://x\n'), /:2: adresa/, 'viacriadkové');
    expectError(checkLockfile('a: 1\r\n'), /U\+000D/, 'CR');
    expectError(checkLockfile(Buffer.from([0xff])), /nie je platné UTF-8/, 'UTF-8');
  });
});

describe('odtlačok pnpm-lock.yaml / the lockfile fingerprint (O-2)', () => {
  it('dnešný súbor má schválený odtlačok', async () => {
    assert.match(LOCKFILE_SHA256, /^[0-9a-f]{64}$/);
    assert.deepEqual(checkLockfileHash(await readFile(join(root, 'pnpm-lock.yaml'))), []);
    assert.deepEqual(checkLockfileHash(LOCK), []);
  });

  it('zmena, ktorú tvar riadkov nezachytí, zlyhá na odtlačku', () => {
    const balik = `\npackages:\n\n  novy-balik@1.0.0:\n    resolution: {integrity: sha512-${'B'.repeat(86)}==}\n`;
    for (const zmeneny of [replace(LOCK, '\npackages:\n', balik), `${LOCK}\n`, LOCK.slice(0, -1)]) {
      assert.deepEqual(checkLockfile(zmeneny), [], 'tvar je v poriadku');
      assert.equal(checkLockfileHash(zmeneny).length, 1);
    }
  });

  it('chyba povie, ako súbor vrátiť aj ako schváliť zmenu', () => {
    const [chyba] = checkLockfileHash('a: 1\n', 'l');
    const hash = createHash('sha256').update('a: 1\n').digest('hex');
    assert.ok(chyba.startsWith('l: súbor sa líši od schváleného.'), chyba);
    for (const cast of ['git checkout origin/main -- pnpm-lock.yaml', 'ADR-0003', 'LOCKFILE_SHA256 v scripts/baliky.mjs', hash]) assert.ok(chyba.includes(cast), cast);
    assert.deepEqual(checkLockfileHash('a: 1\n', 'l', hash), []);
  });
});

describe('tsconfig (K3-N10)', () => {
  const JADRO = 'packages/jadro/tsconfig.json';
  const variant = async (path, change) => {
    const cfg = parseJsonc(await read(path));
    change(cfg);
    return checkTsconfig(JSON.stringify(cfg), path);
  };

  it('dnešné súbory prejdú', async () => {
    const tsconfigs = files.filter(isTsconfig);
    assert.ok(tsconfigs.length >= 10);
    for (const f of tsconfigs) assert.deepEqual(checkTsconfig(await readFile(join(root, f)), f), [], f);
  });

  it('jadro, dizajn a tlač nemenia žiadnu voľbu – ani cez escape', async () => {
    const text = await read(JADRO);
    for (const kluc of ['lib', 'l\\u0069b', 'types', 'typeRoots', 'strict']) {
      expectError(checkTsconfig(replace(text, '"include"', `"compilerOptions": { "${kluc}": ["dom"] },\n  "include"`), JADRO), /balík jadro pozná len ECMAScript/, kluc);
    }
    for (const balik of ['dizajn', 'tlac']) {
      expectError(await variant(`packages/${balik}/tsconfig.json`, (c) => { c.compilerOptions = { types: ['node'] }; }), /pozná len ECMAScript/, balik);
    }
  });

  it('extends len na koreňový základ, kľúče len zo zoznamu', async () => {
    for (const ciel of ['./iny.json', '../../tsconfig.json', '../tsconfig.base.json', ['../../tsconfig.base.json', './iny.json'], undefined]) {
      expectError(await variant(JADRO, (c) => { c.extends = ciel; }), /extends musí byť presne „\.\.\/\.\.\/tsconfig\.base\.json“/, String(ciel));
    }
    for (const kluc of ['exclude', 'files', 'references', 'typeAcquisition', 'ts-node']) {
      expectError(await variant(JADRO, (c) => { c[kluc] = []; }), new RegExp(`kľúč „${kluc}“ nie je povolený`), kluc);
    }
  });

  it('include pokrýva kód a nič mimo balíka', async () => {
    for (const include of [undefined, [], ['test/**/*.ts'], 'src/**/*.ts']) {
      expectError(await variant(JADRO, (c) => { c.include = include; }), /include (?:smie mať len|musí obsahovať src)/, JSON.stringify(include));
    }
    expectError(await variant(JADRO, (c) => { c.include = ['src/**/*.ts', '../verejna/worker-configuration.d.ts']; }), /include smie mať len/, 'mimo balíka');
    expectError(await variant('packages/jadro/tsconfig.test.json', (c) => { c.include = ['src/**/*.ts']; }), /include musí obsahovať test/, 'testy');
  });

  it('ostatné balíky: len types ["node"] a resolveJsonModule', async () => {
    const VEREJNA = 'packages/verejna/tsconfig.json';
    expectError(await variant(VEREJNA, (c) => { c.compilerOptions.types = ['node']; }), /typy Node\.js patria len do tsconfig\.test\.json/, 'typy');
    expectError(await variant(VEREJNA, (c) => { c.compilerOptions.lib = ['dom']; }), /compilerOptions\.lib nie je povolené/, 'lib');
    expectError(await variant(VEREJNA, (c) => { c.compilerOptions.resolveJsonModule = 'x'; }), /compilerOptions\.resolveJsonModule nie je povolené/, 'hodnota');
    expectError(await variant(VEREJNA, (c) => { c.compilerOptions = []; }), /compilerOptions musí byť objekt/, 'tvar');
    expectError(await variant('packages/verejna/tsconfig.test.json', (c) => { c.compilerOptions.types = ['node', 'zle']; }), /types smie byť len \["node"\]/, 'iné typy');
  });

  it('základ presne, iné miesto nie', async () => {
    const BASE = 'tsconfig.base.json';
    expectError(await variant(BASE, (c) => { c.compilerOptions.lib = ['es2024', 'dom']; }), /líšia od schválených/, 'lib');
    expectError(await variant(BASE, (c) => { c.compilerOptions.strict = false; }), /líšia od schválených/, 'strict');
    expectError(await variant(BASE, (c) => { c.extends = './x.json'; }), /líšia od schválených/, 'extends');
    for (const f of ['tsconfig.json', 'packages/jadro/src/tsconfig.json', 'packages/jadro/tsconfig.iny.json', 'docs/tsconfig.base.json']) {
      assert.ok(isTsconfig(f), f);
      expectError(checkTsconfig('{}', f), /tsconfig smie byť len/, f);
    }
    expectError(checkTsconfig('{"extends": "x",}', JADRO), /nedá sa prečítať – riadok 1: čiarka/, 'JSONC');
    assert.equal(isTsconfig('docs/tsconfig.md'), false);
  });
});

it('kontroly balíkov rastú lineárne / linear time', () => {
  for (const [meno, vytvor, spusti] of [
    ['lockfile', (n) => 'resolution: {integrity: sha512-aaaa\n'.repeat(n), (t) => checkLockfile(t)],
    ['lockfile – jeden riadok', (n) => `    resolution: {integrity: sha512-${'a'.repeat(20 * n)}type:${' '.repeat(20 * n)}`, (t) => checkLockfile(t)],
    ['priečinky', (n) => Array.from({ length: n }, (_, i) => `packages/p${i}/x`), checkPackageDirs],
    ['závislosti', (n) => `{"devDependencies": {${Array.from({ length: n }, (_, i) => `"p${i}": "1.0.0"`).join(',')}}}`, (t) => checkRootPackage(t)],
  ]) {
    const pomer = pomerRastu(vytvor, spusti, 2_000);
    assert.ok(pomer < LINEARNE, `${meno}: ${pomer.toFixed(1)}`);
  }
});
