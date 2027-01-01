// Rozhranie vykreslenia portálu (ADR-0016, „Rozdelenie kroku 3“): tlač (`@prometeum/tlac`) dodá kontext s overenými
// údajmi a právami verejnosti, renderer z overenej stránky (ADR-0015) zloží celý dokument HTML cez HtmlWriter.
// Jadro neimportuje dizajn: z témy prichádza len `vzhlad` – to málo, čo mení štruktúru HTML; zvyšok rieši CSS témy.
// Rendering interface of a portal: the printer supplies a context with validated data evaluated with public rights;
// the renderer turns a parsed page into a whole HTML document. The core never imports the design package.
import { RenderError } from '../blocks/issues.ts';
import type { DenneUdaje } from '../dnes/model.ts';
import type { Language } from '../languages.ts';
import { message } from '../messages.ts';
import type { IntroSection, Page, Query, Surface, Web } from '../stranky/model.ts';
import { isParsedPage } from '../stranky/parse.ts';
import { renderDocument } from './kostra.ts';
import { renderSections } from './sekcie.ts';
import { cls, homePath } from './stav.ts';
import { pick, plainText } from './texty.ts';

/** Obrázok pripravený na zverejnenie: adresa a rozmery. / An image ready to publish: URL and intrinsic size. */
export interface SuborObrazka {
  /** `/o/<sha256>.<typ>` (alebo `https://…`); renderer ju overí znova / validated again by the renderer */
  readonly src: string;
  readonly sirka: number;
  readonly vyska: number;
}

/**
 * Výsledok dotazu stránky (ADR-0015 `dotaz`) – už vyhodnotený s právami verejnosti: len zverejnený obsah toho istého
 * portálu (IDOR, ADR-0015 a). Texty sú už v jazyku stránky; ak položka v ňom text nemá, ovládač použije pre celú
 * položku predvolený jazyk portálu a uvedie ho v `lang` (vykreslí sa ako atribút `lang`).
 * A query result item, already evaluated with public rights; texts are in the page language or, for the whole item,
 * in the portal's default language marked by `lang`.
 */
export interface PolozkaDotazu {
  /** id obsahu (syntax id bloku) / content id */
  readonly id: string;
  readonly nazov: string;
  /** jazyk textov, ak nie je jazykom stránky / language of the texts when it is not the page language */
  readonly lang?: Language;
  /** krátky obyčajný text (perex, odporúčanie) / a short plain text */
  readonly popis?: string;
  /** dátum vydania či udalosti `YYYY-MM-DD` / publication or event date */
  readonly datum?: string;
  /** cieľ: cesta stránky portálu, `https://…`, `mailto:` (ADR-0011) / target link */
  readonly odkaz: string;
  /** `alt: null` = dekoratívny obrázok / `alt: null` marks a decorative image */
  readonly obrazok?: SuborObrazka & { readonly alt: string | null };
  /** index kategórie témy (0 ≤ N < vzhlad.kategorie) / theme category index */
  readonly kategoria?: number;
  /** rubrika, žáner alebo typ materiálu / rubric, genre or material type */
  readonly stitok?: string;
  /** autor alebo podpis / author or byline */
  readonly podpis?: string;
  /** údaje materiálu pre stĺpce tabuľky; `odkaz` vedie na súbor / material data for table columns */
  readonly material?: {
    readonly predmet?: string;
    readonly rocnik?: string;
    /** veľkosť súboru v bajtoch / file size in bytes */
    readonly velkost: number;
    /** formát súboru veľkými písmenami, napr. `PDF` / file format, e.g. `PDF` */
    readonly format: string;
  };
}

/** Filter zoznamu ako odkaz na vytlačenú stránku rubriky (bez JS, katalóg C2). / A rubric filter as a link. */
export interface FilterZoznamu {
  readonly nazov: string;
  readonly lang?: Language;
  readonly odkaz: string;
  readonly pocet: number;
  readonly aktivny: boolean;
}

/**
 * Navigácia dotazu vo vytlačenej variante stránky (ADR-0016: stránkovanie v ceste): rubriky, strany zoznamu a mesiac
 * kalendára sú odkazy na iné vytlačené stránky. Chýbajúca časť sa nevykreslí.
 * Navigation of a query in a printed page variant: rubrics, list pages and calendar months are links.
 */
export interface NavigaciaDotazu {
  readonly filtre?: readonly FilterZoznamu[];
  readonly strana?: { readonly cislo: number; readonly pocet: number; readonly novsie: string | null; readonly starsie: string | null };
  /** mesiac kalendára `YYYY-MM`; bez neho mesiac dňa tlače / calendar month, defaults to the print date's month */
  readonly mesiac?: { readonly mesiac: string; readonly predchadzajuci: string | null; readonly nasledujuci: string | null };
}

/**
 * To málo z témy (ADR-0014), čo mení štruktúru HTML; vypĺňa ho tlač z `vzhladTemy()` balíka dizajn. Všetko ostatné
 * (varianty hlavičky, stĺpce päty, písma, zaoblenia…) rieši CSS témy.
 * The few theme choices that change the HTML structure; everything else is in the theme stylesheet.
 */
export interface VzhladPortalu {
  /** povrch hlavičky / header surface */
  readonly hlavicka: Surface;
  /** povrch hornej lišty (jazyky; dátum a meniny s dennými údajmi), `null` = bez lišty / top bar surface or none */
  readonly lista: Surface | null;
  /** `lista.den` témy: deň v lište (bez poľa nie) / whether the bar shows the day, off when missing */
  readonly den?: boolean;
  /** povrch päty / footer surface */
  readonly pata: Surface;
  /** počet kategórií témy (0 – 8) / the theme's category count */
  readonly kategorie: number;
}

/** Jazyková verzia tejto stránky. / A language version of this page. */
export interface JazykovaVerzia {
  readonly jazyk: Language;
  /** kanonická cesta, napr. `/en/novinky/` / canonical path */
  readonly cesta: string;
}

/**
 * Kontext vykreslenia jednej stránky portálu v jednom jazyku. Dodá ho tlač; renderer mu neverí naslepo – adresy,
 * cesty, dátumy a čísla overí znova a pri chybe vyhodí `RenderError` (radšej nič než zlá stránka).
 * The context of one portal page in one language, supplied by the printer and re-checked by the renderer.
 */
export interface PortalRenderContext {
  /** `slug` z registra, `domena` = doména platformy; hostiteľ je `<slug>.<domena>` / portal slug, platform domain */
  readonly portal: { readonly slug: string; readonly domena: string };
  /** jazyk tejto stránky / language of this page */
  readonly jazyk: Language;
  /** jazyky portálu v poradí registra / the portal's languages */
  readonly jazyky: readonly Language[];
  readonly predvolenyJazyk: Language;
  /** údaje webu z `parseWeb()` / site data from parseWeb() */
  readonly web: Web;
  /** deň tlače `YYYY-MM-DD` (rok v päte, mesiac kalendára) – výstup je tak deterministický / the print date */
  readonly datum: string;
  /**
   * Kanonická cesta zverejnenej stránky portálu (`{ stranka: id }`) v jazyku, alebo `null`, ak nie je verejná –
   * renderer potom odmietne pokračovať. / Canonical path of a published page, or null (the renderer then stops).
   */
  readonly cestaStranky: (id: string, jazyk: Language) => string | null;
  /** jazykové verzie tejto stránky vrátane aktuálnej (pri 404 úvodné stránky jazykov) / language versions */
  readonly jazykoveVerzie: readonly JazykovaVerzia[];
  /** adresa CSS témy a portálu `/o/<sha256>.css` / the theme stylesheet */
  readonly cssTemy: string;
  /** spoločné súbory `/assets/meno.<hash>.<typ>` (štýly v poradí; písma) / shared assets */
  readonly assets: { readonly css: readonly string[]; readonly pisma: readonly string[] };
  /**
   * Obrázok podľa id súboru; vyhodí chybu, ak súbor nie je zverejnený alebo nepatrí portálu (IDOR).
   * Resolves a file id; throws when the file is not public or belongs to another portal.
   */
  readonly resolveFile: (id: string) => SuborObrazka;
  /** položky dotazu s právami verejnosti / query results with public rights */
  readonly dotaz: (dotaz: Query) => readonly PolozkaDotazu[];
  /** rubriky, strany a mesiac pre dotaz tejto varianty stránky; `null` = bez navigácie / navigation of a query */
  readonly navigacia: (dotaz: Query) => NavigaciaDotazu | null;
  /**
   * Denné údaje z `vyberDna()` pre `datum` a `jazyk` tejto stránky (variant dňa, ADR-0019), alebo `null` = základný
   * variant: sekcie `dnes` a `pas-dnes` sa nevykreslia. Iný objekt je `context.invalid`.
   * Daily data from vyberDna() for this very day and language, or null for the base variant.
   */
  readonly denne: DenneUdaje | null;
  /**
   * Obrázok „Dnes“ podľa id súboru zo súkromného úložiska „Dnes“ (iné id než `resolveFile`), už ako objekt portálu
   * `/o/<sha256>.<typ>` s rozmermi záznamu. / Resolves a daily image id to an object of this portal.
   */
  readonly suborDna?: (id: string) => SuborObrazka;
  /**
   * Prvá stránka portálu so sekciou `dnes` v jazyku stránky – cesta, prípadne s kotvou `#s-<id>`; bez poľa alebo
   * `null` portál takú stránku nemá. / The portal's first page with a `dnes` section, if any.
   */
  readonly odkazDnes?: string | null;
  readonly vzhlad: VzhladPortalu;
}

/**
 * Vykreslí celú stránku portálu (overenú `parsePage()`) v jazyku kontextu. Pri akejkoľvek pochybnosti vyhodí
 * `RenderError` a nevráti nič. Výstup je deterministický (rovnaký vstup = rovnaké bajty).
 * Renders a whole portal page; throws a RenderError instead of anything doubtful. The output is deterministic.
 */
export function renderPortalPage(stranka: Page, kontext: PortalRenderContext): string {
  if (!isParsedPage(stranka)) throw new RenderError('page.notParsed', '');
  if (typeof kontext !== 'object' || kontext === null) throw new RenderError('context.invalid', '');
  const intro = stranka.sekcie.find((section): section is IntroSection => section.typ === 'uvod') as IntroSection;
  const language = kontext.jazyk;
  const fallback = kontext.predvolenyJazyk;
  const title = pick(intro.nadpis, language, fallback);
  const description = intro.perex === undefined ? kontext.web.popis && pick(kontext.web.popis, language, fallback).value : plainText(pick(intro.perex, language, fallback).value);
  return renderDocument(kontext, { title: { text: title.value, lang: title.lang }, description, notFound: false }, (s) => renderSections(s, stranka.sekcie));
}

/**
 * Vykreslí 404 portálu (hlavička a päta portálu, `noindex`, bez canonical a hreflang). `jazyk` sa musí zhodovať
 * s `kontext.jazyk`; `jazykoveVerzie` sú úvodné stránky jazykov. / Renders the portal's 404 page.
 */
export function renderPortalNotFound(jazyk: Language, kontext: PortalRenderContext): string {
  if (typeof kontext !== 'object' || kontext === null || jazyk !== kontext.jazyk) throw new RenderError('context.invalid', '/jazyk');
  // Variant dňa má len stránka, nikdy 404 (ADR-0019, bod 3). / Only pages have day variants, never the 404.
  if (kontext.denne !== null) throw new RenderError('context.invalid', '/denne');
  const title = message(jazyk, 'error.notFound.title');
  return renderDocument(kontext, { title: { text: title, lang: undefined }, description: undefined, notFound: true }, (s) => {
    const { out } = s;
    out.open('section', [cls('sekcia', 's-uvod', 'nenajdene')]);
    out.open('div', [cls('obal')]);
    out.open('div', [cls('uvod', 'uvod-jednoduchy')]);
    out.open('div', [cls('uvod-text')]);
    s.textIn('h1', title, undefined);
    s.textIn('p', message(jazyk, 'error.notFound.text'), undefined, [cls('perex')]);
    out.open('div', [cls('tlacidla')]);
    out.open('a', [cls('tlacidlo', 'hlavne'), ['href', homePath(jazyk, kontext.predvolenyJazyk)]]);
    out.text(message(jazyk, 'portal.notFound.home'));
    out.close('a');
    out.close('div');
    out.close('div');
    out.close('div');
    out.close('div');
    out.close('section');
    s.line();
  });
}
