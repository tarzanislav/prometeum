// Poistka rozsahu Laboratória Prometea (ADR-0020, bod 3). Trieda R3. Laboratórium posiela požiadavky jedine cez
// posli() a posliSurovo() z tohto modulu a tie prijmú len cieľ, ktorý vznikol tu: server, ktorý laboratórium samo
// spustilo (workerd cez createTestHarness alebo server node:http v tom istom procese) a ktorý počúva na loopbacku.
// Meno sa preloží raz a všetky adresy musia byť loopback; spojenie ide na overenú IP (ochrana pred DNS rebinding),
// nikdy cez meno, proxy ani globálny fetch. Presmerovania sa nenasledujú, telo požiadavky ani prihlasovacie hlavičky
// laboratórium neposiela. Živý režim (skúšobná doména, V8) je zatiaľ zavretý: zoznam cieľov je prázdny a bez
// prepínača a súhlasu vlastníka v main sa nedá ani overiť. Neoprávnený zásah do cudzieho systému je trestný čin
// (§ 247 – 247d Trestného zákona SR) – poistka je preto aj právna ochrana.
// Scope guard of the Prometheum Laboratory: the only way to send a request. Targets are servers the Laboratory
// started itself on loopback; names resolve once to loopback-only addresses and the connection uses the checked IP.
// No redirects are followed, no bodies or credentials are sent; live mode is closed (empty target list).
import { lookup } from 'node:dns/promises';
import http from 'node:http';
import { isIP, connect } from 'node:net';
import type { AddressInfo } from 'node:net';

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
const METODA = /^[A-Z]{1,16}$/;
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
  if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) throw new ChybaPoistky('ciel.zlyPort');
  const ciel: Ciel = Object.freeze({ druh: 'lokalny', ip, port });
  CIELE.set(ciel, { agent: new http.Agent({ keepAlive: true, maxSockets: 512, maxFreeSockets: 512 }), zatvoreny: false });
  return ciel;
}

/** Adresa, na ktorej server laboratória počúva (URL z createTestHarness). / The URL a Laboratory server listens on. */
async function cielZUrl(adresa: URL, preklad: Preklad): Promise<Ciel> {
  if (adresa.protocol !== 'http:' || adresa.username !== '' || adresa.password !== '') throw new ChybaPoistky('ciel.zlaAdresa');
  const port = Number(adresa.port || '80');
  return zaregistruj(await overLoopback(adresa.hostname, preklad), port);
}

/** Server, ktorý laboratórium spustí cez createTestHarness (wrangler). / What the harness API offers us. */
export interface SpustitelnyServer {
  listen(): Promise<{ url: URL }>;
  close(): Promise<void>;
}

/**
 * Spustí server laboratória (workerd cez createTestHarness) a vráti overený cieľ. Iná cesta k cieľu workerd nie je –
 * adresu dodá server, ktorý sme práve spustili, nie volajúci. / Starts a Laboratory server and returns its target.
 */
export async function spustiServer<T extends SpustitelnyServer>(vytvor: () => T, preklad: Preklad = systemovyPreklad): Promise<{ ciel: Ciel; server: T }> {
  const server = vytvor();
  const { url } = await server.listen();
  try {
    return { ciel: await cielZUrl(new URL(String(url)), preklad), server };
  } catch (error) {
    await server.close();
    throw error;
  }
}

/**
 * Spustí server node:http v tomto procese na 127.0.0.1 (testy poistky a generátora). / An in-process server.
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
  if (!METODA.test(metoda)) throw new ChybaPoistky('poziadavka.zlaMetoda');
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
      lookup: bezPrekladu as unknown as typeof import('node:dns').lookup,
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
