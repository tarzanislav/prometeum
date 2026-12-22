// Zostavenie výstupu tlače (ADR-0016, body 2 a 7; ADR-0019, bod 3): z vykreslených objektov urobí manifest a pustí celý
// výstup cez bránu. Variant dňa smie zlyhať bez následkov pre základ: vyradí sa jeho deň aj objekty, ktoré potom nikto
// nepoužíva, a zvyšok prejde bránou znova celý. Základ má dve možnosti – celý, alebo nič.
// Assembles the print output: the manifest and the gate over everything. A failing day variant only costs its own day,
// after which the rest passes the whole gate again; the base pages are printed whole or not at all.
import {
  LANGUAGES, LIMITY_TLACE, MANIFEST_SCHEMA_DNI, MANIFEST_SCHEMA_VERSION, cestaObjektu, checkOutput, parseManifest,
} from '@prometeum/jadro';
import type { Language, PolozkaManifestu, Portal, TypSuboru } from '@prometeum/jadro';
import { sha256Hex, utf8 } from './platforma.ts';

/** Chyba tlače: súbor vstupu (alebo `vystup`), JSON Pointer a stabilný kód. / A print issue. */
export interface ChybaTlace {
  readonly subor: string;
  readonly path: string;
  readonly code: string;
}

export interface ObjektVystupu {
  readonly polozka: PolozkaManifestu;
  readonly obsah: string | Uint8Array<ArrayBuffer>;
  readonly bajty: Uint8Array<ArrayBuffer>;
}

export async function objekt(typ: TypSuboru, obsah: string | Uint8Array<ArrayBuffer>): Promise<ObjektVystupu> {
  const bajty = typeof obsah === 'string' ? utf8(obsah) : obsah;
  return { polozka: Object.freeze({ hash: await sha256Hex(bajty), typ, velkost: bajty.length }), obsah, bajty };
}

/** Základné varianty stránok a všetko, čo potrebujú. / The base pages and everything they need. */
export interface Zaklad {
  /** cesta → stránka / path → page */
  readonly stranky: ReadonlyMap<string, ObjektVystupu>;
  readonly nenajdene: ReadonlyMap<Language, ObjektVystupu>;
  /** CSS témy a obrázky / the theme stylesheet and images */
  readonly ostatne: readonly ObjektVystupu[];
}

/** Varianty stránok pre jeden deň a obrázky, ktoré použili. / One day's page variants and the images they use. */
export interface VariantDna {
  readonly den: string;
  readonly stranky: ReadonlyMap<string, ObjektVystupu>;
  readonly obrazky: ReadonlySet<ObjektVystupu>;
}

export interface KontextZostavy {
  readonly portal: Portal;
  readonly domena: string;
  readonly vytlacene: string;
  /** existujúce spoločné súbory pre bránu / existing shared assets for the gate */
  readonly assets: ReadonlySet<string>;
}

export interface Zostava {
  /** text manifestu / the manifest text */
  readonly manifest: string;
  /** `<hash>.<typ>` → objekt / object */
  readonly objekty: ReadonlyMap<string, ObjektVystupu>;
  /** dni, ktoré majú varianty / days with variants */
  readonly dni: readonly string[];
}

/** Menej dní sa pri nedostatku miesta netlačí (ADR-0019, bod 3). / Fewer days are not worth a half-filled window. */
export const NAJMENEJ_DNI = 3;

const podlaCesty = ([a]: readonly [string, unknown], [b]: readonly [string, unknown]): number => (a < b ? -1 : 1);

/** Manifest a objekty pre dané dni; bez dní je to v1. / The manifest and objects for these days; v1 without any. */
function zloz(zaklad: Zaklad, dni: readonly VariantDna[], kontext: KontextZostavy): Zostava & { readonly zmestiSa: boolean } {
  const { portal, domena, vytlacene } = kontext;
  const objekty = new Map<string, ObjektVystupu>();
  const polozka = (o: ObjektVystupu): PolozkaManifestu => {
    objekty.set(`${o.polozka.hash}.${o.polozka.typ}`, o);
    return o.polozka;
  };
  const stranky = (zoznam: ReadonlyMap<string, ObjektVystupu>): [string, PolozkaManifestu][] => [...zoznam].map(([cesta, o]) => [cesta, polozka(o)]);
  // Kľúč /o/<hash> sa opakovať môže (obrázok základu aj dňa), objekt je vždy ten istý. / Shared images collapse.
  const subory = new Map([...stranky(zaklad.stranky), ...[...zaklad.ostatne, ...dni.flatMap((den) => [...den.obrazky])].map((o): [string, PolozkaManifestu] => [cestaObjektu(o.polozka), polozka(o)])]);
  const nenajdene = LANGUAGES.flatMap((jazyk): [string, PolozkaManifestu][] => {
    const o = zaklad.nenajdene.get(jazyk);
    return o ? [[jazyk, polozka(o)]] : [];
  });
  const varianty = dni.map(({ den, stranky: s }) => [den, stranky(s).sort(podlaCesty)] as const);
  const manifest = JSON.stringify({
    schema: dni.length > 0 ? MANIFEST_SCHEMA_DNI : MANIFEST_SCHEMA_VERSION,
    portal: portal.slug,
    domena,
    vytlacene,
    jazyky: portal.languages,
    predvolenyJazyk: portal.defaultLanguage,
    subory: Object.fromEntries([...subory].sort(podlaCesty)),
    nenajdene: Object.fromEntries(nenajdene),
    ...(dni.length > 0 && { dni: Object.fromEntries(varianty.map(([den, polozky]) => [den, Object.fromEntries(polozky)])) }),
  });
  const polozkyDni = varianty.reduce((spolu, [, polozky]) => spolu + polozky.length, 0);
  const zmestiSa = manifest.length <= LIMITY_TLACE.manifest && subory.size <= LIMITY_TLACE.cesty && polozkyDni <= LIMITY_TLACE.polozkyDni;
  return { manifest, objekty, dni: dni.map(({ den }) => den), zmestiSa };
}

/** Najviac najbližších dní, ktoré sa zmestia do limitov manifestu; menej než tri = žiadny. / As many days as fit. */
function zmesti(zaklad: Zaklad, dni: readonly VariantDna[], kontext: KontextZostavy): Zostava {
  for (let pocet = dni.length; pocet > 0 && (pocet === dni.length || pocet >= NAJMENEJ_DNI); pocet -= 1) {
    const zostava = zloz(zaklad, dni.slice(0, pocet), kontext);
    if (zostava.zmestiSa) return zostava;
  }
  return zloz(zaklad, [], kontext);
}

/** Chyba zostavy; `den` = týka sa len variantov toho dňa. / An issue of the output; `den` limits it to one day. */
type ChybaZostavy = ChybaTlace & { readonly den: string | undefined };

/** Prečíta manifest ako Worker a celý výstup pustí cez bránu. / Reads the manifest like the Worker and runs the gate. */
function skontroluj(zostava: Zostava, kontext: KontextZostavy): ChybaZostavy[] {
  const manifest = parseManifest(zostava.manifest, { portal: kontext.portal, domena: kontext.domena });
  if (!manifest.ok) return manifest.issues.map(({ path, code }) => ({ subor: 'manifest.json', path, code, den: zostava.dni.find((den) => path.startsWith(`/dni/${den}/`)) }));
  const objekty = new Map([...zostava.objekty].map(([kluc, o]) => [kluc, o.obsah]));
  const brana = checkOutput({ manifest: manifest.manifest, objekty }, { assets: kontext.assets });
  return brana.ok ? [] : brana.issues.map(({ objekt: path, code, den }) => ({ subor: 'vystup', path, code, den }));
}

/** Upozornenie na deň, ktorý ostal v základnom variante. / A warning about a day left to the base pages. */
export function chybaDna(den: string, path: string, code: string): ChybaTlace {
  return Object.freeze({ subor: `dni/${den}`, path, code });
}

/**
 * Zostaví výstup. Chyba variantu vyradí jeho deň; chyba, ktorá žiadnemu dňu nepatrí, vyradí všetky – ak potom neprejde
 * ani základ, výstup nie je. Každé kolo ubudne aspoň jeden deň, takže kôl je konečne veľa.
 * Builds the output. A variant's issue drops its day, any other issue drops them all; if the base then fails too, there
 * is no output. Every round loses at least one day, so it ends.
 */
export function zostavVystup(zaklad: Zaklad, varianty: readonly VariantDna[], kontext: KontextZostavy): { readonly zostava?: Zostava; readonly chyby: readonly ChybaTlace[]; readonly upozornenia: readonly ChybaTlace[] } {
  const upozornenia: ChybaTlace[] = [];
  let dni = varianty;
  for (;;) {
    const zostava = zmesti(zaklad, dni, kontext);
    const chyby = skontroluj(zostava, kontext);
    if (chyby.length === 0) {
      for (const { den } of dni) if (!zostava.dni.includes(den)) upozornenia.push(chybaDna(den, '', 'print.dayDoesNotFit'));
      return { zostava, chyby: [], upozornenia };
    }
    if (zostava.dni.length === 0) return { chyby: chyby.map(({ subor, path, code }) => Object.freeze({ subor, path, code })), upozornenia: [] };
    const zle = new Set(chyby.map(({ den }) => den));
    for (const { den, path, code } of chyby) if (den !== undefined) upozornenia.push(chybaDna(den, path, code));
    if (zle.has(undefined)) {
      upozornenia.push(Object.freeze({ subor: 'dni', path: '', code: 'print.daysDropped' }));
      dni = [];
    } else dni = dni.filter(({ den }) => !zle.has(den));
  }
}
