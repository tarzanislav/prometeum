// Kontroly politiky repozitára (ADR-0003, ADR-0010) – vlastný kód bez závislostí, spúšťa sa v CI: pnpm run check
// Repository policy checks: no install-time code paths, package rules, core isolation. Changing this file is risk class R3.
import { execFileSync } from 'node:child_process';
import { lstat, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WRANGLER_FILES, checkGitattributes, checkModes, checkPaths, checkPnpmWorkspace, checkWorkflow, checkWrangler, parseStage } from './retazec.mjs';
import { VEREJNA_SRC, checkLenCitanie } from './len-citanie.mjs';
import { bezKomentarov } from './lexer.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const errors = [];
const fail = (msg) => errors.push(msg);

// Zoznam súborov berieme z gitu (sledované + nové, okrem ignorovaných) – nič sa nedá schovať do dist/ či coverage/.
const git = (args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const files = git(['ls-files', '-z', '--cached', '--others', '--exclude-standard']).split('\0').filter(Boolean);

// Poradie (V1, Strážca krok 3): najprv všetko statické – nič sa nespúšťa. pnpm pri každom načítaní konfigurácie
// (aj `pnpm config`) spúšťa pnpmfile a pluginy z configDependencies, preto sa zavolá až úplne na konci, len ak
// statické kontroly prešli, a aj vtedy s ignore-pnpmfile. / Static checks first; pnpm runs last and only if they pass.

// 1) Súbory, ktoré by pnpm alebo npm vykonali či prečítali pri inštalácii.
for (const f of files) {
  const name = f.split('/').at(-1);
  if (/^\.?pnpmfile\./i.test(name)) fail(`${f}: súbory pnpmfile sú zakázané (spúšťajú kód pri inštalácii)`);
  if (name === '.npmrc' || name === '.yarnrc' || name === '.yarnrc.yml') fail(`${f}: nastavenia správcu balíkov patria len do pnpm-workspace.yaml`);
  // binding.gyp spúšťa node-gyp ako skrytý inštalačný skript.
  if (/\.gypi?$/i.test(name)) fail(`${f}: súbory .gyp sú zakázané (node-gyp by ich zostavil pri inštalácii)`);
}

// pnpm dosadzuje do pnpm-workspace.yaml premenné prostredia (${VAR}), takže v CI a vo Workers Builds
// by mohol platiť iný obsah. Premenné v ňom preto nepripúšťame vôbec (nález Strážcu S4).
const workspace = await readFile(join(root, 'pnpm-workspace.yaml'));
if (/\$\{/.test(workspace.toString('utf8'))) {
  fail('pnpm-workspace.yaml: premenné prostredia (${…}) sú zakázané – nastavenie musí byť rovnaké všade');
}
// Vlastný prísny čítač s bielym zoznamom kľúčov: configDependencies, pnpmfile, nodeOptions… neprejdú (V1).
for (const msg of checkPnpmWorkspace(workspace)) fail(msg);

// 2) Zakázané cesty (ADR-0018: konfigurácie AI nástrojov, IDE a Git hookov, node_modules) a len bežné súbory.
//    Pravidlá sú čisté funkcie v scripts/retazec.mjs.
for (const msg of checkPaths(files)) fail(msg);

// Režimy: index gitu (sledované súbory) a lstat pracovnej kópie (aj nové súbory) – odkaz ani podmodul neprejde.
const staged = parseStage(git(['ls-files', '-s', '-z']));
const modes = [...staged];
const regular = new Set();
for (const f of files) {
  const stats = await lstat(join(root, f)).catch(() => null);
  if (!stats) continue;
  if (stats.isFile()) regular.add(f);
  modes.push({ path: f, mode: stats.isSymbolicLink() ? '120000' : stats.isFile() ? '100644' : stats.isDirectory() ? '040000' : 'iný' });
}
for (const msg of new Set(checkModes(modes))) fail(msg);

// 3) Každý package.json: len vymenované skripty, a to po balíkoch (L-I2). Ostatné (postinstall, prepare,
//    pnpm:devPreinstall…) by pnpm mohol spustiť sám pri inštalácii alebo zverejnení. Nový skript = zmena zoznamu (R3).
const ALLOWED_SCRIPTS = new Map([
  ['package.json', ['check', 'typecheck', 'test', 'dev']],
  ['packages/dizajn/package.json', ['typecheck', 'generuj']],
  ['packages/laboratorium/package.json', ['typecheck', 'lab']],
]);
const PACKAGE_SCRIPTS = ['typecheck'];
const manifests = files.filter((f) => f.split('/').at(-1) === 'package.json');
for (const f of manifests) {
  const pkg = JSON.parse(await readFile(join(root, f), 'utf8'));
  const allowed = ALLOWED_SCRIPTS.get(f) ?? PACKAGE_SCRIPTS;
  for (const script of Object.keys(pkg.scripts ?? {})) {
    if (!allowed.includes(script)) fail(`${f}: skript „${script}“ nie je v zozname povolených pre tento balík (scripts/check-policy.mjs)`);
  }
  if (pkg.pnpm) fail(`${f}: pole „pnpm“ je zakázané – nastavenia patria do pnpm-workspace.yaml`);
}

// 4) Balíky workspace: súkromné, AGPL, vlastný typecheck, závislosti len medzi sebou (cudzie patria do koreňa).
const packages = manifests.filter((f) => /^packages\/[^/]+\/package\.json$/.test(f));
if (packages.length === 0) fail('packages/: nenašiel som žiadny balík');
for (const f of packages) {
  const pkg = JSON.parse(await readFile(join(root, f), 'utf8'));
  const dir = f.replace(/\/package\.json$/, '');
  if (pkg.private !== true) fail(`${dir}: balík musí mať "private": true`);
  if (pkg.license !== 'AGPL-3.0-only') fail(`${dir}: licencia musí byť AGPL-3.0-only`);
  if (typeof pkg.scripts?.typecheck !== 'string' || !pkg.scripts.typecheck.includes('tsc')) fail(`${dir}: chýba skript typecheck (tsc)`);
  for (const field of ['devDependencies', 'optionalDependencies', 'peerDependencies', 'bundledDependencies', 'bundleDependencies']) {
    if (pkg[field] && Object.keys(pkg[field]).length > 0) fail(`${dir}: ${field} patria len do koreňového package.json`);
  }
  for (const [name, spec] of Object.entries(pkg.dependencies ?? {})) {
    if (!String(spec).startsWith('workspace:')) fail(`${dir}: závislosť ${name} musí byť balík workspace (workspace:)`);
  }
  if (!files.includes(`${dir}/tsconfig.json`)) fail(`${dir}: chýba tsconfig.json`);
}

// 5) Izolácia kódu balíkov: žiadne obchádzanie typov ani podsúvanie prostredia (DOM, Node.js) v src.
//    Zakázané API hľadáme v kóde bez komentárov (komentár ich smie spomenúť). Komentáre odstráni lexer, ktorý pozná
//    reťazce, šablóny a regexy (scripts/lexer.mjs) – „/*“ v reťazci tak neskryje kód (Strážca S2). JSX nepozná.
for (const f of files.filter((x) => /^packages\/[^/]+\/src\/.+\.[cm]?[jt]sx?$/.test(x))) {
  if (/x$/.test(f)) {
    fail(`${f}: JSX v src nie je povolené (lexer kontroly ho nepozná)`);
    continue;
  }
  const text = await readFile(join(root, f), 'utf8');
  if (/^\s*\/\/\/\s*<reference/m.test(text)) fail(`${f}: /// <reference> je v src zakázané`);
  if (/@ts-(ignore|nocheck|expect-error)/.test(text)) fail(`${f}: @ts-ignore, @ts-nocheck a @ts-expect-error sú v src zakázané`);
  let code;
  try {
    code = bezKomentarov(text);
  } catch (e) {
    fail(`${f}: kód sa nedá rozložiť – ${e.message}`);
    continue;
  }
  if (/\b(eval|Function)\s*\(|\binnerHTML\b|\bouterHTML\b|\binsertAdjacentHTML\b|document\.write/.test(code)) {
    fail(`${f}: zakázané API (eval, Function, innerHTML, outerHTML, insertAdjacentHTML, document.write)`);
  }
}
const coreConfig = await readFile(join(root, 'packages/jadro/tsconfig.json'), 'utf8');
if (/"(lib|types|typeRoots)"\s*:/.test(coreConfig)) fail('packages/jadro/tsconfig.json: jadro nesmie meniť lib ani types (len ECMAScript)');

// 6) Dodávateľský reťazec v2 (ADR-0018): oba wrangler.jsonc, GitHub workflowy a .gitattributes.
// Obsah, ktorý číta GitHub (a s povolenými atribútmi aj Workers Builds): blob z indexu. Ak sa pracovná kópia líši,
// kontroluje sa aj tá. Súbor, ktorý nie je bežný (odkaz), sa nečíta – nahlásili ho režimy vyššie.
const inIndex = new Set(staged.map((e) => e.path));
async function versions(f) {
  const out = [];
  if (inIndex.has(f)) {
    try {
      out.push([f, execFileSync('git', ['cat-file', 'blob', `:${f}`], { cwd: root, maxBuffer: 64 * 1024 * 1024 })]);
    } catch {
      fail(`${f}: nedá sa prečítať z indexu gitu`);
    }
  }
  const disk = regular.has(f) ? await readFile(join(root, f)) : null;
  if (disk && !(out.length && out[0][1].equals(disk))) out.push([inIndex.has(f) ? `${f} (pracovná kópia)` : f, disk]);
  if (out.length === 0 && !inIndex.has(f)) fail(`${f}: chýba`);
  return out;
}
for (const f of WRANGLER_FILES) {
  for (const [label, bytes] of await versions(f)) for (const msg of checkWrangler(bytes, f, label)) fail(msg);
}
const workflows = files.filter((f) => /^\.github\/workflows\/[^/]+\.ya?ml$/i.test(f));
for (const f of workflows) {
  for (const [label, bytes] of await versions(f)) for (const msg of checkWorkflow(bytes, label)) fail(msg);
}
if (files.includes('.gitattributes')) {
  for (const [label, bytes] of await versions('.gitattributes')) for (const msg of checkGitattributes(bytes, label)) fail(msg);
}

// 7) Verejný Worker z R2 len číta (ADR-0016, bod 8; T34): väzba ZVEREJNENE len ako env.ZVEREJNENE.get(…) v index.ts.
const verejna = [];
for (const f of files.filter((x) => x.startsWith(VEREJNA_SRC) && /\.[cm]?[jt]sx?$/.test(x))) {
  verejna.push({ path: f, text: await readFile(join(root, f), 'utf8') });
}
for (const msg of checkLenCitanie(verejna, JSON.parse(await readFile(join(root, 'packages/verejna/package.json'), 'utf8')))) fail(msg);

const report = () => {
  if (errors.length === 0) return;
  console.error(`Politika repozitára – ${errors.length} chýb / policy errors:\n- ${errors.join('\n- ')}`);
  process.exit(1);
};
// Statické chyby = koniec skôr, než sa spustí pnpm (V1). / Static errors stop the run before pnpm is started.
report();

// 8) Politika pnpm musí platiť tak, ako ju vidí samotný pnpm (nie podľa textu súboru – ten sa dá oklamať).
//    pnpm sa spúšťa s minimálnym prostredím (PATH, HOME) a s ignore-pnpmfile: ani pnpmfile mimo gitu (ignorovaný,
//    z disku vývojára) či plugin nič nespustí. Jedno volanie `config list` namiesto `config get` pre každý kľúč.
const cleanEnv = { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? root, npm_config_ignore_pnpmfile: 'true' };
let settings = {};
try {
  const parsed = JSON.parse(execFileSync('pnpm', ['config', 'list', '--json'], { cwd: root, env: cleanEnv, encoding: 'utf8' }));
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new TypeError('nie je objekt');
  settings = parsed;
} catch {
  fail('pnpm: nastavenia sa nedajú prečítať (pnpm config list --json)');
}
const setting = (key) => (Object.hasOwn(settings, key) ? settings[key] : undefined);
const shown = (value) => (value === undefined ? 'undefined' : typeof value === 'string' ? value : JSON.stringify(value));
// undefined = kľúč nesmie byť nastavený nikde (pnpm-workspace.yaml, package.json, globálne nastavenia).
const EXPECTED = {
  ignoreScripts: 'true',
  strictDepBuilds: 'true',
  blockExoticSubdeps: 'true',
  trustPolicy: 'no-downgrade',
  engineStrict: 'true',
  pnpmfile: 'undefined',
  globalPnpmfile: 'undefined',
  configDependencies: 'undefined',
  patchedDependencies: 'undefined',
  nodeOptions: 'undefined',
  scriptShell: 'undefined',
  dangerouslyAllowAllBuilds: 'undefined',
  onlyBuiltDependencies: 'undefined',
  packageExtensions: 'undefined',
  overrides: 'undefined',
};
for (const [key, value] of Object.entries(EXPECTED)) {
  const actual = shown(setting(key));
  if (actual !== value) fail(`pnpm: ${key} je „${actual}“, musí byť „${value}“`);
}
const age = Number(setting('minimumReleaseAge'));
if (!(age >= 10080)) fail('pnpm: minimumReleaseAge musí byť aspoň 10080 (7 dní)');
const allowBuilds = setting('allowBuilds') ?? {};
if (typeof allowBuilds !== 'object' || allowBuilds === null || Array.isArray(allowBuilds)) fail('pnpm: allowBuilds sa nedá prečítať');
else {
  for (const [pkg, allowed] of Object.entries(allowBuilds)) {
    if (allowed !== false) fail(`pnpm: inštalačný skript balíka ${pkg} je povolený – treba ADR a Strážcu`);
  }
}
report();
console.log(`OK – politika repozitára (${manifests.length} package.json, ${packages.length} balíkov, ${WRANGLER_FILES.length} wrangler.jsonc, ${workflows.length} workflow). / Policy checks passed.`);
