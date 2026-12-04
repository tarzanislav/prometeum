// Téma šablóny ako dáta (ADR-0014): schéma v1, overenie nedôveryhodného vstupu a farby povrchov.
// A template theme is data: only enum choices and numbers in ranges – never CSS, colours or lengths as text,
// SVG, URLs or font names. Parse, don't trust: strict like ADR-0011, output without prototypes and deeply frozen.
import {
  MAX_KATEGORII, POLARITY, ROLY_POLARITY, odvodFarby,
  type FarbyPovrchov, type Neutraly, type Polarita, type Povrch, type RolyPolarity,
} from './povrchy.ts';
import { overAkcent, type Akcent } from './temy.ts';
import { hlbokoZmraz, zaznam } from './zaznam.ts';

export const SCHEMA_TEMY = 1;

/** Limity overenia. / Validation limits. */
export const LIMITY_TEMY = zaznam({
  /** po toľkých chybách sa overovanie zastaví / validation stops after this many issues */
  chyby: 50,
  kategorie: MAX_KATEGORII,
});

/**
 * Voľby (enumy) témy; hodnoty sú stabilné, nové sa len pridávajú (rozšírenie bez zmeny `schema`).
 * Enum choices; values are stable and only ever added.
 */
export const VOLBY_TEMY = hlbokoZmraz({
  charakter: ['vyvazena', 'obrazova', 'textova', 'dynamicka', 'umelecka'],
  polarita: POLARITY,
  farbaOkraja: ['jemna', 'kontrastna'],
  ciaraSekcii: ['ziadna', 'tenka', 'hruba', 'dvojita'],
  tien: ['ziadny', 'makky', 'tvrdy', 'farebny-spodny'],
  hover: ['ziadny', 'zdvih'],
  cielMin: [44, 48, 56, 60],
  rodinaNadpisov: ['kniha', 'rozhranie'],
  hrubkaNadpisov: [400, 600, 700, 800],
  mierkaNadpisov: ['kompaktna', 'normalna', 'vyrazna'],
  rodinaTela: ['rozhranie', 'kniha'],
  rodinaMeta: ['rozhranie', 'kod'],
  farbaNadtitulku: ['akcent', 'tlmeny'],
  stylNadtitulku: ['text', 'cislo-sekcie'],
  rodinaCitatu: ['kniha', 'rozhranie'],
  hrubkaTlacidiel: [600, 700],
  popisObrazka: ['normalny', 'kurziva'],
  ramObrazka: ['ziadny', 'tenky'],
  variantHlavicky: ['jeden-riadok', 'dva-riadky'],
  povrchHlavicky: ['stranka', 'tlmeny', 'tmavy'],
  aktivnaPolozka: ['podciarknutie', 'vyplna', 'pilulka'],
  jazyky: ['text', 'kruhy'],
  variantPaty: ['stlpce'],
  dekorPaty: ['ziadny', 'pruh-kategorii', 'zvisle-ciary'],
} as const satisfies Readonly<Record<string, readonly (string | number)[]>>);
type Volba<K extends keyof typeof VOLBY_TEMY> = (typeof VOLBY_TEMY)[K][number];
type PovrchHlavicky = Volba<'povrchHlavicky'> & Povrch;

/**
 * Rodiny písma (enum) → token `--pismo-*` (ADR-0012). `kniha` = Literata, `rozhranie` = Atkinson Hyperlegible Next,
 * `kod` = Atkinson Hyperlegible Mono; súbory písiem pribudnú samostatne. / Font family enum → font token.
 */
export const RODINY_PISMA = zaznam({ kniha: 'pismo-kniha', rozhranie: 'pismo-rozhranie', kod: 'pismo-kod' } as const);

export interface TemaSablony {
  readonly schema: typeof SCHEMA_TEMY;
  readonly id: string;
  /** Len metaúdaj na triedenie v inštalátore. / Metadata only. */
  readonly charakter: Volba<'charakter'>;
  readonly akcent: { readonly odtien: number; readonly sytost: number; readonly polarita: Polarita };
  /** `null` = neutrály Prometeovho ohňa (ADR-0012). / `null` = the default neutrals. */
  readonly neutraly: Neutraly | null;
  readonly kategorie: { readonly odtiene: readonly number[]; readonly sytost: number };
  /** Zaoblenia v px; ovládač aj `pilulka`. / Radii in px. */
  readonly zaoblenie: { readonly ovladac: number | 'pilulka'; readonly karta: number; readonly sekcia: number; readonly obrazok: number };
  readonly okraj: { readonly hrubka: number; readonly farba: Volba<'farbaOkraja'> };
  readonly ciara: { readonly sekcie: Volba<'ciaraSekcii'> };
  readonly tien: Volba<'tien'>;
  readonly pohyb: { readonly hover: Volba<'hover'> };
  /** Násobok rozostupov. / Spacing multiplier. */
  readonly hustota: number;
  /** Šírka obsahu v rem. / Content width in rem. */
  readonly sirka: number;
  readonly ciel: { readonly min: Volba<'cielMin'> };
  readonly ikony: { readonly hrubka: number };
  readonly pisma: {
    readonly nadpisy: {
      readonly rodina: Volba<'rodinaNadpisov'>;
      readonly hrubka: Volba<'hrubkaNadpisov'>;
      readonly velkePismena: boolean;
      readonly prestrkanie: number;
      readonly riadkovanie: number;
      readonly mierka: Volba<'mierkaNadpisov'>;
    };
    readonly displej: boolean;
    readonly telo: { readonly rodina: Volba<'rodinaTela'>; readonly mierka: number };
    readonly meta: { readonly rodina: Volba<'rodinaMeta'> };
    readonly nadtitulok: {
      readonly velkePismena: boolean;
      readonly prestrkanie: number;
      readonly farba: Volba<'farbaNadtitulku'>;
      readonly styl: Volba<'stylNadtitulku'>;
    };
    readonly citat: { readonly rodina: Volba<'rodinaCitatu'>; readonly kurziva: boolean };
    readonly tlacidla: { readonly hrubka: Volba<'hrubkaTlacidiel'>; readonly velkePismena: boolean; readonly prestrkanie: number };
  };
  readonly obrazky: { readonly popis: Volba<'popisObrazka'>; readonly ram: Volba<'ramObrazka'> };
  readonly hlavicka: {
    readonly variant: Volba<'variantHlavicky'>;
    readonly povrch: PovrchHlavicky;
    /** Horná lišta (jazyky, prihlásenie); `den` = dátum a meniny. / Top bar; `den` = date and name day. */
    readonly lista: { readonly povrch: PovrchHlavicky; readonly den: boolean } | null;
    readonly aktivna: Volba<'aktivnaPolozka'>;
    readonly jazyky: Volba<'jazyky'>;
  };
  readonly pata: {
    readonly variant: Volba<'variantPaty'>;
    readonly stlpce: number;
    readonly povrch: PovrchHlavicky;
    readonly dekor: Volba<'dekorPaty'>;
    readonly zaoblenieHore: boolean;
  };
}

/** Stabilné kódy chýb (nikdy sa nepremenujú ani nepoužijú znova). / Stable issue codes. */
export const KODY_CHYB_TEMY = Object.freeze([
  'tema.necitatelna',
  'tema.schema-nepodporovana',
  'tema.nie-objekt',
  'tema.nie-zoznam',
  'tema.pole-chyba',
  'tema.pole-nezname',
  'tema.id-neplatne',
  'tema.hodnota-neplatna',
  'tema.cislo-neplatne',
  'tema.mimo-rozsahu',
  'tema.privela-kategorii',
  'tema.kategorie-chybaju',
  'tema.kontrast-nedosiahnutelny',
  'tema.privela-chyb',
] as const);
export type KodChybyTemy = (typeof KODY_CHYB_TEMY)[number];

/** Chyba témy; `path` je JSON Pointer (RFC 6901), ako v ADR-0011. / A theme issue, shaped like ADR-0011 issues. */
export interface ChybaTemy {
  readonly path: string;
  readonly code: KodChybyTemy;
}

export type VysledokTemy =
  | { readonly ok: true; readonly tema: TemaSablony }
  | { readonly ok: false; readonly issues: readonly ChybaTemy[] };

// ——— Schéma ako dáta: popis každého poľa (typ, rozsah, predvolená hodnota). / The schema as data. ———
type Hodnota = string | number | boolean;
interface PoleVyber { readonly druh: 'vyber'; readonly hodnoty: readonly Hodnota[]; readonly predvolena: Hodnota }
interface PoleCislo {
  readonly druh: 'cislo';
  readonly min: number;
  readonly max: number;
  /** desatinné miesta (0 = celé číslo) / decimal places */
  readonly miesta: number;
  /** odtieň: 0 ≤ x < 360 / hue, upper bound excluded */
  readonly odtien: boolean;
  /** povolené slová namiesto čísla / words allowed instead of a number */
  readonly aj: readonly string[];
  readonly predvolena: number | string;
}
interface PoleObjekt { readonly druh: 'objekt'; readonly polia: Readonly<Record<string, Pole>>; readonly nullovy: boolean }
interface PoleZoznam { readonly druh: 'zoznam'; readonly polozka: PoleCislo; readonly max: number }
type Pole = PoleVyber | PoleCislo | PoleObjekt | PoleZoznam;

// Popisy sú záznamy bez prototypu: znečistený Object.prototype nezmení ich voľby (napr. `nullovy`).
// Descriptors have no prototype, so prototype pollution cannot switch on a flag such as `nullovy`.
const vyber = (hodnoty: readonly Hodnota[], predvolena: Hodnota): PoleVyber => zaznam({ druh: 'vyber', hodnoty, predvolena });
const ano = (predvolena: boolean): PoleVyber => vyber([false, true], predvolena);
const cislo = (min: number, max: number, miesta: number, predvolena: number | string, aj: readonly string[] = []): PoleCislo =>
  zaznam({ druh: 'cislo', min, max, miesta, odtien: false, aj: Object.freeze(aj), predvolena });
const odtien = (predvolena: number): PoleCislo =>
  zaznam({ druh: 'cislo', min: 0, max: 360, miesta: 2, odtien: true, aj: Object.freeze([]), predvolena });
const objekt = (polia: Record<string, Pole>, nullovy = false): PoleObjekt => zaznam({ druh: 'objekt', polia: zaznam(polia), nullovy });
const V = VOLBY_TEMY;

const POLIA_TEMY: Readonly<Record<string, Pole>> = zaznam({
  charakter: vyber(V.charakter, 'vyvazena'),
  akcent: objekt({ odtien: odtien(42), sytost: cislo(0, 0.37, 3, 0.17), polarita: vyber(V.polarita, 'svetly-text') }),
  neutraly: objekt({ odtien: odtien(60), sytost: cislo(0, 0.04, 3, 0.008), odtienTextu: odtien(50), svetlostTextu: cislo(10, 30, 0, 25) }, true),
  kategorie: objekt({
    odtiene: zaznam({ druh: 'zoznam', polozka: odtien(0), max: MAX_KATEGORII }),
    sytost: cislo(0, 0.37, 3, 0.17),
  }),
  zaoblenie: objekt({ ovladac: cislo(0, 16, 0, 8, ['pilulka']), karta: cislo(0, 48, 0, 16), sekcia: cislo(0, 48, 0, 16), obrazok: cislo(0, 48, 0, 8) }),
  okraj: objekt({ hrubka: cislo(1, 4, 0, 1), farba: vyber(V.farbaOkraja, 'jemna') }),
  ciara: objekt({ sekcie: vyber(V.ciaraSekcii, 'ziadna') }),
  tien: vyber(V.tien, 'ziadny'),
  pohyb: objekt({ hover: vyber(V.hover, 'ziadny') }),
  hustota: cislo(0.85, 1.25, 2, 1),
  sirka: cislo(60, 90, 0, 72),
  ciel: objekt({ min: vyber(V.cielMin, 44) }),
  ikony: objekt({ hrubka: cislo(1.5, 3, 1, 2) }),
  pisma: objekt({
    nadpisy: objekt({
      rodina: vyber(V.rodinaNadpisov, 'rozhranie'),
      hrubka: vyber(V.hrubkaNadpisov, 700),
      velkePismena: ano(false),
      prestrkanie: cislo(-0.03, 0.05, 3, 0),
      // Pod 1,0 sa zrážajú diakritické znamienka nad veľkými písmenami. / Below 1.0 diacritics collide.
      riadkovanie: cislo(1, 1.3, 2, 1.15),
      mierka: vyber(V.mierkaNadpisov, 'normalna'),
    }),
    displej: ano(false),
    telo: objekt({ rodina: vyber(V.rodinaTela, 'rozhranie'), mierka: cislo(1, 1.2, 2, 1) }),
    meta: objekt({ rodina: vyber(V.rodinaMeta, 'rozhranie') }),
    nadtitulok: objekt({
      velkePismena: ano(false),
      prestrkanie: cislo(0, 0.25, 3, 0),
      farba: vyber(V.farbaNadtitulku, 'tlmeny'),
      styl: vyber(V.stylNadtitulku, 'text'),
    }),
    citat: objekt({ rodina: vyber(V.rodinaCitatu, 'kniha'), kurziva: ano(true) }),
    tlacidla: objekt({ hrubka: vyber(V.hrubkaTlacidiel, 700), velkePismena: ano(false), prestrkanie: cislo(0, 0.12, 3, 0) }),
  }),
  obrazky: objekt({ popis: vyber(V.popisObrazka, 'normalny'), ram: vyber(V.ramObrazka, 'ziadny') }),
  hlavicka: objekt({
    variant: vyber(V.variantHlavicky, 'jeden-riadok'),
    povrch: vyber(V.povrchHlavicky, 'stranka'),
    lista: objekt({ povrch: vyber(V.povrchHlavicky, 'tlmeny'), den: ano(false) }, true),
    aktivna: vyber(V.aktivnaPolozka, 'podciarknutie'),
    jazyky: vyber(V.jazyky, 'text'),
  }),
  pata: objekt({
    variant: vyber(V.variantPaty, 'stlpce'),
    stlpce: cislo(1, 4, 0, 3),
    povrch: vyber(V.povrchHlavicky, 'tlmeny'),
    dekor: vyber(V.dekorPaty, 'ziadny'),
    zaoblenieHore: ano(false),
  }),
});
const KLUCE_KORENA = Object.freeze(['schema', 'id', ...Object.keys(POLIA_TEMY)]);
const ID_TEMY = /^[a-z][a-z0-9-]{1,31}$/;

// ——— Overenie / Validation ———
const PRILIS_VELA_CHYB = Object.freeze(new Error('tema.privela-chyb'));
const chyba = (path: string, code: KodChybyTemy): ChybaTemy => zaznam({ path, code });

class Chyby {
  readonly zoznam: ChybaTemy[] = [];

  hlas(path: string, code: KodChybyTemy): undefined {
    if (this.zoznam.length >= LIMITY_TEMY.chyby) {
      this.zoznam.push(chyba('', 'tema.privela-chyb'));
      throw PRILIS_VELA_CHYB;
    }
    this.zoznam.push(chyba(path, code));
    return undefined;
  }
}

type Vstup = Readonly<Record<string, unknown>>;

/** Obyčajný objekt (ako z JSON.parse), nie pole. / A plain object such as JSON.parse creates. */
function akoObjekt(chyby: Chyby, hodnota: unknown, cesta: string): Vstup | undefined {
  const prototyp: unknown = typeof hodnota === 'object' && hodnota !== null ? Object.getPrototypeOf(hodnota) : undefined;
  if (Array.isArray(hodnota) || (prototyp !== Object.prototype && prototyp !== null)) return chyby.hlas(cesta, 'tema.nie-objekt');
  return hodnota as Vstup;
}

/** Každé vlastné pole sa prečíta raz; zdedené sa ignorujú, neznáme (aj symboly) sú chyba. / Reads own fields once. */
function nacitajPolia(chyby: Chyby, vstup: Vstup, cesta: string, povolene: readonly string[]): Map<string, unknown> {
  const polia = new Map<string, unknown>();
  for (const kluc of Reflect.ownKeys(vstup)) {
    if (typeof kluc === 'string' && povolene.includes(kluc)) polia.set(kluc, vstup[kluc]);
    else chyby.hlas(typeof kluc === 'string' && /^[A-Za-z0-9_$.-]{1,64}$/.test(kluc) ? `${cesta}/${kluc}` : cesta, 'tema.pole-nezname');
  }
  return polia;
}

function predvolena(pole: Pole): unknown {
  if (pole.druh === 'objekt') {
    return pole.nullovy ? null : zaznam(Object.fromEntries(Object.entries(pole.polia).map(([kluc, p]) => [kluc, predvolena(p)])));
  }
  return pole.druh === 'zoznam' ? Object.freeze([]) : pole.predvolena;
}

function citaj(chyby: Chyby, pole: Pole, hodnota: unknown, cesta: string): unknown {
  if (hodnota === undefined) return predvolena(pole);
  switch (pole.druh) {
    case 'vyber':
      return pole.hodnoty.includes(hodnota as Hodnota) ? hodnota : chyby.hlas(cesta, 'tema.hodnota-neplatna');
    case 'cislo':
      return citajCislo(chyby, pole, hodnota, cesta);
    case 'zoznam':
      return citajZoznam(chyby, pole, hodnota, cesta);
    case 'objekt': {
      if (hodnota === null && pole.nullovy) return null;
      const vstup = akoObjekt(chyby, hodnota, cesta);
      return vstup && zostav(chyby, pole.polia, nacitajPolia(chyby, vstup, cesta, Object.keys(pole.polia)), cesta);
    }
  }
}

/**
 * Číslo: konečné, v rozsahu a najviac s danými desatinnými miestami (presnosť zápisu v CSS). Výsledok je kanonický
 * (bez šumu plávajúcej čiarky a bez zápornej nuly). / A finite number in range with at most the allowed decimals.
 */
function citajCislo(chyby: Chyby, pole: PoleCislo, hodnota: unknown, cesta: string): unknown {
  if (typeof hodnota === 'string' && pole.aj.includes(hodnota)) return hodnota;
  if (typeof hodnota !== 'number') return chyby.hlas(cesta, 'tema.hodnota-neplatna');
  if (!Number.isFinite(hodnota)) return chyby.hlas(cesta, 'tema.cislo-neplatne');
  if (hodnota < pole.min - 1e-9 || hodnota > pole.max + 1e-9) return chyby.hlas(cesta, 'tema.mimo-rozsahu');
  const nasobok = 10 ** pole.miesta;
  const cele = Math.round(hodnota * nasobok);
  if (Math.abs(hodnota * nasobok - cele) > 1e-6) return chyby.hlas(cesta, 'tema.cislo-neplatne');
  const kanonicke = cele / nasobok + 0; // + 0 zmení −0 na 0 / turns −0 into 0
  return pole.odtien && kanonicke >= pole.max ? chyby.hlas(cesta, 'tema.mimo-rozsahu') : kanonicke;
}

function citajZoznam(chyby: Chyby, pole: PoleZoznam, hodnota: unknown, cesta: string): unknown {
  if (!Array.isArray(hodnota)) return chyby.hlas(cesta, 'tema.nie-zoznam');
  const dlzka = hodnota.length;
  if (dlzka > pole.max) return chyby.hlas(cesta, 'tema.privela-kategorii');
  const polozky: unknown[] = [];
  for (let i = 0; i < dlzka; i += 1) {
    // Prvok len ako vlastná vlastnosť: diera by čítala Object.prototype[i]. / Own elements only; a hole is an issue.
    const kde = `${cesta}/${i}`;
    polozky.push(Object.hasOwn(hodnota, i) ? citajCislo(chyby, pole.polozka, hodnota[i], kde) : chyby.hlas(kde, 'tema.pole-chyba'));
  }
  return Object.freeze(polozky);
}

function zostav(chyby: Chyby, polia: Readonly<Record<string, Pole>>, hodnoty: Map<string, unknown>, cesta: string): object {
  const vysledok: Record<string, unknown> = {};
  for (const [kluc, pole] of Object.entries(polia)) vysledok[kluc] = citaj(chyby, pole, hodnoty.get(kluc), `${cesta}/${kluc}`);
  return zaznam(vysledok);
}

function citajTemu(chyby: Chyby, vstup: unknown): TemaSablony | undefined {
  const koren = akoObjekt(chyby, vstup, '');
  if (!koren) return undefined;
  const polia = nacitajPolia(chyby, koren, '', KLUCE_KORENA);
  const schema = polia.get('schema');
  if (schema !== SCHEMA_TEMY) return chyby.hlas('/schema', schema === undefined ? 'tema.pole-chyba' : 'tema.schema-nepodporovana');
  const id = polia.get('id');
  if (id === undefined) chyby.hlas('/id', 'tema.pole-chyba');
  else if (typeof id !== 'string' || !ID_TEMY.test(id)) chyby.hlas('/id', 'tema.id-neplatne');
  const tema = zaznam({ schema: SCHEMA_TEMY, id, ...zostav(chyby, POLIA_TEMY, polia, '') }) as TemaSablony;
  // Pruh kategórií v päte potrebuje aspoň jednu kategóriu. / The category stripe needs at least one category.
  if (tema.pata?.dekor === 'pruh-kategorii' && tema.kategorie?.odtiene?.length === 0) chyby.hlas('/pata/dekor', 'tema.kategorie-chybaju');
  return tema;
}

/** Overené témy a ich farby (obrana do hĺbky ako `WeakSet` renderera, ADR-0011). / Parsed themes and colours. */
const OVERENE = new WeakMap<TemaSablony, { readonly farby: FarbyPovrchov; readonly roly: RolyPolarity }>();

/** Overenie s rolami akcentu – `roly` mení len test. / Validation with injectable accent roles (tests only). */
export function overTemu(vstup: unknown, roly: RolyPolarity): VysledokTemy {
  const chyby = new Chyby();
  let tema: TemaSablony | undefined;
  try {
    tema = citajTemu(chyby, vstup);
  } catch (vynimka) {
    // Getter alebo Proxy, ktorý vyhodí výnimku = odmietnutie. / Anything thrown while reading means reject.
    if (vynimka !== PRILIS_VELA_CHYB) chyby.zoznam.push(chyba('', 'tema.necitatelna'));
  }
  if (tema === undefined || chyby.zoznam.length > 0) return zaznam({ ok: false, issues: Object.freeze(chyby.zoznam) });
  let farby: FarbyPovrchov | null;
  try {
    farby = odvodFarby(tema, tema.akcent, roly);
  } catch {
    // Výnimka pri odvodení farieb = bezpečné odmietnutie, nikdy pád. / Any exception here rejects, never crashes.
    return zaznam({ ok: false, issues: Object.freeze([chyba('', 'tema.necitatelna')]) });
  }
  if (!farby) return zaznam({ ok: false, issues: Object.freeze([chyba('', 'tema.kontrast-nedosiahnutelny')]) });
  OVERENE.set(tema, zaznam({ farby, roly }));
  return zaznam({ ok: true, tema });
}

/**
 * Overí nedôveryhodnú tému (výsledok JSON.parse) a vráti novú, hlboko zmrazenú tému bez prototypov s doplnenými
 * predvolenými hodnotami, alebo zoznam chýb. Overí aj, že sa z nej dajú odvodiť farby. Nikdy nevyhodí výnimku.
 * Validates an untrusted theme; returns a deeply frozen theme with defaults filled in, or issues. Never throws.
 */
export function parseTemaSablony(vstup: unknown): VysledokTemy {
  return overTemu(vstup, ROLY_POLARITY);
}

/**
 * Farby všetkých povrchov a kategórií v štyroch témach. Akcent portálu (ADR-0012, len čísla) má prednosť pred
 * akcentom šablóny; neplatný alebo nesplniteľný sa odmietne a použije sa akcent šablóny (záznam v `upravy`).
 * Prijme len tému vrátenú funkciou `parseTemaSablony`. / Colours of every surface; the portal accent wins if valid.
 */
export function odvodPovrchy(tema: TemaSablony, akcentPortalu?: unknown): FarbyPovrchov {
  const overena = OVERENE.get(tema);
  if (!overena) throw new TypeError('Téma nie je overená funkciou parseTemaSablony. / Theme was not parsed.');
  if (akcentPortalu === undefined || akcentPortalu === null) return overena.farby;
  let akcent: Akcent | null;
  try {
    akcent = overAkcent(akcentPortalu);
  } catch {
    akcent = null;
  }
  const farby = akcent && odvodFarby(tema, akcent, overena.roly);
  if (farby) return farby;
  const upravy = [...overena.farby.upravy, zaznam({ druh: 'akcent-portalu-odmietnuty' as const })];
  return zaznam({ temy: overena.farby.temy, upravy: Object.freeze(upravy) });
}
