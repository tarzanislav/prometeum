// Vstup Workera Laboratória (ADR-0020, bod 5) – beží len lokálne vo workerd cez createTestHarness, nikdy sa nenasadzuje.
// Produkčný vytvorWorker() z packages/verejna/src/index.ts s testovacím registrom (worker/register.json; produkčný
// portaly/register.json ostáva „preparing“). Obal väzieb len tu, nie v produkčnom kóde: počíta operácie R2 (get podľa
// druhu a kľúča) a na pokyn laboratória simuluje výpadok či oneskorenie R2 a výpadok ASSETS. Riadiaci hostiteľ
// laboratorium.invalid (RFC 2606) prijme len hlavičku s jednorazovým kľúčom behu (premenná LAB_TOKEN – nie je to
// prihlasovací údaj, platí len pre tento lokálny proces).
// Laboratory Worker entry, local only: the production factory with a test registry; counts R2 reads and injects
// R2/ASSETS faults on request. The control host accepts only the per-run nonce header.
import register from './register.json' with { type: 'json' };
import { vytvorWorker } from '../../verejna/src/index.ts';

const RIADENIE = 'laboratorium.invalid';
const HLAVICKA = 'X-Laboratorium-Riadenie';
const worker = vytvorWorker(register);
const nastavenie = { vypadokR2: false, oneskorenieR2Ms: 0, vypadokAssets: false };
const pocty = { get: 0, manifest: 0, objekty: 0, chyby: 0, kluce: new Map() };

/** Obal väzby R2 len s get – počíta a na pokyn spomalí či zlyhá. / A counting, fault-injecting R2 wrapper. */
function obalR2(env) {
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
      return env.ZVEREJNENE.get(kluc);
    },
  };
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

export default {
  fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.hostname === RIADENIE) {
      if (request.headers.get(HLAVICKA) !== env.LAB_TOKEN || typeof env.LAB_TOKEN !== 'string') return new Response(null, { status: 403 });
      return riadenie(url);
    }
    const obalene = { ...env, ZVEREJNENE: obalR2(env), ASSETS: nastavenie.vypadokAssets ? zlyhaneAssets : env.ASSETS };
    return worker.fetch(request, obalene, ctx);
  },
};
