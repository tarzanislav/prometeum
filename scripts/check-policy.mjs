// Kontroly politiky repozitára (ADR-0003, ADR-0010) – vlastný kód bez závislostí, spúšťa sa v CI: pnpm run check
// Repository policy checks: no install-time code paths, package rules, core isolation. Changing this file is risk class R3.
import { readFile, readdir } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const errors = [];
const fail = (msg) => errors.push(msg);
const SKIP = new Set(['node_modules', '.git', '.wrangler', 'coverage', 'dist']);

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}

const files = await walk(root);
const rel = (f) => relative(root, f).split(sep).join('/');

// 1) Súbory, ktoré by pnpm alebo npm vykonali či prečítali pri inštalácii.
for (const f of files) {
  const name = rel(f).split('/').at(-1);
  if (/^\.?pnpmfile\./i.test(name)) fail(`${rel(f)}: súbory pnpmfile sú zakázané (spúšťajú kód pri inštalácii)`);
  if (name === '.npmrc' || name === '.yarnrc' || name === '.yarnrc.yml') fail(`${rel(f)}: nastavenia správcu balíkov patria len do pnpm-workspace.yaml`);
}

// 2) Politika pnpm musí zostať zapnutá.
const workspace = await readFile(join(root, 'pnpm-workspace.yaml'), 'utf8');
const REQUIRED = [
  [/^ignoreScripts:\s*true\s*$/m, 'ignoreScripts: true'],
  [/^strictDepBuilds:\s*true\s*$/m, 'strictDepBuilds: true'],
  [/^blockExoticSubdeps:\s*true\s*$/m, 'blockExoticSubdeps: true'],
  [/^trustPolicy:\s*no-downgrade\s*$/m, 'trustPolicy: no-downgrade'],
  [/^engineStrict:\s*true\s*$/m, 'engineStrict: true'],
];
for (const [pattern, label] of REQUIRED) if (!pattern.test(workspace)) fail(`pnpm-workspace.yaml: chýba ${label}`);
const age = /^minimumReleaseAge:\s*(\d+)\s*$/m.exec(workspace);
if (!age || Number(age[1]) < 10080) fail('pnpm-workspace.yaml: minimumReleaseAge musí byť aspoň 10080 (7 dní)');
if (/^\s*(global)?pnpmfile\s*:/im.test(workspace)) fail('pnpm-workspace.yaml: nastavenie pnpmfile je zakázané');
for (const [, pkg, value] of workspace.matchAll(/^\s+([\w@/.-]+):\s*(\S+)\s*$/gm)) {
  if (value === 'true') fail(`pnpm-workspace.yaml: inštalačný skript balíka ${pkg} je povolený – treba ADR a Strážcu`);
}

// 3) Každý package.json: žiadne skripty životného cyklu (pnpm ich spúšťa pri inštalácii a zverejnení).
const LIFECYCLE = new Set(['install', 'prepare', 'uninstall', 'dependencies', 'pack', 'publish', 'shrinkwrap', 'version']);
const manifests = files.filter((f) => rel(f).split('/').at(-1) === 'package.json');
for (const f of manifests) {
  const pkg = JSON.parse(await readFile(f, 'utf8'));
  for (const script of Object.keys(pkg.scripts ?? {})) {
    if (LIFECYCLE.has(script) || /^(pre|post)/.test(script)) fail(`${rel(f)}: skript „${script}“ je zakázaný (spúšťal by sa automaticky)`);
  }
  if (pkg.pnpm) fail(`${rel(f)}: pole „pnpm“ je zakázané – nastavenia patria do pnpm-workspace.yaml`);
}

// 4) Balíky workspace: súkromné, AGPL, vlastný typecheck, závislosti len medzi sebou (cudzie patria do koreňa).
const packages = manifests.filter((f) => /^packages\/[^/]+\/package\.json$/.test(rel(f)));
if (packages.length === 0) fail('packages/: nenašiel som žiadny balík');
for (const f of packages) {
  const pkg = JSON.parse(await readFile(f, 'utf8'));
  const dir = rel(f).replace(/\/package\.json$/, '');
  if (pkg.private !== true) fail(`${dir}: balík musí mať "private": true`);
  if (pkg.license !== 'AGPL-3.0-only') fail(`${dir}: licencia musí byť AGPL-3.0-only`);
  if (typeof pkg.scripts?.typecheck !== 'string' || !pkg.scripts.typecheck.includes('tsc')) fail(`${dir}: chýba skript typecheck (tsc)`);
  for (const field of ['devDependencies', 'optionalDependencies', 'peerDependencies', 'bundledDependencies', 'bundleDependencies']) {
    if (pkg[field] && Object.keys(pkg[field]).length > 0) fail(`${dir}: ${field} patria len do koreňového package.json`);
  }
  for (const [name, spec] of Object.entries(pkg.dependencies ?? {})) {
    if (!String(spec).startsWith('workspace:')) fail(`${dir}: závislosť ${name} musí byť balík workspace (workspace:)`);
  }
  if (!files.some((x) => rel(x) === `${dir}/tsconfig.json`)) fail(`${dir}: chýba tsconfig.json`);
}

// 5) Izolácia kódu balíkov: žiadne obchádzanie typov ani podsúvanie prostredia (DOM, Node.js) v src.
for (const f of files.filter((x) => /^packages\/[^/]+\/src\/.+\.ts$/.test(rel(x)))) {
  const text = await readFile(f, 'utf8');
  if (/^\s*\/\/\/\s*<reference/m.test(text)) fail(`${rel(f)}: /// <reference> je v src zakázané`);
  if (/@ts-(ignore|nocheck)/.test(text)) fail(`${rel(f)}: @ts-ignore a @ts-nocheck sú v src zakázané`);
  if (/\b(eval|Function)\s*\(|\binnerHTML\b|\bouterHTML\b|document\.write/.test(text)) fail(`${rel(f)}: zakázané API (eval, Function, innerHTML, document.write)`);
}
const coreConfig = await readFile(join(root, 'packages/jadro/tsconfig.json'), 'utf8');
if (/"(lib|types|typeRoots)"\s*:/.test(coreConfig)) fail('packages/jadro/tsconfig.json: jadro nesmie meniť lib ani types (len ECMAScript)');

if (errors.length) {
  console.error(`Politika repozitára – ${errors.length} chýb / policy errors:\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log(`OK – politika repozitára (${manifests.length} package.json, ${packages.length} balíkov). / Policy checks passed.`);
