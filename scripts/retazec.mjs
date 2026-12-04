// Dodávateľský reťazec v2 (ADR-0018) – čisté funkcie pre scripts/check-policy.mjs: zakázané cesty, wrangler.jsonc, workflowy.
// Supply chain v2: pure checks (no I/O, no dependencies) for tool configs, Wrangler configs and GitHub workflows.
// Každá funkcia vracia zoznam chýb (prázdny = v poriadku); čo kontrola nepozná, odmietne. Zmena tohto súboru je trieda R3.

const own = (obj, key, missing = undefined) => (Object.hasOwn(obj, key) ? obj[key] : missing);
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const same = (a, b) => {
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
// riadiace okrem \t a \n (aj \r a U+0085, ktoré YAML berie ako koniec riadka), formátovacie (bidi, nulová šírka, BOM)
// a oddeľovače riadkov U+2028/U+2029.
const BAD_CHARACTER = /(?![\t\n])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
export function badCharacter(text) {
  const m = BAD_CHARACTER.exec(text);
  if (!m) return null;
  const code = m[0].codePointAt(0).toString(16).toUpperCase().padStart(4, '0');
  return `riadok ${text.slice(0, m.index).split('\n').length}: zakázaný znak U+${code} (riadiaci, formátovací alebo oddeľovač riadkov)`;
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
]);
// Cesty s bodkou sú zakázané, ak nie sú tu: nové nástroje pribúdajú rýchlejšie, než by rástol menovitý zoznam.
const DOT_ALLOWED = new Set(['.editorconfig', '.gitattributes', '.gitignore', '.github/', 'site/.well-known/']);
const GITHUB_ALLOWED = /^\.github\/(?:CODEOWNERS|dependabot\.yml|workflows\/[A-Za-z0-9_-]+\.ya?ml)$/;
export const WRANGLER_FILES = Object.freeze(['wrangler.jsonc', 'packages/verejna/wrangler.jsonc']);

// Windows a macOS nerozlišujú veľkosť písmen a Windows navyše zahodí bodky a medzery na konci mena.
const fold = (name) => name.toLowerCase().replace(/[. ]+$/, '');

function forbiddenPath(path) {
  const parts = path.split('/');
  const names = parts.map(fold);
  const last = names.at(-1);
  for (const [i, name] of names.entries()) {
    if (i < names.length - 1 && TOOL_DIRS.has(name)) return TOOL_DIRS.get(name);
    if (name.startsWith('.windsurf')) return 'nastavenia a pravidlá Windsurf';
  }
  if (TOOL_FILES.has(last)) return TOOL_FILES.get(last);
  if (last.endsWith('.code-workspace')) return 'pracovný priestor VS Code (úlohy a nastavenia)';
  if (last === 'claude.md' && path !== 'CLAUDE.md') return 'CLAUDE.md smie byť len v koreni repozitára';
  // Wrangler by súbor wrangler.json(c) či wrangler.toml našiel skôr alebo inde a kontrola nižšie by čítala iný súbor.
  if (/^wrangler\.(?:jsonc?|toml)$/.test(last) && !WRANGLER_FILES.includes(path)) return 'konfigurácia Wranglera mimo dvoch kontrolovaných súborov';
  if (parts[0] === '.github' && !GITHUB_ALLOWED.test(path)) return 'v .github/ smú byť len CODEOWNERS, dependabot.yml a workflows/*.yml';
  for (const [i, part] of parts.entries()) {
    if (part.startsWith('.') && !DOT_ALLOWED.has(parts.slice(0, i + 1).join('/') + (i < parts.length - 1 ? '/' : ''))) {
      return 'cesta s bodkou mimo bieleho zoznamu (nastavenia nástrojov patria mimo repozitára)';
    }
  }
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
const COMMON_KEYS = ['$schema', 'name', 'compatibility_date', 'send_metrics', 'assets', 'workers_dev', 'preview_urls', 'routes'];
export const WRANGLER_PROFILES = Object.freeze({
  // Statická brána prometeum.app (ADR-0013): bez kódu (main), premenných a úložísk; run_worker_first nikdy.
  'wrangler.jsonc': { keys: COMMON_KEYS, vars: [], runWorkerFirst: [], r2: [] },
  // Verejný Worker: dnes run_worker_first: true; krok 3 podá statiku bez Workera (P0-5) a číta tlač z R2 (ADR-0016).
  'packages/verejna/wrangler.jsonc': {
    keys: [...COMMON_KEYS, 'main', 'vars', 'r2_buckets'],
    vars: ['PLATFORM_DOMAIN'],
    runWorkerFirst: [true, ['/*', '!/assets/*', '!/favicon.svg']],
    r2: [{ binding: 'ZVEREJNENE', bucket_name: 'prometeum-tlac', jurisdiction: 'eu' }],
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

export function checkWrangler(text, file) {
  const profile = own(WRANGLER_PROFILES, file);
  if (!profile) return [`${file}: neznámy konfiguračný súbor Wranglera`];
  let cfg;
  try {
    cfg = parseJsonc(text);
  } catch (e) {
    return [`${file}: nedá sa prečítať – ${e.message}`];
  }
  if (!isObject(cfg)) return [`${file}: koreň musí byť objekt`];
  const errors = [];
  const fail = (msg) => errors.push(`${file}: ${msg}`);
  // Workers Cache: kľúč je cesta bez hostiteľa – portály by si vymieňali stránky (analýza v3, Z1).
  for (const path of cachePaths(cfg)) fail(`kľúč „${path}“ je zakázaný – Workers Cache nerozlišuje hostiteľa (ADR-0018)`);
  for (const key of Object.keys(cfg)) {
    if (key !== 'cache' && !profile.keys.includes(key)) fail(`neznámy kľúč „${key}“ (biely zoznam v scripts/retazec.mjs)`);
  }
  for (const key of ['workers_dev', 'preview_urls', 'send_metrics']) {
    if (own(cfg, key) !== false) fail(`${key} musí byť výslovne false`);
  }
  const assets = own(cfg, 'assets', {});
  if (!isObject(assets)) fail('assets musí byť objekt');
  else {
    if (Object.hasOwn(assets, 'binding') && assets.binding !== 'ASSETS') fail('väzba statických súborov smie byť len ASSETS');
    if (Object.hasOwn(assets, 'run_worker_first') && !profile.runWorkerFirst.some((v) => same(v, assets.run_worker_first))) {
      fail(`run_worker_first ${JSON.stringify(assets.run_worker_first)} nie je v zozname povolených vzorov`);
    }
  }
  const vars = profile.keys.includes('vars') ? own(cfg, 'vars', {}) : {};
  if (!isObject(vars)) fail('vars musí byť objekt');
  else {
    for (const [k, v] of Object.entries(vars)) {
      if (!profile.vars.includes(k) || typeof v !== 'string') fail(`premenná „${k}“ nie je povolená (len ${profile.vars.join(', ')} ako reťazec)`);
    }
  }
  const r2 = profile.keys.includes('r2_buckets') ? own(cfg, 'r2_buckets', []) : [];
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
const PINNED = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.\/-]+)?@[0-9a-f]{40}$/;
const LOCAL = /^\.\/(?:[A-Za-z0-9_-][A-Za-z0-9_.-]*\/?)+$/;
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

export function checkWorkflow(text, file) {
  const bad = badCharacter(text);
  if (bad) return [`${file}: ${bad}`];
  const errors = [];
  const fail = (no, msg) => errors.push(`${file}:${no}: ${msg}`);
  const expressions = (line, no, inRun) => {
    if (!line.includes('${{')) return;
    if (inRun) return fail(no, 'výraz ${{ … }} v run: je zakázaný – hodnotu odovzdaj cez env: (ADR-0018)');
    const rest = line.replace(/\$\{\{(.*?)\}\}/g, (_, expr) => {
      if (!EXPRESSIONS.has(expr.trim())) {
        fail(no, `výraz \${{ ${expr.trim()} }} nie je povolený (len ${[...EXPRESSIONS].join(', ')}; nikdy github.event.*, github.head_ref, inputs)`);
      }
      return '';
    });
    if (rest.includes('${{')) fail(no, 'neukončený výraz ${{');
  };
  const root = { indent: -1, norm: '', kind: 'map', seen: new Set() };
  const stack = [root];
  const permissions = [];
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
    const frame = { indent: col, norm: parent.norm ? `${parent.norm}.${own(shape, key) ? key : '*'}` : key, kind: spec, seen: new Set() };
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
    if (frame.norm === 'jobs.*.steps.-.with.*' && /cache/i.test(key) && v !== 'false') {
      fail(no, `with: voľba „${key}“ je zakázaná – vyrovnávacia pamäť CI sa dá otráviť (ADR-0018)`);
    }
    if (frame.norm === 'jobs.*.steps.-.uses') {
      if (/^actions\/cache(?:[/@]|$)/i.test(v)) fail(no, 'actions/cache je zakázané – vyrovnávacia pamäť CI sa dá otráviť (ADR-0018)');
      else if (!PINNED.test(v) && !LOCAL.test(v)) fail(no, `uses: „${v}“ musí byť pripnuté na 40-znakové SHA alebo lokálne ./`);
    }
  }
  if (!root.seen.has('on')) errors.push(`${file}: chýba on:`);
  if (!root.seen.has('jobs')) errors.push(`${file}: chýba jobs:`);
  if (!root.seen.has('permissions')) errors.push(`${file}: chýba permissions: contents: read na úrovni workflowu`);
  for (const { no, frame } of permissions) if (!frame.ok) fail(no, 'permissions musí obsahovať contents: read');
  if (push && !same(branches, ['main'])) errors.push(`${file}: push smie byť len na vetvu main (branches: [main])`);
  return errors;
}
