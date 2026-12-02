// Vstupný bod verejného Workera (ADR-0013). Register portálov je vytlačený dátový súbor pribalený k Workeru;
// Worker nemá väzbu na D1, KV ani R2 – verejná časť nemá cestu na zápis. Typy Env a ExportedHandler generuje
// `wrangler types` (worker-configuration.d.ts). Smerovanie a stránky sú v handler.ts a v jadre.
// Entry point of the public Worker. The portal registry is a printed data file bundled with the Worker; there is
// no D1, KV or R2 binding, so the public site has no write path. Env types come from `wrangler types`.
import registerData from '../../../portaly/register.json' with { type: 'json' };
import { handle, loadRegistry } from './handler.ts';

// Overí sa raz pri štarte izolátu. / Validated once per isolate.
const registry = loadRegistry(registerData);

export default {
  fetch(request, env) {
    return handle(request, { assets: env.ASSETS, domain: env.PLATFORM_DOMAIN, registry });
  },
} satisfies ExportedHandler<Env>;
