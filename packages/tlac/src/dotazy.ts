// Dotazy stránok s právami verejnosti (ADR-0015 a, ADR-0016 bod 7): len zverejnené položky tohto portálu, filter
// podľa zaradenia, poradie a počet podľa ukazky/README.md, varianty stránok (rubriky, stránkovanie v ceste) a ich
// navigácia. Každá vrátená položka sa pred vrátením overí znova (zverejnená a z tohto portálu).
// Page queries with public rights: published items of this portal only, re-checked before they are returned.
import { PAGE_LIMITS, message } from '@prometeum/jadro';
import type {
  FilterZoznamu, Language, ListSection, LocalizedText, NavigaciaDotazu, Page, PolozkaDotazu, PolozkaVstupu, Query, QuerySource,
  Rubrika, Section, SuborObrazka,
} from '@prometeum/jadro';

/** Zverejnený obsah portálu – jediné, čo tlač smie použiť. / The published content, the only input of queries. */
export interface Verejne {
  /** len `zverejnene: true` podľa zdroja / published items by source */
  readonly polozky: ReadonlyMap<QuerySource, readonly PolozkaVstupu[]>;
  /** tie isté položky na opätovné overenie / the same items for the re-check */
  readonly povolene: ReadonlySet<PolozkaVstupu>;
  readonly rubriky: readonly Rubrika[];
  /** deň tlače `YYYY-MM-DD` / the print date */
  readonly datum: string;
  readonly predvoleny: Language;
}

/** Čo položka potrebuje z tlače: cesty stránok a zverejnené súbory. / Page paths and published files. */
export interface Odkazy {
  readonly cestaStranky: (id: string, jazyk: Language) => string | null;
  readonly subor: (id: string) => SuborObrazka | null;
}

/** Predvolený počet výsledkov podľa sekcie (ADR-0015, limity slotov). / Default result count by section type. */
const POCET: Readonly<Record<string, number>> = Object.freeze({
  mriezka: PAGE_LIMITS.items,
  zoznam: PAGE_LIMITS.queryCount,
  zvyraznene: 1,
  tabulka: PAGE_LIMITS.queryCount,
  kalendar: 10,
});

/** Všetky sekcie stránky vrátane stĺpcov dvojstĺpca. / Every section, columns included. */
export function sekcie(stranka: Page): Section[] {
  return stranka.sekcie.flatMap((sekcia): Section[] => (sekcia.typ === 'dvojstlpec' ? [sekcia, sekcia.hlavny, sekcia.bocny] : [sekcia]));
}

/** Dotaz → sekcia, ktorej patrí (podľa identity objektu). / Query → its section, by object identity. */
export function sekcieDotazov(stranka: Page): Map<Query, Section> {
  const mapa = new Map<Query, Section>();
  for (const sekcia of sekcie(stranka)) if ('dotaz' in sekcia && sekcia.dotaz) mapa.set(sekcia.dotaz, sekcia);
  return mapa;
}

/** Zoznamy s filtrami či stránkovaním – vytvárajú varianty stránky. / Lists that create page variants. */
export function navigovatelne(stranka: Page): ListSection[] {
  return sekcie(stranka).filter((sekcia): sekcia is ListSection => sekcia.typ === 'zoznam' && (sekcia.filtre === true || sekcia.strankovanie === true));
}

export function predvolenyPocet(sekcia: Section | undefined): number {
  return sekcia !== undefined && Object.hasOwn(POCET, sekcia.typ) ? (POCET[sekcia.typ] ?? PAGE_LIMITS.queryCount) : PAGE_LIMITS.queryCount;
}

/** Text v jazyku, inak v predvolenom. / The text in the language, else in the default one. */
export function text(hodnota: LocalizedText | undefined, jazyk: Language, predvoleny: Language): string | undefined {
  return hodnota?.[jazyk] ?? hodnota?.[predvoleny];
}

/**
 * Výber položiek dotazu (bez orezania na počet): len zverejnené, `filter` podľa zaradenia, poradie podľa README.
 * The selection of a query before the count: published only, filter by classification, ordered.
 */
export function vyber(verejne: Verejne, dotaz: Query, jazyk: Language): PolozkaVstupu[] {
  const zdroj = verejne.polozky.get(dotaz.zdroj) ?? [];
  const filter = dotaz.filter;
  const vybrane = zdroj.filter((polozka) => filter === undefined || (polozka.zaradenie ?? []).includes(filter));
  const nazov = (polozka: PolozkaVstupu): string => text(polozka.nazov, jazyk, verejne.predvoleny) ?? '';
  const datum = (polozka: PolozkaVstupu): string => polozka.datum ?? '';
  // Stabilné triedenie, porovnanie kódových bodov (bez Intl – výstup je rovnaký všade). / Stable, code-point order.
  const podla = (kluc: (polozka: PolozkaVstupu) => string, smer: 1 | -1) => (a: PolozkaVstupu, b: PolozkaVstupu): number => {
    const x = kluc(a);
    const y = kluc(b);
    if (x === y) return 0;
    if (x === '') return 1;
    if (y === '') return -1;
    return x < y ? -smer : smer;
  };
  switch (dotaz.poradie) {
    case 'najnovsie':
      return vybrane.sort(podla(datum, -1));
    case 'najstarsie':
      return vybrane.sort(podla(datum, 1));
    case 'abecedne':
      return vybrane.sort(podla(nazov, 1));
    case 'najblizsie':
      return vybrane.filter((polozka) => datum(polozka) >= verejne.datum).sort(podla(datum, 1));
    default:
      return vybrane;
  }
}

/**
 * Položka pre renderer v jazyku stránky; ak nemá názov v jazyku stránky, celá ide v predvolenom jazyku s `lang`.
 * Opätovne overí, že je zverejnená a z tohto portálu. / An item for the renderer; re-checked before it is returned.
 */
export function naPolozku(polozka: PolozkaVstupu, jazyk: Language, verejne: Verejne, odkazy: Odkazy): PolozkaDotazu {
  if (polozka.zverejnene !== true || !verejne.povolene.has(polozka)) throw new Error('tlac: item not public');
  const jazykTextu = polozka.nazov[jazyk] !== undefined ? jazyk : verejne.predvoleny;
  const t = (hodnota: LocalizedText | undefined): string | undefined => hodnota?.[jazykTextu];
  const ciel = typeof polozka.odkaz === 'string' ? polozka.odkaz : odkazy.cestaStranky(polozka.odkaz.stranka, jazyk);
  if (ciel === null) throw new Error('tlac: item page not public');
  const vysledok: Record<string, unknown> = { id: polozka.id, nazov: t(polozka.nazov), odkaz: ciel };
  if (jazykTextu !== jazyk) vysledok['lang'] = jazykTextu;
  const volitelne: Record<string, unknown> = {
    popis: t(polozka.popis),
    datum: polozka.datum,
    kategoria: polozka.kategoria,
    stitok: t(polozka.stitok),
    podpis: t(polozka.podpis),
  };
  for (const [kluc, hodnota] of Object.entries(volitelne)) if (hodnota !== undefined) vysledok[kluc] = hodnota;
  if (polozka.obrazok) {
    const subor = odkazy.subor(polozka.obrazok.subor);
    if (!subor) throw new Error('tlac: item file not public');
    vysledok['obrazok'] = Object.freeze({ ...subor, alt: 'alt' in polozka.obrazok ? (t(polozka.obrazok.alt) ?? null) : null });
  }
  if (polozka.material) {
    const { predmet, rocnik, velkost, format } = polozka.material;
    const material: Record<string, unknown> = { velkost, format };
    if (t(predmet) !== undefined) material['predmet'] = t(predmet);
    if (t(rocnik) !== undefined) material['rocnik'] = t(rocnik);
    vysledok['material'] = Object.freeze(material);
  }
  return Object.freeze(vysledok) as unknown as PolozkaDotazu;
}

/** Variant stránky: rubrika (alebo všetko) a strana zoznamu. / A page variant: rubric and list page. */
export interface Variant {
  /** prípona cesty, napr. `rubrika-sutaze/strana-2/` / path suffix */
  readonly pripona: string;
  readonly rubrika: Rubrika | null;
  readonly strana: number;
}

/** Stav navigovateľného zoznamu vo variante. / A navigable list in one variant. */
export interface StavZoznamu {
  readonly sekcia: ListSection;
  readonly variant: Variant;
  readonly polozky: readonly PolozkaVstupu[];
  readonly strany: number;
  /** všetky položky zoznamu bez rubriky / every item of the list, any rubric */
  readonly celkom: number;
  readonly rubriky: readonly { readonly rubrika: Rubrika; readonly pocet: number }[];
}

const SEGMENT = /^[a-z0-9-]{1,64}$/;

/**
 * Varianty stránky podľa jej navigovateľného zoznamu: všetko a rubriky s aspoň jednou zverejnenou položkou, každé
 * po stranách (`strana-N`). Bez zoznamu jediný variant. Rubrika, ktorej id nie je segment cesty, je chyba.
 * The variants of a page: everything and every non-empty rubric, each split into pages.
 */
export function varianty(sekcia: ListSection | undefined, verejne: Verejne, jazyk: Language): StavZoznamu[] | null {
  if (!sekcia) return null;
  const vsetky = vyber(verejne, sekcia.dotaz, jazyk);
  const velkost = sekcia.dotaz.pocet ?? predvolenyPocet(sekcia);
  const rubriky = sekcia.filtre === true
    ? verejne.rubriky
        .map((rubrika) => ({ rubrika, pocet: vsetky.filter((polozka) => (polozka.zaradenie ?? []).includes(rubrika.id)).length }))
        .filter((zaznam) => zaznam.pocet > 0)
    : [];
  for (const { rubrika } of rubriky) if (!SEGMENT.test(`rubrika-${rubrika.id}`)) throw new TypeError('tlac: rubric id is not a path segment');
  const vystup: StavZoznamu[] = [];
  for (const rubrika of [null, ...rubriky.map((zaznam) => zaznam.rubrika)]) {
    const vybrane = rubrika === null ? vsetky : vsetky.filter((polozka) => (polozka.zaradenie ?? []).includes(rubrika.id));
    const strany = sekcia.strankovanie === true ? Math.max(1, Math.ceil(vybrane.length / velkost)) : 1;
    for (let strana = 1; strana <= strany; strana += 1) {
      const pripona = `${rubrika === null ? '' : `rubrika-${rubrika.id}/`}${strana === 1 ? '' : `strana-${strana}/`}`;
      const polozky = vybrane.slice((strana - 1) * velkost, strana * velkost);
      vystup.push({ sekcia, variant: { pripona, rubrika, strana }, polozky, strany, celkom: vsetky.length, rubriky });
    }
  }
  return vystup;
}

/** Navigácia zoznamu vo variante; `zaklad` je cesta stránky bez prípony. / The list navigation of a variant. */
export function navigaciaZoznamu(stav: StavZoznamu, zaklad: string, jazyk: Language, predvoleny: Language): NavigaciaDotazu {
  const { sekcia, variant } = stav;
  const vysledok: { filtre?: readonly FilterZoznamu[]; strana?: NonNullable<NavigaciaDotazu['strana']> } = {};
  if (sekcia.filtre === true) {
    const vsetko: FilterZoznamu = Object.freeze({
      nazov: message(jazyk, 'query.filter.all'),
      odkaz: zaklad,
      pocet: stav.celkom,
      aktivny: variant.rubrika === null,
    });
    const filtre = stav.rubriky.map(({ rubrika, pocet }): FilterZoznamu => {
      const nazov = rubrika.nazov[jazyk];
      const filter = { nazov: nazov ?? rubrika.nazov[predvoleny] ?? rubrika.id, odkaz: `${zaklad}rubrika-${rubrika.id}/`, pocet, aktivny: variant.rubrika === rubrika };
      return Object.freeze(nazov === undefined ? { ...filter, lang: predvoleny } : filter);
    });
    vysledok.filtre = Object.freeze([vsetko, ...filtre]);
  }
  if (sekcia.strankovanie === true) {
    const rubrika = variant.rubrika === null ? zaklad : `${zaklad}rubrika-${variant.rubrika.id}/`;
    const cesta = (strana: number): string => (strana === 1 ? rubrika : `${rubrika}strana-${strana}/`);
    vysledok.strana = Object.freeze({
      cislo: variant.strana,
      pocet: stav.strany,
      novsie: variant.strana > 1 ? cesta(variant.strana - 1) : null,
      starsie: variant.strana < stav.strany ? cesta(variant.strana + 1) : null,
    });
  }
  return Object.freeze(vysledok);
}

