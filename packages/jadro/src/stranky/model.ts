// Stránka zo sekcií a údaje webu (ADR-0015): štruktúra je spoločná pre všetky jazyky, texty sú lokalizované.
// Vzhľad určuje téma (ADR-0014); sekcia nesie len typ, varianty a niekoľko prepínačov. Žiadne CSS, farby ani HTML.
// Page made of sections and site data. One structure for all languages, localized texts; the theme decides the look.
// The types describe values that passed parsePage()/parseWeb(); never build them by hand.
import type { IssueCode } from '../blocks/issues.ts';
import type { ContentDocument, InlineContent } from '../blocks/model.ts';
import type { Language } from '../languages.ts';

/** Verzia schémy stránky aj údajov webu. / Schema version of pages and site data. */
export const PAGE_SCHEMA_VERSION = 1;

/** Typy rozložení v1 (register v sections.ts). / Section layout types of schema v1. */
export const SECTION_TYPES = Object.freeze([
  'uvod',
  'pas-dnes',
  'dnes',
  'mriezka',
  'zoznam',
  'zvyraznene',
  'dvojstlpec',
  'tabulka',
  'kalendar',
  'cislovany-zoznam',
  'kontakt',
  'vyzva',
  'text',
  'fakty',
  'galeria',
  'kviz',
] as const);
export type SectionType = (typeof SECTION_TYPES)[number];

/** Typy, ktoré smú byť stĺpcom v `dvojstlpec`. / Types allowed as a column of `dvojstlpec`. */
export const COLUMN_TYPES = Object.freeze(['zoznam', 'zvyraznene', 'kalendar', 'text', 'mriezka'] as const);

/** Najviac kategórií farieb v téme (ADR-0014). / Maximum number of colour categories in a theme. */
export const MAX_CATEGORIES = 8;

/**
 * Povrchy – zmluva s témou (ADR-0014): téma pre každý dodá úplnú sadu tokenov. `kat-N` platí len pre N menšie
 * ako počet kategórií témy. Jadro tému neimportuje; zhodu oboch zoznamov overí integračný test.
 * Surfaces – the contract with the theme. `kat-N` is valid only below the theme's category count.
 */
export const SURFACES = Object.freeze([
  'stranka',
  'plocha',
  'tlmeny',
  'akcent-plocha',
  'akcent',
  'tmavy',
  'varovanie',
  'kat-0',
  'kat-1',
  'kat-2',
  'kat-3',
  'kat-4',
  'kat-5',
  'kat-6',
  'kat-7',
] as const);
export type Surface = (typeof SURFACES)[number];

/**
 * Varianty typov: jediný zdroj pre typy, overenie (sections.ts) aj vykreslenie (tabuľky `satisfies Record<…>`
 * v portal/) – nový variant bez vykreslenia neprejde kontrolou typov (audit S8).
 * Variant lists shared by the types, the validation and the exhaustive rendering tables.
 */
export const INTRO_VARIANTS = Object.freeze(['jednoduchy', 'delene', 'periodikum', 'na-pozadi', 'typograficky'] as const);
export type IntroVariant = (typeof INTRO_VARIANTS)[number];
export const GRID_CARDS = Object.freeze(['ikona-hore', 'ikona-vedla', 'obraz-hore', 'obalka', 'obalka-vedla', 'odkaz-s-ikonou'] as const);
export type GridCard = (typeof GRID_CARDS)[number];
export const GRID_LAYOUTS = Object.freeze(['rovnomerne', 'novinove', 'prva-velka', 'mozaika'] as const);
export type GridLayout = (typeof GRID_LAYOUTS)[number];
/** Medzery mriežky: voľné miesto, alebo čiary medzi bunkami (hrúbku a farbu určí téma). / Gaps or ruled cells. */
export const GRID_GAPS = Object.freeze(['normalne', 'ciary'] as const);
export type GridGaps = (typeof GRID_GAPS)[number];
export const LIST_VARIANTS = Object.freeze(['riadky-miniatura', 'riadky', 'oznamy'] as const);
export type ListVariant = (typeof LIST_VARIANTS)[number];
export const FEATURE_VARIANTS = Object.freeze(['velke', 'panel'] as const);
export type FeatureVariant = (typeof FEATURE_VARIANTS)[number];
export const STEPS_VARIANTS = Object.freeze(['kroky-kruh', 'kroky-karty', 'rebricek'] as const);
export type StepsVariant = (typeof STEPS_VARIANTS)[number];
/** Bez `variant` je tabuľka `materialy` (stránky spred 22. 12. 2026). / A table without a variant lists materials. */
export const TABLE_VARIANTS = Object.freeze(['materialy', 'rozvrh'] as const);
export type TableVariant = (typeof TABLE_VARIANTS)[number];
export const FACTS_VARIANTS = Object.freeze(['cisla', 'casova-os'] as const);
export type FactsVariant = (typeof FACTS_VARIANTS)[number];

export const FRAMES = Object.freeze(['ziadny', 'okraj', 'horna-ciara', 'dvojita-ciara'] as const);
export const BACKGROUND_WIDTHS = Object.freeze(['obsah', 'cela'] as const);
export const SPACINGS = Object.freeze(['maly', 'normalny', 'velky'] as const);
/** Písmo sekcie podľa rodín témy. / Section font, named after the theme's families. */
export const SECTION_FONTS = Object.freeze(['rozhranie', 'kniha', 'kniha-kurziva'] as const);
export const BUTTON_KINDS = Object.freeze(['hlavne', 'vedlajsie'] as const);

/**
 * Vstavaná sada ikon (aj emblémov). Mená podľa obsahu návrhov knižnice; kresby (SVG s currentColor) dodá
 * vykresľovanie. Používateľ nikdy nedodá SVG, cestu ani adresu.
 * Built-in icon set; users never supply SVG, paths or URLs.
 */
export const ICONS = Object.freeze([
  'kalendar',
  'kniha',
  'knihy',
  'jazyk',
  'ciapka',
  'pero',
  'casopis',
  'fotoaparat',
  'mikrofon',
  'lopta',
  'komentar',
  'pocitac',
  'zemegula',
  'svitok',
  'hodiny',
  'telefon',
  'obalka',
  'miesto',
  'otaznik',
  'plamen-kniha',
] as const);
export type Icon = (typeof ICONS)[number];

/** Vstavané ilustrácie (motívy) výzvy. / Built-in call-to-action illustrations. */
export const MOTIFS = Object.freeze(['knihy-bublina', 'obalka-list', 'ciapka-kniha', 'pero-papier'] as const);
export type Motif = (typeof MOTIFS)[number];

/** Denné údaje platformy pre `pas-dnes` a `dnes` (ADR-0019, bod 5). / Daily platform data sources. */
export const DAILY_SOURCES = Object.freeze([
  'otazka-dna',
  'meniny',
  'vyrocie-dna',
  'citat-dna',
  'pamatny-den',
  'pranostika-dna',
  'prislovie-dna',
  'rada-dna',
  'anekdota-tyzdna',
] as const);
export type DailySource = (typeof DAILY_SOURCES)[number];

/** Zdroje dotazov na obsah; vyhodnotí ich tlač cez kontext. / Content query sources, resolved when printing. */
export const QUERY_SOURCES = Object.freeze(['clanky', 'oznamy', 'udalosti', 'materialy', 'odporucania', 'kniha-mesiaca', 'cisla-casopisu'] as const);
export type QuerySource = (typeof QUERY_SOURCES)[number];
export const QUERY_ORDERS = Object.freeze(['najnovsie', 'najstarsie', 'abecedne', 'najblizsie'] as const);
export type QueryOrder = (typeof QUERY_ORDERS)[number];

export const TABLE_COLUMNS = Object.freeze(['nazov', 'typ', 'predmet', 'rocnik', 'velkost', 'subor'] as const);
export type TableColumn = (typeof TABLE_COLUMNS)[number];

/** Limity stránky a webu (OWASP A10). Dĺžky v kódových jednotkách UTF-16 po NFC. / Page and site limits. */
export const PAGE_LIMITS = Object.freeze({
  /** sekcie na najvyššej úrovni / top-level sections per page */
  sections: 40,
  /** položky (karty, kroky) v jednej sekcii / items per section */
  items: 12,
  /** vnorenie sekcií (len dvojstĺpec) / section nesting depth */
  nesting: 1,
  /** zdroje v páse `pas-dnes` – pevné číslo, nie dĺžka DAILY_SOURCES (ADR-0019) / sources in the daily strip */
  stripSources: 4,
  /** výsledky jedného dotazu / results of one query */
  queryCount: 20,
  /** krátky text: tlačidlo, položka ponuky, štítok / short label */
  labelLength: 80,
  /** nadpis, názov, popis tabuľky, adresa / titles and names */
  titleLength: 200,
  /** položky hlavnej ponuky / main menu items */
  menuItems: 9,
  /** stĺpce päty a odkazy v jednom stĺpci / footer columns and links per column */
  footerColumns: 4,
  footerLinks: 8,
  /** veľké číslo alebo letopočet / a big number or a year */
  factLength: 24,
  /** otázky kvízu, možnosti jednej otázky a dĺžka otázky / quiz questions, options per question, question length */
  questions: 10,
  questionOptions: 6,
  questionLength: 300,
  /** rozvrh: stĺpce (dni) a riadky (hodiny) / timetable columns and rows */
  timetableColumns: 7,
  timetableRows: 12,
});

/** Lokalizovaný údaj: predvolený jazyk portálu je povinný, iné jazyky portálu nepovinné. / A localized value. */
export type Localized<T> = { readonly [L in Language]?: T };
export type LocalizedText = Localized<string>;
export type LocalizedContent = Localized<InlineContent>;

/** Odkaz: overená adresa ADR-0011 (aj `#s-<id>`) alebo interná stránka. / A validated href or an internal page. */
export type PageLink = string | { readonly stranka: string };

export interface LinkItem {
  readonly odkaz: PageLink;
  readonly text: LocalizedText;
}

export interface Button extends LinkItem {
  readonly druh?: (typeof BUTTON_KINDS)[number];
}

interface PageImageBase {
  /** id súboru; `resolveFile` pri tlači overí vlastníctvo (IDOR) / file id, ownership checked when printing */
  readonly subor: string;
  readonly sirka: number;
  readonly vyska: number;
  readonly popis?: LocalizedContent;
}

/** Obrázok má alternatívny text, alebo je výslovne dekoratívny (ako blok image). / Alt text or decorative. */
export type PageImage = PageImageBase & ({ readonly alt: LocalizedText } | { readonly decorative: true });

/** Ručná položka: karta mriežky, krok, zvýraznená položka. / A manual item: card, step or featured item. */
export interface Item {
  readonly nazov: LocalizedText;
  readonly popis?: LocalizedContent;
  readonly stitok?: LocalizedText;
  readonly podpis?: LocalizedText;
  readonly odkaz?: PageLink;
  readonly ikona?: Icon;
  readonly kategoria?: number;
  readonly obrazok?: PageImage;
}

/** Dotaz na obsah portálu; vyhodnotí sa pri tlači. / A content query, evaluated when printing. */
export interface Query {
  readonly zdroj: QuerySource;
  /** id rubriky, predmetu či čísla / id of a rubric, subject or issue */
  readonly filter?: string;
  readonly poradie?: QueryOrder;
  readonly pocet?: number;
}

/** Spoločné polia každej sekcie. / Fields shared by every section. */
export interface SectionBase {
  /** v HTML `id="s-<id>"`; predpona `b-` patrí blokom / rendered as s-<id> */
  readonly id?: string;
  readonly nadpis?: LocalizedText;
  readonly nadtitulok?: LocalizedText;
  readonly perex?: LocalizedContent;
  readonly odkazHlavicky?: LinkItem;
  readonly povrch?: Surface;
  readonly ram?: (typeof FRAMES)[number];
  readonly sirkaPozadia?: (typeof BACKGROUND_WIDTHS)[number];
  readonly rozostup?: (typeof SPACINGS)[number];
  readonly pismo?: (typeof SECTION_FONTS)[number];
  /** súvislé sekcie v jednom ráme; rám určuje prvá / contiguous sections sharing one frame */
  readonly skupina?: string;
}

export interface IntroSection extends SectionBase {
  readonly typ: 'uvod';
  /** h1 stránky / the page's h1 */
  readonly nadpis: LocalizedText;
  readonly variant: IntroVariant;
  readonly tlacidla?: readonly Button[];
  /** len (a povinne) `delene` a `na-pozadi` / only (and always) with `delene` and `na-pozadi` */
  readonly obrazok?: PageImage;
  /** len `delene` / only with `delene` */
  readonly obrazokStrana?: 'vlavo' | 'vpravo';
  readonly pomer?: '1:1' | '3:2';
  /** len `periodikum` / only with `periodikum` */
  readonly emblem?: Icon;
  readonly vydanie?: LocalizedText;
  readonly podponuka?: readonly LinkItem[];
}

/** Pás s prvou položkou 1 – 4 denných zdrojov. / A strip with the first item of 1 – 4 daily sources. */
export interface TodaySection extends SectionBase {
  readonly typ: 'pas-dnes';
  readonly zdroje: readonly DailySource[];
}

/** „Dnes v Prometeu“: plné zoznamy 1 – 9 denných zdrojov v poradí. / Full lists of 1 – 9 daily sources in order. */
export interface DailySection extends SectionBase {
  readonly typ: 'dnes';
  readonly zdroje: readonly DailySource[];
}

/** Mriežka kariet: práve jedno z `polozky` a `dotaz`. / Exactly one of `polozky` and `dotaz`. */
export interface GridSection extends SectionBase {
  readonly typ: 'mriezka';
  readonly karta: GridCard;
  readonly rozvrhnutie?: GridLayout;
  readonly minSirka?: number;
  readonly maxStlpcov?: number;
  readonly medzery?: GridGaps;
  readonly polozky?: readonly Item[];
  readonly dotaz?: Query;
}

export interface ListSection extends SectionBase {
  readonly typ: 'zoznam';
  readonly variant: ListVariant;
  readonly dotaz: Query;
  readonly filtre?: boolean;
  readonly strankovanie?: boolean;
}

/** Zvýraznená položka: práve jedno z `polozka` a `dotaz`. / Exactly one of `polozka` and `dotaz`. */
export interface FeatureSection extends SectionBase {
  readonly typ: 'zvyraznene';
  readonly variant: FeatureVariant;
  readonly polozka?: Item;
  readonly dotaz?: Query;
  readonly tlacidlo?: Button;
  /** len `velke` / only with `velke` */
  readonly iniciala?: boolean;
}

/** Hodina v rozvrhu; `null` = voľno. / A timetable entry; `null` marks a free slot. */
export interface TimetableCell {
  readonly nazov: LocalizedText;
  /** miestnosť, skupina… (nie meno osoby) / room or group, never a person's name */
  readonly poznamka?: LocalizedText;
  readonly kategoria?: number;
}

export interface TimetableRow {
  /** hlavička riadka, napr. „1. hodina“ / row header */
  readonly nazov: LocalizedText;
  readonly cas?: LocalizedText;
  /** presne toľko buniek, koľko má tabuľka stĺpcov / exactly one cell per column */
  readonly bunky: readonly (TimetableCell | null)[];
}

/** `materialy` (predvolené): `stlpce`, `vedlajsie`, `dotaz`; `rozvrh`: `hlavicky`, `riadky`. / Fields by variant. */
export interface TableSection extends SectionBase {
  readonly typ: 'tabulka';
  readonly variant?: TableVariant;
  /** popis tabuľky (caption) / table caption */
  readonly popis: LocalizedText;
  readonly stlpce?: readonly TableColumn[];
  /** stĺpce skryté na úzkej obrazovke; podmnožina `stlpce` / columns hidden on narrow screens */
  readonly vedlajsie?: readonly TableColumn[];
  readonly dotaz?: Query;
  /** hlavičky stĺpcov rozvrhu (dni) / timetable column headers */
  readonly hlavicky?: readonly LocalizedText[];
  readonly riadky?: readonly TimetableRow[];
}

export interface CalendarSection extends SectionBase {
  readonly typ: 'kalendar';
  readonly dotaz: Query;
  /** počet mesiacov dozadu aj dopredu / months back and forward */
  readonly mesiace?: number;
  readonly sviatky?: boolean;
}

export interface StepsSection extends SectionBase {
  readonly typ: 'cislovany-zoznam';
  readonly variant: StepsVariant;
  readonly polozky: readonly Item[];
}

export interface OpeningHours {
  readonly dni: LocalizedText;
  readonly cas: LocalizedText;
}

/** Kontakt: adresu, telefón a e-mail dodajú údaje webu. / Address, phone and e-mail come from the site data. */
export interface ContactSection extends SectionBase {
  readonly typ: 'kontakt';
  readonly hodiny?: readonly OpeningHours[];
  readonly miesto?: LocalizedText;
  readonly mapa?: PageImage;
  readonly pomer?: '1:1' | '5:7';
}

export interface CallSection extends SectionBase {
  readonly typ: 'vyzva';
  readonly motiv?: Motif;
  readonly text?: LocalizedContent;
  readonly tlacidla: readonly Button[];
}

/** Text = dokument ADR-0011 v každom jazyku; jazyk dokumentu sa zhoduje s kľúčom. / One document per language. */
export interface TextSection extends SectionBase {
  readonly typ: 'text';
  readonly dokument: Localized<ContentDocument>;
}

/** Letopočet alebo veľké číslo s názvom. / A year or a big number with its label. */
export interface Fact {
  readonly hodnota: LocalizedText;
  readonly nazov: LocalizedText;
  readonly popis?: LocalizedContent;
}

/** Fakty; `casova-os` = udalosti v poradí, v akom ich autor zapísal. / Big numbers or a timeline in author order. */
export interface FactsSection extends SectionBase {
  readonly typ: 'fakty';
  readonly variant: FactsVariant;
  readonly polozky: readonly Fact[];
}

export interface GalleryItem {
  /** alternatívny text alebo `decorative`, popis v `popis` / alt text or decorative, caption in `popis` */
  readonly obrazok: PageImage;
  readonly autor?: LocalizedText;
  /** id väčšieho súboru toho istého obrázka (odkaz, bez JS); nie pri `decorative` / id of a larger file to link to */
  readonly vacsi?: string;
}

export interface GallerySection extends SectionBase {
  readonly typ: 'galeria';
  readonly polozky: readonly GalleryItem[];
}

export interface QuizQuestion {
  readonly otazka: LocalizedText;
  readonly moznosti: readonly LocalizedText[];
  /** index správnej možnosti od 0 / zero-based index of the correct option */
  readonly spravna: number;
  readonly vysvetlenie?: LocalizedContent;
}

/** Kvíz bez JS a bez bodov; odpoveď je v <details> a v zdroji stránky viditeľná. / Script-free, no scoring. */
export interface QuizSection extends SectionBase {
  readonly typ: 'kviz';
  readonly otazky: readonly QuizQuestion[];
}

/** Stĺpec dvojstĺpca – vnorenie len jedna úroveň. / A column of `dvojstlpec`; nesting is one level deep. */
export type ColumnSection = ListSection | FeatureSection | CalendarSection | TextSection | GridSection;

export interface ColumnsSection extends SectionBase {
  readonly typ: 'dvojstlpec';
  readonly pomer: '2:1' | '3:2' | '1:1' | '1:2';
  readonly hlavny: ColumnSection;
  /** vykreslí sa ako <aside> / rendered as an aside */
  readonly bocny: ColumnSection;
  readonly mobilPoradie?: 'hlavny-prvy' | 'bocny-prvy';
}

export type Section =
  | IntroSection
  | TodaySection
  | DailySection
  | GridSection
  | ListSection
  | FeatureSection
  | ColumnsSection
  | TableSection
  | CalendarSection
  | StepsSection
  | ContactSection
  | CallSection
  | TextSection
  | FactsSection
  | GallerySection
  | QuizSection;

/** Overená stránka (hlboko zmrazená, bez prototypov). / A validated, deeply frozen page. */
export interface Page {
  readonly schema: typeof PAGE_SCHEMA_VERSION;
  readonly sekcie: readonly Section[];
}

/** Logo: nahraný obrázok s rozmermi a alt, alebo emblém zo vstavanej sady. / An uploaded image or a built-in emblem. */
export type Logo =
  | { readonly emblem: Icon }
  | { readonly subor: string; readonly sirka: number; readonly vyska: number; readonly alt: LocalizedText };

export interface FooterColumn {
  readonly nadpis: LocalizedText;
  readonly odkazy: readonly LinkItem[];
}

/** Verejné kontaktné údaje inštitúcie (nie osoby). / Public contact data of the institution, not of a person. */
export interface Contact {
  readonly adresa?: string;
  /** `+421 2 1234 5678` – číslice a medzery / digits and single spaces */
  readonly telefon?: string;
  /** `mailto:` podľa ADR-0011 / a mailto: link */
  readonly email?: string;
}

/**
 * Údaje webu pre hlavičku a pätu. Povinné odkazy (prístupnosť, ochrana údajov, nahlásenie chyby, ©, „Beží na
 * platforme Prometeum“) dopĺňa platforma – v údajoch nie sú a nedajú sa vypnúť.
 * Site data for header and footer; mandatory platform links are never part of the data.
 */
export interface Web {
  readonly schema: typeof PAGE_SCHEMA_VERSION;
  readonly nazov: LocalizedText;
  readonly podnadpis?: LocalizedText;
  readonly popis?: LocalizedText;
  readonly logo?: Logo;
  readonly ponuka: readonly LinkItem[];
  readonly kontakt?: Contact;
  readonly pata?: readonly FooterColumn[];
}

/** Kontext overenia údajov webu: jazyky portálu (napr. `Portal` z registra). / Validation context of site data. */
export interface WebContext {
  readonly languages: readonly Language[];
  readonly defaultLanguage: Language;
}

/** Kontext overenia stránky: navyše počet kategórií témy (0 – 8). / Adds the theme's category count. */
export interface PageContext extends WebContext {
  readonly categories: number;
}

/**
 * Kódy chýb stránky a webu navyše ku kódom ADR-0011 (tie sa používajú tiež). Kód sa nikdy nepremenúva ani
 * nepoužije znova. / Issue codes added to the ADR-0011 ones; never renamed or reused.
 */
export const PAGE_ISSUE_CODES = Object.freeze([
  'context.invalid',
  'page.tooManySections',
  'page.introCount',
  'section.typeUnknown',
  'section.idInvalid',
  'section.idDuplicate',
  'section.fieldNotAllowed',
  'section.childTypeInvalid',
  'section.nestedTooDeep',
  'section.groupNotContiguous',
  'fields.exactlyOne',
  'option.invalid',
  'option.duplicate',
  'items.countInvalid',
  'number.invalid',
  'category.outOfRange',
  'language.notInPortal',
  'language.defaultMissing',
  'language.mismatch',
  'link.anchorMissing',
  'link.pageInvalid',
  'contact.phoneInvalid',
] as const);
export type PageIssueCode = IssueCode | (typeof PAGE_ISSUE_CODES)[number];

/** Chyba stránky alebo webu: JSON Pointer (RFC 6901) a kód. / A page or site issue. */
export interface PageIssue {
  readonly path: string;
  readonly code: PageIssueCode;
}

export type PageResult =
  | { readonly ok: true; readonly page: Page }
  | { readonly ok: false; readonly issues: readonly PageIssue[] };

export type WebResult =
  | { readonly ok: true; readonly web: Web }
  | { readonly ok: false; readonly issues: readonly PageIssue[] };
