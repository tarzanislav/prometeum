// „Dnes v Prometeu“ (ADR-0019, body 5, 6 a 8): sekcia `dnes` (kalendárny list a plné zoznamy zdrojov v poradí),
// `pas-dnes` (prvá položka 1 – 4 zdrojov) a deň v hornej lište. Prázdny zdroj sa vynechá. Údaje sú len z vyberDna()
// (stráži checkContext), HTML len cez HtmlWriter; odpoveď na otázku je v <details> bez skriptu. Vlastný dátum
// variantu nesie vždy <time class="den-variantu"> (N2), aby ho brána vedela porovnať s dňom v manifeste.
// Today in Prometeum: the calendar leaf with full lists, the strip and the day in the top bar. Empty sources are left
// out, every value comes from vyberDna() and goes through HtmlWriter.
import { RenderError } from '../blocks/issues.ts';
import type { InlineContent } from '../blocks/model.ts';
import { fnv1a, jdn } from '../dnes/kalendar.ts';
import { udajLicencie, zdrojObrazka } from '../dnes/licencie.ts';
import type {
  AnekdotaDna,
  CitatDna,
  DatumUdalosti,
  DenneUdaje,
  DieloDna,
  DruhVyrocia,
  JazykTextu,
  MeninyDna,
  ObrazokDna,
  OtazkaDna,
  PamatnyDenDna,
  PranostikaDna,
  PrekladDna,
  PrislovieDna,
  RadaDna,
  VybranyText,
  VyrocieDna,
} from '../dnes/model.ts';
import { isLanguage } from '../languages.ts';
import type { MessageParams } from '../messages.ts';
import { dailyMessage } from '../messages/dnes.ts';
import type { DailyMessageKey } from '../messages/dnes.ts';
import type { DailySection, DailySource, TodaySection } from '../stranky/model.ts';
import type { SuborObrazka } from './kontext.ts';
import { moznostiAOdpoved } from './obsahove-sekcie.ts';
import { checkImage } from './overenie.ts';
import { cls } from './stav.ts';
import type { Attrs, Heading, Stav, Tag } from './stav.ts';
import {
  castiDna,
  datumText,
  denZo,
  dlhyDatum,
  inyDen,
  jednaBodka,
  nazovJazyka,
  poradove,
  rokText,
  rokVydania,
  strojovyDatum,
  uvedenieDiela,
  veta,
  zoznam,
} from './dnes-texty.ts';
import { typesetText } from './texty.ts';

function t(s: Stav, key: DailyMessageKey, params?: MessageParams): string {
  return dailyMessage(s.jazyk, key, params);
}

function jazykAttr(s: Stav, jazyk: JazykTextu): Attrs {
  return jazyk === s.jazyk ? [] : [['lang', jazyk]];
}

/** Text v jazyku z JAZYKY_TEXTOV; `lang` len pri inom jazyku stránky. / An element in any daily text language. */
function textV(s: Stav, tag: Tag, text: string, jazyk: JazykTextu, attrs: Attrs = []): void {
  s.out.open(tag, [...attrs, ...jazykAttr(s, jazyk)]);
  s.out.text(isLanguage(jazyk) ? typesetText(jazyk, text) : text);
  s.out.close(tag);
}

/** Hranica veršov v zápise na jednom riadku: „Prvý verš, / druhý verš“. / The verse separator of one-line quoting. */
const VERS = ' / ';

/** Výrok; verše zapísané s lomkou sú každý na svojom riadku. / A saying, with every verse on its own line. */
function vyrok(s: Stav, text: string, jazyk: JazykTextu): void {
  s.out.open('p', [cls('dnes-vyrok'), ...jazykAttr(s, jazyk)]);
  (isLanguage(jazyk) ? typesetText(jazyk, text) : text).split(VERS).forEach((vers, index) => {
    if (index > 0) s.out.empty('br');
    s.out.text(vers);
  });
  s.out.close('p');
}

/** Vnútorný text ADR-0011 v odseku. / Inline content in a paragraph. */
function obsah(s: Stav, text: VybranyText<InlineContent>, trieda: string, path: string): void {
  s.out.open('p', [cls(trieda), ...jazykAttr(s, text.jazyk)]);
  s.inline(text.text, isLanguage(text.jazyk) ? text.jazyk : s.jazyk, path);
  s.out.close('p');
}

// ——— Uvedenie prameňov a prekladov (bod 6) / Credits ———

/**
 * Uvedenie pod blokom: každý prameň a každá formulka o preklade raz; jazyky, z ktorých prekladala redakcia, sú v jednej
 * vete („Z nemčiny a z češtiny preložila…“). / Block credits: each source once, editorial translations in one sentence.
 */
class Uvedenie {
  readonly #s: Stav;
  readonly #diela = new Set<string>();
  readonly #redakciaZ = new Set<string>();
  readonly #vety = new Set<string>();

  constructor(s: Stav) {
    this.#s = s;
  }

  #dielo(dielo: DieloDna, skratene: boolean): void {
    const work = uvedenieDiela(dielo);
    this.#diela.add(skratene ? t(this.#s, 'daily.credit.abridged', { work }) : work);
    this.#prekladatel(dielo);
  }

  /** Starší voľný preklad „Preklad: X (rok)“; autor, ktorý prekladal sám seba, sa neopakuje. / An older translation. */
  #prekladatel(dielo: DieloDna): void {
    const meno = dielo.prekladatel?.meno;
    if (meno === undefined || dielo.autori.some((autor) => autor.meno === meno)) return;
    this.#vety.add(t(this.#s, 'daily.credit.translator', { name: `${meno}${rokVydania(dielo)}` }));
  }

  #preklad(preklad: PrekladDna, lenOsoby: boolean): void {
    const volny = preklad.druh === 'volny';
    const { prekladatel, sprostredkujuci } = preklad;
    const from = nazovJazyka(this.#s.jazyk, preklad.z, 'daily.languages.from');
    if (prekladatel !== 'redakcia') this.#vety.add(t(this.#s, volny ? 'daily.credit.personFree' : 'daily.credit.person', { from, name: prekladatel.meno }));
    else if (!lenOsoby && volny) this.#vety.add(t(this.#s, 'daily.credit.editorsFree'));
    else if (!lenOsoby) this.#redakciaZ.add(from);
    if (sprostredkujuci === undefined) return;
    this.#vety.add(t(this.#s, 'daily.credit.relay', { language: nazovJazyka(this.#s.jazyk, sprostredkujuci.jazyk), work: uvedenieDiela(sprostredkujuci.dielo) }));
    this.#prekladatel(sprostredkujuci.dielo);
  }

  /** Text s prameňom a prekladom. / A text with its source and translation. */
  text(text: VybranyText<unknown>): void {
    if (text.dielo !== undefined) this.#dielo(text.dielo, false);
    if (text.preklad !== undefined) this.#preklad(text.preklad, false);
  }

  /** Názov dňa či udalosti: redakčný preklad pomenovania sa neuvádza, menovaný prekladateľ vždy. / A title. */
  nazov(text: VybranyText): void {
    if (text.preklad !== undefined) this.#preklad(text.preklad, true);
  }

  /** Originál a jeho preklad; `pramen` = prameň originálu je uvedený inde (citát). / An original and its translation. */
  dvojica(original: VybranyText, preklad: VybranyText | undefined, pramen = false): void {
    if (original.dielo !== undefined) {
      if (pramen) this.#prekladatel(original.dielo);
      else this.#dielo(original.dielo, preklad?.preklad?.skratene === true);
    }
    if (preklad !== undefined) this.text(preklad);
  }

  zapis(): void {
    const diela = [...this.#diela];
    const zdroje = diela.length === 0 ? [] : [t(this.#s, diela.length === 1 ? 'daily.credit.source.one' : 'daily.credit.source.other', { works: diela.join('; ') })];
    const redakcia = this.#redakciaZ.size === 0 ? [] : [veta(t(this.#s, 'daily.credit.editors', { from: zoznam(this.#s.jazyk, [...this.#redakciaZ]) }))];
    const vety = [...zdroje, ...redakcia, ...this.#vety].map(jednaBodka);
    if (vety.length > 0) this.#s.textIn('p', vety.join(' '), undefined, [cls('dnes-uvedenie')]);
  }
}

// ——— Obrázok s popisom, ktorý sa nedá vypnúť (bod 6) / The image with its mandatory credit ———

function suborObrazka(s: Stav, obrazok: ObrazokDna, path: string): SuborObrazka {
  const resolve = s.k.suborDna;
  let subor: unknown;
  try {
    subor = resolve?.(obrazok.subor);
  } catch {
    throw new RenderError('image.resolverFailed', path);
  }
  const overeny = checkImage(subor, path);
  // Len objekt portálu a presne ten súbor, ktorý opisuje záznam. / Only a portal object with the recorded size.
  if (!overeny.src.startsWith('/o/') || overeny.sirka !== obrazok.sirka || overeny.vyska !== obrazok.vyska) throw new RenderError('image.sourceInvalid', path);
  return overeny;
}

/** „autor · licencia · zdroj“: licencia a adresy len z tabuľky jadra (dnes/licencie.ts). / author · licence · source */
function obrazokDna(s: Stav, obrazok: ObrazokDna, path: string): void {
  const { out } = s;
  const licencia = udajLicencie(obrazok.licencia);
  if (licencia === undefined) throw new RenderError('image.sourceInvalid', `${path}/licencia`);
  const { nazovDiela, uvedenie } = obrazok;
  const autor = uvedenie ?? obrazok.autor;
  // Text uvedenia zo zbierky má prednosť a názov diela v ňom už môže byť; meno autora názov nikdy nenahradí (N1).
  // The collection's own credit comes first and may already hold the title; an author's name never replaces it.
  const credit = nazovDiela === undefined || uvedenie?.includes(nazovDiela) === true ? autor : t(s, 'daily.image.titled', { title: nazovDiela, author: autor });
  out.open('figure', [cls('dnes-figura')]);
  s.img(suborObrazka(s, obrazok, `${path}/subor`), obrazok.alt.text, undefined, 'dnes-obraz');
  out.open('figcaption');
  out.text(`${typesetText(s.jazyk, obrazok.upravene === true ? t(s, 'daily.image.modified', { credit }) : credit)} · `);
  const nazov = licencia.nazov ?? t(s, 'daily.image.publicDomain');
  if (licencia.adresa === null) out.text(nazov);
  else {
    out.open('a', s.linkAttrs(licencia.adresa));
    out.text(nazov);
    out.close('a');
  }
  out.text(' · ');
  const zdroj = zdrojObrazka(obrazok.zbierka, obrazok.idSuboru);
  out.open('a', s.linkAttrs(zdroj.adresa));
  out.text(t(s, 'daily.image.source', { collection: zdroj.nazov }));
  out.close('a');
  out.close('figcaption');
  out.close('figure');
}

// ——— Výročia / Anniversaries ———

const VYROCIE = Object.freeze({
  narodenie: 'daily.birth',
  umrtie: 'daily.death',
  dielo: 'daily.work',
  historicka: 'daily.event',
} satisfies Record<DruhVyrocia, DailyMessageKey>);

/** Najviac toľko oblastí pri výročí. / At most this many fields per anniversary. */
const OBLASTI = 3;
/** Osoba bez úmrtia narodená najviac pred toľkými rokmi môže žiť. / A person born within these years may be alive. */
const NAJVYSSI_VEK = 120;

/** Rok udalosti; `<time>` len po Kr. a pri istom údaji. / The year of an event, machine-readable when certain. */
function cas(s: Stav, datum: DatumUdalosti, text: string): void {
  const strojovy = strojovyDatum(datum);
  if (strojovy === undefined) s.out.text(text);
  else s.textIn('time', text, undefined, [['datetime', strojovy]]);
}

/** Roky osoby alebo rok udalosti: 1826 – 1895, nar. 1950, 106 – 43 pred Kr. / Life years or the year of an event. */
function roky(s: Stav, v: VyrocieDna): void {
  const { out, jazyk } = s;
  const { narodenie: od, umrtie: po } = v.typ === 'osoba' ? v : {};
  out.open('span', [cls('dnes-roky')]);
  if (od !== undefined && po !== undefined) {
    const prelom = od.rok < 0 && po.rok > 0;
    cas(s, od, rokText(jazyk, od, prelom ? 'pred' : 'ziadny'));
    out.text(' – ');
    cas(s, po, rokText(jazyk, po, prelom ? 'po' : undefined));
  } else if (od !== undefined) cas(s, od, t(s, 'daily.born', { year: rokText(jazyk, od) }));
  else if (po !== undefined) cas(s, po, t(s, 'daily.died', { year: rokText(jazyk, po) }));
  else cas(s, v.datumUdalosti, rokText(jazyk, v.datumUdalosti));
  out.close('span');
}

/** Prvý deň gregoriánskeho kalendára; staršie juliánske dátumy sa nevysvetľujú. / The first Gregorian day. */
const REFORMA = jdn(1582, 10, 15);

/** Poznámky k dátumu: starý štýl, iný deň (29. 2.), neistý údaj. / Notes on the date of an anniversary. */
function poznamky(s: Stav, v: VyrocieDna, bezVeku: boolean): string[] {
  const { jazyk } = s;
  const d = v.datumUdalosti;
  if (bezVeku) return [t(s, 'daily.note.uncertain')];
  const vysledok: string[] = [];
  if (d.mesiac !== undefined && d.den !== undefined) {
    const den = denZo(v.datum);
    const date = datumText(jazyk, d);
    if (d.kalendar === 'juliansky' && jdn(d.rok, d.mesiac, d.den, 'juliansky') >= REFORMA) vysledok.push(t(s, 'daily.note.julian', { date }));
    else if (den.month !== d.mesiac || den.day !== d.den) vysledok.push(t(s, 'daily.note.exact', { date }));
  }
  if (d.neisty === true) vysledok.push(d.alternativa === undefined ? t(s, 'daily.note.uncertain') : t(s, 'daily.note.uncertainOther', { date: datumText(jazyk, d.alternativa) }));
  return vysledok.map(jednaBodka);
}

function vyrocia(s: Stav, polozky: readonly VyrocieDna[], m: Miesto): void {
  const { out } = s;
  const uvedenie = new Uvedenie(s);
  out.open('ul', [cls('dnes-vyrocia')]);
  polozky.forEach((v, index) => {
    const path = `/denne/vyrocia/${index}`;
    const obrazok = m.obrazok && index === 0 ? v.obrazok : undefined;
    // Neistý dátum narodenia osoby, ktorá môže žiť: vek ani rok sa neukáže (N5). / No age when the birth date of
    // a possibly living person is uncertain.
    const bezVeku = v.typ === 'osoba' && v.umrtie === undefined && v.datumUdalosti.neisty === true && v.n <= NAJVYSSI_VEK;
    out.open('li', [cls('dnes-vyrocie', v.zvyraznene && !bezVeku && 'dnes-okruhle', obrazok !== undefined && 'dnes-s-obrazom')]);
    if (obrazok !== undefined) obrazokDna(s, obrazok, `${path}/obrazok`);
    if (v.posun !== 0) kedy(s, v);
    out.open('p', [cls('dnes-kolke')]);
    if (bezVeku) out.text(t(s, VYROCIE[v.druh]));
    else {
      out.open('span', [cls('dnes-n', v.n > 999 && 'dnes-n-dlhe')]);
      out.text(poradove(s.jazyk, v.n));
      out.close('span');
      out.text(` ${t(s, VYROCIE[v.druh])}`);
    }
    out.close('p');
    out.open('p', [cls('dnes-meno')]);
    if (v.nazov !== undefined) textV(s, 'strong', v.nazov.text, v.nazov.jazyk);
    else textV(s, 'strong', v.meno ?? '', s.jazyk);
    if (!bezVeku) {
      out.text(' ');
      roky(s, v);
    }
    out.close('p');
    s.textIn('p', v.kategorie.slice(0, OBLASTI).map((k) => t(s, `daily.category.${k}`)).join(' · '), undefined, [cls('dnes-oblast')]);
    if (v.popis !== undefined) {
      obsah(s, v.popis, 'dnes-popis', `${path}/popis`);
      uvedenie.text(v.popis);
    }
    if (v.nazov !== undefined) uvedenie.nazov(v.nazov);
    const poznamka = poznamky(s, v, bezVeku);
    if (poznamka.length > 0) s.textIn('p', poznamka.join(' '), undefined, [cls('dnes-poznamka')]);
    out.close('li');
  });
  out.close('ul');
  uvedenie.zapis();
}

/** Vlastný deň doplnkovej položky (bez triedy den-variantu). / The own day of a fill-in item. */
function kedy(s: Stav, polozka: { readonly datum: string; readonly posun: number }): void {
  s.out.open('p', [cls('dnes-kedy')]);
  s.textIn('time', inyDen(s.jazyk, polozka.datum, polozka.posun), undefined, [['datetime', polozka.datum]]);
  s.out.close('p');
}

// ——— Meniny a významné dni / Name days and observances ———

function meniny(s: Stav, [m]: readonly MeninyDna[]): void {
  if (m === undefined) return;
  const uvedenie = new Uvedenie(s);
  if (m.mena.length > 0) s.textIn('p', zoznam(s.jazyk, m.mena), undefined, [cls('dnes-mena')]);
  if (m.sviatok !== undefined) {
    textV(s, 'p', m.sviatok.text, m.sviatok.jazyk, [cls(m.mena.length > 0 ? 'dnes-sviatok' : 'dnes-mena')]);
    uvedenie.nazov(m.sviatok);
  }
  uvedenie.zapis();
}

function vyznamneDni(s: Stav, polozky: readonly PamatnyDenDna[]): void {
  const uvedenie = new Uvedenie(s);
  s.out.open('ul', [cls('dnes-dni')]);
  for (const { nazov } of polozky) {
    s.out.open('li');
    textV(s, 'span', nazov.text, nazov.jazyk);
    s.out.close('li');
    uvedenie.nazov(nazov);
  }
  s.out.close('ul');
  uvedenie.zapis();
}

// ——— Pranostiky, príslovie, citát / Weather lore, proverb, quote ———

/** Text v jazyku stránky a pod ním originál s názvom jazyka. / The translation first, the original below it. */
function sOriginalom(s: Stav, { original, preklad }: { readonly original: VybranyText; readonly preklad?: VybranyText }): void {
  const hlavny = preklad ?? original;
  vyrok(s, hlavny.text, hlavny.jazyk);
  if (preklad === undefined) return;
  s.out.open('p', [cls('dnes-original')]);
  s.out.text(`${nazovJazyka(s.jazyk, original.jazyk)}: `);
  textV(s, 'span', original.text, original.jazyk);
  s.out.close('p');
}

function pranostiky(s: Stav, polozky: readonly PranostikaDna[]): void {
  const uvedenie = new Uvedenie(s);
  s.out.open('ul', [cls('dnes-pranostiky')]);
  for (const p of polozky) {
    s.out.open('li');
    if (p.druh === 'blizka') kedy(s, p);
    if (p.druh === 'obdobie') s.textIn('p', t(s, 'daily.season'), undefined, [cls('dnes-kedy')]);
    sOriginalom(s, p);
    s.out.close('li');
    uvedenie.dvojica(p.original, p.preklad);
  }
  s.out.close('ul');
  uvedenie.zapis();
}

function prislovie(s: Stav, [p]: readonly PrislovieDna[]): void {
  if (p === undefined) return;
  const uvedenie = new Uvedenie(s);
  sOriginalom(s, p);
  uvedenie.dvojica(p.original, p.preklad);
  uvedenie.zapis();
}

function citat(s: Stav, [c]: readonly CitatDna[]): void {
  if (c === undefined) return;
  const { out } = s;
  const uvedenie = new Uvedenie(s);
  out.open('figure', [cls('dnes-citat')]);
  out.open('blockquote');
  sOriginalom(s, c);
  out.close('blockquote');
  out.open('figcaption');
  s.textIn('span', c.rok === undefined ? c.autor.meno : `${c.autor.meno}, ${rokText(s.jazyk, { rok: c.rok, presnost: 'rok', kalendar: 'gregoriansky' })}`, undefined, [cls('dnes-autor')]);
  out.text(' ');
  s.textIn('span', c.preklad?.preklad?.skratene === true ? t(s, 'daily.credit.abridged', { work: c.pramen }) : c.pramen, undefined, [cls('dnes-pramen')]);
  out.close('figcaption');
  out.close('figure');
  uvedenie.dvojica(c.original, c.preklad, true);
  uvedenie.zapis();
}

// ——— Jazyková rada, otázka, anekdota / Language tip, question, anecdote ———

function rada(s: Stav, [r]: readonly RadaDna[]): void {
  if (r === undefined) return;
  const { out } = s;
  const uvedenie = new Uvedenie(s);
  out.open('dl', [cls('dnes-tvary')]);
  // Správny a nesprávny tvar rozlišuje slovo, nielen farba či prečiarknutie. / Words tell the forms apart.
  const skupina = (key: 'daily.tip.right' | 'daily.tip.wrong', trieda: string, tvary: readonly string[]): void => {
    if (tvary.length === 0) return;
    out.open('div', [cls(trieda)]);
    s.textIn('dt', t(s, key), undefined);
    for (const tvar of tvary) textV(s, 'dd', tvar, 'sk');
    out.close('div');
  };
  skupina('daily.tip.right', 'dnes-spravne', r.tvary.spravne);
  skupina('daily.tip.wrong', 'dnes-nespravne', r.tvary.nespravne);
  out.close('dl');
  obsah(s, r.vysvetlenie, 'dnes-text', '/denne/rada/vysvetlenie');
  uvedenie.text(r.vysvetlenie);
  uvedenie.zapis();
}

function otazka(s: Stav, [o]: readonly OtazkaDna[], m: Miesto): void {
  if (o === undefined) return;
  const { zadanie, odpoved, nespravne = [], vysvetlenie } = o.znenie;
  s.textIn('p', zadanie, undefined, [cls('dnes-zadanie')]);
  // Poradie možností neprezradí odpoveď a pre deň je stále rovnaké. / A stable order that does not give it away.
  const kluc = (moznost: string): number => fnv1a(`${o.id} ${m.datum} ${moznost}`);
  const moznosti = nespravne.length === 0 ? [odpoved] : [odpoved, ...nespravne].sort((a, b) => kluc(a) - kluc(b) || (a < b ? -1 : 1));
  moznostiAOdpoved(s, {
    moznosti: moznosti.map((value) => ({ value, lang: undefined })),
    spravna: moznosti.indexOf(odpoved),
    otvorena: nespravne.length === 0 ? t(s, 'daily.question.answer') : undefined,
    vysvetlenie: vysvetlenie === undefined ? undefined : () => obsah(s, { jazyk: s.jazyk, text: vysvetlenie, povod: 'vlastny' }, 'vysvetlenie', '/denne/otazka/vysvetlenie'),
  });
}

/** Údaj „Podľa:“ v dátach môže mať predponu; vo výstupe je raz a v jazyku stránky. / The prefix appears once. */
const PODLA = /^Podľa:\s*/;

function anekdota(s: Stav, [a]: readonly AnekdotaDna[]): void {
  if (a === undefined) return;
  const uvedenie = new Uvedenie(s);
  obsah(s, a.text, 'dnes-text', '/denne/anekdota/text');
  if (a.podla !== undefined) s.textIn('p', t(s, 'daily.anecdote.after', { source: a.podla.replace(PODLA, '') }), undefined, [cls('dnes-uvedenie')]);
  uvedenie.text(a.text);
  uvedenie.zapis();
}

// ——— Bloky podľa zdroja / Blocks by source ———

/** Kde sa blok vykresľuje. / Where a block is rendered. */
interface Miesto {
  readonly datum: string;
  /** obrázok len v sekcii `dnes` pri prvom výročí / an image only in `dnes`, with the first anniversary */
  readonly obrazok: boolean;
}

interface PripravenyBlok {
  readonly zdroj: DailySource;
  readonly nadpis: DailyMessageKey;
  readonly vykresli: (s: Stav, m: Miesto) => void;
}
/** Blok zdroja pre deň, alebo `undefined` = deň v ňom nič nemá. / A source's block, or undefined when empty. */
type Blok = (d: DenneUdaje, zdroj: DailySource, zdroje: readonly DailySource[], najviac: number) => PripravenyBlok | undefined;

function blok<T>(
  polozky: (d: DenneUdaje, zdroje: readonly DailySource[]) => readonly T[],
  nadpis: (vybrane: readonly T[]) => DailyMessageKey,
  vykresli: (s: Stav, vybrane: readonly T[], m: Miesto) => void,
): Blok {
  return (d, zdroj, zdroje, najviac) => {
    const vybrane = polozky(d, zdroje).slice(0, najviac);
    return vybrane.length === 0 ? undefined : { zdroj, nadpis: nadpis(vybrane), vykresli: (s, m) => vykresli(s, vybrane, m) };
  };
}
const jedna = <T>(polozka: T | null): readonly T[] => (polozka === null ? [] : [polozka]);

/** Názov dňa na porovnanie: bez veľkosti písmen a dodatku v zátvorke („… (Dušičky)“). / A day's name to compare. */
const nazovDna = (text: string): string => (text.split(' (')[0] ?? '').toLowerCase();

/** Sviatok, ktorý už ukazujú meniny (deň bez mena), sa medzi významnými dňami neopakuje. / No repeated holiday. */
function dniBezOpakovania(d: DenneUdaje, zdroje: readonly DailySource[]): readonly PamatnyDenDna[] {
  const sviatok = zdroje.includes('meniny') ? d.meniny?.sviatok?.text : undefined;
  return sviatok === undefined ? d.pamatneDni : d.pamatneDni.filter((den) => nazovDna(den.nazov.text) !== nazovDna(sviatok));
}

/** Úplná tabuľka zdrojov – zdroj bez vykreslenia neprejde kontrolou typov (audit S8). / Exhaustive over sources. */
export const DENNE_BLOKY = Object.freeze({
  'otazka-dna': blok((d) => jedna(d.otazka), () => 'daily.question', otazka),
  meniny: blok((d) => jedna(d.meniny), ([m]) => (m?.mena.length === 0 ? 'daily.holiday' : 'daily.nameDay'), meniny),
  'vyrocie-dna': blok((d) => d.vyrocia, (v) => (v.length === 1 ? 'daily.anniversary.one' : 'daily.anniversary.other'), vyrocia),
  'citat-dna': blok((d) => jedna(d.citat), () => 'daily.quote', citat),
  'pamatny-den': blok(dniBezOpakovania, (v) => (v.length === 1 ? 'daily.observance.one' : 'daily.observance.other'), vyznamneDni),
  'pranostika-dna': blok((d) => d.pranostiky, (v) => (v.length === 1 ? 'daily.lore.one' : 'daily.lore.other'), pranostiky),
  'prislovie-dna': blok((d) => jedna(d.prislovie), () => 'daily.proverb', prislovie),
  'rada-dna': blok((d) => jedna(d.rada), () => 'daily.tip', rada),
  'anekdota-tyzdna': blok((d) => jedna(d.anekdota), () => 'daily.anecdote', anekdota),
} satisfies Record<DailySource, Blok>);

function bloky(d: DenneUdaje, zdroje: readonly DailySource[], najviac: number): PripravenyBlok[] {
  return zdroje.flatMap((zdroj) => DENNE_BLOKY[zdroj](d, zdroj, zdroje, najviac) ?? []);
}

/** Má sekcia v tento deň čo ukázať? Bez denných údajov nikdy. / Does the section have anything to show? */
export function maDenne(s: Stav, section: TodaySection | DailySection): boolean {
  return s.k.denne !== null && bloky(s.k.denne, section.zdroje, 1).length > 0;
}

function zapisBloky(s: Stav, pripravene: readonly PripravenyBlok[], heading: Heading, miesto: Miesto): void {
  for (const { zdroj, nadpis, vykresli } of pripravene) {
    s.out.open('div', [cls('dnes-blok', `dnes-blok-${zdroj}`)]);
    s.textIn(heading, t(s, nadpis), undefined, [cls('dnes-nadpis')]);
    vykresli(s, miesto);
    s.out.close('div');
  }
}

function denneUdaje(s: Stav): DenneUdaje {
  // sectionAt() sekciu bez denných údajov nevykreslí. / Sections without daily data never get here.
  if (s.k.denne === null) throw new RenderError('context.invalid', '/denne');
  return s.k.denne;
}

/** `pas-dnes`: dátum a prvá položka každého zdroja. / The strip: the date and the first item of every source. */
export function pasDnes(s: Stav, section: TodaySection, _path: string, heading: Heading): void {
  const d = denneUdaje(s);
  s.out.open('p', [cls('dnes-datum')]);
  denVariantu(s, d);
  s.out.close('p');
  s.out.open('div', [cls('dnes-pas')]);
  zapisBloky(s, bloky(d, section.zdroje, 1), heading, { datum: d.datum, obrazok: false });
  s.out.close('div');
}

/** Zdroje, ktoré patria priamo na kalendárny list, ak nimi poradie začína. / Sources that may sit on the leaf. */
const NA_LISTE: readonly DailySource[] = ['meniny', 'pamatny-den'];

/**
 * `dnes`: kalendárny list s dátumom (a meninami či významnými dňami, ak nimi `zdroje` začínajú) a ostatné bloky
 * v poradí autora. / The calendar leaf with the date and the leading name days, then the other blocks in order.
 */
export function dnes(s: Stav, section: DailySection, _path: string, heading: Heading): void {
  const { out } = s;
  const d = denneUdaje(s);
  const vsetky = bloky(d, section.zdroje, Number.POSITIVE_INFINITY);
  const prvyMimo = vsetky.findIndex(({ zdroj }) => !NA_LISTE.includes(zdroj));
  const hranica = prvyMimo === -1 ? vsetky.length : prvyMimo;
  const miesto: Miesto = { datum: d.datum, obrazok: true };
  out.open('div', [cls('dnes')]);
  out.open('div', [cls('dnes-listok'), ['data-povrch', 'plocha']]);
  out.open('p', [cls('dnes-den')]);
  const [tyzdenny, cislo, mesiac] = castiDna(s.jazyk, denZo(d.datum));
  out.open('time', [cls('den-variantu'), ['datetime', d.datum]]);
  s.textIn('span', tyzdenny, undefined, [cls('dnes-tyzdenny')]);
  out.text(' ');
  s.textIn('span', cislo, undefined, [cls('dnes-cislo')]);
  out.text(' ');
  s.textIn('span', mesiac, undefined, [cls('dnes-mesiac')]);
  out.close('time');
  out.close('p');
  zapisBloky(s, vsetky.slice(0, hranica), heading, miesto);
  out.close('div');
  if (hranica < vsetky.length) {
    out.open('div', [cls('dnes-bloky')]);
    zapisBloky(s, vsetky.slice(hranica), heading, miesto);
    out.close('div');
  }
  out.close('div');
}

function denVariantu(s: Stav, d: DenneUdaje): void {
  s.textIn('time', dlhyDatum(s.jazyk, denZo(d.datum)), undefined, [cls('den-variantu'), ['datetime', d.datum]]);
}

/**
 * `lista.den` (ADR-0014): vo variante dňa dátum a meniny, inak odkaz na stránku so sekciou `dnes`, ak ju portál má;
 * inak nič. / The day in the top bar: date and name days in a day variant, otherwise a link to the daily page.
 */
export function denListy(s: Stav): void {
  const { out, k } = s;
  if (k.denne === null) {
    const { odkazDnes } = k;
    if (odkazDnes === undefined || odkazDnes === null) return;
    out.open('p', [cls('lista-den')]);
    out.open('a', [['href', odkazDnes], ...s.currentAttr(odkazDnes.split('#')[0] ?? '')]);
    out.text(typesetText(s.jazyk, t(s, 'daily.title')));
    out.close('a');
    out.close('p');
    return;
  }
  const m = k.denne.meniny;
  out.open('p', [cls('lista-den')]);
  denVariantu(s, k.denne);
  if (m !== null) {
    out.text(' · ');
    if (m.mena.length > 0) s.textIn('span', t(s, m.mena.length === 1 ? 'daily.nameDay.one' : 'daily.nameDay.other', { names: zoznam(s.jazyk, m.mena) }), undefined, [cls('lista-meniny')]);
    else if (m.sviatok !== undefined) textV(s, 'span', m.sviatok.text, m.sviatok.jazyk, [cls('lista-meniny')]);
  }
  out.close('p');
}
