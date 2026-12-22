// vyberDna() – deterministický výber „Dnes v Prometeu“ pre deň D (rok R) a jazyk (ADR-0019, bod 4): výročia,
// meniny a pamätné dni, pranostiky, príslovie, jazyková rada, citát a otázka dňa, anekdota týždňa. Rovnaký vstup
// = rovnaký výstup bez ohľadu na poradie vstupu (parseDnes() zoraďuje podľa id), zhody rozhodne fnv1a(id + D).
// Do výberu ide len publikované a len texty s pôvodom a licenciou platnou v roku R (bod 6) – nikdy zmes jazykov.
// Deterministic selection of the day's items for one language; only published records with licences valid in year R.
import { record } from '../blocks/model.ts';
import { isLanguage } from '../languages.ts';
import type { Language } from '../languages.ts';
import { ROKY_DNA, advent, citajDen, fnv1a, iso, isoTyzden, jdn, jePrestupny, ntyDen, pondelokTyzdna, pravidloDnaVyrocia, velkaNoc, zJdn } from './kalendar.ts';
import type { Den } from './kalendar.ts';
import { DENNE_VAZBY, KATEGORIE_S_BONUSOM, PRAVIDLA_VYBERU } from './model.ts';
import type {
  AnekdotaDna,
  CitatDna,
  DatumUdalosti,
  Dielo,
  DnesData,
  DruhRotacie,
  DruhVyrocia,
  DenneUdaje,
  JazykTextu,
  KalendarMenin,
  Krajina,
  MesiacDen,
  MeninyDna,
  Nahlasenie,
  Obrazok,
  ObrazokDna,
  Osoba,
  OtazkaDna,
  PamatnyDenDna,
  PolozkaRozpisu,
  Pranostika,
  PranostikaDna,
  Prislovie,
  PrislovieDna,
  RadaDna,
  TextZaznamu,
  Udalost,
  Vazba,
  VybranyText,
  VyrocieDna,
  Zaznam,
} from './model.ts';
import { jeDnesData } from './parse.ts';

// Prijať do kontextu renderera sa smú len denné údaje z vyberDna() (bod 5). / Only vyberDna() output is accepted.
const VYBRANE = new WeakSet<DenneUdaje>();

/**
 * Vznikli denné údaje vo vyberDna() pre tento deň a jazyk? Pre `checkContext` (renderer, ďalší krok).
 * Were the daily data created by vyberDna() for this day and language?
 */
export function jeDenneUdaje(value: unknown, datum: string, jazyk: Language): value is DenneUdaje {
  if (typeof value !== 'object' || value === null || !VYBRANE.has(value as DenneUdaje)) return false;
  const udaje = value as DenneUdaje;
  return udaje.datum === datum && udaje.jazyk === jazyk;
}

/** Kalendár menín jazyka (sk a en → sk, cs → cs). / The name-day calendar of a page language. */
export const KALENDAR_JAZYKA: Readonly<Record<Language, KalendarMenin>> = Object.freeze({ sk: 'sk', cs: 'cs', en: 'sk' });
/** Krajina pamätných dní jazyka. / The country of memorial days for a page language. */
export const KRAJINA_JAZYKA: Readonly<Record<Language, Krajina>> = Object.freeze({ sk: 'sk', cs: 'cz', en: 'sk' });
/** Národ jazyka stránky pre pranostiky (jazyk originálu). / The nation of a page language for weather lore. */
export const NAROD_JAZYKA: Readonly<Record<Language, JazykTextu>> = Object.freeze({ sk: 'sk', cs: 'cs', en: 'sk' });

/** Porovnanie zhody: fnv1a(id + D), potom id (kolízia hashu). / Tie-breaking order. */
const poradie = (id: string, d: string): number => fnv1a(id + d);
function porovnajId(a: string, b: string, d: string): number {
  return poradie(a, d) - poradie(b, d) || (a < b ? -1 : a > b ? 1 : 0);
}

// --- Index dát (raz pre každé DnesData) / A per-data index ---

interface Index {
  readonly podlaId: ReadonlyMap<string, Zaznam>;
  readonly typy: ReadonlyMap<Zaznam['typ'], readonly Zaznam[]>;
  readonly rozpis: ReadonlyMap<string, PolozkaRozpisu>;
  /** druh + jazyk → id → kľúče rozpisu (zoradené) / shown keys per kind, language and id */
  readonly historia: ReadonlyMap<string, ReadonlyMap<string, readonly string[]>>;
  /**
   * Hlásenia `odkaz.chyba` publikovaných záznamov s odkazom na chýbajúci, nepublikovaný či iný typ záznamu (podľa id).
   * Vznikajú raz pre dáta; každý deň ich len skopíruje – jedno vyradené dielo inak zaplní pamäť tlače (J2-S1).
   * Broken-reference notices, created once per data and shared by every day and language.
   */
  readonly chybneOdkazy: readonly Nahlasenie[];
}

interface Odkaz {
  readonly id: string;
  /** očakávaný typ; bez typu = ktorýkoľvek publikovaný záznam / the expected type, or any */
  readonly typ?: Zaznam['typ'];
}

/**
 * Odkazy záznamu na iné záznamy: obrázok, voľné dielo publikovaného textu a jeho sprostredkujúceho prekladu,
 * svätý vo väzbe, väzba otázky. / The references of a record to other records.
 */
function odkazyZaznamu(z: Zaznam): Odkaz[] {
  const odkazy: Odkaz[] = [];
  const texty = (...zoznamy: (readonly TextZaznamu<unknown>[] | TextZaznamu<unknown> | undefined)[]): void => {
    for (const zoznam of zoznamy) {
      for (const t of zoznam === undefined ? [] : Array.isArray(zoznam) ? zoznam : [zoznam as TextZaznamu<unknown>]) {
        if (t.stav !== 'publikovane') continue;
        if (t.dielo !== undefined) odkazy.push({ id: t.dielo, typ: 'dielo' });
        if (t.preklad?.sprostredkujuci !== undefined) odkazy.push({ id: t.preklad.sprostredkujuci.dielo, typ: 'dielo' });
      }
    }
  };
  const vazby = (zoznam: readonly Vazba[] | undefined): void => {
    for (const v of zoznam ?? []) if (v.typ === 'svaty') odkazy.push({ id: v.svaty, typ: 'svaty' });
  };
  switch (z.typ) {
    case 'osoba':
    case 'udalost':
      if (z.obrazok !== undefined) odkazy.push({ id: z.obrazok, typ: 'obrazok' });
      texty(z.popis, z.typ === 'udalost' ? z.nazov : undefined);
      break;
    case 'pamatny-den':
      texty(z.nazov);
      vazby([z.vazba]);
      break;
    case 'meniny':
      texty(z.sviatok);
      break;
    case 'meno':
      texty(z.povod);
      break;
    case 'svaty':
      texty(z.meno);
      break;
    case 'pranostika':
      texty(z.original, z.preklady);
      vazby(z.vazby);
      break;
    case 'prislovie':
    case 'citat':
      texty(z.original, z.preklady);
      vazby(z.sezona);
      break;
    case 'rada':
      texty(z.vysvetlenie);
      vazby(z.sezona);
      break;
    case 'anekdota':
      texty(z.texty);
      vazby(z.sezona);
      break;
    case 'otazka':
      if (z.vazba !== undefined) odkazy.push({ id: z.vazba });
      vazby(z.sezona);
      break;
    case 'obrazok':
      texty(z.alt);
      break;
    default:
      break;
  }
  return odkazy;
}

/** Ukazuje odkaz na publikovaný záznam očakávaného typu? / Does a reference point to a published record? */
function platnyOdkaz(podlaId: ReadonlyMap<string, Zaznam>, odkaz: Odkaz): boolean {
  const ciel = podlaId.get(odkaz.id);
  return ciel !== undefined && ciel.stav === 'publikovane' && (odkaz.typ === undefined || ciel.typ === odkaz.typ);
}

const INDEXY = new WeakMap<DnesData, Index>();

function index(data: DnesData): Index {
  const hotovy = INDEXY.get(data);
  if (hotovy) return hotovy;
  const podlaId = new Map<string, Zaznam>();
  const typy = new Map<Zaznam['typ'], Zaznam[]>();
  for (const z of data.zaznamy) {
    podlaId.set(z.id, z);
    if (z.stav !== 'publikovane') continue;
    const zoznam = typy.get(z.typ) ?? [];
    zoznam.push(z);
    typy.set(z.typ, zoznam);
  }
  const rozpis = new Map<string, PolozkaRozpisu>();
  const historia = new Map<string, Map<string, string[]>>();
  for (const p of data.rozpis) {
    rozpis.set(`${p.druh} ${p.jazyk} ${p.kluc}`, p);
    const skupina = historia.get(`${p.druh} ${p.jazyk}`) ?? new Map<string, string[]>();
    // push, nie kópia poľa – história jedného id rastie lineárne (J-I2). / Linear, not a copy per entry.
    const kluce = skupina.get(p.id) ?? [];
    kluce.push(p.kluc);
    skupina.set(p.id, kluce);
    historia.set(`${p.druh} ${p.jazyk}`, skupina);
  }
  // Pokazené odkazy sa nahlásia (bod 5: „vynechá a nahlási“), J-N1. / Broken references are reported.
  const chybneOdkazy: Nahlasenie[] = [];
  for (const z of data.zaznamy) {
    if (z.stav === 'publikovane' && !odkazyZaznamu(z).every((o) => platnyOdkaz(podlaId, o))) chybneOdkazy.push(record({ id: z.id, kod: 'odkaz.chyba' as const }));
  }
  const vysledok: Index = { podlaId, typy, rozpis, historia, chybneOdkazy: Object.freeze(chybneOdkazy) };
  INDEXY.set(data, vysledok);
  return vysledok;
}

function zoznam<T extends Zaznam>(ix: Index, typ: T['typ']): readonly T[] {
  return (ix.typy.get(typ) ?? []) as readonly T[];
}

/** Publikovaný záznam daného typu podľa id. / A published record of a type by id. */
function najdi<T extends Zaznam>(ix: Index, id: string, typ: T['typ']): T | undefined {
  const z = ix.podlaId.get(id);
  return z !== undefined && z.typ === typ && z.stav === 'publikovane' ? (z as T) : undefined;
}

// --- Licencie a texty (bod 6, 8) / Licences and texts ---

/** Len vymenované a definované polia, zmrazené bez prototypu (J-N2). / Only the listed, defined fields. */
function polia<T extends object, K extends keyof T>(zdroj: T, kluce: readonly K[]): Pick<T, K> {
  const vysledok: Partial<Pick<T, K>> = {};
  for (const kluc of kluce) if (zdroj[kluc] !== undefined) vysledok[kluc] = zdroj[kluc];
  return record(vysledok) as Pick<T, K>;
}

const POLIA_DIELA = ['id', 'nazov', 'pramen', 'autori', 'prekladatel', 'rokVydania'] as const;
const POLIA_OBRAZKA = ['id', 'subor', 'sirka', 'vyska', 'autor', 'licencia', 'zbierka', 'idSuboru', 'uvedenie', 'nazovDiela', 'upravene'] as const;

/** Voľné dielo v roku R: autori aj prekladateľ zomreli najneskôr v roku R − 71, anonymné vydané najneskôr vtedy. */
function jeVolne(dielo: Dielo, rok: number): boolean {
  const hranica = rok - PRAVIDLA_VYBERU.volneDielo;
  const zomrel = (rokUmrtia: number | null): boolean => rokUmrtia !== null && rokUmrtia <= hranica;
  if (dielo.prekladatel !== undefined && !zomrel(dielo.prekladatel.rokUmrtia)) return false;
  if (dielo.autori.length === 0) return dielo.rokVydania !== undefined && dielo.rokVydania <= hranica;
  return dielo.autori.every((autor) => zomrel(autor.rokUmrtia));
}

function volneDielo(ix: Index, id: string | undefined, rok: number): Dielo | undefined {
  const dielo = id === undefined ? undefined : najdi<Dielo>(ix, id, 'dielo');
  return dielo !== undefined && jeVolne(dielo, rok) ? dielo : undefined;
}

/**
 * Publikovaný text s pôvodom platným v roku R: vlastný, preklad (sprostredkujúci len voľný), voľné dielo či ľudová
 * slovesnosť zo zápisu vo voľnom diele. / A published text whose origin holds in year R.
 */
function pouzitelny<T>(ix: Index, text: TextZaznamu<T> | undefined, rok: number): VybranyText<T> | undefined {
  if (text === undefined || text.stav !== 'publikovane') return undefined;
  let dielo: Dielo | undefined;
  if (text.povod === 'volne-dielo' || text.povod === 'ludova') {
    dielo = volneDielo(ix, text.dielo, rok);
    if (dielo === undefined) return undefined;
  }
  const sprostredkujuci = text.preklad?.sprostredkujuci;
  const dieloSprostredkujuceho = sprostredkujuci === undefined ? undefined : volneDielo(ix, sprostredkujuci.dielo, rok);
  if (sprostredkujuci !== undefined && dieloSprostredkujuceho === undefined) return undefined;
  // Preklad bez záznamu kontroly, sprostredkujúci s dielom na uvedenie (J2-N2). / No comparison record.
  const preklad =
    text.preklad === undefined
      ? undefined
      : record({
          ...polia(text.preklad, ['z', 'prekladatel', 'druh', 'skratene']),
          ...(sprostredkujuci === undefined || dieloSprostredkujuceho === undefined
            ? {}
            : { sprostredkujuci: record({ jazyk: sprostredkujuci.jazyk, dielo: polia(dieloSprostredkujuceho, POLIA_DIELA) }) }),
        });
  return record({
    jazyk: text.jazyk,
    text: text.text,
    povod: text.povod,
    ...(preklad === undefined ? {} : { preklad }),
    ...(dielo === undefined ? {} : { dielo: polia(dielo, POLIA_DIELA) }),
  }) as VybranyText<T>;
}

function vJazyku<T>(ix: Index, texty: readonly TextZaznamu<T>[] | undefined, jazyk: Language, rok: number): VybranyText<T> | undefined {
  return pouzitelny(ix, texty?.find((text) => text.jazyk === jazyk), rok);
}

/** Originál a (ak nie je v jazyku stránky) preklad do neho. / The original and, if needed, its translation. */
function originalAPreklad(
  ix: Index,
  z: { readonly original: TextZaznamu; readonly preklady?: readonly TextZaznamu[] },
  jazyk: Language,
  rok: number,
): { readonly original: VybranyText; readonly preklad?: VybranyText } | undefined {
  const original = pouzitelny(ix, z.original, rok);
  if (original === undefined) return undefined;
  if (original.jazyk === jazyk) return { original };
  const preklad = vJazyku(ix, z.preklady, jazyk, rok);
  return preklad === undefined ? undefined : { original, preklad };
}

/** Obrázok s licenciou platnou v roku R (PD a PDM podľa základu) a s alt v jazyku stránky. / A usable image. */
function obrazok(ix: Index, id: string | undefined, jazyk: Language, rok: number): ObrazokDna | undefined {
  const o = id === undefined ? undefined : najdi<Obrazok>(ix, id, 'obrazok');
  if (o === undefined) return undefined;
  const zaklad = o.licencia.zaklad;
  if (zaklad !== undefined && zaklad.druh !== 'uradne-dielo' && (zaklad.rok ?? rok) > rok - PRAVIDLA_VYBERU.volneDielo) return undefined;
  const alt = vJazyku(ix, o.alt, jazyk, rok);
  return alt === undefined ? undefined : record({ ...polia(o, POLIA_OBRAZKA), alt });
}

// --- Väzby / Bindings ---

const ROCNE: Readonly<Record<string, readonly number[]>> = Object.freeze({ jar: [3, 4, 5], leto: [6, 7, 8], jesen: [9, 10, 11], zima: [12, 1, 2] });

function platnyDen(rok: number, mesiac: number, den: number): boolean {
  return !(mesiac === 2 && den === 29 && !jePrestupny(rok, 'gregoriansky'));
}

/**
 * Dni (JDN), na ktoré padne denná väzba v roku `rok`; `tradicia` je jazyk originálu (svätý).
 * The Julian day numbers a daily binding falls on in a given year.
 */
function dniVazby(ix: Index, v: Vazba, rok: number, tradicia: JazykTextu): number[] {
  if (rok < ROKY_DNA.od || rok > ROKY_DNA.do) return [];
  switch (v.typ) {
    case 'den':
      if (v.kalendar === 'juliansky') return v.mesiac === 2 && v.den === 29 && !jePrestupny(rok, 'juliansky') ? [] : [jdn(rok, v.mesiac, v.den, 'juliansky')];
      return platnyDen(rok, v.mesiac, v.den) ? [jdn(rok, v.mesiac, v.den)] : [];
    case 'svaty': {
      const svaty = najdi<Extract<Zaznam, { typ: 'svaty' }>>(ix, v.svaty, 'svaty');
      const den = svaty?.dni.find((d) => d.tradicia === tradicia) ?? svaty?.dni.find((d) => d.tradicia === 'vseobecna');
      return den !== undefined && platnyDen(rok, den.mesiac, den.den) ? [jdn(rok, den.mesiac, den.den)] : [];
    }
    case 'pohyblivy': {
      const zaklad = v.od === 'velka-noc' ? velkaNoc(rok) : advent(rok);
      return [jdn(zaklad.rok, zaklad.mesiac, zaklad.den) + v.posun];
    }
    case 'nty-den': {
      const den = ntyDen(rok, v.mesiac, v.poradie, v.denTyzdna);
      return den === undefined ? [] : [jdn(den.rok, den.mesiac, den.den)];
    }
    default:
      return [];
  }
}

/** Dni dennej väzby pre roky R − 1 … R + 1. / Days of a daily binding for the years R − 1 … R + 1. */
function dniOkolo(ix: Index, vazby: readonly Vazba[], rok: number, tradicia: JazykTextu): number[] {
  const dni: number[] = [];
  for (const v of vazby) {
    if (!(DENNE_VAZBY as readonly string[]).includes(v.typ)) continue;
    for (let r = rok - 1; r <= rok + 1; r += 1) dni.push(...dniVazby(ix, v, r, tradicia));
  }
  return dni;
}

/** Priorita väzby na obdobie, ktorá obsahuje D (0 obdobie, 1 mesiac, 2 ročné obdobie), inak undefined. */
function obdobie(vazby: readonly Vazba[], d: Den): number | undefined {
  const x = d.mesiac * 100 + d.den;
  let najlepsia: number | undefined;
  for (const v of vazby) {
    let priorita: number | undefined;
    if (v.typ === 'obdobie') {
      const od = v.od.mesiac * 100 + v.od.den;
      const po = v.do.mesiac * 100 + v.do.den;
      if (od <= po ? x >= od && x <= po : x >= od || x <= po) priorita = 0;
    } else if (v.typ === 'mesiac' && v.mesiac === d.mesiac) {
      priorita = 1;
    } else if (v.typ === 'rocne-obdobie' && (ROCNE[v.obdobie] ?? []).includes(d.mesiac)) {
      priorita = 2;
    }
    if (priorita !== undefined && (najlepsia === undefined || priorita < najlepsia)) najlepsia = priorita;
  }
  return najlepsia;
}

/** Platí väzba (denná alebo na obdobie) pre deň D? / Does any binding hold on day D? */
function plati(ix: Index, vazby: readonly Vazba[] | undefined, d: Den, tradicia: JazykTextu): boolean {
  if (vazby === undefined || vazby.length === 0) return false;
  const cislo = jdn(d.rok, d.mesiac, d.den);
  return dniOkolo(ix, vazby, d.rok, tradicia).includes(cislo) || obdobie(vazby, d) !== undefined;
}

// --- Výročia / Anniversaries ---

interface Kandidat {
  readonly zaznam: Osoba | Udalost;
  readonly druh: DruhVyrocia;
  readonly datum: DatumUdalosti;
  readonly den: MesiacDen;
}

function kandidatiVyroci(ix: Index): Kandidat[] {
  const vysledok: Kandidat[] = [];
  for (const o of zoznam<Osoba>(ix, 'osoba')) {
    for (const druh of ['narodenie', 'umrtie'] as const) {
      const u = o[druh];
      if (u?.denVyrocia !== undefined && u.datum.presnost === 'den') vysledok.push({ zaznam: o, druh, datum: u.datum, den: u.denVyrocia });
    }
  }
  for (const u of zoznam<Udalost>(ix, 'udalost')) {
    if (u.denVyrocia !== undefined && u.datum.presnost === 'den') vysledok.push({ zaznam: u, druh: u.druh, datum: u.datum, den: u.denVyrocia });
  }
  return vysledok;
}

/** Zhoda dňa výročia s dňom (29. 2. v neprestupnom roku 28. 2.). / Anniversary day match with the 29 Feb rule. */
function padneNa(den: MesiacDen, d: Den): boolean {
  if (den.mesiac === d.mesiac && den.den === d.den) return true;
  return den.mesiac === 2 && den.den === 29 && d.mesiac === 2 && d.den === 28 && !jePrestupny(d.rok, 'gregoriansky');
}

/**
 * Koľké výročie v roku R (pred Kr. o 1 menej). Juliánsky dátum po reforme sa ráta z roku prevodu – ak redaktor
 * ponechal pôvodný (juliánsky) deň výročia, z pôvodného roku (J-N8: 25. 12. 1800 J sa cez Nový rok neposunie).
 * Which anniversary in year R; a kept Julian anniversary day counts from the original year.
 */
export function poradieVyrocia(datum: DatumUdalosti, rok: number, denVyrocia?: MesiacDen): number {
  let rokUdalosti = datum.rok;
  if (datum.mesiac !== undefined && datum.den !== undefined) {
    const povodnyDen = denVyrocia !== undefined && denVyrocia.mesiac === datum.mesiac && denVyrocia.den === datum.den;
    if (!povodnyDen) rokUdalosti = pravidloDnaVyrocia(datum.rok, datum.mesiac, datum.den, datum.kalendar).rok;
  }
  return rok - rokUdalosti - (rokUdalosti < 0 ? 1 : 0);
}

/** Okrúhlosť ako najvyššia zhoda: 100 → 8, 50 → 6, 25 → 4, 10 → 3, 5 → 1. / Roundness as the best match. */
export function okruhlost(n: number): number {
  if (n % 100 === 0) return 8;
  if (n % 50 === 0) return 6;
  if (n % 25 === 0) return 4;
  if (n % 10 === 0) return 3;
  return n % 5 === 0 ? 1 : 0;
}

const SLOVENSKO = Object.freeze({ slovenska: 4, suvis: 2, ziadna: 0 });
const VAHA = Object.freeze({ 1: 0, 2: 2, 3: 4 });

/** Skóre výročia (bod 4). / The anniversary score. */
export function skoreVyrocia(zaznam: Osoba | Udalost, n: number): number {
  const bonus = zaznam.kategorie.some((k) => KATEGORIE_S_BONUSOM.includes(k)) ? 2 : 0;
  return okruhlost(n) + SLOVENSKO[zaznam.slovensko] + VAHA[zaznam.vaha] + bonus;
}

const DRUHY_PORADIE: readonly DruhVyrocia[] = ['narodenie', 'umrtie', 'dielo', 'historicka'];

function vyrociaDna(ix: Index, d: Den, jazyk: Language, nahlasenia: Nahlasenie[]): VyrocieDna[] {
  const dnes = iso(d);
  const kandidati = kandidatiVyroci(ix);
  const naDen = (posun: number): VyrocieDna[] => {
    const den = zJdn(jdn(d.rok, d.mesiac, d.den) + posun);
    const vysledok: VyrocieDna[] = [];
    for (const k of kandidati) {
      if (!padneNa(k.den, den)) continue;
      const n = poradieVyrocia(k.datum, den.rok, k.den);
      if (n < 1) {
        if (posun === 0) nahlasenia.push(record({ id: k.zaznam.id, kod: 'vyrocie.rokNeskor' as const }));
        continue;
      }
      // Udalosť potrebuje publikovaný názov a osoba meno v jazyku stránky (bod 8, N7) – nikdy zmes jazykov.
      // Events need a published title and people a name in the page language.
      const nazov = k.zaznam.typ === 'udalost' ? vJazyku(ix, k.zaznam.nazov, jazyk, den.rok) : undefined;
      if (k.zaznam.typ === 'udalost' && nazov === undefined) continue;
      const meno = k.zaznam.typ === 'osoba' ? k.zaznam.mena.find((m) => m.jazyk === jazyk)?.text : undefined;
      if (k.zaznam.typ === 'osoba' && meno === undefined) continue;
      const popis = vJazyku(ix, k.zaznam.popis, jazyk, den.rok);
      const obr = obrazok(ix, k.zaznam.obrazok, jazyk, den.rok);
      vysledok.push(
        record({
          ...polia(k.zaznam, ['id', 'qid', 'typ', 'povolania', 'kategorie']),
          druh: k.druh,
          datumUdalosti: k.datum,
          ...(k.zaznam.typ === 'osoba' ? { ...(k.zaznam.narodenie === undefined ? {} : { narodenie: k.zaznam.narodenie.datum }), ...(k.zaznam.umrtie === undefined ? {} : { umrtie: k.zaznam.umrtie.datum }) } : {}),
          n,
          skore: skoreVyrocia(k.zaznam, n),
          zvyraznene: n % 10 === 0 || n % 25 === 0,
          datum: iso(den),
          posun,
          ...(meno === undefined ? {} : { meno }),
          ...(nazov === undefined ? {} : { nazov }),
          ...(popis === undefined ? {} : { popis }),
          ...(obr === undefined ? {} : { obrazok: obr }),
        }) as VyrocieDna,
      );
    }
    return vysledok;
  };
  const porovnaj = (a: VyrocieDna, b: VyrocieDna): number =>
    b.skore - a.skore || Math.abs(a.posun) - Math.abs(b.posun) || porovnajId(a.id, b.id, dnes) || DRUHY_PORADIE.indexOf(a.druh) - DRUHY_PORADIE.indexOf(b.druh);
  const dnesne = naDen(0).sort(porovnaj);
  // Najviac 2 z jednej hlavnej kategórie, kým sú iné: ostatné idú na koniec. / At most 2 per main category first.
  const pocty = new Map<string, number>();
  const prijate: VyrocieDna[] = [];
  const odlozene: VyrocieDna[] = [];
  for (const v of dnesne) {
    const kategoria = v.kategorie[0] as string;
    const pocet = pocty.get(kategoria) ?? 0;
    if (pocet < PRAVIDLA_VYBERU.zKategorie) {
      pocty.set(kategoria, pocet + 1);
      prijate.push(v);
    } else {
      odlozene.push(v);
    }
  }
  const vybrane: VyrocieDna[] = [];
  for (const v of [...prijate, ...odlozene]) {
    if (vybrane.length < PRAVIDLA_VYBERU.vyrocia || (vybrane.length < PRAVIDLA_VYBERU.vyrociaNajviac && v.skore >= PRAVIDLA_VYBERU.skoreNavyse)) vybrane.push(v);
  }
  if (vybrane.length >= PRAVIDLA_VYBERU.vyrocia) return vybrane;
  // Doplnok z D ± 3 dní s ich dátumom. / Fill-in from D ± 3 days, with their own date.
  const okolie: VyrocieDna[] = [];
  for (let posun = 1; posun <= PRAVIDLA_VYBERU.okolie; posun += 1) okolie.push(...naDen(-posun), ...naDen(posun));
  okolie.sort(porovnaj);
  for (const v of okolie) if (vybrane.length < PRAVIDLA_VYBERU.vyrocia) vybrane.push(v);
  return vybrane;
}

// --- Meniny a pamätné dni / Name days and memorial days ---

function meninyDna(ix: Index, d: Den, jazyk: Language, nahlasenia: Nahlasenie[]): MeninyDna | null {
  const dnes = iso(d);
  const kalendar = KALENDAR_JAZYKA[jazyk];
  const platne = zoznam<Extract<Zaznam, { typ: 'meniny' }>>(ix, 'meniny').filter(
    (m) =>
      m.kalendar === kalendar &&
      m.mesiac === d.mesiac &&
      m.den === d.den &&
      (m.platnost?.od === undefined || m.platnost.od <= dnes) &&
      (m.platnost?.do === undefined || m.platnost.do >= dnes),
  );
  if (platne.length > 1) for (const m of platne) nahlasenia.push(record({ id: m.id, kod: 'meniny.konflikt' as const }));
  const m = platne.sort((a, b) => porovnajId(a.id, b.id, dnes))[0];
  if (m === undefined) return null;
  const sviatok = vJazyku(ix, m.sviatok, jazyk, d.rok);
  if (m.mena.length === 0 && sviatok === undefined) return null;
  return record({ kalendar, mena: m.mena, ...(sviatok === undefined ? {} : { sviatok }) }) as MeninyDna;
}

function pamatneDni(ix: Index, d: Den, jazyk: Language): PamatnyDenDna[] {
  const dnes = iso(d);
  const krajina = KRAJINA_JAZYKA[jazyk];
  const vybrane: { readonly den: PamatnyDenDna; readonly vaha: number }[] = [];
  for (const p of zoznam<Extract<Zaznam, { typ: 'pamatny-den' }>>(ix, 'pamatny-den')) {
    if (p.krajina !== krajina && p.krajina !== 'medzinarodny') continue;
    if (!plati(ix, [p.vazba], d, NAROD_JAZYKA[jazyk])) continue;
    const nazov = vJazyku(ix, p.nazov, jazyk, d.rok);
    if (nazov !== undefined) vybrane.push({ den: record({ id: p.id, krajina: p.krajina, nazov }), vaha: p.vaha ?? 1 });
  }
  // Štátny sviatok pred ostatnými dňami, potom krajina jazyka, potom medzinárodné. / By weight, then the page's country.
  const medzinarodny = (den: PamatnyDenDna): number => Number(den.krajina === 'medzinarodny');
  return vybrane.sort((a, b) => b.vaha - a.vaha || medzinarodny(a.den) - medzinarodny(b.den) || porovnajId(a.den.id, b.den.id, dnes)).map(({ den }) => den);
}

// --- Pranostiky / Weather lore ---

interface PouzitelnaPranostika {
  readonly zaznam: Pranostika;
  readonly original: VybranyText;
  readonly preklad?: VybranyText;
  readonly narodna: boolean;
}

function pranostikyDna(ix: Index, d: Den, jazyk: Language): PranostikaDna[] {
  const dnes = iso(d);
  const cisloDna = jdn(d.rok, d.mesiac, d.den);
  const narod = NAROD_JAZYKA[jazyk];
  const pouzitelne: PouzitelnaPranostika[] = [];
  for (const p of zoznam<Pranostika>(ix, 'pranostika')) {
    const texty = originalAPreklad(ix, p, jazyk, d.rok);
    if (texty !== undefined) pouzitelne.push({ zaznam: p, ...texty, narodna: p.original.jazyk === narod });
  }
  const porovnaj = (a: PouzitelnaPranostika, b: PouzitelnaPranostika): number => Number(b.narodna) - Number(a.narodna) || porovnajId(a.zaznam.id, b.zaznam.id, dnes);
  pouzitelne.sort(porovnaj);
  const vybrane: PranostikaDna[] = [];
  const cudzie = new Set<string>();
  // Prednosť má národ jazyka stránky, ostatné po jednej (preklad už majú). / Other nations one each.
  const mozno = (p: PouzitelnaPranostika): boolean => !vybrane.some((v) => v.id === p.zaznam.id) && (p.narodna || !cudzie.has(p.original.jazyk));
  const pridaj = (p: PouzitelnaPranostika, druh: PranostikaDna['druh'], cislo: number): void => {
    if (!p.narodna) cudzie.add(p.original.jazyk);
    vybrane.push(
      record({
        id: p.zaznam.id,
        original: p.original,
        ...(p.preklad === undefined ? {} : { preklad: p.preklad }),
        druh,
        datum: iso(zJdn(cislo)),
        posun: cislo - cisloDna,
      }) as PranostikaDna,
    );
  };
  const dni = new Map(pouzitelne.map((p) => [p.zaznam.id, dniOkolo(ix, p.zaznam.vazby, d.rok, p.original.jazyk)]));
  // (a) väzby na D, najviac 6. / Bindings to D, at most six.
  for (const p of pouzitelne) {
    if (vybrane.length < PRAVIDLA_VYBERU.pranostikyNajviac && mozno(p) && (dni.get(p.zaznam.id) ?? []).includes(cisloDna)) pridaj(p, 'den', cisloDna);
  }
  // (b) pri menej ako 3 najbližšia minulá a budúca denná. / The nearest past and future daily ones.
  if (vybrane.length < PRAVIDLA_VYBERU.pranostiky) {
    for (const smer of [-1, 1]) {
      let najlepsia: { p: PouzitelnaPranostika; cislo: number } | undefined;
      for (const p of pouzitelne) {
        if (!mozno(p)) continue;
        for (const cislo of dni.get(p.zaznam.id) ?? []) {
          if (Math.sign(cislo - cisloDna) !== smer) continue;
          const blizsie = najlepsia === undefined || Math.abs(cislo - cisloDna) < Math.abs(najlepsia.cislo - cisloDna);
          const rovnako = najlepsia !== undefined && cislo === najlepsia.cislo && porovnaj(p, najlepsia.p) < 0;
          if (blizsie || rovnako) najlepsia = { p, cislo };
        }
      }
      if (najlepsia !== undefined) pridaj(najlepsia.p, 'blizka', najlepsia.cislo);
    }
  }
  // (c) potom obdobie, mesiac a ročné obdobie do 3. / Then period, month and season up to three.
  if (vybrane.length < PRAVIDLA_VYBERU.pranostiky) {
    const obdobne = pouzitelne
      .map((p) => ({ p, priorita: obdobie(p.zaznam.vazby, d) }))
      .filter((x): x is { p: PouzitelnaPranostika; priorita: number } => x.priorita !== undefined)
      .sort((a, b) => a.priorita - b.priorita || porovnaj(a.p, b.p));
    for (const { p } of obdobne) if (vybrane.length < PRAVIDLA_VYBERU.pranostiky && mozno(p)) pridaj(p, 'obdobie', cisloDna);
  }
  return vybrane;
}

// --- Rotácia / Rotation ---

/**
 * Predbežné výbery skorších dní okna tlače (len v pamäti, nie v D1): druh + jazyk → id → kľúče.
 * The window's earlier picks, kept in memory only: kind + language → id → keys.
 */
type Predbezne = Map<string, Map<string, string[]>>;

function zapamataj(predbezne: Predbezne, druh: DruhRotacie, jazyk: Language, kluc: string, id: string | undefined): void {
  if (id === undefined) return;
  const skupina = predbezne.get(`${druh} ${jazyk}`) ?? new Map<string, string[]>();
  const kluce = skupina.get(id) ?? [];
  kluce.push(kluc);
  skupina.set(id, kluce);
  predbezne.set(`${druh} ${jazyk}`, skupina);
}

interface KandidatRotacie {
  readonly id: string;
  readonly sezonny: boolean;
}

/**
 * Záznam rotácie pre deň či ISO týždeň: rozpis (zmrazený či pripnutý deň) má prednosť, kým je záznam platný;
 * inak najdlhšie nezobrazený (sezónny prednostne, ak sa 30 dní neukázal), zhody fnv1a(id + D).
 * `prednostne` (otázka viazaná na dnešný záznam) sa použijú pred ostatnými.
 * The rotated record: the schedule wins while valid; otherwise the longest unseen, seasonal first.
 */
function rotacia(
  ix: Index,
  predbezne: Predbezne,
  druh: DruhRotacie,
  jazyk: Language,
  kluc: string,
  zaciatok: Den,
  kandidati: readonly KandidatRotacie[],
  nahlasenia: Nahlasenie[],
  prednostne: ReadonlySet<string> = new Set(),
): string | undefined {
  const platne = new Set(kandidati.map((k) => k.id));
  const zapis = ix.rozpis.get(`${druh} ${jazyk} ${kluc}`);
  if (zapis !== undefined) {
    if (platne.has(zapis.id)) return zapis.id;
    // Vyradený či neplatný záznam nahradí ďalší. / A retired or invalid record is replaced.
    nahlasenia.push(record({ id: zapis.id, kod: 'rozpis.neplatny' as const }));
  }
  const skupina = `${druh} ${jazyk}`;
  const historie = [ix.historia.get(skupina), predbezne.get(skupina)];
  const cisloZaciatku = jdn(zaciatok.rok, zaciatok.mesiac, zaciatok.den);
  // Posledné zobrazenie pred týmto dňom či týždňom (nikdy = −∞), aj predbežné výbery skorších dní okna.
  // Last showing before this period, including the window's earlier, not yet stored picks.
  const posledne = new Map<string, number>();
  for (const k of kandidati) {
    let posledny = Number.NEGATIVE_INFINITY;
    for (const historia of historie) {
      for (const kl of historia?.get(k.id) ?? []) {
        if (kl >= kluc) continue;
        // Kľúče overil parseDnes() alebo vznikli z overeného dňa. / Keys come from parseDnes() or a checked day.
        const den = (druh === 'anekdota' ? pondelokTyzdna(kl) : citajDen(kl)) as Den;
        posledny = Math.max(posledny, jdn(den.rok, den.mesiac, den.den));
      }
    }
    posledne.set(k.id, posledny);
  }
  const naposledy = (id: string): number => posledne.get(id) as number;
  const viazane = kandidati.filter((k) => prednostne.has(k.id));
  const sezonne = kandidati.filter((k) => k.sezonny && cisloZaciatku - naposledy(k.id) > PRAVIDLA_VYBERU.sezona);
  const vyber = viazane.length > 0 ? viazane : sezonne.length > 0 ? sezonne : kandidati;
  const den = iso(zaciatok);
  // −∞ − (−∞) je NaN: rozhodne fnv1a. / Never-shown ties fall through to FNV-1a.
  return [...vyber].sort((a, b) => naposledy(a.id) - naposledy(b.id) || porovnajId(a.id, b.id, den))[0]?.id;
}

/** Sezónny v deň D, pri týždni v ktorýkoľvek jeho deň. / Seasonal on D, or on any day of the week. */
function sezonny(ix: Index, sezona: readonly Vazba[] | undefined, zaciatok: Den, dni: number, tradicia: JazykTextu): boolean {
  const cislo = jdn(zaciatok.rok, zaciatok.mesiac, zaciatok.den);
  for (let i = 0; i < dni; i += 1) if (plati(ix, sezona, zJdn(cislo + i), tradicia)) return true;
  return false;
}

// --- Vstupný bod / Entry point ---

/**
 * Vyberie „Dnes v Prometeu“ pre deň D (`YYYY-MM-DD`, roky 1583 – 9999) a jazyk stránky z dát parseDnes().
 * Iné dáta, dátum či jazyk = TypeError (tlač vyradí len tento deň). Výstup je hlboko zmrazený a registrovaný
 * pre `checkContext`.
 * Picks the day's items for D and a page language from parseDnes() data; anything else throws a TypeError.
 */
export function vyberDna(datum: string, jazyk: Language, data: DnesData): DenneUdaje {
  if (!jeDnesData(data)) throw new TypeError('vyberDna: data must come from parseDnes()');
  const d = citajDen(datum);
  if (d === undefined) throw new TypeError('vyberDna: invalid day');
  if (!isLanguage(jazyk)) throw new TypeError('vyberDna: invalid language');
  return vyber(index(data), d, jazyk, new Map());
}

/**
 * Vyberie okno tlače: `pocet` dní (1 – 15) od dňa `od` po poradí. Výber skoršieho dňa okna sa pri ďalších dňoch
 * počíta ako zobrazený (len v pamäti), takže nezmrazené dni sa neopakujú, kým je dosť kandidátov (J-S2).
 * Zmrazené a pripnuté dni z rozpisu platia ako vo vyberDna(). Každý deň je registrovaný pre `checkContext`.
 * Picks the print window day by day; earlier picks count as shown for later days, so unfrozen days do not repeat.
 */
export function vyberOkno(od: string, pocet: number, jazyk: Language, data: DnesData): readonly DenneUdaje[] {
  if (!jeDnesData(data)) throw new TypeError('vyberOkno: data must come from parseDnes()');
  const d = citajDen(od);
  if (d === undefined) throw new TypeError('vyberOkno: invalid day');
  if (!isLanguage(jazyk)) throw new TypeError('vyberOkno: invalid language');
  if (!Number.isSafeInteger(pocet) || pocet < 1 || pocet > PRAVIDLA_VYBERU.okno) throw new TypeError('vyberOkno: invalid count');
  const zaciatok = jdn(d.rok, d.mesiac, d.den);
  if (zJdn(zaciatok + pocet - 1).rok > ROKY_DNA.do) throw new TypeError('vyberOkno: invalid day');
  const ix = index(data);
  const predbezne: Predbezne = new Map();
  const dni: DenneUdaje[] = [];
  for (let i = 0; i < pocet; i += 1) dni.push(vyber(ix, zJdn(zaciatok + i), jazyk, predbezne));
  return Object.freeze(dni);
}

/** Výber jedného dňa; zapíše jeho rotácie do `predbezne`. / One day's selection; records its picks. */
function vyber(ix: Index, d: Den, jazyk: Language, predbezne: Predbezne): DenneUdaje {
  const rok = d.rok;
  // Každý publikovaný záznam s pokazeným odkazom (obrázok, dielo, svätý, väzba otázky). / Broken references.
  const nahlasenia: Nahlasenie[] = [...ix.chybneOdkazy];
  const narod = NAROD_JAZYKA[jazyk];

  const vyrocia = vyrociaDna(ix, d, jazyk, nahlasenia);
  const meniny = meninyDna(ix, d, jazyk, nahlasenia);
  const pamatne = pamatneDni(ix, d, jazyk);
  const pranostiky = pranostikyDna(ix, d, jazyk);

  const dnes = iso(d);
  const prislovia = new Map<string, PrislovieDna>();
  for (const p of zoznam<Prislovie>(ix, 'prislovie')) {
    const texty = originalAPreklad(ix, p, jazyk, rok);
    if (texty !== undefined) prislovia.set(p.id, record({ id: p.id, ...texty }) as PrislovieDna);
  }
  const prislovieId = rotacia(ix, predbezne, 'prislovie', jazyk, dnes, d, kandidatiRotacie(ix, zoznam<Prislovie>(ix, 'prislovie'), prislovia, d, 1, (p) => p.original.jazyk), nahlasenia);

  const rady = new Map<string, RadaDna>();
  for (const r of zoznam<Extract<Zaznam, { typ: 'rada' }>>(ix, 'rada')) {
    const vysvetlenie = vJazyku(ix, r.vysvetlenie, jazyk, rok);
    if (vysvetlenie !== undefined) rady.set(r.id, record({ id: r.id, tvary: r.tvary, vysvetlenie }));
  }
  const radaId = rotacia(ix, predbezne, 'rada', jazyk, dnes, d, kandidatiRotacie(ix, zoznam<Extract<Zaznam, { typ: 'rada' }>>(ix, 'rada'), rady, d, 1, () => narod), nahlasenia);

  const citaty = new Map<string, CitatDna>();
  for (const c of zoznam<Extract<Zaznam, { typ: 'citat' }>>(ix, 'citat')) {
    const texty = originalAPreklad(ix, c, jazyk, rok);
    if (texty !== undefined) citaty.set(c.id, record({ ...polia(c, ['id', 'autor', 'pramen', 'rok']), ...texty }) as CitatDna);
  }
  const citatId = rotacia(ix, predbezne, 'citat', jazyk, dnes, d, kandidatiRotacie(ix, zoznam<Extract<Zaznam, { typ: 'citat' }>>(ix, 'citat'), citaty, d, 1, (c) => c.original.jazyk), nahlasenia);

  const tyzden = isoTyzden(d);
  const anekdoty = new Map<string, AnekdotaDna>();
  for (const a of zoznam<Extract<Zaznam, { typ: 'anekdota' }>>(ix, 'anekdota')) {
    const text = vJazyku(ix, a.texty, jazyk, rok);
    if (text !== undefined) anekdoty.set(a.id, record({ id: a.id, tyzden: tyzden.kluc, text, ...(a.podla === undefined ? {} : { podla: a.podla }) }) as AnekdotaDna);
  }
  const anekdotaId = rotacia(
    ix,
    predbezne,
    'anekdota',
    jazyk,
    tyzden.kluc,
    tyzden.pondelok,
    kandidatiRotacie(ix, zoznam<Extract<Zaznam, { typ: 'anekdota' }>>(ix, 'anekdota'), anekdoty, tyzden.pondelok, 7, () => narod),
    nahlasenia,
  );

  // Otázka viazaná na dnešný záznam má prednosť. / A question bound to today's record comes first.
  const dnesne = new Set<string>([...vyrocia.map((v) => v.id), ...pranostiky.map((p) => p.id)]);
  for (const id of [prislovieId, radaId, citatId]) if (id !== undefined) dnesne.add(id);
  const otazky = new Map<string, OtazkaDna>();
  const viazane = new Set<string>();
  for (const o of zoznam<Extract<Zaznam, { typ: 'otazka' }>>(ix, 'otazka')) {
    const znenie = o.znenia.find((z) => z.jazyk === jazyk && z.stav === 'publikovane');
    // Otázka len z našich overených dát: väzba na nepublikovaný či vyradený záznam ju vyradí (J-N1).
    // A question bound to an unpublished or retired record is left out.
    if (znenie === undefined || (o.vazba !== undefined && !platnyOdkaz(ix.podlaId, { id: o.vazba }))) continue;
    otazky.set(o.id, record({ id: o.id, znenie, ...(o.vazba === undefined ? {} : { vazba: o.vazba }) }) as OtazkaDna);
    if (o.vazba !== undefined && dnesne.has(o.vazba)) viazane.add(o.id);
  }
  const otazkaId = rotacia(
    ix,
    predbezne,
    'otazka',
    jazyk,
    dnes,
    d,
    kandidatiRotacie(ix, zoznam<Extract<Zaznam, { typ: 'otazka' }>>(ix, 'otazka'), otazky, d, 1, () => narod),
    nahlasenia,
    viazane,
  );

  zapamataj(predbezne, 'prislovie', jazyk, dnes, prislovieId);
  zapamataj(predbezne, 'rada', jazyk, dnes, radaId);
  zapamataj(predbezne, 'citat', jazyk, dnes, citatId);
  zapamataj(predbezne, 'otazka', jazyk, dnes, otazkaId);
  zapamataj(predbezne, 'anekdota', jazyk, tyzden.kluc, anekdotaId);

  const vybrat = <T>(mapa: ReadonlyMap<string, T>, id: string | undefined): T | null => (id === undefined ? null : (mapa.get(id) ?? null));
  const udaje: DenneUdaje = record({
    datum: dnes,
    jazyk,
    vyrocia: Object.freeze(vyrocia),
    meniny,
    pamatneDni: Object.freeze(pamatne),
    pranostiky: Object.freeze(pranostiky),
    prislovie: vybrat(prislovia, prislovieId),
    rada: vybrat(rady, radaId),
    citat: vybrat(citaty, citatId),
    otazka: vybrat(otazky, otazkaId),
    anekdota: vybrat(anekdoty, anekdotaId),
    nahlasenia: Object.freeze(nahlasenia),
  });
  VYBRANE.add(udaje);
  return udaje;
}

/** Kandidáti rotácie: len použiteľné v jazyku, so sezónnosťou. / Rotation candidates usable in the language. */
function kandidatiRotacie<T extends Zaznam & { readonly sezona?: readonly Vazba[] }>(
  ix: Index,
  zaznamy: readonly T[],
  pouzitelne: ReadonlyMap<string, unknown>,
  zaciatok: Den,
  dni: number,
  tradicia: (z: T) => JazykTextu,
): KandidatRotacie[] {
  return zaznamy.filter((z) => pouzitelne.has(z.id)).map((z) => ({ id: z.id, sezonny: sezonny(ix, z.sezona, zaciatok, dni, tradicia(z)) }));
}
