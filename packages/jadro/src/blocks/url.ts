// Overenie adries odkazov a obrázkov: povolený je len úzky zoznam tvarov, všetko ostatné sa odmietne (ADR-0011).
// Vlastná prísna gramatika (podmnožina RFC 3986) namiesto WHATWG URL: parser prehliadača je zámerne zhovievavý
// (odstraňuje tabulátory, mení „\“ na „/“, dopĺňa „//“), my chceme opak.
// Strict allowlist for link and image URLs (a subset of RFC 3986). Returns a normalised ASCII URL or a stable code.
import { LIMITS } from './model.ts';
import { hasLongCombiningRun } from './unicode.ts';

export type UrlIssue = 'link.tooLong' | 'link.schemeNotAllowed' | 'link.invalid';
export type UrlResult = { readonly ok: true; readonly url: string } | { readonly ok: false; readonly code: UrlIssue };

interface Policy {
  readonly http: boolean;
  readonly mailto: boolean;
  readonly fragment: boolean;
}

/** Odkaz: https:, http:, mailto:, /… a #…. / Links: https, http, mailto, root-relative and fragment. */
const LINK_POLICY: Policy = { http: true, mailto: true, fragment: true };
/** Obrázok: len https: a /…. / Images: https and root-relative only. */
const IMAGE_POLICY: Policy = { http: false, mailto: false, fragment: false };

// Biele, riadiace a formátovacie znaky (bidi, nulovej šírky, tag) v adrese nikdy. Jedna trieda: lineárne.
// Whitespace, control, format and tag characters are never allowed. A single class: linear time.
const FORBIDDEN = /[\s\p{Cc}\p{Cf}\p{Noncharacter_Code_Point}\u{E0000}-\u{E007F}]/u;
const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/;
const PORT = /^[0-9]{1,5}$/;
const DIGITS_AND_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
// RFC 3986: unreserved, sub-delims a „:@/?“ – v ceste, dotaze aj fragmente bez kódovania.
// Characters allowed unencoded in path, query and fragment. Anything else in ASCII (\ " < > ^ ` { | } [ ]) is rejected.
const SAFE = new Set(`${DIGITS_AND_LETTERS}-._~!$&'()*+,;=:@/?`);
const HEX = new Set('0123456789ABCDEFabcdef');
const HOST = new Set(`${DIGITS_AND_LETTERS}-`);
const MAIL_LOCAL = new Set(`${DIGITS_AND_LETTERS}._+-`);

export function parseHref(raw: string): UrlResult {
  return check(raw, LINK_POLICY);
}

export function parseImageSource(raw: string): UrlResult {
  return check(raw, IMAGE_POLICY);
}

function fail(code: UrlIssue): UrlResult {
  return { ok: false, code };
}

function check(raw: string, policy: Policy): UrlResult {
  if (raw.length > LIMITS.urlLength) return fail('link.tooLong');
  if (raw === '' || !raw.isWellFormed() || hasLongCombiningRun(raw)) return fail('link.invalid');
  const value = raw.normalize('NFC');
  if (FORBIDDEN.test(value)) return fail('link.invalid');
  let url: string | undefined;
  if (value.startsWith('#')) {
    url = policy.fragment && value.length > 1 ? encodeTail(value) : undefined;
  } else if (value.startsWith('/')) {
    // „//cudzi.sk“ je adresa iného servera, nie cesta. / "//host" is protocol-relative, not a path.
    url = value.startsWith('//') ? undefined : encodeTail(value);
  } else {
    const match = SCHEME.exec(value);
    if (!match) return fail('link.invalid'); // relatívne cesty a nezmysly / relative paths and junk
    const scheme = match[0].slice(0, -1).toLowerCase();
    const rest = value.slice(match[0].length);
    if (scheme === 'mailto' && policy.mailto) url = mailto(rest);
    else if (scheme === 'https' || (scheme === 'http' && policy.http)) url = absolute(scheme, rest);
    else return fail('link.schemeNotAllowed');
  }
  if (url === undefined) return fail('link.invalid');
  return url.length > LIMITS.urlLength ? fail('link.tooLong') : { ok: true, url };
}

/** scheme://host[:port][/cesta][?dotaz][#fragment], bez mena a hesla. / No userinfo, no IPv6 literals. */
function absolute(scheme: string, rest: string): string | undefined {
  if (!rest.startsWith('//')) return undefined;
  const afterSlashes = rest.slice(2);
  let end = 0;
  while (end < afterSlashes.length && !'/?#'.includes(afterSlashes.charAt(end))) end += 1;
  const authority = hostAndPort(afterSlashes.slice(0, end));
  const tail = encodeTail(afterSlashes.slice(end));
  return authority === undefined || tail === undefined ? undefined : `${scheme}://${authority}${tail}`;
}

function hostAndPort(authority: string): string | undefined {
  const colon = authority.indexOf(':');
  const host = colon === -1 ? authority : authority.slice(0, colon);
  if (!isHostname(host)) return undefined;
  if (colon === -1) return host.toLowerCase();
  const port = authority.slice(colon + 1);
  const number = PORT.test(port) ? Number(port) : 0;
  return number >= 1 && number <= 65_535 ? `${host.toLowerCase()}:${number}` : undefined;
}

/** Meno servera ASCII (IDN len v tvare punycode „xn--“). / ASCII host name; IDNs must use punycode. */
function isHostname(host: string): boolean {
  return host.length >= 1 && host.length <= 253 && host.split('.').every(isLabel);
}

function isLabel(label: string): boolean {
  if (label.length === 0 || label.length > 63 || label.startsWith('-') || label.endsWith('-')) return false;
  for (const char of label) if (!HOST.has(char)) return false;
  return true;
}

/**
 * Cesta, dotaz a fragment: povolené znaky ASCII ostávajú, „%“ musia nasledovať dve šestnástkové číslice,
 * znaky mimo ASCII sa zakódujú (UTF-8), ostatné znaky ASCII a druhý „#“ sa odmietnu.
 * Path, query and fragment: safe ASCII kept, valid percent-escapes kept, non-ASCII percent-encoded, the rest rejected.
 */
function encodeTail(tail: string): string | undefined {
  let out = '';
  let hexDigits = 0;
  let fragment = false;
  for (const char of tail) {
    if (hexDigits > 0) {
      if (!HEX.has(char)) return undefined;
      hexDigits -= 1;
      out += char;
    } else if (char === '%') {
      hexDigits = 2;
      out += char;
    } else if (char === '#') {
      if (fragment) return undefined;
      fragment = true;
      out += char;
    } else if (SAFE.has(char)) {
      out += char;
    } else if (char >= '\u0080') {
      out += encodeURIComponent(char);
    } else {
      return undefined;
    }
  }
  return hexDigits === 0 ? out : undefined;
}

/** mailto:meno@domena – jedna adresa, bez parametrov. / A single address without query parameters. */
function mailto(rest: string): string | undefined {
  const at = rest.indexOf('@');
  if (at < 1 || at !== rest.lastIndexOf('@')) return undefined;
  const local = rest.slice(0, at);
  const domain = rest.slice(at + 1);
  if (local.length > 64 || local.startsWith('.') || local.endsWith('.') || local.includes('..')) return undefined;
  for (const char of local) if (!MAIL_LOCAL.has(char)) return undefined;
  return isHostname(domain) ? `mailto:${local}@${domain.toLowerCase()}` : undefined;
}
