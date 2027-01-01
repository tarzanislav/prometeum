// Vykreslenie sekcií stránky (ADR-0015); fakty, galéria, kvíz a rozvrh hodín sú v obsahove-sekcie.ts. Vzhľad určuje
// téma cez CSS: renderer zapisuje len štruktúru, triedy z hodnôt enumov a povrchy (`data-povrch`). Interaktivita bez
// JS (katalóg C2): ponuka a podrobnosti cez <details>, filtre, strany a mesiace kalendára ako odkazy na vytlačené
// stránky. `dnes` a `pas-dnes` (dnes.ts) sa bez denných údajov nevykreslia – nič sa nevymýšľa.
// Section renderers: structure, enum-derived classes and surfaces only; the theme stylesheet decides the look.
import { writeDocument } from '../blocks/document.ts';
import { RenderError } from '../blocks/issues.ts';
import { PAGE_LIMITS } from '../stranky/model.ts';
import type {
  Button,
  CalendarSection,
  CallSection,
  ColumnSection,
  ColumnsSection,
  ContactSection,
  FeatureSection,
  FeatureVariant,
  GridGaps,
  GridLayout,
  GridSection,
  IntroSection,
  IntroVariant,
  ListSection,
  ListVariant,
  Query,
  Section,
  SectionBase,
  SectionType,
  StepsSection,
  StepsVariant,
  TableSection,
  TableVariant,
  TextSection,
} from '../stranky/model.ts';
import { cardDate, cardImage, cardText, cardTitle, category, fromItem, fromResult, generatedCover, renderCard } from './karty.ts';
import type { Card } from './karty.ts';
import { dnes, maDenne, pasDnes } from './dnes.ts';
import type { NavigaciaDotazu, PolozkaDotazu } from './kontext.ts';
import { fakty, galeria, kviz, rozvrh } from './obsahove-sekcie.ts';
import { checkItems, checkNavigation } from './overenie.ts';
import { cls } from './stav.ts';
import type { Attrs, Heading, Stav, Tag } from './stav.ts';
import { daysInMonth, formatMonth, formatShortDate, formatSize, isoDate, list, parseDate, parseMonth, typesetText, weekday } from './texty.ts';

/** Miesto sekcie: na stránke alebo v skupine (bez vlastného rámu). / Where a section sits. */
type Place = 'page' | 'group';

/** Zdroj → limit výsledkov podľa typu sekcie (ADR-0015). / Result limits per section type. */
function limit(query: Query, max: number): number {
  return Math.min(query.pocet ?? max, max);
}

/** Výsledky dotazu s právami verejnosti, overené. / Query results, validated again. */
function results(s: Stav, query: Query, max: number, path: string): readonly PolozkaDotazu[] {
  const run = s.k.dotaz;
  let value: unknown;
  try {
    value = run(query);
  } catch {
    throw new RenderError('query.resultInvalid', path);
  }
  return checkItems(value, limit(query, max), s.k, path);
}

function navigation(s: Stav, query: Query, path: string): NavigaciaDotazu | null {
  const run = s.k.navigacia;
  let value: unknown;
  try {
    value = run(query);
  } catch {
    throw new RenderError('query.resultInvalid', path);
  }
  return checkNavigation(value, s.k, path);
}

/** Triedy spoločných prepínačov sekcie. / Classes of the shared section switches. */
function switches(section: SectionBase): (string | false)[] {
  return [
    section.rozostup !== undefined && section.rozostup !== 'normalny' && `rozostup-${section.rozostup}`,
    section.pismo !== undefined && `pismo-${section.pismo}`,
  ];
}

/**
 * Rám sekcie alebo skupiny: povrch na celú šírku (pás), alebo plocha v šírke obsahu; `ram` čiarou.
 * The frame of a section or group: a full-width band or a box within the content width.
 */
function framed(s: Stav, tag: Tag, frame: SectionBase, classes: (string | false | undefined)[], attrs: Attrs, inner: () => void, path: string): void {
  const { out } = s;
  if (frame.povrch !== undefined) s.checkSurface(frame.povrch, `${path}/povrch`);
  const band = frame.povrch !== undefined && frame.sirkaPozadia === 'cela';
  const box = (frame.povrch !== undefined && !band) || frame.ram !== undefined;
  const surface: Attrs = band && frame.povrch !== undefined ? [['data-povrch', frame.povrch]] : [];
  out.open(tag, [cls(...classes, band && 'pas'), ...attrs, ...surface]);
  out.open('div', [cls('obal')]);
  if (box) {
    const boxSurface: Attrs = !band && frame.povrch !== undefined ? [['data-povrch', frame.povrch]] : [];
    out.open('div', [cls('ramec', frame.ram !== undefined && `ram-${frame.ram}`), ...boxSurface]);
  }
  inner();
  if (box) out.close('div');
  out.close('div');
  out.close(tag);
}

function idAttrs(section: SectionBase): Attrs {
  return section.id === undefined ? [] : [['id', `s-${section.id}`]];
}

/** Hlavička sekcie: nadtitulok, nadpis, perex, odkaz. Vráti úroveň nadpisov položiek. / The section header. */
function sectionHeader(s: Stav, section: SectionBase, path: string, level: 'h1' | 'h2' = 'h2'): Heading {
  const { out } = s;
  const { nadtitulok, nadpis, perex, odkazHlavicky } = section;
  if (nadtitulok === undefined && nadpis === undefined && perex === undefined && odkazHlavicky === undefined) return 'h2';
  out.open('div', [cls('sekcia-hlavicka')]);
  out.open('div', [cls('sekcia-titulky')]);
  if (nadtitulok !== undefined) s.localized('p', nadtitulok, [cls('nadtitulok')]);
  if (nadpis !== undefined) s.localized(level, nadpis);
  if (perex !== undefined) s.content('p', perex, [cls('perex')], `${path}/perex`);
  out.close('div');
  if (odkazHlavicky !== undefined) s.link(odkazHlavicky.odkaz, odkazHlavicky.text, [cls('odkaz-hlavicky')], `${path}/odkazHlavicky/odkaz`);
  out.close('div');
  return nadpis === undefined ? 'h2' : 'h3';
}

function buttons(s: Stav, items: readonly Button[] | undefined, path: string): void {
  if (items === undefined) return;
  s.out.open('div', [cls('tlacidla')]);
  items.forEach((button, index) => {
    const kind = button.druh ?? (index === 0 ? 'hlavne' : 'vedlajsie');
    s.link(button.odkaz, button.text, [cls('tlacidlo', kind)], `${path}/${index}/odkaz`);
  });
  s.out.close('div');
}

function emptyList(s: Stav): void {
  s.textIn('p', s.say('portal.list.empty'), undefined, [cls('prazdne')]);
}

// ——— Typy sekcií / Section types ———

// Tabuľky variantov: nový variant bez položky neprejde kontrolou typov (audit S8); triedy majú pravidlá v portal.css.
// Exhaustive variant tables: a variant without an entry fails type checking; the classes are styled in portal.css.
export const UVODY = Object.freeze({
  jednoduchy: { trieda: 'uvod-jednoduchy', scena: false },
  delene: { trieda: 'uvod-delene', scena: false },
  periodikum: { trieda: 'uvod-periodikum', scena: false },
  // Obrázok pod nepriehľadným panelom – vlastný rám sekcie, scene(). / An image under an opaque panel.
  'na-pozadi': { trieda: 'uvod-na-pozadi', scena: true },
  typograficky: { trieda: 'uvod-typograficky', scena: false },
} satisfies Record<IntroVariant, { readonly trieda: string; readonly scena: boolean }>);

export const ROZVRHNUTIA = Object.freeze({
  rovnomerne: 'rozvrhnutie-rovnomerne',
  novinove: 'rozvrhnutie-novinove',
  'prva-velka': 'rozvrhnutie-prva-velka',
  mozaika: 'rozvrhnutie-mozaika',
} satisfies Record<GridLayout, string>);

export const MEDZERY_MRIEZKY = Object.freeze({
  normalne: false,
  ciary: 'medzery-ciary',
} satisfies Record<GridGaps, string | false>);

export const ZOZNAMY = Object.freeze({
  'riadky-miniatura': { trieda: 'zoznam-riadky-miniatura', miniatura: true },
  riadky: { trieda: 'zoznam-riadky', miniatura: false },
  oznamy: { trieda: 'zoznam-oznamy', miniatura: false },
} satisfies Record<ListVariant, { readonly trieda: string; readonly miniatura: boolean }>);

export const ZVYRAZNENIA = Object.freeze({
  velke: { trieda: 'zvyraznene-velke', velke: true },
  panel: { trieda: 'zvyraznene-panel', velke: false },
} satisfies Record<FeatureVariant, { readonly trieda: string; readonly velke: boolean }>);

export const KROKY = Object.freeze({
  'kroky-kruh': { trieda: 'kroky-kruh', ikona: false },
  'kroky-karty': { trieda: 'kroky-karty', ikona: true },
  rebricek: { trieda: 'kroky-rebricek', ikona: false },
} satisfies Record<StepsVariant, { readonly trieda: string; readonly ikona: boolean }>);

/** Dlhý nadpis alebo slovo typografického úvodu dostane menšie písmo. / Long titles or words get a smaller size. */
const LONG_TITLE = 32;
const LONG_WORD = 8;

/** Triedy veľkosti podľa textu, ktorý sa naozaj zobrazí; slovo delí len medzera a spojovník. / Size classes by text. */
function titleSize(s: Stav, section: IntroSection): (string | false)[] {
  const { value, lang } = s.pick(section.nadpis);
  const words = typesetText(lang ?? s.jazyk, value).split(/[ -]/);
  return [value.length > LONG_TITLE && 'dlhy-nadpis', words.some((word) => word.length > LONG_WORD) && 'dlhe-slovo'];
}

function uvod(s: Stav, section: IntroSection, path: string): void {
  const { out } = s;
  const variant = section.variant;
  out.open('div', [cls('uvod', UVODY[variant].trieda, section.obrazokStrana === 'vlavo' && 'obrazok-vlavo', section.pomer === '3:2' && 'pomer-3-2', ...(variant === 'typograficky' ? titleSize(s, section) : []))]);
  introText(s, section, path, [cls('uvod-text')]);
  if (section.obrazok !== undefined) s.pageImage(section.obrazok, 'uvod-obrazok', `${path}/obrazok`);
  out.close('div');
}

/**
 * Úvod `na-pozadi`: obrázok a na ňom panel s textom. Čitateľnosť nezávisí od obrázka – panel je nepriehľadný povrch
 * témy (`povrch`, predvolene `plocha`) s overeným kontrastom. V HTML je text prvý, obrázok pod panel posunie CSS.
 * An image with the text on an opaque theme surface, so contrast never depends on the image; text comes first.
 */
function scene(s: Stav, section: IntroSection, path: string): void {
  const { out } = s;
  const surface = section.povrch ?? 'plocha';
  s.checkSurface(surface, `${path}/povrch`);
  out.open('section', [cls('sekcia', 's-uvod', 'scena', section.sirkaPozadia === 'cela' && 'scena-cela', ...switches(section)), ...idAttrs(section)]);
  out.open('div', [cls('uvod', UVODY[section.variant].trieda)]);
  out.open('div', [cls('scena-panel')]);
  introText(s, section, path, [cls('uvod-text'), ['data-povrch', surface]]);
  out.close('div');
  if (section.obrazok !== undefined) s.pageImage(section.obrazok, 'uvod-obrazok', `${path}/obrazok`);
  out.close('div');
  out.close('section');
}

/** Texty úvodu: nadtitulok, h1, údaje vydania, podponuka, perex a tlačidlá. / The text part of an intro. */
function introText(s: Stav, section: IntroSection, path: string, attrs: Attrs): void {
  const { out } = s;
  out.open('div', attrs);
  if (section.nadtitulok !== undefined) s.localized('p', section.nadtitulok, [cls('nadtitulok')]);
  const title = s.pick(section.nadpis);
  out.open('h1', s.langAttr(title.lang));
  if (section.emblem !== undefined) s.icon(section.emblem, 'periodikum-emblem');
  s.plain(title.value, undefined);
  out.close('h1');
  if (section.vydanie !== undefined) s.localized('p', section.vydanie, [cls('vydanie')]);
  if (section.podponuka !== undefined) {
    out.open('nav', [cls('podponuka'), ['aria-label', s.say('portal.nav.section')]]);
    out.open('ul');
    section.podponuka.forEach((item, index) => {
      out.open('li');
      s.link(item.odkaz, item.text, [], `${path}/podponuka/${index}/odkaz`, true);
      out.close('li');
    });
    out.close('ul');
    out.close('nav');
  }
  if (section.perex !== undefined) s.content('p', section.perex, [cls('perex')], `${path}/perex`);
  buttons(s, section.tlacidla, `${path}/tlacidla`);
  if (section.odkazHlavicky !== undefined) {
    s.link(section.odkazHlavicky.odkaz, section.odkazHlavicky.text, [cls('odkaz-hlavicky')], `${path}/odkazHlavicky/odkaz`);
  }
  out.close('div');
}

/** Mriežka minSirka v krokoch po 20 px (CSS bez vložených štýlov). / minSirka rounded to 20 px steps. */
function minWidthClass(value: number | undefined): string | false {
  return value !== undefined && `min-${Math.round(value / 20) * 20}`;
}

function mriezka(s: Stav, section: GridSection, path: string, heading: Heading): void {
  const cards: Card[] =
    section.polozky !== undefined
      ? section.polozky.map((item, index) => fromItem(s, item, `${path}/polozky/${index}`))
      : results(s, section.dotaz as Query, PAGE_LIMITS.items, `${path}/dotaz`).map((item, index) => fromResult(item, `${path}/dotaz/${index}`));
  if (cards.length === 0) {
    emptyList(s);
    return;
  }
  s.out.open('ul', [cls('mriezka', `mriezka-${section.karta}`, ROZVRHNUTIA[section.rozvrhnutie ?? 'rovnomerne'], MEDZERY_MRIEZKY[section.medzery ?? 'normalne'], minWidthClass(section.minSirka), section.maxStlpcov !== undefined && `max-${section.maxStlpcov}`)]);
  for (const card of cards) renderCard(s, card, section.karta, heading);
  s.out.close('ul');
}

function filters(s: Stav, nav: NavigaciaDotazu | null): void {
  if (!nav?.filtre || nav.filtre.length === 0) return;
  const { out } = s;
  out.open('nav', [cls('filtre'), ['aria-label', s.say('portal.list.filter')]]);
  out.open('ul');
  for (const filter of nav.filtre) {
    out.open('li');
    out.open('a', [['href', filter.odkaz], ...(filter.aktivny ? ([['aria-current', 'page']] as Attrs) : [])]);
    s.plain(filter.nazov, filter.lang);
    out.open('span', [cls('pocet')]);
    out.text(` (${filter.pocet})`);
    out.close('span');
    out.close('a');
    out.close('li');
  }
  out.close('ul');
  out.close('nav');
}

function pages(s: Stav, nav: NavigaciaDotazu | null): void {
  const page = nav?.strana;
  if (page === undefined || page.pocet < 2) return;
  const { out } = s;
  out.open('nav', [cls('strankovanie'), ['aria-label', s.say('portal.list.pages')]]);
  if (page.novsie !== null) {
    out.open('a', [cls('tlacidlo', 'vedlajsie'), ['href', page.novsie], ['rel', 'prev']]);
    out.text(s.say('portal.list.newer'));
    out.close('a');
  }
  s.textIn('p', s.say('portal.list.page', { page: String(page.cislo), pages: String(page.pocet) }), undefined, [cls('strana')]);
  if (page.starsie !== null) {
    out.open('a', [cls('tlacidlo', 'vedlajsie'), ['href', page.starsie], ['rel', 'next']]);
    out.text(s.say('portal.list.older'));
    out.close('a');
  }
  out.close('nav');
}

function zoznam(s: Stav, section: ListSection, path: string, heading: Heading): void {
  const { out } = s;
  const items = results(s, section.dotaz, PAGE_LIMITS.queryCount, `${path}/dotaz`);
  const nav = section.filtre === true || section.strankovanie === true ? navigation(s, section.dotaz, `${path}/dotaz`) : null;
  if (section.filtre === true) filters(s, nav);
  if (items.length === 0) emptyList(s);
  else {
    const { trieda, miniatura } = ZOZNAMY[section.variant];
    out.open('ul', [cls('zoznam', trieda)]);
    items.forEach((item, index) => {
      const card = fromResult(item, `${path}/dotaz/${index}`);
      out.open('li', [cls('riadok', card.odkaz !== undefined && 'ma-odkaz')]);
      if (miniatura) {
        if (card.obrazok !== undefined) cardImage(s, card.obrazok, 'miniatura');
        else {
          out.open('div', [cls('miniatura'), ['data-povrch', category(card) ?? 'akcent-plocha'], ['aria-hidden', 'true']]);
          out.close('div');
        }
      }
      out.open('div', [cls('riadok-telo')]);
      if (card.datum !== undefined || card.stitok !== undefined) {
        out.open('p', [cls('meta')]);
        if (card.datum !== undefined) cardDate(s, card.datum);
        if (card.stitok !== undefined) {
          const kat = category(card);
          s.textIn('span', card.stitok.value, card.stitok.lang, [cls('stitok', 'cip'), ...(kat === undefined ? [] : ([['data-povrch', kat]] as Attrs))]);
        }
        out.close('p');
      }
      cardTitle(s, card, heading, 'riadok-nazov');
      if (card.popis !== undefined) cardText(s, 'p', card.popis, 'riadok-popis', `${card.path}/popis`);
      out.close('div');
      out.close('li');
    });
    out.close('ul');
  }
  if (section.strankovanie === true) pages(s, nav);
}

function zvyraznene(s: Stav, section: FeatureSection, path: string): void {
  const { out } = s;
  let card: Card | undefined;
  if (section.polozka !== undefined) card = fromItem(s, section.polozka, `${path}/polozka`);
  else {
    const [first] = results(s, section.dotaz as Query, 1, `${path}/dotaz`);
    if (first !== undefined) card = fromResult(first, `${path}/dotaz/0`);
  }
  const { trieda, velke: large } = ZVYRAZNENIA[section.variant];
  // Veľká verzia má hlavičku sekcie vedľa obrázka; panel nad položkou. / Header placement per variant.
  const header = (): Heading => sectionHeader(s, section, path);
  if (!large) header();
  if (card === undefined) {
    if (large) header();
    emptyList(s);
    return;
  }
  out.open('article', [cls('zvyraznene', trieda, card.obrazok === undefined && 'bez-obrazka')]);
  if (card.obrazok !== undefined) {
    const image = card.obrazok;
    const caption = section.polozka?.obrazok?.popis;
    if (large && caption !== undefined) {
      out.open('figure', [cls('zvyraznene-figura')]);
      cardImage(s, image, 'zvyraznene-obraz');
      s.content('figcaption', caption, [], `${path}/polozka/obrazok/popis`);
      out.close('figure');
    } else cardImage(s, image, large ? 'zvyraznene-obraz' : 'obalka-obraz');
  } else if (!large) {
    generatedCover(s, card, 'obalka-panel', true, () => s.textIn('p', card.nazov.value, card.nazov.lang, [cls('obalka-nazov')]));
  }
  out.open('div', [cls('zvyraznene-telo')]);
  const level: Heading = large ? header() : section.nadpis === undefined ? 'h2' : 'h3';
  if (large && card.stitok !== undefined) s.textIn('p', card.stitok.value, card.stitok.lang, [cls('stitok')]);
  // Bez roztiahnutia – zvýraznená položka má vlastné tlačidlo. / Not stretched: the feature has its own button.
  cardTitle(s, card, level, 'zvyraznene-nazov', false);
  if (card.podpis !== undefined && !large) s.textIn('p', card.podpis.value, card.podpis.lang, [cls('podpis')]);
  if (card.popis !== undefined) cardText(s, 'p', card.popis, large && section.iniciala === true ? 'zvyraznene-popis iniciala' : 'zvyraznene-popis', `${card.path}/popis`);
  if (card.podpis !== undefined && large) s.textIn('p', card.podpis.value, card.podpis.lang, [cls('podpis')]);
  if (card.datum !== undefined) cardDate(s, card.datum);
  if (section.tlacidlo !== undefined) buttons(s, [section.tlacidlo], `${path}/tlacidlo`);
  out.close('div');
  out.close('article');
}

export const TABULKY = Object.freeze({
  materialy,
  rozvrh,
} satisfies Record<TableVariant, (s: Stav, section: TableSection, path: string) => void>);

function tabulka(s: Stav, section: TableSection, path: string): void {
  TABULKY[section.variant ?? 'materialy'](s, section, path);
}

function materialy(s: Stav, section: TableSection, path: string): void {
  const { out } = s;
  // Polia variantu sú po parsePage() vždy prítomné. / Always present after parsePage().
  const columns = section.stlpce as NonNullable<TableSection['stlpce']>;
  const items = results(s, section.dotaz as Query, PAGE_LIMITS.queryCount, `${path}/dotaz`);
  const secondary = new Set(section.vedlajsie ?? []);
  const captionId = s.nextId();
  const caption = s.pick(section.popis);
  out.open('div', [cls('tabulka-obal'), ['role', 'region'], ['aria-labelledby', captionId], ['tabindex', '0']]);
  out.open('table', [cls('tabulka')]);
  s.textIn('caption', caption.value, caption.lang, [['id', captionId]]);
  out.open('thead');
  out.open('tr');
  for (const column of columns) {
    out.open('th', [cls(secondary.has(column) && 'vedlajsi'), ['scope', 'col']]);
    out.text(s.say(`portal.table.${column}`));
    out.close('th');
  }
  out.close('tr');
  out.close('thead');
  out.open('tbody');
  items.forEach((item) => {
    const lang = s.langAttr(item.lang);
    out.open('tr', lang);
    for (const column of columns) {
      const className = cls(secondary.has(column) && 'vedlajsi');
      if (column === 'nazov') {
        out.open('th', [className, ['scope', 'row']]);
        s.plain(item.nazov, undefined);
        out.close('th');
        continue;
      }
      out.open('td', [className]);
      const material = item.material;
      if (column === 'typ' && item.stitok !== undefined) s.plain(item.stitok, undefined);
      else if (column === 'predmet' && material?.predmet !== undefined) s.plain(material.predmet, undefined);
      else if (column === 'rocnik' && material?.rocnik !== undefined) s.plain(material.rocnik, undefined);
      else if (column === 'velkost' && material !== undefined) out.text(formatSize(s.jazyk, material.velkost));
      else if (column === 'subor') {
        out.open('a', [cls('tlacidlo-subor'), ...s.linkAttrs(item.odkaz)]);
        // Na úzkom displeji ostane len formát (ako vedľajší stĺpec). / Narrow screens show only the format.
        out.open('span', [cls('vedlajsi')]);
        out.text(`${s.say('portal.table.download')} `);
        out.close('span');
        out.open('span', [cls('vizualne-skryte')]);
        s.plain(`${item.nazov}, `, undefined);
        out.close('span');
        out.text(material?.format ?? '');
        out.close('a');
      } else out.text('–');
      out.close('td');
    }
    out.close('tr');
  });
  out.close('tbody');
  out.close('table');
  out.close('div');
  if (items.length === 0) emptyList(s);
}

function kalendar(s: Stav, section: CalendarSection, path: string): void {
  const { out } = s;
  const items = results(s, section.dotaz, 10, `${path}/dotaz`);
  const nav = navigation(s, section.dotaz, `${path}/dotaz`);
  const today = parseDate(s.k.datum) as NonNullable<ReturnType<typeof parseDate>>;
  const shown = parseMonth(nav?.mesiac?.mesiac) ?? { year: today.year, month: today.month };
  const monthName = formatMonth(s.jazyk, shown.year, shown.month);
  out.open('div', [cls('kalendar-mesiac')]);
  const arrow = (href: string | null | undefined, key: 'portal.calendar.previous' | 'portal.calendar.next', sign: string): void => {
    if (href === null || href === undefined) {
      out.open('span', [cls('mesiac-sipka', 'prazdna'), ['aria-hidden', 'true']]);
      out.close('span');
      return;
    }
    out.open('a', [cls('mesiac-sipka'), ['href', href], ['aria-label', s.say(key)]]);
    out.text(sign);
    out.close('a');
  };
  arrow(nav?.mesiac?.predchadzajuci, 'portal.calendar.previous', '‹');
  s.textIn('p', monthName, undefined, [cls('mesiac-nazov')]);
  arrow(nav?.mesiac?.nasledujuci, 'portal.calendar.next', '›');
  out.close('div');
  const events = new Set<number>();
  for (const item of items) {
    const date = parseDate(item.datum);
    if (date !== undefined && date.year === shown.year && date.month === shown.month) events.add(date.day);
  }
  out.open('table', [cls('kalendar-tabulka')]);
  s.textIn('caption', s.say('portal.calendar.caption', { month: monthName }), undefined, [cls('vizualne-skryte')]);
  out.open('thead');
  out.open('tr');
  const short = list(s.jazyk, 'date.weekdaysShort');
  const long = list(s.jazyk, 'date.weekdays');
  short.forEach((name, index) => {
    out.open('th', [['scope', 'col']]);
    out.open('span', [['aria-hidden', 'true']]);
    out.text(name);
    out.close('span');
    out.open('span', [cls('vizualne-skryte')]);
    out.text(long[index] ?? name);
    out.close('span');
    out.close('th');
  });
  out.close('tr');
  out.close('thead');
  out.open('tbody');
  const offset = weekday(shown.year, shown.month, 1);
  const days = daysInMonth(shown.year, shown.month);
  for (let cell = 0; cell < Math.ceil((offset + days) / 7) * 7; cell += 1) {
    if (cell % 7 === 0) out.open('tr');
    const day = cell - offset + 1;
    if (day < 1 || day > days) {
      out.open('td');
      out.close('td');
    } else if (events.has(day)) {
      out.open('td', [cls('podujatie')]);
      out.text(String(day));
      out.open('span', [cls('vizualne-skryte')]);
      out.text(` – ${s.say('portal.calendar.event')}`);
      out.close('span');
      out.close('td');
    } else {
      out.open('td');
      out.text(String(day));
      out.close('td');
    }
    if (cell % 7 === 6) out.close('tr');
  }
  out.close('tbody');
  out.close('table');
  out.open('p', [cls('legenda'), ['aria-hidden', 'true']]);
  out.open('span', [cls('znacka', 'podujatie')]);
  out.close('span');
  out.text(s.say('portal.calendar.legend'));
  out.close('p');
  if (items.length === 0) {
    emptyList(s);
    return;
  }
  out.open('ul', [cls('udalosti')]);
  items.forEach((item, index) => {
    const card = fromResult(item, `${path}/dotaz/${index}`);
    out.open('li', [cls('udalost', card.odkaz !== undefined && 'ma-odkaz')]);
    if (card.datum !== undefined) {
      out.open('time', [cls('udalost-datum'), ['datetime', isoDate(card.datum)]]);
      out.text(formatShortDate(s.jazyk, card.datum));
      out.close('time');
    }
    cardTitle(s, card, 'p', 'udalost-nazov');
    out.close('li');
  });
  out.close('ul');
}

function cislovanyZoznam(s: Stav, section: StepsSection, path: string, heading: Heading): void {
  const { out } = s;
  const { trieda, ikona } = KROKY[section.variant];
  out.open('ol', [cls('kroky', trieda)]);
  section.polozky.forEach((item, index) => {
    const card = fromItem(s, item, `${path}/polozky/${index}`);
    out.open('li', [cls('krok', card.odkaz !== undefined && 'ma-odkaz')]);
    out.open('span', [cls('cislo'), ['aria-hidden', 'true']]);
    out.text(String(index + 1));
    out.close('span');
    if (ikona && card.ikona !== undefined) {
      out.open('span', [cls('krok-ikona'), ['data-povrch', category(card) ?? 'akcent-plocha']]);
      s.icon(card.ikona);
      out.close('span');
    }
    out.open('div', [cls('krok-telo')]);
    if (card.stitok !== undefined) s.textIn('p', card.stitok.value, card.stitok.lang, [cls('stitok')]);
    cardTitle(s, card, heading, 'krok-nazov');
    if (card.popis !== undefined) cardText(s, 'p', card.popis, 'krok-popis', `${card.path}/popis`);
    if (card.podpis !== undefined) s.textIn('p', card.podpis.value, card.podpis.lang, [cls('podpis')]);
    out.close('div');
    out.close('li');
  });
  out.close('ol');
}

function kontakt(s: Stav, section: ContactSection, path: string, heading: Heading): void {
  const { out } = s;
  const contact = s.k.web.kontakt;
  out.open('div', [cls('kontakt', section.pomer === '1:1' && 'pomer-1-1')]);
  out.open('div', [cls('kontakt-udaje'), ['data-povrch', 'plocha']]);
  if (section.hodiny !== undefined) {
    s.textIn(heading, s.say('portal.contact.hours'), undefined);
    out.open('dl', [cls('hodiny')]);
    for (const row of section.hodiny) {
      out.open('div');
      s.localized('dt', row.dni);
      s.localized('dd', row.cas);
      out.close('div');
    }
    out.close('dl');
  }
  if (section.miesto !== undefined) {
    s.textIn(heading, s.say('portal.contact.place'), undefined);
    s.localized('p', section.miesto, [cls('miesto')]);
  }
  if (contact?.adresa !== undefined) s.textIn('p', contact.adresa, undefined, [cls('adresa')]);
  if (contact?.telefon !== undefined) s.textIn('p', `${s.say('portal.contact.phone')}: ${contact.telefon}`, undefined);
  if (contact?.email !== undefined) {
    out.open('p');
    out.open('a', [['href', contact.email]]);
    out.text(contact.email.slice('mailto:'.length));
    out.close('a');
    out.close('p');
  }
  out.close('div');
  if (section.mapa !== undefined) {
    out.open('div', [cls('kontakt-mapa'), ['data-povrch', 'plocha']]);
    s.pageImage(section.mapa, 'mapa', `${path}/mapa`);
    out.close('div');
  }
  out.close('div');
}

function vyzva(s: Stav, section: CallSection, path: string): void {
  const { out } = s;
  out.open('div', [cls('vyzva')]);
  if (section.motiv !== undefined) {
    out.open('span', [cls('motiv', `m-${section.motiv}`), ['aria-hidden', 'true']]);
    out.close('span');
  }
  out.open('div', [cls('vyzva-text')]);
  sectionHeader(s, section, path);
  if (section.text !== undefined) s.content('p', section.text, [cls('vyzva-popis')], `${path}/text`);
  out.close('div');
  buttons(s, section.tlacidla, `${path}/tlacidla`);
  out.close('div');
}

function text(s: Stav, section: TextSection): void {
  const { value: document, lang } = s.pick(section.dokument);
  const resolveFile = (id: string): string => s.resolve(id, '/dokument').src;
  s.out.open('div', [cls('dokument'), ...s.langAttr(lang)]);
  s.out.append(writeDocument(document, { resolveFile }));
  s.out.close('div');
}

interface SectionRenderer<S extends Section> {
  /** spoločná hlavička sekcie pred telom (inak si ju typ píše sám) / write the shared section header first */
  readonly hlavicka: boolean;
  vykresli(s: Stav, section: S, path: string, heading: Heading): void;
}

/**
 * Telo sekcie podľa typu (bez rámu) – ako register SECTIONS: typ bez vykreslenia neprejde kontrolou typov (audit S8).
 * `dnes` a `pas-dnes` bez údajov dňa vynechá sectionAt(). / Section bodies by type; exhaustive over SectionType.
 */
export const VYKRESLENIE = Object.freeze({
  uvod: { hlavicka: false, vykresli: uvod },
  'pas-dnes': { hlavicka: true, vykresli: pasDnes },
  dnes: { hlavicka: true, vykresli: dnes },
  mriezka: { hlavicka: true, vykresli: mriezka },
  zoznam: { hlavicka: true, vykresli: zoznam },
  zvyraznene: { hlavicka: false, vykresli: zvyraznene },
  dvojstlpec: { hlavicka: true, vykresli: columns },
  tabulka: { hlavicka: true, vykresli: tabulka },
  kalendar: { hlavicka: true, vykresli: kalendar },
  'cislovany-zoznam': { hlavicka: true, vykresli: cislovanyZoznam },
  kontakt: { hlavicka: true, vykresli: kontakt },
  vyzva: { hlavicka: false, vykresli: vyzva },
  text: { hlavicka: true, vykresli: text },
  fakty: { hlavicka: true, vykresli: fakty },
  galeria: { hlavicka: true, vykresli: galeria },
  kviz: { hlavicka: true, vykresli: kviz },
} satisfies { readonly [T in SectionType]: SectionRenderer<Extract<Section, { readonly typ: T }>> });

function body(s: Stav, section: Section, path: string): void {
  const renderer: SectionRenderer<Section> = VYKRESLENIE[section.typ];
  renderer.vykresli(s, section, path, renderer.hlavicka ? sectionHeader(s, section, path) : 'h2');
}

function column(s: Stav, section: ColumnSection, path: string, side: boolean): void {
  const { out } = s;
  const tag: Tag = side ? 'aside' : 'section';
  // Bočný stĺpec je orientačný bod – pomenuje ho jeho nadpis. / The aside is a landmark named by its heading.
  const labelled: Attrs = side && section.nadpis !== undefined ? [['aria-label', s.pick(section.nadpis).value]] : [];
  if (section.povrch !== undefined) s.checkSurface(section.povrch, `${path}/povrch`);
  const box = section.povrch !== undefined || section.ram !== undefined;
  out.open(tag, [
    cls('sekcia', `s-${section.typ}`, 'stlpec', side ? 'bocny' : 'hlavny', box && 'ramec', section.ram !== undefined && `ram-${section.ram}`, ...switches(section)),
    ...idAttrs(section),
    ...(section.povrch === undefined ? [] : ([['data-povrch', section.povrch]] as Attrs)),
    ...labelled,
  ]);
  body(s, section, path);
  out.close(tag);
}

function columns(s: Stav, section: ColumnsSection, path: string): void {
  s.out.open('div', [cls('stlpce', `pomer-${section.pomer.replace(':', '-')}`, section.mobilPoradie === 'bocny-prvy' && 'bocny-prvy')]);
  column(s, section.hlavny, `${path}/hlavny`, false);
  column(s, section.bocny, `${path}/bocny`, true);
  s.out.close('div');
}

/** Sekcia bez rámu (v skupine). / A section without its own frame (inside a group). */
function bare(s: Stav, section: Section, path: string): void {
  s.out.open('section', [cls('sekcia', `s-${section.typ}`, ...switches(section)), ...idAttrs(section)]);
  body(s, section, path);
  s.out.close('section');
}

function sectionAt(s: Stav, section: Section, path: string, place: Place): void {
  if ((section.typ === 'pas-dnes' || section.typ === 'dnes') && !maDenne(s, section)) {
    // Bez údajov dňa sa nevykreslí; kotva ostane pre odkazy „#s-<id>“. / Not rendered without daily data.
    if (section.id !== undefined) {
      s.out.open('div', idAttrs(section));
      s.out.close('div');
      s.line();
    }
    return;
  }
  if (section.typ === 'uvod' && UVODY[section.variant].scena) {
    // Scéna nie je v skupine ani v ráme (overenie). / Validation keeps the scene out of groups and frames.
    scene(s, section, path);
    s.line();
    return;
  }
  if (place === 'group') {
    bare(s, section, path);
    return;
  }
  framed(s, 'section', section, ['sekcia', `s-${section.typ}`, ...switches(section)], idAttrs(section), () => body(s, section, path), path);
  s.line();
}

/**
 * Vykreslí všetky sekcie stránky; súvislé sekcie s rovnakou `skupina` zdieľajú rám prvej.
 * Renders all sections; contiguous sections of one group share the frame of the first one.
 */
export function renderSections(s: Stav, sections: readonly Section[]): void {
  let index = 0;
  while (index < sections.length) {
    const first = sections[index] as Section;
    const group = first.skupina;
    let end = index + 1;
    if (group !== undefined) while (end < sections.length && sections[end]?.skupina === group) end += 1;
    if (group === undefined || end - index === 1) {
      sectionAt(s, first, `/sekcie/${index}`, 'page');
      index = end;
      continue;
    }
    const start = index;
    framed(s, 'div', first, ['skupina'], [], () => {
      for (let at = start; at < end; at += 1) sectionAt(s, sections[at] as Section, `/sekcie/${at}`, 'group');
    }, `/sekcie/${start}`);
    s.line();
    index = end;
  }
}
