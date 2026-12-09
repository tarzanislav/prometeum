// T34 (ADR-0016, bod 8; P0-3): verejný Worker z R2 len číta – každé pravidlo scripts/len-citanie.mjs má prípad
// „prejde“ aj „zlyhá“, dnešný kód prejde a check-policy.mjs nad dočasným repozitárom s podvrhnutým zápisom do R2 zlyhá.
// T34: the public Worker only reads R2; every rule passes and fails, today's code passes, the wiring fails on a write.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { VEREJNA_VSTUP, bezKomentarov, checkLenCitanie } from '../scripts/len-citanie.mjs';
import { checkWrangler, parseJsonc } from '../scripts/retazec.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const INDEX = await readFile(join(root, VEREJNA_VSTUP), 'utf8');
const BALIK = JSON.parse(await readFile(join(root, 'packages/verejna/package.json'), 'utf8'));
const VEREJNA_WRANGLER = await readFile(join(root, 'packages/verejna/wrangler.jsonc'), 'utf8');
const replace = (text, from, to) => {
  assert.ok(text.includes(from), `vzor „${from}“ v texte chýba`);
  return text.replace(from, to);
};
const index = (text) => checkLenCitanie([{ path: VEREJNA_VSTUP, text }], BALIK);
const iny = (text) => checkLenCitanie([{ path: 'packages/verejna/src/handler.ts', text }], BALIK);

describe('verejný Worker z R2 len číta / read-only R2 (T34)', () => {
  it('dnešný kód prejde / today\'s code passes', async () => {
    const files = execFileSync('git', ['ls-files', 'packages/verejna/src'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
    const subory = await Promise.all(files.map(async (path) => ({ path, text: await readFile(join(root, path), 'utf8') })));
    assert.ok(subory.some((s) => s.path === VEREJNA_VSTUP));
    assert.deepEqual(checkLenCitanie(subory, BALIK), []);
    assert.match(INDEX, /env\.ZVEREJNENE\.get\(kluc\)/);
  });

  it('väzba len ako env.ZVEREJNENE.get(…) vo vstupnom bode', () => {
    const wrapper = 'env.ZVEREJNENE.get(kluc)';
    for (const [podvrh, sprava] of [
      ['env.ZVEREJNENE.put(kluc, "x")', /len ako env\.ZVEREJNENE\.get/],
      ['env.ZVEREJNENE.delete(kluc)', /delete\(\) vo vstupnom bode/],
      ['env.ZVEREJNENE.list()', /list\(\)/],
      ['env.ZVEREJNENE.createMultipartUpload(kluc)', /viacdielne nahrávanie/],
      ['env["ZVEREJNENE"].get(kluc)', /env len ako/],
      ['Object.values(env)[0].get(kluc)', /env len ako/],
      ['(({ ZVEREJNENE }) => ZVEREJNENE.get(kluc))(env)', /len ako env\.ZVEREJNENE\.get/],
    ]) {
      const errors = index(replace(INDEX, wrapper, podvrh));
      assert.ok(errors.some((e) => sprava.test(e)), `${podvrh}: ${JSON.stringify(errors)}`);
    }
    assert.ok(index(replace(INDEX, 'assets: env.ASSETS,', 'assets: env.ASSETS, env,')).some((e) => /env len ako/.test(e)));
    for (const podvrh of ['k.put?.(1)', 'k["put"](1)', 'k . delete(1)', "k['delete']"]) {
      assert.ok(index(`${INDEX}\nconst k = new Map(); ${podvrh};`).some((e) => /(put|delete)\(\) vo vstupnom bode/.test(e)), podvrh);
    }
    assert.ok(iny('export const f = (b) => b.list?.();').some((e) => /list\(\)/.test(e)));
    assert.ok(iny('export const f = (b) => b["list"]();').some((e) => /list\(\)/.test(e)));
  });

  it('mimo vstupného bodu ani väzba, ani env, ani list, viacdielne nahrávanie či tlač', () => {
    for (const [text, sprava] of [
      ['export const x = (e) => e.ZVEREJNENE;', /len ako env\.ZVEREJNENE\.get/],
      ['export function f(env) { return env; }', /env len ako/],
      ['export const f = (b) => b.list({ prefix: "" });', /list\(\)/],
      ['export const f = (b) => b.resumeMultipartUpload("k", "u");', /viacdielne nahrávanie/],
      ['import { tlacPortal } from "@prometeum/tlac";', /@prometeum\/tlac/],
    ]) {
      assert.ok(iny(text).some((e) => sprava.test(e)), text);
    }
    // Cache API (kes.put) a Map.delete mimo vstupného bodu – väzba R2 tam nie je dosiahnuteľná. / Allowed elsewhere.
    assert.deepEqual(iny('export const f = (kes, m) => { kes.put("k", new Response("x")); m.delete("k"); };'), []);
    assert.deepEqual(iny('// env.ZVEREJNENE.put(k) v komentári\n/* ZVEREJNENE.list() */ export const a = 1;'), []);
    assert.deepEqual(checkLenCitanie([{ path: 'packages/jadro/src/x.ts', text: 'env.ZVEREJNENE.put()' }], BALIK), []);
  });

  it('package.json verejného Workera nesmie závisieť od tlače', () => {
    assert.ok(checkLenCitanie([], { dependencies: { '@prometeum/tlac': 'workspace:*' } }).some((e) => /@prometeum\/tlac/.test(e)));
    assert.deepEqual(checkLenCitanie([], { dependencies: { '@prometeum/jadro': 'workspace:*' } }), []);
    assert.deepEqual(checkLenCitanie([], undefined), []);
    assert.equal(bezKomentarov('a // b\n/* c */d "https://x"'), 'a \n d "https://x"');
  });

  // Tri obchádzky zo správy Strážcu (S2) – každá musí zlyhať. / The three bypasses from the S2 finding must fail.
  it('obchádzky S2: vstup mimo src, „komentár“ v reťazcoch, cloudflare:workers', () => {
    const vstup = parseJsonc(VEREJNA_WRANGLER);
    vstup.main = 'vstup.ts';
    assert.ok(checkWrangler(JSON.stringify(vstup), 'packages/verejna/wrangler.jsonc').some((e) => /main musí byť presne „src\/index\.ts“/.test(e)));
    const vRetazcoch = index(replace(INDEX, 'export default', 'const a = "/*"; void env.ZVEREJNENE.put(kluc, "x"); const b = "*/";\nexport default'));
    assert.ok(vRetazcoch.some((e) => /put\(\) vo vstupnom bode/.test(e)), JSON.stringify(vRetazcoch));
    const globalne = iny("import * as w from 'cloudflare:workers';\nexport const f = (k) => w['e' + 'nv']['ZVEREJ' + 'NENE']['pu' + 't'](k, 'x');");
    assert.ok(globalne.some((e) => /modul cloudflare:/.test(e)), JSON.stringify(globalne));
  });

  // Obchádzky 2. kola (R2-N1): regex po ++/-- či default s „/*“ v triede by lexer bral ako komentár a skryl zápis.
  it('obchádzky R2-N1: ++/[/*]/, --, default a escape v mene neskryjú zápis do R2', () => {
    for (const trik of ['export const n = ++/[/*]/.lastIndex;', 'export const n = --/[/*]/.lastIndex;', 'export default /[/*]/;']) {
      const chyby = index(replace(INDEX, 'export default', `${trik}\nvoid env.ZVEREJNENE.put("k", "x"); /* */\nexport default`));
      assert.ok(chyby.some((e) => /len ako env\.ZVEREJNENE\.get/.test(e)), `${trik}: ${JSON.stringify(chyby)}`);
    }
    // Rozvinuté meno nájde pravidlo väzby, ponechané escape pravidlo escape. / Both the unescaped name and the escape.
    const chyby = index(replace(INDEX, 'env.ZVEREJNENE.get(kluc)', 'env.ZVEREJNEN\\u0045.put(kluc, "x")'));
    assert.ok(chyby.some((e) => /len ako env\.ZVEREJNENE\.get/.test(e)) && chyby.some((e) => /escape/.test(e)), JSON.stringify(chyby));
  });

  it('vo verejna/src ani laboratórium, dynamický import, globalThis[…] či escape (S2, L-I3)', () => {
    for (const [text, sprava] of [
      ["import { spustiProstredie } from '@prometeum/laboratorium';", /import laboratória/],
      ["import x from '../../laboratorium/worker/vstup.mjs';", /import laboratória/],
      ["export const m = import('cloudflare' + ':workers');", /dynamický import/],
      ["export const m = await import ('./handler.ts');", /dynamický import/],
      ["export const m = require('x');", /dynamický import/],
      ["export const g = globalThis['ca' + 'ches'];", /globalThis\[/],
      ['export const g = globalThis?.["x"];', /globalThis\[/],
      ["import * as w from 'cloudflare\\x3aworkers';", /escape/],
      ["import * as w from 'cloud\\u0066lare:workers';", /escape/],
      ['export const \\u0065nv = 1;', /escape/],
      ["export const s = 'cloud\\\nflare:workers';", /escape/],
      ['export const a = "x;\nexport const b = 1;', /kód sa nedá rozložiť – neukončený reťazec/],
    ]) {
      const chyby = iny(text);
      assert.ok(chyby.some((e) => sprava.test(e)), `${text}: ${JSON.stringify(chyby)}`);
    }
    // Statické importy jadra a vlastných modulov ostávajú v poriadku. / Static imports stay fine.
    assert.deepEqual(iny("import { parseManifest } from '@prometeum/jadro';\nimport { secure } from './headers.ts';\nexport const x = 'import(';"), [
      'packages/verejna/src/handler.ts: dynamický import() či require() – len statické importy (ADR-0016, bod 8)',
    ]);
  });

  it('check-policy.mjs nad dočasným repozitárom so zápisom do R2 zlyhá', { timeout: 120_000 }, async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'prometeum-r2-'));
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
    const git = (...args) => execFileSync('git', args, { cwd: tmp, env, encoding: 'utf8' });
    const run = () => spawnSync(process.execPath, [join(tmp, 'scripts', 'check-policy.mjs')], { cwd: tmp, env, encoding: 'utf8' });
    try {
      const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, env, encoding: 'utf8' }).split('\0').filter(Boolean);
      for (const f of tracked) {
        await mkdir(dirname(join(tmp, f)), { recursive: true });
        await copyFile(join(root, f), join(tmp, f));
      }
      await writeFile(join(tmp, VEREJNA_VSTUP), replace(INDEX, 'env.ZVEREJNENE.get(kluc)', 'env.ZVEREJNENE.put(kluc, "podvrh")'));
      git('init', '-q');
      git('add', '-A');
      // Jeden beh (audit S9): všetky chyby patria podvrhnutému súboru, teda zvyšok kópie prejde a zlyhanie spôsobil podvrh.
      // One run: every error names the planted file, so the rest of the copy passes and only the write failed.
      const bad = run();
      assert.equal(bad.status, 1, bad.stdout);
      const chyby = bad.stderr.split('\n').filter((riadok) => riadok.startsWith('- '));
      assert.ok(chyby.length > 0, bad.stderr);
      assert.ok(chyby.every((riadok) => riadok.startsWith(`- ${VEREJNA_VSTUP}: `)), bad.stderr);
      assert.ok(chyby.some((riadok) => riadok.includes('väzba ZVEREJNENE len ako env.ZVEREJNENE.get')), bad.stderr);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
