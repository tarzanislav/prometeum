// Koreňový package.json, pnpm-lock.yaml a tsconfig*.json (ADR-0003, ADR-0018 dodatok; K3-N4, N5, N10) – čisté funkcie
// pre scripts/check-policy.mjs. Všetko je statické a beží skôr než pnpm: pole packageManager totiž pnpm číta ako prvé
// a pri inej verzii ju stiahne a spustí. Nová závislosť či verzia = zmena zoznamu nižšie, teda trieda R3 so Strážcom.
// The root manifest, the lockfile and every tsconfig, checked statically before pnpm starts. Risk class R3.
import { createHash } from 'node:crypto';
import { asText, badCharacter, own, parseJsonc, same } from './retazec.mjs';

/** Presný správca balíkov a presné priame závislosti (kruh 3, ADR-0003). / The exact toolchain. */
export const PACKAGE_MANAGER = 'pnpm@12.23.0';
export const ROOT_DEPENDENCIES = Object.freeze({ '@types/node': '24.19.2', typescript: '7.0.2', wrangler: '4.167.0' });
const ROOT_ENGINES = { node: '>=24' };
const ROOT_KEYS = new Set(['name', 'version', 'private', 'description', 'license', 'type', 'packageManager', 'engines', 'scripts', 'devDependencies']);
// Polia, ktoré menia cudzie závislosti alebo nastavenia pnpm, v žiadnom package.json. / Never in any manifest.
const FORBIDDEN_FIELDS = new Map([
  ['pnpm', 'nastavenia patria do pnpm-workspace.yaml'],
  ['resolutions', 'podvrhnuté verzie závislostí'],
  ['overrides', 'podvrhnuté verzie závislostí'],
]);
const EXACT_VERSION = /^[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}$/;
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

// Prísny čítač (duplicitný kľúč či __proto__ je chyba) – kontrola a pnpm nesmú vidieť iný obsah.
function readObject(input, label) {
  const text = asText(input);
  if (text === null) return { errors: [`${label}: súbor nie je platné UTF-8`] };
  try {
    const value = parseJsonc(text);
    return isObject(value) ? { value, errors: [] } : { errors: [`${label}: koreň musí byť objekt`] };
  } catch (e) {
    return { errors: [`${label}: nedá sa prečítať – ${e.message}`] };
  }
}

/** Ktorýkoľvek package.json: čitateľný a bez zakázaných polí. / Any manifest: readable, no forbidden fields. */
export function checkManifest(input, label) {
  const { value, errors } = readObject(input, label);
  for (const [field, reason] of FORBIDDEN_FIELDS) {
    if (value && Object.hasOwn(value, field)) errors.push(`${label}: pole „${field}“ je zakázané – ${reason}`);
  }
  return { value, errors };
}

// Presné texty skriptov: súbor → meno → príkaz (O-1). Mená nestačia – CI volá `pnpm run test`, takže iný text pod tým
// istým menom by spustil čokoľvek a workflow by ostal bez zmeny. Nový balík či skript = zmena tohto zoznamu (R3).
// Exact script texts per manifest: CI runs scripts by name, so the text behind the name is pinned as well.
const TYPECHECK = 'tsc -p tsconfig.json && tsc -p tsconfig.test.json';
export const SCRIPTS = new Map([
  ['package.json', {
    check: 'node scripts/check-site.mjs && node scripts/check-policy.mjs',
    typecheck: 'pnpm --recursive --workspace-concurrency=1 run typecheck',
    test: "node --test --experimental-test-coverage --test-coverage-include='packages/*/src/**' --test-coverage-lines=90 --test-coverage-branches=85 --test-coverage-functions=90 'packages/*/test/**/*.test.ts' 'test/**/*.test.mjs'",
    dev: 'wrangler dev',
  }],
  ['packages/citac/package.json', { typecheck: TYPECHECK }],
  ['packages/dizajn/package.json', { typecheck: TYPECHECK, generuj: 'node scripts/generuj.ts' }],
  ['packages/jadro/package.json', { typecheck: TYPECHECK }],
  ['packages/laboratorium/package.json', { typecheck: 'tsc -p tsconfig.json', lab: 'node scripts/lab.ts' }],
  ['packages/tlac/package.json', { typecheck: TYPECHECK }],
  ['packages/verejna/package.json', { typecheck: TYPECHECK }],
]);

/** Skripty jedného package.json: presne schválené mená aj texty, nič nechýba. / Names and texts, nothing missing. */
export function checkScripts(pkg, path) {
  const expected = SCRIPTS.get(path);
  if (!expected) return [`${path}: package.json nie je v zozname schválených (SCRIPTS v scripts/baliky.mjs)`];
  const scripts = own(pkg, 'scripts', {});
  if (!isObject(scripts)) return [`${path}: scripts musí byť objekt`];
  const errors = [];
  for (const [name, text] of Object.entries(scripts)) {
    if (!Object.hasOwn(expected, name)) errors.push(`${path}: skript „${name}“ nie je v zozname povolených pre tento balík (SCRIPTS v scripts/baliky.mjs)`);
    else if (text !== expected[name]) errors.push(`${path}: skript „${name}“ sa líši od schváleného textu (SCRIPTS v scripts/baliky.mjs)`);
  }
  for (const name of Object.keys(expected)) if (!Object.hasOwn(scripts, name)) errors.push(`${path}: chýba skript „${name}“`);
  return errors;
}

/** Koreňový package.json: biely zoznam polí, presný packageManager, engines a závislosti. / The root manifest. */
export function checkRootPackage(input, label = 'package.json') {
  const { value, errors } = checkManifest(input, label);
  if (!value) return errors;
  const fail = (msg) => errors.push(`${label}: ${msg}`);
  for (const key of Object.keys(value)) {
    if (!ROOT_KEYS.has(key) && !FORBIDDEN_FIELDS.has(key)) fail(`neznáme pole „${key}“ (biely zoznam v scripts/baliky.mjs)`);
  }
  if (own(value, 'packageManager') !== PACKAGE_MANAGER) fail(`packageManager musí byť presne „${PACKAGE_MANAGER}“ – inú verziu by pnpm stiahol a spustil ešte pred kontrolou`);
  if (!same(own(value, 'engines'), ROOT_ENGINES)) fail(`engines musí byť presne ${JSON.stringify(ROOT_ENGINES)}`);
  const dependencies = own(value, 'devDependencies');
  if (!isObject(dependencies)) {
    fail('devDependencies musí byť objekt');
    return errors;
  }
  for (const [name, spec] of Object.entries(dependencies)) {
    const expected = own(ROOT_DEPENDENCIES, name);
    if (typeof spec !== 'string' || !EXACT_VERSION.test(spec)) fail(`závislosť „${name}“ musí mať presnú verziu z registra – nie git, súbor, alias npm:, adresu ani rozsah`);
    else if (expected === undefined) fail(`závislosť „${name}“ nie je v zozname schválených (ADR-0003, scripts/baliky.mjs)`);
    else if (spec !== expected) fail(`závislosť „${name}“ má verziu ${spec}, schválená je ${expected} (scripts/baliky.mjs)`);
  }
  for (const name of Object.keys(ROOT_DEPENDENCIES)) if (!Object.hasOwn(dependencies, name)) fail(`chýba závislosť „${name}“`);
  return errors;
}

/** Každý priečinok packages/<meno>/ má package.json – inak by ho pnpm bral podľa iného súboru. / Every package has one. */
export function checkPackageDirs(files) {
  const dirs = new Set();
  const withManifest = new Set();
  for (const f of files) {
    const [top, dir, ...rest] = f.split('/');
    if (top !== 'packages' || rest.length === 0) continue;
    dirs.add(dir);
    if (rest.length === 1 && rest[0] === 'package.json') withManifest.add(dir);
  }
  return [...dirs].filter((dir) => !withManifest.has(dir)).map((dir) => `packages/${dir}: chýba package.json (ADR-0018)`);
}

// pnpm-lock.yaml: každá verzia z registra npm s odtlačkom sha512. Adresa, tarball:, git ani priečinok nesmú byť nikde;
// „\“ a „"“ (escape by meno kľúča skryl) tiež nie. Voľný text smie mať len jednoriadkové `deprecated:`.
// The lockfile: registry versions with a sha512 integrity only – no URLs, tarballs, git or local folders.
const LOCK_RESOLUTION = /^ {4}resolution: \{integrity: sha512-[A-Za-z0-9+/]{86}==\}$/;
const LOCK_LINK = /^ {8}version: link:\.\.\/[a-z0-9-]+$/;
const LOCK_DEPRECATED = /^ {4}deprecated: [A-Za-z0-9'"]/;
const LOCK_FORBIDDEN = [
  [/\btarball'? *:/i, 'tarball: (balík z adresy)'],
  [/:\/\//, 'adresa (://)'],
  [/\bgit(?:\+|@|hub:|lab:)|\bbitbucket:|\bgist:|\btype: *git\b|\brepo:|\bcommit:/i, 'balík z gitu'],
  [/\bfile:|\bdirectory:/i, 'balík z priečinka (file:)'],
  [/[\\"]/, 'úvodzovky či „\\“ (escape)'],
];
export function checkLockfile(input, label = 'pnpm-lock.yaml') {
  const text = asText(input);
  if (text === null) return [`${label}: súbor nie je platné UTF-8`];
  const bad = badCharacter(text);
  if (bad) return [`${label}: ${bad}`];
  const errors = [];
  for (const [i, line] of text.split('\n').entries()) {
    if (LOCK_DEPRECATED.test(line)) continue;
    const fail = (msg) => errors.push(`${label}:${i + 1}: ${msg}`);
    const found = LOCK_FORBIDDEN.find(([pattern]) => pattern.test(line));
    if (found) fail(`${found[1]} je zakázaný – len balíky z registra npm (ADR-0003)`);
    else if (line.includes('resolution') && !LOCK_RESOLUTION.test(line)) fail('resolution smie mať len integrity: sha512-…');
    else if (line.includes('link:') && !LOCK_LINK.test(line)) fail('link: smie ukazovať len na balík workspace (link:../<balík>)');
  }
  return errors;
}

// Odtlačok celého pnpm-lock.yaml (O-2). Tvar riadkov vyššie nepovie, či balík z registra v lockfile naozaj má byť, a pnpm
// s --frozen-lockfile lockfilu verí; takto je každá jeho zmena aj zmenou tohto súboru, teda trieda R3 so Strážcom.
// The fingerprint of the whole lockfile: any change of it is also a change of this file, reviewed as risk class R3.
export const LOCKFILE_SHA256 = 'a6129cb8a2bad6e746a723d2f122a91cb8ce2acf2fabed28f62ba2f075b9b195';

/** Lockfile je presne ten schválený; chyba povie, čo s tým. / The lockfile is exactly the approved one. */
export function checkLockfileHash(input, label = 'pnpm-lock.yaml', expected = LOCKFILE_SHA256) {
  const actual = createHash('sha256').update(input).digest('hex');
  if (actual === expected) return [];
  return [`${label}: súbor sa líši od schváleného. Ak závislosti meniť nemal, vráť ho: git checkout origin/main -- pnpm-lock.yaml. Ak áno (ADR-0003, trieda R3): skontroluj v rozdiele každý pridaný a zmenený balík a do LOCKFILE_SHA256 v scripts/baliky.mjs zapíš ${actual}`];
}

// tsconfig: `extends` len na koreňový základ, kľúče len zo zoznamu. „exclude“, „files“ či iné „extends“ by súbory
// z kontroly typov vynechali alebo jadru podsunuli DOM a Node.js. / Allowlisted keys; extends pinned to the base.
const TSCONFIG_BASE = 'tsconfig.base.json';
const BASE_OPTIONS = Object.freeze({
  target: 'es2024', lib: ['es2024'], module: 'preserve', moduleResolution: 'bundler', moduleDetection: 'force', noEmit: true,
  allowImportingTsExtensions: true, erasableSyntaxOnly: true, verbatimModuleSyntax: true, isolatedModules: true,
  resolveJsonModule: false, strict: true, exactOptionalPropertyTypes: true, noUncheckedIndexedAccess: true,
  noImplicitOverride: true, noImplicitReturns: true, noFallthroughCasesInSwitch: true,
  noPropertyAccessFromIndexSignature: true, noUnusedLocals: true, noUnusedParameters: true,
  useUnknownInCatchVariables: true, forceConsistentCasingInFileNames: true, skipLibCheck: true, types: [],
});
const TSCONFIG_KEYS = new Set(['extends', 'compilerOptions', 'include']);
const TSCONFIG_INCLUDE = new Set(['src/**/*.ts', 'scripts/**/*.ts', 'test/**/*.ts', 'worker-configuration.d.ts']);
// Balíky nezávislé od prostredia: ich tsconfig.json nesmie meniť žiadnu voľbu (ADR-0010). / Runtime-agnostic packages.
const PURE_PACKAGES = new Set(['jadro', 'dizajn', 'tlac']);
// Typy Node.js v tsconfig.json má len balík, ktorý beží iba v Node.js; inde patria do tsconfig.test.json.
const NODE_PACKAGES = new Set(['laboratorium']);

export const isTsconfig = (path) => /(?:^|\/)tsconfig[^/]*\.json$/i.test(path);

export function checkTsconfig(input, path, label = path) {
  const place = /^packages\/([a-z0-9-]+)\/tsconfig(\.test)?\.json$/.exec(path);
  if (!place && path !== TSCONFIG_BASE) return [`${label}: tsconfig smie byť len ${TSCONFIG_BASE} a packages/<balík>/tsconfig.json či tsconfig.test.json`];
  const { value, errors } = readObject(input, label);
  if (!value) return errors;
  const fail = (msg) => errors.push(`${label}: ${msg}`);
  if (!place) {
    if (!same(value, { compilerOptions: BASE_OPTIONS })) fail('nastavenia sa líšia od schválených (BASE_OPTIONS v scripts/baliky.mjs, ADR-0010)');
    return errors;
  }
  const [, name, test] = place;
  for (const key of Object.keys(value)) if (!TSCONFIG_KEYS.has(key)) fail(`kľúč „${key}“ nie je povolený (len ${[...TSCONFIG_KEYS].join(', ')})`);
  if (own(value, 'extends') !== `../../${TSCONFIG_BASE}`) fail(`extends musí byť presne „../../${TSCONFIG_BASE}“`);
  const include = own(value, 'include');
  if (!Array.isArray(include) || include.length === 0 || !include.every((x) => TSCONFIG_INCLUDE.has(x))) fail(`include smie mať len ${[...TSCONFIG_INCLUDE].join(', ')}`);
  else if (!include.includes(test ? 'test/**/*.ts' : 'src/**/*.ts')) fail(`include musí obsahovať ${test ? 'test' : 'src'}/**/*.ts`);
  const options = own(value, 'compilerOptions', {});
  if (!isObject(options)) {
    fail('compilerOptions musí byť objekt');
    return errors;
  }
  for (const [key, v] of Object.entries(options)) {
    if (!test && PURE_PACKAGES.has(name)) fail(`compilerOptions.${key}: balík ${name} pozná len ECMAScript a voľby nemení (ADR-0010)`);
    else if (key === 'types') {
      if (!same(v, ['node'])) fail('compilerOptions.types smie byť len ["node"]');
      else if (!test && !NODE_PACKAGES.has(name)) fail('compilerOptions.types: typy Node.js patria len do tsconfig.test.json (ADR-0010)');
    } else if (key !== 'resolveJsonModule' || typeof v !== 'boolean') fail(`compilerOptions.${key} nie je povolené (len types a resolveJsonModule)`);
  }
  return errors;
}
