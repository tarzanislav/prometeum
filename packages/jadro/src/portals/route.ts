// Rozhodnutie verejnej časti podľa hostiteľa a cesty (ADR-0013, zmeny ADR-0016 bod 11). Čistá funkcia: nič nečíta
// ani nezapisuje, Worker podľa výsledku len poskladá odpoveď. Verejná časť nemá cestu na zápis – len GET a HEAD.
// Jazyk určuje len cesta (predpona), nikdy hlavička Accept-Language – odpovede preto nemajú Vary.
// Routing decision of the public site by host and path. A pure function; only GET and HEAD are ever allowed.
// The language comes from the path prefix only, never from Accept-Language, so responses carry no Vary.
import { record } from '../blocks/model.ts';
import { DEFAULT_LANGUAGE, isLanguage } from '../languages.ts';
import type { Language } from '../languages.ts';
import { kanonickaCesta } from '../tlac/cesta.ts';
import { ROBOTS_TXT_PATH } from '../tlac/robots.ts';
import { classifyHost } from './host.ts';
import { findPortal } from './registry.ts';
import type { Portal, PortalRegistry } from './registry.ts';
import { isReservedName } from './reserved.ts';

export type Route =
  /** Hostiteľ nepatrí platforme (cudzí, neplatný, viac úrovní) → 421. / Not a platform host → 421. */
  | { readonly kind: 'misdirected' }
  /** Iná metóda než GET a HEAD → 405. / Any method but GET and HEAD → 405. */
  | { readonly kind: 'methodNotAllowed' }
  /** Trvalé presmerovanie na adresu https alebo kanonickú cestu portálu. / Permanent redirect (URL or path). */
  | { readonly kind: 'redirect'; readonly location: string }
  /** Brána platformy (doména platformy) – statické súbory. / The platform gateway: static assets. */
  | { readonly kind: 'gateway' }
  /** Spoločný statický súbor (štýl, ikona) na subdoméne. / A shared static file on a subdomain. */
  | { readonly kind: 'shared' }
  /** robots.txt platformy z jadra (ADR-0017). / The platform robots.txt from the core. */
  | { readonly kind: 'robots' }
  /** Zástupná stránka portálu v stave „preparing“ v jazyku z cesty. / The coming-soon page in the path's language. */
  | { readonly kind: 'portal'; readonly portal: Portal; readonly language: Language }
  /** Vytlačený portál (`published`): cestu vyrieši manifest (ADR-0016). / A printed portal; the manifest decides. */
  | { readonly kind: 'published'; readonly portal: Portal }
  /** Všeobecná 404 – rovnaká pre neznáme, vyhradené aj neexistujúce. / The one generic 404. */
  | { readonly kind: 'notFound'; readonly language: Language };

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

/** Adresa do presmerovania na pôvod `https://<hostiteľ>`. / A redirect target on `https://<host>`. */
function absolute(host: string, pathname: string, search: string): string {
  return `https://${host}${SAFE_PATH.test(pathname) && SAFE_SEARCH.test(search) ? `${pathname}${search}` : '/'}`;
}

const MISDIRECTED: Route = record({ kind: 'misdirected' });
const METHOD_NOT_ALLOWED: Route = record({ kind: 'methodNotAllowed' });
const GATEWAY: Route = record({ kind: 'gateway' });
const SHARED: Route = record({ kind: 'shared' });
const ROBOTS: Route = record({ kind: 'robots' });

function redirect(location: string): Route {
  return record({ kind: 'redirect', location });
}

/**
 * Jazyk z cesty: prvý segment, ak je to jazyk platformy (`/cs/…`), inak predvolený `sk` (ADR-0016, bod 11 d).
 * The language of a path: its first segment when that is a platform language, otherwise the default.
 */
export function languageFromPath(pathname: string): Language {
  const first = pathname.split('/', 2)[1] ?? '';
  return isLanguage(first) ? first : DEFAULT_LANGUAGE;
}

function notFound(pathname: string): Route {
  return record({ kind: 'notFound', language: languageFromPath(pathname) });
}

/**
 * Zástupná stránka portálu „preparing“: `/` v predvolenom jazyku a `/<jazyk>/` v ostatných jazykoch portálu.
 * Nekanonická podoba týchto adries (`/sk/`, `/cs`, `/EN/`, `/index.html`) dostane 301 ako pri vytlačenom portáli
 * (ADR-0016, bod 3); všetko ostatné je všeobecná 404. / The coming-soon page; non-canonical forms get a 301.
 */
function preparing(portal: Portal, pathname: string): Route {
  const home = (language: Language): string => (language === portal.defaultLanguage ? '/' : `/${language}/`);
  const language = portal.languages.find((item) => pathname === home(item));
  if (language !== undefined) return record({ kind: 'portal', portal, language });
  const target = kanonickaCesta(pathname, portal.defaultLanguage);
  const exists = portal.languages.some((item) => target === home(item));
  return target !== null && exists ? redirect(target) : notFound(pathname);
}

/**
 * Rozhodne, čo verejná časť podá. Poradie: cudzí hostiteľ → metóda → doména platformy (brána) → www →
 * security.txt (presmerovanie na doménu platformy) → nekanonický tvar hostiteľa portálu (301, ADR-0013) → robots.txt →
 * spoločné súbory → portál z registra → 404. Vyhradené a neznáme mená dostanú tú istú 404 ako neexistujúca cesta –
 * aj s portom či bodkou na konci –, takže odpoveď neprezradí, čo existuje.
 * Decides what the public site serves; reserved and unknown names get the same 404 as a missing path.
 */
export function routeRequest(request: RouteRequest, registry: PortalRegistry, domain: string): Route {
  const host = classifyHost(request.host, domain);
  if (host.kind === 'foreign') return MISDIRECTED;
  if (!(ALLOWED_METHODS as readonly string[]).includes(request.method)) return METHOD_NOT_ALLOWED;
  if (host.kind === 'apex') return GATEWAY;
  const { pathname, search } = request;
  if (host.label === WWW) return redirect(absolute(domain, pathname, search));
  if (pathname === SECURITY_TXT_PATH) return redirect(`https://${domain}${SECURITY_TXT_PATH}`);
  const portal = isReservedName(host.label) ? undefined : findPortal(registry, host.label);
  // Bodka na konci či port je pre prehliadač iný pôvod (vlastné úložisko, HSTS): známy portál má jedinú adresu.
  // A trailing dot or a port is another origin for a browser, so a known portal answers on one address only.
  const canonical = `${host.label}.${domain}`;
  if (portal !== undefined && request.host.toLowerCase() !== canonical) return redirect(absolute(canonical, pathname, search));
  if (pathname === ROBOTS_TXT_PATH) return ROBOTS;
  if (SHARED_FILE.test(pathname)) return SHARED;
  if (portal === undefined) return notFound(pathname);
  return portal.status === 'published' ? record({ kind: 'published', portal }) : preparing(portal, pathname);
}
