// Poistka rozsahu Laboratória Prometea (ADR-0020, bod 3). Trieda R3. Laboratórium posiela požiadavky jedine cez
// posli() a posliSurovo() z tohto modulu a tie prijmú len cieľ, ktorý vznikol tu: workerd, ktorý poistka sama
// spustila (spustiWorkerd – createTestHarness z Wranglera) a ktorý preukázal kľúč behu, alebo server node:http, ktorý
// poistka sama vytvorila v tomto procese. Overenie workerd pred registráciou cieľa: adresa je loopback; na Linuxe
// patrí každý počúvajúci socket na porte potomkovi tohto procesu (/proc/net/tcp, tcp6 a /proc/<pid>/fd), až potom
// ide jediná požiadavka – náhodná výzva na riadiaceho hostiteľa – a odpoveď musí byť HMAC-SHA-256(kľúč behu, výzva)
// (porovnanie v konštantnom čase, bez presmerovania, do limitu). Kľúč behu (32 náhodných bajtov) dostane len ten
// workerd; po sieti ide až po overení. Meno sa preloží raz a všetky adresy musia byť loopback; spojenie ide na overenú
// IP (ochrana pred DNS rebinding), nikdy cez meno, proxy ani globálny fetch. Presmerovania sa nenasledujú, telo
// požiadavky ani prihlasovacie hlavičky laboratórium neposiela. Živý režim (skúšobná doména, V8) je zatiaľ zavretý:
// zoznam cieľov je prázdny a bez prepínača a súhlasu vlastníka v main sa nedá ani overiť. Neoprávnený zásah do
// cudzieho systému je trestný čin (§ 247 – 247d Trestného zákona SR) – poistka je preto aj právna ochrana.
// Scope guard of the Prometheum Laboratory: the only way to send a request. Targets are the workerd the guard started
// itself and that proved the per-run key (HMAC challenge; on Linux its listening socket must belong to a descendant
// process first), or an in-process node:http server the guard created. Names resolve once to loopback-only addresses
// and the connection uses the checked IP. No redirects are followed, no bodies or credentials are sent; live mode is
// closed (empty target list).
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { readFile, readdir, readlink } from 'node:fs/promises';
import http from 'node:http';
import { isIP, connect } from 'node:net';
import type { AddressInfo, LookupFunction } from 'node:net';
import type { TestHarness } from 'wrangler';
import { vsetciPotomkovia } from './meranie.ts';

/** User-Agent každej požiadavky laboratória (nedá sa zmeniť). / The fixed User-Agent of every request. */
export const USER_AGENT = 'PrometeumLaboratorium/1';

/**
 * Hostitelia živého režimu (skúšobná doména podľa V8). Prázdny – živé testy sú zakázané (rozhodnutie vlastníka V8).
 * Pridať cieľ smie len PR zlúčený vlastníkom (R3, Strážca). / Live targets; empty – live tests are not allowed.
 */
export const ZIVE_CIELE: readonly string[] = Object.freeze([]);

/** Najdlhšia platnosť súhlasu so živým testom (dni). / The longest validity of a live-test consent (days). */
export const MAX_PLATNOST_SUHLASU_DNI = 7;
/** Strop rýchlosti živého testu (požiadavky/s, analýza v3 kap. 5). / Live test rate cap (requests/s). */
export const MAX_ZIVA_RYCHLOST = 50;

// Hlavičky, ktoré by niesli prihlásenie alebo identitu – laboratórium nemá tokeny ani účty. Host a User-Agent
// nastavuje poistka sama. / Headers carrying credentials or identity; Host and User-Agent are set by the guard.
const ZAKAZANE_HLAVICKY = /^(?:host|user-agent|authorization|proxy-authorization|cookie|cookie2|x-api-key|x-auth-token|cf-access-[a-z-]*|cf-authorization|content-length|transfer-encoding|connection|expect|upgrade|te|trailer)$/i;
// Metódy z pevnej množiny – nie CONNECT (tunel cez proxy) ani TRACE. / A fixed set: never CONNECT or TRACE.
const METODY: ReadonlySet<string> = new Set(['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH']);
const MENO_HLAVICKY = /^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,128}$/;
// Hodnota hlavičky: viditeľné ASCII a medzera (bez CR, LF, NUL – žiadne vkladanie riadkov). / Visible ASCII only.
const HODNOTA = /^[\x20-\x7e]*$/;
const HOSTITEL = /^[\x21-\x7e]{1,1024}$/;
const PREDVOLENY_LIMIT_MS = 10_000;

/** Chyba poistky so stabilným kódom (do správ a testov). / A guard error with a stable code. */
export class ChybaPoistky extends Error {
  readonly kod: string;
  constructor(kod: string) {
    super(`Poistka laboratória: ${kod}`);
    this.name = 'ChybaPoistky';
    this.kod = kod;
  }
}

/** Overený cieľ – nepriehľadný objekt; skopírovaný či vyrobený mimo modulu neprejde. / An opaque checked target. */
export interface Ciel {
  readonly druh: 'lokalny';
  readonly ip: string;
  readonly port: number;
}

interface ZaznamCiela {
  readonly agent: http.Agent;
  zatvoreny: boolean;
}

const CIELE = new WeakMap<Ciel, ZaznamCiela>();

/** Preklad mena – vymeniteľný len v testoch (podvrh DNS). / Name resolution, replaceable in tests only. */
export type Preklad = (meno: string) => Promise<readonly { readonly address: string; readonly family: number }[]>;

const systemovyPreklad: Preklad = (meno) => lookup(meno, { all: true, verbatim: true });

/** Je adresa IP loopback? IPv4 127.0.0.0/8, IPv6 ::1 a ::ffff:127.x.y.z. / Is an IP address a loopback address? */
export function jeLoopback(ip: string): boolean {
  const verzia = isIP(ip);
  if (verzia === 4) return ip.startsWith('127.');
  if (verzia !== 6) return false;
  // Kanonický tvar IPv6 z parsera URL: [::1], mapovaná IPv4 127.x.y.z = [::ffff:7fxx:xxxx]. / Canonical IPv6.
  const kanonicka = URL.parse(`http://[${ip}]/`)?.hostname ?? '';
  return kanonicka === '[::1]' || /^\[::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}\]$/.test(kanonicka);
}

/**
 * Meno alebo IP → jedna overená IP loopbacku. Meno sa preloží raz; všetky adresy musia byť loopback, inak chyba
 * (meno, ktoré raz vedie na loopback a inokedy von, neprejde). / Name or IP → one checked loopback IP.
 */
export async function overLoopback(hostitel: string, preklad: Preklad = systemovyPreklad): Promise<string> {
  const holy = hostitel.startsWith('[') && hostitel.endsWith(']') ? hostitel.slice(1, -1) : hostitel;
  if (isIP(holy) !== 0) {
    if (!jeLoopback(holy)) throw new ChybaPoistky('ciel.nieJeLoopback');
    return holy;
  }
  if (!/^[A-Za-z0-9.-]{1,253}$/.test(holy)) throw new ChybaPoistky('ciel.zleMeno');
  let adresy: readonly { readonly address: string }[];
  try {
    adresy = await preklad(holy);
  } catch {
    throw new ChybaPoistky('ciel.menoSaNeprelozilo');
  }
  if (adresy.length === 0 || !adresy.every((adresa) => jeLoopback(adresa.address))) throw new ChybaPoistky('ciel.menoMimoLoopbacku');
  const [prva] = adresy;
  return (prva as { readonly address: string }).address;
}

function zaregistruj(ip: string, port: number): Ciel {
  const ciel: Ciel = Object.freeze({ druh: 'lokalny', ip, port });
  CIELE.set(ciel, { agent: new http.Agent({ keepAlive: true, maxSockets: 512, maxFreeSockets: 512 }), zatvoreny: false });
  return ciel;
}

/** Riadiaci hostiteľ vstupu Workera laboratória (RFC 2606 .invalid – nikde sa nepreloží). / The control host. */
export const RIADENIE = 'laboratorium.invalid';
/** Cesta výzvy identity na riadiacom hostiteľovi. / The identity challenge path on the control host. */
const CESTA_IDENTITY = '/identita';
/** Limit overenia identity – spustenie izolátu na pomalom stroji CI, nie meranie. / Identity check time limit. */
const LIMIT_OVERENIA_MS = 15_000;
/** Odpoveď na výzvu je 64 znakov hex; viac sa nečíta. / The challenge answer is 64 hex chars; no more is read. */
const MAX_ODPOVED_IDENTITY = 256;
const HEX_64 = /^[0-9a-f]{64}$/;

/** Server, ktorý laboratórium spustilo (createTestHarness z Wranglera). / A server started by the Laboratory. */
export interface SpustitelnyServer {
  listen(): Promise<{ url: URL }>;
  close(): Promise<void>;
}

/** Konfigurácia workerd: koreň relatívnych ciest a inline konfigurácia Wranglera (main, väzby, vars…). / Config. */
export interface KonfiguraciaWorkerd {
  readonly koren: string;
  readonly konfiguracia: Readonly<Record<string, unknown>>;
  /** Worker, ktorý hlavný volá cez väzbu služby (čítač R2); kľúč behu nedostane. / A Worker behind a service binding. */
  readonly sluzba?: Readonly<Record<string, unknown>>;
}

/** Overený workerd laboratória. / A verified Laboratory workerd. */
export interface SpustenyWorkerd {
  readonly ciel: Ciel;
  /**
   * Kľúč behu (64 hex) pre hlavičku riadiaceho hostiteľa – poistka ho vydá až po overení identity a platí len pre
   * tento proces workerd. / The run key for the control header, released only after the identity check.
   */
  readonly klucBehu: string;
  /** väzby Workera podľa mena, napr. zápis do lokálneho R2 čítača / a Worker's bindings, by its name */
  prostredie(meno: string): Promise<unknown>;
  zatvor(): Promise<void>;
}

/**
 * Voľby overenia servera. spustiWorkerd ich nemení; vymeniť ich môžu len testy, ktoré volajú overServer priamo
 * (test/support/podvrh.ts) – overServer cieľ nevytvára, takže ich výmena nič neoslabuje (Strážca R2-I3).
 * Server check options; spustiWorkerd never changes them. overServer yields no target, so tests may replace them.
 */
export interface VolbyOverenia {
  readonly vlastnikSocketu?: (port: number) => Promise<boolean>;
  readonly limitMs?: number;
}

/**
 * Inódy počúvajúcich socketov TCP (stav 0A) na porte z tabuľky /proc/net/tcp alebo /proc/net/tcp6.
 * Inodes of listening TCP sockets on a port from a /proc/net/tcp or tcp6 table.
 */
export function inodyPocuvajucich(tabulka: string, port: number): string[] {
  const vysledok: string[] = [];
  for (const riadok of tabulka.split('\n').slice(1)) {
    const stlpce = riadok.trim().split(/\s+/);
    const lokalna = /^[0-9A-Fa-f]{8,32}:([0-9A-Fa-f]{4})$/.exec(stlpce[1] ?? '');
    const inode = stlpce[9] ?? '';
    if (lokalna && stlpce[3] === '0A' && Number.parseInt(lokalna[1] as string, 16) === port && /^\d+$/.test(inode)) vysledok.push(inode);
  }
  return vysledok;
}

/**
 * Na Linuxe: každý počúvajúci socket na porte (tcp aj tcp6, akákoľvek adresa) patrí potomkovi tohto procesu – nie jemu
 * samému ani cudziemu procesu (proxy, tunel, iná služba). Nečitateľné /proc = nie (fail closed). Mimo Linuxu kontrola
 * chýba a ostáva len výzva s kľúčom behu. / On Linux every listening socket on the port belongs to a descendant.
 */
async function socketPatriPotomkovi(port: number): Promise<boolean> {
  if (process.platform !== 'linux') return true;
  const tabulky = await Promise.all(['/proc/net/tcp', '/proc/net/tcp6'].map((subor) => readFile(subor, 'utf8').catch(() => null)));
  const inody = tabulky.flatMap((tabulka) => (tabulka === null ? [] : inodyPocuvajucich(tabulka, port)));
  if (inody.length === 0) return false;
  const nase = new Set<string>();
  for (const pid of await vsetciPotomkovia()) {
    for (const fd of await readdir(`/proc/${pid}/fd`).catch(() => [] as string[])) {
      const inode = /^socket:\[(\d+)\]$/.exec(await readlink(`/proc/${pid}/fd/${fd}`).catch(() => ''))?.[1];
      if (inode !== undefined) nase.add(inode);
    }
  }
  return inody.every((inode) => nase.has(inode));
}

/**
 * Výzva identity: GET na riadiaceho hostiteľa s 32 náhodnými bajtmi (hex); platí len odpoveď 200 s telom
 * HMAC-SHA-256(kľúč behu, výzva) v hex, porovnaná v konštantnom čase, do limitu, bez presmerovania a bez ďalších
 * požiadaviek. Kľúč sa neposiela. Nikdy nehádže. / The identity challenge; the key itself is never sent.
 */
function overIdentitu(ip: string, port: number, kluc: Uint8Array, limitMs: number): Promise<boolean> {
  const vyzva = randomBytes(32).toString('hex');
  const ocakavane = createHmac('sha256', kluc).update(vyzva).digest();
  return new Promise<boolean>((resolve) => {
    const req = http.request({
      host: ip,
      port,
      family: isIP(ip),
      method: 'GET',
      path: `${CESTA_IDENTITY}?vyzva=${vyzva}`,
      headers: { Host: RIADENIE, 'User-Agent': USER_AGENT, Connection: 'close' },
      setHost: false,
      agent: false,
      lookup: bezPrekladu as unknown as LookupFunction,
    });
    const casovac = setTimeout(() => koniec(false), limitMs);
    function koniec(ok: boolean): void {
      clearTimeout(casovac);
      req.destroy();
      resolve(ok);
    }
    req.on('error', () => koniec(false));
    req.on('response', (res) => {
      if (res.statusCode !== 200) return koniec(false);
      const kusy: Buffer[] = [];
      let dlzka = 0;
      res.on('data', (kus: Buffer) => {
        dlzka += kus.length;
        if (dlzka > MAX_ODPOVED_IDENTITY) koniec(false);
        else kusy.push(kus);
      });
      res.on('error', () => koniec(false));
      res.on('end', () => {
        const text = Buffer.concat(kusy).toString('latin1');
        koniec(HEX_64.test(text) && timingSafeEqual(Buffer.from(text, 'hex'), ocakavane));
      });
    });
    req.end();
  });
}

/**
 * Overí spustený server a vráti jeho overenú adresu: http na IP loopbacku s platným portom, socket patrí potomkovi
 * (Linux) a odpoveď na výzvu sedí. Inak ho zavrie a hodí chybu. Cieľ nevytvára – zaregistruje ho len spustiWorkerd.
 * Verifies a started server and returns its checked address; never creates a target.
 */
export async function overServer(server: SpustitelnyServer, kluc: Uint8Array, volby: VolbyOverenia = {}): Promise<{ ip: string; port: number }> {
  try {
    const adresa = new URL(String((await server.listen()).url));
    if (adresa.protocol !== 'http:' || adresa.username !== '' || adresa.password !== '') throw new ChybaPoistky('ciel.zlaAdresa');
    const port = Number(adresa.port || '80');
    if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) throw new ChybaPoistky('ciel.zlyPort');
    const ip = await overLoopback(adresa.hostname);
    // Najprv /proc: cudzí server (proxy, tunel) nedostane ani výzvu. / /proc first: a foreign server gets nothing.
    if (!(await (volby.vlastnikSocketu ?? socketPatriPotomkovi)(port))) throw new ChybaPoistky('ciel.neoverenyServer');
    if (!(await overIdentitu(ip, port, kluc, volby.limitMs ?? LIMIT_OVERENIA_MS))) throw new ChybaPoistky('ciel.neoverenyServer');
    return { ip, port };
  } catch (error) {
    await server.close();
    throw error;
  }
}

/** Harness Wranglera s kľúčom behu vo vars (LAB_TOKEN); bez telemetrie a sťahovania údajov cf. / The harness. */
async function harness(konfiguracia: KonfiguraciaWorkerd, klucBehu: string | null): Promise<TestHarness> {
  process.env['CLOUDFLARE_CF_FETCH_ENABLED'] = 'false';
  process.env['WRANGLER_SEND_METRICS'] = 'false';
  const { createTestHarness } = await import('wrangler');
  const { vars, ...ostatne } = konfiguracia.konfiguracia;
  const premenne = { ...(vars as Record<string, string> | undefined), ...(klucBehu === null ? {} : { LAB_TOKEN: klucBehu }) };
  const sluzby = konfiguracia.sluzba ? [{ config: konfiguracia.sluzba }] : [];
  return createTestHarness({ root: konfiguracia.koren, workers: [{ config: { ...ostatne, vars: premenne } }, ...sluzby] });
}

/**
 * Spustí workerd laboratória (createTestHarness) s novým kľúčom behu (32 náhodných bajtov) a vráti overený cieľ.
 * Iná cesta k cieľu workerd nie je: server vytvorí poistka sama a cieľ zaregistruje až po overení (overServer
 * s predvolenými voľbami). / Starts the Laboratory workerd and returns a verified target.
 */
export async function spustiWorkerd(konfiguracia: KonfiguraciaWorkerd): Promise<SpustenyWorkerd> {
  const kluc = randomBytes(32);
  const server = await harness(konfiguracia, kluc.toString('hex'));
  const { ip, port } = await overServer(server, kluc);
  const ciel = zaregistruj(ip, port);
  return {
    ciel,
    klucBehu: kluc.toString('hex'),
    prostredie: (meno) => server.getWorker(meno).getEnv(),
    async zatvor() {
      zatvorCiel(ciel);
      await server.close();
    },
  };
}

/**
 * Zostaví a krátko spustí Worker (zostavovač Wranglera), počas behu zavolá `pocasBehu` a zavrie ho – bez cieľa
 * a bez kľúča behu (meranie veľkosti balíka). / Builds and briefly runs a Worker without a target (bundle size).
 */
export async function zostavWorkera<T>(konfiguracia: KonfiguraciaWorkerd, pocasBehu: () => Promise<T>): Promise<T> {
  const server = await harness(konfiguracia, null);
  try {
    await server.listen();
    return await pocasBehu();
  } finally {
    await server.close();
  }
}

/**
 * Server node:http, ktorý poistka sama vytvorí v tomto procese na 127.0.0.1 (testy poistky a generátora); adresu
 * berie zo servera, nie od volajúceho. / An in-process server the guard creates itself.
 */
export async function spustiServerProcesu(obsluha: http.RequestListener): Promise<{ ciel: Ciel; server: http.Server }> {
  const server = http.createServer(obsluha);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const adresa = server.address() as AddressInfo;
  return { ciel: zaregistruj(await overLoopback(adresa.address), adresa.port), server };
}

/** Cieľ už nikto nepoužije; spojenia sa zavrú. / Retires a target and closes its connections. */
export function zatvorCiel(ciel: Ciel): void {
  const zaznam = CIELE.get(ciel);
  if (!zaznam) return;
  zaznam.zatvoreny = true;
  zaznam.agent.destroy();
}

function zaznamCiela(ciel: Ciel): ZaznamCiela {
  const zaznam = CIELE.get(ciel);
  if (!zaznam) throw new ChybaPoistky('ciel.nespustilLaboratorium');
  if (zaznam.zatvoreny) throw new ChybaPoistky('ciel.zatvoreny');
  return zaznam;
}

/** Požiadavka laboratória – bez tela; Host je len vstup pre náš server, spojenie ide na IP cieľa. / A request. */
export interface Poziadavka {
  /** hodnota hlavičky Host (portál, náhodné meno…) / the Host header */
  readonly hostitel: string;
  /** cieľ požiadavky tak, ako ide na drôt (origin-form, začína „/“) / the request target as sent */
  readonly cesta: string;
  readonly metoda?: string;
  readonly hlavicky?: Readonly<Record<string, string>>;
  readonly limitMs?: number;
}

export interface Odpoved {
  readonly status: number;
  readonly hlavicky: http.IncomingHttpHeaders;
  readonly telo: Buffer;
  readonly ms: number;
}

function overPoziadavku(poziadavka: Poziadavka): Record<string, string> {
  const metoda = poziadavka.metoda ?? 'GET';
  if (!METODY.has(metoda)) throw new ChybaPoistky('poziadavka.zlaMetoda');
  // Len origin-form: absolútna adresa („http://iny/…“) by z nás robila proxy. / Origin-form only, never a URL.
  if (!poziadavka.cesta.startsWith('/')) throw new ChybaPoistky('poziadavka.zlaCesta');
  if (!HOSTITEL.test(poziadavka.hostitel)) throw new ChybaPoistky('poziadavka.zlyHostitel');
  const hlavicky: Record<string, string> = {};
  for (const [meno, hodnota] of Object.entries(poziadavka.hlavicky ?? {})) {
    if (!MENO_HLAVICKY.test(meno) || ZAKAZANE_HLAVICKY.test(meno)) throw new ChybaPoistky('poziadavka.zakazanaHlavicka');
    if (!HODNOTA.test(hodnota)) throw new ChybaPoistky('poziadavka.zlaHodnota');
    hlavicky[meno] = hodnota;
  }
  return { ...hlavicky, Host: poziadavka.hostitel, 'User-Agent': USER_AGENT, 'X-Forwarded-Proto': 'https' };
}

/** Preklad mien je pri odosielaní zakázaný – spojenie ide len na overenú IP. / No DNS while sending. */
function bezPrekladu(): never {
  throw new ChybaPoistky('siet.prekladZakazany');
}

/**
 * Jediné odoslanie požiadavky HTTP v laboratóriu: overí cieľ a požiadavku, pripojí sa na IP cieľa, presmerovanie
 * nenasleduje (vráti 3xx tak, ako prišlo). / The only HTTP send of the Laboratory; redirects are returned, not followed.
 */
export function posli(ciel: Ciel, poziadavka: Poziadavka): Promise<Odpoved> {
  const zaznam = zaznamCiela(ciel);
  const hlavicky = overPoziadavku(poziadavka);
  const limit = poziadavka.limitMs ?? PREDVOLENY_LIMIT_MS;
  const zaciatok = performance.now();
  return new Promise<Odpoved>((resolve, reject) => {
    const req = http.request({
      host: ciel.ip,
      port: ciel.port,
      family: isIP(ciel.ip),
      method: poziadavka.metoda ?? 'GET',
      path: poziadavka.cesta,
      headers: hlavicky,
      setHost: false,
      agent: zaznam.agent,
      lookup: bezPrekladu as unknown as LookupFunction,
    });
    req.setTimeout(limit, () => req.destroy(new ChybaPoistky('siet.casovyLimit')));
    req.on('error', (error) => reject(error instanceof ChybaPoistky ? error : new ChybaPoistky('siet.chyba')));
    req.on('response', (res) => {
      const kusy: Buffer[] = [];
      res.on('data', (kus: Buffer) => kusy.push(kus));
      res.on('error', () => reject(new ChybaPoistky('siet.chyba')));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, hlavicky: res.headers, telo: Buffer.concat(kusy), ms: performance.now() - zaciatok }));
    });
    req.end();
  });
}

/** Surová požiadavka (bajty cesty mimo ASCII, obrie hlavičky) – ten istý cieľ a tie isté zákazy. / A raw request. */
export interface SurovaPoziadavka {
  readonly hostitel: string;
  /** bajty cieľa požiadavky (môžu byť UTF-8 či iné) – musia začínať „/“ / raw request-target bytes */
  readonly cesta: Uint8Array | string;
  readonly hlavicky?: readonly (readonly [string, string])[];
  readonly limitMs?: number;
}

export interface SurovaOdpoved {
  /** stavový kód z prvého riadka, 0 = server spojenie zavrel bez odpovede / status, 0 when closed without one */
  readonly status: number;
  readonly hlavicky: string;
  readonly bajty: number;
  readonly ms: number;
}

/**
 * Pošle ručne zložený GET cez node:net na IP cieľa (Connection: close). Na rozdiel od posli() prepustí ľubovoľné
 * bajty v ceste – nie riadky ani prihlasovacie hlavičky. / Sends a hand-built GET over node:net to the checked IP.
 */
export function posliSurovo(ciel: Ciel, poziadavka: SurovaPoziadavka): Promise<SurovaOdpoved> {
  zaznamCiela(ciel);
  const cesta = typeof poziadavka.cesta === 'string' ? Buffer.from(poziadavka.cesta, 'latin1') : Buffer.from(poziadavka.cesta);
  if (cesta[0] !== 0x2f || cesta.some((bajt) => bajt <= 0x20 || bajt === 0x7f)) throw new ChybaPoistky('poziadavka.zlaCesta');
  const hlavicky = overPoziadavku({ hostitel: poziadavka.hostitel, cesta: '/', hlavicky: Object.fromEntries(poziadavka.hlavicky ?? []) });
  if (new Set((poziadavka.hlavicky ?? []).map(([meno]) => meno.toLowerCase())).size !== (poziadavka.hlavicky ?? []).length) throw new ChybaPoistky('poziadavka.duplicitnaHlavicka');
  const riadky = Object.entries(hlavicky).map(([meno, hodnota]) => `${meno}: ${hodnota}\r\n`).join('');
  const sprava = Buffer.concat([Buffer.from('GET ', 'latin1'), cesta, Buffer.from(` HTTP/1.1\r\n${riadky}Connection: close\r\n\r\n`, 'latin1')]);
  const limit = poziadavka.limitMs ?? PREDVOLENY_LIMIT_MS;
  const zaciatok = performance.now();
  return new Promise<SurovaOdpoved>((resolve) => {
    const kusy: Buffer[] = [];
    let hotovo = false;
    const koniec = (): void => {
      if (hotovo) return;
      hotovo = true;
      const text = Buffer.concat(kusy);
      const hlava = text.subarray(0, Math.max(0, text.indexOf('\r\n\r\n'))).toString('latin1');
      const status = /^HTTP\/1\.[01] (\d{3})/.exec(hlava)?.[1];
      resolve({ status: status === undefined ? 0 : Number(status), hlavicky: hlava, bajty: text.length, ms: performance.now() - zaciatok });
    };
    const socket = connect({ host: ciel.ip, port: ciel.port, family: isIP(ciel.ip) }, () => socket.end(sprava));
    socket.setTimeout(limit, () => socket.destroy());
    socket.on('data', (kus: Buffer) => kusy.push(kus));
    socket.on('error', koniec);
    socket.on('close', koniec);
  });
}

/** Súhlas so živým testom – súbor zlúčený vlastníkom do main (analýza v3 kap. 5). / A live-test consent. */
export interface Suhlas {
  readonly testy: readonly string[];
  readonly ciele: readonly string[];
  readonly od: string;
  readonly do: string;
  readonly rychlost: number;
  readonly poziadavky: number;
}

export interface VolbyZivehoRezimu {
  /** prepínač --zivy / the --zivy switch */
  readonly zivy: boolean;
  /** text súhlasu z vetvy main (git show main:…), null ak tam nie je / the consent text from main, or null */
  readonly suhlasZMain: string | null;
  readonly teraz: Date;
  /** zoznam povolených cieľov – predvolene ZIVE_CIELE (prázdny) / allowed live targets */
  readonly ciele?: readonly string[];
}

const DATUM = /^\d{4}-\d{2}-\d{2}$/;
const DEN_MS = 86_400_000;

function citajSuhlas(text: string): Suhlas {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ChybaPoistky('zivy.suhlasNecitatelny');
  }
  const kluce = ['schema', 'testy', 'ciele', 'od', 'do', 'rychlost', 'poziadavky'];
  if (typeof data !== 'object' || data === null || Array.isArray(data)) throw new ChybaPoistky('zivy.suhlasNecitatelny');
  const zaznam = data as Record<string, unknown>;
  if (Object.keys(zaznam).length !== kluce.length || !kluce.every((kluc) => Object.hasOwn(zaznam, kluc)) || zaznam['schema'] !== 1) throw new ChybaPoistky('zivy.suhlasNecitatelny');
  const zoznam = (hodnota: unknown): hodnota is string[] => Array.isArray(hodnota) && hodnota.length > 0 && hodnota.every((x) => typeof x === 'string');
  const { testy, ciele, od, do: doDna, rychlost, poziadavky } = zaznam;
  if (!zoznam(testy) || !zoznam(ciele) || typeof od !== 'string' || typeof doDna !== 'string' || !DATUM.test(od) || !DATUM.test(doDna)) throw new ChybaPoistky('zivy.suhlasNecitatelny');
  if (typeof rychlost !== 'number' || typeof poziadavky !== 'number' || !Number.isSafeInteger(poziadavky) || !(rychlost > 0) || poziadavky < 1) throw new ChybaPoistky('zivy.suhlasNecitatelny');
  return { testy, ciele, od, do: doDna, rychlost, poziadavky };
}

/** Súbor súhlasu so živým testom vo vetve main. / The live-test consent file in main. */
export const SUBOR_SUHLASU = 'packages/laboratorium/suhlas.json';

/**
 * Súhlas so živým testom z `main` na GitHube: najprv `git fetch` vetvy main do `refs/remotes/origin/main`, potom
 * `git show` z nej – nie z lokálnej `main` ani z pracovného stromu, ktoré vie zmeniť ktorýkoľvek proces na stroji
 * (Strážca L-I1). Zlyhanie (bez siete, bez súboru) = null, teda odmietnutie. `git` spúšťa volajúci (scripts/lab.ts).
 * The consent from main on GitHub (fetch, then show from origin/main); any failure means null (refusal).
 */
export function suhlasZOriginMain(git: (argumenty: readonly string[]) => string): string | null {
  try {
    git(['fetch', '--quiet', '--no-tags', 'origin', '+refs/heads/main:refs/remotes/origin/main']);
    return git(['show', `refs/remotes/origin/main:${SUBOR_SUHLASU}`]);
  } catch {
    return null;
  }
}

/**
 * Overí živý režim: prepínač, súhlas z main, jeho platnosť (≤ 7 dní, dnes v rozsahu), strop rýchlosti a ciele zo
 * zoznamu ZIVE_CIELE. Vráti súhlas – živé odosielanie však tento krok ešte nemá (príde s prvým cieľom). / Checks live mode.
 */
export function overZivyRezim(volby: VolbyZivehoRezimu): Suhlas {
  if (!volby.zivy) throw new ChybaPoistky('zivy.bezPrepinaca');
  if (volby.suhlasZMain === null) throw new ChybaPoistky('zivy.bezSuhlasuVMain');
  const suhlas = citajSuhlas(volby.suhlasZMain);
  const od = Date.parse(`${suhlas.od}T00:00:00Z`);
  const doDna = Date.parse(`${suhlas.do}T23:59:59Z`);
  const teraz = volby.teraz.getTime();
  if (!(od <= doDna) || doDna - od >= MAX_PLATNOST_SUHLASU_DNI * DEN_MS) throw new ChybaPoistky('zivy.suhlasPridlhy');
  if (teraz < od || teraz > doDna) throw new ChybaPoistky('zivy.suhlasNeplatiDnes');
  if (suhlas.rychlost > MAX_ZIVA_RYCHLOST) throw new ChybaPoistky('zivy.privelaRychlost');
  const povolene = volby.ciele ?? ZIVE_CIELE;
  if (povolene.length === 0) throw new ChybaPoistky('zivy.ziadneCiele');
  if (!suhlas.ciele.every((ciel) => povolene.includes(ciel.toLowerCase()))) throw new ChybaPoistky('zivy.cielMimoZoznamu');
  return suhlas;
}
