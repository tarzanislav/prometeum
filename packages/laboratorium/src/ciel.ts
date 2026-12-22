// Lokálny cieľ Laboratória (ADR-0020, bod 5): skutočný verejný Worker s produkčnou konfiguráciou
// (packages/verejna/wrangler.jsonc – väzby, assets, run_worker_first, Cache API) vo workerd cez createTestHarness,
// so vstupom worker/vstup.mjs (testovací register, obal čítača s počítadlom a poruchami), a za ním skutočný čítač
// packages/citac so svojou produkčnou konfiguráciou – jediný s väzbou R2. R2 (Miniflare) naplní tlač
// ukážky ukazky/kniznica a testovacieho portálu galeria – v pamäti, bez dočasných súborov – plus kópie pre izolované
// scenáre a zámerne pokazené manifesty (T22). workerd spúšťa a overuje len poistka (spustiWorkerd, zostavWorkera);
// všetka sieť ide cez ňu. Bez siete von, bez tokenov.
// The local target: the real public Worker and the real R2 reader in workerd with their production configs, R2 filled
// by the printer in memory.
import { createHash } from 'node:crypto';
import { readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { LIMITY_TLACE, oknoTlace, parseRegistry } from '@prometeum/jadro';
import type { PortalRegistry } from '@prometeum/jadro';
import { tlacPortal } from '@prometeum/tlac';
import type { MoznostiTlace, VstupTlace } from '@prometeum/tlac';
import { nacitajVstup } from '../../tlac/scripts/tlac.ts';
import { dnesUkazky } from '../../tlac/test/support/dnes.ts';
import { OBRAZKY, vstup as testovaciVstup, vstupneSubory } from '../../tlac/test/support/portal.ts';
import { RIADENIE, posli, spustiWorkerd, zostavWorkera } from './poistka.ts';
import type { Ciel, KonfiguraciaWorkerd, Odpoved, Poziadavka } from './poistka.ts';
import { cpuProcesuMs, potomkovia } from './meranie.ts';

export const DOMENA = 'prometeum.app';
export { RIADENIE };
const HLAVICKA_RIADENIA = 'X-Laboratorium-Riadenie';
const VYTLACENE = '2026-12-04T00:00:00Z';

const BALIK = fileURLToPath(new URL('../', import.meta.url));
const KOREN = fileURLToPath(new URL('../../../', import.meta.url));

/** Čo laboratórium o vytlačenom portáli vie (z manifestu) – očakávané telá ako SHA-256. / Expected content. */
export interface PortalLabu {
  readonly slug: string;
  readonly hostitel: string;
  readonly jazyky: readonly string[];
  /** cesty stránok (HTML) / page paths */
  readonly stranky: readonly string[];
  /** cesty objektov /o/… (CSS témy, obrázky) / object paths */
  readonly objekty: readonly string[];
  /** cesta → SHA-256 tela (= hash v manifeste) / path → body SHA-256 */
  readonly hash: ReadonlyMap<string, string>;
  /** jazyk → SHA-256 tela 404 portálu / language → 404 body SHA-256 */
  readonly nenajdene: ReadonlyMap<string, string>;
  /** deň → stránky s variantom dňa (manifest v2) / day → pages with a day variant */
  readonly dni: ReadonlyMap<string, readonly string[]>;
  /** kľúče R2 variantov dňa / R2 keys of day variants */
  readonly klucDni: ReadonlySet<string>;
  /** cesta → kľúč R2 / path → R2 key */
  readonly kluce: ReadonlyMap<string, string>;
  /** text manifestu v R2 / the manifest text in R2 */
  readonly manifest: string;
}

export interface Nastavenie {
  readonly vypadokR2: boolean;
  readonly oneskorenieR2Ms: number;
  readonly vypadokAssets: boolean;
}

export interface StavR2 {
  readonly get: number;
  readonly manifest: number;
  readonly objekty: number;
  readonly chyby: number;
  readonly kluce: Readonly<Record<string, number>>;
}

export interface Prostredie {
  readonly ciel: Ciel;
  readonly portaly: ReadonlyMap<string, PortalLabu>;
  /** PID procesov workerd / workerd PIDs */
  readonly pids: readonly number[];
  /** PID procesu workerd s naším izolátom (null mimo Linuxu) / the workerd process running our isolate */
  readonly pidWorkera: number | null;
  /** hlavička riadiaceho hostiteľa (aj pre prázdnu požiadavku T00) / the control header */
  readonly riadiaceHlavicky: Readonly<Record<string, string>>;
  nastav(nastavenie: Partial<Nastavenie>): Promise<void>;
  stav(): Promise<StavR2>;
  /** zapíše objekt do lokálneho R2 (nová tlač v scenári) / writes into the local R2 */
  zapisDoR2(kluc: string, bajty: Uint8Array): Promise<void>;
  zatvor(): Promise<void>;
}

interface R2Zapis {
  put(kluc: string, hodnota: Uint8Array): Promise<unknown>;
}

const sha256 = (bajty: Uint8Array): string => createHash('sha256').update(bajty).digest('hex');
const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

/** Produkčná konfigurácia Workera, prečítaná čítačom politiky (ADR-0018). / A Worker's production config. */
async function produkcnaKonfiguracia(balik: 'verejna' | 'citac'): Promise<Record<string, unknown>> {
  const { parseJsonc } = (await import(String(new URL('../../../scripts/retazec.mjs', import.meta.url)))) as { parseJsonc(text: string): unknown };
  const { $schema: _schema, ...konfiguracia } = parseJsonc(await readFile(join(KOREN, `packages/${balik}/wrangler.jsonc`), 'utf8')) as Record<string, unknown>;
  return konfiguracia;
}

/**
 * Konfigurácia workerd pre poistku: produkčná konfigurácia verejného Workera s iným vstupom (main) a produkčný čítač R2.
 * Koreň je priečinok laboratória (rovnaká hĺbka ako verejna – relatívne cesty konfigurácie platia bez zmeny).
 * Config for the guard: the public Worker with another entry point, and the production reader behind it.
 */
export async function konfiguraciaWorkerd(main: string): Promise<KonfiguraciaWorkerd> {
  return {
    koren: BALIK,
    konfiguracia: { ...(await produkcnaKonfiguracia('verejna')), main },
    sluzba: { ...(await produkcnaKonfiguracia('citac')), main: '../citac/src/index.ts' },
  };
}

/** Register laboratória (worker/register.json). / The Laboratory registry. */
export async function registerLaboratoria(): Promise<PortalRegistry> {
  const vysledok = parseRegistry(JSON.parse(await readFile(join(BALIK, 'worker/register.json'), 'utf8')));
  if (!vysledok.ok) throw new Error('worker/register.json je neplatný');
  return vysledok.registry;
}

/** Vytlačí portál v pamäti skutočnou tlačou (predvolený renderer, CSS tém, ASSETS). / Prints a portal in memory. */
export async function vytlac(vstup: VstupTlace, register: PortalRegistry, vytlacene = VYTLACENE): Promise<ReadonlyMap<string, Uint8Array>> {
  const znameAssets = (await readdir(join(KOREN, 'site/assets'))).map((meno) => `/assets/${meno}`);
  const moznosti: MoznostiTlace = { register, domena: DOMENA, vytlacene, znameAssets };
  const vysledok = await tlacPortal(vstup, moznosti);
  if (!vysledok.ok) throw new Error(`tlač zlyhala: ${vysledok.chyby.map((chyba) => `${chyba.subor} ${chyba.path} ${chyba.code}`).join('; ')}`);
  return vysledok.objekty;
}

type Polozky = Record<string, { hash: string; typ: string; velkost: number }>;

export interface Manifest {
  schema?: number;
  portal: string;
  vytlacene?: string;
  jazyky: string[];
  subory: Polozky;
  nenajdene: Polozky;
  dni?: Record<string, Polozky>;
}

/** Popis portálu z textu manifestu. / Describes a portal from its manifest text. */
export function popisPortalu(slug: string, text: string): PortalLabu {
  const manifest = JSON.parse(text) as Manifest;
  const hash = new Map<string, string>();
  const kluce = new Map<string, string>();
  for (const [cesta, polozka] of Object.entries(manifest.subory)) {
    hash.set(cesta, polozka.hash);
    kluce.set(cesta, `${slug}/o/${polozka.hash}.${polozka.typ}`);
  }
  const cesty = [...hash.keys()];
  const dni = Object.entries(manifest.dni ?? {});
  return {
    slug,
    hostitel: `${slug}.${DOMENA}`,
    jazyky: manifest.jazyky,
    stranky: cesty.filter((cesta) => cesta.endsWith('/')),
    objekty: cesty.filter((cesta) => cesta.startsWith('/o/')),
    hash,
    nenajdene: new Map(Object.entries(manifest.nenajdene).map(([jazyk, polozka]) => [jazyk, polozka.hash])),
    dni: new Map(dni.map(([den, varianty]) => [den, Object.keys(varianty)])),
    klucDni: new Set(dni.flatMap(([, varianty]) => Object.values(varianty).map((polozka) => `${slug}/o/${polozka.hash}.${polozka.typ}`))),
    kluce,
    manifest: text,
  };
}

const MANIFEST = (slug: string): string => `${slug}/manifest.json`;

/** Cesta stránky dĺžky `dlzka` (≥ 14, ≤ 196): `/hranica-NNNN-xxx…/xxx…/` – ≤ 3 úrovne po ≤ 64 znakov. / A padded page path. */
function cestaNaHranici(index: number, dlzka: number): string {
  const segmenty = [`hranica-${String(index).padStart(4, '0')}`];
  let zvysok = dlzka - 14;
  while (zvysok > 0) {
    const posledny = segmenty.length - 1;
    const volne = 64 - (segmenty[posledny] as string).length;
    if (volne > 0) {
      const pridat = Math.min(volne, zvysok);
      segmenty[posledny] = `${segmenty[posledny] as string}${'x'.repeat(pridat)}`;
      zvysok -= pridat;
    } else if (segmenty.length < LIMITY_TLACE.urovne && zvysok >= 2) {
      segmenty.push('x');
      zvysok -= 2;
    } else break;
  }
  return `/${segmenty.join('/')}/`;
}

/**
 * T01b (Strážca L-I4, S1): doplní manifest stránkami (kópie úvodnej stránky) na presne `cesty` ciest a dĺžky cesty
 * rozloží tak, aby celý JSON mal čo najbližšie k `bajty`, no nikdy viac – manifest na hranici limitov tlače.
 * Pads a manifest to exactly `cesty` paths and as close to `bajty` bytes as possible (never more).
 */
export function doplnNaLimity(manifest: Manifest, cesty: number = LIMITY_TLACE.cesty, bajty: number = LIMITY_TLACE.manifest): void {
  const vzor = manifest.subory['/'];
  const chyba = cesty - Object.keys(manifest.subory).length;
  if (!vzor || chyba < 1) throw new Error('manifest sa nedá doplniť na limity');
  for (let i = 0; i < chyba; i += 1) manifest.subory[cestaNaHranici(i, 14)] = vzor;
  const navyse = bajty - JSON.stringify(manifest).length;
  if (navyse < 0) throw new Error('manifest je už nad limitom');
  for (let i = 0; i < chyba; i += 1) delete manifest.subory[cestaNaHranici(i, 14)];
  for (let i = 0; i < chyba; i += 1) manifest.subory[cestaNaHranici(i, 14 + Math.floor(navyse / chyba) + (i < navyse % chyba ? 1 : 0))] = vzor;
}

/**
 * T01b pre manifest v2 (ADR-0019, bod 9): `cesty` stránok s krátkymi cestami a zvyšok do `bajty` vo variantoch dní okna –
 * najviac položiek, aké sa do manifestu zmestia. / A v2 manifest with as many entries as the limits allow.
 */
export function doplnDniNaLimity(manifest: Manifest, cesty: number = LIMITY_TLACE.cesty, bajty: number = LIMITY_TLACE.manifest): void {
  const vzor = manifest.subory['/'];
  if (!vzor) throw new Error('manifest sa nedá doplniť na limity');
  for (let i = Object.keys(manifest.subory).length; i < cesty; i += 1) manifest.subory[cestaNaHranici(i, 14)] = vzor;
  manifest.schema = 2;
  const dni: Record<string, Polozky> = Object.fromEntries(oknoTlace(manifest.vytlacene ?? '').map((den) => [den, {}]));
  manifest.dni = dni;
  let volne = bajty - JSON.stringify(manifest).length;
  let poloziek = 0;
  for (const cesta of Object.keys(manifest.subory).filter((x) => x.startsWith('/hranica-'))) {
    const dlzka = JSON.stringify({ [cesta]: vzor }).length - 1; // položka s čiarkou, bez zátvoriek / entry and comma
    for (const varianty of Object.values(dni)) {
      if (volne < dlzka || poloziek === LIMITY_TLACE.polozkyDni) return;
      varianty[cesta] = vzor;
      volne -= dlzka;
      poloziek += 1;
    }
  }
}

/** Objekty portálu pod iným slugom (kópia pre izolovaný scenár). / Copies a printed portal under another slug. */
export function kopiaPortalu(objekty: ReadonlyMap<string, Uint8Array>, z: string, na: string, uprav: (manifest: Manifest) => void = () => {}): Map<string, Uint8Array> {
  const vysledok = new Map<string, Uint8Array>();
  for (const [kluc, bajty] of objekty) {
    if (kluc === MANIFEST(z)) continue;
    vysledok.set(`${na}/${kluc.slice(z.length + 1)}`, bajty);
  }
  const manifest = JSON.parse(new TextDecoder().decode(objekty.get(MANIFEST(z)))) as Manifest;
  manifest.portal = na;
  uprav(manifest);
  vysledok.set(MANIFEST(na), utf8(JSON.stringify(manifest)));
  return vysledok;
}

/**
 * Obsah lokálneho R2: kniznica (ukazky/kniznica) a galeria (testovacie dáta tlače), kópie kniznice pre izolované
 * scenáre a pokazené portály pre T22 (fail closed). / The local R2 content, including deliberately broken portals.
 */
export async function obsahR2(register: PortalRegistry): Promise<{ objekty: Map<string, Uint8Array>; manifesty: Map<string, string> }> {
  const kniznica = await vytlac(await nacitajVstup(join(KOREN, 'ukazky/kniznica')), register);
  const galeria = await vytlac(testovaciVstup(vstupneSubory('galeria'), OBRAZKY), register);
  const objekty = new Map<string, Uint8Array>([...kniznica, ...galeria]);
  for (const slug of ['subeh', 'vypadok', 'zaloha']) for (const [kluc, bajty] of kopiaPortalu(kniznica, 'kniznica', slug)) objekty.set(kluc, bajty);
  // T22: nečitateľný JSON, manifest cudzieho portálu, poškodené objekty, nič, priveľký manifest, cesta s „%2e%2e“.
  const platny = kniznica.get(MANIFEST('kniznica')) as Uint8Array;
  objekty.set(MANIFEST('zlyjson'), platny.slice(0, 120));
  for (const [kluc, bajty] of kopiaPortalu(kniznica, 'kniznica', 'cudzi', (manifest) => (manifest.portal = 'kniznica'))) objekty.set(kluc, bajty);
  for (const [kluc, bajty] of kopiaPortalu(kniznica, 'kniznica', 'poskodeny')) {
    if (kluc === MANIFEST('poskodeny')) objekty.set(kluc, bajty);
    else objekty.set(kluc, Uint8Array.from(bajty, (bajt, index) => (index === bajty.length - 1 ? bajt ^ 0xff : bajt)));
  }
  const velky = kopiaPortalu(kniznica, 'kniznica', 'velky').get(MANIFEST('velky')) as Uint8Array;
  objekty.set(MANIFEST('velky'), utf8(`${new TextDecoder().decode(velky)}${' '.repeat(1024 * 1024)}`));
  // T01b: manifest na hranici limitov tlače – 1 000 ciest, takmer 256 KiB (Strážca L-I4, S1). / At the print limits.
  for (const [kluc, bajty] of kopiaPortalu(kniznica, 'kniznica', 'limity', (manifest) => doplnNaLimity(manifest))) objekty.set(kluc, bajty);
  for (const [kluc, bajty] of kopiaPortalu(kniznica, 'kniznica', 'limity-dni', (manifest) => doplnDniNaLimity(manifest))) objekty.set(kluc, bajty);
  // T01c: skutočné varianty dňa ukážky vytlačené teraz, aby manifest mal variant aj pre dnešok hodín Workera (I11).
  // Real day variants printed now, so that the manifest covers the Worker clock's today.
  const teraz = `${new Date().toISOString().slice(0, 19)}Z`;
  const sDnami = await vytlac({ ...(await nacitajVstup(join(KOREN, 'ukazky/kniznica'))), dnes: await dnesUkazky() }, register, teraz);
  for (const [kluc, bajty] of kopiaPortalu(sDnami, 'kniznica', 'varianty')) objekty.set(kluc, bajty);
  // T22: deň mimo okna tlače – neplatí celý manifest. / A day outside the print window invalidates the manifest.
  for (const [kluc, bajty] of kopiaPortalu(sDnami, 'kniznica', 'zlyden', (manifest) => (manifest.dni = { ...manifest.dni, '2020-01-01': {} }))) objekty.set(kluc, bajty);
  for (const [kluc, bajty] of kopiaPortalu(kniznica, 'kniznica', 'zlacesta', (manifest) => {
    const [prva] = Object.values(manifest.subory);
    if (prva) manifest.subory['/%2e%2e/kniznica/'] = prva;
  })) {
    objekty.set(kluc, bajty);
  }
  const manifesty = new Map<string, string>();
  for (const slug of ['kniznica', 'galeria', 'subeh', 'vypadok', 'zaloha', 'limity', 'limity-dni', 'varianty']) manifesty.set(slug, new TextDecoder().decode(objekty.get(MANIFEST(slug))));
  return { objekty, manifesty };
}

/**
 * Proces workerd, v ktorom beží náš izolát: ten, ktorému pevná práca vo Workeri (/procesor) pridá najviac CPU.
 * The workerd process that runs our isolate: the one whose CPU grows most from fixed work inside the Worker.
 */
async function najdiProcesWorkera(ciel: Ciel, pids: readonly number[], hlavicky: Readonly<Record<string, string>>): Promise<number | null> {
  const pred = await Promise.all(pids.map((pid) => cpuProcesuMs(pid)));
  await posli(ciel, { hostitel: RIADENIE, cesta: '/procesor', hlavicky, limitMs: 30_000 });
  const po = await Promise.all(pids.map((pid) => cpuProcesuMs(pid)));
  let najlepsi: number | null = null;
  let narast = 0;
  pids.forEach((pid, index) => {
    const rozdiel = (po[index] ?? 0) - (pred[index] ?? 0);
    if (rozdiel > narast) [najlepsi, narast] = [pid, rozdiel];
  });
  return najlepsi;
}

/**
 * Spustí lokálny cieľ: workerd s produkčnou konfiguráciou a vstupom laboratória, naplní R2 a vráti prostredie.
 * Starts workerd with the production config and the Laboratory entry, fills R2 and returns the environment.
 */
export async function spustiProstredie(): Promise<Prostredie> {
  const register = await registerLaboratoria();
  const obsah = await obsahR2(register);
  // Poistka spustí workerd s novým kľúčom behu a cieľ vráti až po overení identity (ADR-0020, bod 3.2).
  const workerd = await spustiWorkerd(await konfiguraciaWorkerd('worker/vstup.mjs'));
  const { ciel } = workerd;
  try {
    const env = (await workerd.prostredie('prometeum-citac')) as { ZVEREJNENE: R2Zapis };
    // Manifesty až po objektoch (ako tlač v M1-6). / Manifests after objects, as the real print does.
    const poradie = [...obsah.objekty.keys()].sort((a, b) => Number(a.endsWith('/manifest.json')) - Number(b.endsWith('/manifest.json')));
    for (const kluc of poradie) await env.ZVEREJNENE.put(kluc, obsah.objekty.get(kluc) as Uint8Array);
    const portaly = new Map([...obsah.manifesty].map(([slug, manifest]) => [slug, popisPortalu(slug, manifest)]));
    const pids = await potomkovia('workerd');
    const riadiaceHlavicky = { [HLAVICKA_RIADENIA]: workerd.klucBehu };
    const pidWorkera = await najdiProcesWorkera(ciel, pids, riadiaceHlavicky);
    const riadenie = async (cesta: string): Promise<Odpoved> => {
      const odpoved = await posli(ciel, { hostitel: RIADENIE, cesta, hlavicky: riadiaceHlavicky });
      if (odpoved.status !== 200) throw new Error(`riadenie ${cesta}: ${odpoved.status}`);
      return odpoved;
    };
    return {
      ciel,
      portaly,
      pids,
      pidWorkera,
      riadiaceHlavicky,
      async nastav(nastavenie) {
        const dotaz = new URLSearchParams({
          vypadokR2: nastavenie.vypadokR2 ? '1' : '0',
          oneskorenieR2Ms: String(nastavenie.oneskorenieR2Ms ?? 0),
          vypadokAssets: nastavenie.vypadokAssets ? '1' : '0',
        });
        await riadenie(`/nastav?${dotaz}`);
      },
      async stav() {
        return JSON.parse((await riadenie('/stav')).telo.toString('utf8')) as StavR2;
      },
      async zapisDoR2(kluc, bajty) {
        await env.ZVEREJNENE.put(kluc, bajty);
      },
      async zatvor() {
        await workerd.zatvor();
      },
    };
  } catch (error) {
    await workerd.zatvor();
    throw error;
  }
}

/** Veľkosť balíka Workera (produkčný vstup, zostavovač Wranglera bez minifikácie). / The Worker bundle size. */
export interface VelkostBalika {
  readonly bajty: number;
  readonly gzip: number;
}

/**
 * Zostaví produkčný vstup packages/verejna/src/index.ts tým istým zostavovačom ako nasadenie (Wrangler, esbuild,
 * bez minifikácie) a zmeria výsledný súbor. Poistka na to krátko spustí workerd – bez cieľa a bez siete. / Measures the bundle.
 */
export async function velkostBalika(): Promise<VelkostBalika> {
  const zaciatok = Date.now() - 1000;
  // Len verejný Worker: s čítačom by v priečinku pribudol druhý index.js. / Without the reader, whose bundle is another one.
  const { sluzba: _sluzba, ...lenVerejna } = await konfiguraciaWorkerd('../verejna/src/index.ts');
  return zostavWorkera(lenVerejna, async () => {
    const tmp = join(BALIK, '.wrangler/tmp');
    let najdeny: Buffer | null = null;
    for (const priecinok of await readdir(tmp)) {
      if (!priecinok.startsWith('dev-')) continue;
      const subor = join(tmp, priecinok, 'index.js');
      const info = await stat(subor).catch(() => null);
      if (info && info.mtimeMs >= zaciatok) najdeny = await readFile(subor);
    }
    if (najdeny === null) throw new Error('balík Workera sa nenašiel');
    return { bajty: najdeny.length, gzip: gzipSync(najdeny, { level: 9 }).length };
  });
}

/** Telo odpovede ako SHA-256. / SHA-256 of a response body. */
export function hashTela(odpoved: Odpoved): string {
  return sha256(odpoved.telo);
}

/** Požiadavka GET na portál laboratória. / A GET on a Laboratory portal. */
export function get(portal: Pick<PortalLabu, 'hostitel'> | string, cesta: string, ine: Omit<Poziadavka, 'hostitel' | 'cesta'> = {}): Poziadavka {
  return { hostitel: typeof portal === 'string' ? portal : portal.hostitel, cesta, ...ine };
}
