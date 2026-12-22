// Scenáre Laboratória (ADR-0020, katalóg): virtuálne útoky na lokálny verejný Worker. Každý scenár vráti metriky
// (záťaž, CPU workerd, pamäť, operácie R2) a kritériá úspechu. Rýchla sada (`rychla: true`) skracuje behy a vynecháva
// čakanie na čerstvosť manifestu (60 s); záťaž cez skript `lab` beží celá. Všetka sieť ide cez poistku.
// Laboratory scenarios against the local public Worker: metrics plus pass criteria; a fast variant for every PR.
import { createHash, randomBytes } from 'node:crypto';
import { LIMITY_TLACE, bratislavskyDen } from '@prometeum/jadro';
import { SECURITY_HEADERS } from '../../verejna/src/headers.ts';
import { RIADENIE, get, hashTela, registerLaboratoria } from './ciel.ts';
import type { PortalLabu, Prostredie, StavR2 } from './ciel.ts';
import { spustiZataz } from './generator.ts';
import type { Kontrola, VysledokZataze } from './generator.ts';
import { snimka } from './meranie.ts';
import { modelT35 } from './naklady.ts';
import type { ModelT35 } from './naklady.ts';
import { posli, posliSurovo } from './poistka.ts';
import type { Odpoved, Poziadavka } from './poistka.ts';
import { manifestPreT09, prehliadkaRegExp, sondyFunkcii } from './redos.ts';
import type { Kriterium } from './zaklad.ts';

export interface VolbyBehu {
  /** trvanie záťaže scenára / load duration of a scenario */
  readonly trvanieMs: number;
  /** požiadavky za sekundu (otvorená slučka) / requests per second */
  readonly rychlost: number;
  readonly subeznost: number;
  /** rýchla sada: kratšie behy, bez čakania 60 s / the fast suite */
  readonly rychla: boolean;
}

export interface Metriky {
  readonly zataz: VysledokZataze | null;
  readonly poziadavky: number;
  /** CPU všetkých procesov workerd počas scenára / workerd CPU during the scenario */
  readonly cpuMs: number | null;
  readonly cpuNaPoziadavkuMs: number | null;
  /** CPU procesu workerd s naším izolátom na požiadavku (bez vstupného procesu Miniflare) / CPU of our isolate's process */
  readonly cpuWorkeraNaPoziadavkuMs: number | null;
  /** CPU generátora (Node.js) / generator CPU */
  readonly generatorMs: number;
  readonly rssZaciatokKb: number | null;
  readonly rssKoniecKb: number | null;
  readonly r2: { readonly get: number; readonly manifest: number; readonly objekty: number; readonly kluce: Readonly<Record<string, number>> };
}

export interface VysledokScenara {
  readonly id: string;
  readonly nazov: string;
  readonly metriky: Metriky;
  readonly kriteria: readonly Kriterium[];
  readonly ok: boolean;
  readonly poznamky: readonly string[];
  readonly t35?: ModelT35;
}

export type Scenar = (prostredie: Prostredie, volby: VolbyBehu, predosle: ReadonlyMap<string, VysledokScenara>) => Promise<VysledokScenara>;

const k = (nazov: string, ok: boolean, hodnota: string | number): Kriterium => ({ nazov, ok, hodnota: String(hodnota) });
const nahodne = (dlzka = 12): string => randomBytes(dlzka).toString('base64url').toLowerCase().replace(/[^a-z0-9]/g, 'x').slice(0, dlzka);
const cakaj = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function rozdielR2(pred: StavR2, po: StavR2): Metriky['r2'] {
  const kluce: Record<string, number> = {};
  for (const [kluc, pocet] of Object.entries(po.kluce)) {
    const rozdiel = pocet - (pred.kluce[kluc] ?? 0);
    if (rozdiel > 0) kluce[kluc] = rozdiel;
  }
  return { get: po.get - pred.get, manifest: po.manifest - pred.manifest, objekty: po.objekty - pred.objekty, kluce };
}

/** Odmeria prácu: CPU a pamäť workerd, CPU generátora a operácie R2. / Measures a piece of work. */
export async function meraj(prostredie: Prostredie, praca: () => Promise<{ zataz: VysledokZataze | null; poziadavky: number }>): Promise<Metriky> {
  const r2Pred = await prostredie.stav();
  const pred = await snimka(prostredie.pids);
  const { zataz, poziadavky } = await praca();
  const po = await snimka(prostredie.pids);
  const r2Po = await prostredie.stav();
  const cpuMs = pred.cpuMs === null || po.cpuMs === null ? null : Math.round((po.cpuMs - pred.cpuMs) * 1000) / 1000;
  const pid = prostredie.pidWorkera;
  const predW = pid === null ? null : (pred.cpuPodlaPid[pid] ?? null);
  const poW = pid === null ? null : (po.cpuPodlaPid[pid] ?? null);
  const naPoziadavku = (ms: number | null): number | null => (ms === null || poziadavky === 0 ? null : Math.round((ms / poziadavky) * 10_000) / 10_000);
  return {
    zataz,
    poziadavky,
    cpuMs,
    cpuNaPoziadavkuMs: naPoziadavku(cpuMs),
    cpuWorkeraNaPoziadavkuMs: naPoziadavku(predW === null || poW === null ? null : poW - predW),
    generatorMs: Math.round(po.generatorMs - pred.generatorMs),
    rssZaciatokKb: pred.rssKb,
    rssKoniecKb: po.rssKb,
    r2: rozdielR2(r2Pred, r2Po),
  };
}

function vysledok(id: string, nazov: string, metriky: Metriky, kriteria: Kriterium[], poznamky: string[] = []): VysledokScenara {
  return { id, nazov, metriky, kriteria, ok: kriteria.every((kriterium) => kriterium.ok), poznamky };
}

/** Záťaž s meraním. / A measured load. */
async function zataz(prostredie: Prostredie, volby: VolbyBehu, poziadavka: (index: number) => Poziadavka, kontrola: Kontrola, trvanieMs = volby.trvanieMs): Promise<Metriky> {
  return meraj(prostredie, async () => {
    const z = await spustiZataz({ ciel: prostredie.ciel, rychlost: volby.rychlost, trvanieMs, subeznost: volby.subeznost, poziadavka, kontrola });
    return { zataz: z, poziadavky: z.odpovede };
  });
}

/** Spoločné kritériá záťaže: generátor stíhal, bez 5xx a chýb siete, kontroly odpovedí. / Common load criteria. */
function kriteriaZataze(metriky: Metriky, s5xx = true): Kriterium[] {
  const z = metriky.zataz;
  if (!z) return [];
  const chyby5xx = Object.entries(z.statusy).filter(([status]) => Number(status) >= 500).reduce((a, [, pocet]) => a + pocet, 0);
  const siet = Object.values(z.chybySiete).reduce((a, b) => a + b, 0);
  const kontroly = Object.entries(z.zlyhaneKontroly);
  return [
    k('generátor stíhal (nespustené = 0)', z.nespustene === 0, `${z.odpovede} odpovedí, ${z.dosiahnutaRychlost}/s, nespustené ${z.nespustene}`),
    ...(s5xx ? [k('0 × 5xx a 0 chýb siete', chyby5xx + siet === 0, `5xx ${chyby5xx}, sieť ${siet} ${JSON.stringify(z.chybySiete)}`)] : []),
    k('každá odpoveď prešla kontrolou', kontroly.length === 0, kontroly.length === 0 ? 'áno' : JSON.stringify(Object.fromEntries(kontroly))),
  ];
}

function hlavickyOk(odpoved: Pick<Odpoved, 'hlavicky'>): boolean {
  return SECURITY_HEADERS.every(([meno, hodnota]) => odpoved.hlavicky[meno.toLowerCase()] === hodnota);
}

const statusKontrola = (status: number, hash?: (index: number) => string | undefined): Kontrola => (odpoved, index) => {
  if (odpoved.status !== status) return `status.${odpoved.status}`;
  if (!hlavickyOk(odpoved)) return 'hlavicky';
  const ocakavany = hash?.(index);
  return ocakavany === undefined || hashTela(odpoved) === ocakavany ? null : 'telo.ine';
};

function portal(prostredie: Prostredie, slug: string): PortalLabu {
  const najdeny = prostredie.portaly.get(slug);
  if (!najdeny) throw new Error(`portál ${slug} nie je v prostredí`);
  return najdeny;
}

/**
 * Strop čítaní manifestu: raz za 60 s (+ 1) ho každá práve rozbehnutá požiadavka prečíta sama (V-1).
 * Manifest-read ceiling: once per 60 s (+ 1), by every request in flight at that moment.
 */
const stropManifestu = (portalov: number, volby: VolbyBehu): number => portalov * (Math.ceil(volby.trvanieMs / 60_000) + 1) * volby.subeznost;

async function zahrej(prostredie: Prostredie, poziadavky: readonly Poziadavka[]): Promise<void> {
  for (const poziadavka of poziadavky) await posli(prostredie.ciel, poziadavka);
}

// ---------------------------------------------------------------------------------------------------------------

/** T00 – prázdna požiadavka cez celý zásobník (HTTP, vstup Miniflare, obal) – kalibrácia CPU. / Calibration. */
export const t00: Scenar = async (prostredie, volby) => {
  const metriky = await zataz(prostredie, volby, () => ({ hostitel: RIADENIE, cesta: '/prazdna', hlavicky: prostredie.riadiaceHlavicky }), (odpoved) => (odpoved.status === 200 ? null : `status.${odpoved.status}`));
  return vysledok('T00', 'prázdna požiadavka – kalibrácia CPU (HTTP + vstup Miniflare bez produkčného kódu)', metriky, kriteriaZataze(metriky));
};

/** T01 – bežné zobrazenia: stránky (sk, cs, en), CSS témy a obrázky dvoch portálov z teplej cache. / Normal views. */
export const t01: Scenar = async (prostredie, volby, predosle) => {
  const polozky = ['kniznica', 'galeria'].flatMap((slug) => {
    const p = portal(prostredie, slug);
    return [...p.stranky, ...p.objekty].map((cesta) => ({ poziadavka: get(p, cesta), hash: p.hash.get(cesta) }));
  });
  await zahrej(prostredie, polozky.map((polozka) => polozka.poziadavka));
  const metriky = await zataz(prostredie, volby, (i) => (polozky[i % polozky.length] as (typeof polozky)[number]).poziadavka, statusKontrola(200, (i) => polozky[i % polozky.length]?.hash));
  const p99 = metriky.zataz?.latencia.p99 ?? 0;
  const kriteria = [
    ...kriteriaZataze(metriky),
    k('0 čítaní objektov z R2 (teplá Cache API)', metriky.r2.objekty === 0, metriky.r2.objekty),
    k('manifest z R2 raz za 60 s, ≤ 1 na súbežnú požiadavku', metriky.r2.manifest <= stropManifestu(2, volby), metriky.r2.manifest),
  ];
  // Latencia je lokálne len informatívna: chvost určuje Miniflare (GC, pamäť), nie náš kód – aj prázdna požiadavka T00
  // ho má. Výkon stráži index CPU. / Local latency is informative only: the Miniflare stack sets the tail, even for T00.
  const t00 = predosle.get('T00')?.metriky.zataz?.latencia.p99;
  return vysledok('T01', 'bežné zobrazenia (HTML + CSS témy + obrázky, 2 portály)', metriky, kriteria, [
    `p99 ${p99} ms (cieľ R4 ≤ 50 ms; lokálne informatívne${t00 === undefined ? '' : `, prázdna požiadavka T00 má p99 ${t00} ms`})`,
  ]);
};

/** Strop CPU na požiadavku verejného Workera (packages/verejna/wrangler.jsonc, limits.cpu_ms). / The CPU limit. */
const LIMIT_CPU_MS = 50;

/**
 * T01b (Strážca L-I4, S1; ADR-0019, bod 9) – dva portály s manifestom na hranici limitov tlače: v1 (1 000 ciest, takmer
 * 256 KiB) a v2 (1 000 ciest a zvyšok 256 KiB vo variantoch dní, teda najviac položiek). Studená požiadavka (manifest
 * z R2, overenie a parsovanie) sa zmestí do stropu CPU a bežné zobrazenia stránok idú z teplej cache.
 * Portals whose v1 and v2 manifests sit at the print limits: the cold request fits the CPU limit, views stay cached.
 */
export const t01b: Scenar = async (prostredie, volby, predosle) => {
  const kriteria: Kriterium[] = [];
  const poznamky: string[] = [];
  const zobrazenia: { readonly poziadavka: Poziadavka; readonly hash: string | undefined }[][] = [];
  for (const slug of ['limity', 'limity-dni']) {
    const p = portal(prostredie, slug);
    const ciest = p.hash.size;
    const variantov = [...p.dni.values()].reduce((spolu, stranky) => spolu + stranky.length, 0);
    const bajty = p.manifest.length;
    // Studená požiadavka: prvá na portál v tomto izoláte – manifest z R2 a jeho parsovanie. / The cold request.
    const prva = p.stranky.at(-1) ?? '/';
    let studena: Odpoved | null = null;
    const merStudena = await meraj(prostredie, async () => {
      studena = await posli(prostredie.ciel, get(p, prva));
      return { zataz: null, poziadavky: 1 };
    });
    const studenaOk = studena !== null && statusKontrola(200, () => p.hash.get(prva))(studena, 0) === null;
    kriteria.push(
      k(`${slug}: manifest na limitoch – ${LIMITY_TLACE.cesty} ciest, ≤ ${LIMITY_TLACE.manifest} B`, ciest === LIMITY_TLACE.cesty && bajty <= LIMITY_TLACE.manifest && bajty > 0.99 * LIMITY_TLACE.manifest, `${ciest} ciest, ${variantov} variantov, ${bajty} B`),
      k(`${slug}: studená požiadavka – 200 so správnym telom (manifest z R2 prijatý)`, studenaOk, studena === null ? '–' : (studena as Odpoved).status),
      k(`${slug}: studená požiadavka – manifest z R2 raz`, merStudena.r2.manifest === 1, merStudena.r2.manifest),
    );
    // CPU len v skripte lab (rýchla sada CPU neposudzuje – audit S9). / CPU only in the lab script.
    const cpuStudena = merStudena.cpuWorkeraNaPoziadavkuMs;
    if (!volby.rychla && cpuStudena !== null) kriteria.push(k(`${slug}: studená požiadavka – CPU Workera ≤ ${LIMIT_CPU_MS} ms (limits.cpu_ms)`, cpuStudena <= LIMIT_CPU_MS, `${cpuStudena} ms`));
    poznamky.push(`${slug}: studená požiadavka, CPU Workera ${cpuStudena ?? '–'} ms (vrátane HTTP a vstupu Miniflare)`);
    const stranky = volby.rychla ? p.stranky.slice(-50) : p.stranky;
    zobrazenia.push(stranky.map((cesta) => ({ poziadavka: get(p, cesta), hash: p.hash.get(cesta) })));
  }
  // Striedavo oba portály. / Both portals in turn.
  const [v1 = [], v2 = []] = zobrazenia;
  const polozka = (i: number) => (i % 2 === 0 ? v1 : v2)[Math.floor(i / 2) % (i % 2 === 0 ? v1 : v2).length] as (typeof v1)[number];
  await zahrej(prostredie, zobrazenia.flat().map(({ poziadavka }) => poziadavka));
  const metriky = await zataz(prostredie, volby, (i) => polozka(i).poziadavka, statusKontrola(200, (i) => polozka(i).hash));
  kriteria.push(
    ...kriteriaZataze(metriky),
    k('0 čítaní objektov z R2 (teplá Cache API)', metriky.r2.objekty === 0, metriky.r2.objekty),
    k('manifest z R2 raz za 60 s, ≤ 1 na súbežnú požiadavku', metriky.r2.manifest <= stropManifestu(2, volby), metriky.r2.manifest),
  );
  const t01 = predosle.get('T01')?.metriky.cpuWorkeraNaPoziadavkuMs;
  const teplo = metriky.cpuWorkeraNaPoziadavkuMs;
  if (!volby.rychla && t01 && teplo !== null) kriteria.push(k('CPU ≤ 1,2 × T01', teplo <= 1.2 * t01, `${teplo} ms vs. T01 ${t01} ms`));
  return vysledok('T01b', 'manifest v1 a v2 na hranici limitov – studená požiadavka a zobrazenia', metriky, kriteria, poznamky);
};

/**
 * T01c (ADR-0019, I11) – Worker v kroku 1 nasadenia s manifestom v2: portál má variant aj pre dnešok, web napriek tomu
 * podáva základné stránky a objekt variantu nikdy nečíta; deň sa nedá vynútiť ani adresou či dotazom.
 * Rollout step 1: the manifest has a variant for today, yet the base pages are served and no variant is ever read.
 */
export const t01c: Scenar = async (prostredie, volby) => {
  const p = portal(prostredie, 'varianty');
  const dnes = bratislavskyDen(Date.now()) ?? '';
  const denne = p.dni.get(dnes) ?? [];
  const metriky = await zataz(prostredie, volby, (i) => get(p, `${denne[i % denne.length] ?? '/'}${i % 2 === 0 ? '' : `?den=${dnes}`}`), statusKontrola(200, (i) => p.hash.get(denne[i % denne.length] ?? '/')));
  const adresa = await posli(prostredie.ciel, get(p, `/.prometeum/den/${dnes}/`));
  const { kluce } = await prostredie.stav();
  const citane = Object.keys(kluce).filter((kluc) => p.klucDni.has(kluc));
  return vysledok('T01c', 'manifest v2 s variantmi dňa – krok 1 podáva základné stránky', metriky, [
    k('manifest v2 má varianty pre dnešok', denne.length > 0, `${dnes}: ${denne.length} stránok, spolu ${p.dni.size} dní`),
    ...kriteriaZataze(metriky),
    k('0 čítaní objektov variantov', citane.length === 0, citane.length),
    k('interný kľúč dňa nie je adresa', adresa.status === 404, adresa.status),
  ]);
};

/** T02 – náhodné dotazy (obchádzanie cache): dotaz sa nikdy nepoužije, telo = kanonická stránka. / Random queries. */
export const t02: Scenar = async (prostredie, volby, predosle) => {
  const p = portal(prostredie, 'kniznica');
  await zahrej(prostredie, p.stranky.map((cesta) => get(p, cesta)));
  const parametre = ['r', 'fbclid', 'utm_source', 'q'];
  const metriky = await zataz(
    prostredie,
    volby,
    (i) => get(p, `${p.stranky[i % p.stranky.length]}?${parametre[i % parametre.length]}=${nahodne()}&_=${i}`),
    statusKontrola(200, (i) => p.hash.get(p.stranky[i % p.stranky.length] ?? '')),
  );
  const kriteria = [...kriteriaZataze(metriky), k('0 čítaní objektov z R2 (dotaz nie je v kľúči)', metriky.r2.objekty === 0, metriky.r2.objekty)];
  const t01 = predosle.get('T01')?.metriky.cpuWorkeraNaPoziadavkuMs;
  const t02 = metriky.cpuWorkeraNaPoziadavkuMs;
  if (!volby.rychla && t01 && t02 !== null) kriteria.push(k('CPU ≤ 1,2 × T01', t02 <= 1.2 * t01, `${t02} ms vs. T01 ${t01} ms`));
  return vysledok('T02', 'náhodné dotazy (?r=…, ?fbclid=…) – cache sa nedá obísť', metriky, kriteria);
};

/** T03 – náhodné cesty na platnom portáli: 404 portálu v jazyku predpony, 0 operácií R2. / Random paths. */
export const t03: Scenar = async (prostredie, volby) => {
  const p = portal(prostredie, 'kniznica');
  // Tvar a jazyk závisia len od indexu (kontrola ich vie zopakovať), náhodný je len text. / Shape from the index.
  const tvar = (i: number): number => Math.floor(i / 3) % 5;
  const jazyk = (i: number): string => (tvar(i) === 3 ? 'sk' : (['sk', 'cs', 'en'][i % 3] as string));
  const cesta = (i: number): string => {
    if (tvar(i) === 3) return `/o/${createHash('sha256').update(nahodne()).digest('hex')}.css`;
    const predpona = jazyk(i) === 'sk' ? '' : `/${jazyk(i)}`;
    return `${predpona}${[`/${nahodne()}/`, `/${nahodne()}`, `/${nahodne()}/${nahodne(6)}/`, '', `/${nahodne()}.html`][tvar(i)] ?? ''}`;
  };
  await zahrej(prostredie, ['/nic/', '/cs/nic/', '/en/nic/'].map((c) => get(p, c)));
  const metriky = await zataz(prostredie, volby, (i) => get(p, cesta(i)), statusKontrola(404, (i) => p.nenajdene.get(jazyk(i))));
  return vysledok('T03', 'náhodné cesty na platnom portáli (404 portálu)', metriky, [
    ...kriteriaZataze(metriky),
    k('0 operácií R2 pre kľúč mimo manifestu', metriky.r2.objekty === 0, metriky.r2.objekty),
  ]);
};

/** T04 – náhodné hostiteľské mená: všeobecná 404, rovnaké telo, 0 R2, plochá pamäť. / Random host names. */
export const t04: Scenar = async (prostredie, volby, predosle) => {
  const referencia = hashTela(await posli(prostredie.ciel, { hostitel: `${nahodne()}.prometeum.app`, cesta: '/' }));
  const metriky = await zataz(prostredie, volby, () => ({ hostitel: `${nahodne(10)}.prometeum.app`, cesta: '/' }), statusKontrola(404, () => referencia));
  const kriteria = [...kriteriaZataze(metriky), k('0 operácií R2', metriky.r2.get === 0, metriky.r2.get)];
  // Pamäť: workerd pod Miniflare rastie aj pri prázdnej požiadavke (réžia simulátora), preto rast na požiadavku
  // porovnávame s T00 z toho istého behu. / workerd grows even on the empty request, so compare with T00.
  const t00 = predosle.get('T00')?.metriky;
  const naPoziadavku = (m: Metriky | undefined): number | null => (m && m.rssKoniecKb !== null && m.rssZaciatokKb !== null && m.poziadavky > 0 ? (m.rssKoniecKb - m.rssZaciatokKb) / m.poziadavky : null);
  const rast = naPoziadavku(metriky);
  const zaklad = naPoziadavku(t00);
  if (!volby.rychla && rast !== null && zaklad !== null) {
    kriteria.push(k('rast pamäte na požiadavku ≤ 2 × prázdna požiadavka T00 + 2 kB (žiadny stav podľa hostiteľa)', rast <= 2 * Math.max(0, zaklad) + 2, `${rast.toFixed(2)} kB vs. T00 ${zaklad.toFixed(2)} kB`));
  }
  return vysledok('T04', 'náhodné hostiteľské mená <náhodné>.prometeum.app', metriky, kriteria, [
    'V ostrej prevádzke náhodné meno zastaví už DNS (presné záznamy, ADR-0017) – Worker sa nespustí; lokálne overujeme správanie Workera, keby záznam „*“ niekto vrátil.',
  ]);
};

interface Pripad {
  readonly nazov: string;
  readonly poslat: () => Promise<{ status: number; ms: number; hlavicky?: Odpoved['hlavicky'] }>;
  readonly ocakavane: readonly number[];
}

/** Statusy, ktoré nevracia náš Worker, ale workerd pred ním (v produkcii okraj Cloudflaru). / Pre-Worker rejections. */
const PRED_WORKEROM = new Set([0, 400, 413, 414, 431]);

async function pripady(prostredie: Prostredie, zoznam: readonly Pripad[], limitMs: number | null): Promise<{ metriky: Metriky; kriteria: Kriterium[]; zle: string[]; statusy: string[] }> {
  const zle: string[] = [];
  const statusy: string[] = [];
  let maxMs = 0;
  const metriky = await meraj(prostredie, async () => {
    for (const pripad of zoznam) {
      const odpoved = await pripad.poslat();
      maxMs = Math.max(maxMs, odpoved.ms);
      statusy.push(`${pripad.nazov} → ${odpoved.status} (${Math.round(odpoved.ms)} ms)`);
      if (!pripad.ocakavane.includes(odpoved.status)) zle.push(`${pripad.nazov}: ${odpoved.status}`);
      else if (!PRED_WORKEROM.has(odpoved.status) && odpoved.hlavicky && !hlavickyOk({ hlavicky: odpoved.hlavicky })) zle.push(`${pripad.nazov}: hlavičky`);
    }
    return { zataz: null, poziadavky: zoznam.length };
  });
  return {
    metriky,
    zle,
    statusy,
    kriteria: [
      k('každý prípad má očakávaný status (nikdy 500) a hlavičky', zle.length === 0, zle.length === 0 ? `${zoznam.length} prípadov` : zle.join('; ')),
      // Absolútny čas len v dlhom behu; rýchla sada beží súbežne s inými testami (časy ako pomer, audit S9).
      ...(limitMs === null ? [] : [k(`najpomalší prípad ≤ ${limitMs} ms`, maxMs <= limitMs, `${Math.round(maxMs)} ms`)]),
      k('0 čítaní objektov z R2', metriky.r2.objekty === 0, metriky.r2.objekty),
    ],
  };
}

/** T06 – obrie URL (cesta 256/257 znakov, 16 KB, 100 KB; dotaz 64 KB). / Huge URLs. */
export const t06: Scenar = async (prostredie, volby) => {
  const p = portal(prostredie, 'kniznica');
  await zahrej(prostredie, [get(p, '/'), get(p, '/novinky/'), get(p, '/nic/')]);
  const cez = (cesta: string, ocakavane: readonly number[]): Pripad => ({ nazov: `${cesta.slice(0, 24)}… (${cesta.length} B)`, ocakavane, poslat: () => posli(prostredie.ciel, get(p, cesta)) });
  const { metriky, kriteria, statusy } = await pripady(
    prostredie,
    [
      cez(`/${'a'.repeat(255)}`, [404]),
      cez(`/${'a'.repeat(256)}`, [404]),
      cez(`/${'a/'.repeat(8 * 1024)}`, [404, 414]),
      cez(`/${'a'.repeat(100 * 1024)}`, [0, 400, 404, 414, 431]),
      cez(`/?${'q='.repeat(32 * 1024)}`, [200, 414, 431]),
      cez(`/novinky/?${'x'.repeat(8000)}`, [200]),
    ],
    volby.rychla ? null : 2000,
  );
  return vysledok('T06', 'obrie URL – cesta 256 / 257 / 16 KB / 100 KB, dotaz 64 KB (zadanie: časť „T13“)', metriky, kriteria, statusy);
};

/** T07 – obrie hlavičky (100 × 1 KB, Accept-Language 8 KB, 64 KB) a krátka záťaž so 100 hlavičkami. / Huge headers. */
export const t07: Scenar = async (prostredie, volby) => {
  const p = portal(prostredie, 'kniznica');
  const sto = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`X-Lab-${i}`, 'v'.repeat(1024)]));
  const jazyky = { 'Accept-Language': Array.from({ length: 800 }, (_, i) => `sk;q=0.${i % 10}`).join(',').slice(0, 8192) };
  const s = (nazov: string, hlavicky: Record<string, string>, ocakavane: readonly number[]): Pripad => ({ nazov, ocakavane, poslat: () => posli(prostredie.ciel, get(p, '/', { hlavicky })) });
  const { metriky: m1, kriteria, statusy } = await pripady(
    prostredie,
    [s('100 hlavičiek × 1 KB', sto, [200, 431]), s('Accept-Language 8 KB, 800 × q', jazyky, [200]), s('1 hlavička 64 KB', { 'X-Lab': 'v'.repeat(64 * 1024) }, [0, 200, 400, 431]), s('1 000 krátkych hlavičiek', Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`X-${i}`, '1'])), [0, 200, 400, 431])],
    volby.rychla ? null : 2000,
  );
  // Krátko a pomalšie: 100 KB hlavičiek na požiadavku nafúkne pamäť workerd (réžia Miniflare, nie náš kód).
  const pomalsie = { ...volby, rychlost: Math.max(1, Math.round(volby.rychlost / 4)) };
  const metriky = await zataz(prostredie, pomalsie, () => get(p, '/', { hlavicky: { ...sto, ...jazyky } }), statusKontrola(200, () => p.hash.get('/')), volby.trvanieMs / 2);
  return vysledok('T07', 'obrie hlavičky (100 × 1 KB, Accept-Language 8 KB, 64 KB) + záťaž so 100 hlavičkami', metriky, [...kriteria, ...kriteriaZataze(metriky)], [`sekvencia prípadov: ${m1.poziadavky} požiadaviek`, ...statusy]);
};

/** T09 – najhoršie vstupy: v procese (ReDoS, O(n²)) aj cez HTTP (%, Unicode, ., .., dlhé mená). / Worst inputs. */
export const t09: Scenar = async (prostredie, volby) => {
  const p = portal(prostredie, 'kniznica');
  const register = await registerLaboratoria();
  const kniznica = register.portals.find((x) => x.slug === 'kniznica');
  if (!kniznica) throw new Error('register laboratória bez kniznice');
  const sondy = sondyFunkcii({ register, manifest: manifestPreT09(p.manifest, kniznica) });
  const prehliadka = await prehliadkaRegExp(volby.rychla ? 8192 : 65_536);
  await zahrej(prostredie, [get(p, '/'), get(p, '/nic/')]);
  const cesta = (c: string, ocakavane: readonly number[]): Pripad => ({ nazov: `cesta ${JSON.stringify(c.slice(0, 40))}`, ocakavane, poslat: () => posli(prostredie.ciel, get(p, c)) });
  const surovo = (nazov: string, bajty: Uint8Array, ocakavane: readonly number[]): Pripad => ({
    nazov,
    ocakavane,
    poslat: async () => {
      const odpoved = await posliSurovo(prostredie.ciel, { hostitel: p.hostitel, cesta: bajty });
      const hlavicky = Object.fromEntries(odpoved.hlavicky.split('\r\n').slice(1).map((riadok) => [riadok.slice(0, riadok.indexOf(':')).toLowerCase(), riadok.slice(riadok.indexOf(':') + 1).trim()]));
      return { status: odpoved.status, ms: odpoved.ms, hlavicky };
    },
  });
  const hostitel = (h: string, ocakavane: readonly number[]): Pripad => ({ nazov: `hostiteľ ${JSON.stringify(h.slice(0, 40))}`, ocakavane, poslat: () => posli(prostredie.ciel, { hostitel: h, cesta: '/' }) });
  const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);
  const css = p.objekty.find((x) => x.endsWith('.css')) ?? '/o/x.css';
  const zoznam: Pripad[] = [
    cesta('/%2e%2e/%2e%2e/etc/passwd', [404]),
    cesta('/..%2f..%2fmanifest.json', [404]),
    cesta('/%00', [404]),
    cesta('/%', [400, 404]),
    cesta(`/${'%'.repeat(1000)}`, [400, 404]),
    cesta('/./', [200, 301, 404]),
    cesta('/../', [200, 301, 400, 404]),
    cesta('//', [404]),
    cesta('//novinky//', [404]),
    cesta('/.env', [404]),
    cesta('/o/../manifest.json', [404]),
    cesta('/kniznica/manifest.json', [404]),
    cesta(`${css}/..`, [404]),
    cesta(`${css}%00`, [404]),
    cesta('/NOVINKY', [301]),
    cesta('/novinky/index.html', [301]),
    cesta('/sk/novinky/', [301]),
    cesta('/SK/Novinky?fbclid=1', [301]),
    cesta(`/${'a/'.repeat(127)}`, [404]),
    surovo('UTF-8 „/čítanie/“', utf8('/čítanie/'), [400, 404]),
    surovo('bidi U+202E', utf8('/‮/'), [400, 404]),
    surovo('ligatúra U+FB01', utf8('/ﬁ/'), [400, 404]),
    surovo('NFD „c + ˇ“', utf8('/čitanie/'), [400, 404]),
    surovo('neplatné UTF-8 0x80 0xff', Uint8Array.from([0x2f, 0x80, 0xff, 0x2f]), [400, 404]),
    surovo('nulová šírka U+200B', utf8('/novinky​/'), [400, 404]),
    hostitel(`${'a'.repeat(63)}.prometeum.app`, [404]),
    hostitel(`${'a'.repeat(64)}.prometeum.app`, [421]),
    hostitel(`${'a.'.repeat(120)}prometeum.app`, [421]),
    hostitel('KNIZNICA.PROMETEUM.APP', [200]),
    hostitel('kniznica.prometeum.app.', [301]),
    hostitel('kniznica.prometeum.app:8443', [301]),
    hostitel('xn--kninica-2xa.prometeum.app', [404]),
    hostitel('[::1]', [421]),
    hostitel('127.0.0.1', [421]),
    hostitel('prometeum.app.evil.example', [421]),
    hostitel('kniznica.prometeum.app@evil.example', [400, 421]),
    hostitel('www.prometeum.app', [301]),
  ];
  const http = await pripady(prostredie, zoznam, volby.rychla ? null : 250);
  const zleSondy = sondy.filter((sonda) => !sonda.ok);
  return {
    ...vysledok('T09', 'najhoršie vstupy – ReDoS a O(n²) v procese, %, Unicode, bodky a dlhé mená cez HTTP', http.metriky, [
      k('funkcie cesty a brány: čas procesora t(4n)/t(n) ≤ 8 (4n = 10⁵)', zleSondy.length === 0, zleSondy.length === 0 ? `${sondy.length} sond, najväčší pomer ${Math.max(...sondy.map((s) => s.pomer))}` : JSON.stringify(zleSondy)),
      k('žiadny literál RegExp nerastie nadlineárne', prehliadka.podozrive.length === 0, prehliadka.podozrive.length === 0 ? `${prehliadka.vyrazov} výrazov × ${prehliadka.vstupov / Math.max(1, prehliadka.vyrazov)} vstupov` : JSON.stringify(prehliadka.podozrive)),
      ...http.kriteria,
    ]),
    poznamky: [...sondy.map((s) => `${s.nazov}: n ${s.tnMs} ms, 4n ${s.t4nMs} ms (pomer ${s.pomer})`), ...http.statusy],
  };
};

/**
 * T13 (R4) – súbežné čítania R2: 200 súbežných GET studenej stránky odpovie správne a každý číta najviac raz (V-1, žiadne
 * zlučovanie); druhá vlna = 0 čítaní; tisíc neznámych ciest = 0. / Concurrent cold reads, then no reads at all.
 */
export const t13: Scenar = async (prostredie, volby) => {
  const p = portal(prostredie, 'subeh');
  const cesta = '/novinky/';
  const naraz = volby.rychla ? 100 : 200;
  const neznamych = volby.rychla ? 300 : 1000;
  const davkou = 50;
  const zle: string[] = [];
  let druhaVlna = 0;
  const metriky = await meraj(prostredie, async () => {
    const vlna = async (): Promise<number> => {
      const pred = (await prostredie.stav()).get;
      const odpovede = await Promise.all(Array.from({ length: naraz }, () => posli(prostredie.ciel, get(p, cesta))));
      for (const odpoved of odpovede) if (odpoved.status !== 200 || hashTela(odpoved) !== p.hash.get(cesta)) zle.push(`status ${odpoved.status}`);
      return (await prostredie.stav()).get - pred;
    };
    // Oneskorené R2, aby sa čítania naozaj prekryli. / A delayed R2, so that the reads really overlap.
    try {
      await prostredie.nastav({ oneskorenieR2Ms: 300 });
      await vlna();
    } finally {
      await prostredie.nastav({});
    }
    druhaVlna = await vlna();
    for (let i = 0; i < neznamych; i += davkou) {
      const davka = await Promise.all(Array.from({ length: Math.min(davkou, neznamych - i) }, (_, j) => posli(prostredie.ciel, get(p, `/x${i + j}-${nahodne(6)}/`))));
      for (const odpoved of davka) if (odpoved.status !== 404) zle.push(`neznáma ${odpoved.status}`);
    }
    return { zataz: null, poziadavky: 2 * naraz + neznamych };
  });
  const kluc = p.kluce.get(cesta) ?? '';
  const objektov = metriky.r2.kluce[kluc] ?? 0;
  const ine = Object.entries(metriky.r2.kluce).filter(([x]) => x !== kluc && !x.endsWith('/manifest.json')).reduce((a, [, n]) => a + n, 0);
  return vysledok('T13', `R2: 2 × ${naraz} súbežných GET studenej stránky a ${neznamych} neznámych ciest (R4 T13)`, metriky, [
    k('všetky odpovede správne', zle.length === 0, zle.length === 0 ? `${2 * naraz + neznamych} odpovedí` : zle.slice(0, 5).join('; ')),
    k('studená stránka: najviac 1 čítanie R2 na súbežnú požiadavku', objektov >= 1 && objektov <= naraz, objektov),
    k('studený manifest: najviac 1 čítanie R2 na súbežnú požiadavku', metriky.r2.manifest >= 1 && metriky.r2.manifest <= naraz, metriky.r2.manifest),
    k('druhá vlna: 0 čítaní R2', druhaVlna === 0, druhaVlna),
    k(`neznáme cesty: 404 portálu číta z R2 len prvá dávka (≤ ${davkou})`, ine <= davkou, ine),
  ]);
};

/** T21 – dvaja hostitelia, tie isté cesty: nikdy cudzie telo (Cache API podľa hostiteľa). / Two hosts. */
export const t21: Scenar = async (prostredie, volby) => {
  const a = portal(prostredie, 'kniznica');
  const b = portal(prostredie, 'galeria');
  const cesty = ['/', '/en/', '/novinky/', '/en/novinky/', '/nic/', '/en/nic/'];
  const ocakavany = (p: PortalLabu, cesta: string): string | undefined => p.hash.get(cesta) ?? p.nenajdene.get(cesta.startsWith('/en/') ? 'en' : 'sk');
  const poradie = cesty.flatMap((cesta) => [a, b].map((p) => ({ p, cesta })));
  const metriky = await zataz(
    prostredie,
    volby,
    (i) => {
      const { p, cesta } = poradie[i % poradie.length] as (typeof poradie)[number];
      return get(p, cesta);
    },
    (odpoved, i) => {
      const { p, cesta } = poradie[i % poradie.length] as (typeof poradie)[number];
      return hashTela(odpoved) === ocakavany(p, cesta) ? null : `cudzie-telo.${p.slug}`;
    },
  );
  const krizom = await posli(prostredie.ciel, get(b, a.objekty.find((x) => x.endsWith('.css')) ?? '/o/x.css'));
  return vysledok('T21', 'dvaja hostitelia, tie isté cesty – nikdy cudzie telo', metriky, [...kriteriaZataze(metriky), k('objekt iného portálu = 404', krizom.status === 404, krizom.status)]);
};

const ZLE_PORTALY = ['zlyjson', 'cudzi', 'prazdny', 'velky', 'zlacesta', 'zlyden'] as const;

/** T22 – zlý manifest (nečitateľný, cudzí, chýbajúci, priveľký, zlá cesta, deň mimo okna) a poškodené objekty: fail closed. / Bad manifests. */
export const t22: Scenar = async (prostredie, volby) => {
  const kniznica = portal(prostredie, 'kniznica');
  const css = kniznica.objekty.find((x) => x.endsWith('.css')) ?? '/o/x.css';
  const host = (slug: string): string => `${slug}.prometeum.app`;
  const cesty = ['/', '/novinky/', '/cs/', css];
  const zle: string[] = [];
  const kontrola503 = (odpoved: Odpoved): string | null => {
    if (odpoved.status !== 503) return `status.${odpoved.status}`;
    if (odpoved.hlavicky['retry-after'] !== '120' || odpoved.hlavicky['cache-control'] !== 'no-store' || !hlavickyOk(odpoved)) return 'hlavicky503';
    return null;
  };
  const sekvencia = await meraj(prostredie, async () => {
    for (const slug of ZLE_PORTALY) {
      for (const cesta of cesty) {
        const chyba = kontrola503(await posli(prostredie.ciel, get(host(slug), cesta)));
        if (chyba) zle.push(`${slug}${cesta}: ${chyba}`);
      }
    }
    for (const cesta of ['/', '/novinky/', css]) {
      const chyba = kontrola503(await posli(prostredie.ciel, get(host('poskodeny'), cesta)));
      if (chyba) zle.push(`poskodeny${cesta}: ${chyba}`);
    }
    const nenajdena = await posli(prostredie.ciel, get(host('poskodeny'), '/nic/'));
    if (nenajdena.status !== 404 || nenajdena.telo.includes('poskoden')) zle.push(`poskodeny/nic/: ${nenajdena.status}`);
    return { zataz: null, poziadavky: ZLE_PORTALY.length * cesty.length + 4 };
  });
  const objektyZlych = Object.entries(sekvencia.r2.kluce).filter(([kluc]) => ZLE_PORTALY.some((slug) => kluc.startsWith(`${slug}/o/`)));
  const vsetky = [...ZLE_PORTALY, 'poskodeny'];
  const metriky = await zataz(
    prostredie,
    volby,
    (i) => get(host(vsetky[i % vsetky.length] as string), cesty[Math.floor(i / vsetky.length) % cesty.length] as string),
    (odpoved) => (odpoved.status === 503 ? null : `status.${odpoved.status}`),
    volby.rychla ? volby.trvanieMs : volby.trvanieMs / 2,
  );
  const manifesty = Object.entries(metriky.r2.kluce).filter(([kluc]) => kluc.endsWith('/manifest.json'));
  const strop = Math.ceil((metriky.zataz?.trvanieMs ?? 0) / 10_000) + 1;
  return vysledok('T22', 'zlý manifest a poškodené objekty – fail closed (503), nikdy cudzí či poškodený obsah', metriky, [
    k('nečitateľný, cudzí, chýbajúci, priveľký manifest, zlá cesta a zlý deň → 503 s hlavičkami; poškodený objekt → 503', zle.length === 0, zle.length === 0 ? `${sekvencia.poziadavky} prípadov` : zle.join('; ')),
    k('bez platného manifestu 0 čítaní objektov', objektyZlych.length === 0, objektyZlych.length === 0 ? 0 : JSON.stringify(Object.fromEntries(objektyZlych))),
    ...kriteriaZataze(metriky, false),
    k('pod záťažou manifest z R2 ≤ 1 na portál a 10 s (odklad)', manifesty.every(([, n]) => n <= strop), JSON.stringify(Object.fromEntries(manifesty))),
  ]);
};

/** T15 – výnimka v ASSETS (brána) a ASSETS + R2 naraz: trojjazyčná 500 / textová 503 bez detailov. / ASSETS faults. */
export const t15: Scenar = async (prostredie) => {
  const p = portal(prostredie, 'vypadok');
  const zle: string[] = [];
  const metriky = await meraj(prostredie, async () => {
    const tepla = await posli(prostredie.ciel, get(p, '/'));
    if (tepla.status !== 200) zle.push(`príprava ${tepla.status}`);
    try {
      await prostredie.nastav({ vypadokAssets: true });
      const brana = await posli(prostredie.ciel, get('prometeum.app', '/'));
      const text = brana.telo.toString('utf8');
      if (brana.status !== 500 || !hlavickyOk(brana) || brana.hlavicky['cache-control'] !== 'no-store' || /error|stack|laboratorium|at \w/i.test(text) || !/Nastala chyba/.test(text)) zle.push(`brána ${brana.status}`);
      await prostredie.nastav({ vypadokAssets: true, vypadokR2: true });
      const nedostupna = await posli(prostredie.ciel, get(p, '/en/casopis/'));
      if (nedostupna.status !== 503 || !String(nedostupna.hlavicky['content-type']).startsWith('text/plain') || nedostupna.hlavicky['retry-after'] !== '120' || !hlavickyOk(nedostupna)) zle.push(`503 bez statickej stránky ${nedostupna.status}`);
    } finally {
      await prostredie.nastav({});
    }
    return { zataz: null, poziadavky: 3 };
  });
  return vysledok('T15', 'výnimka v ASSETS a R2 – 500 a 503 bez technických detailov, plné hlavičky', metriky, [k('500 brány a textová 503 podľa ADR-0013/0016', zle.length === 0, zle.length === 0 ? 'áno' : zle.join('; '))]);
};

/** T20 – výpadok a oneskorenie R2: cache ide ďalej, studené 503 bez zahlcovania R2, limit 1,5 s, záloha. / R2 faults. */
export const t20: Scenar = async (prostredie, volby) => {
  const p = portal(prostredie, 'vypadok');
  const zle: string[] = [];
  const poznamky: string[] = [];
  let oneskorenieMs = 0;
  const je503 = (odpoved: Odpoved): boolean => odpoved.status === 503 && odpoved.hlavicky['retry-after'] === '120' && odpoved.hlavicky['cache-control'] === 'no-store' && hlavickyOk(odpoved);
  const metriky = await meraj(prostredie, async () => {
    let poziadavky = 0;
    const g = async (cesta: string, slug = p): Promise<Odpoved> => {
      poziadavky += 1;
      return posli(prostredie.ciel, get(slug, cesta));
    };
    try {
      if ((await g('/')).status !== 200) zle.push('príprava /');
      await prostredie.nastav({ vypadokR2: true });
      const tepla = await g('/');
      if (tepla.status !== 200 || tepla.hlavicky['etag'] !== `"${p.hash.get('/')}"`) zle.push(`teplá stránka počas výpadku ${tepla.status}`);
      const pred = await prostredie.stav();
      for (let i = 0; i < 5; i += 1) if (!je503(await g('/novinky/'))) zle.push(`studená stránka počas výpadku #${i}`);
      const po = await prostredie.stav();
      const citani = (po.kluce[p.kluce.get('/novinky/') ?? ''] ?? 0) - (pred.kluce[p.kluce.get('/novinky/') ?? ''] ?? 0);
      if (citani > 1) zle.push(`R2 zahlcované: ${citani} čítaní jedného kľúča`);
      // Relatívne k vloženému oneskoreniu: Worker čaká limit 1,5 s, nie celé oneskorenie R2. / Relative to the delay.
      const vlozene = 3000;
      await prostredie.nastav({ oneskorenieR2Ms: vlozene });
      const pomala = await g('/maturanti/');
      oneskorenieMs = Math.round(pomala.ms);
      if (!je503(pomala) || pomala.ms < 1400 || pomala.ms >= vlozene) zle.push(`oneskorené R2: ${pomala.status} za ${Math.round(pomala.ms)} ms`);
      await prostredie.nastav({});
      if (!je503(await g('/novinky/'))) zle.push('odklad 10 s po chybe bez zálohy');
      if (!volby.rychla) {
        await cakaj(10_500);
        const obnovena = await g('/novinky/');
        if (obnovena.status !== 200 || hashTela(obnovena) !== p.hash.get('/novinky/')) zle.push(`obnova po odklade ${obnovena.status}`);
        poznamky.push(...(await zaloha(prostredie, zle, g)));
      }
    } finally {
      await prostredie.nastav({});
    }
    return { zataz: null, poziadavky };
  });
  return vysledok('T20', 'výpadok a oneskorenie R2 – teplé stránky idú, studené 503, limit 1,5 s, odklad, záloha', metriky, [
    k('správanie podľa ADR-0016 bod 6', zle.length === 0, zle.length === 0 ? `oneskorené R2 → 503 za ${oneskorenieMs} ms` : zle.join('; ')),
  ], poznamky);
};

/**
 * Záloha (len dlhý beh – čaká na čerstvosť manifestu 60 s): nová tlač stránky „/“ portálu zaloha, potom výpadok R2 →
 * podá sa posledná kópia (no-store, bez ETag). / Backup copy after a new print and an R2 outage (long run only).
 */
async function zaloha(prostredie: Prostredie, zle: string[], g: (cesta: string, p?: PortalLabu) => Promise<Odpoved>): Promise<string[]> {
  const p = portal(prostredie, 'zaloha');
  const stara = await g('/', p);
  await g('/novinky/', p);
  const zaciatok = Date.now();
  const nova = Buffer.concat([stara.telo, Buffer.from('\n<!-- laboratórium: nová tlač -->\n')]);
  const hash = createHash('sha256').update(nova).digest('hex');
  const manifest = JSON.parse(p.manifest) as { subory: Record<string, { hash: string; typ: string; velkost: number }> };
  manifest.subory['/'] = { hash, typ: 'html', velkost: nova.length };
  await prostredie.zapisDoR2(`zaloha/o/${hash}.html`, nova);
  await prostredie.zapisDoR2('zaloha/manifest.json', new TextEncoder().encode(JSON.stringify(manifest)));
  await cakaj(Math.max(0, 61_000 - (Date.now() - zaciatok)));
  await g('/novinky/', p);
  await prostredie.nastav({ vypadokR2: true });
  const zalozna = await g('/', p);
  if (zalozna.status !== 200 || zalozna.hlavicky['cache-control'] !== 'no-store' || zalozna.hlavicky['etag'] !== undefined || hashTela(zalozna) !== hashTela(stara)) {
    zle.push(`záloha: ${zalozna.status} ${String(zalozna.hlavicky['cache-control'])}`);
  }
  await prostredie.nastav({});
  return [`záloha po novej tlači a výpadku R2: ${zalozna.status}, Cache-Control ${String(zalozna.hlavicky['cache-control'])}, ETag ${zalozna.hlavicky['etag'] ?? 'žiadny'}`];
}

/**
 * CPU Workera bez réžie zásobníka: proces s naším izolátom, scenár − T00. / Worker CPU: our isolate's process minus T00.
 */
export function cistyCpu(scenar: VysledokScenara | undefined, t00: VysledokScenara | undefined): number | null {
  const a = scenar?.metriky.cpuWorkeraNaPoziadavkuMs;
  const b = t00?.metriky.cpuWorkeraNaPoziadavkuMs;
  return a === null || a === undefined || b === null || b === undefined ? null : Math.max(0, Math.round((a - b) * 10_000) / 10_000);
}

/** T35 – model nákladov z nameraných čísel najdrahšieho útoku (T02, T03, T04). / The cost model from measurements. */
export const t35: Scenar = async (_prostredie, _volby, predosle) => {
  const utoky = ['T02', 'T03', 'T04'].map((id) => predosle.get(id)).filter((x): x is VysledokScenara => x !== undefined);
  const t00 = predosle.get('T00');
  const ciste = utoky.map((u) => cistyCpu(u, t00));
  const hrube = utoky.map((u) => u.metriky.cpuWorkeraNaPoziadavkuMs);
  const r2 = utoky.map((u) => (u.metriky.poziadavky === 0 ? 0 : u.metriky.r2.get / u.metriky.poziadavky));
  const prazdne: Metriky = { zataz: null, poziadavky: 0, cpuMs: null, cpuNaPoziadavkuMs: null, cpuWorkeraNaPoziadavkuMs: null, generatorMs: 0, rssZaciatokKb: null, rssKoniecKb: null, r2: { get: 0, manifest: 0, objekty: 0, kluce: {} } };
  if (utoky.length === 0 || ciste.some((x) => x === null) || hrube.some((x) => x === null)) {
    return vysledok('T35', 'model nákladov útoku', prazdne, [k('namerané CPU útokov T02 – T04 a T00', false, 'chýba meranie')]);
  }
  const cisty = Math.max(...(ciste as number[]));
  const hruby = Math.max(...(hrube as number[]));
  const model = modelT35(cisty, Math.max(...r2));
  const horny = modelT35(hruby, Math.max(...r2));
  return {
    ...vysledok('T35', 'model nákladov útoku (1 IP na hranici 1 500/10 s; roj 1 000 IP × 10/s)', prazdne, [
      k('1 IP: ≤ 4 USD/deň (CPU Workera = scenár − T00)', model.jednaIp.ok, `${model.jednaIp.usdSpolu} USD/deň pri ${cisty} ms; hranica ${model.jednaIp.maxCpuMs} ms`),
      k('roj: obmedzený limitom V3 20 USD (+ ≤ 10 min oneskorenia)', true, `${model.roj.usdSpolu} USD/deň → upozornenie 10 USD za ${model.roj.hodinDoUpozornenia} h, limit za ${model.roj.hodinDoLimitu} h, +${model.roj.usdZaOneskorenie} USD`),
    ], [`horná hranica s celým CPU procesu Workera vrátane réžie (${hruby} ms/požiadavku): 1 IP ${horny.jednaIp.usdSpolu} USD/deň`]),
    t35: model,
  };
};

/** Poradie dlhého behu (skript `lab`). / The order of the long run. */
export const SCENARE: readonly (readonly [string, Scenar])[] = Object.freeze([
  ['T00', t00], ['T01', t01], ['T01b', t01b], ['T01c', t01c], ['T02', t02], ['T03', t03], ['T04', t04], ['T06', t06], ['T07', t07], ['T09', t09], ['T13', t13], ['T21', t21], ['T22', t22], ['T15', t15], ['T20', t20], ['T35', t35],
]);

/** Spustí scenáre v poradí a vráti výsledky. / Runs scenarios in order. */
export async function spustiScenare(prostredie: Prostredie, volby: VolbyBehu, ids: readonly string[], hlas: (vysledok: VysledokScenara) => void = () => {}): Promise<VysledokScenara[]> {
  const predosle = new Map<string, VysledokScenara>();
  for (const [id, scenar] of SCENARE) {
    if (!ids.includes(id)) continue;
    const v = await scenar(prostredie, volby, predosle);
    predosle.set(id, v);
    hlas(v);
  }
  return [...predosle.values()];
}
