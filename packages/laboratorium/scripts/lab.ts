// Záťaž Laboratória Prometea (ADR-0020, bod 8) – skript `lab` (týždenne a pred vydaním, nikdy automaticky naživo):
//   pnpm --filter @prometeum/laboratorium run lab -- [--trvanie 30] [--rychlost 300] [--subeznost 128]
//        [--scenare T00,T01,…] [--vystup subor.json] [--navrh-zakladu] [--zivy]
// Spustí lokálny cieľ (workerd + R2 s tlačou), všetky scenáre, zmeria balík Workera a porovná so zaklad.json
// (zhoršenie CPU či balíka o > 10 % = chyba). Výsledky ako JSON (predvolene na štandardný výstup), súhrn na stderr.
// Živý režim: bez prepínača, súhlasu vlastníka v main (origin/main po fetch) a cieľa v ZIVE_CIELE sa nespustí – a tento krok cieľ nemá.
// The Laboratory load run: local target, all scenarios, bundle size and the baseline comparison; JSON output.
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { spustiProstredie, velkostBalika } from '../src/ciel.ts';
import { ChybaPoistky, overZivyRezim, suhlasZOriginMain } from '../src/poistka.ts';
import { SCENARE, cistyCpu, spustiScenare } from '../src/scenare.ts';
import type { VysledokScenara } from '../src/scenare.ts';
import { citajZaklad, porovnajBalik, porovnajCpu } from '../src/zaklad.ts';
import type { Kriterium } from '../src/zaklad.ts';

const BALIK = fileURLToPath(new URL('../', import.meta.url));
const KOREN = fileURLToPath(new URL('../../../', import.meta.url));
/** Scenáre, ktorých index CPU stráži základ. / Scenarios whose CPU index the baseline guards. */
const STRAZENE = ['T01', 'T02', 'T03', 'T04'];

interface Volby {
  trvanieMs: number;
  rychlost: number;
  subeznost: number;
  scenare: string[];
  vystup: string | null;
  navrhZakladu: boolean;
  zivy: boolean;
}

function volby(argv: readonly string[]): Volby {
  const hodnota = (meno: string): string | undefined => {
    const index = argv.indexOf(meno);
    return index === -1 ? undefined : argv[index + 1];
  };
  const cislo = (meno: string, predvolene: number, min: number, max: number): number => {
    const text = hodnota(meno);
    const x = text === undefined ? predvolene : Number(text);
    if (!Number.isFinite(x) || x < min || x > max) throw new RangeError(`${meno} musí byť v [${min}; ${max}]`);
    return x;
  };
  const vsetky = SCENARE.map(([id]) => id);
  // Bez ohľadu na veľkosť písmen (t01b → T01b). / Case-insensitive scenario ids.
  const kanonicke = (id: string): string => vsetky.find((x) => x.toUpperCase() === id.trim().toUpperCase()) ?? id.trim().toUpperCase();
  const scenare = (hodnota('--scenare') ?? vsetky.join(',')).split(',').map(kanonicke);
  for (const id of scenare) if (!vsetky.includes(id)) throw new RangeError(`neznámy scenár ${id}`);
  return {
    trvanieMs: cislo('--trvanie', 30, 1, 600) * 1000,
    rychlost: cislo('--rychlost', 300, 1, 5000),
    subeznost: cislo('--subeznost', 128, 1, 512),
    scenare,
    vystup: hodnota('--vystup') ?? null,
    navrhZakladu: argv.includes('--navrh-zakladu'),
    zivy: argv.includes('--zivy'),
  };
}

/** Súhlas so živým testom z origin/main po fetch (zlúčil ho vlastník; L-I1). / The consent file from origin/main. */
function suhlasZMain(): string | null {
  return suhlasZOriginMain((argumenty) => execFileSync('git', [...argumenty], { cwd: KOREN, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
}

function suhrn(vysledok: VysledokScenara): string {
  const m = vysledok.metriky;
  const z = m.zataz;
  const riadky = [`${vysledok.ok ? 'OK ' : 'CHYBA'} ${vysledok.id} ${vysledok.nazov}`];
  if (z) riadky.push(`      ${z.dosiahnutaRychlost}/s, ${z.odpovede} odpovedí, p50 ${z.latencia.p50} ms, p99 ${z.latencia.p99} ms, statusy ${JSON.stringify(z.statusy)}`);
  if (m.poziadavky > 0) riadky.push(`      CPU workerd ${m.cpuNaPoziadavkuMs ?? '–'} ms/požiadavku (proces Workera ${m.cpuWorkeraNaPoziadavkuMs ?? '–'}), R2 get ${m.r2.get} (manifest ${m.r2.manifest}, objekty ${m.r2.objekty}), RSS ${m.rssKoniecKb ?? '–'} kB`);
  for (const kriterium of vysledok.kriteria) riadky.push(`      ${kriterium.ok ? '✓' : '✗'} ${kriterium.nazov}: ${kriterium.hodnota}`);
  return riadky.join('\n');
}

async function main(argv: readonly string[]): Promise<number> {
  let v: Volby;
  try {
    v = volby(argv);
  } catch (error) {
    console.error(`Použitie / Usage: pnpm --filter @prometeum/laboratorium run lab -- [--trvanie s] [--rychlost /s] [--subeznost n] [--scenare T01,…] [--vystup subor] [--navrh-zakladu]\n${String(error)}`);
    return 2;
  }
  if (v.zivy) {
    try {
      overZivyRezim({ zivy: true, suhlasZMain: suhlasZMain(), teraz: new Date() });
    } catch (error) {
      console.error(`Živý režim odmietnutý / live mode refused: ${error instanceof ChybaPoistky ? error.kod : 'chyba'}`);
      return 1;
    }
    console.error('Živý režim: tento krok nemá živé odosielanie (ADR-0020). / No live transport in this step.');
    return 1;
  }
  const zaklad = citajZaklad(await readFile(join(BALIK, 'zaklad.json'), 'utf8'));
  const zaciatok = new Date();
  const balik = await velkostBalika();
  console.error(`Balík Workera: ${balik.bajty} B (gzip ${balik.gzip} B)`);
  const prostredie = await spustiProstredie();
  let vysledky: VysledokScenara[];
  try {
    vysledky = await spustiScenare(prostredie, { trvanieMs: v.trvanieMs, rychlost: v.rychlost, subeznost: v.subeznost, rychla: false }, v.scenare, (x) => console.error(suhrn(x)));
  } finally {
    await prostredie.zatvor();
  }
  const podla = new Map(vysledky.map((x) => [x.id, x]));
  const t00 = podla.get('T00')?.metriky.cpuWorkeraNaPoziadavkuMs ?? null;
  const indexy: Record<string, number | null> = {};
  for (const id of STRAZENE.filter((x) => podla.has(x))) {
    const cpu = podla.get(id)?.metriky.cpuWorkeraNaPoziadavkuMs ?? null;
    indexy[id] = cpu === null || t00 === null || t00 <= 0 ? null : Math.round((cpu / t00) * 1000) / 1000;
  }
  const regresia: Kriterium[] = [porovnajBalik(zaklad, balik.bajty), ...porovnajCpu(zaklad, indexy)];
  for (const kriterium of regresia) console.error(`${kriterium.ok ? '✓' : '✗'} základ: ${kriterium.nazov}: ${kriterium.hodnota}`);
  const ok = vysledky.every((x) => x.ok) && regresia.every((x) => x.ok);
  const informativne = Object.fromEntries(
    vysledky.filter((x) => x.metriky.zataz).map((x) => [x.id, { p50: x.metriky.zataz?.latencia.p50, p99: x.metriky.zataz?.latencia.p99, cpuMs: x.metriky.cpuNaPoziadavkuMs, cpuWorkeraMs: x.metriky.cpuWorkeraNaPoziadavkuMs, cistyCpuMs: cistyCpu(x, podla.get('T00')) }]),
  );
  const vystup = {
    laboratorium: 'PrometeumLaboratorium/1',
    zaciatok: zaciatok.toISOString(),
    koniec: new Date().toISOString(),
    stroj: { node: process.version, platforma: process.platform, procesor: process.arch },
    volby: { trvanieS: v.trvanieMs / 1000, rychlost: v.rychlost, subeznost: v.subeznost },
    ok,
    balik,
    indexyCpu: indexy,
    regresia,
    informativne,
    vysledky,
  };
  const json = `${JSON.stringify(vystup, null, 2)}\n`;
  if (v.vystup) await writeFile(resolve(v.vystup), json);
  else process.stdout.write(json);
  if (v.navrhZakladu) {
    const navrh = { schema: 1, datum: zaciatok.toISOString().slice(0, 10), prah: zaklad.prah, balik, cpuIndex: indexy, informativne: { ...informativne, T00cpuMs: t00, stroj: vystup.stroj } };
    console.error(`Návrh zaklad.json (zmena len PR so Strážcom):\n${JSON.stringify(navrh, null, 2)}`);
  }
  console.error(ok ? 'Laboratórium: všetko prešlo.' : 'Laboratórium: niečo zlyhalo (pozri ✗).');
  return ok ? 0 : 1;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await main(process.argv.slice(2));
}
