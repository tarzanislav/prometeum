// Bezpečnostné hlavičky verejnej časti – jediný zdroj pravdy pre kód Workera (ADR-0013). Trieda R3.
// site/_headers musí mať v pravidle /* presne tú istú sadu; kontroluje to scripts/check-site.mjs.
// Security headers of the public site, set by the Worker on every response; site/_headers must match exactly.

/** Hlavičky pre každú odpoveď (aj statické súbory, presmerovania a chyby). / Headers for every response. */
export const SECURITY_HEADERS: readonly (readonly [name: string, value: string])[] = Object.freeze(
  (
    [
      [
        'Content-Security-Policy',
        "default-src 'none'; img-src 'self'; style-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'; upgrade-insecure-requests",
      ],
      ['Strict-Transport-Security', 'max-age=63072000; includeSubDomains'],
      ['X-Content-Type-Options', 'nosniff'],
      ['X-Frame-Options', 'DENY'],
      ['Referrer-Policy', 'no-referrer'],
      [
        'Permissions-Policy',
        'accelerometer=(), autoplay=(), browsing-topics=(), camera=(), display-capture=(), encrypted-media=(), fullscreen=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), midi=(), payment=(), picture-in-picture=(), publickey-credentials-get=(), screen-wake-lock=(), serial=(), usb=(), xr-spatial-tracking=()',
      ],
      ['Cross-Origin-Opener-Policy', 'same-origin'],
      ['Cross-Origin-Resource-Policy', 'same-origin'],
      ['X-Permitted-Cross-Domain-Policies', 'none'],
      ['Origin-Agent-Cluster', '?1'],
    ] as const
  ).map((pair) => Object.freeze(pair)),
);

/** RFC 9116 vyžaduje pre security.txt text/plain s charset=utf-8. / RFC 9116 media type for security.txt. */
export const SECURITY_TXT_CONTENT_TYPE = 'text/plain; charset=utf-8';

/**
 * Vráti kópiu odpovede s bezpečnostnými hlavičkami (prepíšu rovnomenné) a s doplnkovými hlavičkami.
 * Telo sa nekopíruje, len odovzdá ďalej. / Returns a copy of the response with the security headers set.
 */
export function secure(response: Response, extra: Readonly<Record<string, string>> = {}): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(extra)) headers.set(name, value);
  for (const [name, value] of SECURITY_HEADERS) headers.set(name, value);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
