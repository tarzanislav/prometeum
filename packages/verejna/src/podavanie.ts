// Podávanie vytlačeného portálu z R2 (ADR-0016, body 3 – 6): manifest v troch úrovniach (pamäť izolátu, Cache API,
// R2 s limitom 1,5 s), objekty cez Cache API s kľúčom `https://<hostiteľ><kanonická cesta>`, 304 a HEAD len
// z manifestu, overenie veľkosti a SHA-256 pred uložením, záloha ≤ 24 h, inak 503. Kľúč R2 vzniká len z overenej
// položky manifestu – nikdy z textu požiadavky. Z R2 sa len číta (väzba je zabalená v index.ts, len `get`).
// Serving a printed portal from R2: a three-level manifest, per-host Cache API entries, 304/HEAD from the manifest,
// size and SHA-256 checks before caching, a ≤ 24 h backup copy or 503. R2 keys only come from validated entries.
import { LIMITY_TLACE, TYPY_OBSAHU, klucManifestu, klucObjektu, message, parseManifest, resolvePath } from '@prometeum/jadro';
import type { Language, Manifest, PolozkaManifestu, Portal } from '@prometeum/jadro';
import { secure } from './headers.ts';

/** Meno vlastného priestoru Cache API (nie `caches.default`). / The Cache API namespace. */
export const NAZOV_KESE = 'prometeum-tlac-v1';
/** Limit čítania z R2 vrátane tela. / Time limit of an R2 read including its body. */
export const LIMIT_R2_MS = 1500;
/** Čerstvosť manifestu od získania z R2. / Manifest freshness since it was fetched from R2. */
export const CERSTVOST_MS = 60_000;
/** Najstaršia záloha (manifest aj objekt). / The oldest backup that may be served. */
export const ZALOHA_MS = 86_400_000;
/** Najviac manifestov v pamäti izolátu (LRU). / Manifests kept per isolate (LRU). */
export const MAX_MANIFESTOV = 8;
/** Po zlyhaní R2 sa ten istý kľúč znova skúsi až po tomto čase (so zálohou / bez nej). / Retry back-off. */
export const ODKLAD_SO_ZALOHOU_MS = 60_000;
export const ODKLAD_BEZ_ZALOHY_MS = 10_000;
/** Interné hlavičky záznamov v Cache API – klient ich nikdy nedostane. / Internal cache headers. */
const ZISKANE = 'X-Prometeum-Ziskane';
const VELKOST = 'X-Prometeum-Velkost';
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
  readonly citania = new Map<string, Spolocne<Uint8Array>>();
  readonly neuspechy = new Map<string, number>();
  /** portál bez platného manifestu aj zálohy → do kedy sa nehľadá ani v Cache API / no manifest, no backup until */
  readonly bezManifestu = new Map<string, number>();
}

/** Zlúčená práca so začiatkom – staršiu než limit už nik nečaká (mohla uviaznuť). / Shared work with its start. */
interface Spolocne<T> {
  readonly zaciatok: number;
  readonly praca: Promise<T>;
}

/**
 * Zlúči súbežné volania s tým istým kľúčom. Práca staršia než `limit` sa nahradí novou – ak pôvodná požiadavka
 * skončila a jej I/O uviazlo, ďalšie nečakajú navždy. / Coalesces calls; work older than the limit is replaced.
 */
function zluc<T>(mapa: Map<string, Spolocne<T>>, kluc: string, teraz: number, limit: number, vytvor: () => Promise<T>): Promise<T> {
  const bezi = mapa.get(kluc);
  if (bezi && teraz - bezi.zaciatok <= limit) return bezi.praca;
  const zaznam: Spolocne<T> = {
    zaciatok: teraz,
    praca: vytvor().finally(() => {
      if (mapa.get(kluc) === zaznam) mapa.delete(kluc);
    }),
  };
  mapa.set(kluc, zaznam);
  return zaznam.praca;
}

/** Zdroje podávania tlače; `hodiny`, `limitR2` a `waitUntil` menia len testy a vstupný bod. / Serving resources. */
export interface ZdrojeTlace {
  readonly zverejnene: CitacR2;
  readonly kes: () => Promise<KesTlace>;
  readonly pamat: PamatIzolatu;
  readonly hodiny?: () => number;
  readonly limitR2?: number;
  readonly waitUntil?: (praca: Promise<unknown>) => void;
}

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

/** Prísľub s časovým limitom; časovač sa po skončení zruší. / A promise with a time limit. */
function sLimitom<T>(praca: Promise<T>, ms: number): Promise<T> {
  let casovac: ReturnType<typeof setTimeout> | null = null;
  const limit = new Promise<never>((_, reject) => {
    casovac = setTimeout(() => reject(new ChybaTlace('r2.timeout')), ms);
  });
  return Promise.race([praca, limit]).finally(() => {
    if (casovac !== null) clearTimeout(casovac);
  });
}

function hex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('');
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
    return await zdroje.kes();
  } catch {
    zaloguj('cache.unavailable');
    return null;
  }
}

async function zKese(kes: KesTlace | null, kluc: string): Promise<Response | undefined> {
  try {
    return (await kes?.match(kluc)) ?? undefined;
  } catch {
    zaloguj('cache.matchFailed');
    return undefined;
  }
}

/** Práca po odpovedi: cez waitUntil, ak ho prostredie má, inak sa počká. / Work after the response. */
function poOdpovedi(praca: Promise<void>, zdroje: ZdrojeTlace): Promise<void> {
  if (zdroje.waitUntil) {
    zdroje.waitUntil(praca);
    return Promise.resolve();
  }
  return praca;
}

/** Uloží do Cache API (najlepšia snaha, aj cez waitUntil). / Stores into the Cache API, best effort. */
function doKese(kes: KesTlace | null, kluc: string, odpoved: Response, zdroje: ZdrojeTlace): Promise<void> {
  if (!kes) return Promise.resolve();
  return poOdpovedi(kes.put(kluc, odpoved).catch(() => zaloguj('cache.putFailed')), zdroje);
}

/**
 * Záznam s telom inej dĺžky, než má uložená veľkosť, sa zmaže (cez waitUntil) – ďalšia požiadavka prečíta R2 a uloží
 * správnu kópiu; inak by rovnako dopadla každá požiadavka v DC až 24 h (Strážca R2-N2). / Drops a damaged entry.
 */
function zmazPoskodeny(kes: KesTlace, kluc: string, zdroje: ZdrojeTlace): void {
  zaloguj('cache.sizeMismatch');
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

/** Prečíta objekt z R2 a overí veľkosť a SHA-256 tela. / Reads an R2 object and checks its size and SHA-256. */
async function precitajZR2(zdroje: ZdrojeTlace, kluc: string, velkost: number, hash: string | null, limit: number): Promise<Uint8Array> {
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
  if (hex(await crypto.subtle.digest('SHA-256', bajty)) !== hash) throw new ChybaTlace('object.hashMismatch');
  return bajty;
}

/**
 * Telo záznamu z Cache API ako prúd s kontrolou dĺžky – bez kopírovania celého tela do pamäte (Laboratórium, I6).
 * Do cache ide len telo, ktoré prešlo kontrolou SHA-256, preto sa znova nečíta celé; dĺžka sa však overí: uložená
 * veľkosť musí sedieť s očakávanou (inak null – záznam je poškodený) a prúd zlyhá, ak bajtov príde iný počet. Celé
 * telo inej dĺžky klient nikdy nedostane: prúd sa preruší (pri 200 sa už nedá vziať späť – I6) a `poskodeny` záznam
 * zmaže, aby ďalšia požiadavka čítala R2 (Strážca R2-N2). Zrušenie klientom za poškodenie nepovažuje.
 * The cached body as a length-checked stream; a wrong length aborts the stream and reports the entry as damaged.
 */
function prudZKese(odpoved: Response, ocakavana: number | null, poskodeny: () => void): ReadableStream<Uint8Array> | null {
  const ulozena = Number(odpoved.headers.get(VELKOST) ?? Number.NaN);
  const velkost = Number.isSafeInteger(ulozena) && ulozena > 0 ? ulozena : null;
  if ((ocakavana !== null && velkost !== ocakavana) || !odpoved.body) return null;
  if (velkost === null) return odpoved.body;
  let precitane = 0;
  const nesedi = (ovladac: TransformStreamDefaultController<Uint8Array>): void => {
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
 * Obsah objektu: aktuálna verzia z Cache API (prúdom), inak z R2 (zlúčené súbežné čítania, limit 1,5 s, overenie
 * pred uložením), pri chybe posledná kópia tej istej adresy (záloha), inak null. / Current copy, R2, backup or null.
 */
async function precitaj(portal: Portal, polozka: PolozkaManifestu, klucKese: string, zdroje: ZdrojeTlace): Promise<{ telo: ReadableStream<Uint8Array> | Uint8Array; zaloha: boolean } | null> {
  const etag = `"${polozka.hash}"`;
  const kes = await otvorKes(zdroje);
  let ulozene = await zKese(kes, klucKese);
  const poskodeny = (): void => {
    if (kes) zmazPoskodeny(kes, klucKese, zdroje);
  };
  if (ulozene && ulozene.headers.get('ETag') === etag) {
    const prud = prudZKese(ulozene, polozka.velkost, poskodeny);
    if (prud) return { telo: prud, zaloha: false };
    ulozene = undefined; // poškodený záznam nie je ani záloha / a damaged entry is no backup either
  }
  const kluc = klucObjektu(portal.slug, polozka);
  const teraz = (zdroje.hodiny ?? Date.now)();
  try {
    if (blokovane(zdroje, kluc, teraz)) throw new ChybaTlace('r2.backoff');
    const limit = zdroje.limitR2 ?? LIMIT_R2_MS;
    const citanie = zluc(zdroje.pamat.citania, `${klucKese}\n${kluc}`, teraz, limit, () => precitajZR2(zdroje, kluc, polozka.velkost, polozka.hash, LIMITY_TLACE.obrazok));
    // Každý čakateľ má vlastný limit – aj keby pôvodná požiadavka skončila. / Every waiter has its own time limit.
    const bajty = await sLimitom(citanie, limit);
    const hlavicky = { ETag: etag, [VELKOST]: String(bajty.length), 'Cache-Control': `max-age=${ZALOHA_MS / 1000}` };
    await doKese(kes, klucKese, new Response(bajty, { headers: hlavicky }), zdroje);
    return { telo: bajty, zaloha: false };
  } catch (error) {
    const kod = error instanceof ChybaTlace ? error.message : 'r2.error';
    if (kod !== 'r2.backoff') {
      zaloguj(kod);
      zablokuj(zdroje, kluc, teraz, ulozene ? ODKLAD_SO_ZALOHOU_MS : ODKLAD_BEZ_ZALOHY_MS);
    }
    const prud = ulozene ? prudZKese(ulozene, null, poskodeny) : null;
    return prud ? { telo: prud, zaloha: true } : null;
  }
}

function dotykni(zdroje: ZdrojeTlace, slug: string, zaznam: ZaznamManifestu): ZaznamManifestu {
  const { manifesty } = zdroje.pamat;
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
  const teraz = (zdroje.hodiny ?? Date.now)();
  if (l1 && teraz - l1.ziskane < CERSTVOST_MS) return dotykni(zdroje, portal.slug, l1);
  // Portál bez manifestu aj zálohy počas odkladu nehľadá ani v Cache API (Laboratórium, T22). / No lookups at all.
  const bez = zdroje.pamat.bezManifestu.get(portal.slug);
  if (bez !== undefined) {
    if (bez > teraz) return null;
    zdroje.pamat.bezManifestu.delete(portal.slug);
  }
  const limit = zdroje.limitR2 ?? LIMIT_R2_MS;
  return zluc(zdroje.pamat.obnovy, portal.slug, teraz, 2 * limit, () => obnovManifest(portal, domena, hostitel, zdroje, l1, teraz));
}

async function obnovManifest(portal: Portal, domena: string, hostitel: string, zdroje: ZdrojeTlace, l1: ZaznamManifestu | undefined, teraz: number): Promise<ZaznamManifestu | null> {
  const kluc = klucManifestu(portal.slug);
  const platny = (zaznam: ZaznamManifestu | null | undefined): zaznam is ZaznamManifestu => zaznam != null && teraz - zaznam.ziskane <= ZALOHA_MS;
  const odlozene = blokovane(zdroje, kluc, teraz);
  if (odlozene && platny(l1)) return l1;
  const kes = await otvorKes(zdroje);
  const klucKese = `https://${hostitel}/.prometeum/manifest`;
  // L2 sa parsuje, len ak je čerstvý alebo ak R2 zlyhá – najprv sa prečíta len čas získania (Strážca S1).
  // L2 is parsed only when fresh or when R2 fails; first only its fetch time is read.
  let l2 = await zKese(kes, klucKese);
  const l2Ziskane = Number(l2?.headers.get(ZISKANE) ?? Number.NaN);
  if (!Number.isSafeInteger(l2Ziskane)) l2 = undefined;
  if (l2 && teraz - l2Ziskane < CERSTVOST_MS) {
    const cerstvy = await zManifestovejKese(l2, l2Ziskane, portal, domena);
    l2 = undefined; // telo je prečítané / the body is consumed
    if (cerstvy) return dotykni(zdroje, portal.slug, cerstvy);
  }
  const zaloha = async (): Promise<ZaznamManifestu | null> => {
    let najlepsi = platny(l1) ? l1 : null;
    if (l2 && teraz - l2Ziskane <= ZALOHA_MS && (!najlepsi || l2Ziskane > najlepsi.ziskane)) {
      najlepsi = (await zManifestovejKese(l2, l2Ziskane, portal, domena)) ?? najlepsi;
    }
    return najlepsi ? dotykni(zdroje, portal.slug, najlepsi) : null;
  };
  if (odlozene) {
    const z = await zaloha();
    if (!z) bezZalohy(zdroje, portal.slug, zdroje.pamat.neuspechy.get(kluc) ?? teraz);
    return z;
  }
  try {
    const bajty = await sLimitom(precitajZR2(zdroje, kluc, 0, null, LIMITY_TLACE.manifest), zdroje.limitR2 ?? LIMIT_R2_MS);
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bajty);
    } catch {
      throw new ChybaTlace('manifest.notUtf8');
    }
    const vysledok = parseManifest(text, { portal, domena });
    if (!vysledok.ok) throw new ChybaTlace(`manifest.invalid ${vysledok.issues.map((issue) => issue.code).join(',')}`);
    const zaznam = dotykni(zdroje, portal.slug, { manifest: vysledok.manifest, ziskane: teraz });
    await doKese(kes, klucKese, new Response(text, { headers: { [ZISKANE]: String(teraz), 'Cache-Control': `max-age=${ZALOHA_MS / 1000}` } }), zdroje);
    return zaznam;
  } catch (error) {
    zaloguj(error instanceof ChybaTlace ? error.message : 'manifest.error');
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

async function zManifestovejKese(ulozene: Response, ziskane: number, portal: Portal, domena: string): Promise<ZaznamManifestu | null> {
  try {
    const vysledok = parseManifest(await ulozene.text(), { portal, domena });
    return vysledok.ok ? { manifest: vysledok.manifest, ziskane } : null;
  } catch {
    return null;
  }
}

/** Text 503 vo všetkých jazykoch (keď nie je ani statická stránka). / The 503 text in every language. */
export function textNedostupne(): string {
  return `${(['sk', 'cs', 'en'] as const).map((jazyk) => message(jazyk, 'error.unavailable')).join('\n')}\n`;
}
