// Vyhradené mená subdomén – nikdy nebudú portálom (ADR-0013). Zmena zoznamu je trieda R3.
// Reserved subdomain names that can never become a portal. Changing this list is risk class R3.

/**
 * Mená, ktoré register portálov odmietne a smerovanie na ne vráti všeobecnú 404. Dôvody (podrobne v ADR-0013):
 * moduly a služby platformy, technické mená, mená, ktorým klienti pošty a siete dôverujú len podľa názvu,
 * a mená, ktoré by sa dali zneužiť na podvrh dôvery. Jedno- a dvojpísmenové mená vylučuje už pravidlo slugu
 * (najmenej 3 znaky) – ostávajú pre jazykové verzie (sk, cs, en, hu, pl).
 * Names the registry rejects and routing answers with the generic 404: platform modules and services, technical
 * names, names that mail and network clients trust by name alone, and names that could fake trust.
 */
export const RESERVED_NAMES = Object.freeze([
  // Moduly platformy na vlastných adresách (oddelené pôvody). / Platform modules on their own origins.
  'sprava', 'hra', 'hry', 'subory', 'aktivity', 'skuska', 'dielna',
  // Technické služby platformy. / Technical platform services.
  'www', 'api', 'admin', 'app', 'auth', 'login', 'sso', 'cdn', 'static', 'assets', 'media', 'status',
  'dev', 'test', 'staging', 'preview', 'docs', 'localhost',
  // Pošta a automatické nastavenie – klienti im dôverujú len podľa mena (Outlook, Thunderbird, WPAD, MTA-STS, WKD).
  // Mail and auto-configuration names that clients trust by name alone.
  'mail', 'webmail', 'smtp', 'imap', 'pop', 'pop3', 'mx', 'ns1', 'ns2', 'dns',
  'autodiscover', 'autoconfig', 'wpad', 'isatap', 'mta-sts', 'openpgpkey',
  // Mená, ktoré by vyzerali ako oficiálne miesto platformy (podvrh, phishing). / Names that would look official.
  'prometeum', 'prometeus', 'security', 'bezpecnost', 'abuse', 'postmaster', 'hostmaster', 'webmaster',
  'support', 'podpora', 'help', 'pomoc', 'account', 'ucet', 'prihlasenie', 'root',
] as const);

export function isReservedName(name: string): boolean {
  return (RESERVED_NAMES as readonly string[]).includes(name);
}
