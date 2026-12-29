// Varianty dňa „Dnes v Prometeu“ (ADR-0019, body 3 – 5): výber dní okna v každom jazyku, obrázky „Dnes“ ako objekty
// portálu a núdzové vypnutie dní v hotovom manifeste. Stránky vykresľuje tlac.ts, manifest a bránu rieši zostava.ts.
// Day variants: the daily picks of the print window, daily images as portal objects and the emergency switch.
import { LIMITY_DNES, LIMITY_TLACE, MANIFEST_SCHEMA_DNI, cestaObjektu, parseManifest, rozmeryObrazka, vyberDna, vyberOkno } from '@prometeum/jadro';
import type { DenneUdaje, DnesData, KontextManifestu, Language, ManifestIssue, ObrazokDna, Page, SuborObrazka, TypObrazka } from '@prometeum/jadro';
import { objekt } from './zostava.ts';
import type { ChybaTlace, ObjektVystupu } from './zostava.ts';

/** Spoločné dáta „Dnes“ pre tlač. / The shared daily data for a print. */
export interface VstupDnes {
  /** výsledok parseDnes() – iné dáta výber odmietne; na stránku idú len publikované záznamy / parseDnes() output only */
  readonly data: DnesData;
  /** bajty obrázka podľa poľa `subor` záznamu; volá sa len pre obrázky vybraných dní / image bytes, asked on demand */
  readonly obrazok: (subor: string) => Promise<{ readonly typ: TypObrazka; readonly bajty: Uint8Array<ArrayBuffer> } | undefined>;
}

/** Má stránka denný obsah, teda varianty dňa? / Does the page have daily content, and so day variants? */
export function maDenneSekcie(stranka: Page): boolean {
  return stranka.sekcie.some(({ typ }) => typ === 'dnes' || typ === 'pas-dnes');
}

/** Funkcie výberu z jadra; iné dáva len test. / The core's selection functions; only tests pass others. */
const VYBER = Object.freeze({ okno: vyberOkno, den: vyberDna });

/**
 * Denné údaje pre každý deň okna a jazyk. Zlyhanie jedného dňa nesmie vziať ostatné: ak neprejde celé okno, vyberú sa
 * dni po jednom (rotácia sa vtedy smie zopakovať) a chýba len ten chybný. / Daily data per day and language; when the
 * whole window fails, days are picked one by one, so only the faulty one is missing.
 */
export function vyberDni(okno: readonly string[], jazyky: readonly Language[], data: DnesData, vyber: typeof VYBER = VYBER): ReadonlyMap<string, ReadonlyMap<Language, DenneUdaje>> {
  const dni = new Map(okno.map((den) => [den, new Map<Language, DenneUdaje>()]));
  const jednotlivo = (jazyk: Language): DenneUdaje[] =>
    okno.flatMap((den) => {
      try {
        return [vyber.den(den, jazyk, data)];
      } catch {
        return [];
      }
    });
  for (const jazyk of jazyky) {
    let udaje: readonly DenneUdaje[];
    try {
      udaje = vyber.okno(okno[0] ?? '', okno.length, jazyk, data);
    } catch {
      udaje = jednotlivo(jazyk);
    }
    for (const den of udaje) dni.get(den.datum)?.set(jazyk, den);
  }
  return dni;
}

/** Nahlásenia výberu (id záznamu a kód), každé raz za celé okno. / Selection notices, once for the whole window. */
export function nahlaseniaDni(dni: ReadonlyMap<string, ReadonlyMap<Language, DenneUdaje>>): ChybaTlace[] {
  const jedinecne = new Map<string, ChybaTlace>();
  for (const jazyky of dni.values()) {
    for (const { nahlasenia } of jazyky.values()) for (const { id, kod } of nahlasenia) jedinecne.set(`${id} ${kod}`, Object.freeze({ subor: 'dnes', path: id, code: kod }));
  }
  return [...jedinecne.values()].slice(0, LIMITY_DNES.chyby);
}

/** Obrázok „Dnes“ pripravený na stránku, alebo kód chyby. / A daily image ready for a page, or an issue code. */
export type ObrazokDnes = { readonly objekt: ObjektVystupu; readonly subor: SuborObrazka } | string;

/**
 * Načíta obrázky vybraných výročí a overí veľkosť, podpis a rozmery podľa záznamu. Chyba patrí obrázku – vyradí až deň,
 * ktorý ho použije. / Loads and checks the images of the picked anniversaries; a bad one only fails the days using it.
 */
export async function obrazkyDni(dni: ReadonlyMap<string, ReadonlyMap<Language, DenneUdaje>>, nacitaj: VstupDnes['obrazok']): Promise<ReadonlyMap<string, ObrazokDnes>> {
  const obrazky = new Map<string, ObrazokDnes>();
  for (const { obrazok } of [...dni.values()].flatMap((jazyky) => [...jazyky.values()].flatMap(({ vyrocia }) => vyrocia))) {
    if (obrazok === undefined || obrazky.has(obrazok.subor)) continue;
    obrazky.set(obrazok.subor, await obrazokDna(obrazok, nacitaj).catch(() => 'input.fileUnreadable'));
  }
  return obrazky;
}

async function obrazokDna({ subor, sirka, vyska }: ObrazokDna, nacitaj: VstupDnes['obrazok']): Promise<ObrazokDnes> {
  const nacitany = await nacitaj(subor);
  if (nacitany === undefined) return 'input.fileMissing';
  const { typ, bajty } = nacitany;
  if (bajty.length > LIMITY_TLACE.obrazok) return 'input.fileTooLarge';
  const rozmery = rozmeryObrazka(bajty, typ);
  if (rozmery?.sirka !== sirka || rozmery.vyska !== vyska) return 'input.imageMismatch';
  const o = await objekt(typ, bajty);
  return { objekt: o, subor: Object.freeze({ src: cestaObjektu(o.polozka), sirka, vyska }) };
}

/**
 * Núdzové vypnutie „Dnes“ (ADR-0019, bod 3): z platného manifestu odoberie všetky dni (`dni: {}`), nič iné nezmení a nový
 * objekt nevznikne – web potom ukazuje základné stránky. Manifest bez dní (v1) vráti tak, ako je. Výsledok overí
 * parseManifest(); zapisuje sa ako každý manifest, s `onlyIf` na prečítaný ETag.
 * The emergency switch: removes every day from a valid manifest and changes nothing else; a v1 manifest comes back as is.
 */
export function vypniDni(text: string, kontext: KontextManifestu): { readonly ok: true; readonly manifest: string } | { readonly ok: false; readonly issues: readonly ManifestIssue[] } {
  const povodny = parseManifest(text, kontext);
  if (!povodny.ok) return povodny;
  const manifest = povodny.manifest.schema === MANIFEST_SCHEMA_DNI ? JSON.stringify({ ...(JSON.parse(text) as object), dni: {} }) : text;
  const vysledok = parseManifest(manifest, kontext);
  return vysledok.ok ? Object.freeze({ ok: true, manifest }) : vysledok;
}
