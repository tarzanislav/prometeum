// Povrchy a kategórie témy šablóny: odvodenie farieb pre štyri témy a kontrola kontrastu (ADR-0014).
// Surfaces and categories of a template theme. Every surface is a full set of the 20 semantic colour tokens
// for a `[data-povrch]` subtree, derived from numbers only and checked in all four themes by the ADR-0012 rules.
import { maxSytost, oklch, vGamute, type Oklch } from './farby.ts';
import {
  FAREBNE_TOKENY, ROLY, TEMY_ID, ZAKLAD, jeTmava, jeVysokyKontrast, odvodTemu, skontrolujTemu,
  type Akcent, type FarebnyToken, type RolyAkcentu, type Tema, type TemaId, type ZakladTemy,
} from './temy.ts';
import { nemenne, zaznam } from './zaznam.ts';

/** Najviac odtieňov kategórií v téme. / Maximum number of category hues in a theme. */
export const MAX_KATEGORII = 8;

/**
 * Povrchy = hodnoty `data-povrch`; spoločná zmluva s modelom stránky – mená sa nemenia bez dohody (ADR-0014).
 * `kat-N` platí len pre N < počet kategórií témy. / Surface names shared with the page model.
 */
export const POVRCHY = Object.freeze([
  'stranka', 'plocha', 'tlmeny', 'akcent-plocha', 'akcent', 'tmavy', 'varovanie',
  'kat-0', 'kat-1', 'kat-2', 'kat-3', 'kat-4', 'kat-5', 'kat-6', 'kat-7',
] as const);
export type Povrch = (typeof POVRCHY)[number];
type PovrchKategorie = Extract<Povrch, `kat-${string}`>;

/** Text na akcentovej výplni vo svetlej téme. / Text colour on the accent fill in the light theme. */
export const POLARITY = Object.freeze(['svetly-text', 'tmavy-text'] as const);
export type Polarita = (typeof POLARITY)[number];

/** Neutrály šablóny (namiesto Prometeovho ohňa). / Template neutrals replacing the default warm ash. */
export interface Neutraly {
  /** Odtieň pozadí, plôch a okrajov. / Hue of backgrounds and borders. */
  readonly odtien: number;
  /** Sýtosť pozadia svetlej témy; ostatné neutrály v pomere Prometeovho ohňa. / Chroma of the light page. */
  readonly sytost: number;
  readonly odtienTextu: number;
  /** Svetlosť textu (%) vo svetlých témach; vysoký kontrast ju nezosvetlí. / Light-theme text lightness. */
  readonly svetlostTextu: number;
}

/** Farebná časť témy šablóny (podmnožina `TemaSablony`). / The colour part of a template theme. */
export interface ParametreFarieb {
  readonly akcent: Akcent & { readonly polarita: Polarita };
  readonly neutraly: Neutraly | null;
  readonly kategorie: { readonly odtiene: readonly number[]; readonly sytost: number };
}

/** Tokeny každého povrchu jednej témy; `kat-N` len pre existujúce kategórie. / Tokens of each surface. */
export type PovrchyTemy = Readonly<Partial<Record<Povrch, Tema>>>;

/** Automatická úprava (sýtosť znížená kvôli kontrastu) alebo odmietnutý akcent portálu. / An adjustment. */
export type Uprava =
  | {
    readonly druh: 'sytost';
    readonly tema: TemaId;
    readonly ciel: 'akcent' | 'neutraly' | PovrchKategorie;
    readonly z: number;
    readonly na: number;
  }
  | { readonly druh: 'akcent-portalu-odmietnuty' };

export interface FarbyPovrchov {
  readonly temy: Readonly<Record<TemaId, PovrchyTemy>>;
  readonly upravy: readonly Uprava[];
}

export type RolyPolarity = Readonly<Record<Polarita, Readonly<Record<TemaId, RolyAkcentu>>>>;

/**
 * Roly akcentu podľa polarity. `tmavy-text` mení len svetlú tému (svetlejšia výplň L 61 s tmavým textom):
 * tmavé témy majú tmavý text na akcente vždy (ADR-0012) a vysoký kontrast by pri opačnej polarite 7 : 1 nesplnil.
 * Accent roles per polarity; only the light theme changes, high contrast cannot reach 7 : 1 the other way.
 */
export const ROLY_POLARITY: RolyPolarity = nemenne({
  'svetly-text': ROLY,
  'tmavy-text': { ...ROLY, svetla: { ...ROLY.svetla, akcent: [61, 1] as const } },
});
const TMAVY_TEXT_NA_AKCENTE = oklch(16, 0.02, 45);

const POZADIA_NEUTRALOV = ['pozadie', 'plocha', 'plocha-tlmena', 'okraj', 'okraj-ovladac'] as const;
const TEXTY_NEUTRALOV = ['text', 'text-tlmeny', 'akcent-na'] as const;
const SYTOST_POZADIA = ZAKLAD.svetla.pozadie.c;
// Na akcentovom páse má všetko popredie farbu textu na akcente; tlačidlo je obrátené (výplň = text pásu).
// On the accent band every foreground takes the on-accent colour; the button is inverted.
const POPREDIE_PASU: readonly FarebnyToken[] = nemenne([
  'text', 'text-tlmeny', 'odkaz', 'okraj', 'okraj-ovladac', 'akcent', 'zameranie', 'uspech', 'varovanie', 'chyba',
]);
/** Tmavý povrch = plocha tmavej témy (vo svetlých témach ich tmavý náprotivok). / The dark surface's theme. */
const TMAVY_NAPROTIVOK: Readonly<Record<TemaId, TemaId>> = nemenne({
  svetla: 'tmava', tmava: 'tmava', kontrast: 'kontrast-tmava', 'kontrast-tmava': 'kontrast-tmava',
});
// Sýtosť sa pri nesplnenom kontraste znižuje v 10 krokoch až po sivú (ako prisposobTemy, ADR-0012).
const KROKY = 10;

/** Farba presne v tvare, v akom ju zapíše CSS, so sýtosťou obmedzenou gamutom. / CSS-exact, gamut-limited colour. */
function farba(percent: number, c: number, h: number): Oklch {
  const l = Math.round(Math.min(100, Math.max(0, percent)) * 100) / 100;
  return oklch(l, Math.min(Math.round(c * 1000) / 1000, maxSytost(l / 100, h)), h);
}

function sytostKroku(sytost: number, krok: number): number {
  return Math.round(((sytost * krok) / KROKY) * 1000) / 1000;
}

/** Spĺňa povrch gamut a všetky dvojice ADR-0012 (vysoký kontrast 7 : 1)? / Gamut and every ADR-0012 pair. */
export function povrchVyhovuje(povrch: Tema, id: TemaId): boolean {
  return FAREBNE_TOKENY.every((token) => vGamute(povrch[token])) && skontrolujTemu(povrch, jeVysokyKontrast(id)).length === 0;
}

function zakladTemy(id: TemaId, polarita: Polarita, neutraly: Neutraly | null): ZakladTemy {
  const zaklad = polarita === 'tmavy-text' && id === 'svetla' ? { ...ZAKLAD.svetla, 'akcent-na': TMAVY_TEXT_NA_AKCENTE } : ZAKLAD[id];
  if (!neutraly) return zaklad;
  const vysledok: Record<keyof ZakladTemy, Oklch> = { ...zaklad };
  for (const token of POZADIA_NEUTRALOV) {
    const { l, c } = zaklad[token];
    vysledok[token] = farba(l * 100, (c * neutraly.sytost) / SYTOST_POZADIA, neutraly.odtien);
  }
  for (const token of TEXTY_NEUTRALOV) vysledok[token] = farba(zaklad[token].l * 100, zaklad[token].c, neutraly.odtienTextu);
  if (!jeTmava(id)) {
    const svetlost = jeVysokyKontrast(id) ? Math.min(neutraly.svetlostTextu, zaklad.text.l * 100) : neutraly.svetlostTextu;
    vysledok.text = farba(svetlost, zaklad.text.c, neutraly.odtienTextu);
  }
  return vysledok;
}

const naPovrchu = (tema: Tema, pozadie: Oklch): Tema => ({ ...tema, pozadie });

/** Akcentový pás: pozadie = výplň akcentu, popredie = text na akcente. / The accent band surface. */
function akcentovyPas(tema: Tema): Tema {
  const vypln = tema.akcent;
  const popredie = tema['akcent-na'];
  // Zvýraznenie a výber: tón výplne posunutý od popredia – kontrast s textom tým len stúpne.
  // Highlight and selection: the fill shifted away from the foreground, which only raises contrast.
  const ton = farba(vypln.l * 100 + (popredie.l > vypln.l ? -12 : 12), vypln.c, vypln.h);
  const pas = Object.fromEntries(FAREBNE_TOKENY.map((token) => [token, vypln])) as Record<FarebnyToken, Oklch>;
  for (const token of POPREDIE_PASU) pas[token] = popredie;
  return { ...pas, zvyraznenie: ton, vyber: ton };
}

/** Povrchy, ktoré závisia od akcentu témy. / Surfaces that depend on the theme accent. */
function povrchyAkcentu(tema: Tema): [Povrch, Tema][] {
  return [
    ['stranka', tema],
    ['plocha', naPovrchu(tema, tema.plocha)],
    ['tlmeny', naPovrchu(tema, tema['plocha-tlmena'])],
    ['akcent-plocha', naPovrchu(tema, tema['akcent-plocha'])],
    ['akcent', akcentovyPas(tema)],
    ['varovanie', naPovrchu(tema, tema['varovanie-plocha'])],
  ];
}

interface ZakladVysledku {
  readonly tema: Tema;
  readonly povrchy: [Povrch, Tema][];
}

/** Povrch kategórie = povrch `akcent-plocha` témy, ktorej akcent má odtieň kategórie. / A category surface. */
function odvodKategoriu(id: TemaId, zaklad: ZakladTemy, roly: RolyAkcentu, odtien: number, sytost: number): [Tema, number] | null {
  for (let krok = KROKY; krok >= 0; krok--) {
    const s = sytostKroku(sytost, krok);
    const tema = odvodTemu(zaklad, roly, { odtien, sytost: s });
    const povrch = naPovrchu(tema, tema['akcent-plocha']);
    if (povrchVyhovuje(povrch, id)) return [povrch, s];
  }
  return null;
}

/** Akcent a kategórie nad danými neutrálmi; úpravy pridá len pri úspechu. / Accent and categories over given neutrals. */
function skusNeutraly(id: TemaId, p: ParametreFarieb, akcent: Akcent, roly: RolyAkcentu, zaklad: ZakladTemy, upravy: Uprava[]): ZakladVysledku | null {
  for (let krok = KROKY; krok >= 0; krok--) {
    const sytost = sytostKroku(akcent.sytost, krok);
    const tema = odvodTemu(zaklad, roly, { odtien: akcent.odtien, sytost });
    const povrchy = povrchyAkcentu(tema);
    if (!povrchy.every(([, povrch]) => povrchVyhovuje(povrch, id))) continue;
    const nove: Uprava[] = krok < KROKY ? [zaznam({ druh: 'sytost', tema: id, ciel: 'akcent', z: akcent.sytost, na: sytost })] : [];
    for (const [i, odtien] of p.kategorie.odtiene.entries()) {
      const kategoria = odvodKategoriu(id, zaklad, roly, odtien, p.kategorie.sytost);
      // Kategória nevyhovie ani sivá: skúsia sa menej sýte neutrály. / Not even grey: try less saturated neutrals.
      if (!kategoria) return null;
      const povrch = `kat-${i}` as PovrchKategorie;
      if (kategoria[1] < p.kategorie.sytost) nove.push(zaznam({ druh: 'sytost', tema: id, ciel: povrch, z: p.kategorie.sytost, na: kategoria[1] }));
      povrchy.push([povrch, kategoria[0]]);
    }
    upravy.push(...nove);
    return { tema, povrchy };
  }
  return null;
}

function odvodZaklad(id: TemaId, p: ParametreFarieb, akcent: Akcent, roly: RolyAkcentu, upravy: Uprava[]): ZakladVysledku | null {
  // Sýtosť neutrálov (`neutraly.sytost`) sa pri neúspechu akcentu alebo kategórie znižuje v 10 krokoch až po sivé
  // pozadia; pri každom kroku sa znova skúsi celý rad akcentu a kategórií. Úprava tak vždy zodpovedá platnej hodnote
  // parametra. Svetlosti, polarita a odtieň textu sa nemenia. / Neutral chroma steps down to grey backgrounds.
  const z = p.neutraly?.sytost ?? 0;
  for (let n = KROKY; n >= (p.neutraly ? 0 : KROKY); n--) {
    const neutraly = p.neutraly && { ...p.neutraly, sytost: sytostKroku(z, n) };
    const nove: Uprava[] = [];
    const vysledok = skusNeutraly(id, p, akcent, roly, zakladTemy(id, p.akcent.polarita, neutraly), nove);
    if (!vysledok) continue;
    if (neutraly && n < KROKY) upravy.push(zaznam({ druh: 'sytost', tema: id, ciel: 'neutraly', z, na: neutraly.sytost }));
    upravy.push(...nove);
    return vysledok;
  }
  return null;
}

/**
 * Odvodí tokeny každého povrchu a kategórie vo všetkých štyroch témach. Ak dvojica nesplní kontrast, zníži sýtosť
 * akcentu, kategórie alebo neutrálov až po sivú a zapíše úpravu; ak nevyhovie ani sivá, vráti `null`.
 * Derives every surface in all four themes, lowering chroma down to grey when needed; `null` if even grey fails.
 */
export function odvodFarby(p: ParametreFarieb, akcent: Akcent = p.akcent, roly: RolyPolarity = ROLY_POLARITY): FarbyPovrchov | null {
  const upravy: Uprava[] = [];
  const rolyTemy = roly[p.akcent.polarita];
  const zaklady = new Map<TemaId, ZakladVysledku>();
  for (const id of TEMY_ID) {
    const zaklad = odvodZaklad(id, p, akcent, rolyTemy[id], upravy);
    if (!zaklad) return null;
    zaklady.set(id, zaklad);
  }
  const temy: Partial<Record<TemaId, PovrchyTemy>> = {};
  for (const [id, { povrchy }] of zaklady) {
    const vsetky = new Map<Povrch, Tema>(povrchy);
    // Plocha tmavej témy prešla jej kontrolou (plocha je medzi PLOCHY), takže tmavý povrch vyhovuje konštrukciou.
    const tmava = (zaklady.get(TMAVY_NAPROTIVOK[id]) as ZakladVysledku).tema;
    vsetky.set('tmavy', naPovrchu(tmava, tmava.plocha));
    const tokeny = (povrch: Tema): Tema => zaznam(Object.fromEntries(FAREBNE_TOKENY.map((token) => [token, povrch[token]])) as Tema);
    temy[id] = zaznam(Object.fromEntries(POVRCHY.filter((meno) => vsetky.has(meno)).map((meno) => [meno, tokeny(vsetky.get(meno) as Tema)])));
  }
  return zaznam({ temy: zaznam(temy as Record<TemaId, PovrchyTemy>), upravy: Object.freeze(upravy) });
}
