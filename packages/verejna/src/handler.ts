// Tenká vrstva verejného Workera (ADR-0013): z požiadavky urobí vstup pre routeRequest() z jadra a z rozhodnutia
// odpoveď. Každá odpoveď – aj statický súbor, presmerovanie a chyba – prejde cez secure(). Pri akejkoľvek výnimke
// platí bezpečný stav: všeobecná chyba 500 bez technických detailov (OWASP A10).
// Thin layer of the public Worker: request → routeRequest() → response. Every response goes through secure();
// any exception becomes a generic 500 without technical details.
import {
  ALLOWED_METHODS,
  EMPTY_REGISTRY,
  SECURITY_TXT_PATH,
  negotiateLanguage,
  parseRegistry,
  routeRequest,
} from '@prometeum/jadro';
import type { Language, PortalRegistry } from '@prometeum/jadro';
import { SECURITY_TXT_CONTENT_TYPE, secure } from './headers.ts';
import { notFoundPage, portalPage, serverErrorText } from './pages.ts';

/** Väzba na statické súbory (env.ASSETS) – vie len čítať. / The static assets binding; read-only. */
export interface Assets {
  fetch(request: Request): Promise<Response>;
}

export interface Context {
  readonly assets: Assets;
  /** Doména platformy, napr. prometeum.app (premenná PLATFORM_DOMAIN). / The platform domain. */
  readonly domain: string;
  readonly registry: PortalRegistry;
}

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
      // Na subdoméne sa podá len existujúci spoločný súbor; inak tá istá 404 ako všade.
      const response = await context.assets.fetch(request);
      return response.ok || response.status === 304 ? secure(response) : notFound(request, context.domain);
    }
    case 'portal': {
      const { portal } = route;
      const language = negotiateLanguage(request.headers.get('Accept-Language'), portal.languages, portal.defaultLanguage);
      return page(request, 200, language, portalPage(portal, language, context.domain));
    }
    case 'notFound':
      return notFound(request, context.domain);
  }
}

function notFound(request: Request, domain: string): Response {
  const language = negotiateLanguage(request.headers.get('Accept-Language'));
  return page(request, 404, language, notFoundPage(language, domain));
}

function page(request: Request, status: number, language: Language, html: string): Response {
  return secure(
    new Response(request.method === 'HEAD' ? null : html, {
      status,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Language': language,
        // Jazyk sa vyberá podľa Accept-Language. / The language depends on Accept-Language.
        Vary: 'Accept-Language',
        'Cache-Control': 'public, max-age=0, must-revalidate',
      },
    }),
  );
}
