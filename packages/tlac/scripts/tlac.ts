// Ovládač tlače (ADR-0016, bod 1): priečinok portálu vo formáte ukazky/README.md → priečinok s kľúčmi R2 ako súbormi
// (`<slug>/manifest.json`, `<slug>/o/<sha256>.<typ>`). Bez siete a tokenov – pre CI, Laboratórium a náhľad
// s lokálnym R2. Číta len známe mená súborov (žiadne odkazy, limity veľkosti), nezverejnené súbory ani neotvorí
// a zapisuje len do prázdneho výstupného priečinka. Spustenie:
//   node packages/tlac/scripts/tlac.ts <vstup> <vystup> [--datum RRRR-MM-DD] [--domena prometeum.app] [--register cesta]
// Print driver: portal folder → folder of R2 keys as files. No network, no tokens; reads only known file names.
import { lstat, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LIMITY_TLACE, parseRegistry } from '@prometeum/jadro';
import * as dizajn from '@prometeum/dizajn';
import { tlacPortal } from '../src/index.ts';
import type { ChybaTlace, MoznostiTlace, VstupTlace } from '../src/index.ts';

const KOREN = fileURLToPath(new URL('../../../', import.meta.url));
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const SUBOR = /^[a-z0-9][a-z0-9-]{0,63}\.(jpg|png|webp|avif)$/;
const ZDROJ = /^[a-z][a-z0-9-]{0,31}$/;
const KLUC = /^[a-z0-9-]+\/(?:manifest\.json|o\/[0-9a-f]{64}\.(?:html|css|avif|webp|jpg|png))$/;
const DATUM = /^\d{4}-\d{2}-\d{2}$/;

export interface ZadanieOvladaca extends Partial<Pick<MoznostiTlace, 'cssTemy' | 'vzhlad' | 'vykresliStranku' | 'vykresli404' | 'assets'>> {
  readonly vstup: string;
  readonly vystup: string;
  /** deň tlače `RRRR-MM-DD` / the print date */
  readonly datum: string;
  readonly domena: string;
  /** cesta k registru portálov (JSON) / path to the portal registry */
  readonly register: string;
  /** priečinok spoločných súborov (zoznam pre bránu); predvolene site/assets / shared assets folder */
  readonly assetsPriecinok?: string;
}

export type VysledokOvladaca = { readonly ok: true; readonly subory: readonly string[] } | { readonly ok: false; readonly chyby: readonly ChybaTlace[] };

class ChybaVstupu extends Error {
  readonly subor: string;
  readonly kod: string;
  constructor(subor: string, kod: string) {
    super(kod);
    this.subor = subor;
    this.kod = kod;
  }
}

/** Bežný súbor (nie odkaz) do limitu; chýbajúci = undefined. / A regular file within the limit, or undefined. */
async function citaj(cesta: string, meno: string, limit: number): Promise<Buffer | undefined> {
  const info = await lstat(cesta).catch(() => null);
  if (!info) return undefined;
  if (!info.isFile()) throw new ChybaVstupu(meno, 'input.notRegularFile');
  if (info.size > limit) throw new ChybaVstupu(meno, 'input.fileTooLarge');
  return readFile(cesta);
}

async function json(koren: string, meno: string, povinny: boolean): Promise<unknown> {
  const obsah = await citaj(join(koren, meno), meno, LIMITY_TLACE.manifest);
  if (obsah === undefined) {
    if (povinny) throw new ChybaVstupu(meno, 'input.fileMissing');
    return undefined;
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(obsah)) as unknown;
  } catch {
    throw new ChybaVstupu(meno, 'input.unreadable');
  }
}

/** Prvky poľa vstupu s hodnotou `pole` (len na výber, čo čítať – overuje tlač). / Field values used to pick files. */
function polia(vstup: unknown, pole: string, len?: (polozka: Record<string, unknown>) => boolean): string[] {
  if (!Array.isArray(vstup)) return [];
  return vstup.flatMap((polozka: unknown) => {
    if (typeof polozka !== 'object' || polozka === null || Array.isArray(polozka)) return [];
    const zaznam = polozka as Record<string, unknown>;
    const hodnota = Object.hasOwn(zaznam, pole) ? zaznam[pole] : undefined;
    return typeof hodnota === 'string' && (len === undefined || len(zaznam)) ? [hodnota] : [];
  });
}

/** Prečíta priečinok portálu podľa ukazky/README.md. / Reads a portal folder. */
export async function nacitajVstup(koren: string): Promise<VstupTlace> {
  const stranky = await json(koren, 'stranky.json', true);
  const obsahStranok = new Map<string, unknown>();
  for (const id of polia(stranky, 'id').filter((id) => ID.test(id))) {
    const obsah = await json(koren, `stranky/${id}.json`, false);
    if (obsah !== undefined) obsahStranok.set(id, obsah);
  }
  const polozky = new Map<string, unknown>();
  const mena = await readdir(join(koren, 'polozky')).catch(() => [] as string[]);
  for (const meno of mena.sort()) {
    const zdroj = meno.endsWith('.json') ? meno.slice(0, -5) : '';
    if (!ZDROJ.test(zdroj)) throw new ChybaVstupu(`polozky/${meno}`, 'input.sourceUnknown');
    polozky.set(zdroj, await json(koren, `polozky/${meno}`, true));
  }
  const subory = await json(koren, 'subory.json', false);
  const obsahSuborov = new Map<string, Uint8Array<ArrayBuffer>>();
  // Nezverejnené súbory sa ani neotvoria. / Unpublished files are never even opened.
  for (const meno of polia(subory, 'subor', (zaznam) => zaznam['zverejnene'] === true).filter((meno) => SUBOR.test(meno))) {
    const obsah = await citaj(join(koren, 'subory', meno), `subory/${meno}`, LIMITY_TLACE.obrazok);
    if (obsah !== undefined) obsahSuborov.set(meno, new Uint8Array(obsah));
  }
  return {
    portal: await json(koren, 'portal.json', true),
    tema: await json(koren, 'tema.json', true),
    web: await json(koren, 'web.json', true),
    stranky,
    obsahStranok,
    rubriky: await json(koren, 'rubriky.json', false),
    polozky,
    subory,
    obsahSuborov,
  };
}

/** Funkcie dizajnu, ktoré dodá C3 (vytvorCssTemy, vzhladTemy, ASSETS); kým nie sú, ovládač skončí chybou. */
function zDizajnu(): Partial<Pick<MoznostiTlace, 'cssTemy' | 'vzhlad' | 'assets'>> {
  const modul = dizajn as unknown as Readonly<Record<string, unknown>>;
  const vysledok: { cssTemy?: MoznostiTlace['cssTemy']; vzhlad?: MoznostiTlace['vzhlad']; assets?: NonNullable<MoznostiTlace['assets']> } = {};
  if (typeof modul['vytvorCssTemy'] === 'function') vysledok.cssTemy = modul['vytvorCssTemy'] as MoznostiTlace['cssTemy'];
  if (typeof modul['vzhladTemy'] === 'function') vysledok.vzhlad = modul['vzhladTemy'] as MoznostiTlace['vzhlad'];
  if (typeof modul['ASSETS'] === 'object' && modul['ASSETS'] !== null) vysledok.assets = modul['ASSETS'] as NonNullable<MoznostiTlace['assets']>;
  return vysledok;
}

/**
 * Vytlačí priečinok portálu do prázdneho výstupného priečinka. Pri chybe nezapíše nič.
 * Prints a portal folder into an empty output folder; writes nothing on any issue.
 */
export async function spustiOvladac(zadanie: ZadanieOvladaca): Promise<VysledokOvladaca> {
  const chyba = (subor: string, code: string): VysledokOvladaca => ({ ok: false, chyby: [{ subor, path: '', code }] });
  if (!DATUM.test(zadanie.datum)) return chyba('zadanie', 'input.dateInvalid');
  let vstup: VstupTlace;
  let register: unknown;
  try {
    vstup = await nacitajVstup(resolve(zadanie.vstup));
    const cestaRegistra = resolve(zadanie.register);
    register = await json(dirname(cestaRegistra), cestaRegistra.slice(dirname(cestaRegistra).length + 1), true);
  } catch (error) {
    if (error instanceof ChybaVstupu) return chyba(error.subor, error.kod);
    throw error;
  }
  const registerVysledok = parseRegistry(register);
  if (!registerVysledok.ok) return { ok: false, chyby: registerVysledok.issues.map((issue) => ({ subor: 'register', path: issue.path, code: issue.code })) };
  const zoZdroja = zDizajnu();
  const cssTemy = zadanie.cssTemy ?? zoZdroja.cssTemy;
  const vzhlad = zadanie.vzhlad ?? zoZdroja.vzhlad;
  if (!cssTemy || !vzhlad) return chyba('dizajn', 'print.designMissing');
  const assetsPriecinok = zadanie.assetsPriecinok ?? join(KOREN, 'site', 'assets');
  const znameAssets = (await readdir(assetsPriecinok).catch(() => [] as string[])).map((meno) => `/assets/${meno}`);
  const assets = zadanie.assets ?? zoZdroja.assets;
  const moznosti: MoznostiTlace = {
    register: registerVysledok.registry,
    domena: zadanie.domena,
    vytlacene: `${zadanie.datum}T00:00:00Z`,
    cssTemy,
    vzhlad,
    znameAssets,
    ...(assets ? { assets } : {}),
    ...(zadanie.vykresliStranku ? { vykresliStranku: zadanie.vykresliStranku } : {}),
    ...(zadanie.vykresli404 ? { vykresli404: zadanie.vykresli404 } : {}),
  };
  const vysledok = await tlacPortal(vstup, moznosti);
  if (!vysledok.ok) return vysledok;
  const ciel = resolve(zadanie.vystup);
  const existujuce = await readdir(ciel).catch(() => null);
  if (existujuce !== null && existujuce.length > 0) return chyba('vystup', 'output.notEmpty');
  for (const kluc of vysledok.objekty.keys()) if (!KLUC.test(kluc)) return chyba('vystup', 'output.keyInvalid');
  const zapisane: string[] = [];
  // Manifest je v mape posledný – zapíše sa až po objektoch. / The manifest comes last.
  for (const [kluc, bajty] of vysledok.objekty) {
    const cesta = join(ciel, ...kluc.split('/'));
    await mkdir(dirname(cesta), { recursive: true });
    await writeFile(cesta, bajty, { flag: 'wx' });
    zapisane.push(kluc);
  }
  return { ok: true, subory: zapisane };
}

/** Príkazový riadok. / Command line. */
async function main(argv: readonly string[]): Promise<number> {
  const [vstup, vystup, ...volby] = argv;
  const volba = (meno: string, predvolena: string): string => {
    const index = volby.indexOf(meno);
    return index === -1 ? predvolena : (volby[index + 1] ?? '');
  };
  if (!vstup || !vystup) {
    console.error('Použitie / Usage: node packages/tlac/scripts/tlac.ts <vstup> <vystup> [--datum RRRR-MM-DD] [--domena prometeum.app] [--register portaly/register.json]');
    return 2;
  }
  const vysledok = await spustiOvladac({
    vstup,
    vystup,
    datum: volba('--datum', new Date().toISOString().slice(0, 10)),
    domena: volba('--domena', 'prometeum.app'),
    register: volba('--register', join(KOREN, 'portaly', 'register.json')),
  });
  if (!vysledok.ok) {
    // Len súbor, miesto a kód – nikdy obsah vstupu. / File, pointer and code only, never input content.
    for (const { subor, path, code } of vysledok.chyby) console.error(`CHYBA: ${subor} ${path} ${code}`);
    return 1;
  }
  console.log(`OK – ${vysledok.subory.length} objektov. / Printed.`);
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await main(process.argv.slice(2));
}
