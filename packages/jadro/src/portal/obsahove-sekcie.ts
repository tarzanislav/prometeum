// Obsahové sekcie bez dotazov (ADR-0015, dodatok 22. 12. 2026): fakty a časová os, galéria, kvíz a rozvrh hodín.
// Bez JS: väčší obrázok je odkaz na súbor, odpoveď kvízu je v <details>. Význam nikdy nenesie len farba.
// Content sections without queries: facts and timeline, gallery, quiz and timetable. Script-free; colour is never
// the only carrier of meaning.
import type { FactsSection, FactsVariant, GallerySection, QuizSection, TableSection, TimetableCell } from '../stranky/model.ts';
import { cls } from './stav.ts';
import type { Attrs, Heading, Stav } from './stav.ts';
import type { Picked } from './texty.ts';

/** Úplná tabuľka variantov faktov (audit S8). / Exhaustive facts variants. */
export const FAKTY = Object.freeze({
  // Čísla: názov je popis hodnoty, nie nadpis. / Numbers: the label describes the value, it is not a heading.
  cisla: { trieda: 'fakty-cisla', poradie: false, dlha: 6, najdlhsia: 10 },
  // Časová os: poradie nesie význam (<ol>) a udalosti sú nadpisy. / Timeline: ordered, events are headings.
  'casova-os': { trieda: 'fakty-os', poradie: true, dlha: 9, najdlhsia: 9 },
} satisfies Record<FactsVariant, FactLook>);

interface FactLook {
  readonly trieda: string;
  readonly poradie: boolean;
  /** dlhšia hodnota než toľkoto znakov dostane menšie písmo / longer values get a smaller size */
  readonly dlha: number;
  readonly najdlhsia: number;
}

/** Stupeň písma podľa dĺžky hodnoty (napr. „4. st. pred n. l.“). / The size step of a value by its length. */
function factSize(length: number, look: FactLook): string | false {
  if (length <= look.dlha) return false;
  return length > look.najdlhsia ? 'dlha najdlhsia' : 'dlha';
}

export function fakty(s: Stav, section: FactsSection, path: string, heading: Heading): void {
  const { out } = s;
  const look: FactLook = FAKTY[section.variant];
  const { trieda, poradie } = look;
  const list = poradie ? 'ol' : 'ul';
  out.open(list, [cls('fakty', trieda)]);
  section.polozky.forEach((item, index) => {
    out.open('li', [cls('fakt')]);
    const value = s.pick(item.hodnota);
    s.textIn('p', value.value, value.lang, [cls('fakt-hodnota', factSize(value.value.length, look))]);
    s.localized(poradie ? heading : 'p', item.nazov, [cls('fakt-nazov')]);
    if (item.popis !== undefined) s.content('p', item.popis, [cls('fakt-popis')], `${path}/polozky/${index}/popis`);
    out.close('li');
  });
  out.close(list);
}

export function galeria(s: Stav, section: GallerySection, path: string): void {
  const { out } = s;
  out.open('ul', [cls('galeria')]);
  section.polozky.forEach((item, index) => {
    const at = `${path}/polozky/${index}`;
    const image = item.obrazok;
    const file = s.resolve(image.subor, `${at}/obrazok/subor`);
    const alt = 'alt' in image ? s.pick(image.alt) : { value: '', lang: undefined };
    out.open('li', [cls('galeria-polozka')]);
    out.open('figure', [cls('galeria-figura')]);
    if (item.vacsi !== undefined) {
      // Adresu overí `resolve()` (len `/…` a https); verejnosť súboru stráži tlač (IDOR). / A checked public file.
      out.open('a', [cls('galeria-odkaz'), ...s.linkAttrs(s.resolve(item.vacsi, `${at}/vacsi`).src)]);
      s.img(file, alt.value, alt.lang, 'galeria-obraz');
      s.textIn('span', ` – ${s.say('portal.gallery.larger')}`, undefined, [cls('vizualne-skryte')]);
      s.icon('sipka', 'galeria-znak');
      out.close('a');
    } else s.img(file, alt.value, alt.lang, 'galeria-obraz');
    if (image.popis !== undefined || item.autor !== undefined) {
      out.open('figcaption');
      if (image.popis !== undefined) s.content('span', image.popis, [cls('galeria-popis')], `${at}/obrazok/popis`);
      if (item.autor !== undefined) {
        const author = s.pick(item.autor);
        out.open('span', [cls('galeria-autor')]);
        out.text(`${s.say('portal.gallery.author')} `);
        s.plain(author.value, author.lang);
        out.close('span');
      }
      out.close('figcaption');
    }
    out.close('figure');
    out.close('li');
  });
  out.close('ul');
}

/** Písmená možností (limit `questionOptions`). / Option letters. */
const LETTERS = 'ABCDEF';

export interface MoznostiAOdpoved {
  readonly moznosti: readonly Picked<string>[];
  /** index správnej možnosti od 0 / zero-based index of the correct option */
  readonly spravna: number;
  /** otázka bez možností: úvod odpovede („Odpoveď:“); zoznam ani písmeno sa nepíšu / an open question's answer label */
  readonly otvorena?: string | undefined;
  /** číslo otázky, ktoré rozlíši rovnaké tlačidlá / tells identical buttons apart */
  readonly cislo?: string;
  readonly vysvetlenie: (() => void) | undefined;
}

/** Možnosti a odpoveď v <details> bez skriptu – kvíz aj otázka dňa. / Options and a script-free answer. */
export function moznostiAOdpoved(s: Stav, { moznosti, spravna, otvorena, cislo, vysvetlenie }: MoznostiAOdpoved): void {
  const { out } = s;
  if (otvorena === undefined) {
    out.open('ul', [cls('moznosti')]);
    moznosti.forEach((text, position) => {
      out.open('li', [cls('moznost')]);
      out.open('span', [cls('pismeno')]);
      out.text(LETTERS.charAt(position));
      out.close('span');
      out.text(' ');
      s.textIn('span', text.value, text.lang);
      out.close('li');
    });
    out.close('ul');
  }
  out.open('details', [cls('odpoved')]);
  out.open('summary');
  out.text(s.say('portal.quiz.show'));
  if (cislo !== undefined) s.textIn('span', ` – ${s.say('portal.quiz.question', { number: cislo })}`, undefined, [cls('vizualne-skryte')]);
  out.close('summary');
  out.open('div', [cls('odpoved-telo'), ['data-povrch', 'akcent-plocha']]);
  const correct = moznosti[spravna] as Picked<string>;
  out.open('p', [cls('spravna')]);
  out.text(`${otvorena ?? s.say('portal.quiz.correct')} `);
  out.open('strong');
  if (otvorena === undefined) out.text(`${LETTERS.charAt(spravna)} – `);
  s.plain(correct.value, correct.lang);
  out.close('strong');
  out.close('p');
  vysvetlenie?.();
  out.close('div');
  out.close('details');
}

export function kviz(s: Stav, section: QuizSection, path: string, heading: Heading): void {
  const { out } = s;
  out.open('ol', [cls('kviz')]);
  section.otazky.forEach((question, index) => {
    const number = String(index + 1);
    out.open('li', [cls('otazka')]);
    out.open('span', [cls('cislo'), ['aria-hidden', 'true']]);
    out.text(number);
    out.close('span');
    out.open('div', [cls('otazka-telo')]);
    s.localized(heading, question.otazka, [cls('otazka-nazov')]);
    const { vysvetlenie } = question;
    moznostiAOdpoved(s, {
      moznosti: question.moznosti.map((option) => s.pick(option)),
      spravna: question.spravna,
      cislo: number,
      vysvetlenie: vysvetlenie === undefined ? undefined : () => s.content('p', vysvetlenie, [cls('vysvetlenie')], `${path}/otazky/${index}/vysvetlenie`),
    });
    out.close('div');
    out.close('li');
  });
  out.close('ol');
}

function timetableCell(s: Stav, cell: TimetableCell | null, path: string): void {
  const { out } = s;
  out.open('td');
  if (cell === null) {
    out.open('span', [cls('volno'), ['aria-hidden', 'true']]);
    out.text('–');
    out.close('span');
    s.textIn('span', s.say('portal.table.free'), undefined, [cls('vizualne-skryte')]);
  } else {
    s.checkCategory(cell.kategoria, `${path}/kategoria`);
    const surface: Attrs = [['data-povrch', cell.kategoria === undefined ? 'tlmeny' : `kat-${cell.kategoria}`]];
    out.open('div', [cls('rozvrh-bunka'), ...surface]);
    s.localized('span', cell.nazov, [cls('rozvrh-nazov')]);
    if (cell.poznamka !== undefined) {
      out.text(' ');
      s.localized('span', cell.poznamka, [cls('rozvrh-poznamka')]);
    }
    out.close('div');
  }
  out.close('td');
}

/** Rozvrh: skutočná tabuľka s hlavičkami stĺpcov aj riadkov; na úzkom displeji sa posúva a riadky ostanú pomenované. */
export function rozvrh(s: Stav, section: TableSection, path: string): void {
  const { out } = s;
  // Polia rozvrhu sú po parsePage() vždy prítomné. / Always present after parsePage().
  const columns = section.hlavicky as NonNullable<TableSection['hlavicky']>;
  const rows = section.riadky as NonNullable<TableSection['riadky']>;
  const captionId = s.nextId();
  out.open('div', [cls('tabulka-obal'), ['role', 'region'], ['aria-labelledby', captionId], ['tabindex', '0']]);
  out.open('table', [cls('tabulka', 'rozvrh', `stlpcov-${columns.length}`)]);
  out.open('caption', [['id', captionId]]);
  s.localized('span', section.popis, [cls('rozvrh-popis')]);
  out.close('caption');
  out.open('thead');
  out.open('tr');
  // Roh tabuľky nie je hlavička (WAI: tabuľky s dvoma hlavičkami). / The corner is an empty cell, not a header.
  out.open('td');
  out.close('td');
  for (const column of columns) s.localized('th', column, [['scope', 'col']]);
  out.close('tr');
  out.close('thead');
  out.open('tbody');
  rows.forEach((row, index) => {
    out.open('tr');
    out.open('th', [['scope', 'row']]);
    s.localized('span', row.nazov, [cls('rozvrh-riadok')]);
    if (row.cas !== undefined) {
      out.text(' ');
      s.localized('span', row.cas, [cls('rozvrh-cas')]);
    }
    out.close('th');
    row.bunky.forEach((cell, at) => timetableCell(s, cell, `${path}/riadky/${index}/bunky/${at}`));
    out.close('tr');
  });
  out.close('tbody');
  out.close('table');
  out.close('div');
}
