// Podávanie vytlačeného portálu z R2 (ADR-0016, body 3 – 6): manifest v troch úrovniach (pamäť izolátu, Cache API
// s limitom 0,3 s, R2 s limitom 1,5 s), objekty cez Cache API s kľúčom `https://<hostiteľ><kanonická cesta>`, 304 a HEAD
// len z manifestu, overenie veľkosti a SHA-256 pred uložením (HTML a CSS aj pri každom čítaní z Cache API), záloha
// ≤ 24 h, inak 503. Kľúč R2 vzniká len z overenej položky manifestu – nikdy z textu požiadavky. Z R2 sa len číta
// (väzba je zabalená v index.ts, len `get`). Súbežné čítania sa zlúčia a dobehnú cez waitUntil aj po odchode návštevníka,
// ktorý ich začal; kto sa ich nedočká, má najviac jeden vlastný pokus a jeho čakanie má pevný strop (V-1).
// Serving a printed portal from R2: a three-level manifest, per-host Cache API entries, 304/HEAD from the manifest,
// size and SHA-256 checks before caching (HTML and CSS also on every cached read), time limits on R2 and the Cache API,
// a ≤ 24 h backup copy or 503. R2 keys only come from validated entries. Coalesced reads are kept alive by waitUntil; a
// waiter whose shared read never settles gets at most one capped read of its own.
import { LIMITY_TLACE, TYPY_OBSAHU, klucManifestu, klucObjektu, limitTypu, message, parseManifest, resolvePath } from '@prometeum/jadro';
import type { Language, Manifest, PolozkaManifestu, Portal } from '@prometeum/jadro';
import { secure } from './headers.ts';

/** Limit čítania z R2 vrátane tela. / Time limit of an R2 read including its body. */
export const LIMIT_R2_MS = 1500;
/** Limit jednej operácie Cache API; po ňom platí „nie je v cache“ (K1-N2). / Time limit of one Cache API operation. */
export const LIMIT_KESE_MS = 300;
/** Čerstvosť manifestu od získania z R2. / Manifest freshness since it was fetched from R2. */
export const CERSTVOST_MS = 60_000;
/** Najstaršia záloha (manifest aj objekt). / The oldest backup that may be served. */
export const ZALOHA_MS = 86_400_000;
/** Najviac manifestov v pamäti izolátu (LRU). / Manifests kept per isolate (LRU). */
export const MAX_MANIFESTOV = 8;
/** Po zlyhaní R2 sa ten istý kľúč znova skúsi až po tomto čase (so zálohou / bez nej). / Retry back-off. */
export const ODKLAD_SO_ZALOHOU_MS = 60_000;
export const ODKLAD_BEZ_ZALOHY_MS = 10_000;
/**
 * Strop vlastných pokusov čakateľov (V-1). Na kľúč dva: druhý pre prípad, že by zaniklo aj prvé čítanie; viac nepridá nič,
 * ostatní počkajú na bežiaci pokus. V izoláte osem naraz: najviac 8 × 1 MiB zo 128 MB pamäte a pri uviaznutom R2 najviac
 * 8 čítaní za 1,5 s – nech čaká koľkokoľvek návštevníkov. Platí zvlášť pre manifesty a objekty.
 * Caps on the waiters' own R2 reads: two per key, eight at a time per isolate, however many visitors are waiting.
 */
export const MAX_POKUSOV_KLUCA = 2;
export const MAX_POKUSOV_IZOLATU = 8;
/** Interné hlavičky záznamov v Cache API – klient ich nikdy nedostane. / Internal cache headers. */
const ZISKANE = 'X-Prometeum-Ziskane';
const VELKOST = 'X-Prometeum-Velkost';
/** ETag našich záznamov = SHA-256 tela. / The ETag of our entries is the body's SHA-256. */
const ETAG_HASH = /^"([0-9a-f]{64})"$/;
/** O koľko smie byť čas získania manifestu v budúcnosti (hodiny strojov v DC). / Allowed clock skew. */
const ODCHYLKA_HODIN_MS = 1000;
const IF_NONE_MATCH_MAX = 1024;
const IF_NONE_MATCH_VALUES = 32;
const MAX_NEUSPECHOV = 256;

/** Objekt R2 – len to, čo čítame. / An R2 object: only what is read. */
export interface ObjektR2 {
  readonly size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

/** Väzba R2 len na čítanie (`Pick<R2Bucket, "get">`). / A read-only view of the R2 binding. */
export interface CitacR2 {
  get(kluc: string): Promise<ObjektR2 | null>;
}

/** Priestor Cache API. / A Cache API namespace. */
export interface KesTlace {
  match(kluc: string): Promise<Response | undefined>;
  put(kluc: string, odpoved: Response): Promise<void>;
  /** zmaže poškodený záznam (Strážca R2-N2) / removes a damaged entry */
  delete(kluc: string): Promise<boolean>;
}

interface ZaznamManifestu {
  readonly manifest: Manifest;
  /** čas získania z R2 (ms) / when it was fetched from R2 */
  readonly ziskane: number;
}

/**
 * Stav izolátu: manifesty podľa slugu z registra (nikdy podľa vstupu), zlúčené súbežné obnovy a čítania a odklad
 * po zlyhaní R2. / Per-isolate state: manifests by registry slug, coalesced reads and retry back-off.
 */
export class PamatIzolatu {
  readonly manifesty = new Map<string, ZaznamManifestu>();
  readonly obnovy = new Map<string, Spolocne<ZaznamManifestu | null>>();
  readonly citania = new Map<string, Spolocne<Uint8Array<ArrayBuffer>>>();
  /** vlastné pokusy čakateľov mimo zlúčenia; kľúč má na konci číslo miesta / the waiters' own reads, by slot */
  readonly pokusyManifestu = new Map<string, Spolocne<ZaznamManifestu | null>>();
  readonly pokusyObjektu = new Map<string, Spolocne<Uint8Array<ArrayBuffer>>>();
  readonly neuspechy = new Map<string, number>();
  /** portál bez platného manifestu aj zálohy → do kedy sa nehľadá ani v Cache API / no manifest, no backup until */
  readonly bezManifestu = new Map<string, number>();
}

/**
 * Otvorenie Cache API zapamätané pre celý izolát. Zapamätá sa len úspech: zlyhané otvorenie skúsi ďalšia požiadavka
 * znova (Strážca N2) a uviaznuté nahradí novým po LIMIT_KESE_MS (K1-N2) – inak by izolát ostal bez cache natrvalo.
 * Remembers a successful Cache API open for the isolate; a failed or stuck open is tried again by later requests.
 */
export function zapamatajOtvorenie(otvor: () => Promise<KesTlace>, hodiny: () => number = Date.now): () => Promise<KesTlace> {
  let otvorena: KesTlace | undefined;
  const otvaranie = new Map<string, Spolocne<KesTlace>>();
  return async () => (otvorena ??= await zluc(otvaranie, 'kes', hodiny(), LIMIT_KESE_MS, otvor).praca);
}

/** Zlúčená práca so začiatkom – staršiu než limit už nik nečaká (mohla uviaznuť). / Shared work with its start. */
interface Spolocne<T> {
  readonly zaciatok: number;
  readonly praca: Promise<T>;
}

type WaitUntil = (praca: Promise<unknown>) => void;

/**
 * Zlúči súbežné volania s tým istým kľúčom; `nova` = prácu začalo toto volanie. Nová práca sa hneď odovzdá do `waitUntil`,
 * aby dobehla aj po odchode návštevníka, ktorý ju začal (V-1). Práca staršia než `limit` sa nahradí novou – ak predsa
 * uviazla, ďalší nečakajú navždy. / Coalesces calls; new work is handed to waitUntil, overdue work is replaced.
 */
function zluc<T>(mapa: Map<string, Spolocne<T>>, kluc: string, teraz: number, limit: number, vytvor: () => Promise<T>, waitUntil?: WaitUntil): Spolocne<T> & { readonly nova: boolean } {
  const bezi = mapa.get(kluc);
  if (bezi && teraz - bezi.zaciatok <= limit) return { ...bezi, nova: false };
  const zaznam: Spolocne<T> = {
    zaciatok: teraz,
    praca: vytvor().finally(() => {
      if (mapa.get(kluc) === zaznam) mapa.delete(kluc);
    }),
  };
  mapa.set(kluc, zaznam);
  const nic = (): void => undefined;
  waitUntil?.(zaznam.praca.then(nic, nic));
  return { ...zaznam, nova: true };
}

/** Zdroje podávania tlače; `hodiny`, limity a `waitUntil` menia len testy a vstupný bod. / Serving resources. */
export interface ZdrojeTlace {
  readonly zverejnene: CitacR2;
  readonly kes: () => Promise<KesTlace>;
  readonly pamat: PamatIzolatu;
  readonly hodiny?: () => number;
  readonly limitR2?: number;
  readonly limitKese?: number;
  readonly waitUntil?: WaitUntil;
}

const cas = (zdroje: ZdrojeTlace): number => (zdroje.hodiny ?? Date.now)();
const limitR2 = (zdroje: ZdrojeTlace): number => zdroje.limitR2 ?? LIMIT_R2_MS;
const limitKese = (zdroje: ZdrojeTlace): number => zdroje.limitKese ?? LIMIT_KESE_MS;

/** Odpovede, ktoré podávanie nevie samo – dodá ich handler. / Fallback responses supplied by the handler. */
export interface Nahrady {
  /** všeobecná 404 v jazyku / the generic 404 */
  readonly nenajdene: (jazyk: Language) => Response;
  /** 503 – dočasne nedostupné / temporarily unavailable */
  readonly nedostupne: () => Promise<Response>;
}

class ChybaTlace extends Error {
  override readonly name = 'ChybaTlace';
}

/** Log len s kódom chyby (bez obsahu a adries). / Logs an error code only. */
function zaloguj(kod: string): void {
  console.error(`tlac: ${kod}`);
}

/** Prísľub s časovým limitom; po ňom chyba s kódom `kod`. Časovač sa po skončení zruší. / A promise with a time limit. */
function sLimitom<T>(praca: Promise<T>, ms: number, kod: string): Promise<T> {
  let casovac: ReturnType<typeof setTimeout> | null = null;
  const limit = new Promise<never>((_, reject) => {
    casovac = setTimeout(() => reject(new ChybaTlace(kod)), ms);
  });
  return Promise.race([praca, limit]).finally(() => {
    if (casovac !== null) clearTimeout(casovac);
  });
}

/** Operácia Cache API s limitom – zaseknutá cache nesmie zdržať odpoveď (K1-N2). / A Cache API call with a limit. */
function kesSLimitom<T>(praca: Promise<T>, zdroje: ZdrojeTlace): Promise<T> {
  return sLimitom(praca, limitKese(zdroje), 'cache.timeout');
}

/** Kód vlastnej chyby, inak `iny` – text cudzej výnimky do logu nejde. / Our error code, or the given one. */
function kodChyby(error: unknown, iny: string): string {
  return error instanceof ChybaTlace ? error.message : iny;
}

async function sha256(bajty: Uint8Array<ArrayBuffer>): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bajty)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * `If-None-Match` (≤ 1 KiB, ≤ 32 hodnôt, aj `*` a slabé porovnanie): zhoduje sa s hashom? Dlhšia či rozbitá
 * hlavička sa ignoruje (plná odpoveď 200). / Does If-None-Match match the hash? Oversized headers are ignored.
 */
export function zhodaEtag(hlavicka: string | null, hash: string): boolean {
  if (hlavicka === null || hlavicka.length > IF_NONE_MATCH_MAX) return false;
  const hodnoty = hlavicka.split(',');
  if (hodnoty.length > IF_NONE_MATCH_VALUES) return false;
  return hodnoty.some((hodnota) => {
    const tag = hodnota.trim();
    return tag === '*' || tag === `"${hash}"` || tag === `W/"${hash}"`;
  });
}

/**
 * Podá publikovaný portál. Hostiteľ v kľúčoch cache je kanonický `<slug>.<doména>` z registra, nie text požiadavky.
 * Serves a published portal; the cache host is the canonical registry host, never the request text.
 */
export async function podajPublikovany(request: Request, portal: Portal, domena: string, zdroje: ZdrojeTlace, nahrady: Nahrady): Promise<Response> {
  const hostitel = `${portal.slug}.${domena}`;
  const stav = await nacitajManifest(portal, domena, hostitel, zdroje);
  if (!stav) return nahrady.nedostupne();
  const cesta = resolvePath(new URL(request.url).pathname, stav.manifest);
  switch (cesta.kind) {
    case 'presmerovanie':
      return secure(new Response(null, { status: 301, headers: { Location: cesta.ciel, 'Cache-Control': 'public, max-age=3600' } }));
    case 'subor': {
      const html = cesta.polozka.typ === 'html';
      return podajObjekt(request, portal, cesta.polozka, cesta.jazyk, `https://${hostitel}${cesta.cesta}`, 200, html ? 'public, max-age=60' : 'public, max-age=31536000, immutable', zdroje, nahrady.nedostupne);
    }
    case 'nenajdene': {
      const polozka = stav.manifest.nenajdene[cesta.jazyk];
      const vseobecna = (): Promise<Response> => Promise.resolve(nahrady.nenajdene(cesta.jazyk));
      if (!polozka) return vseobecna();
      return podajObjekt(request, portal, polozka, cesta.jazyk, `https://${hostitel}/.prometeum/404/${cesta.jazyk}`, 404, 'public, max-age=60', zdroje, vseobecna);
    }
  }
}

async function podajObjekt(
  request: Request,
  portal: Portal,
  polozka: PolozkaManifestu,
  jazyk: Language,
  klucKese: string,
  status: 200 | 404,
  cacheControl: string,
  zdroje: ZdrojeTlace,
  nahrada: () => Promise<Response>,
): Promise<Response> {
  const hlavicky: Record<string, string> = { 'Content-Type': TYPY_OBSAHU[polozka.typ], 'Cache-Control': cacheControl, ETag: `"${polozka.hash}"` };
  if (polozka.typ === 'html') hlavicky['Content-Language'] = jazyk;
  // 304 a HEAD len z manifestu – bez R2 aj bez Cache API. / 304 and HEAD from the manifest alone.
  if (status === 200 && zhodaEtag(request.headers.get('If-None-Match'), polozka.hash)) {
    const { 'Content-Type': _typ, ...bezTypu } = hlavicky;
    return secure(new Response(null, { status: 304, headers: bezTypu }));
  }
  if (request.method === 'HEAD') return secure(new Response(null, { status, headers: { ...hlavicky, 'Content-Length': String(polozka.velkost) } }));
  const obsah = await precitaj(portal, polozka, klucKese, zdroje);
  if (!obsah) return nahrada();
  if (obsah.zaloha) {
    const { ETag: _etag, ...bezEtag } = hlavicky;
    return secure(new Response(obsah.telo, { status, headers: { ...bezEtag, 'Cache-Control': 'no-store' } }));
  }
  return secure(new Response(obsah.telo, { status, headers: hlavicky }));
}

async function otvorKes(zdroje: ZdrojeTlace): Promise<KesTlace | null> {
  try {
    return await kesSLimitom(zdroje.kes(), zdroje);
  } catch (error) {
    zaloguj(kodChyby(error, 'cache.unavailable'));
    return null;
  }
}

async function zKese(kes: KesTlace | null, kluc: string, zdroje: ZdrojeTlace): Promise<Response | undefined> {
  if (!kes) return undefined;
  try {
    return await kesSLimitom(kes.match(kluc), zdroje);
  } catch (error) {
    zaloguj(kodChyby(error, 'cache.matchFailed'));
    return undefined;
  }
}

/** Celé telo záznamu, najviac `najviac` bajtov – cudzí záznam môže byť hocijako veľký. / A cached body, size-capped. */
async function citajTelo(odpoved: Response, najviac: number): Promise<Uint8Array<ArrayBuffer>> {
  const kusy: Uint8Array[] = [];
  let spolu = 0;
  for await (const kus of odpoved.body ?? []) {
    spolu += kus.byteLength;
    if (spolu > najviac) throw new ChybaTlace('cache.sizeMismatch');
    kusy.push(kus);
  }
  const telo = new Uint8Array(spolu);
  let zapisane = 0;
  for (const kus of kusy) {
    telo.set(kus, zapisane);
    zapisane += kus.byteLength;
  }
  return telo;
}

/**
 * Práca po odpovedi: cez waitUntil, ak ho prostredie má, inak sa počká, no najviac do limitu Cache API. `praca` svoje
 * chyby loguje sama. / Work after the response: handed to waitUntil, or awaited up to the Cache API limit.
 */
async function poOdpovedi(praca: Promise<void>, zdroje: ZdrojeTlace): Promise<void> {
  if (zdroje.waitUntil) zdroje.waitUntil(praca);
  else await kesSLimitom(praca, zdroje).catch(() => zaloguj('cache.timeout'));
}

/** Uloží do Cache API (najlepšia snaha, aj cez waitUntil). / Stores into the Cache API, best effort. */
function doKese(kes: KesTlace | null, kluc: string, odpoved: Response, zdroje: ZdrojeTlace): Promise<void> {
  if (!kes) return Promise.resolve();
  return poOdpovedi(kes.put(kluc, odpoved).catch(() => zaloguj('cache.putFailed')), zdroje);
}

/**
 * Záznam, ktorý neprešiel overením (dĺžka, SHA-256), sa zmaže (cez waitUntil) – ďalšia požiadavka prečíta R2 a uloží
 * správnu kópiu; inak by rovnako dopadla každá požiadavka v DC až 24 h (Strážca R2-N2). / Drops a damaged entry.
 */
function zmazPoskodeny(kes: KesTlace, kluc: string, zdroje: ZdrojeTlace): void {
  void poOdpovedi(
    kes.delete(kluc).then(
      () => undefined,
      () => zaloguj('cache.deleteFailed'),
    ),
    zdroje,
  );
}

function blokovane(zdroje: ZdrojeTlace, kluc: string, teraz: number): boolean {
  const kedy = zdroje.pamat.neuspechy.get(kluc);
  if (kedy === undefined) return false;
  if (kedy > teraz) return true;
  zdroje.pamat.neuspechy.delete(kluc);
  return false;
}

function zablokuj(zdroje: ZdrojeTlace, kluc: string, teraz: number, ms: number): void {
  const { neuspechy } = zdroje.pamat;
  if (neuspechy.size >= MAX_NEUSPECHOV) neuspechy.clear();
  neuspechy.set(kluc, teraz + ms);
}

/** Zlúčené čítanie a vlastný pokus toho istého výsledku. / A coalesced read and the waiter's own read of the same. */
interface Citanie<T> {
  readonly spolocne: Map<string, Spolocne<T>>;
  readonly pokusy: Map<string, Spolocne<T>>;
  /** kľúč zlúčenia a kľúč R2 (odklad po zlyhaní) / the coalescing key and the R2 key */
  readonly kluc: string;
  readonly klucR2: string;
  /** najdlhšie trvanie zlúčenej práce; sama skončí skôr, takže po ňom je opustená / after this the work is abandoned */
  readonly limit: number;
  /** kód opustenej práce / the code of abandoned work */
  readonly kod: string;
  readonly zlucene: (teraz: number) => Promise<T>;
  readonly vlastne: (teraz: number) => Promise<T>;
}

/**
 * Výsledok čítania pre jednu požiadavku (V-1). Kto prácu začal, čaká na jej koniec (má vlastné limity). Ostatní čakajú len
 * do konca jej limitu: ak skončila chybou, R2 naozaj zlyhalo a platí to aj pre nich; ak sa neozvala vôbec, zanikla s cudzou
 * požiadavkou – kľúč sa neblokuje a skúsia najviac jeden vlastný pokus. Čakanie má pevný strop: limit práce + limit R2.
 * One request's result: the starter awaits its own work, a waiter only until the work is overdue. A rejection is a real R2
 * failure for everyone; silence means an abandoned request, so the waiter makes at most one read of its own.
 */
async function ziskaj<T>(zdroje: ZdrojeTlace, citanie: Citanie<T>): Promise<T> {
  const { limit, kod, klucR2 } = citanie;
  const teraz = cas(zdroje);
  const spolocna = zluc(citanie.spolocne, citanie.kluc, teraz, limit, () => citanie.zlucene(teraz), zdroje.waitUntil);
  if (spolocna.nova) return spolocna.praca;
  try {
    return await sLimitom(spolocna.praca, limit - (teraz - spolocna.zaciatok), kod);
  } catch (error) {
    if (kodChyby(error, '') !== kod) throw error;
    zaloguj(kod);
  }
  const potom = cas(zdroje);
  if (blokovane(zdroje, klucR2, potom)) throw new ChybaTlace('r2.backoff');
  const pokus = vlastnyPokus(citanie, potom, zdroje);
  if (!pokus) throw new ChybaTlace('r2.busy');
  return pokus.nova ? pokus.praca : sLimitom(pokus.praca, limitR2(zdroje) - (potom - pokus.zaciatok), kod);
}

/**
 * Voľné miesto = nový vlastný pokus, plné = posledný bežiaci pokus toho istého kľúča, inak null. Miesto pokusu, ktorý
 * prekročil limit R2, je znova voľné. / A new own read if a slot is free, else the newest running one, else null.
 */
function vlastnyPokus<T>({ pokusy: mapa, kluc, vlastne }: Citanie<T>, teraz: number, zdroje: ZdrojeTlace): (Spolocne<T> & { readonly nova: boolean }) | null {
  const limit = limitR2(zdroje);
  for (const [miesto, { zaciatok }] of mapa) if (teraz - zaciatok > limit) mapa.delete(miesto);
  let bezi: Spolocne<T> | null = null;
  for (let i = 0; i < MAX_POKUSOV_KLUCA; i += 1) {
    const miesto = `${kluc}\n${i}`;
    const obsadene = mapa.get(miesto);
    if (!obsadene && mapa.size < MAX_POKUSOV_IZOLATU) return zluc(mapa, miesto, teraz, limit, () => vlastne(teraz), zdroje.waitUntil);
    if (obsadene && (!bezi || obsadene.zaciatok >= bezi.zaciatok)) bezi = obsadene;
  }
  return bezi && { ...bezi, nova: false };
}

/** Prečíta objekt z R2 a overí veľkosť a SHA-256 tela. / Reads an R2 object and checks its size and SHA-256. */
async function precitajZR2(zdroje: ZdrojeTlace, kluc: string, velkost: number, hash: string | null, limit: number): Promise<Uint8Array<ArrayBuffer>> {
  let objekt: ObjektR2 | null;
  try {
    objekt = await zdroje.zverejnene.get(kluc);
  } catch {
    throw new ChybaTlace('r2.error');
  }
  if (!objekt) throw new ChybaTlace('r2.missing');
  if (objekt.size !== velkost && hash !== null) throw new ChybaTlace('object.sizeMismatch');
  if (objekt.size > limit) throw new ChybaTlace('object.tooLarge');
  const bajty = new Uint8Array(await objekt.arrayBuffer());
  if (hash === null) return bajty;
  if (bajty.length !== velkost) throw new ChybaTlace('object.sizeMismatch');
  if ((await sha256(bajty)) !== hash) throw new ChybaTlace('object.hashMismatch');
  return bajty;
}

/**
 * Objekt z R2 v limite, overený a uložený do Cache API – celé v jednej práci, aby sa uložil aj po odchode návštevníka.
 * Kľúč zablokuje len toto: skutočný neúspech R2, nie čakanie na cudziu prácu (V-1).
 * An R2 object, verified and cached as one piece of work; only a real R2 failure blocks the key.
 */
async function objektZR2(zdroje: ZdrojeTlace, kes: KesTlace | null, klucKese: string, kluc: string, { velkost, hash }: PolozkaManifestu, teraz: number, odklad: number): Promise<Uint8Array<ArrayBuffer>> {
  let bajty: Uint8Array<ArrayBuffer>;
  try {
    bajty = await sLimitom(precitajZR2(zdroje, kluc, velkost, hash, LIMITY_TLACE.obrazok), limitR2(zdroje), 'r2.timeout');
  } catch (error) {
    zablokuj(zdroje, kluc, teraz, odklad);
    throw error;
  }
  const hlavicky = { ETag: `"${hash}"`, [VELKOST]: String(bajty.length), 'Cache-Control': `max-age=${ZALOHA_MS / 1000}` };
  await doKese(kes, klucKese, new Response(bajty, { headers: hlavicky }), zdroje);
  return bajty;
}

/**
 * Obrázok z Cache API ako prúd s kontrolou dĺžky – bez kopírovania celého tela (až 1 MiB) do pamäte (Laboratórium,
 * I6). Uložená veľkosť musí sedieť s manifestom (inak null – záznam je poškodený) a prúd zlyhá, ak bajtov príde iný
 * počet: celé telo inej dĺžky klient nikdy nedostane a `poskodeny` záznam zmaže, aby ďalšia požiadavka čítala R2
 * (Strážca R2-N2). Zrušenie klientom za poškodenie nepovažuje. HTML a CSS idú cez overenaKopia().
 * A cached image as a length-checked stream; a wrong length aborts the stream and reports the entry as damaged.
 */
function prudZKese(odpoved: Response, velkost: number, poskodeny: () => void): ReadableStream<Uint8Array> | null {
  if (odpoved.headers.get(VELKOST) !== String(velkost) || !odpoved.body) return null;
  let precitane = 0;
  const nesedi = (ovladac: TransformStreamDefaultController<Uint8Array>): void => {
    zaloguj('cache.sizeMismatch');
    poskodeny();
    ovladac.error(new ChybaTlace('cache.sizeMismatch'));
  };
  const kontrola = new TransformStream<Uint8Array, Uint8Array>({
    transform(kus, ovladac) {
      precitane += kus.byteLength;
      if (precitane > velkost) nesedi(ovladac);
      else ovladac.enqueue(kus);
    },
    flush(ovladac) {
      if (precitane !== velkost) nesedi(ovladac);
    },
  });
  const prud = odpoved.body.pipeThrough(kontrola);
  // Workers: natívny FixedLengthStream dá odpovedi Content-Length – klient pozná useknuté telo aj bez nás.
  // On Workers the native FixedLengthStream also sets Content-Length, so a client detects a cut body on its own.
  const nativny = (globalThis as { FixedLengthStream?: new (dlzka: number) => TransformStream<Uint8Array, Uint8Array> }).FixedLengthStream;
  return nativny ? prud.pipeThrough(new nativny(velkost)) : prud;
}

/**
 * HTML či CSS z Cache API až po novom overení SHA-256 celého tela (K1-N8): cudzie alebo poškodené telo sa klientovi
 * nepošle ani sčasti – vráti null a ohlási ho cez `poskodeny` (nedostupná cache za poškodenie neplatí). Stojí ≈ 0,1 ms
 * CPU na bežnú stránku, ≈ 1 ms na 1 MiB. Hash je z manifestu, pri zálohe len z ETagu záznamu: tam overenie chráni
 * pred poškodením, nie pred cudzím zapisovateľom – preto smie meno priestoru použiť len tento Worker (ADR-0016).
 * Cached HTML or CSS, re-hashed before a single byte is sent; null when the body does not match or cannot be read.
 */
async function overenaKopia(odpoved: Response, polozka: PolozkaManifestu, hash: string, zdroje: ZdrojeTlace, poskodeny: () => void): Promise<Uint8Array<ArrayBuffer> | null> {
  try {
    const bajty = await kesSLimitom(citajTelo(odpoved, limitTypu(polozka.typ)), zdroje);
    if ((await sha256(bajty)) !== hash) throw new ChybaTlace('cache.hashMismatch');
    return bajty;
  } catch (error) {
    const kod = kodChyby(error, 'cache.matchFailed');
    zaloguj(kod);
    if (kod === 'cache.hashMismatch' || kod === 'cache.sizeMismatch') poskodeny();
    return null;
  }
}

/**
 * Obsah objektu: aktuálna verzia z Cache API, inak z R2 (zlúčené súbežné čítania, limit 1,5 s, overenie pred uložením,
 * po opustenom čítaní najviac jeden vlastný pokus), pri chybe posledná kópia tej istej stránky (záloha), inak null.
 * Zálohu inej verzie má len HTML: adresa `/o/<hash>` nesie hash v mene, iný obsah na nej nemá čo hľadať.
 * Current copy, R2, backup (HTML only) or null.
 */
async function precitaj(portal: Portal, polozka: PolozkaManifestu, klucKese: string, zdroje: ZdrojeTlace): Promise<{ telo: ReadableStream<Uint8Array> | Uint8Array<ArrayBuffer>; zaloha: boolean } | null> {
  const kes = await otvorKes(zdroje);
  const ulozene = await zKese(kes, klucKese, zdroje);
  const hashKopie = ETAG_HASH.exec(ulozene?.headers.get('ETag') ?? '')?.[1];
  const zmaz = (): void => {
    if (kes) zmazPoskodeny(kes, klucKese, zdroje);
  };
  // Poškodený záznam prepíše správna kópia z R2; zmaže sa, len ak ju R2 nedá. / Overwritten from R2, else deleted.
  let poskodeny = false;
  const oznac = (): void => {
    poskodeny = true;
  };
  if (ulozene && hashKopie === polozka.hash) {
    const text = polozka.typ === 'html' || polozka.typ === 'css';
    const telo = text ? await overenaKopia(ulozene, polozka, polozka.hash, zdroje, oznac) : prudZKese(ulozene, polozka.velkost, zmaz);
    if (telo) return { telo, zaloha: false };
  }
  // Poškodený záznam nie je ani záloha. / A damaged entry is no backup either.
  const zaloha = ulozene && polozka.typ === 'html' && hashKopie !== undefined && hashKopie !== polozka.hash ? { odpoved: ulozene, hash: hashKopie } : null;
  const kluc = klucObjektu(portal.slug, polozka);
  const odklad = zaloha ? ODKLAD_SO_ZALOHOU_MS : ODKLAD_BEZ_ZALOHY_MS;
  const nacitaj = (teraz: number): Promise<Uint8Array<ArrayBuffer>> => objektZR2(zdroje, kes, klucKese, kluc, polozka, teraz, odklad);
  try {
    if (blokovane(zdroje, kluc, cas(zdroje))) throw new ChybaTlace('r2.backoff');
    const telo = await ziskaj(zdroje, {
      spolocne: zdroje.pamat.citania,
      pokusy: zdroje.pamat.pokusyObjektu,
      kluc: `${klucKese}\n${kluc}`,
      klucR2: kluc,
      limit: limitR2(zdroje) + limitKese(zdroje), // čítanie a uloženie / the read and the cache write
      kod: 'r2.abandoned',
      zlucene: nacitaj,
      vlastne: nacitaj,
    });
    return { telo, zaloha: false };
  } catch (error) {
    const kod = kodChyby(error, 'r2.error');
    if (kod !== 'r2.backoff') zaloguj(kod);
    const telo = zaloha && (await overenaKopia(zaloha.odpoved, polozka, zaloha.hash, zdroje, oznac));
    if (poskodeny) zmaz();
    return telo ? { telo, zaloha: true } : null;
  }
}

/** Uloží manifest do pamäte; oneskorená práca neprepíše novší (V-1). / Late work never replaces a newer manifest. */
function dotykni(zdroje: ZdrojeTlace, slug: string, novy: ZaznamManifestu): ZaznamManifestu {
  const { manifesty } = zdroje.pamat;
  const doterajsi = manifesty.get(slug);
  const zaznam = doterajsi && doterajsi.ziskane > novy.ziskane ? doterajsi : novy;
  manifesty.delete(slug);
  manifesty.set(slug, zaznam);
  for (const najstarsi of manifesty.keys()) {
    if (manifesty.size <= MAX_MANIFESTOV) break;
    manifesty.delete(najstarsi);
  }
  return zaznam;
}

/** Manifest: L1 (pamäť izolátu) → L2 (Cache API) → L3 (R2); zlúčené obnovy. / Manifest from L1, L2 or L3. */
async function nacitajManifest(portal: Portal, domena: string, hostitel: string, zdroje: ZdrojeTlace): Promise<ZaznamManifestu | null> {
  const l1 = zdroje.pamat.manifesty.get(portal.slug);
  const teraz = cas(zdroje);
  if (l1 && teraz - l1.ziskane < CERSTVOST_MS) return dotykni(zdroje, portal.slug, l1);
  // Portál bez manifestu aj zálohy počas odkladu nehľadá ani v Cache API (Laboratórium, T22). / No lookups at all.
  const bez = zdroje.pamat.bezManifestu.get(portal.slug);
  if (bez !== undefined) {
    if (bez > teraz) return null;
    zdroje.pamat.bezManifestu.delete(portal.slug);
  }
  // Najdlhšia obnova: Cache API (otvorenie, záznam, telo, uloženie, záloha) a R2 – predvolene spolu 3 s.
  // The longest refresh: five Cache API steps and one R2 read, 3 s with the default limits.
  const limit = limitR2(zdroje) + 5 * limitKese(zdroje);
  try {
    // Kto sa cudzej obnovy nedočká, prečíta R2 sám a až potom siahne po zálohe (K1-N2, V-1).
    // A waiter whose refresh was abandoned reads R2 once by itself before falling back to the last good manifest.
    return await ziskaj(zdroje, {
      spolocne: zdroje.pamat.obnovy,
      pokusy: zdroje.pamat.pokusyManifestu,
      kluc: portal.slug,
      klucR2: klucManifestu(portal.slug),
      limit,
      kod: 'manifest.timeout',
      zlucene: (od) => obnovManifest(portal, domena, hostitel, zdroje, l1, od),
      vlastne: (od) => vlastnyManifest(portal, domena, hostitel, zdroje, od),
    });
  } catch (error) {
    zaloguj(kodChyby(error, 'manifest.error'));
    return poslednyManifest(portal, domena, hostitel, zdroje, teraz);
  }
}

const klucManifestuVKesi = (hostitel: string): string => `https://${hostitel}/.prometeum/manifest`;

/** Čas získania manifestu z hlavičky záznamu; chýbajúci, nečíselný či z budúcnosti = null. / The fetch time or null. */
function casZiskania(ulozene: Response | undefined, teraz: number): number | null {
  const cas = Number(ulozene?.headers.get(ZISKANE) ?? Number.NaN);
  return Number.isSafeInteger(cas) && cas <= teraz + ODCHYLKA_HODIN_MS ? cas : null;
}

/** Posledný dobrý manifest ≤ 24 h pre čakateľa, ktorý sa obnovy nedočkal: L1, inak vlastné čítanie L2. / Last good one. */
async function poslednyManifest(portal: Portal, domena: string, hostitel: string, zdroje: ZdrojeTlace, teraz: number): Promise<ZaznamManifestu | null> {
  const l1 = zdroje.pamat.manifesty.get(portal.slug);
  if (l1 && teraz - l1.ziskane <= ZALOHA_MS) return dotykni(zdroje, portal.slug, l1);
  const l2 = await zKese(await otvorKes(zdroje), klucManifestuVKesi(hostitel), zdroje);
  const ziskane = casZiskania(l2, teraz);
  const zaznam = l2 && ziskane !== null && teraz - ziskane <= ZALOHA_MS ? await zManifestovejKese(l2, ziskane, portal, domena, zdroje) : null;
  return zaznam && dotykni(zdroje, portal.slug, zaznam);
}

/** Manifest z R2 v limite, overený a uložený do pamäte aj Cache API. / The manifest from R2, validated and cached. */
async function manifestZR2(portal: Portal, domena: string, hostitel: string, zdroje: ZdrojeTlace, kes: KesTlace | null | Promise<KesTlace | null>, teraz: number): Promise<ZaznamManifestu> {
  const bajty = await sLimitom(precitajZR2(zdroje, klucManifestu(portal.slug), 0, null, LIMITY_TLACE.manifest), limitR2(zdroje), 'r2.timeout');
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bajty);
  } catch {
    throw new ChybaTlace('manifest.notUtf8');
  }
  const vysledok = parseManifest(text, { portal, domena });
  if (!vysledok.ok) throw new ChybaTlace(`manifest.invalid ${vysledok.issues.map((issue) => issue.code).join(',')}`);
  const zaznam = dotykni(zdroje, portal.slug, { manifest: vysledok.manifest, ziskane: teraz });
  await doKese(await kes, klucManifestuVKesi(hostitel), new Response(text, { headers: { [ZISKANE]: String(teraz), 'Cache-Control': `max-age=${ZALOHA_MS / 1000}` } }), zdroje);
  return zaznam;
}

/**
 * Vlastný pokus čakateľa: rovno R2; Cache API sa otvára súbežne a slúži len na uloženie. Zálohu hľadá volajúci.
 * A waiter's own read: R2 at once, the Cache API is opened meanwhile and only written to.
 */
async function vlastnyManifest(portal: Portal, domena: string, hostitel: string, zdroje: ZdrojeTlace, teraz: number): Promise<ZaznamManifestu> {
  try {
    return await manifestZR2(portal, domena, hostitel, zdroje, otvorKes(zdroje), teraz);
  } catch (error) {
    zablokuj(zdroje, klucManifestu(portal.slug), teraz, ODKLAD_BEZ_ZALOHY_MS);
    throw error;
  }
}

async function obnovManifest(portal: Portal, domena: string, hostitel: string, zdroje: ZdrojeTlace, l1: ZaznamManifestu | undefined, teraz: number): Promise<ZaznamManifestu | null> {
  const kluc = klucManifestu(portal.slug);
  const platny = (zaznam: ZaznamManifestu | null | undefined): zaznam is ZaznamManifestu => zaznam != null && teraz - zaznam.ziskane <= ZALOHA_MS;
  const odlozene = blokovane(zdroje, kluc, teraz);
  if (odlozene && platny(l1)) return l1;
  const kes = await otvorKes(zdroje);
  const klucKese = klucManifestuVKesi(hostitel);
  // L2 sa parsuje, len ak je čerstvý alebo ak R2 zlyhá – najprv sa prečíta len čas získania (Strážca S1).
  // L2 is parsed only when fresh or when R2 fails; first only its fetch time is read.
  let l2 = await zKese(kes, klucKese, zdroje);
  const cas = casZiskania(l2, teraz);
  if (cas === null) l2 = undefined;
  const l2Ziskane = cas ?? 0;
  if (l2 && teraz - l2Ziskane < CERSTVOST_MS) {
    const cerstvy = await zManifestovejKese(l2, l2Ziskane, portal, domena, zdroje);
    l2 = undefined; // telo je prečítané / the body is consumed
    if (cerstvy) return dotykni(zdroje, portal.slug, cerstvy);
  }
  const zaloha = async (): Promise<ZaznamManifestu | null> => {
    let najlepsi = platny(l1) ? l1 : null;
    if (l2 && teraz - l2Ziskane <= ZALOHA_MS && (!najlepsi || l2Ziskane > najlepsi.ziskane)) {
      najlepsi = (await zManifestovejKese(l2, l2Ziskane, portal, domena, zdroje)) ?? najlepsi;
    }
    return najlepsi ? dotykni(zdroje, portal.slug, najlepsi) : null;
  };
  if (odlozene) {
    const z = await zaloha();
    if (!z) bezZalohy(zdroje, portal.slug, zdroje.pamat.neuspechy.get(kluc) ?? teraz);
    return z;
  }
  try {
    return await manifestZR2(portal, domena, hostitel, zdroje, kes, teraz);
  } catch (error) {
    zaloguj(kodChyby(error, 'manifest.error'));
    const z = await zaloha();
    zablokuj(zdroje, kluc, teraz, z ? ODKLAD_SO_ZALOHOU_MS : ODKLAD_BEZ_ZALOHY_MS);
    if (!z) bezZalohy(zdroje, portal.slug, teraz + ODKLAD_BEZ_ZALOHY_MS);
    return z;
  }
}

/** Zapamätá si portál bez manifestu aj zálohy do konca odkladu. / Remembers a portal without any manifest. */
function bezZalohy(zdroje: ZdrojeTlace, slug: string, doKedy: number): void {
  const { bezManifestu } = zdroje.pamat;
  if (bezManifestu.size >= MAX_NEUSPECHOV) bezManifestu.clear();
  bezManifestu.set(slug, doKedy);
}

async function zManifestovejKese(ulozene: Response, ziskane: number, portal: Portal, domena: string, zdroje: ZdrojeTlace): Promise<ZaznamManifestu | null> {
  try {
    const bajty = await kesSLimitom(citajTelo(ulozene, LIMITY_TLACE.manifest), zdroje);
    const vysledok = parseManifest(new TextDecoder().decode(bajty), { portal, domena });
    return vysledok.ok ? { manifest: vysledok.manifest, ziskane } : null;
  } catch (error) {
    zaloguj(kodChyby(error, 'cache.matchFailed'));
    return null;
  }
}

/** Text 503 vo všetkých jazykoch (keď nie je ani statická stránka). / The 503 text in every language. */
export function textNedostupne(): string {
  return `${(['sk', 'cs', 'en'] as const).map((jazyk) => message(jazyk, 'error.unavailable')).join('\n')}\n`;
}
