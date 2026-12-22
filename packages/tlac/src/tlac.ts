// Tlač portálu (ADR-0016, body 1, 2 a 7): z nedôveryhodných vstupov (formát ukazky/README.md) overí všetko funkciami
// jadra a dizajnu, vyhodnotí dotazy, `{ stranka }` a súbory s právami verejnosti, vykreslí stránky a 404 vo všetkých
// jazykoch a variantoch, pomenuje objekty hashom obsahu, zostaví manifest a celý výstup pustí cez bránu tlače.
// Výsledok je celý výstup v rozložení R2 (`<slug>/manifest.json`, `<slug>/o/<sha256>.<typ>`), alebo nič. S údajmi
// „Dnes“ dostanú denné stránky aj varianty pre dni okna (ADR-0019, bod 3); ich chyba tlač nezastaví, len ju ohlási.
// Printing a portal: validate every input, evaluate queries with public rights, render every page and 404, name
// objects by content hash, build the manifest and run the print gate. The whole R2 layout, or nothing. With daily data,
// daily pages also get variants for the days of the window; their failures are reported and never stop the print.
// Predvolene skutočný renderer jadra, CSS témy, vzhľad a spoločné súbory z dizajnu. / Real renderer and design defaults.
import {
  bratislavskyDen, cestaObjektu, klucManifestu, klucObjektu, oknoTlace, parsePage, parsePolozky, parsePortalTlace,
  parseRubriky, parseSubory, parseWeb, parseZoznamStranok, QUERY_SOURCES, renderPortalNotFound, renderPortalPage,
  rozmeryObrazka, uvodJazyka, LIMITY_TLACE,
} from '@prometeum/jadro';
import type {
  DenneUdaje, JazykovaVerzia, Language, Page, PageContext, PolozkaVstupu, Portal, PortalRegistry, PortalRenderContext, Query,
  QuerySource, Rubrika, Section, StrankaPortalu, SuborObrazka, SuborVstupu, VzhladPortalu, Web,
} from '@prometeum/jadro';
import { ASSETS, parseTemaSablony, vytvorCssTemy, vzhladTemy } from '@prometeum/dizajn';
import type { Akcent, TemaSablony } from '@prometeum/dizajn';
import { maDenneSekcie, nahlaseniaDni, obrazkyDni, vyberDni } from './dni.ts';
import type { VstupDnes } from './dni.ts';
import { naPolozku, navigaciaZoznamu, navigovatelne, predvolenyPocet, sekcieDotazov, varianty, vyber } from './dotazy.ts';
import type { StavZoznamu, Verejne } from './dotazy.ts';
import { utf8 } from './platforma.ts';
import { chybaDna, objekt, zostavVystup } from './zostava.ts';
import type { ChybaTlace, ObjektVystupu, VariantDna } from './zostava.ts';

/** Vstup tlače – obsah súborov priečinka portálu (ukazky/README.md); nič z neho sa neberie na vieru. / Raw input. */
export interface VstupTlace {
  /** portal.json */
  readonly portal: unknown;
  /** tema.json */
  readonly tema: unknown;
  /** web.json */
  readonly web: unknown;
  /** stranky.json */
  readonly stranky: unknown;
  /** stranky/<id>.json podľa id / page files by id */
  readonly obsahStranok: ReadonlyMap<string, unknown>;
  /** rubriky.json (nepovinné) */
  readonly rubriky?: unknown;
  /** polozky/<zdroj>.json podľa zdroja / query items by source */
  readonly polozky: ReadonlyMap<string, unknown>;
  /** subory.json (nepovinné) */
  readonly subory?: unknown;
  /** subory/<meno> – bajty zverejnených súborov / bytes of the files */
  readonly obsahSuborov: ReadonlyMap<string, Uint8Array<ArrayBuffer>>;
  /** dáta „Dnes“ (nepovinné) – bez nich sa tlačia len základné stránky a manifest v1 / daily data, optional */
  readonly dnes?: VstupDnes;
}

export type VykreslenieStranky = (stranka: Page, kontext: PortalRenderContext) => string;
export type Vykreslenie404 = (jazyk: Language, kontext: PortalRenderContext) => string;

export interface MoznostiTlace {
  readonly register: PortalRegistry;
  /** doména platformy (PLATFORM_DOMAIN) / the platform domain */
  readonly domena: string;
  /** čas tlače `YYYY-MM-DDTHH:MM:SSZ` – parameter, nie hodiny (výstup je deterministický) / the print time */
  readonly vytlacene: string;
  /** CSS témy a portálu; predvolene vytvorCssTemy z dizajnu / the theme stylesheet generator */
  readonly cssTemy?: (tema: TemaSablony, akcent: Akcent | null) => string;
  /** štruktúrne voľby témy pre renderer; predvolene vzhladTemy z dizajnu / structural theme choices */
  readonly vzhlad?: (tema: TemaSablony) => VzhladPortalu;
  /** spoločné súbory zo site/assets (štýly v poradí, písma); predvolene ASSETS z dizajnu / shared assets */
  readonly assets?: { readonly css: readonly string[]; readonly pisma: readonly string[] };
  /**
   * Všetky existujúce súbory `/assets/<meno>` – brána iné nepustí. Predvolene len `assets` (štýly a písma), ktoré
   * stránka smie použiť. / Every existing shared file; defaults to the stylesheets and fonts of `assets`.
   */
  readonly znameAssets?: readonly string[];
  /** predvolene renderPortalPage z jadra / defaults to the core renderer */
  readonly vykresliStranku?: VykreslenieStranky;
  /** predvolene renderPortalNotFound z jadra / defaults to the core renderer */
  readonly vykresli404?: Vykreslenie404;
}

export interface VytlacenyPortal {
  readonly slug: string;
  readonly manifest: string;
  readonly objekty: ReadonlyMap<string, Uint8Array<ArrayBuffer>>;
  /** dni s variantmi v manifeste / days with variants in the manifest */
  readonly dni: readonly string[];
  /**
   * Čo pri „Dnes“ zlyhalo a tlač nezastavilo: `dni/<deň>` s cestou a kódom (deň ostal v základnom variante), `dnes`
   * s id záznamu a kódom nahlásenia výberu. / Daily problems that did not stop the print: failed days and record notices.
   */
  readonly upozornenia: readonly ChybaTlace[];
}

export type VysledokTlace = ({ readonly ok: true } & VytlacenyPortal) | { readonly ok: false; readonly chyby: readonly ChybaTlace[] };

/** Značka dňa z renderera (úvodzovky v texte HtmlWriter escapuje); jej hodnotu overí brána. / The renderer's day mark. */
const DEN_VARIANTU = 'class="den-variantu"';
const PRINTED = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

class Chyby {
  readonly list: ChybaTlace[] = [];

  add(subor: string, path: string, code: string): void {
    this.list.push(Object.freeze({ subor, path, code }));
  }

  /** Prevezme chyby výsledku parse…() a vráti hodnotu alebo undefined. / Takes over parse issues. */
  take<T>(subor: string, result: { readonly ok: true; readonly value: T } | { readonly ok: false; readonly issues: readonly { path: string; code: string }[] }): T | undefined {
    if (result.ok) return result.value;
    for (const issue of result.issues) this.add(subor, issue.path, issue.code);
    return undefined;
  }
}

type Issues = { readonly ok: false; readonly issues: readonly { readonly path: string; readonly code: string }[] };
/** `{ ok, <pole> }` z parse…() ako `{ ok, value }`. / Adapts a parse result to `{ ok, value }`. */
function hodnota<T>(result: { readonly ok: true } | Issues, ziskaj: () => T): { readonly ok: true; readonly value: T } | Issues {
  return result.ok ? { ok: true, value: ziskaj() } : result;
}

/**
 * Vytlačí portál. Vráti celý výstup v rozložení R2 (kľúč → bajty, manifest ako posledný zapisovaný objekt), alebo
 * všetky chyby – nikdy čiastočný výstup. / Prints a portal: the whole R2 layout, or every issue and nothing else.
 */
export async function tlacPortal(vstup: VstupTlace, moznosti: MoznostiTlace): Promise<VysledokTlace> {
  const chyby = new Chyby();
  try {
    const vysledok = await tlac(vstup, moznosti, chyby);
    if (vysledok && chyby.list.length === 0) return Object.freeze({ ok: true as const, ...vysledok });
  } catch {
    chyby.add('vystup', '', 'print.failed');
  }
  if (chyby.list.length === 0) chyby.add('vystup', '', 'print.failed');
  return Object.freeze({ ok: false as const, chyby: Object.freeze([...chyby.list]) });
}

interface Overene {
  readonly portal: Portal;
  readonly akcent: Akcent | null;
  readonly tema: TemaSablony;
  readonly web: Web;
  readonly stranky: readonly (StrankaPortalu & { readonly obsah: Page })[];
  readonly rubriky: readonly Rubrika[];
  readonly polozky: ReadonlyMap<QuerySource, readonly PolozkaVstupu[]>;
  readonly subory: readonly SuborVstupu[];
}

/** Overí všetky vstupy; pri chybe vráti undefined (chyby sú v `chyby`). / Validates every input. */
function over(vstup: VstupTlace, moznosti: MoznostiTlace, chyby: Chyby): Overene | undefined {
  const portalTlace = chyby.take('portal.json', parsePortalTlace(vstup.portal, moznosti.register));
  const temaVysledok = parseTemaSablony(vstup.tema);
  const tema = chyby.take('tema.json', hodnota(temaVysledok, () => (temaVysledok as { tema: TemaSablony }).tema));
  if (!portalTlace || !tema) return undefined;
  const { portal } = portalTlace;
  const kontext: PageContext = { languages: portal.languages, defaultLanguage: portal.defaultLanguage, categories: tema.kategorie.odtiene.length };
  const webVysledok = parseWeb(vstup.web, kontext);
  const web = chyby.take('web.json', hodnota(webVysledok, () => (webVysledok as { web: Web }).web));
  const zoznam = chyby.take('stranky.json', parseZoznamStranok(vstup.stranky, kontext)) ?? [];
  const stranky: (StrankaPortalu & { readonly obsah: Page })[] = [];
  for (const stranka of zoznam) {
    const subor = `stranky/${stranka.id}.json`;
    const obsah = vstup.obsahStranok.get(stranka.id);
    if (obsah === undefined) chyby.add(subor, '', 'field.missing');
    const pageVysledok = obsah === undefined ? undefined : parsePage(obsah, kontext);
    const page = pageVysledok === undefined ? undefined : chyby.take(subor, hodnota(pageVysledok, () => (pageVysledok as { page: Page }).page));
    if (page) stranky.push({ ...stranka, obsah: page });
  }
  const rubriky = chyby.take('rubriky.json', parseRubriky(vstup.rubriky ?? [], kontext)) ?? [];
  const polozky = new Map<QuerySource, readonly PolozkaVstupu[]>();
  for (const [zdroj, obsah] of vstup.polozky) {
    if (!(QUERY_SOURCES as readonly string[]).includes(zdroj)) {
      chyby.add(`polozky/${zdroj}.json`, '', 'input.sourceUnknown');
      continue;
    }
    const zoznamPoloziek = chyby.take(`polozky/${zdroj}.json`, parsePolozky(obsah, zdroj as QuerySource, kontext));
    if (zoznamPoloziek) polozky.set(zdroj as QuerySource, zoznamPoloziek);
  }
  const subory = chyby.take('subory.json', parseSubory(vstup.subory ?? [], kontext)) ?? [];
  if (!web || chyby.list.length > 0) return undefined;
  return { portal, akcent: portalTlace.akcent, tema, web, stranky, rubriky, polozky, subory };
}

/** Deň variantu: denné údaje podľa jazyka a obrázky „Dnes“. / The day of a variant: its data and images. */
interface DenVariantu {
  readonly datum: string;
  readonly udaje: ReadonlyMap<Language, DenneUdaje>;
  readonly suborDna: (id: string) => SuborObrazka;
}

async function tlac(vstup: VstupTlace, moznosti: MoznostiTlace, chyby: Chyby): Promise<VytlacenyPortal | undefined> {
  if (typeof moznosti.vytlacene !== 'string' || !PRINTED.test(moznosti.vytlacene)) {
    chyby.add('vystup', '/vytlacene', 'manifest.printedInvalid');
    return undefined;
  }
  const overene = over(vstup, moznosti, chyby);
  if (!overene) return undefined;
  const { portal, tema, web } = overene;
  const jazyky = portal.languages;
  const predvoleny = portal.defaultLanguage;
  // Základ sa tlačí pre bratislavský deň (ADR-0019, N3), rovnako ako začiatok okna. / The base day is Bratislava's.
  const datum = bratislavskyDen(Date.parse(moznosti.vytlacene)) ?? moznosti.vytlacene.slice(0, 10);
  const vzhlad = (moznosti.vzhlad ?? vzhladTemy)(tema);
  if (vzhlad.kategorie !== tema.kategorie.odtiene.length) chyby.add('tema.json', '/kategorie', 'tema.vzhladMismatch');

  // Zverejnené súbory: obsah, podpis a rozmery z hlavičky. Nezverejnené sa ani nečítajú. / Published files only.
  const subory = new Map<string, { readonly zaznam: SuborVstupu; readonly objekt: ObjektVystupu }>();
  for (const [index, zaznam] of overene.subory.entries()) {
    if (zaznam.zverejnene !== true) continue;
    const bajty = vstup.obsahSuborov.get(zaznam.subor);
    if (!bajty || bajty.length > LIMITY_TLACE.obrazok) {
      chyby.add('subory.json', `/${index}/subor`, bajty ? 'input.fileTooLarge' : 'input.fileMissing');
      continue;
    }
    const rozmery = rozmeryObrazka(bajty, zaznam.typ);
    if (!rozmery || rozmery.sirka !== zaznam.sirka || rozmery.vyska !== zaznam.vyska) {
      chyby.add('subory.json', `/${index}`, 'input.imageMismatch');
      continue;
    }
    subory.set(zaznam.id, { zaznam, objekt: await objekt(zaznam.typ, bajty) });
  }

  const stranky = new Map(overene.stranky.map((stranka) => [stranka.id, stranka]));
  const cestaStranky = (id: string, jazyk: Language): string | null => {
    const stranka = stranky.get(id);
    if (!stranka || !jazyky.includes(jazyk)) return null;
    return `${uvodJazyka(jazyk, predvoleny)}${stranka.cesta === '' ? '' : `${stranka.cesta}/`}`;
  };
  /** Súbory s právami verejnosti; použité si zapíše do `pouzite`. / Public files; the used ones are recorded. */
  const verejnySubor = (pouzite: Set<ObjektVystupu>) => (id: string): SuborObrazka | null => {
    const subor = subory.get(id);
    // Opätovné overenie: zverejnený súbor tohto portálu. / Re-check: a published file of this portal.
    if (!subor || subor.zaznam.zverejnene !== true) return null;
    pouzite.add(subor.objekt);
    return Object.freeze({ src: cestaObjektu(subor.objekt.polozka), sirka: subor.zaznam.sirka, vyska: subor.zaznam.vyska });
  };

  // Práva verejnosti: len zverejnené položky; každú hneď overíme (stránka, súbor). / Public rights only.
  const verejnePolozky = new Map<QuerySource, readonly PolozkaVstupu[]>();
  for (const [zdroj, polozky] of overene.polozky) {
    const zverejnene = polozky.filter((polozka) => polozka.zverejnene === true);
    for (const polozka of zverejnene) {
      const subor = `polozky/${zdroj}.json`;
      const index = polozky.indexOf(polozka);
      if (typeof polozka.odkaz !== 'string' && !stranky.has(polozka.odkaz.stranka)) chyby.add(subor, `/${index}/odkaz`, 'input.pageUnknown');
      if (polozka.obrazok && !subory.has(polozka.obrazok.subor)) chyby.add(subor, `/${index}/obrazok/subor`, 'input.fileNotPublic');
    }
    verejnePolozky.set(zdroj, Object.freeze(zverejnene));
  }
  const povolene = new Set([...verejnePolozky.values()].flat());
  if (chyby.list.length > 0) return undefined;

  const css = await objekt('css', (moznosti.cssTemy ?? vytvorCssTemy)(tema, overene.akcent));
  const assets = moznosti.assets ?? ASSETS;
  const vykresliStranku = moznosti.vykresliStranku ?? renderPortalPage;
  const vykresli404 = moznosti.vykresli404 ?? renderPortalNotFound;
  // Odkaz „Dnes v Prometeu“ v lište (ADR-0019): prvá stránka so sekciou `dnes`; jej kotva ostáva aj bez údajov dňa.
  // The bar links the first page with a `dnes` section; its anchor exists even without daily data.
  const odkazDnes = (jazyk: Language): string | null => {
    for (const { id, obsah } of overene.stranky) {
      const sekcia = obsah.sekcie.find(({ typ }) => typ === 'dnes');
      const cesta = sekcia === undefined ? null : cestaStranky(id, jazyk);
      if (cesta !== null) return sekcia?.id === undefined ? cesta : `${cesta}#s-${sekcia.id}`;
    }
    return null;
  };
  const kontext = (
    jazyk: Language,
    jazykoveVerzie: readonly JazykovaVerzia[],
    pouzite: Set<ObjektVystupu>,
    den: DenVariantu | null,
    dotaz: PortalRenderContext['dotaz'],
    navigacia: PortalRenderContext['navigacia'],
  ): PortalRenderContext =>
    Object.freeze({
      portal: Object.freeze({ slug: portal.slug, domena: moznosti.domena }),
      jazyk,
      jazyky,
      predvolenyJazyk: predvoleny,
      web,
      datum: den?.datum ?? datum,
      cestaStranky,
      jazykoveVerzie,
      cssTemy: cestaObjektu(css.polozka),
      assets,
      resolveFile: (id: string): SuborObrazka => {
        const subor = verejnySubor(pouzite)(id);
        if (!subor) throw new Error('tlac: file not public');
        return subor;
      },
      dotaz,
      navigacia,
      denne: den?.udaje.get(jazyk) ?? null,
      ...(den && { suborDna: den.suborDna }),
      odkazDnes: odkazDnes(jazyk),
      vzhlad,
    });

  /**
   * Stránky vo všetkých jazykoch, rubrikách a stranách zoznamu – základné, alebo pre deň variantu.
   * Pages in every language, rubric and list page: the base ones, or those of a day.
   */
  const vykresliStranky = async (zoznam: Overene['stranky'], den: DenVariantu | null, pouzite: Set<ObjektVystupu>, chyba: (subor: string, path: string, code: string) => void): Promise<Map<string, ObjektVystupu>> => {
    const html = new Map<string, ObjektVystupu>();
    const verejne: Verejne = { polozky: verejnePolozky, povolene, rubriky: overene.rubriky, datum: den?.datum ?? datum, predvoleny };
    for (const stranka of zoznam) {
      const zoznamy = navigovatelne(stranka.obsah);
      if (zoznamy.length > 1) {
        chyba(`stranky/${stranka.id}.json`, '', 'print.navigationCount');
        continue;
      }
      const sekcie = sekcieDotazov(stranka.obsah);
      for (const jazyk of jazyky) {
        const zaklad = cestaStranky(stranka.id, jazyk) ?? '/';
        let stavy: (StavZoznamu | null)[];
        try {
          stavy = varianty(zoznamy[0], verejne, jazyk) ?? [null];
        } catch {
          // Rubrika, ktorej id nie je segment cesty (veľké písmená, „_“). / A rubric id that is no path segment.
          chyba('rubriky.json', '', 'input.pathInvalid');
          break;
        }
        for (const stav of stavy) {
          const cesta = `${zaklad}${stav?.variant.pripona ?? ''}`;
          const verzie = jazyky.map((iny) => Object.freeze({ jazyk: iny, cesta: `${cestaStranky(stranka.id, iny) ?? '/'}${stav?.variant.pripona ?? ''}` }));
          const dotaz = (q: Query) => vyhodnot(q, stav, sekcie, verejne, jazyk, cestaStranky, verejnySubor(pouzite));
          const navigacia = (q: Query) => (stav && q === stav.sekcia.dotaz ? navigaciaZoznamu(stav, zaklad, jazyk, predvoleny) : sekcie.get(q)?.typ === 'kalendar' ? Object.freeze({ mesiac: Object.freeze({ mesiac: verejne.datum.slice(0, 7), predchadzajuci: null, nasledujuci: null }) }) : null);
          try {
            html.set(cesta, await objekt('html', vykresliStranku(stranka.obsah, kontext(jazyk, Object.freeze(verzie), pouzite, den, dotaz, navigacia))));
          } catch {
            chyba(`stranky/${stranka.id}.json`, cesta, 'render.failed');
          }
        }
      }
    }
    return html;
  };

  const obrazky = new Set<ObjektVystupu>();
  const html = await vykresliStranky(overene.stranky, null, obrazky, (subor, path, code) => chyby.add(subor, path, code));
  const nenajdene = new Map<Language, ObjektVystupu>();
  const uvody = Object.freeze(jazyky.map((jazyk) => Object.freeze({ jazyk, cesta: uvodJazyka(jazyk, predvoleny) })));
  for (const jazyk of jazyky) {
    try {
      nenajdene.set(jazyk, await objekt('html', vykresli404(jazyk, kontext(jazyk, uvody, obrazky, null, () => Object.freeze([]), () => null))));
    } catch {
      chyby.add('vystup', `/nenajdene/${jazyk}`, 'render.failed');
    }
  }
  if (chyby.list.length > 0) return undefined;

  /** Varianty stránok s dennými sekciami pre každý deň okna; chybný deň sa len ohlási. / Variants for every day. */
  const vykresliDni = async (dnes: VstupDnes): Promise<{ readonly dni: readonly VariantDna[]; readonly upozornenia: readonly ChybaTlace[] }> => {
    const dni: VariantDna[] = [];
    const upozornenia: ChybaTlace[] = [];
    const denneStranky = overene.stranky.filter(({ obsah }) => maDenneSekcie(obsah));
    if (denneStranky.length === 0) return { dni, upozornenia };
    const udajeDni = vyberDni(oknoTlace(moznosti.vytlacene), jazyky, dnes.data);
    const obrazkyDnes = await obrazkyDni(udajeDni, dnes.obrazok);
    upozornenia.push(...nahlaseniaDni(udajeDni));
    for (const [den, udaje] of udajeDni) {
      const chybyDna: ChybaTlace[] = [];
      const chyba = (path: string, code: string): void => {
        chybyDna.push(chybaDna(den, path, code));
      };
      const pouzite = new Set<ObjektVystupu>();
      const suborDna = (id: string): SuborObrazka => {
        const obrazok = obrazkyDnes.get(id) ?? 'input.fileMissing';
        if (typeof obrazok === 'string') {
          chyba(id, obrazok);
          throw new Error('tlac: daily image not usable');
        }
        pouzite.add(obrazok.objekt);
        return obrazok.subor;
      };
      if (udaje.size < jazyky.length) chyba('', 'select.failed');
      const stranky = chybyDna.length > 0 ? new Map<string, ObjektVystupu>() : await vykresliStranky(denneStranky, { datum: den, udaje, suborDna }, pouzite, (_, path, code) => chyba(path, code));
      // Stránka, ktorá v ten deň nemá nič denné, deň neuvádza – ostáva jej základný variant. / Nothing daily: no variant.
      for (const [cesta, { obsah }] of stranky) if (typeof obsah === 'string' && !obsah.includes(DEN_VARIANTU)) stranky.delete(cesta);
      if (chybyDna.length > 0) upozornenia.push(...chybyDna);
      else if (stranky.size > 0) dni.push({ den, stranky, obrazky: pouzite });
    }
    return { dni, upozornenia };
  };
  // „Dnes“ nikdy nezastaví tlač základu (ADR-0019, bod 3). / Daily content never stops the base print.
  const { dni, upozornenia } = vstup.dnes === undefined
    ? { dni: [], upozornenia: [] }
    : await vykresliDni(vstup.dnes).catch(() => ({ dni: [], upozornenia: [Object.freeze({ subor: 'dni', path: '', code: 'print.failed' })] }));

  // Manifest a brána tlače: jediná chyba základu = žiadny výstup. / The manifest and the gate over everything.
  const znameAssets = new Set(moznosti.znameAssets ?? [...assets.css, ...assets.pisma]);
  const vysledok = zostavVystup({ stranky: html, nenajdene, ostatne: [css, ...obrazky] }, dni, { portal, domena: moznosti.domena, vytlacene: moznosti.vytlacene, assets: znameAssets });
  const { zostava } = vysledok;
  if (zostava === undefined) {
    for (const { subor, path, code } of vysledok.chyby) chyby.add(subor, path, code);
    return undefined;
  }
  const vystup = new Map([...zostava.objekty.values()].map((o) => [klucObjektu(portal.slug, o.polozka), o.bajty] as const).sort(([a], [b]) => (a < b ? -1 : 1)));
  // Manifest sa zapisuje posledný. / The manifest is written last.
  vystup.set(klucManifestu(portal.slug), utf8(zostava.manifest));
  return { slug: portal.slug, manifest: zostava.manifest, objekty: vystup, dni: zostava.dni, upozornenia: Object.freeze([...upozornenia, ...vysledok.upozornenia]) };
}

/** Dotaz stránky vo variante: navigovateľný zoznam dostane svoju stranu, ostatné bežný výber. / Query results. */
function vyhodnot(
  dotaz: Query,
  stav: StavZoznamu | null,
  sekcie: ReadonlyMap<Query, Section>,
  verejne: Verejne,
  jazyk: Language,
  cestaStranky: (id: string, jazyk: Language) => string | null,
  subor: (id: string) => SuborObrazka | null,
): readonly ReturnType<typeof naPolozku>[] {
  const polozky = stav && dotaz === stav.sekcia.dotaz ? stav.polozky : vyber(verejne, dotaz, jazyk).slice(0, dotaz.pocet ?? predvolenyPocet(sekcie.get(dotaz)));
  return Object.freeze(polozky.map((polozka) => naPolozku(polozka, jazyk, verejne, { cestaStranky, subor })));
}
