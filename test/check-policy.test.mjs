// Testy kontrol dodávateľského reťazca v2 (ADR-0018, scripts/retazec.mjs): pre každé pravidlo prípad „prejde“ a „zlyhá“.
// Tests for supply-chain checks: every rule has a passing and a failing case; today's repository must pass.
// Chyby sa overujú aj podľa textu, aby test zlyhal, keby pravidlo chýbalo a chybu náhodou zachytilo iné.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { WRANGLER_FILES, badCharacter, checkPaths, checkWorkflow, checkWrangler, parseJsonc } from '../scripts/retazec.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (f) => readFile(join(root, f), 'utf8');
const expectError = (errors, pattern, label) => {
  assert.ok(errors.some((e) => pattern.test(e)), `${label}: očakávaná chyba ${pattern}, dostal som ${JSON.stringify(errors)}`);
};
// Nahradí presne jeden úsek – test, ktorý by nič nezmenil, zlyhá.
const replace = (text, from, to) => {
  assert.ok(text.includes(from), `vzor „${from}“ v texte chýba`);
  return text.replace(from, to);
};

describe('zakázané cesty / forbidden paths (P0-8)', () => {
  it('dnešný repozitár prejde / today\'s repository passes', () => {
    const git = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' });
    const files = git.split('\0').filter(Boolean);
    assert.ok(files.includes('CLAUDE.md') && files.includes('.github/workflows/ci.yml'));
    assert.deepEqual(checkPaths(files), []);
  });

  it('povolené cesty / allowed paths', () => {
    const ok = [
      'CLAUDE.md', '.editorconfig', '.gitattributes', '.gitignore', '.github/CODEOWNERS', '.github/dependabot.yml',
      '.github/workflows/ci.yml', '.github/workflows/tyzden.yaml', 'site/.well-known/security.txt', 'wrangler.jsonc',
      'packages/verejna/wrangler.jsonc', 'packages/jadro/src/agents.ts', 'docs/claude-md.txt', 'docs/adr/0018-x.md',
    ];
    assert.deepEqual(checkPaths(ok), []);
  });

  // Každá položka zoznamu: cesta a text dôvodu, ktorý musí chyba obsahovať.
  const cases = [
    ['.claude/settings.json', /Claude Code/],
    ['packages/jadro/.claude/commands/x.md', /Claude Code/],
    ['.vscode/tasks.json', /VS Code/],
    ['.devcontainer/devcontainer.json', /vývojový kontajner/],
    ['.devcontainer.json', /vývojový kontajner/],
    ['.idea/workspace.xml', /JetBrains/],
    ['.cursor/rules/x.mdc', /Cursor/],
    ['.cursorrules', /Cursor/],
    ['.gemini/settings.json', /Gemini CLI/],
    ['.codex/config.toml', /Codex/],
    ['.windsurf/rules/x.md', /Windsurf/],
    ['.windsurfrules', /Windsurf/],
    ['.mcp.json', /MCP/],
    ['packages/verejna/.mcp.json', /MCP/],
    ['prometeum.code-workspace', /pracovný priestor/],
    ['.envrc', /direnv/],
    ['.husky/pre-commit', /husky/],
    ['.pre-commit-config.yaml', /pre-commit/],
    ['CLAUDE.local.md', /osobné pokyny/],
    ['AGENTS.md', /iné AI nástroje/],
    ['packages/jadro/AGENTS.md', /iné AI nástroje/],
    ['GEMINI.md', /Gemini/],
    ['packages/jadro/CLAUDE.md', /len v koreni/],
    ['docs/CLAUDE.md', /len v koreni/],
    // Veľkosť písmen a bodky či medzery na konci (Windows, macOS).
    ['.Claude/settings.json', /Claude Code/],
    ['.VSCODE/tasks.json', /VS Code/],
    ['.claude. /settings.json', /Claude Code/],
    ['Agents.md', /iné AI nástroje/],
    ['claude.md', /len v koreni/],
    ['CLAUDE.md.', /len v koreni/],
    // Konfigurácia Wranglera len v dvoch kontrolovaných súboroch.
    ['wrangler.json', /Wranglera/],
    ['wrangler.toml', /Wranglera/],
    ['packages/jadro/wrangler.jsonc', /Wranglera/],
    ['Wrangler.jsonc', /Wranglera/],
    // .github len CODEOWNERS, dependabot.yml a workflows.
    ['.github/copilot-instructions.md', /v \.github\//],
    ['.github/actions/x/action.yml', /v \.github\//],
    ['.github/workflows/vnorene/x.yml', /v \.github\//],
    // Ostatné cesty s bodkou (biely zoznam).
    ['.gitmodules', /mimo bieleho zoznamu/],
    ['.npmignore', /mimo bieleho zoznamu/],
    ['.zed/settings.json', /mimo bieleho zoznamu/],
    ['.kiro/hooks/x.json', /mimo bieleho zoznamu/],
    ['.wrangler/deploy/config.json', /mimo bieleho zoznamu/],
    ['packages/jadro/.gitignore', /mimo bieleho zoznamu/],
    ['.GitHub/workflows/x.yml', /mimo bieleho zoznamu/],
    ['site/.hidden', /mimo bieleho zoznamu/],
  ];
  for (const [path, reason] of cases) {
    it(`odmietne ${JSON.stringify(path)}`, () => {
      const errors = checkPaths([path]);
      assert.equal(errors.length, 1, JSON.stringify(errors));
      assert.ok(errors[0].startsWith(`${path}: zakázaná cesta`), errors[0]);
      expectError(errors, reason, path);
    });
  }
});

describe('čítač JSONC / JSONC reader', () => {
  it('prečíta JSON s komentármi a nechá ich znaky v reťazcoch', () => {
    const text = '// úvod\n{ /* blok */ "a": "http://x/*y*/", "b": "// nie komentár", "c": [1, -2.5e3, true, false, null],\n'
      + '"d": { "e": "\\u0041\\n" }, "f": [], "g": {} } // koniec';
    assert.deepEqual(parseJsonc(text), { a: 'http://x/*y*/', b: '// nie komentár', c: [1, -2500, true, false, null], d: { e: 'A\n' }, f: [], g: {} });
  });

  it('prečíta dnešné súbory wrangler.jsonc', async () => {
    const verejna = parseJsonc(await read('packages/verejna/wrangler.jsonc'));
    assert.equal(verejna.name, 'prometeum-verejna');
    assert.equal(verejna.assets.run_worker_first, true);
    assert.equal(parseJsonc(await read('wrangler.jsonc')).workers_dev, false);
  });

  const bad = [
    ['{"a": 1,}', /čiarka pred „}“/],
    ['[1, 2,]', /čiarka pred „]“/],
    ['{"a": 1, "a": 2}', /dvakrát/],
    ['{"__proto__": {"x": 1}}', /__proto__/],
    ['{"a": 1} /* koniec', /neukončený komentár/],
    ['{"a": "bez konca}', /neplatný reťazec/],
    ["{'a': 1}", /kľúč v úvodzovkách/],
    ['{"a" 1}', /očakávam „:“/],
    ['{"a": 1 "b": 2}', /očakávam „,“ alebo „}“/],
    ['[1 2]', /očakávam „,“ alebo „]“/],
    ['{"a": tru}', /neočakávaný znak/],
    ['{"a": 1} x', /text za koncom/],
    ['{"a": "\\x41"}', /neplatný reťazec/],
    [`${'['.repeat(30)}${']'.repeat(30)}`, /hlboké vnorenie/],
    ['{"a": 1}\r\n', /U\+000D/],
    ['// komentár "x"\n{}', /U\+2028/],
    ['{"a": "‮"}', /U\+202E/],
    ['﻿{}', /U\+FEFF/],
  ];
  for (const [text, pattern] of bad) {
    it(`odmietne ${JSON.stringify(text).slice(0, 40)}`, () => {
      assert.throws(() => parseJsonc(text), (e) => e instanceof SyntaxError && pattern.test(e.message));
    });
  }

  it('hlási riadok zakázaného znaku', () => {
    assert.equal(badCharacter('a\nb'), null);
    assert.match(badCharacter('a\n\tb\n​'), /^riadok 3: zakázaný znak U\+200B/);
  });
});

describe('wrangler.jsonc (P0-6)', () => {
  const ROOT = 'wrangler.jsonc';
  const VEREJNA = 'packages/verejna/wrangler.jsonc';
  // Variant dnešného súboru: zmena objektu a zápis ako JSON (platné JSONC).
  const variant = async (file, change) => {
    const cfg = parseJsonc(await read(file));
    change(cfg);
    return checkWrangler(JSON.stringify(cfg, null, 2), file);
  };

  it('dnešné súbory prejdú / today\'s files pass', async () => {
    for (const f of WRANGLER_FILES) assert.deepEqual(checkWrangler(await read(f), f), [], f);
  });

  it('neznámy súbor a nečitateľný obsah', async () => {
    expectError(checkWrangler('{}', 'packages/jadro/wrangler.jsonc'), /neznámy konfiguračný súbor/, 'súbor');
    expectError(checkWrangler('{"a": 1,}', ROOT), /nedá sa prečítať – riadok 1: čiarka/, 'JSONC');
    expectError(checkWrangler('[]', ROOT), /koreň musí byť objekt/, 'koreň');
  });

  for (const key of ['workers_dev', 'preview_urls', 'send_metrics']) {
    it(`${key} musí byť výslovne false`, async () => {
      for (const file of WRANGLER_FILES) {
        expectError(await variant(file, (c) => { c[key] = true; }), new RegExp(`${key} musí byť výslovne false`), file);
        expectError(await variant(file, (c) => { delete c[key]; }), new RegExp(`${key} musí byť výslovne false`), file);
      }
    });
  }

  it('kľúč cache nikde (Workers Cache)', async () => {
    expectError(await variant(VEREJNA, (c) => { c.cache = { enabled: true }; }), /„cache“ je zakázaný – Workers Cache/, 'koreň');
    expectError(await variant(ROOT, (c) => { c.assets.cache = true; }), /„assets\.cache“ je zakázaný/, 'vnorený');
    expectError(await variant(VEREJNA, (c) => { c.routes[0].cache = 1; }), /„routes\[0\]\.cache“ je zakázaný/, 'v zozname');
  });

  it('neznámy kľúč najvyššej úrovne / unknown top-level key', async () => {
    for (const key of ['env', 'kv_namespaces', 'd1_databases', 'services', 'compatibility_flags']) {
      expectError(await variant(VEREJNA, (c) => { c[key] = []; }), new RegExp(`neznámy kľúč „${key}“`), key);
    }
    // Brána ostáva statická: bez kódu, premenných a R2 (ADR-0013).
    for (const key of ['main', 'vars', 'r2_buckets']) {
      expectError(await variant(ROOT, (c) => { c[key] = {}; }), new RegExp(`neznámy kľúč „${key}“`), key);
    }
  });

  it('väzba statických súborov len ASSETS', async () => {
    assert.deepEqual(await variant(ROOT, (c) => { c.assets.binding = 'ASSETS'; }), []);
    assert.deepEqual(await variant(ROOT, (c) => { delete c.assets; }), []);
    expectError(await variant(VEREJNA, (c) => { c.assets.binding = 'SUBORY'; }), /len ASSETS/, 'binding');
    expectError(await variant(VEREJNA, (c) => { c.assets = 'site'; }), /assets musí byť objekt/, 'assets');
    expectError(await variant(VEREJNA, (c) => { c.assets = null; }), /assets musí byť objekt/, 'null');
  });

  it('run_worker_first len zo zoznamu vzorov', async () => {
    assert.deepEqual(await variant(VEREJNA, (c) => { c.assets.run_worker_first = ['/*', '!/assets/*', '!/favicon.svg']; }), []);
    for (const v of [false, ['/*'], ['/*', '!/favicon.svg', '!/assets/*'], ['/*', '!/assets/*', '!/favicon.svg', '!/x']]) {
      expectError(await variant(VEREJNA, (c) => { c.assets.run_worker_first = v; }), /run_worker_first .* nie je v zozname/, JSON.stringify(v));
    }
    expectError(await variant(ROOT, (c) => { c.assets.run_worker_first = true; }), /run_worker_first true nie je v zozname/, 'brána');
  });

  it('premenné len PLATFORM_DOMAIN ako reťazec', async () => {
    expectError(await variant(VEREJNA, (c) => { c.vars.TOKEN = 'x'; }), /premenná „TOKEN“ nie je povolená/, 'nová');
    expectError(await variant(VEREJNA, (c) => { c.vars.PLATFORM_DOMAIN = 1; }), /premenná „PLATFORM_DOMAIN“ nie je povolená/, 'typ');
    expectError(await variant(VEREJNA, (c) => { c.vars = []; }), /vars musí byť objekt/, 'tvar');
    assert.deepEqual(await variant(VEREJNA, (c) => { delete c.vars; }), []);
    expectError(await variant(VEREJNA, (c) => { c.vars = null; }), /vars musí byť objekt/, 'null');
  });

  it('R2 len ZVEREJNENE → prometeum-tlac v EÚ', async () => {
    const ok = { binding: 'ZVEREJNENE', bucket_name: 'prometeum-tlac', jurisdiction: 'eu' };
    assert.deepEqual(await variant(VEREJNA, (c) => { c.r2_buckets = [ok]; }), []);
    assert.deepEqual(await variant(VEREJNA, (c) => { c.r2_buckets = []; }), []);
    const bad = [
      { ...ok, bucket_name: 'prometeum-koncepty' },
      { ...ok, binding: 'KONCEPTY' },
      { binding: 'ZVEREJNENE', bucket_name: 'prometeum-tlac' },
      { ...ok, preview_bucket_name: 'x' },
    ];
    for (const b of bad) {
      expectError(await variant(VEREJNA, (c) => { c.r2_buckets = [b]; }), /väzba R2 č\. 1 nie je povolená/, JSON.stringify(b));
    }
    expectError(await variant(VEREJNA, (c) => { c.r2_buckets = [ok, ok]; }), /väzba R2 č\. 2 nie je povolená/, 'dvakrát');
    expectError(await variant(VEREJNA, (c) => { c.r2_buckets = ok; }), /r2_buckets musí byť zoznam/, 'tvar');
    expectError(await variant(VEREJNA, (c) => { c.r2_buckets = null; }), /r2_buckets musí byť zoznam/, 'null');
  });
});

describe('GitHub workflowy (P2-2)', () => {
  const F = '.github/workflows/x.yml';
  const BASE = [
    'name: CI',
    'on:',
    '  pull_request:',
    '  push:',
    '    branches: [main]',
    '  schedule:',
    '    # komentár',
    "    - cron: '17 5 * * 1'",
    '  workflow_dispatch:',
    'permissions:',
    '  contents: read',
    'concurrency:',
    '  group: ci-${{ github.ref }}',
    '  cancel-in-progress: true',
    'env:',
    "  A: 'b'",
    'jobs:',
    '  kontroly:',
    '    name: "Kontroly / Checks"',
    '    runs-on: ubuntu-latest',
    '    timeout-minutes: 10',
    '    permissions:',
    '      contents: read',
    '    steps:',
    '      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1',
    '        with:',
    '          persist-credentials: false',
    '          package-manager-cache: false',
    '      - uses: ./nastroje/akcia',
    '      - name: Politika',
    '        env:',
    '          TITLE: x',
    '        run: node scripts/check-policy.mjs',
    '      - name: Viac',
    '        run: |',
    '          echo "a: b"',
    '',
    '          # nie je komentár YAML',
    '',
  ].join('\n');
  const check = (text) => checkWorkflow(text, F);
  const fails = (text, pattern, label = pattern.source) => expectError(check(text), pattern, label);

  it('dnešný ci.yml a vzor prejdú / today\'s ci.yml passes', async () => {
    assert.deepEqual(checkWorkflow(await read('.github/workflows/ci.yml'), '.github/workflows/ci.yml'), []);
    assert.deepEqual(check(BASE), []);
    // Zoznam vetiev aj ako položky pod sebou.
    assert.deepEqual(check(replace(BASE, 'branches: [main]', 'branches:\n      - main')), []);
  });

  it('spúšťače len pull_request, push na main, schedule, workflow_dispatch', () => {
    for (const t of ['pull_request_target', 'workflow_run', 'issue_comment', 'release', 'pull_request_review']) {
      fails(replace(BASE, '  workflow_dispatch:', `  ${t}:`), new RegExp(`spúšťač „${t}“ je zakázaný`), t);
    }
    fails(replace(BASE, 'branches: [main]', 'branches: [main, dev]'), /push smie byť len na vetvu main/);
    fails(replace(BASE, 'branches: [main]', "branches: ['*']"), /nerozpoznaná hodnota/);
    fails(replace(BASE, 'branches: [main]', 'branches:\n      - main\n      - dev'), /push smie byť len na vetvu main/);
    fails(replace(BASE, 'branches: [main]', 'branches: main'), /branches musí byť zoznam/);
    fails(replace(BASE, '  push:\n    branches: [main]', '  push:'), /push smie byť len na vetvu main/);
    fails(replace(BASE, 'branches: [main]', "tags: ['v*']"), /push: povolené je len branches: \[main\], nie „tags“/);
    fails(replace(BASE, '  pull_request:', '  pull_request:\n    types: [closed]'), /tu nemôže byť vnorený kľúč/);
    fails(replace(BASE, 'on:\n  pull_request:\n', 'on: [push]\nx:\n  pull_request:\n'), /on: spúšťače píš ako mapu/);
    fails(replace(BASE, 'on:', 'zapnute:'), /kľúč „zapnute“ tu nie je povolený/);
  });

  it('permissions len contents: read (workflow aj job)', () => {
    fails(replace(BASE, 'permissions:\n  contents: read\n', ''), /chýba permissions: contents: read na úrovni workflowu/);
    fails(replace(BASE, '  contents: read', '  contents: write'), /contents smie byť len read, nie „write“/);
    fails(replace(BASE, '  contents: read', '  contents: read\n  id-token: write'), /permissions: „id-token“ je zakázané/);
    fails(replace(BASE, '      contents: read', '      actions: read'), /permissions: „actions“ je zakázané/);
    fails(replace(BASE, 'permissions:\n  contents: read', 'permissions: write-all'), /permissions musí byť mapa/);
    fails(replace(BASE, 'permissions:\n  contents: read', 'permissions:'), /3?:? ?permissions musí obsahovať contents: read/);
  });

  it('uses: len 40-znakové SHA alebo lokálne ./', () => {
    const sha = '3d3c42e5aac5ba805825da76410c181273ba90b1';
    for (const ref of ['actions/checkout@v7', `actions/checkout@${sha.slice(0, 7)}`, `actions/checkout@${sha.toUpperCase()}`,
      'docker://alpine:3', './../mimo', './.github/actions/x', `actions/checkout@${sha}x`]) {
      fails(replace(BASE, `actions/checkout@${sha}`, ref), /musí byť pripnuté na 40-znakové SHA/, ref);
    }
    assert.deepEqual(check(replace(BASE, `actions/checkout@${sha}`, `github/codeql-action/init@${sha}`)), []);
  });

  it('bez actions/cache a volieb cache', () => {
    const sha = '3d3c42e5aac5ba805825da76410c181273ba90b1';
    for (const a of [`actions/cache@${sha}`, `actions/cache/restore@${sha}`, `actions/cache/save@${sha}`]) {
      fails(replace(BASE, `actions/checkout@${sha}`, a), /actions\/cache je zakázané/, a);
    }
    fails(replace(BASE, 'persist-credentials: false', 'cache: pnpm'), /voľba „cache“ je zakázaná/);
    fails(replace(BASE, 'persist-credentials: false', 'cache-dependency-path: pnpm-lock.yaml'), /voľba „cache-dependency-path“/);
    fails(replace(BASE, 'package-manager-cache: false', 'package-manager-cache: true'), /voľba „package-manager-cache“/);
  });

  it('výrazy: v run nikdy, inde len bezpečné', () => {
    fails(replace(BASE, 'echo "a: b"', 'echo "${{ github.event.pull_request.title }}"'), /v run: je zakázaný/);
    fails(replace(BASE, 'node scripts/check-policy.mjs', 'echo ${{ github.head_ref }}'), /v run: je zakázaný/);
    fails(replace(BASE, 'node scripts/check-policy.mjs', 'echo ${{ github.ref }}'), /v run: je zakázaný/);
    fails(replace(BASE, '# nie je komentár YAML', '# ${{ github.event.issue.body }}'), /v run: je zakázaný/);
    fails(replace(BASE, 'TITLE: x', 'TITLE: ${{ github.event.issue.title }}'), /výraz \$\{\{ github\.event\.issue\.title \}\} nie je povolený/);
    fails(replace(BASE, 'TITLE: x', "TITLE: ${{ github['event']['issue'] }}"), /nie je povolený/);
    fails(replace(BASE, "A: 'b'", 'A: ${{ inputs.x }}'), /výraz \$\{\{ inputs\.x \}\} nie je povolený/);
    fails(replace(BASE, '    # komentár', '    # ${{ github.head_ref }}'), /github\.head_ref \}\} nie je povolený/);
    fails(replace(BASE, 'group: ci-${{ github.ref }}', 'group: ci-${{ github.ref'), /neukončený výraz/);
    // Escape v dvojitých úvodzovkách by z \x24{{ urobil výraz – odmietne sa celá hodnota.
    fails(replace(BASE, 'TITLE: x', 'TITLE: "\\x24{{ github.event.issue.title }}"'), /nerozpoznaná hodnota/);
    assert.deepEqual(check(replace(BASE, 'group: ci-${{ github.ref }}', 'group: ${{ github.workflow }}-${{ github.event_name }}-${{ github.sha }}')), []);
  });

  it('runs-on len hostované runnery GitHubu', () => {
    fails(replace(BASE, 'runs-on: ubuntu-latest', 'runs-on: self-hosted'), /runs-on: len hostované runnery/);
    assert.deepEqual(check(replace(BASE, 'runs-on: ubuntu-latest', 'runs-on: ubuntu-24.04')), []);
  });

  it('nerozpoznaný YAML = chyba / anything unrecognised fails', () => {
    const cases = [
      [replace(BASE, 'name: CI', '---\nname: CI'), /nerozpoznaný riadok/],
      [replace(BASE, "A: 'b'", 'A: &kotva b'), /nerozpoznaná hodnota/],
      [replace(BASE, "A: 'b'", 'A: *kotva'), /nerozpoznaná hodnota/],
      [replace(BASE, "A: 'b'", 'A: !!str b'), /nerozpoznaná hodnota/],
      [replace(BASE, "A: 'b'", 'A: {x: 1}'), /nerozpoznaná hodnota/],
      [replace(BASE, "A: 'b'", 'A: [x, "y"]'), /nerozpoznaná hodnota/],
      [replace(BASE, "A: 'b'", "A: 'neukončené"), /nerozpoznaná hodnota/],
      [replace(BASE, "A: 'b'", 'A: x: y'), /nerozpoznaná hodnota/],
      [replace(BASE, "A: 'b'", '<<: *kotva'), /nerozpoznaný riadok/],
      [replace(BASE, "A: 'b'", '"A": b'), /nerozpoznaný riadok/],
      [replace(BASE, "  A: 'b'", "\tA: 'b'"), /tabulátor v odsadení/],
      [replace(BASE, '    timeout-minutes: 10', '    timeout-minutes: 10\n    if: always()'), /kľúč „if“ tu nie je povolený/],
      [replace(BASE, 'env:', 'defaults:\n  run:\n    shell: bash\nenv:'), /kľúč „defaults“ tu nie je povolený/],
      [replace(BASE, '        run: node scripts/check-policy.mjs', '        shell: python\n        run: x'), /kľúč „shell“ tu nie je povolený/],
      [replace(BASE, 'name: CI', 'name: CI\n  pokracovanie'), /nerozpoznaný riadok/],
      [replace(BASE, 'name: CI', 'name: CI\n  vnorene: x'), /tu nemôže byť vnorený kľúč/],
      [replace(BASE, 'name: CI', 'name: CI\n  - x'), /nerozpoznaná položka zoznamu/],
      [replace(BASE, '    name: "Kontroly / Checks"', '    name: x\n    name: y'), /kľúč „name“ je v tej istej mape dvakrát/],
      [replace(BASE, '    timeout-minutes: 10', '   timeout-minutes: 10'), /nerovnaké odsadenie/],
      [replace(BASE, '      - name: Viac', '     - name: Viac'), /nerovnaké odsadenie/],
      [replace(BASE, '    steps:\n      - uses', '    steps:\n    - uses'), /nerozpoznaná položka zoznamu/],
      [replace(BASE, '    steps:', '    steps:\n      name: x'), /tu nemôže byť vnorený kľúč/],
      [replace(BASE, '    name: "Kontroly / Checks"', '    name: |\n      viacriadkové'), /očakáva jednoduchú hodnotu/],
      [replace(BASE, '    steps:', '    steps: x'), /kľúč „steps“ očakáva vnorené hodnoty/],
      [replace(BASE, "    - cron: '17 5 * * 1'", '    - x'), /nerozpoznaný riadok/],
      [replace(BASE, '    branches: [main]', '    branches:\n      - [main]'), /nerozpoznaná hodnota položky/],
      [replace(BASE, '        run: |', '        run: |2'), /nerozpoznaná hodnota/],
      [replace(BASE, '        run: |', '        run: >'), /nerozpoznaná hodnota/],
      [`${BASE}\r\n`, /U\+000D/],
      [replace(BASE, 'name: CI', 'name: CI\u0085'), /U\+0085/],
      [replace(BASE, 'echo "a: b"', 'echo ‮b'), /U\+202E/],
    ];
    for (const [text, pattern] of cases) fails(text, pattern);
  });

  it('chýbajúce on: a jobs:', () => {
    const errors = check('# prázdny\n');
    expectError(errors, /chýba on:/, 'on');
    expectError(errors, /chýba jobs:/, 'jobs');
    expectError(errors, /chýba permissions/, 'permissions');
  });
});
