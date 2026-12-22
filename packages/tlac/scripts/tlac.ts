// Ovládač tlače (ADR-0016, bod 1): priečinok portálu vo formáte ukazky/README.md → priečinok s kľúčmi R2 ako súbormi
// (`<slug>/manifest.json`, `<slug>/o/<sha256>.<typ>`). Bez siete a tokenov – pre CI, Laboratórium a náhľad
// s lokálnym R2. Číta len známe mená súborov (žiadne odkazy – ani na súbor, ani na priečinok cesty –, limity
// veľkosti), nezverejnené súbory ani neotvorí
// a zapisuje len do prázdneho výstupného priečinka. S prepínačom --dnes vytlačí aj varianty dní z priečinka dávok „Dnes“
// (ukazky/README.md); skutočné dávky sú vždy mimo repozitára. Spustenie:
//   node packages/tlac/scripts/tlac.ts <vstup> <vystup> [--datum RRRR-MM-DD] [--domena prometeum.app] [--register cesta]
//     [--dnes <priečinok>]
// Print driver: portal folder → folder of R2 keys as files. No network, no tokens; reads only known file names. With
// --dnes it also prints day variants from a folder of daily batches, which never live in the repository.
import { lstat, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LIMITY_TLACE, STROPY_DNES, TYPY_OBRAZKOV, parseDnes, parseRegistry } from '@prometeum/jadro';
import { tlacPortal } from '../src/index.ts';
import type { ChybaTlace, MoznostiTlace, VstupDnes, VstupTlace } from '../src/index.ts';

const KOREN = fileURLToPath(new URL('../../../', import.meta.url));
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const SUBOR = /^[a-z0-9][a-z0-9-]{0,63}\.(jpg|png|webp|avif)$/;
const ZDROJ = /^[a-z][a-z0-9-]{0,31}$/;
const KLUC = /^[a-z0-9-]+\/(?:manifest\.json|o\/[0-9a-f]{64}\.(?:html|css|avif|webp|jpg|png))$/;
const DAVKA = /^[a-z0-9][a-z0-9-]{0,63}\.json$/;
const DATUM = /^\d{4}-\d{2}-\d{2}$/;
/** Najväčší vstupný súbor JSON (nezávisle od limitu manifestu). / The largest input JSON file. */
const LIMIT_JSON = 1024 * 1024;

export interface ZadanieOvladaca extends Partial<Pick<MoznostiTlace, 'cssTemy' | 'vzhlad' | 'vykresliStranku' | 'vykresli404' | 'assets'>> {
  readonly vstup: string;
  readonly vystup: string;
  /** deň tlače `RRRR-MM-DD` / the print date */
  readonly datum: string;
  readonly domena: string;
  /** cesta k registru portálov (JSON) / path to the portal registry */
  readonly register: string;
  /** priečinok dávok „Dnes“ (`*.json`, `subory/`); bez neho len základné stránky / folder of daily batches */
  readonly dnes?: string;
  /** priečinok spoločných súborov (zoznam pre bránu); predvolene site/assets / shared assets folder */
  readonly assetsPriecinok?: string;
}

export type VysledokOvladaca = { readonly ok: true; readonly subory: readonly string[]; readonly dni: readonly string[]; readonly upozornenia: readonly ChybaTlace[] } | { readonly ok: false; readonly chyby: readonly ChybaTlace[] };

class ChybaVstupu extends Error {
  readonly subor: string;
  readonly kod: string;
  constructor(subor: string, kod: string) {
    super(kod);
    this.subor = subor;
    this.kod = kod;
  }
}

/**
 * Bežný súbor `meno` (cesta s „/“ od koreňa) do limitu; chýbajúci = undefined. Každá časť cesty sa overí cez lstat:
 * priečinky sú priečinky a súbor je súbor – odkaz na priečinok by inak čítal súbory mimo koreňa (Strážca I1).
 * A regular file within the limit; every path component is checked with lstat, so no link leads outside the root.
 */
async function citaj(koren: string, meno: string, limit: number): Promise<Buffer | undefined> {
  const casti = meno.split('/');
  let cesta = koren;
  for (const [index, cast] of casti.entries()) {
    cesta = join(cesta, cast);
    const info = await lstat(cesta).catch(() => null);
    if (!info) return undefined;
    const posledna = index === casti.length - 1;
    if (posledna ? !info.isFile() : !info.isDirectory()) throw new ChybaVstupu(meno, 'input.notRegularFile');
    if (posledna && info.size > limit) throw new ChybaVstupu(meno, 'input.fileTooLarge');
  }
  return readFile(cesta);
}

async function json(koren: string, meno: string, povinny: boolean): Promise<unknown> {
  const obsah = await citaj(koren, meno, LIMIT_JSON);
  if (obsah === undefined) {
    if (povinny) throw new ChybaVstupu(meno, 'input.fileMissing');
    return undefined;
  }
  return precitajJson(meno, obsah);
}

function precitajJson(meno: string, obsah: Buffer): unknown {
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
    const obsah = await citaj(koren, `subory/${meno}`, LIMITY_TLACE.obrazok);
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

/**
 * Prečíta dávky „Dnes“: každý `*.json` v priečinku je `{ zaznamy, rozpis }`, spolu do stropu tlače, a overí ich naraz
 * parseDnes(). Neplatný záznam sa vynechá a ohlási (dávka, miesto, kód); nečitateľná dávka či neznámy súbor je chyba.
 * Obrázky `subory/<subor>.<typ>` sa čítajú až na požiadanie tlače, teda len pre vybrané publikované záznamy.
 * Reads the daily batches, validated together by parseDnes(); images are only read when the printer asks for them.
 */
export async function nacitajDnes(koren: string): Promise<{ readonly dnes: VstupDnes; readonly upozornenia: readonly ChybaTlace[] }> {
  const mena = (await readdir(koren).catch(() => [])).filter((meno) => meno !== 'subory').sort();
  if (mena.length === 0) throw new ChybaVstupu('dnes', 'input.fileMissing');
  const davky: { readonly meno: string; readonly zaznamy: readonly unknown[]; readonly rozpis: readonly unknown[] }[] = [];
  let bajty = 0;
  for (const meno of mena) {
    if (!DAVKA.test(meno)) throw new ChybaVstupu(`dnes/${meno}`, 'input.sourceUnknown');
    const obsah = await citaj(koren, meno, STROPY_DNES.tlac.bajty - bajty).catch((error: unknown) => {
      throw error instanceof ChybaVstupu ? new ChybaVstupu(`dnes/${meno}`, error.kod) : error;
    });
    if (obsah === undefined) throw new ChybaVstupu(`dnes/${meno}`, 'input.fileMissing');
    bajty += obsah.length;
    const { zaznamy, rozpis, ...ine } = { ...(precitajJson(`dnes/${meno}`, obsah) as Record<string, unknown>) };
    if (!Array.isArray(zaznamy) || !Array.isArray(rozpis) || Object.keys(ine).length > 0) throw new ChybaVstupu(`dnes/${meno}`, 'input.unreadable');
    davky.push({ meno, zaznamy, rozpis });
  }
  const vysledok = parseDnes({ zaznamy: davky.flatMap(({ zaznamy }) => zaznamy), rozpis: davky.flatMap(({ rozpis }) => rozpis) }, { ucel: 'tlac', bajty });
  /** Miesto v spojenom vstupe → dávka a miesto v nej. / A pointer into the merged input → the batch and its pointer. */
  const povod = ({ path, code }: { readonly path: string; readonly code: string }): ChybaTlace => {
    const [, pole, poradie = '', zvysok = ''] = /^\/(zaznamy|rozpis)\/(\d+)(.*)$/.exec(path) ?? [];
    let index = Number(poradie);
    for (const davka of pole === undefined ? [] : davky) {
      const { length } = davka[pole as 'zaznamy' | 'rozpis'];
      if (index < length) return { subor: `dnes/${davka.meno}`, path: `/${pole}/${index}${zvysok}`, code };
      index -= length;
    }
    return { subor: 'dnes', path, code };
  };
  if (!vysledok.ok) throw new ChybaVstupu('dnes', vysledok.issues[0]?.code ?? 'input.unreadable');
  const obrazok: VstupDnes['obrazok'] = async (subor) => {
    if (!ID.test(subor)) return undefined;
    for (const typ of TYPY_OBRAZKOV) {
      const obsah = await citaj(koren, `subory/${subor}.${typ}`, LIMITY_TLACE.obrazok);
      if (obsah !== undefined) return { typ, bajty: new Uint8Array(obsah) };
    }
    return undefined;
  };
  return { dnes: { data: vysledok.data, obrazok }, upozornenia: vysledok.issues.map(povod) };
}

/**
 * Vytlačí priečinok portálu do prázdneho výstupného priečinka. Pri chybe nezapíše nič.
 * Prints a portal folder into an empty output folder; writes nothing on any issue.
 */
export async function spustiOvladac(zadanie: ZadanieOvladaca): Promise<VysledokOvladaca> {
  const chyba = (subor: string, code: string): VysledokOvladaca => ({ ok: false, chyby: [{ subor, path: '', code }] });
  if (!DATUM.test(zadanie.datum)) return chyba('zadanie', 'input.dateInvalid');
  // Prázdna cesta by inak znamenala aktuálny priečinok. / An empty path would mean the current folder.
  if (zadanie.dnes === '') return chyba('zadanie', 'input.folderMissing');
  let vstup: VstupTlace;
  let register: unknown;
  let upozornenia: readonly ChybaTlace[] = [];
  try {
    vstup = await nacitajVstup(resolve(zadanie.vstup));
    if (zadanie.dnes !== undefined) {
      const nacitane = await nacitajDnes(resolve(zadanie.dnes));
      vstup = { ...vstup, dnes: nacitane.dnes };
      upozornenia = nacitane.upozornenia;
    }
    const cestaRegistra = resolve(zadanie.register);
    register = await json(dirname(cestaRegistra), cestaRegistra.slice(dirname(cestaRegistra).length + 1), true);
  } catch (error) {
    if (error instanceof ChybaVstupu) return chyba(error.subor, error.kod);
    throw error;
  }
  const registerVysledok = parseRegistry(register);
  if (!registerVysledok.ok) return { ok: false, chyby: registerVysledok.issues.map((issue) => ({ subor: 'register', path: issue.path, code: issue.code })) };
  // Brána pustí len spoločné súbory, ktoré v site/assets naozaj sú. / Only shared files that really exist.
  const assetsPriecinok = zadanie.assetsPriecinok ?? join(KOREN, 'site', 'assets');
  const znameAssets = (await readdir(assetsPriecinok).catch(() => [] as string[])).map((meno) => `/assets/${meno}`);
  const moznosti: MoznostiTlace = {
    register: registerVysledok.registry,
    domena: zadanie.domena,
    vytlacene: `${zadanie.datum}T00:00:00Z`,
    znameAssets,
    ...(zadanie.cssTemy ? { cssTemy: zadanie.cssTemy } : {}),
    ...(zadanie.vzhlad ? { vzhlad: zadanie.vzhlad } : {}),
    ...(zadanie.assets ? { assets: zadanie.assets } : {}),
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
  return { ok: true, subory: zapisane, dni: vysledok.dni, upozornenia: [...upozornenia, ...vysledok.upozornenia] };
}

/** Toľko upozornení ovládač vypíše, ostatné len spočíta. / Warnings printed; the rest are only counted. */
const VYPISANE_UPOZORNENIA = 50;

/** Príkazový riadok. / Command line. */
async function main(argv: readonly string[]): Promise<number> {
  const [vstup, vystup, ...volby] = argv;
  const volba = (meno: string, predvolena: string): string => {
    const index = volby.indexOf(meno);
    return index === -1 ? predvolena : (volby[index + 1] ?? '');
  };
  if (!vstup || !vystup) {
    console.error('Použitie / Usage: node packages/tlac/scripts/tlac.ts <vstup> <vystup> [--datum RRRR-MM-DD] [--domena prometeum.app] [--register portaly/register.json] [--dnes <priečinok>]');
    return 2;
  }
  const vysledok = await spustiOvladac({
    vstup,
    vystup,
    datum: volba('--datum', new Date().toISOString().slice(0, 10)),
    domena: volba('--domena', 'prometeum.app'),
    register: volba('--register', join(KOREN, 'portaly', 'register.json')),
    ...(volby.includes('--dnes') && { dnes: volba('--dnes', '') }),
  });
  if (!vysledok.ok) {
    // Len súbor, miesto a kód – nikdy obsah vstupu. / File, pointer and code only, never input content.
    for (const { subor, path, code } of vysledok.chyby) console.error(`CHYBA: ${subor} ${path} ${code}`);
    return 1;
  }
  for (const { subor, path, code } of vysledok.upozornenia.slice(0, VYPISANE_UPOZORNENIA)) console.error(`UPOZORNENIE: ${subor} ${path} ${code}`);
  if (vysledok.upozornenia.length > VYPISANE_UPOZORNENIA) console.error(`UPOZORNENIE: … a ďalších ${vysledok.upozornenia.length - VYPISANE_UPOZORNENIA}. / And more.`);
  if (volby.includes('--dnes')) console.log(`Dnes: ${vysledok.dni.length} dní${vysledok.dni.length === 0 ? '' : ` (${vysledok.dni[0]} – ${vysledok.dni.at(-1)})`}. / Days with variants.`);
  console.log(`OK – ${vysledok.subory.length} objektov. / Printed.`);
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await main(process.argv.slice(2));
}
