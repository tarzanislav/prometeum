// Tenká vrstva verejného Workera (ADR-0013, ADR-0016): z požiadavky urobí vstup pre routeRequest() z jadra a z
// rozhodnutia odpoveď. Jazyk určuje len cesta (bez Accept-Language a Vary). Vytlačený portál podáva podavanie.ts.
// Každá odpoveď – aj statický súbor, presmerovanie, 304, 404, 503 a záloha – prejde cez secure(). Pri akejkoľvek
// výnimke platí bezpečný stav: všeobecná chyba 500 bez technických detailov (OWASP A10); do záznamov ide len kód (V-2).
// Thin layer of the public Worker: request → routeRequest() → response; the language comes from the path only.
// Every response goes through secure(); any exception becomes a generic 500 without technical details, logged as a code.
import { ALLOWED_METHODS, EMPTY_REGISTRY, ROBOTS_TXT, ROBOTS_TXT_CONTENT_TYPE, SECURITY_TXT_PATH, parseRegistry, routeRequest } from '@prometeum/jadro';
import type { Language, PortalRegistry } from '@prometeum/jadro';
import { SECURITY_TXT_CONTENT_TYPE, secure } from './headers.ts';
import { notFoundPage, portalPage, serverErrorText } from './pages.ts';
import { podajPublikovany, textNedostupne } from './podavanie.ts';
import type { ZdrojeTlace } from './podavanie.ts';

/** Väzba na statické súbory (env.ASSETS) – vie len čítať. / The static assets binding; read-only. */
export interface Assets {
  fetch(request: Request): Promise<Response>;
}

export interface Context {
  readonly assets: Assets;
  /** Doména platformy, napr. prometeum.app (premenná PLATFORM_DOMAIN). / The platform domain. */
  readonly domain: string;
  readonly registry: PortalRegistry;
  /** Tlač v R2 (len čítanie) a Cache API; bez nich sa publikovaný portál nepodá (503). / Printed portals. */
  readonly tlac?: ZdrojeTlace;
}

/** Statická stránka 503 zo site/nedostupne.html (cez ASSETS; html_handling ju podáva bez prípony). */
export const NEDOSTUPNE_PATH = '/nedostupne';

/**
 * Overí vytlačený register; neplatný register vypne všetky portály (bezpečný stav) a zapíše chybu do logu.
 * Validates the printed registry; an invalid one disables every portal and logs the issue codes.
 */
export function loadRegistry(data: unknown): PortalRegistry {
  const result = parseRegistry(data);
  if (result.ok) return result.registry;
  console.error('Register portálov je neplatný, portály sú vypnuté. / Invalid portal registry:', JSON.stringify(result.issues));
  return EMPTY_REGISTRY;
}

export async function handle(request: Request, context: Context): Promise<Response> {
  try {
    return await respond(request, context);
  } catch {
    // Len kód: text výnimky, adresa ani hlavičky do záznamov nepatria (OWASP A09, V-2). / A code only, never details.
    console.error('verejna: 500');
    const body = request.method === 'HEAD' ? null : serverErrorText();
    return secure(new Response(body, { status: 500, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } }));
  }
}

async function respond(request: Request, context: Context): Promise<Response> {
  const url = new URL(request.url);
  const route = routeRequest(
    { method: request.method, host: url.host, pathname: url.pathname, search: url.search },
    context.registry,
    context.domain,
  );
  switch (route.kind) {
    case 'misdirected':
      return secure(new Response(null, { status: 421 }));
    case 'methodNotAllowed':
      return secure(new Response(null, { status: 405, headers: { Allow: ALLOWED_METHODS.join(', ') } }));
    case 'redirect':
      return secure(new Response(null, { status: 301, headers: { Location: route.location } }));
    case 'gateway': {
      // Brána je dnešná stránka „pripravujeme“ zo site/; security.txt dostane typ podľa RFC 9116 aj bez _headers.
      const response = await context.assets.fetch(request);
      const securityTxt = url.pathname === SECURITY_TXT_PATH && response.ok;
      return secure(response, securityTxt ? { 'Content-Type': SECURITY_TXT_CONTENT_TYPE } : {});
    }
    case 'shared': {
      // Na subdoméne sa podá len existujúci spoločný súbor; inak tá istá 404 ako všade (bez R2).
      const response = await context.assets.fetch(request);
      return response.ok || response.status === 304 ? secure(response) : notFound(request, context.domain, 'sk');
    }
    case 'robots':
      return secure(
        new Response(request.method === 'HEAD' ? null : ROBOTS_TXT, {
          headers: { 'Content-Type': ROBOTS_TXT_CONTENT_TYPE, 'Cache-Control': 'public, max-age=3600' },
        }),
      );
    case 'portal':
      return page(request, 200, route.language, portalPage(route.portal, route.language, context.domain));
    case 'published': {
      const nahrady = {
        nenajdene: (language: Language) => notFound(request, context.domain, language),
        nedostupne: () => unavailable(request, context),
      };
      if (!context.tlac) return nahrady.nedostupne();
      return podajPublikovany(request, route.portal, context.domain, context.tlac, nahrady);
    }
    case 'notFound':
      return notFound(request, context.domain, route.language);
  }
}

function notFound(request: Request, domain: string, language: Language): Response {
  return page(request, 404, language, notFoundPage(language, domain));
}

function page(request: Request, status: number, language: Language, html: string): Response {
  return secure(
    new Response(request.method === 'HEAD' ? null : html, {
      status,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Language': language,
        'Cache-Control': 'public, max-age=0, must-revalidate',
      },
    }),
  );
}

/**
 * 503 zo statickej stránky site/nedostupne.html (sk/cs/en, noindex) s `Retry-After: 120`; ak zlyhá aj tá, text 503
 * z kódu. Vždy `no-store`. / 503 from the static page, or a plain-text 503 when even that fails.
 */
async function unavailable(request: Request, context: Context): Promise<Response> {
  const headers = { 'Cache-Control': 'no-store', 'Retry-After': '120' };
  try {
    const response = await context.assets.fetch(new Request(`https://${context.domain}${NEDOSTUPNE_PATH}`));
    if (response.status === 200 && (response.headers.get('Content-Type') ?? '').startsWith('text/html')) {
      const body = request.method === 'HEAD' ? null : response.body;
      return secure(new Response(body, { status: 503, headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } }));
    }
  } catch {
    // statická stránka nie je – text nižšie / no static page – plain text below
  }
  const body = request.method === 'HEAD' ? null : textNedostupne();
  return secure(new Response(body, { status: 503, headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' } }));
}
