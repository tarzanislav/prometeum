// Normalizácia hostiteľa a jeho zaradenie voči doméne platformy (ADR-0013). Len ASCII – IDN iba ako punycode (xn--).
// Host normalisation and classification against the platform domain. ASCII only; IDN must arrive as punycode.

/** Najdlhšie meno hostiteľa bez bodky na konci (RFC 1035). / Longest host name without the trailing dot. */
export const MAX_HOST_LENGTH = 253;

// Celý vstup: písmená a číslice ASCII, bodka, pomlčka a nepovinný port. Kontrola beží pred zmenou veľkosti
// písmen, lebo toLowerCase() mení aj znaky mimo ASCII (znak kelvina U+212A → „k“, U+0130 → „i“ + U+0307).
// The whole input is checked before lowercasing, because toLowerCase() also maps some non-ASCII characters to ASCII.
const HOST_SYNTAX = /^([A-Za-z0-9.-]{1,254})(?::(\d{1,5}))?$/;
// Návestie (label) podľa RFC 1123: 1–63 znakov, bez pomlčky na začiatku a na konci. / An RFC 1123 label.
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * Vráti hostiteľa malými písmenami bez portu a bez bodky na konci, alebo null, ak to nie je platné meno ASCII
 * (prázdne, príliš dlhé, znaky mimo ASCII, IPv6, prázdne návestie…). Nikdy nevyhodí výnimku.
 * Returns the lowercase host without port and trailing dot, or null for anything that is not a valid ASCII name.
 */
export function normalizeHost(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const match = HOST_SYNTAX.exec(raw);
  if (!match) return null;
  const [, name = '', port] = match;
  if (port !== undefined && Number(port) > 65_535) return null;
  const host = (name.endsWith('.') ? name.slice(0, -1) : name).toLowerCase();
  if (host.length > MAX_HOST_LENGTH) return null;
  return host.split('.').every((label) => LABEL.test(label)) ? host : null;
}

export type HostClass =
  | { readonly kind: 'apex' }
  | { readonly kind: 'subdomain'; readonly label: string }
  | { readonly kind: 'foreign' };

const APEX: HostClass = Object.freeze({ kind: 'apex' });
const FOREIGN: HostClass = Object.freeze({ kind: 'foreign' });

/**
 * Zaradí hostiteľa: samotná doména, jedna úroveň subdomény, alebo cudzí (aj neplatný a viac úrovní).
 * Chybná doména platformy znamená „cudzí“ pre všetko – bezpečný stav (OWASP A10).
 * Classifies a host as the platform domain, a single-level subdomain or foreign; an invalid domain rejects everything.
 */
export function classifyHost(raw: unknown, domain: string): HostClass {
  const host = normalizeHost(raw);
  if (host === null || normalizeHost(domain) !== domain || !domain.includes('.')) return FOREIGN;
  if (host === domain) return APEX;
  const suffix = `.${domain}`;
  if (!host.endsWith(suffix)) return FOREIGN;
  const label = host.slice(0, -suffix.length);
  return label.includes('.') ? FOREIGN : Object.freeze({ kind: 'subdomain', label });
}
