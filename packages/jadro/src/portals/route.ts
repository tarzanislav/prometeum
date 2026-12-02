// Rozhodnutie verejnej časti podľa hostiteľa a cesty (ADR-0013). Čistá funkcia: nič nečíta ani nezapisuje,
// Worker podľa výsledku len poskladá odpoveď. Verejná časť nemá cestu na zápis – povolené sú len GET a HEAD.
// Routing decision of the public site by host and path. A pure function; only GET and HEAD are ever allowed.
import { record } from '../blocks/model.ts';
import { classifyHost } from './host.ts';
import { findPortal } from './registry.ts';
import type { Portal, PortalRegistry } from './registry.ts';
import { isReservedName } from './reserved.ts';

export type Route =
  /** Hostiteľ nepatrí platforme (cudzí, neplatný, viac úrovní) → 421. / Not a platform host → 421. */
  | { readonly kind: 'misdirected' }
  /** Iná metóda než GET a HEAD → 405. / Any method but GET and HEAD → 405. */
  | { readonly kind: 'methodNotAllowed' }
  /** Trvalé presmerovanie na absolútnu adresu https. / Permanent redirect to an absolute https URL. */
  | { readonly kind: 'redirect'; readonly location: string }
  /** Brána platformy (doména platformy) – statické súbory. / The platform gateway: static assets. */
  | { readonly kind: 'gateway' }
  /** Spoločný statický súbor (štýl, ikona) na subdoméne. / A shared static file on a subdomain. */
  | { readonly kind: 'shared' }
  /** Úvodná stránka portálu z registra. / The home page of a registered portal. */
  | { readonly kind: 'portal'; readonly portal: Portal }
  /** Všeobecná 404 – rovnaká pre neznáme, vyhradené aj neexistujúce. / The one generic 404. */
  | { readonly kind: 'notFound' };

export interface RouteRequest {
  readonly method: string;
  /** Hostiteľ z adresy požiadavky (môže mať port). / The request URL's host, possibly with a port. */
  readonly host: string;
  /** Cesta a dotaz z URL (zakódované, cesta začína „/“). / URL pathname and search, as URL serialises them. */
  readonly pathname: string;
  readonly search: string;
}

export const ALLOWED_METHODS = Object.freeze(['GET', 'HEAD'] as const);
export const SECURITY_TXT_PATH = '/.well-known/security.txt';
/** Meno subdomény, ktoré trvalo presmeruje na doménu platformy. / The subdomain redirected to the platform domain. */
export const WWW = 'www';

// Spoločné súbory na každej subdoméne: ikona a jedna úroveň /assets/ bez „%“, „..“ a lomky (nič sa nedá obísť).
// Shared files on every subdomain: the icon and a flat /assets/ name without "%", ".." or "/" – nothing to traverse.
const SHARED_FILE = /^\/(?:favicon\.svg|assets\/[a-z0-9][a-z0-9-]*(?:\.[a-z0-9]+)+)$/;
// Cesta a dotaz do presmerovania: len viditeľné znaky ASCII (URL ich tak zakóduje), inak sa presmeruje na koreň.
// Only visible ASCII is copied into a redirect (as URL serialises it); anything else redirects to the root.
const SAFE_PATH = /^\/[\x21-\x7e]*$/;
const SAFE_SEARCH = /^(?:\?[\x21-\x7e]*)?$/;

const MISDIRECTED: Route = record({ kind: 'misdirected' });
const METHOD_NOT_ALLOWED: Route = record({ kind: 'methodNotAllowed' });
const GATEWAY: Route = record({ kind: 'gateway' });
const SHARED: Route = record({ kind: 'shared' });
const NOT_FOUND: Route = record({ kind: 'notFound' });

function redirect(location: string): Route {
  return record({ kind: 'redirect', location });
}

/**
 * Rozhodne, čo verejná časť podá. Poradie: cudzí hostiteľ → metóda → doména platformy (brána) → www →
 * security.txt (presmerovanie na doménu platformy) → spoločné súbory → portál z registra (len „/“) → 404.
 * Vyhradené a neznáme mená dostanú tú istú 404 ako neexistujúca cesta, takže odpoveď neprezradí, čo existuje.
 * Decides what the public site serves; reserved and unknown names get the same 404 as a missing path.
 */
export function routeRequest(request: RouteRequest, registry: PortalRegistry, domain: string): Route {
  const host = classifyHost(request.host, domain);
  if (host.kind === 'foreign') return MISDIRECTED;
  if (!(ALLOWED_METHODS as readonly string[]).includes(request.method)) return METHOD_NOT_ALLOWED;
  if (host.kind === 'apex') return GATEWAY;
  const { pathname, search } = request;
  if (host.label === WWW) {
    const target = SAFE_PATH.test(pathname) && SAFE_SEARCH.test(search) ? `${pathname}${search}` : '/';
    return redirect(`https://${domain}${target}`);
  }
  if (pathname === SECURITY_TXT_PATH) return redirect(`https://${domain}${SECURITY_TXT_PATH}`);
  if (SHARED_FILE.test(pathname)) return SHARED;
  const portal = isReservedName(host.label) ? undefined : findPortal(registry, host.label);
  return portal !== undefined && pathname === '/' ? record({ kind: 'portal', portal }) : NOT_FOUND;
}
