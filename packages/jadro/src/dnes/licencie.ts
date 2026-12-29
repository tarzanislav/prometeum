// Pevná tabuľka licencií a zbierok obrázkov (ADR-0019, bod 6): názov a adresa licencie v popise pod obrázkom sú vždy
// odtiaľto, nikdy z dát. Port licencie, ktorý v tabuľke nie je, odmietne už parseDnes() (`license.versionInvalid`) –
// odkaz na nesprávne znenie by bol nepravdivý. Nový port či zbierka = zmena triedy R3.
// The fixed table of image licences and collections; captions never take a name or an address of a licence from data.
import { record } from '../blocks/model.ts';
import type { LicenciaObrazkaInfo, Obrazok } from './model.ts';

const CC = 'https://creativecommons.org/';

/**
 * Národné znenia (porty) licencií CC BY a CC BY-SA podľa verzie. Všetkých 49 položiek overil koordinátor 22. 12. 2026
 * podľa strojového zoznamu odvodeného z CC wiki (CC Ports by Jurisdiction); Slovensko port nemá.
 * Jurisdiction ports by version, all 49 checked against the CC wiki list on 22 Dec 2026; Slovakia has none.
 */
const PORTY: Readonly<Record<string, readonly string[]>> = Object.freeze({
  '2.0': Object.freeze(['at', 'be', 'ca', 'de', 'es', 'fr', 'it', 'jp', 'kr', 'nl', 'uk']),
  '2.5': Object.freeze(['ar', 'au', 'br', 'ca', 'ch', 'dk', 'es', 'hu', 'in', 'it', 'mx', 'nl', 'pl', 'pt', 'se', 'si']),
  '3.0': Object.freeze(['at', 'au', 'br', 'ch', 'cz', 'de', 'ee', 'es', 'fr', 'gr', 'hr', 'ie', 'it', 'lu', 'nl', 'no', 'nz', 'pl', 'pt', 'ro', 'rs', 'us']),
});
const CESTY = Object.freeze({ 'CC-BY': ['CC BY', 'by'], 'CC-BY-SA': ['CC BY-SA', 'by-sa'] } as const);
const VERZIE: readonly string[] = Object.freeze(['2.0', '2.5', '3.0', '4.0']);

export interface UdajLicencie {
  /** názov licencie; `null` = voľné dielo (slovami v jazyku stránky) / licence name, null means public domain */
  readonly nazov: string | null;
  /** adresa znenia; voľné dielo bez značky PDM ju nemá / the deed address, none for plain public domain */
  readonly adresa: string | null;
}

/** Údaj o licencii z tabuľky; neznáma kombinácia → undefined. / The table entry, undefined when unknown. */
export function udajLicencie(licencia: LicenciaObrazkaInfo): UdajLicencie | undefined {
  const { kod, verzia, port } = licencia;
  if (kod === 'PD') return record({ nazov: null, adresa: null });
  if (kod === 'PDM') return record({ nazov: null, adresa: `${CC}publicdomain/mark/1.0/` });
  if (kod === 'CC0') return record({ nazov: 'CC0 1.0', adresa: `${CC}publicdomain/zero/1.0/` });
  if (verzia === undefined || !VERZIE.includes(verzia)) return undefined;
  if (port !== undefined && PORTY[verzia]?.includes(port) !== true) return undefined;
  const [nazov, cesta] = CESTY[kod];
  return record({
    nazov: `${nazov} ${verzia}${port === undefined ? '' : ` ${port.toUpperCase()}`}`,
    adresa: `${CC}licenses/${cesta}/${verzia}/${port === undefined ? '' : `${port}/`}`,
  });
}

/** Zbierky: názov a stránka súboru. / Collections: their name and the page of a file. */
const ZBIERKY_ADRESY = Object.freeze({
  commons: Object.freeze({ nazov: 'Wikimedia Commons', zaklad: 'https://commons.wikimedia.org/wiki/File:' }),
} satisfies Record<Obrazok['zbierka'], { readonly nazov: string; readonly zaklad: string }>);

/**
 * Stránka súboru v zbierke: pevný základ a zakódované meno (`File:` overil parseDnes(), medzera je „_“).
 * The file page in its collection: a fixed base and the percent-encoded name.
 */
export function zdrojObrazka(zbierka: Obrazok['zbierka'], idSuboru: string): { readonly nazov: string; readonly adresa: string } {
  const { nazov, zaklad } = ZBIERKY_ADRESY[zbierka];
  return record({ nazov, adresa: `${zaklad}${encodeURIComponent(idSuboru.slice('File:'.length).replaceAll(' ', '_'))}` });
}
