// Dodávateľský reťazec v2 (ADR-0018) – čisté funkcie pre scripts/check-policy.mjs: zakázané cesty a režimy súborov,
// wrangler.jsonc, workflowy, dependabot.yml, .gitattributes, pnpm-workspace.yaml a zoznam súborov v site/.
// Koreňový package.json, lockfile a tsconfig sú v scripts/baliky.mjs, tajomstvá v scripts/tajomstva.mjs.
// Supply chain v2: pure checks (no I/O, no dependencies) for tool configs, Wrangler configs and GitHub workflows.
// Každá funkcia vracia zoznam chýb (prázdny = v poriadku); čo kontrola nepozná, odmietne. Zmena tohto súboru je trieda R3.
import { jeSuborTajomstiev } from './tajomstva.mjs';

export const own = (obj, key, missing = undefined) => (Object.hasOwn(obj, key) ? obj[key] : missing);
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
export const same = (a, b) => {
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  }
  if (isObject(a) && isObject(b)) {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]));
  }
  return a === b;
};

// Znaky, ktoré by naša kontrola a nástroj (Wrangler, GitHub) mohli čítať inak alebo ktoré skryjú text pred revíziou:
// riadiace okrem \t a \n (aj \r a U+0085, ktoré YAML berie ako koniec riadka), formátovacie (bidi, nulová šírka, BOM
// kdekoľvek), oddeľovače riadkov U+2028/U+2029 a medzery okrem bežnej (NBSP a i. – YAML a JSONC ich chápu rôzne).
const BAD_CHARACTER = /(?![\t\n ])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Zs}]/u;
export function badCharacter(text) {
  const m = BAD_CHARACTER.exec(text);
  if (!m) return null;
  const code = m[0].codePointAt(0).toString(16).toUpperCase().padStart(4, '0');
  return `riadok ${text.slice(0, m.index).split('\n').length}: zakázaný znak U+${code} (riadiaci, formátovací, oddeľovač riadkov či nezvyčajná medzera)`;
}

// Bajty (blob z indexu gitu, ako ho číta GitHub) sa dekódujú prísne ako UTF-8. BOM sa neodstráni – badCharacter ho
// potom odmietne kdekoľvek. Reťazec sa vráti bez zmeny; neplatné UTF-8 = null.
const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
export function asText(input) {
  if (typeof input === 'string') return input;
  try {
    return UTF8.decode(input);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// 1) Zakázané cesty (P0-8). Nástroje, ktoré po otvorení repozitára samy spúšťajú príkazy alebo čítajú pokyny – červy
//    v roku 2026 sa usadili v .claude/settings.json a .vscode/tasks.json (analýza v3, Z4, Z5).
const TOOL_DIRS = new Map([
  ['.claude', 'nastavenia a hooky Claude Code'],
  ['.vscode', 'VS Code (tasks.json sa spúšťa pri otvorení priečinka)'],
  ['.devcontainer', 'vývojový kontajner (príkazy pri vytvorení)'],
  ['.idea', 'nastavenia JetBrains IDE'],
  ['.cursor', 'nastavenia a pravidlá Cursor'],
  ['.gemini', 'nastavenia Gemini CLI'],
  ['.codex', 'nastavenia Codex'],
  ['.husky', 'Git hooky (husky)'],
]);
const TOOL_FILES = new Map([
  ['.mcp.json', 'servery MCP pre AI nástroje'],
  ['.cursorrules', 'pokyny pre Cursor'],
  ['.envrc', 'direnv (spúšťa sa pri vstupe do priečinka)'],
  ['.pre-commit-config.yaml', 'Git hooky (pre-commit)'],
  ['.devcontainer.json', 'vývojový kontajner (príkazy pri vytvorení)'],
  ['claude.local.md', 'osobné pokyny Claude Code'],
  ['agents.md', 'pokyny pre iné AI nástroje (pokyny sú len v koreňovom CLAUDE.md)'],
  ['gemini.md', 'pokyny pre Gemini (pokyny sú len v koreňovom CLAUDE.md)'],
  ['agent.md', 'pokyny pre iné AI nástroje (pokyny sú len v koreňovom CLAUDE.md)'],
  ['agents.override.md', 'pokyny pre Codex (pokyny sú len v koreňovom CLAUDE.md)'],
  ['qwen.md', 'pokyny pre Qwen Code (pokyny sú len v koreňovom CLAUDE.md)'],
  ['warp.md', 'pokyny pre Warp (pokyny sú len v koreňovom CLAUDE.md)'],
  ['opencode.json', 'nastavenia opencode (príkazy a servery MCP)'],
  ['opencode.jsonc', 'nastavenia opencode (príkazy a servery MCP)'],
  ['crush.json', 'nastavenia Crush (príkazy a servery MCP)'],
  ['crush.md', 'pokyny pre Crush (pokyny sú len v koreňovom CLAUDE.md)'],
  ['devbox.json', 'devbox (príkazy pri vstupe do prostredia)'],
  ['devbox.lock', 'devbox (príkazy pri vstupe do prostredia)'],
  ['mise.toml', 'mise (úlohy a hooky pri vstupe do priečinka)'],
  ['mise.local.toml', 'mise (úlohy a hooky pri vstupe do priečinka)'],
  ['.mise.toml', 'mise (úlohy a hooky pri vstupe do priečinka)'],
  // Lokálna akcia GitHubu: jej kroky kontrola workflowov nečíta, preto sú zakázané aj uses: ./… nižšie.
  ['action.yml', 'lokálna akcia GitHubu (jej kroky kontrola nečíta)'],
  ['action.yaml', 'lokálna akcia GitHubu (jej kroky kontrola nečíta)'],
]);
// Cesty s bodkou sú zakázané, ak nie sú tu: nové nástroje pribúdajú rýchlejšie, než by rástol menovitý zoznam.
const DOT_ALLOWED = new Set(['.editorconfig', '.gitattributes', '.gitignore', '.github/', 'site/.well-known/']);
const GITHUB_ALLOWED = /^\.github\/(?:CODEOWNERS|dependabot\.yml|workflows\/[A-Za-z0-9_-]+\.ya?ml)$/;
export const WRANGLER_FILES = Object.freeze(['wrangler.jsonc', 'packages/citac/wrangler.jsonc', 'packages/verejna/wrangler.jsonc']);

// Windows a macOS nerozlišujú veľkosť písmen a Windows navyše zahodí bodky a medzery na konci mena.
// Ručné skracovanie namiesto /[. ]+$/: regulárny výraz by na dlhom mene trval kvadraticky dlho.
const fold = (name) => {
  let end = name.length;
  while (end > 0 && (name[end - 1] === '.' || name[end - 1] === ' ')) end--;
  return name.slice(0, end).toLowerCase();
};

// Súbory správcu balíkov, ktoré pnpm či npm prečíta alebo spustí skôr, než by ich kontrola uvidela (V1, K3-N3, N4).
// pnpm vo vnorenom priečinku berie najbližší pnpm-workspace.yaml ako koreň – s vlastným pnpmfile, teda s kódom;
// package.yaml a package.json5 číta ako manifest, hoci kontrola pozná len package.json.
// Package-manager files that would run code or hide a manifest from these checks.
const EXACT_NAMES = new Set(['package.json', 'pnpm-workspace.yaml', 'pnpm-lock.yaml']);
// Lockfile a nastavenia iných správcov balíkov kdekoľvek (O-4): nástroje si správcu vyberajú podľa súboru, ktorý nájdu,
// a npm, Yarn, Bun ani Deno nečítajú pnpm-workspace.yaml – neplatil by zákaz inštalačných skriptov ani 7-dňový odklad.
// `.yarnrc*` a `.pnp.*` zachytí pravidlo bodky. / Other package managers would ignore our pnpm policy.
const OTHER_MANAGERS = new Set([
  'yarn.lock', 'package-lock.json', 'npm-shrinkwrap.json', 'bun.lock', 'bun.lockb', 'bunfig.toml', 'deno.json', 'deno.jsonc', 'deno.lock',
]);
function packageManagerFile(path, name, exact) {
  if (/^\.?pnpmfile(?:\.|$)/.test(name)) return 'súbory pnpmfile sú zakázané (pnpm ich spúšťa pri každom príkaze)';
  if (/^pnpm-workspace\.ya?ml$/.test(name) && path !== 'pnpm-workspace.yaml') return 'pnpm-workspace.yaml smie byť len v koreni (vnorený by priniesol vlastné háky)';
  if (/^package\.(?:json5|ya?ml)$/.test(name)) return 'manifest balíka je len package.json (package.yaml a package.json5 kontrola nečíta)';
  if (name === 'pnpm-lock.yaml' && path.includes('/')) return 'pnpm-lock.yaml smie byť len v koreni (kontrola číta len ten)';
  if (EXACT_NAMES.has(name) && exact !== name) return `názov musí byť presne „${name}“`;
  if (OTHER_MANAGERS.has(name)) return 'súbor iného správcu balíkov (projekt používa len pnpm a jeho pravidlá)';
  if (/^\.(?:npmrc|yarnrc(?:\.ya?ml)?)$/.test(name)) return 'nastavenia správcu balíkov patria len do pnpm-workspace.yaml';
  if (/\.gypi?$/.test(name)) return 'súbory .gyp sú zakázané (node-gyp by ich zostavil pri inštalácii)';
  return null;
}

// Len viditeľné ASCII a bez znakov, ktoré Windows nepozná alebo číta inak („\“ je tam oddeľovač, „:“ prúd súboru) –
// inak by sa zakázané meno dalo zapísať tak, že ho zoznam nespozná (K3-N15). / Printable ASCII paths only.
const PLAIN_PATH = /^[ -~]+$/;
const WINDOWS_SPECIAL = /[\\:*?"<>|]/;
/** Cesta či správa do výpisu: riadiace a formátovacie znaky ako \u{…}, aby nepodvrhli riadok záznamu CI. / Safe output. */
export const printable = (text) => text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (c) => `\\u{${c.codePointAt(0).toString(16)}}`);

function forbiddenPath(path) {
  const parts = path.split('/');
  const names = parts.map(fold);
  const last = names.at(-1);
  // pnpm číta z node_modules/.pnpm-config pluginy (configDependencies) a ich pnpmfile pri každom príkaze (V1).
  if (names.includes('node_modules')) return 'node_modules do repozitára nepatrí (pnpm by z neho načítal pluginy a háky)';
  for (const [i, name] of names.entries()) {
    if (i < names.length - 1 && TOOL_DIRS.has(name)) return TOOL_DIRS.get(name);
    if (name.startsWith('.windsurf')) return 'nastavenia a pravidlá Windsurf';
  }
  if (TOOL_FILES.has(last)) return TOOL_FILES.get(last);
  if (last.endsWith('.code-workspace')) return 'pracovný priestor VS Code (úlohy a nastavenia)';
  if (last === 'claude.md' && path !== 'CLAUDE.md') return 'CLAUDE.md smie byť len v koreni repozitára';
  // Wrangler by súbor wrangler.json(c) či wrangler.toml našiel skôr alebo inde a kontrola nižšie by čítala iný súbor.
  if (/^wrangler\.(?:jsonc?|toml)$/.test(last) && !WRANGLER_FILES.includes(path)) return 'konfigurácia Wranglera mimo kontrolovaných súborov (WRANGLER_FILES v scripts/retazec.mjs)';
  const packageFile = packageManagerFile(path, last, parts.at(-1));
  if (packageFile) return packageFile;
  if (jeSuborTajomstiev(last)) return 'súbor s kľúčom alebo premennými prostredia – tajomstvá patria len do nastavení Cloudflare';
  if (parts[0] === '.github' && !GITHUB_ALLOWED.test(path)) return 'v .github/ smú byť len CODEOWNERS, dependabot.yml a workflows/*.yml';
  let prefix = '';
  for (const [i, part] of parts.entries()) {
    prefix += part + (i < parts.length - 1 ? '/' : '');
    if (part.startsWith('.') && !DOT_ALLOWED.has(prefix)) return 'cesta s bodkou mimo bieleho zoznamu (nastavenia nástrojov patria mimo repozitára)';
  }
  if (!PLAIN_PATH.test(path)) return 'v ceste smú byť len viditeľné znaky ASCII';
  if (WINDOWS_SPECIAL.test(path)) return 'znak, ktorý Windows v mene nepozná alebo číta inak (\\ : * ? " < > |)';
  return null;
}

export function checkPaths(files) {
  const errors = [];
  for (const f of files) {
    const reason = forbiddenPath(f);
    if (reason) errors.push(`${f}: zakázaná cesta – ${reason} (ADR-0018)`);
  }
  return errors;
}

// Súbory v site/ – všetko, čo tam je, Wrangler zverejní (K3-N6). `_redirects` by na bráne presmeroval ľubovoľnú
// adresu, `.htm`, `.xhtml` či `.js` by obišli kontrolu HTML. Preto presný zoznam mien; v assets/ len ploché mená
// s hashom a tri typy. Nová stránka brány = zmena tohto zoznamu. / Everything in site/ is published: an allowlist.
export const SITE_FILES = Object.freeze([
  '.well-known/security.txt', '404.html', '_headers', 'cs/index.html', 'en/index.html', 'favicon.svg', 'index.html',
  'nedostupne.html', 'robots.txt',
  // Stránky platformy z päty portálov (PLATFORM_PAGES). / Platform pages linked from every portal footer.
  'pristupnost/index.html', 'ochrana-udajov/index.html', 'nahlasit-chybu/index.html',
  'cs/pristupnost/index.html', 'cs/ochrana-udajov/index.html', 'cs/nahlasit-chybu/index.html',
  'en/pristupnost/index.html', 'en/ochrana-udajov/index.html', 'en/nahlasit-chybu/index.html',
]);
const SITE_ASSET = /^assets\/[a-z0-9-]+\.[0-9a-f]{16}\.(?:css|svg|woff2)$/;
const SITE_CONTROL = new Map([
  ['_redirects', 'presmeroval by ľubovoľnú adresu brány'],
  ['_worker.js', 'brána je bez kódu (ADR-0013)'],
  ['.assetsignore', 'menil by zoznam zverejnených súborov'],
]);
/** Cesty od koreňa repozitára; iné než site/ sa preskočia. / Repository paths; anything outside site/ is skipped. */
export function checkSiteFiles(files) {
  const errors = [];
  for (const f of files) {
    if (!f.toLowerCase().startsWith('site/')) continue;
    const name = f.slice('site/'.length);
    if (f.startsWith('site/') && (SITE_FILES.includes(name) || SITE_ASSET.test(name))) continue;
    const control = SITE_CONTROL.get(fold(name.split('/').at(-1)));
    errors.push(`${f}: ${control ? `zakázaný súbor – ${control}` : 'súbor nie je v zozname povolených pre site/ (SITE_FILES v scripts/retazec.mjs)'} (ADR-0018)`);
  }
  return errors;
}

// Len bežné súbory (100644, 100755). Symbolický odkaz by Wrangler pri statike nasledoval a zverejnil cieľ (napr.
// /proc/self/environ – prostredie buildu); podmodul je cudzí kód mimo revízie. Režimy dáva index gitu (git ls-files -s)
// a pre súbory na disku lstat (check-policy.mjs).
const MODES = new Map([['120000', 'symbolický odkaz'], ['160000', 'podmodul']]);
export function checkModes(entries) {
  const errors = [];
  for (const { path, mode } of entries) {
    if (mode === '100644' || mode === '100755') continue;
    errors.push(`${path}: ${MODES.get(mode) ?? `nie je bežný súbor (režim ${mode})`} – povolené sú len bežné súbory (ADR-0018)`);
  }
  return errors;
}

// Výstup `git ls-files -s -z`: „režim objekt stupeň<TAB>cesta“. Nerozpoznaný záznam sa nezahodí, ale nahlási.
export function parseStage(output) {
  return output.split('\0').filter(Boolean).map((entry) => {
    const m = /^(\d{6}) [0-9a-f]{40,64} [0-3]\t([\s\S]+)$/.exec(entry);
    return m ? { path: m[2], mode: m[1] } : { path: entry, mode: 'nečitateľný' };
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// 2) Čítač JSONC: presne JSON + komentáre // a /* */ (ich znaky v reťazcoch sú text). Prísnejší než Wrangler – koncová
//    čiarka, duplicitný kľúč, __proto__ a zakázané znaky sú chyba, aby sme nikdy nevideli iný obsah ako Wrangler.
export function parseJsonc(text) {
  const bad = badCharacter(text);
  if (bad) throw new SyntaxError(bad);
  let i = 0;
  const fail = (msg) => {
    throw new SyntaxError(`riadok ${text.slice(0, i).split('\n').length}: ${msg}`);
  };
  const skip = () => {
    for (;;) {
      const c = text[i];
      if (c === ' ' || c === '\t' || c === '\n') i++;
      else if (c === '/' && text[i + 1] === '/') while (i < text.length && text[i] !== '\n') i++;
      else if (c === '/' && text[i + 1] === '*') {
        const end = text.indexOf('*/', i + 2);
        if (end < 0) fail('neukončený komentár /*');
        i = end + 2;
      } else return;
    }
  };
  const STRING = /"(?:[^"\\\u0000-\u001f]|\\["\\/bfnrt]|\\u[0-9a-fA-F]{4})*"/y;
  const LITERAL = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/y;
  const read = (re, what) => {
    re.lastIndex = i;
    const m = re.exec(text);
    if (!m) fail(what);
    i = re.lastIndex;
    return JSON.parse(m[0]);
  };
  const value = (depth) => {
    if (depth > 20) fail('príliš hlboké vnorenie');
    skip();
    if (text[i] === '{') {
      i++;
      const out = {};
      skip();
      if (text[i] === '}') return i++, out;
      for (;;) {
        skip();
        if (text[i] !== '"') fail('očakávam kľúč v úvodzovkách');
        const key = read(STRING, 'neplatný reťazec');
        if (key === '__proto__') fail('kľúč __proto__ je zakázaný');
        if (Object.hasOwn(out, key)) fail(`kľúč „${key}“ je dvakrát`);
        skip();
        if (text[i] !== ':') fail('očakávam „:“');
        i++;
        out[key] = value(depth + 1);
        if (separator('}')) return out;
      }
    }
    if (text[i] === '[') {
      i++;
      const out = [];
      skip();
      if (text[i] === ']') return i++, out;
      for (;;) {
        out.push(value(depth + 1));
        if (separator(']')) return out;
      }
    }
    if (text[i] === '"') return read(STRING, 'neplatný reťazec');
    return read(LITERAL, 'neočakávaný znak');
  };
  // Po hodnote: „,“ a ďalšia položka (nie koncová čiarka), alebo koniec objektu či zoznamu.
  const separator = (close) => {
    skip();
    if (text[i] === ',') {
      i++;
      skip();
      if (text[i] === close) fail(`čiarka pred „${close}“ nie je povolená`);
      return false;
    }
    if (text[i] !== close) fail(`očakávam „,“ alebo „${close}“`);
    i++;
    return true;
  };
  const result = value(0);
  skip();
  if (i < text.length) fail('text za koncom hodnoty');
  return result;
}

// ---------------------------------------------------------------------------------------------------------------------
// 3) wrangler.jsonc (P0-6): biely zoznam kľúčov podľa dnešných súborov, väzby len zo zoznamu, bez Workers Cache.
const COMMON_KEYS = ['$schema', 'name', 'compatibility_date', 'send_metrics', 'workers_dev', 'preview_urls'];
// Statické súbory a adresa – čítač R2 nemá ani jedno. / Static files and an address; the R2 reader has neither.
const PUBLIC_KEYS = [...COMMON_KEYS, 'assets', 'routes'];
const ASSETS_KEYS = ['directory', 'binding', 'html_handling', 'not_found_handling'];
const ROUTE_KEYS = ['pattern', 'zone_name', 'custom_domain'];
const PRINTED_BUCKET = Object.freeze({ binding: 'ZVEREJNENE', bucket_name: 'prometeum-tlac', jurisdiction: 'eu' });
// Workers Logs (K1-N6): záznamy chýb áno, záznam o každej požiadavke (s jej adresou) a trasovanie nie.
const OBSERVABILITY = Object.freeze({
  enabled: true,
  redact_query_string: true,
  logs: { enabled: true, invocation_logs: false },
  traces: { enabled: false },
});
// Hodnoty zo zoznamov (routes, run_worker_first, limits) sa porovnávajú celé; undefined = kľúč smie chýbať.
export const WRANGLER_PROFILES = Object.freeze({
  // Statická brána prometeum.app (ADR-0013): bez kódu (main), premenných, úložísk a limitov; run_worker_first nikdy.
  'wrangler.jsonc': {
    name: 'prometeum-pripravujeme',
    main: undefined,
    directory: './site',
    keys: PUBLIC_KEYS,
    assets: ASSETS_KEYS,
    routes: [undefined, [{ pattern: 'prometeum.app', custom_domain: true }]],
    runWorkerFirst: [undefined],
    vars: [],
    limits: [undefined],
  },
  // Čítač R2 (ADR-0016, bod 8): bez adresy, statických súborov, premenných a iných väzieb; volá ho len väzba služby.
  // The R2 reader: no address, no static files, no variables, no other binding; reached over a service binding only.
  'packages/citac/wrangler.jsonc': {
    name: 'prometeum-citac',
    main: 'src/index.ts',
    directory: undefined,
    keys: [...COMMON_KEYS, 'main', 'r2_buckets', 'limits', 'observability'],
    assets: [],
    routes: [undefined],
    runWorkerFirst: [undefined],
    vars: [],
    r2: [PRINTED_BUCKET],
    limits: [{ cpu_ms: 50 }],
    observability: OBSERVABILITY,
  },
  // Verejný Worker: dnes run_worker_first: true; krok 3 podá statiku bez Workera (P0-5) a dostane limit CPU (P0-11).
  // Tlač číta len cez čítač, väzbu na úložisko nemá (ADR-0016, bod 8). / No storage binding, only the reader service.
  'packages/verejna/wrangler.jsonc': {
    name: 'prometeum-verejna',
    // Pripnutý vstup: kontrola „R2 len na čítanie“ (T34) číta len src/ – vstup inde by ju obišiel (Strážca S2).
    main: 'src/index.ts',
    directory: '../../site',
    keys: [...PUBLIC_KEYS, 'main', 'vars', 'services', 'limits', 'observability'],
    assets: [...ASSETS_KEYS, 'run_worker_first'],
    routes: [[{ pattern: '*.prometeum.app/*', zone_name: 'prometeum.app' }]],
    runWorkerFirst: [true, ['/*', '!/assets/*', '!/favicon.svg']],
    vars: ['PLATFORM_DOMAIN'],
    services: [{ binding: 'CITAC', service: 'prometeum-citac' }],
    limits: [undefined, { cpu_ms: 50 }],
    observability: OBSERVABILITY,
  },
});

function cachePaths(value, prefix = '') {
  if (Array.isArray(value)) return value.flatMap((v, i) => cachePaths(v, `${prefix}[${i}]`));
  if (!isObject(value)) return [];
  return Object.entries(value).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return [...(k === 'cache' ? [path] : []), ...cachePaths(v, path)];
  });
}

// file vyberá pravidlá, label je meno v chybách (napr. „… (pracovná kópia)“); input je text alebo bajty.
export function checkWrangler(input, file, label = file) {
  const profile = own(WRANGLER_PROFILES, file);
  if (!profile) return [`${label}: neznámy konfiguračný súbor Wranglera`];
  const text = asText(input);
  if (text === null) return [`${label}: súbor nie je platné UTF-8`];
  let cfg;
  try {
    cfg = parseJsonc(text);
  } catch (e) {
    return [`${label}: nedá sa prečítať – ${e.message}`];
  }
  if (!isObject(cfg)) return [`${label}: koreň musí byť objekt`];
  const errors = [];
  const fail = (msg) => errors.push(`${label}: ${msg}`);
  const unknown = (obj, allowed, prefix) => {
    for (const key of Object.keys(obj)) {
      if (key !== 'cache' && !allowed.includes(key)) fail(`neznámy kľúč „${prefix}${key}“ (biely zoznam v scripts/retazec.mjs)`);
    }
  };
  // Workers Cache: kľúč je cesta bez hostiteľa – portály by si vymieňali stránky (analýza v3, Z1).
  for (const path of cachePaths(cfg)) fail(`kľúč „${path}“ je zakázaný – Workers Cache nerozlišuje hostiteľa (ADR-0018)`);
  unknown(cfg, profile.keys, '');
  if (own(cfg, 'name') !== profile.name) fail(`name musí byť „${profile.name}“`);
  if (profile.keys.includes('main') && own(cfg, 'main') !== profile.main) fail(`main musí byť presne „${profile.main}“ (T34 kontroluje len src/)`);
  for (const key of ['workers_dev', 'preview_urls', 'send_metrics']) {
    if (own(cfg, key) !== false) fail(`${key} musí byť výslovne false`);
  }
  const assets = own(cfg, 'assets', {});
  if (!isObject(assets)) fail('assets musí byť objekt');
  else {
    unknown(assets, profile.assets, 'assets.');
    // Presný reťazec, nie normalizovaná cesta: „./.git“ či absolútna cesta by Workers Builds nahral verejne.
    if (own(assets, 'directory') !== profile.directory) fail(`assets.directory musí byť presne „${profile.directory}“`);
    if (Object.hasOwn(assets, 'binding') && assets.binding !== 'ASSETS') fail('väzba statických súborov smie byť len ASSETS');
    // Vynechaný run_worker_first je tiež hodnota (Wrangler použije predvolenú) – platia len výslovne povolené.
    const rwf = own(assets, 'run_worker_first');
    if (!profile.runWorkerFirst.some((v) => same(v, rwf))) {
      fail(rwf === undefined ? 'run_worker_first chýba – povolené sú len výslovne uvedené vzory' : `run_worker_first ${JSON.stringify(rwf)} nie je v zozname povolených vzorov`);
    }
  }
  const routes = own(cfg, 'routes');
  if (Array.isArray(routes)) routes.forEach((r, i) => isObject(r) && unknown(r, ROUTE_KEYS, `routes[${i}].`));
  if (!profile.routes.some((v) => same(v, routes))) fail('routes nie sú v zozname povolených hodnôt (ADR-0013)');
  if (profile.keys.includes('limits') && !profile.limits.some((v) => same(v, own(cfg, 'limits')))) {
    fail('limits smie byť len { "cpu_ms": 50 } (P0-11)');
  }
  if (profile.observability && !same(profile.observability, own(cfg, 'observability'))) {
    fail(`observability musí byť presne ${JSON.stringify(profile.observability)} – chyby sa zapisujú, adresy požiadaviek nie`);
  }
  const vars = profile.keys.includes('vars') ? own(cfg, 'vars', {}) : {};
  if (!isObject(vars)) fail('vars musí byť objekt');
  else {
    for (const [k, v] of Object.entries(vars)) {
      if (!profile.vars.includes(k) || typeof v !== 'string') fail(`premenná „${k}“ nie je povolená (len ${profile.vars.join(', ')} ako reťazec)`);
    }
  }
  if (profile.services && !same(profile.services, own(cfg, 'services'))) fail(`services musí byť presne ${JSON.stringify(profile.services)}`);
  if (!profile.r2 && Object.hasOwn(cfg, 'r2_buckets')) fail('väzbu R2 smie mať len čítač packages/citac (ADR-0016, bod 8)');
  const r2 = profile.r2 ? own(cfg, 'r2_buckets', []) : [];
  if (!Array.isArray(r2)) fail('r2_buckets musí byť zoznam');
  else {
    r2.forEach((b, i) => {
      if (!profile.r2.some((r) => same(r, b)) || r2.findIndex((x) => same(x, b)) !== i) {
        fail(`väzba R2 č. ${i + 1} nie je povolená (len ZVEREJNENE → prometeum-tlac, jurisdikcia eu)`);
      }
    });
  }
  return errors;
}

// ---------------------------------------------------------------------------------------------------------------------
// 4) GitHub workflowy (P2-2) – druhá vrstva za nastaveniami GitHubu a revíziou. Bez knižnice YAML: rozpoznáme len malú
//    podmnožinu (mapy odsadené medzerami, položky „- “, jednoduché hodnoty, [a, b], run: |); všetko ostatné je chyba.
const TRIGGERS = ['pull_request', 'push', 'schedule', 'workflow_dispatch'];
const EXPRESSIONS = new Set(['github.ref', 'github.sha', 'github.workflow', 'github.event_name']);
// Schválené akcie: presné meno aj SHA a povolené voľby `with:`. Samotné SHA nestačí – GitHub podľa neho nájde aj commit
// z cudzieho forku tej istej akcie. Aktualizácia (aj PR od Dependabota) preto mení aj tento zoznam a overí ju Strážca:
// patrí SHA k značke v pôvodnom repozitári? / Approved actions: the exact name, commit and inputs.
const EXACT_NODE = /^[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}$/;
export const ACTIONS = new Map([
  ['actions/checkout', {
    sha: '3d3c42e5aac5ba805825da76410c181273ba90b1', // v7.0.1
    with: { 'persist-credentials': /^false$/, 'fetch-depth': /^[1-9][0-9]{0,2}$/ },
    required: ['persist-credentials'],
  }],
  ['actions/setup-node', {
    sha: '8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce', // v7.2.0
    with: { 'node-version': EXACT_NODE, 'package-manager-cache': /^false$/ },
    required: ['node-version'],
  }],
  ['pnpm/action-setup', { sha: '73e46992e05b19abd31f2f3c20e0e7370d762115', with: {}, required: [] }], // v6.1.1
]);
// Schválené príkazy v `run:`, každý na vlastnom riadku a znak po znaku. Zoznam zakázaných slov (curl, npx…) by sa dal
// obísť zápisom (`c""url`); takto z internetu sťahuje len inštalácia podľa lockfile. / Approved commands, verbatim.
export const COMMANDS = new Set([
  'node scripts/citlive-cesty.mjs',
  'node scripts/check-policy.mjs --staticke',
  'node scripts/check-policy.mjs',
  'pnpm install --frozen-lockfile --config.ignore-scripts=false --config.ignore-pnpmfile=true',
  'rm packages/verejna/worker-configuration.d.ts',
  'pnpm exec wrangler types -c packages/verejna/wrangler.jsonc packages/verejna/worker-configuration.d.ts',
  'git diff --exit-code -- packages/verejna/worker-configuration.d.ts',
  'rm packages/citac/worker-configuration.d.ts',
  'pnpm exec wrangler types -c packages/citac/wrangler.jsonc packages/citac/worker-configuration.d.ts',
  'git diff --exit-code -- packages/citac/worker-configuration.d.ts',
  'pnpm run typecheck',
  'pnpm run test',
  'pnpm run check',
  'pnpm exec wrangler deploy --dry-run',
  'pnpm exec wrangler deploy --dry-run -c packages/verejna/wrangler.jsonc',
  'pnpm exec wrangler deploy --dry-run -c packages/citac/wrangler.jsonc',
]);
// Premenné prostredia: NODE_OPTIONS, BASH_ENV, PATH či npm_config_registry by schválený príkaz zmenili na iný.
// Environment variables could turn an approved command into another one.
const ENVIRONMENT = new Map([['WRANGLER_SEND_METRICS', 'false']]);
const shorten = (text) => (text.length > 80 ? `${text.slice(0, 80)}…` : text);
// Bez vnorených kvantifikátorov – čas je lineárny aj pri nepriateľskom vstupe.
const PINNED = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.\/-]+)?@[0-9a-f]{40}$/;
const RUNNER = /^(?:ubuntu|windows|macos)-[0-9a-z.-]+$/;
// Tvar workflowu: pre každý kontext povolené kľúče („*“ = ľubovoľné meno, „-“ = položka zoznamu) a druh hodnoty:
// map = vnorené kľúče, list = položky, empty = nič, seq = [a, b] alebo položky, scalar = hodnota, run = hodnota alebo |.
const SHAPE = {
  '': { name: 'scalar', on: 'map', permissions: 'map', concurrency: 'map', env: 'map', jobs: 'map' },
  on: { pull_request: 'empty', push: 'map', schedule: 'list', workflow_dispatch: 'empty' },
  'on.push': { branches: 'seq' },
  'on.push.branches': { '-': 'scalar' },
  'on.schedule': { '-': 'map' },
  'on.schedule.-': { cron: 'scalar' },
  permissions: { contents: 'scalar' },
  concurrency: { group: 'scalar', 'cancel-in-progress': 'scalar' },
  env: { '*': 'scalar' },
  jobs: { '*': 'map' },
  'jobs.*': { name: 'scalar', 'runs-on': 'scalar', 'timeout-minutes': 'scalar', permissions: 'map', env: 'map', steps: 'list' },
  'jobs.*.permissions': { contents: 'scalar' },
  'jobs.*.env': { '*': 'scalar' },
  'jobs.*.steps': { '-': 'map' },
  'jobs.*.steps.-': { name: 'scalar', uses: 'scalar', run: 'run', with: 'map', env: 'map' },
  'jobs.*.steps.-.with': { '*': 'scalar' },
  'jobs.*.steps.-.env': { '*': 'scalar' },
};
const shapeOf = (norm) => own(SHAPE, norm, {});

// Jednoduchá hodnota bez kotiev, aliasov, značiek a vnorených štruktúr. Dvojité úvodzovky len bez „\“: escape \x24
// by z textu bez „${{“ urobil výraz, ktorý GitHub vyhodnotí.
function scalar(s) {
  if (s.startsWith("'")) {
    const m = /^'((?:[^']|'')*)'(?:\s+#.*)?$/.exec(s);
    return m ? m[1].replaceAll("''", "'") : null;
  }
  if (s.startsWith('"')) {
    const m = /^"([^"\\]*)"(?:\s+#.*)?$/.exec(s);
    return m ? m[1] : null;
  }
  const cut = s.search(/\s#/);
  const v = (cut < 0 ? s : s.slice(0, cut)).trimEnd();
  if (/^[-?:,[\]{}#&*!|>%@`]/.test(v) || /:(?:\s|$)/.test(v)) return null;
  return v;
}

function parseValue(raw) {
  const s = raw.trim();
  if (s === '' || s.startsWith('#')) return { type: 'empty' };
  if (/^\|-?(?:\s+#.*)?$/.test(s)) return { type: 'block' };
  if (s.startsWith('[')) {
    const m = /^\[([^[\]{}#'"]*)\](?:\s+#.*)?$/.exec(s);
    const items = m ? m[1].split(',').map((x) => x.trim()) : [];
    return m && items.every((x) => /^[A-Za-z0-9_./*-]+$/.test(x)) ? { type: 'list', items } : null;
  }
  const value = scalar(s);
  return value === null ? null : { type: 'scalar', value };
}

// Akcia kroku: meno, SHA a voľby `with:` podľa ACTIONS. / The step's action against the approved list.
function checkAction({ no, uses, with: inputs }, fail) {
  if (uses === null) {
    if (inputs.size > 0) fail(no, 'with: patrí len ku kroku so schválenou akciou');
    return;
  }
  const action = ACTIONS.get(uses.name);
  if (!action) return fail(uses.no, `akcia „${uses.name}“ nie je v zozname schválených (ACTIONS v scripts/retazec.mjs)`);
  if (action.sha !== uses.sha) fail(uses.no, `akcia „${uses.name}“: SHA ${uses.sha} nie je schválené – porovnaj ho so značkou v pôvodnom repozitári a zmeň ACTIONS v scripts/retazec.mjs`);
  for (const [key, { no: line, value }] of inputs) {
    const rule = own(action.with, key);
    if (!rule) fail(line, `with: voľba „${key}“ akcie „${uses.name}“ nie je povolená`);
    else if (!rule.test(value)) fail(line, `with: voľba „${key}“ má nepovolenú hodnotu „${shorten(value)}“${key === 'node-version' ? ' – uveď presnú verziu (24.1.0), nie 24 ani latest' : ''}`);
  }
  for (const key of action.required) if (!inputs.has(key)) fail(uses.no, `akcia „${uses.name}“ musí mať with: ${key}${key === 'persist-credentials' ? ': false (token by ostal v .git/config)' : ''}`);
}

// input je text alebo bajty (blob z indexu gitu); file je meno v chybách.
export function checkWorkflow(input, file) {
  const text = asText(input);
  if (text === null) return [`${file}: súbor nie je platné UTF-8`];
  const bad = badCharacter(text);
  if (bad) return [`${file}: ${bad}`];
  const errors = [];
  const fail = (no, msg) => errors.push(`${file}:${no}: ${msg}`);
  // Výrazy hľadáme ručne (indexOf), nie regulárnym výrazom – riadok s mnohými „${{“ bez „}}“ by trval kvadraticky.
  const expressions = (line, no, inRun) => {
    let at = line.indexOf('${{');
    if (at < 0) return;
    if (inRun) return fail(no, 'výraz ${{ … }} v run: je zakázaný – hodnotu odovzdaj cez env: (ADR-0018)');
    while (at >= 0) {
      const end = line.indexOf('}}', at + 3);
      if (end < 0) return fail(no, 'neukončený výraz ${{');
      const expr = line.slice(at + 3, end).trim();
      if (!EXPRESSIONS.has(expr)) {
        fail(no, `výraz \${{ ${expr} }} nie je povolený (len ${[...EXPRESSIONS].join(', ')}; nikdy github.event.*, github.head_ref, inputs)`);
      }
      at = line.indexOf('${{', end + 2);
    }
  };
  const root = { indent: -1, norm: '', kind: 'map', seen: new Set() };
  const stack = [root];
  const permissions = [];
  const steps = [];
  const command = (line, no) => {
    const text = line.trim();
    if (text === '' || text.startsWith('#') || COMMANDS.has(text)) return;
    fail(no, `príkaz „${shorten(text)}“ nie je v zozname schválených – z internetu sťahuje len inštalácia podľa lockfile (COMMANDS v scripts/retazec.mjs)`);
  };
  let push = false;
  let branches = null;
  let block = null;
  const lines = text.split('\n');
  for (const [n, line] of lines.entries()) {
    const no = n + 1;
    const indent = /^ */.exec(line)[0].length;
    if (block !== null) {
      if (line.trim() === '' || indent > block) {
        expressions(line, no, true);
        command(line, no);
        continue;
      }
      block = null;
    }
    if (/^\s*(?:#.*)?$/.test(line)) {
      expressions(line, no, false);
      continue;
    }
    const stop = (msg) => (fail(no, msg), errors);
    if (line[indent] === '\t') return stop('tabulátor v odsadení');
    while (stack.at(-1).indent >= indent) stack.pop();
    let parent = stack.at(-1);
    let rest = line.slice(indent);
    let col = indent;
    const sameIndent = (frame, at) => (frame.childIndent ??= at) === at;
    if (rest === '-' || rest.startsWith('- ')) {
      const spec = own(shapeOf(parent.norm), '-');
      if (!spec || (parent.kind !== 'list' && parent.kind !== 'seq')) return stop('nerozpoznaná položka zoznamu');
      if (!sameIndent(parent, indent)) return stop('nerovnaké odsadenie');
      rest = rest.slice(2);
      const item = { indent, norm: `${parent.norm}.-`, kind: spec, seen: new Set() };
      stack.push(item);
      if (spec === 'scalar') {
        const value = parseValue(rest);
        if (value?.type !== 'scalar') return stop('nerozpoznaná hodnota položky');
        expressions(line, no, false);
        // Jediná položka-hodnota v SHAPE je vetva pod on.push.branches.
        branches.push(value.value);
        continue;
      }
      if (item.norm === 'jobs.*.steps.-') steps.push((item.step = { no, uses: null, with: new Map() }));
      parent = item;
      col = indent + 2;
    }
    const m = /^([A-Za-z0-9_-]+):(?: (.*))?$/.exec(rest);
    if (!m) return stop('nerozpoznaný riadok – podporovaná je len jednoduchá podmnožina YAML (ADR-0018)');
    if (parent.kind !== 'map') return stop('tu nemôže byť vnorený kľúč');
    if (!sameIndent(parent, col)) return stop('nerovnaké odsadenie');
    const key = m[1];
    if (parent.seen.has(key)) return stop(`kľúč „${key}“ je v tej istej mape dvakrát`);
    parent.seen.add(key);
    const shape = shapeOf(parent.norm);
    const spec = own(shape, key) ?? own(shape, '*');
    if (!spec) {
      if (parent.norm === 'on') return stop(`spúšťač „${key}“ je zakázaný (povolené: ${TRIGGERS.join(', ')}; push len na main)`);
      if (parent.norm.endsWith('permissions')) return stop(`permissions: „${key}“ je zakázané – povolené je len contents: read`);
      if (parent.norm === 'on.push') return stop(`push: povolené je len branches: [main], nie „${key}“`);
      return stop(`kľúč „${key}“ tu nie je povolený (zoznam v scripts/retazec.mjs)`);
    }
    const frame = { indent: col, norm: parent.norm ? `${parent.norm}.${own(shape, key) ? key : '*'}` : key, kind: spec, seen: new Set(), step: parent.step };
    stack.push(frame);
    const value = parseValue(m[2] ?? '');
    if (value === null) return stop('nerozpoznaná hodnota – podporovaná je len jednoduchá podmnožina YAML (ADR-0018)');
    expressions(line, no, spec === 'run');
    if (spec === 'map' || spec === 'list' || spec === 'empty') {
      if (value.type !== 'empty') {
        if (key === 'on') return stop('on: spúšťače píš ako mapu, každý na vlastný riadok');
        if (key === 'permissions') return stop('permissions musí byť mapa s jediným riadkom contents: read');
        return stop(`kľúč „${key}“ očakáva vnorené hodnoty`);
      }
      if (key === 'permissions') permissions.push({ no, frame });
      if (frame.norm === 'on.push') push = true;
      continue;
    }
    if (spec === 'seq') {
      branches = value.type === 'list' ? value.items : value.type === 'empty' ? [] : null;
      if (value.type === 'list') frame.kind = 'scalar';
      if (branches === null) return stop('branches musí byť zoznam');
      continue;
    }
    if (spec === 'run' && value.type === 'block') {
      block = col;
      continue;
    }
    if (value.type !== 'scalar') return stop(`kľúč „${key}“ očakáva jednoduchú hodnotu`);
    const v = value.value;
    if (frame.norm.endsWith('permissions.contents')) {
      if (v === 'read') parent.ok = true;
      else fail(no, `permissions: contents smie byť len read, nie „${v}“`);
    }
    if (frame.norm === 'jobs.*.runs-on' && !RUNNER.test(v)) fail(no, `runs-on: len hostované runnery GitHubu, nie „${v}“`);
    if (spec === 'run') command(v, no);
    if (frame.norm.endsWith('env.*') && ENVIRONMENT.get(key) !== v) {
      fail(no, `env: premenná „${key}“ s touto hodnotou nie je povolená (len ${[...ENVIRONMENT].map(([k, x]) => `${k}: ${x}`).join(', ')})`);
    }
    if (frame.norm === 'jobs.*.steps.-.with.*') parent.step.with.set(key, { no, value: v });
    if (frame.norm === 'jobs.*.steps.-.with.*' && /cache/i.test(key) && v !== 'false') {
      fail(no, `with: voľba „${key}“ je zakázaná – vyrovnávacia pamäť CI sa dá otráviť (ADR-0018)`);
    }
    if (frame.norm === 'jobs.*.steps.-.uses') {
      if (/^actions\/cache(?:[/@]|$)/i.test(v)) fail(no, 'actions/cache je zakázané – vyrovnávacia pamäť CI sa dá otráviť (ADR-0018)');
      else if (v.startsWith('./')) fail(no, 'lokálne akcie (uses: ./…) sú zakázané – ich kroky kontrola nečíta (ADR-0018)');
      else if (!PINNED.test(v)) fail(no, `uses: „${v}“ musí byť pripnuté na 40-znakové SHA`);
      else parent.step.uses = { no, name: v.slice(0, v.indexOf('@')), sha: v.slice(v.indexOf('@') + 1) };
    }
  }
  for (const step of steps) checkAction(step, fail);
  if (!root.seen.has('on')) errors.push(`${file}: chýba on:`);
  if (!root.seen.has('jobs')) errors.push(`${file}: chýba jobs:`);
  if (!root.seen.has('permissions')) errors.push(`${file}: chýba permissions: contents: read na úrovni workflowu`);
  for (const { no, frame } of permissions) if (!frame.ok) fail(no, 'permissions musí obsahovať contents: read');
  if (push && !same(branches, ['main'])) errors.push(`${file}: push smie byť len na vetvu main (branches: [main])`);
  return errors;
}

// ---------------------------------------------------------------------------------------------------------------------
// 5) .gitattributes: celý súbor znak po znaku. working-tree-encoding, filter, ident, diff, merge či makrá by pracovnú
//    kópiu (čo číta Wrangler) alebo jej zobrazenie v revízii odlíšili od blobu, ktorý číta kontrola a GitHub. Rovnako
//    `binary` a `-text`: riadok „scripts/*.mjs binary“ by zmenu kontrol v revízii ukázal len ako „Binary files differ“
//    (K3-N2), preto patria iba k pevnému zoznamu prípon. / The whole file, verbatim; binary only for binary types.
export const GITATTRIBUTES = `* text=auto eol=lf
*.ps1 text eol=crlf
*.cmd text eol=crlf
*.png binary
*.jpg binary
*.woff2 binary
`;
const ATTRIBUTES = new Set(['text', '-text', 'text=auto', 'binary', 'eol=lf', 'eol=crlf']);
const HIDING = new Set(['binary', '-text']);
const BINARY_PATTERNS = new Set(['*.png', '*.jpg', '*.woff2']);
export function checkGitattributes(input, file = '.gitattributes') {
  const text = asText(input);
  if (text === null) return [`${file}: súbor nie je platné UTF-8`];
  const bad = badCharacter(text);
  if (bad) return [`${file}: ${bad}`];
  if (text === GITATTRIBUTES) return [];
  // Riadky len spresnia, čo je zle; o výsledku rozhoduje zhoda celého súboru. / Lines only explain the mismatch.
  const errors = [`${file}: obsah sa líši od schváleného (GITATTRIBUTES v scripts/retazec.mjs)`];
  for (const [n, line] of text.split('\n').entries()) {
    const [pattern, ...attrs] = line.split(/[ \t]+/).filter(Boolean);
    if (pattern === undefined || pattern.startsWith('#')) continue;
    // Úvodzovky, zápor (!) a makrá [attr] nepoznáme; riadok bez atribútu nemá zmysel.
    if (/^["!]|^\[attr\]/.test(pattern) || attrs.length === 0) {
      errors.push(`${file}:${n + 1}: nerozpoznaný riadok`);
      continue;
    }
    for (const a of attrs) {
      if (!ATTRIBUTES.has(a)) errors.push(`${file}:${n + 1}: atribút „${a}“ nie je povolený (len ${[...ATTRIBUTES].join(', ')})`);
      else if (HIDING.has(a) && !BINARY_PATTERNS.has(pattern)) {
        errors.push(`${file}:${n + 1}: „${a}“ skryje zmenu pred revíziou – smie byť len pri ${[...BINARY_PATTERNS].join(', ')}`);
      }
    }
  }
  return errors;
}

// dependabot.yml: presne schválený tvar, voľné sú len celoriadkové komentáre. Iný ekosystém, `registries` či kratší
// odklad by otvárali PR s neoverenými balíkmi. / The approved shape verbatim; only full-line comments are free.
export const DEPENDABOT = Object.freeze([
  'version: 2',
  'updates:',
  '  - package-ecosystem: github-actions',
  '    directory: /',
  '    schedule:',
  '      interval: weekly',
  '    cooldown:',
  '      default-days: 7',
  '    open-pull-requests-limit: 3',
]);
export function checkDependabot(input, file = '.github/dependabot.yml') {
  const text = asText(input);
  if (text === null) return [`${file}: súbor nie je platné UTF-8`];
  const bad = badCharacter(text);
  if (bad) return [`${file}: ${bad}`];
  const lines = text.split('\n').map((line, i) => ({ line, no: i + 1 })).filter(({ line }) => !/^ *(?:#.*)?$/.test(line));
  for (const [i, { line, no }] of lines.entries()) {
    if (line !== DEPENDABOT[i]) return [`${file}:${no}: „${shorten(line)}“ sa líši od schváleného tvaru (DEPENDABOT v scripts/retazec.mjs)`];
  }
  return lines.length === DEPENDABOT.length ? [] : [`${file}: chýba „${DEPENDABOT[lines.length].trim()}“ (DEPENDABOT v scripts/retazec.mjs)`];
}

// ---------------------------------------------------------------------------------------------------------------------
// 6) pnpm-workspace.yaml (V1, Strážca krok 3). pnpm pri každom načítaní konfigurácie – aj pri `pnpm config get` –
//    nainštaluje configDependencies, načíta ich pluginy a pnpmfile a zavolá háky; nodeOptions, scriptShell či
//    patchedDependencies spúšťajú kód pri ďalších príkazoch. check-policy.mjs preto súbor prečíta sám, skôr než
//    spustí pnpm: len kľúče z bieleho zoznamu v jednoduchom tvare (riadok „kľúč: hodnota“, zoznam „  - '…'“, mapa
//    „  meno: false“). Čo tento čítač nepozná, odmietne – pnpm potom nemôže vidieť viac než on.
// pnpm-workspace.yaml: a strict reader with an allowlist of keys, run before pnpm is ever started.
const WORKSPACE_FORBIDDEN = new Map([
  ['configDependencies', 'pnpm by pri každom príkaze inštaloval a spúšťal pluginy'],
  ['pnpmfile', 'pnpm by pri každom príkaze spustil súbor s hákmi'],
  ['globalPnpmfile', 'pnpm by pri každom príkaze spustil súbor s hákmi'],
  ['nodeOptions', 'voľby Node.js (--require) pre každý skript'],
  ['scriptShell', 'iný shell pre každý skript'],
  ['patchedDependencies', 'zmena kódu závislostí (napr. Wranglera) mimo revízie balíka'],
  ['dangerouslyAllowAllBuilds', 'inštalačné skripty všetkých balíkov'],
  ['onlyBuiltDependencies', 'inštalačné skripty mimo allowBuilds'],
  ['packageExtensions', 'podvrhnuté závislosti balíkov'],
  ['overrides', 'podvrhnuté verzie závislostí'],
]);
const BOOLEAN = /^(?:true|false)$/;
const WORKSPACE_KEYS = new Map([
  ['packages', 'zoznam'],
  ['minimumReleaseAge', /^[0-9]{1,9}$/],
  ['trustPolicy', /^[a-z]+(?:-[a-z]+)*$/],
  ['strictDepBuilds', BOOLEAN],
  ['ignoreScripts', BOOLEAN],
  ['blockExoticSubdeps', BOOLEAN],
  ['savePrefix', /^''$/],
  ['engineStrict', BOOLEAN],
  ['allowBuilds', 'mapa'],
]);
// Balíky workspace len `packages/*` – nie `..` (projekt mimo repozitára) ani `**` (ľubovoľný priečinok) (R2-I1).
const WORKSPACE_PACKAGE = /^ {2}- 'packages\/\*'$/;
const WORKSPACE_BUILD = /^ {2}(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*: false$/;

export function checkPnpmWorkspace(input, file = 'pnpm-workspace.yaml') {
  const text = asText(input);
  if (text === null) return [`${file}: súbor nie je platné UTF-8`];
  const bad = badCharacter(text);
  if (bad) return [`${file}: ${bad}`];
  const errors = [];
  const fail = (no, msg) => errors.push(`${file}:${no}: ${msg}`);
  // pnpm dosadzuje do textu súboru premenné prostredia (${VAR}), aj do komentárov – v CI a vo Workers Builds by mohol
  // platiť iný obsah, preto v ňom nesmú byť vôbec (Strážca S4). / No environment expansion, not even in comments.
  if (text.includes('${')) errors.push(`${file}: premenné prostredia (\${…}) sú zakázané – nastavenie musí byť rovnaké všade`);
  const seen = new Set();
  let block = null;
  for (const [i, line] of text.split('\n').entries()) {
    const no = i + 1;
    if (line.includes('\t')) {
      fail(no, 'tabulátor nie je povolený');
      continue;
    }
    if (/^ *(?:#.*)?$/.test(line)) continue;
    if (line.startsWith(' ')) {
      if (block === 'zoznam' && WORKSPACE_PACKAGE.test(line)) continue;
      if (block === 'mapa' && WORKSPACE_BUILD.test(line)) continue;
      if (block === 'zoznam') fail(no, "packages smie obsahovať len riadok „  - 'packages/*'“");
      else if (block === 'mapa') fail(no, 'allowBuilds smie obsahovať len riadky „  <balík>: false“');
      else fail(no, 'nerozpoznaný odsadený riadok');
      continue;
    }
    block = null;
    const m = /^([A-Za-z][A-Za-z0-9]*):(?: (.*))?$/.exec(line);
    if (!m) {
      fail(no, 'nerozpoznaný riadok (len „kľúč: hodnota“ z bieleho zoznamu)');
      continue;
    }
    const [, key, value] = m;
    if (WORKSPACE_FORBIDDEN.has(key)) {
      fail(no, `kľúč „${key}“ je zakázaný – ${WORKSPACE_FORBIDDEN.get(key)} (V1)`);
      continue;
    }
    const rule = WORKSPACE_KEYS.get(key);
    if (rule === undefined) {
      fail(no, `neznámy kľúč „${key}“ (biely zoznam v scripts/retazec.mjs)`);
      continue;
    }
    if (seen.has(key)) fail(no, `kľúč „${key}“ je v súbore dvakrát`);
    seen.add(key);
    if (typeof rule === 'string') {
      if (value === undefined) block = rule;
      else fail(no, `kľúč „${key}“ očakáva vnorené riadky`);
    } else if (value === undefined || !rule.test(value)) {
      fail(no, `nerozpoznaná hodnota kľúča „${key}“`);
    }
  }
  return errors;
}
