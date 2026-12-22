// Vstup Workera Laboratória (ADR-0020, bod 5) – beží len lokálne vo workerd cez createTestHarness, nikdy sa nenasadzuje.
// Produkčný vytvorWorker() z packages/verejna/src/index.ts s testovacím registrom (worker/register.json; produkčný
// portaly/register.json ostáva „preparing“). Obal väzieb len tu, nie v produkčnom kóde: počíta volania čítača (jedno =
// jedna operácia get v R2; podľa druhu a kľúča) a na pokyn laboratória simuluje výpadok či oneskorenie R2 – teda
// výnimku alebo pomalú odpoveď služby CITAC – a výpadok ASSETS. Riadiaci hostiteľ
// laboratorium.invalid (RFC 2606) má kľúč behu (premenná LAB_TOKEN, 32 náhodných bajtov v hex od poistky – nie je to
// prihlasovací údaj, platí len pre tento lokálny proces): na výzvu /identita?vyzva=… odpovie HMAC-SHA-256(kľúč, výzva)
// (Web Crypto) – tak poistka overí, že hovorí s workerd, ktorý sama spustila, bez toho, aby kľúč poslala; ostatné
// riadiace cesty prijme len s hlavičkou s kľúčom behu.
// Laboratory Worker entry, local only: the production factory with a test registry; counts calls of the R2 reader (one
// call is one R2 read) and injects R2/ASSETS faults on request. The control host answers the identity challenge with an HMAC of the per-run key and
// accepts other control requests only with the key header.
import register from './register.json' with { type: 'json' };
import { vytvorWorker } from '../../verejna/src/index.ts';

const RIADENIE = 'laboratorium.invalid';
const HLAVICKA = 'X-Laboratorium-Riadenie';
const HEX_64 = /^[0-9a-f]{64}$/;
const worker = vytvorWorker(register);
const nastavenie = { vypadokR2: false, oneskorenieR2Ms: 0, vypadokAssets: false };
const pocty = { get: 0, manifest: 0, objekty: 0, chyby: 0, kluce: new Map() };

/** Obal služby CITAC – počíta a na pokyn spomalí či zlyhá. / A counting, fault-injecting wrapper of the reader. */
function obalCitaca(env) {
  return {
    async get(kluc) {
      pocty.get += 1;
      if (kluc.endsWith('/manifest.json')) pocty.manifest += 1;
      else pocty.objekty += 1;
      pocty.kluce.set(kluc, (pocty.kluce.get(kluc) ?? 0) + 1);
      if (nastavenie.oneskorenieR2Ms > 0) await new Promise((resolve) => setTimeout(resolve, nastavenie.oneskorenieR2Ms));
      if (nastavenie.vypadokR2) {
        pocty.chyby += 1;
        throw new Error('laboratorium: R2 vypadok');
      }
      return env.CITAC.get(kluc);
    },
  };
}

/**
 * Hlavička riadenia = kľúč behu? Porovnanie v konštantnom čase (crypto.subtle.timingSafeEqual vo workerd) na 64
 * znakoch hex – dĺžka je pevná, nič neprezradí (Strážca R2-I4). / Constant-time comparison of the control header.
 */
function jeKlucBehu(hlavicka, kluc) {
  if (typeof hlavicka !== 'string' || !HEX_64.test(hlavicka)) return false;
  const kodovac = new TextEncoder();
  return crypto.subtle.timingSafeEqual(kodovac.encode(hlavicka), kodovac.encode(kluc));
}

const zlyhaneAssets = { fetch: () => Promise.reject(new Error('laboratorium: ASSETS vypadok')) };

function riadenie(url) {
  if (url.pathname === '/prazdna') return new Response('ok');
  if (url.pathname === '/procesor') {
    // Pevná práca v izoláte – laboratórium podľa nej nájde proces workerd s naším Workerom. / Fixed CPU work.
    let x = 0;
    for (let i = 0; i < 20_000_000; i += 1) x = (x + i * 31) % 1_000_003;
    return new Response(String(x));
  }
  if (url.pathname === '/stav') {
    return Response.json({ ...pocty, kluce: Object.fromEntries(pocty.kluce), nastavenie });
  }
  if (url.pathname === '/nastav') {
    const cislo = Number(url.searchParams.get('oneskorenieR2Ms') ?? '0');
    nastavenie.vypadokR2 = url.searchParams.get('vypadokR2') === '1';
    nastavenie.oneskorenieR2Ms = Number.isSafeInteger(cislo) && cislo >= 0 && cislo <= 30_000 ? cislo : 0;
    nastavenie.vypadokAssets = url.searchParams.get('vypadokAssets') === '1';
    return Response.json(nastavenie);
  }
  return new Response(null, { status: 404 });
}

/**
 * Odpoveď na výzvu identity: HMAC-SHA-256(kľúč behu, výzva) v hex. Kľúč z tejto funkcie nikdy neodíde.
 * The identity answer: HMAC-SHA-256 of the challenge under the run key, as hex.
 */
async function identita(vyzva, klucHex) {
  if (!HEX_64.test(vyzva)) return new Response(null, { status: 400 });
  const kluc = Uint8Array.from({ length: 32 }, (_, i) => Number.parseInt(klucHex.slice(2 * i, 2 * i + 2), 16));
  const hmac = await crypto.subtle.importKey('raw', kluc, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const podpis = new Uint8Array(await crypto.subtle.sign('HMAC', hmac, new TextEncoder().encode(vyzva)));
  const hex = Array.from(podpis, (bajt) => bajt.toString(16).padStart(2, '0')).join('');
  return new Response(hex, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
}

export default {
  fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.hostname === RIADENIE) {
      if (typeof env.LAB_TOKEN !== 'string' || !HEX_64.test(env.LAB_TOKEN)) return new Response(null, { status: 403 });
      if (url.pathname === '/identita') return identita(url.searchParams.get('vyzva') ?? '', env.LAB_TOKEN);
      if (!jeKlucBehu(request.headers.get(HLAVICKA), env.LAB_TOKEN)) return new Response(null, { status: 403 });
      return riadenie(url);
    }
    const obalene = { ...env, CITAC: obalCitaca(env), ASSETS: nastavenie.vypadokAssets ? zlyhaneAssets : env.ASSETS };
    return worker.fetch(request, obalene, ctx);
  },
};
