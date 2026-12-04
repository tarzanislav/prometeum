// Cesta požiadavky → položka manifestu (ADR-0016, bod 3). Čistá funkcia: dotaz sa nikdy nepoužije, kľúč R2 vznikne
// len z vrátenej položky manifestu (nikdy z textu požiadavky), neznáma cesta nestojí nič. Jediné presmerovanie
// (301) vedie len na kanonickú cestu, ktorá v manifeste naozaj je.
// Request path → manifest entry. A pure function: the query is never used and the R2 key only ever comes from the
// returned entry, so traversal and foreign portals are impossible by construction; unknown paths cost nothing.
import { record } from '../blocks/model.ts';
import type { Language } from '../languages.ts';
import { LIMITY_TLACE } from './manifest.ts';
import type { Manifest, PolozkaManifestu } from './manifest.ts';

export type VysledokCesty =
  /** Podať objekt; `jazyk` = jazyk stránky (pre iné typy predvolený). / Serve the entry; the page language. */
  | { readonly kind: 'subor'; readonly cesta: string; readonly polozka: PolozkaManifestu; readonly jazyk: Language }
  /** 301 na kanonickú cestu bez dotazu. / 301 to the canonical path without the query. */
  | { readonly kind: 'presmerovanie'; readonly ciel: string }
  /** 404 portálu v jazyku predpony (inak predvolenom). / The portal's 404 in the prefix (or default) language. */
  | { readonly kind: 'nenajdene'; readonly jazyk: Language };

// Povolené znaky cesty; „%“ (aj %2e, %2f, %00) a všetko ostatné = 404. / Allowed characters; anything else is a 404.
const PATH = /^\/[A-Za-z0-9/._-]*$/;
const INDEX = 'index.html';

function own(manifest: Manifest, cesta: string): PolozkaManifestu | undefined {
  return Object.hasOwn(manifest.subory, cesta) ? manifest.subory[cesta] : undefined;
}

function notFound(jazyk: Language): VysledokCesty {
  return record({ kind: 'nenajdene', jazyk });
}

/**
 * Nájde položku manifestu pre `URL.pathname`. Nikdy nevyhodí výnimku a nikdy nevráti položku, ktorá nie je
 * v manifeste. / Resolves a URL pathname against the manifest; never throws, never invents an entry.
 */
export function resolvePath(cesta: string, manifest: Manifest): VysledokCesty {
  const predvoleny = manifest.predvolenyJazyk;
  if (!platnaCesta(cesta)) return notFound(predvoleny);
  const predpona = (cesta.split('/', 2)[1] ?? '').toLowerCase();
  const jazyk = manifest.jazyky.find((item) => item === predpona) ?? predvoleny;
  const polozka = own(manifest, cesta);
  if (polozka) return record({ kind: 'subor', cesta, polozka, jazyk: polozka.typ === 'html' ? jazyk : predvoleny });
  const ciel = canonical(cesta, predvoleny);
  if (ciel !== cesta && own(manifest, ciel)) return record({ kind: 'presmerovanie', ciel });
  return notFound(jazyk);
}

/**
 * Cesta, ktorú vôbec čítame: ≤ 256 znakov `[A-Za-z0-9/._-]`, bez prázdnych segmentov (`//`) a segmentov s bodkou
 * na začiatku (`.`, `..`, `.env`). / A path worth reading at all: short, plain characters, no empty or dot segments.
 */
function platnaCesta(cesta: unknown): cesta is string {
  if (typeof cesta !== 'string' || cesta.length > LIMITY_TLACE.dlzkaCesty || !PATH.test(cesta)) return false;
  const segmenty = cesta.slice(1).split('/');
  const posledny = segmenty.length - 1;
  return segmenty.every((segment, index) => !((segment === '' && index !== posledny) || segment.startsWith('.')));
}

/**
 * Kanonická podoba platnej cesty (tie isté pravidlá ako pri vytlačenom portáli), alebo null pre neplatnú cestu.
 * Smerovanie ňou presmeruje aj zástupnú stránku portálu „preparing“ (`/sk/` → `/`). / The canonical form, or null.
 */
export function kanonickaCesta(cesta: string, predvoleny: Language): string | null {
  return platnaCesta(cesta) ? canonical(cesta, predvoleny) : null;
}

/**
 * Kanonická podoba naraz (jediné presmerovanie): malé písmená, bez `index.html`, s koncovou lomkou (ak posledný
 * segment nemá bodku) a bez predpony predvoleného jazyka. / The canonical form, all rules at once.
 */
function canonical(cesta: string, predvoleny: Language): string {
  let ciel = cesta.toLowerCase();
  if (ciel.endsWith(`/${INDEX}`)) ciel = ciel.slice(0, -INDEX.length);
  const posledny = ciel.slice(ciel.lastIndexOf('/') + 1);
  if (posledny !== '' && !posledny.includes('.')) ciel += '/';
  const predpona = `/${predvoleny}/`;
  return ciel.startsWith(predpona) ? ciel.slice(predpona.length - 1) : ciel;
}
