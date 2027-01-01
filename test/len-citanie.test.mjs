// T34 (ADR-0016, bod 8; P0-3): verejný Worker R2 nemá a číta len cez čítač – každé pravidlo scripts/len-citanie.mjs má prípad
// „prejde“ aj „zlyhá“, dnešný kód prejde a check-policy.mjs nad dočasným repozitárom s podvrhnutým zápisom do R2 zlyhá.
// T34: the public Worker only reads R2; every rule passes and fails, today's code passes, the wiring fails on a write.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { CITAC_VSTUP, VEREJNA_KES, VEREJNA_VSTUP, bezKomentarov, checkCitac, checkLenCitanie, checkMenoKese } from '../scripts/len-citanie.mjs';
import { checkWrangler, parseJsonc } from '../scripts/retazec.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const INDEX = await readFile(join(root, VEREJNA_VSTUP), 'utf8');
const BALIK = JSON.parse(await readFile(join(root, 'packages/verejna/package.json'), 'utf8'));
const PODAVANIE = await readFile(join(root, VEREJNA_KES), 'utf8');
const VEREJNA_WRANGLER = await readFile(join(root, 'packages/verejna/wrangler.jsonc'), 'utf8');
const replace = (text, from, to) => {
  assert.ok(text.includes(from), `vzor „${from}“ v texte chýba`);
  return text.replace(from, to);
};
const index = (text) => checkLenCitanie([{ path: VEREJNA_VSTUP, text }], BALIK);
const iny = (text) => checkLenCitanie([{ path: 'packages/verejna/src/handler.ts', text }], BALIK);
const podavanie = (text) => checkLenCitanie([{ path: VEREJNA_KES, text }], BALIK);

describe('verejný Worker číta len cez čítač / the public Worker reads through the reader (T34)', () => {
  it('dnešný kód prejde / today\'s code passes', async () => {
    const files = execFileSync('git', ['ls-files', 'packages/verejna/src'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
    const subory = await Promise.all(files.map(async (path) => ({ path, text: await readFile(join(root, path), 'utf8') })));
    assert.ok(subory.some((s) => s.path === VEREJNA_VSTUP));
    assert.deepEqual(checkLenCitanie(subory, BALIK), []);
    assert.match(INDEX, /env\.CITAC\.get\(kluc\)/);
  });

  it('služba len ako env.CITAC.get(…) vo vstupnom bode', () => {
    const wrapper = 'env.CITAC.get(kluc)';
    for (const [podvrh, sprava] of [
      ['env.CITAC.put(kluc, "x")', /len ako env\.CITAC\.get/],
      ['env.CITAC.delete(kluc)', /delete\(\) – zápis a mazanie len/],
      ['env.CITAC.list()', /list\(\)/],
      ['env.CITAC.createMultipartUpload(kluc)', /viacdielne nahrávanie/],
      ['env["CITAC"].get(kluc)', /env len ako/],
      ['Object.values(env)[0].get(kluc)', /env len ako/],
      ['(({ CITAC }) => CITAC.get(kluc))(env)', /len ako env\.CITAC\.get/],
    ]) {
      const errors = index(replace(INDEX, wrapper, podvrh));
      assert.ok(errors.some((e) => sprava.test(e)), `${podvrh}: ${JSON.stringify(errors)}`);
    }
    assert.ok(index(replace(INDEX, 'assets: env.ASSETS,', 'assets: env.ASSETS, env,')).some((e) => /env len ako/.test(e)));
    for (const podvrh of ['k.put?.(1)', 'k["put"](1)', 'k . delete(1)', "k['delete']"]) {
      assert.ok(index(`${INDEX}\nconst k = new Map(); ${podvrh};`).some((e) => /(put|delete)(\(\) – zápis a mazanie|“\] – metóda R2)/.test(e)), podvrh);
    }
    assert.ok(iny('export const f = (b) => b.list?.();').some((e) => /list\(\)/.test(e)));
    assert.ok(iny('export const f = (b) => b["list"]();').some((e) => /list\(\)/.test(e)));
  });

  // Návrat väzby R2 do verejnej časti – v kóde aj v konfigurácii. / Bringing R2 back fails in the code and the config.
  it('verejná časť nemá R2: väzba, typ ani r2_buckets sa nevrátia', () => {
    for (const text of [
      replace(INDEX, 'env.CITAC.get(kluc)', 'env.ZVEREJNENE.get(kluc)'), replace(INDEX, "Omit<Env, 'CITAC'> {", "Omit<Env, 'CITAC'> {\n  readonly ULOZISKO: R2Bucket;"),
    ]) assert.ok(index(text).some((e) => /index\.ts: verejná časť nemá väzbu R2/.test(e)), JSON.stringify(index(text)));
    assert.ok(iny('export const x = (e) => e.ZVEREJNENE;').some((e) => /verejná časť nemá väzbu R2/.test(e)));
    const cfg = parseJsonc(VEREJNA_WRANGLER);
    assert.equal(cfg.r2_buckets, undefined);
    cfg.r2_buckets = [{ binding: 'ZVEREJNENE', bucket_name: 'prometeum-tlac', jurisdiction: 'eu' }];
    assert.ok(checkWrangler(JSON.stringify(cfg), 'packages/verejna/wrangler.jsonc').some((e) => /väzbu R2 smie mať len čítač packages\/citac/.test(e)));
  });

  it('mimo vstupného bodu ani väzba, ani env, ani list, viacdielne nahrávanie či tlač', () => {
    for (const [text, sprava] of [
      ['export const x = (e) => e.CITAC;', /len ako env\.CITAC\.get/],
      ['export function f(env) { return env; }', /env len ako/],
      ['export const f = (b) => b.list({ prefix: "" });', /list\(\)/],
      ['export const f = (b) => b.resumeMultipartUpload("k", "u");', /viacdielne nahrávanie/],
      ['import { tlacPortal } from "@prometeum/tlac";', /@prometeum\/tlac/],
    ]) {
      assert.ok(iny(text).some((e) => sprava.test(e)), text);
    }
    assert.deepEqual(iny('// env.CITAC.put(k) v komentári\n/* CITAC.list() */ export const a = 1;'), []);
    assert.deepEqual(checkLenCitanie([{ path: 'packages/jadro/src/x.ts', text: 'env.ZVEREJNENE.put()' }], BALIK), []);
  });

  // K3-N9: put a delete vo všetkých súboroch; Cache API a pamäť izolátu len v podavanie.ts. / Only where they are today.
  it('put a delete len v podavanie.ts nad Cache API a pamäťou izolátu', () => {
    assert.match(PODAVANIE, /kes\.put\(kluc, odpoved\)/);
    assert.deepEqual(podavanie(PODAVANIE), []);
    assert.deepEqual(podavanie('export interface K { put(kluc: string): void; delete(kluc: string): void }\nexport const f = (kes, manifesty) => { kes?.put("k", 1); kes.delete("k"); manifesty.delete("k"); };'), []);
    for (const text of [
      'export const f = (kes) => { kes.put("k", new Response("x")); };', 'export const f = (m) => m.delete("k");',
      'export const f = ({ put }) => put("k");', 'export const f = (o) => { delete o.x; };', 'export const f = (v) => v["pu" + "t"]("k", "x");',
    ]) {
      assert.ok(iny(text).some((e) => /handler\.ts: (?:(?:put|delete)\(\) – zápis|\[„put“\] – metóda R2)/.test(e)), text);
    }
    // Ani v podavanie.ts nie na inom objekte, cez zátvorky či prezývku metódy. / Not on anything else there either.
    for (const text of [
      'export const f = (zverejnene) => zverejnene.put("k", "x");', 'export const f = (zdroje) => zdroje.zverejnene.delete("k");',
      'export const f = (manifesty) => manifesty.put("k", "x");', 'export const f = (kes) => kes["put"]("k", "x");',
      'export const f = (kes) => { const p = kes.put; p("k"); };', 'export const f = (kes) => kes[("de" + "le") + "te"]("k");', 'export const f = () => najdi().put("k");',
    ]) {
      assert.ok(podavanie(text).some((e) => /podavanie\.ts: (?:(?:put|delete)\(\) – zápis|\[„(?:put|delete)“\] – metóda R2)/.test(e)), text);
    }
  });

  // Tri zápisy zo správy revízie (K3-N9 a, b, c), ktoré doteraz prešli. / The three writes that used to pass.
  it('obchádzky K3-N9: opätovný vývoz, iné meno parametra, import mimo src/', () => {
    const vyvoz = replace(INDEX, 'export default vytvorWorker(registerData);', "export { default } from './zly.ts';");
    assert.ok(index(vyvoz).some((e) => /vývoz zo vstupného bodu len vytvorWorker/.test(e)));
    const zly = 'export default { async fetch(request, prostredie) { const [v] = Object.values(prostredie); await v.put("k", "x"); return new Response(""); } };';
    assert.ok(checkLenCitanie([{ path: 'packages/verejna/src/zly.ts', text: zly }], BALIK).some((e) => /zly\.ts: put\(\) – zápis/.test(e)));
    const parameter = replace(INDEX, 'fetch(request, env, ctx)', 'fetch(request, prostredie, ctx)');
    assert.ok(index(parameter).some((e) => /len ako fetch\(request, env, ctx\)/.test(e)));
    assert.ok(index(replace(INDEX, 'fetch(request, env, ctx)', 'fetch(...vsetko)')).some((e) => /len ako fetch/.test(e)));
    const mimo = replace(INDEX, "from './podavanie.ts'", "from '../ine/podavanie.ts'");
    assert.ok(index(mimo).some((e) => /import „\.\.\/ine\/podavanie\.ts“ – len moduly zo src\//.test(e)));
  });

  it('vývoz a obsluhy vstupného bodu', () => {
    for (const pridane of [
      "export * from './handler.ts';", "export { handle } from './handler.ts';", 'export const ine = 1;', 'export class Ine {}', 'export { registerData };',
      "export { registerData as 'ine' };",
    ]) {
      assert.ok(index(`${INDEX}\n${pridane}\n`).some((e) => /vývoz zo vstupného bodu/.test(e)), pridane);
    }
    assert.ok(index(replace(INDEX, 'vytvorWorker(registerData);', 'vytvorWorker(registerData) as unknown;')).some((e) => /vývoz zo vstupného bodu/.test(e)));
    for (const obsluha of ['scheduled', 'queue', 'email', 'tail', 'trace']) {
      assert.ok(index(replace(INDEX, '  return {\n    fetch(', `  return {\n    ${obsluha}(a, b) {},\n    fetch(`)).some((e) => e.includes(`obsluha ${obsluha}`)), obsluha);
    }
    assert.ok(iny('export function f() { return Reflect.get(arguments[1], "x"); }').some((e) => /arguments/.test(e)));
  });

  it('importy len zo src/, register.json a balíky @prometeum', () => {
    assert.deepEqual(iny("import { a } from './headers.ts';\nimport type { B } from '@prometeum/jadro';\nimport c from './x/../pages.ts';\nexport { d } from '@prometeum/dizajn';\nexport const e = Array.from('abc');"), []);
    for (const ciel of [
      '../ine/zly.ts', '../test/support/tlac.ts', './../../jadro/src/index.ts', '../../../portaly/register.json', 'node:fs', 'hono', '@aws-sdk/client-s3',
      '@prometeum/jadro/src/x.ts', '/etc/x.ts', 'https://evil.example/x.ts', './data.json', './../src/../ine.ts',
    ]) {
      assert.ok(iny(`import x from '${ciel}';`).some((e) => e.includes(`import „${ciel}“`)), ciel);
      assert.ok(iny(`export * from "${ciel}";`).some((e) => e.includes(`import „${ciel}“`)), `export ${ciel}`);
      assert.ok(iny(`import '${ciel}';`).some((e) => e.includes(`import „${ciel}“`)), `import bez mena ${ciel}`);
    }
    assert.ok(index(replace(INDEX, '../../../portaly/register.json', '../../../ukazky/kniznica/web.json')).some((e) => /len moduly zo src\//.test(e)));
  });

  // K1-N8: telu z cache verí bez nového hashu, preto jej meno nesmie použiť iný balík. / The cache name is private.
  it('meno cache prometeum-tlac-… len vo verejnom Workeri', async () => {
    const files = execFileSync('git', ['ls-files', 'packages'], { cwd: root, encoding: 'utf8' }).split('\n').filter((f) => /\.(?:ts|mjs)$/.test(f));
    const subory = await Promise.all(files.map(async (path) => ({ path, text: await readFile(join(root, path), 'utf8') })));
    assert.deepEqual(checkMenoKese(subory), []);
    const v = (path, text) => checkMenoKese([{ path, text }]);
    for (const text of [
      "caches.open('prometeum-tlac-v1');", "caches.open('prometeum-' + 'tlac-v2');", 'caches.open(`prometeum-tlac-${v}`);', "caches.open('prometeum\\x2dtlac-v1');",
      "import { NAZOV_KESE } from '../../verejna/src/podavanie.ts';", "const nerozlozitelne = 'prometeum-tlac-v1", 'const x = "neuzavrete; NAZOV_KESE',
    ]) {
      assert.ok(v('packages/sprava/src/x.ts', text).some((e) => /^packages\/sprava\/src\/x\.ts: cache „prometeum-tlac-…“/.test(e)), text);
      // Kdekoľvek vo verejna/src – meno sa smie presunúť do vlastného súboru; mimo src už nie. / Anywhere in its src.
      for (const cesta of [VEREJNA_KES, 'packages/verejna/src/nazov-kese.ts']) assert.deepEqual(v(cesta, text), [], `${cesta}: ${text}`);
      assert.equal(v('packages/verejna/ine/x.ts', text).length, 1, `mimo src: ${text}`);
    }
    assert.ok(v('packages/laboratorium/worker/vstup.mjs', "caches.open('prometeum-tlac-v1');").length === 1);
    // Komentár, meno bucketu a testy v poriadku. / Comments, the bucket name and tests are fine.
    assert.deepEqual(v('packages/tlac/src/x.ts', "// prometeum-tlac-v1\nexport const bucket = 'prometeum-tlac';"), []);
    assert.deepEqual(v('packages/tlac/test/x.ts', "mkdtemp('prometeum-tlac-');"), []);
  });

  it('súbor sám hovorí, že nie je bezpečnostná hranica / the header says so', async () => {
    assert.match((await readFile(join(root, 'scripts/len-citanie.mjs'), 'utf8')).split('\n')[0], /NIE JE TO BEZPEČNOSTNÁ HRANICA/);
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
    const vRetazcoch = index(replace(INDEX, 'export default', 'const a = "/*"; void env.CITAC.put(kluc, "x"); const b = "*/";\nexport default'));
    assert.ok(vRetazcoch.some((e) => /put\(\) – zápis a mazanie/.test(e)), JSON.stringify(vRetazcoch));
    const globalne = iny("import * as w from 'cloudflare:workers';\nexport const f = (k) => w['e' + 'nv']['CIT' + 'AC']['pu' + 't'](k, 'x');");
    assert.ok(globalne.some((e) => /modul cloudflare:/.test(e)), JSON.stringify(globalne));
  });

  // Obchádzky 2. kola (R2-N1): regex po ++/-- či default s „/*“ v triede by lexer bral ako komentár a skryl zápis.
  it('obchádzky R2-N1: ++/[/*]/, --, default a escape v mene neskryjú zápis do R2', () => {
    for (const trik of ['export const n = ++/[/*]/.lastIndex;', 'export const n = --/[/*]/.lastIndex;', 'export default /[/*]/;']) {
      const chyby = index(replace(INDEX, 'export default', `${trik}\nvoid env.CITAC.put("k", "x"); /* */\nexport default`));
      assert.ok(chyby.some((e) => /len ako env\.CITAC\.get/.test(e)), `${trik}: ${JSON.stringify(chyby)}`);
    }
    // Rozvinuté meno nájde pravidlo väzby, ponechané escape pravidlo escape. / Both the unescaped name and the escape.
    const chyby = index(replace(INDEX, 'env.CITAC.get(kluc)', 'env.CITA\\u0043.put(kluc, "x")'));
    assert.ok(chyby.some((e) => /len ako env\.CITAC\.get/.test(e)) && chyby.some((e) => /escape/.test(e)), JSON.stringify(chyby));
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
      await writeFile(join(tmp, VEREJNA_VSTUP), replace(INDEX, 'env.CITAC.get(kluc)', 'env.CITAC.put(kluc, "podvrh")'));
      git('init', '-q');
      git('add', '-A');
      // Jeden beh (audit S9): všetky chyby patria podvrhnutému súboru, teda zvyšok kópie prejde a zlyhanie spôsobil podvrh.
      // One run: every error names the planted file, so the rest of the copy passes and only the write failed.
      const bad = run();
      assert.equal(bad.status, 1, bad.stdout);
      const chyby = bad.stderr.split('\n').filter((riadok) => riadok.startsWith('- '));
      assert.ok(chyby.length > 0, bad.stderr);
      assert.ok(chyby.every((riadok) => riadok.startsWith(`- ${VEREJNA_VSTUP}: `)), bad.stderr);
      assert.ok(chyby.some((riadok) => riadok.includes('služba CITAC len ako env.CITAC.get')), bad.stderr);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});

describe('čítač R2 / the R2 reader (ADR-0016, bod 8)', async () => {
  const CITAC = await readFile(join(root, CITAC_VSTUP), 'utf8');
  const VOLANIE = 'this.env.ZVEREJNENE.get(kluc)';
  const citac = (text) => checkCitac([{ path: CITAC_VSTUP, text }]);

  it('dnešný kód prejde a je to jediný súbor', () => {
    assert.deepEqual(citac(CITAC), []);
    const files = execFileSync('git', ['ls-files', 'packages/citac/src'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
    assert.deepEqual(files, [CITAC_VSTUP]);
    assert.match(checkCitac([{ path: 'packages/citac/src/iny.ts', text: 'export const a = 1;' }]).join(), /čítač má jediný súbor/);
    assert.deepEqual(checkCitac([{ path: 'packages/tlac/src/x.ts', text: 'env.ZVEREJNENE.put()' }]), []);
  });

  it('väzba len raz a len ako this.env.ZVEREJNENE.get(kluc)', () => {
    for (const [podvrh, sprava] of [
      ['this.env.ZVEREJNENE.put(kluc, "x")', /„put“ – čítač z R2 len číta/],
      ['this.env.ZVEREJNENE.delete(kluc)', /„delete“ – čítač/],
      ['this.env.ZVEREJNENE.list()', /„list“ – čítač/],
      ['this.env.ZVEREJNENE.head(kluc)', /„head“ – čítač/],
      ['this.env.ZVEREJNENE["pu" + "t"](kluc, "x")', /„put“ – čítač/],
      ['this.env["ZVEREJNENE"].get(kluc)', /väzba len ako this\.env/],
      ['this.env.ZVEREJNENE.get(`x/${kluc}`)', /väzba len ako this\.env/],
      ['this.env.ZVEREJNENE.get("_platforma/register.json")', /väzba len ako this\.env/],
      ['(({ ZVEREJNENE }) => ZVEREJNENE.get(kluc))(this.env)', /väzba len ako this\.env/],
      ['Object.values(this)[1].ZVEREJNENE.get(kluc)', /väzba len ako this\.env/],
      ['super.env.ZVEREJNENE.get(kluc)', /super – väzba len cez this\.env/],
      ['this.\\u0065nv.ZVEREJNENE.get(kluc)', /escape/],
      ['null', /presne raz, nie 0×/],
      [`${VOLANIE} ?? await ${VOLANIE}`, /presne raz, nie 2×/],
    ]) {
      const chyby = citac(replace(CITAC, VOLANIE, podvrh));
      assert.ok(chyby.some((e) => sprava.test(e)), `${podvrh}: ${JSON.stringify(chyby)}`);
    }
  });

  it('navonok len fetch a get, nič za triedou, importy len dva', () => {
    const metoda = (text) => citac(replace(CITAC, '  override fetch(): Response {', `  ${text}\n  override fetch(): Response {`));
    for (const podvrh of ['zapis(k: string): void {}', 'async kluce() { return []; }', 'get bucket() { return 1; }', "'zapis'() {}", "['za' + 'pis']() {}", 'static nic() {}', '#tajna() {}', 'x = () => 1;', 'constructor(a: never, b: never) { super(a, b); }']) {
      assert.ok(metoda(podvrh).some((e) => /metóda „.*“ – čítač má len fetch a get/.test(e)), `${podvrh}: ${JSON.stringify(metoda(podvrh))}`);
    }
    // Strážca N3: takto pridaná metóda sa cez väzbu služby dala zavolať. / Such a method really was callable.
    for (const podvrh of [
      "static { Object.assign(Citac.prototype, { ine: () => 'x' }); }", 'static ine = 1;', '@dekorator', "x = Object.assign(Citac['proto' + 'type'], {});",
      'accessor ine = f;', "accessor ['i' + 'ne'] = f;", 'x = Object.defineProperty(Citac, k, v);', 'x = Object.setPrototypeOf(Citac, k);',
    ]) {
      assert.ok(metoda(podvrh).some((e) => /metódy čítača len v tele triedy/.test(e)), `${podvrh}: ${JSON.stringify(metoda(podvrh))}`);
    }
    for (const dekorator of ['@dekorator', "@(Reflect.get(x, 'y'))"]) {
      assert.ok(citac(replace(CITAC, 'export default class Citac', `${dekorator}\nexport default class Citac`)).some((e) => /„@“ – metódy čítača/.test(e)), dekorator);
    }
    // Strážca B1, pokusy 1, 2 a 4: pomocný kód pred triedou jej pridal volateľnú metódu. / Helpers before the class did, too.
    const TRIEDA = 'export default class Citac extends WorkerEntrypoint<Env> {';
    for (const [pred, clen] of [
      ["const f = (): string => 'x';", 'accessor ine = f;'],
      ["Object.assign((WorkerEntrypoint as any)['protot'.concat('ype')], Object.fromEntries([['ine', () => 'x']]));", ''],
      ["const f = (_: unknown): any => (Object.assign((Citac as any)[Reflect.ownKeys(Citac).at(-1)!], Object.fromEntries([['ine', () => 'x']])), 1);", 'x = f``;'],
    ]) {
      const chyby = citac(replace(CITAC, TRIEDA, `${pred}\n${TRIEDA}\n  ${clen}\n`));
      assert.ok(chyby.some((e) => /mimo triedy len importy/.test(e)), `${pred}: ${JSON.stringify(chyby)}`);
    }
    for (const podvrh of ['Object.assign(Citac.prototype, {});', 'export const ine = 1;', "export * from '@prometeum/jadro';", 'export class Iny extends WorkerEntrypoint<Env> {}']) {
      assert.ok(citac(`${CITAC}\n${podvrh}\n`).some((e) => /za triedou už nič/.test(e)), podvrh);
    }
    assert.ok(citac(replace(CITAC, 'export default class Citac', 'export default class Iny')).some((e) => /vývoz len export default class Citac/.test(e)));
    for (const [podvrh, sprava] of [
      ["import { env } from 'cloudflare:workers';", /z cloudflare:workers len WorkerEntrypoint/],
      ["import * as w from 'cloudflare:workers';", /z cloudflare:workers len WorkerEntrypoint/],
      ["import { WorkerEntrypoint, env } from 'cloudflare:workers';", /z cloudflare:workers len WorkerEntrypoint/],
      ["import { tlacPortal } from '@prometeum/tlac';", /import „@prometeum\/tlac“ – len/],
      ["import './iny.ts';", /import „\.\/iny\.ts“ – len/],
      ["const w = await import('cloudflare:workers');", /z cloudflare:workers len WorkerEntrypoint/],
      ['const g = globalThis;', /globalThis – väzba/],
      ['const nedokoncene = "x;', /kód sa nedá rozložiť/],
    ]) {
      assert.ok(citac(`${podvrh}\n${CITAC}`).some((e) => sprava.test(e)), podvrh);
    }
  });
});
