// „Dnes v Prometeu“ (ADR-0019, bod 1): logický model kalendárnych záznamov – výročia, meniny, pamätné dni,
// pranostiky, príslovia, jazykové rady, anekdoty, citáty, otázky, obrázky a diela – a výsledok výberu dňa.
// Typy opisujú len hodnoty, ktoré prešli parseDnes() či vznikli vo vyberDna(); nikdy ich neskladaj ručne.
// Dáta žijú v D1 mimo repozitára – tu je len tvar.
// The logical model of "Today in Prometeum" records and of the day's selection. The data never live in the repository.
import type { IssueCode } from '../blocks/issues.ts';
import type { InlineContent } from '../blocks/model.ts';
import type { Language } from '../languages.ts';
import type { PageIssueCode } from '../stranky/model.ts';

/**
 * Jazyky textov „Dnes“ (primárne podznačky BCP 47). Uzavretý zoznam – rozšírenie je zmena triedy R3.
 * Languages of daily texts (primary BCP 47 subtags); a closed list.
 */
export const JAZYKY_TEXTOV = Object.freeze(['sk', 'cs', 'en', 'hu', 'pl', 'de', 'fr', 'la', 'uk', 'ru', 'rue'] as const);
export type JazykTextu = (typeof JAZYKY_TEXTOV)[number];

/** Typy záznamov. / Record types. */
export const TYPY_ZAZNAMOV = Object.freeze([
  'osoba',
  'udalost',
  'pamatny-den',
  'meniny',
  'meno',
  'svaty',
  'pranostika',
  'prislovie',
  'rada',
  'anekdota',
  'citat',
  'otazka',
  'obrazok',
  'dielo',
] as const);
export type TypZaznamu = (typeof TYPY_ZAZNAMOV)[number];

/** Stav záznamu aj textu; do výberu ide len `publikovane`. / Record and text status; only published ones are picked. */
export const STAVY = Object.freeze(['navrh', 'overene', 'publikovane', 'vyradene'] as const);
export type Stav = (typeof STAVY)[number];

/** Pôvod textu. / Origin of a text. */
export const POVODY = Object.freeze(['vlastny', 'preklad', 'volne-dielo', 'ludova'] as const);
export type Povod = (typeof POVODY)[number];

/** Metóda vzniku textu. / How a text was written. */
export const METODY = Object.freeze(['clovek', 'ai+clovek'] as const);
export type Metoda = (typeof METODY)[number];

export const PRESNOSTI = Object.freeze(['den', 'mesiac', 'rok', 'desatrocie', 'storocie'] as const);
export type Presnost = (typeof PRESNOSTI)[number];

export const KALENDARE = Object.freeze(['gregoriansky', 'juliansky'] as const);
export type Kalendar = (typeof KALENDARE)[number];

/** Vzťah k Slovensku. / Relation to Slovakia. */
export const VZTAHY_K_SLOVENSKU = Object.freeze(['slovenska', 'suvis', 'ziadna'] as const);
export type VztahKSlovensku = (typeof VZTAHY_K_SLOVENSKU)[number];

/** Druh výročia: osoba má narodenie a úmrtie, udalosť dielo či historickú udalosť. / Kind of anniversary. */
export const DRUHY_VYROCIA = Object.freeze(['narodenie', 'umrtie', 'dielo', 'historicka'] as const);
export type DruhVyrocia = (typeof DRUHY_VYROCIA)[number];

/** Kalendáre menín (schválil vlastník 9. 12.). / Name-day calendars. */
export const KALENDARE_MENIN = Object.freeze(['sk', 'cs', 'hu', 'pl'] as const);
export type KalendarMenin = (typeof KALENDARE_MENIN)[number];

/** Krajina pamätného dňa (ISO 3166-1, malými písmenami) alebo medzinárodný deň. / Country of a memorial day. */
export const KRAJINY = Object.freeze(['sk', 'cz', 'hu', 'pl', 'medzinarodny'] as const);
export type Krajina = (typeof KRAJINY)[number];

/** Druhy väzby opakovaného dňa. / Kinds of a recurring-day binding. */
export const VAZBY = Object.freeze(['den', 'svaty', 'pohyblivy', 'nty-den', 'mesiac', 'obdobie', 'rocne-obdobie'] as const);
export type DruhVazby = (typeof VAZBY)[number];
/** Väzby na jeden deň (pranostiky, krok a a b). / Bindings to a single day. */
export const DENNE_VAZBY = Object.freeze(['den', 'svaty', 'pohyblivy', 'nty-den'] as const);

export const POHYBLIVE_ZAKLADY = Object.freeze(['velka-noc', 'advent'] as const);
export const ROCNE_OBDOBIA = Object.freeze(['jar', 'leto', 'jesen', 'zima'] as const);
export type RocneObdobie = (typeof ROCNE_OBDOBIA)[number];

/** Licencie cudzích obrázkov (bod 6); NC, ND, len GFDL a „fair use“ nikdy. / Allowed image licences. */
export const LICENCIE_OBRAZKOV = Object.freeze(['CC0', 'CC-BY', 'CC-BY-SA', 'PD', 'PDM'] as const);
export type LicenciaObrazka = (typeof LICENCIE_OBRAZKOV)[number];
export const VERZIE_LICENCII = Object.freeze(['1.0', '2.0', '2.5', '3.0', '4.0'] as const);
export type VerziaLicencie = (typeof VERZIE_LICENCII)[number];
/** Základ voľného diela platný v SR. / The basis of a public-domain image under Slovak law. */
export const ZAKLADY_VOLNEHO_DIELA = Object.freeze(['autor-zomrel', 'anonymne-zverejnene', 'uradne-dielo'] as const);
export type ZakladVolnehoDiela = (typeof ZAKLADY_VOLNEHO_DIELA)[number];
/** Zbierky obrázkov na bielom zozname (ďalšia = zmena ADR). / Allowlisted image collections. */
export const ZBIERKY = Object.freeze(['commons'] as const);

export const DRUHY_PREKLADU = Object.freeze(['doslovny', 'volny'] as const);
/** Výsledok kontroly odlišnosti od chránených prekladov (bod 6). / Result of the difference check. */
export const KONTROLY_PREKLADU = Object.freeze(['bez-chraneneho', 'porovnane', 'neporovnane-nedostupne'] as const);

/** Druhy rotácie (`rozpis`); anekdota sa strieda po ISO týždňoch. / Rotated kinds; anecdotes rotate weekly. */
export const DRUHY_ROTACIE = Object.freeze(['prislovie', 'rada', 'citat', 'otazka', 'anekdota'] as const);
export type DruhRotacie = (typeof DRUHY_ROTACIE)[number];

/**
 * Limity (OWASP A10). Dĺžky v kódových jednotkách UTF-16 po NFC; pri vnútornom texte súčet znakov úsekov a adries
 * odkazov. / Limits; lengths in UTF-16 code units after NFC, for inline content the sum of its text spans and links.
 */
export const LIMITY_DNES = Object.freeze({
  /** nahlásené chyby (ďalšie sa len spočítajú do posledného kódu) / reported issues */
  chyby: 1000,
  meno: 200,
  popis: 600,
  pranostika: 300,
  prislovie: 300,
  rada: 2000,
  anekdota: 3000,
  citat: 600,
  /** zadanie, odpoveď a možnosti otázky / question texts */
  otazka: 300,
  /** názvy, prameň, dôvod vyradenia, údaj „Podľa:“ / titles, sources, reasons */
  nazov: 300,
  zdroj: 600,
  /** texty jedného poľa (jazyky) / texts per field */
  texty: 12,
  zdroje: 20,
  povolania: 20,
  kategorie: 5,
  menaDna: 10,
  autori: 10,
  vazby: 4,
  paralely: 10,
  /** odkazy v jednom vnútornom texte (adresy sa rátajú do jeho limitu) / links per inline text */
  odkazy: 5,
  /** posun pohyblivého dňa od Veľkej noci či adventu / offset of a movable day */
  posun: 70,
});

/**
 * Povolania politika (QID Wikidata), pri ktorých parseDnes() vynúti `politik: true` (bod 8, J-N7). Uzavretý zoznam –
 * rozšírenie je zmena triedy R3. / Occupations that force the politician flag; a closed list.
 */
export const POLITICKE_POVOLANIA: readonly string[] = Object.freeze(['Q82955']);

/** Účel čítania v parseDnes(): import (zápis) alebo čítanie pre tlač. / Why parseDnes() reads its input. */
export const UCELY_DNES = Object.freeze(['import', 'tlac'] as const);
export type UcelDnes = (typeof UCELY_DNES)[number];

/**
 * Stropy podľa účelu (nálezy Strážcu J-S1, J2-N1). Import podľa bodu 5: 5 000 záznamov a 8 MiB (API obmedzí telo
 * ešte pred JSON.parse). Tlač číta celé publikované D1: 10 000 záznamov a 16 MiB, kým Laboratórium nezmeria workerd
 * (v Node.js ≈ 9,6 MB haldy na 1 000 záznamov, izolát má 128 MB). Strop počtu pamäť nechráni – parseDnes() dostane
 * už zostavený vstup; chráni ju strop bajtov, ktorý tlač uplatní pri čítaní D1 ešte pred zostavením vstupu
 * a odovzdá parseDnes() ako `bajty`. Rozpis má zmluvu: do parseDnes() ide len posledné zobrazenie každého
 * (druh, jazyk, id) pred D0 a položky od D0 − 1, teda najviac 3 jazyky × záznamy + 1 000 (okno a pripnuté dni).
 * Limits per purpose: count limits do not protect memory, the byte limit applied before building the input does.
 */
export const STROPY_DNES: Readonly<Record<UcelDnes, { readonly zaznamy: number; readonly rozpis: number; readonly bajty: number }>> = Object.freeze({
  import: Object.freeze({ zaznamy: 5000, rozpis: 3 * 5000 + 1000, bajty: 8 * 1024 * 1024 }),
  tlac: Object.freeze({ zaznamy: 10_000, rozpis: 3 * 10_000 + 1000, bajty: 16 * 1024 * 1024 }),
});

/** Pravidlá výberu (bod 4). / Selection rules. */
export const PRAVIDLA_VYBERU = Object.freeze({
  /** vždy 3 výročia, 4. a 5. len so skóre ≥ 6 / always 3 anniversaries, the 4th and 5th only with score ≥ 6 */
  vyrocia: 3,
  vyrociaNajviac: 5,
  skoreNavyse: 6,
  /** najviac z jednej hlavnej kategórie, kým sú iné / per main category while others remain */
  zKategorie: 2,
  /** doplnok výročí z D ± 3 dní / fill-in window in days */
  okolie: 3,
  pranostiky: 3,
  pranostikyNajviac: 6,
  /** sezónny záznam má prednosť, ak sa toľko dní neukázal / seasonal priority after this many days */
  sezona: 30,
  /** voľné dielo: autori zomreli najneskôr v roku R − 71 / public domain after death year + 70 */
  volneDielo: 71,
  /** okno tlače: dnes + 14 dní (bod 3) / the print window: today + 14 days */
  okno: 15,
});

/**
 * Kategórie výročí – uzavretý zoznam (rozhodnutie koordinátora 11. 12. podľa návrhu 20 kategórií z dát fázy 2;
 * rozšírenie je zmena triedy R3). Prvá kategória záznamu je hlavná.
 * Anniversary categories, a closed list; the first category of a record is its main one.
 */
export const KATEGORIE = Object.freeze([
  'architektura',
  'divadlo',
  'film',
  'filozofia',
  'historia',
  'hudba',
  'jazyk',
  'kultura',
  'literatura',
  'media',
  'nabozenstvo',
  'politika',
  'priroda',
  'spolocnost',
  'sport',
  'technika',
  'veda',
  'vytvarne-umenie',
  'vzdelavanie',
  'zdravie',
] as const);
export type Kategoria = (typeof KATEGORIE)[number];

/**
 * Kategórie s bonusom 2 (bod 4, „dôraz na literatúru a umenie“): literatúra a umelecké kategórie zoznamu.
 * Categories with a bonus of 2: literature and the arts.
 */
export const KATEGORIE_S_BONUSOM: readonly Kategoria[] = Object.freeze(['literatura', 'architektura', 'divadlo', 'film', 'hudba', 'vytvarne-umenie'] as const);

/** Mesiac a deň (gregoriánsky). / A month and a day. */
export interface MesiacDen {
  readonly mesiac: number;
  readonly den: number;
}

/**
 * Dátum udalosti: bez roku 0 (−1 = 1 pred Kr.), deň platný vo svojom kalendári. Mesiac a deň len podľa presnosti.
 * An event date: no year zero, the day valid in its own calendar; month and day only as precise as stated.
 */
export interface DatumUdalosti {
  readonly rok: number;
  readonly mesiac?: number;
  readonly den?: number;
  readonly presnost: Presnost;
  readonly kalendar: Kalendar;
  readonly neisty?: boolean;
  readonly alternativa?: DatumUdalosti;
}

/** Údaje prekladu (bod 6) – tlač preklad bez nich odmietne. / Translation data. */
export interface PrekladInfo {
  /** jazyk originálu / source language */
  readonly z: JazykTextu;
  readonly prekladatel: 'redakcia' | { readonly meno: string };
  readonly druh: (typeof DRUHY_PREKLADU)[number];
  /** preklad cez sprostredkujúci jazyk – ten musí byť voľný (`dielo`) / relay translation, must be free */
  readonly sprostredkujuci?: { readonly jazyk: JazykTextu; readonly dielo: string };
  readonly skratene: boolean;
  readonly kontrola: {
    readonly vysledok: (typeof KONTROLY_PREKLADU)[number];
    readonly datum: string;
    /** s čím sa porovnalo (len pri `porovnane`) / what it was compared with */
    readonly s?: string;
  };
}

/**
 * Text záznamu: jazyk, stav, pôvod a metóda. Voľné dielo a ľudová slovesnosť odkazujú na `dielo` (zápis vo voľnom
 * diele), preklad nesie `preklad`. `T` je reťazec, alebo vnútorný text ADR-0011 (popisy, rady, anekdoty).
 * A text with language, status, origin and method; free works refer to `dielo`, translations carry `preklad`.
 */
export interface TextZaznamu<T = string> {
  readonly jazyk: JazykTextu;
  readonly text: T;
  readonly stav: Stav;
  readonly povod: Povod;
  readonly metoda: Metoda;
  readonly dielo?: string;
  readonly preklad?: PrekladInfo;
}
export type DlhyText = TextZaznamu<InlineContent>;

/** Meno osoby v jazyku (vlastné meno, nie voľný text). / A person's name in a language. */
export interface MenoOsoby {
  readonly jazyk: JazykTextu;
  readonly text: string;
}

/**
 * Väzba opakovaného dňa. `den` vo svojom kalendári, `svaty` podľa tradície národa (jazyk originálu),
 * `pohyblivy` od Veľkej noci či adventu ± 70 dní, `nty-den` (poradie −1 = posledný; deň 1 = pondelok … 7 = nedeľa),
 * `obdobie` aj cez Nový rok, ročné obdobie meteorologicky (jar = marec – máj …).
 * A recurring-day binding.
 */
export type Vazba =
  | { readonly typ: 'den'; readonly mesiac: number; readonly den: number; readonly kalendar: Kalendar }
  | { readonly typ: 'svaty'; readonly svaty: string }
  | { readonly typ: 'pohyblivy'; readonly od: (typeof POHYBLIVE_ZAKLADY)[number]; readonly posun: number }
  | { readonly typ: 'nty-den'; readonly mesiac: number; readonly poradie: number; readonly denTyzdna: number }
  | { readonly typ: 'mesiac'; readonly mesiac: number }
  | { readonly typ: 'obdobie'; readonly od: MesiacDen; readonly do: MesiacDen }
  | { readonly typ: 'rocne-obdobie'; readonly obdobie: RocneObdobie };

/** Spoločné polia každého záznamu. / Fields shared by every record. */
export interface ZakladZaznamu {
  /** trvalé id (ASCII, generuje server) / permanent ASCII id */
  readonly id: string;
  readonly qid?: string;
  readonly stav: Stav;
  /** dôvod vyradenia – len a vždy pri `vyradene` / reason, exactly when retired */
  readonly dovod?: string;
  /** zdroje (dielo a strana, adresa…) – len v D1 / sources, kept in D1 only */
  readonly zdroje?: readonly string[];
}

/** Výročie osoby: dátum a deň výročia (len pri presnosti `den`). / A person's dated event. */
export interface UdalostOsoby {
  readonly datum: DatumUdalosti;
  readonly denVyrocia?: MesiacDen;
}

interface ZakladVyrocia extends ZakladZaznamu {
  /** povolania (QID Wikidata) / occupations as QIDs */
  readonly povolania?: readonly string[];
  /** kategórie z uzavretého zoznamu KATEGORIE; prvá je hlavná / categories, the first one is the main one */
  readonly kategorie: readonly Kategoria[];
  readonly slovensko: VztahKSlovensku;
  readonly vaha: 1 | 2 | 3;
  readonly popis?: readonly DlhyText[];
  /** id záznamu `obrazok` / id of an image record */
  readonly obrazok?: string;
}

export interface Osoba extends ZakladVyrocia {
  readonly typ: 'osoba';
  readonly mena: readonly MenoOsoby[];
  readonly narodenie?: UdalostOsoby;
  readonly umrtie?: UdalostOsoby;
  /** politik podľa povolania či funkcie (určí import) / a politician, as decided by the import */
  readonly politik: boolean;
  /** žijúci politik ide do výberu len so schválením vlastníka / living politicians need the owner's approval */
  readonly schvalenie?: 'vlastnik';
}

export interface Udalost extends ZakladVyrocia {
  readonly typ: 'udalost';
  readonly druh: 'dielo' | 'historicka';
  readonly nazov: readonly TextZaznamu[];
  readonly datum: DatumUdalosti;
  readonly denVyrocia?: MesiacDen;
}

export interface PamatnyDen extends ZakladZaznamu {
  readonly typ: 'pamatny-den';
  readonly krajina: Krajina;
  /**
   * Váha dňa, bez poľa 1: 3 = štátny sviatok a deň pracovného pokoja, 2 = pamätný deň podľa zákona, 1 = ostatné.
   * Weight, 1 when missing: 3 = public holiday, 2 = memorial day by law, 1 = any other day.
   */
  readonly vaha?: 1 | 2 | 3;
  readonly vazba: Vazba;
  readonly nazov: readonly TextZaznamu[];
}

/** Platnosť kalendára menín (vrátane okrajov). / Validity of a name-day entry, inclusive. */
export interface Platnost {
  readonly od?: string;
  readonly do?: string;
}

export interface Meniny extends ZakladZaznamu {
  readonly typ: 'meniny';
  readonly kalendar: KalendarMenin;
  readonly mesiac: number;
  readonly den: number;
  /** mená v poradí; prázdne = deň bez mena / names in order; empty = a day without a name */
  readonly mena: readonly string[];
  /** názov sviatku pre deň bez mena / holiday name for a day without a name */
  readonly sviatok?: readonly TextZaznamu[];
  readonly platnost?: Platnost;
  /** overený zdroj kalendára / the verified source of the calendar */
  readonly zdroj: string;
}

/** Meno a jeho pôvod (vlastný text, nikdy „povaha“). / A name and its origin. */
export interface Meno extends ZakladZaznamu {
  readonly typ: 'meno';
  readonly meno: string;
  readonly povod?: readonly DlhyText[];
}

/** Deň svätého podľa tradície (jazyk národa) alebo všeobecný. / A saint's day by tradition. */
export interface DenSvateho extends MesiacDen {
  readonly tradicia: JazykTextu | 'vseobecna';
}

export interface Svaty extends ZakladZaznamu {
  readonly typ: 'svaty';
  readonly meno: readonly TextZaznamu[];
  readonly dni: readonly DenSvateho[];
}

export interface Pranostika extends ZakladZaznamu {
  readonly typ: 'pranostika';
  /** originál – jazyk originálu je národ pranostiky / the original; its language is the nation */
  readonly original: TextZaznamu;
  readonly preklady?: readonly TextZaznamu[];
  readonly vazby: readonly Vazba[];
  readonly paralely?: readonly string[];
}

export interface Prislovie extends ZakladZaznamu {
  readonly typ: 'prislovie';
  readonly original: TextZaznamu;
  readonly preklady?: readonly TextZaznamu[];
  /** sezóna (väzby) / season */
  readonly sezona?: readonly Vazba[];
  readonly paralely?: readonly string[];
}

export interface Rada extends ZakladZaznamu {
  readonly typ: 'rada';
  /** správne a nesprávne tvary (slovenčina) / correct and wrong forms */
  readonly tvary: { readonly spravne: readonly string[]; readonly nespravne: readonly string[] };
  readonly vysvetlenie: readonly DlhyText[];
  readonly sezona?: readonly Vazba[];
}

export interface Anekdota extends ZakladZaznamu {
  readonly typ: 'anekdota';
  readonly texty: readonly DlhyText[];
  /** presný bibliografický údaj prerozprávaného prameňa so stranou / the retold source with page */
  readonly podla?: string;
  readonly sezona?: readonly Vazba[];
}

export interface Citat extends ZakladZaznamu {
  readonly typ: 'citat';
  /** originál – len voľné dielo alebo ľudová slovesnosť / the original: free work or folklore only */
  readonly original: TextZaznamu;
  readonly preklady?: readonly TextZaznamu[];
  readonly autor: { readonly meno: string; readonly qid?: string };
  /** overený prameň: vydanie a strana alebo spoľahlivé digitálne vydanie / the verified source */
  readonly pramen: string;
  readonly rok?: number;
  readonly sezona?: readonly Vazba[];
}

/** Otázka v jednom jazyku. / A question in one language. */
export interface ZnenieOtazky {
  readonly jazyk: JazykTextu;
  readonly stav: Stav;
  readonly povod: 'vlastny' | 'preklad';
  readonly metoda: Metoda;
  readonly zadanie: string;
  readonly odpoved: string;
  /** 2 – 3 nesprávne možnosti / two or three wrong options */
  readonly nespravne?: readonly string[];
  readonly vysvetlenie?: InlineContent;
}

export interface Otazka extends ZakladZaznamu {
  readonly typ: 'otazka';
  readonly znenia: readonly ZnenieOtazky[];
  /** id záznamu „Dnes“, z ktorého otázka vznikla / the record the question is about */
  readonly vazba?: string;
  readonly sezona?: readonly Vazba[];
}

/** Licencia obrázka s verziou, portom a základom (PD, PDM). / An image licence. */
export interface LicenciaObrazkaInfo {
  readonly kod: LicenciaObrazka;
  readonly verzia?: VerziaLicencie;
  /** port licencie (napr. `cz`, len 2.0 – 3.0 z tabuľky licencie.ts) / jurisdiction port from the core table */
  readonly port?: string;
  readonly zaklad?: { readonly druh: ZakladVolnehoDiela; readonly rok?: number };
}

export interface Obrazok extends ZakladZaznamu {
  readonly typ: 'obrazok';
  /** id súboru v súkromnom úložisku „Dnes“ / file id in the private store */
  readonly subor: string;
  readonly sirka: number;
  readonly vyska: number;
  /** vlastný alternatívny text (nie popis z Commons) / own alt text */
  readonly alt: readonly TextZaznamu[];
  readonly autor: string;
  readonly licencia: LicenciaObrazkaInfo;
  readonly zbierka: (typeof ZBIERKY)[number];
  /** id súboru v zbierke a jeho SHA-1 podľa API zbierky / file id in the collection and its SHA-1 */
  readonly idSuboru: string;
  readonly sha1: string;
  /** text uvedenia zo zbierky (má prednosť) / attribution text from the collection */
  readonly uvedenie?: string;
  /** názov diela (povinný pri licenciách 2.0 – 3.0) / title of the work */
  readonly nazovDiela?: string;
  /** orezané či inak upravené / cropped or modified */
  readonly upravene?: boolean;
}

/** Autor či prekladateľ diela s rokom úmrtia (`null` = žije alebo neznámy). / An author and the death year. */
export interface AutorDiela {
  readonly meno: string;
  readonly rokUmrtia: number | null;
}

export interface Dielo extends ZakladZaznamu {
  readonly typ: 'dielo';
  readonly nazov: string;
  readonly pramen: string;
  readonly autori: readonly AutorDiela[];
  readonly prekladatel?: AutorDiela;
  /** rok vydania – pri anonymnom diele rozhoduje o voľnosti / year of publication */
  readonly rokVydania?: number;
}

export type Zaznam =
  | Osoba
  | Udalost
  | PamatnyDen
  | Meniny
  | Meno
  | Svaty
  | Pranostika
  | Prislovie
  | Rada
  | Anekdota
  | Citat
  | Otazka
  | Obrazok
  | Dielo;

/**
 * Položka rozpisu rotácie (jeden pre platformu): druh, jazyk, deň `YYYY-MM-DD` (anekdota: ISO týždeň `YYYY-Www`)
 * a záznam. Rozpis nesie len zmrazené a pripnuté dni – budúce nezmrazené sa pri tlači prepočítajú.
 * Na tlač sa číta len posledné zobrazenie každého (druh, jazyk, id) pred D0 a položky od D0 − 1 (STROPY_DNES).
 * A schedule entry: kind, language, day or ISO week and the record; only frozen and pinned days are stored.
 */
export interface PolozkaRozpisu {
  readonly druh: DruhRotacie;
  readonly jazyk: Language;
  readonly kluc: string;
  readonly id: string;
  readonly pripnute: boolean;
}

/** Overené dáta „Dnes“ (záznamy zoradené podľa id). / Parsed daily data, records sorted by id. */
export interface DnesData {
  readonly zaznamy: readonly Zaznam[];
  readonly rozpis: readonly PolozkaRozpisu[];
}

/** Kódy chýb „Dnes“ navyše ku kódom stránky. Kód sa nikdy nepremenúva. / Daily issue codes; never renamed. */
export const DAILY_ISSUE_CODES = Object.freeze([
  'daily.tooManyRecords',
  'daily.typeUnknown',
  'daily.idInvalid',
  'daily.idDuplicate',
  'daily.referenceInvalid',
  'daily.qidInvalid',
  'daily.reasonMissing',
  'daily.reasonNotAllowed',
  'daily.textLanguageInvalid',
  'daily.textLanguageDuplicate',
  'daily.nameDayEmpty',
  'daily.validityInvalid',
  'daily.politicianNotApproved',
  'daily.politicianUndeclared',
  'daily.hashInvalid',
  'daily.scriptNotAllowed',
  'daily.tooManyLinks',
  'date.yearZero',
  'date.yearRange',
  'date.invalid',
  'date.precisionMismatch',
  'date.anniversaryMissing',
  'date.anniversaryNotAllowed',
  'binding.invalid',
  'binding.offsetRange',
  'license.notAllowed',
  'license.versionInvalid',
  'license.basisMissing',
  'license.basisNotAllowed',
  'license.titleMissing',
  'license.workMissing',
  'license.sourceMissing',
  'translation.infoMissing',
  'translation.infoNotAllowed',
  'translation.sameLanguage',
  'translation.languageMismatch',
  'translation.comparisonMissing',
  'schedule.tooManyEntries',
  'schedule.keyInvalid',
  'schedule.duplicate',
] as const);
export type DailyIssueCode = (typeof DAILY_ISSUE_CODES)[number];

/** Chyba vstupu „Dnes“: JSON Pointer (RFC 6901) a kód. / A daily input issue. */
export interface DnesIssue {
  readonly path: string;
  readonly code: IssueCode | PageIssueCode | DailyIssueCode;
}

/**
 * Výsledok parseDnes(): neplatné záznamy sa vynechajú a nahlásia, ostatné prejdú (tlač sa nezastaví). Pri zápise
 * jedného záznamu je každá chyba odmietnutím. `ok: false` len pri nečitateľnom koreni.
 * Invalid records are skipped and reported; `ok: false` only for an unreadable root.
 */
export type DnesResult =
  | { readonly ok: true; readonly data: DnesData; readonly issues: readonly DnesIssue[] }
  | { readonly ok: false; readonly issues: readonly DnesIssue[] };

// --- Výsledok výberu dňa / The day's selection ---

/**
 * Nahlásenie výberu: záznam vynechaný pre daný deň, konflikt menín, neplatný zápis rozpisu, alebo publikovaný záznam
 * s odkazom na chýbajúci či nepublikovaný záznam (`odkaz.chyba`, každý deň, kým sa neopraví).
 * A selection notice: a record left out for the day, a conflict, an invalid schedule entry or a broken reference.
 */
export const NAHLASENIA_VYBERU = Object.freeze([
  'vyrocie.rokNeskor',
  'meniny.konflikt',
  'odkaz.chyba',
  'rozpis.neplatny',
] as const);
export type KodNahlasenia = (typeof NAHLASENIA_VYBERU)[number];

export interface Nahlasenie {
  readonly id: string;
  readonly kod: KodNahlasenia;
}

// Výstup výberu nesie len polia, ktoré renderer potrebuje – nikdy `zdroje` („len v D1“), texty iných jazykov,
// návrhy, `politik` ani `schvalenie` (nález Strážcu J-N2). / The output carries only what the renderer needs.

/** Voľné dielo pre uvedenie pod textom. / A free work, for the attribution under a text. */
export interface DieloDna {
  readonly id: string;
  readonly nazov: string;
  readonly pramen: string;
  readonly autori: readonly AutorDiela[];
  readonly prekladatel?: AutorDiela;
  readonly rokVydania?: number;
}

/**
 * Údaje prekladu pre formulku pod textom (bod 6): bez interného záznamu kontroly odlišnosti, sprostredkujúci preklad
 * s údajmi diela na uvedenie (J2-N2). / Translation data for the credit line, without the internal comparison record.
 */
export interface PrekladDna {
  readonly z: JazykTextu;
  readonly prekladatel: PrekladInfo['prekladatel'];
  readonly druh: PrekladInfo['druh'];
  readonly skratene: boolean;
  readonly sprostredkujuci?: { readonly jazyk: JazykTextu; readonly dielo: DieloDna };
}

/** Text vybraný pre jazyk stránky. / A text picked for the page language. */
export interface VybranyText<T = string> {
  readonly jazyk: JazykTextu;
  readonly text: T;
  readonly povod: Povod;
  readonly preklad?: PrekladDna;
  /** zápis vo voľnom diele / the free work the text comes from */
  readonly dielo?: DieloDna;
}

export interface VyrocieDna {
  readonly id: string;
  readonly qid?: string;
  readonly typ: 'osoba' | 'udalost';
  readonly druh: DruhVyrocia;
  /** dátum udalosti tohto výročia s presnosťou a kalendárom / the date of the event */
  readonly datumUdalosti: DatumUdalosti;
  /** osoba: dátumy narodenia a úmrtia pre roky v riadku osoby / a person's birth and death dates */
  readonly narodenie?: DatumUdalosti;
  readonly umrtie?: DatumUdalosti;
  /** povolania (QID) / occupations */
  readonly povolania?: readonly string[];
  readonly kategorie: readonly Kategoria[];
  /** koľké výročie / which anniversary */
  readonly n: number;
  readonly skore: number;
  /** násobok 10 či 25 / a multiple of 10 or 25 */
  readonly zvyraznene: boolean;
  /** deň výročia v roku R (doplnok z D ± 3 má iný) / the day shown */
  readonly datum: string;
  /** posun od D v dňoch (0 = dnes) / offset from D in days */
  readonly posun: number;
  /** meno osoby v jazyku stránky (osoba bez neho do výberu nejde) / the person's name in the page language */
  readonly meno?: string;
  readonly nazov?: VybranyText;
  readonly popis?: VybranyText<InlineContent>;
  /** obrázok s licenciou platnou v roku R a alt v jazyku stránky / an image valid in year R with alt text */
  readonly obrazok?: ObrazokDna;
}

/** Obrázok: súbor s rozmermi, alt v jazyku stránky a polia uvedenia (bod 6). / An image with its attribution. */
export interface ObrazokDna {
  readonly id: string;
  readonly subor: string;
  readonly sirka: number;
  readonly vyska: number;
  readonly alt: VybranyText;
  readonly autor: string;
  readonly licencia: LicenciaObrazkaInfo;
  readonly zbierka: Obrazok['zbierka'];
  readonly idSuboru: string;
  readonly uvedenie?: string;
  readonly nazovDiela?: string;
  readonly upravene?: boolean;
}

export interface MeninyDna {
  readonly kalendar: KalendarMenin;
  readonly mena: readonly string[];
  /** názov sviatku pre deň bez mena / the holiday of a day without a name */
  readonly sviatok?: VybranyText;
}

export interface PamatnyDenDna {
  readonly id: string;
  readonly krajina: Krajina;
  readonly nazov: VybranyText;
}

export interface PranostikaDna {
  readonly id: string;
  readonly original: VybranyText;
  /** preklad do jazyka stránky (ak originál nie je v ňom) / translation into the page language */
  readonly preklad?: VybranyText;
  /** `den` = väzba na D, `blizka` = najbližšia minulá či budúca, `obdobie` = obdobie, mesiac, ročné obdobie */
  readonly druh: 'den' | 'blizka' | 'obdobie';
  readonly datum: string;
  readonly posun: number;
}

export interface PrislovieDna {
  readonly id: string;
  readonly original: VybranyText;
  readonly preklad?: VybranyText;
}

export interface RadaDna {
  readonly id: string;
  readonly tvary: Rada['tvary'];
  readonly vysvetlenie: VybranyText<InlineContent>;
}

export interface CitatDna {
  readonly id: string;
  readonly autor: Citat['autor'];
  readonly pramen: string;
  readonly rok?: number;
  readonly original: VybranyText;
  readonly preklad?: VybranyText;
}

export interface OtazkaDna {
  readonly id: string;
  readonly znenie: ZnenieOtazky;
  readonly vazba?: string;
}

export interface AnekdotaDna {
  readonly id: string;
  /** ISO týždeň `YYYY-Www` / ISO week */
  readonly tyzden: string;
  readonly text: VybranyText<InlineContent>;
  readonly podla?: string;
}

/** Denné údaje pre deň D a jazyk – len z vyberDna(). / The day's data for one language, only from vyberDna(). */
export interface DenneUdaje {
  readonly datum: string;
  readonly jazyk: Language;
  readonly vyrocia: readonly VyrocieDna[];
  readonly meniny: MeninyDna | null;
  readonly pamatneDni: readonly PamatnyDenDna[];
  readonly pranostiky: readonly PranostikaDna[];
  readonly prislovie: PrislovieDna | null;
  readonly rada: RadaDna | null;
  readonly citat: CitatDna | null;
  readonly otazka: OtazkaDna | null;
  readonly anekdota: AnekdotaDna | null;
  readonly nahlasenia: readonly Nahlasenie[];
}
