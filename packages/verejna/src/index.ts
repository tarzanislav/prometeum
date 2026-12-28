// Vstupný bod verejného Workera (ADR-0013, ADR-0016). Register portálov je vytlačený dátový súbor pribalený k Workeru.
// Jediné miesto s väzbou ZVEREJNENE (R2 prometeum-tlac, EU): zabalí sa do zmrazeného objektu s jedinou metódou get,
// takže zvyšok kódu nevie zapisovať ani listovať (check-policy, T34). Typy Env a ExportedHandler generuje
// `wrangler types` (worker-configuration.d.ts). Smerovanie a stránky sú v handler.ts a v jadre.
// Entry point of the public Worker. The only place that touches the R2 binding: it is wrapped into a frozen object
// with a single get method, so the rest of the code can neither write nor list. Env types come from `wrangler types`.
import registerData from '../../../portaly/register.json' with { type: 'json' };
import { handle, loadRegistry } from './handler.ts';
import { NAZOV_KESE } from './nazov-kese.ts';
import { PamatIzolatu } from './podavanie.ts';
import type { CitacR2 } from './podavanie.ts';

/**
 * Worker nad registrom; produkčný vstup ho volá s portaly/register.json, integračný test s testovacím registrom.
 * Builds the Worker for a registry: production passes portaly/register.json, the integration test a test registry.
 */
export function vytvorWorker(data: unknown): ExportedHandler<Env> {
  // Overí sa raz pri štarte izolátu; pamäť izolátu drží len hotové dáta. / Once per isolate; finished data only.
  const registry = loadRegistry(data);
  const pamat = new PamatIzolatu();
  // Cache API si otvorí každá požiadavka sama: zlyhané či uviaznuté otvorenie nepoznačí ďalšie (Strážca N2, V-1).
  // Every request opens the Cache API by itself, so a failed or stuck open never outlives it.
  const kes = (): Promise<Cache> => caches.open(NAZOV_KESE);
  return {
    fetch(request, env, ctx) {
      const zverejnene: CitacR2 = Object.freeze({ get: (kluc: string) => env.ZVEREJNENE.get(kluc) });
      return handle(request, {
        assets: env.ASSETS,
        domain: env.PLATFORM_DOMAIN,
        registry,
        tlac: { zverejnene, kes, pamat, waitUntil: (praca) => ctx.waitUntil(praca) },
      });
    },
  };
}

export default vytvorWorker(registerData);
