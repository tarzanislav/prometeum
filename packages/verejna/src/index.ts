// Vstupný bod verejného Workera (ADR-0013, ADR-0016). Register portálov je vytlačený dátový súbor pribalený k Workeru.
// Jediné miesto s väzbou ZVEREJNENE (R2 prometeum-tlac, EU): zabalí sa do zmrazeného objektu s jedinou metódou get,
// takže zvyšok kódu nevie zapisovať ani listovať (check-policy, T34). Typy Env a ExportedHandler generuje
// `wrangler types` (worker-configuration.d.ts). Smerovanie a stránky sú v handler.ts a v jadre.
// Entry point of the public Worker. The only place that touches the R2 binding: it is wrapped into a frozen object
// with a single get method, so the rest of the code can neither write nor list. Env types come from `wrangler types`.
import registerData from '../../../portaly/register.json' with { type: 'json' };
import { handle, loadRegistry } from './handler.ts';
import { NAZOV_KESE, PamatIzolatu } from './podavanie.ts';
import type { CitacR2, KesTlace } from './podavanie.ts';

/**
 * Worker nad registrom; produkčný vstup ho volá s portaly/register.json, integračný test s testovacím registrom.
 * Builds the Worker for a registry: production passes portaly/register.json, the integration test a test registry.
 */
export function vytvorWorker(data: unknown): ExportedHandler<Env> {
  // Overí sa raz pri štarte izolátu; pamäť manifestov a Cache API patria izolátu. / Once per isolate.
  const registry = loadRegistry(data);
  const pamat = new PamatIzolatu();
  let kes: Promise<KesTlace> | undefined;
  // Zlyhané otvorenie sa nezapamätá – inak by izolát do konca života bežal bez cache a zálohy (Strážca N2).
  // A failed open is not remembered, otherwise the isolate would run without cache and backup for good.
  const otvorKes = (): Promise<KesTlace> =>
    (kes ??= caches.open(NAZOV_KESE).catch((chyba: unknown) => {
      kes = undefined;
      throw chyba;
    }));
  return {
    fetch(request, env, ctx) {
      const zverejnene: CitacR2 = Object.freeze({ get: (kluc: string) => env.ZVEREJNENE.get(kluc) });
      return handle(request, {
        assets: env.ASSETS,
        domain: env.PLATFORM_DOMAIN,
        registry,
        tlac: { zverejnene, kes: otvorKes, pamat, waitUntil: (praca) => ctx.waitUntil(praca) },
      });
    },
  };
}

export default vytvorWorker(registerData);
