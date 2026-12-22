// Karty a položky: ručné položky stránky (`Item`) aj výsledky dotazov (`PolozkaDotazu`) sa prevedú na jeden tvar
// a vykreslia podľa variantu karty. Odkaz karty je na nadpise a CSS ho roztiahne na celú kartu (jedno zameranie).
// Cards: manual items and query results share one view model; the card link sits on the title and is stretched.
import type { InlineContent } from '../blocks/model.ts';
import type { Language } from '../languages.ts';
import type { GridCard, Icon, Item } from '../stranky/model.ts';
import type { PolozkaDotazu } from './kontext.ts';
import { Stav, cls } from './stav.ts';
import type { Attrs, Tag } from './stav.ts';
import { formatDate, isoDate, parseDate } from './texty.ts';
import type { CalendarDate, Picked } from './texty.ts';

/** Text karty: krátky text alebo vnútorný text stránky. / A card text: plain or inline content. */
export type CardText = { readonly kind: 'text'; readonly value: Picked<string> } | { readonly kind: 'content'; readonly value: Picked<InlineContent> };

export interface CardImage {
  readonly src: string;
  readonly sirka: number;
  readonly vyska: number;
  readonly alt: string;
  readonly lang: Language | undefined;
}

/** Spoločný tvar karty. / The shared card view model. */
export interface Card {
  readonly nazov: Picked<string>;
  readonly popis?: CardText;
  readonly stitok?: Picked<string>;
  readonly podpis?: Picked<string>;
  readonly odkaz?: string;
  readonly ikona?: Icon;
  readonly kategoria?: number;
  readonly obrazok?: CardImage;
  readonly datum?: CalendarDate;
  /** cesta pre chyby / error path */
  readonly path: string;
}

/** Ručná položka stránky → karta. / A manual page item as a card. */
export function fromItem(s: Stav, item: Item, path: string): Card {
  s.checkCategory(item.kategoria, `${path}/kategoria`);
  const image = item.obrazok;
  let obrazok: CardImage | undefined;
  if (image !== undefined) {
    const file = s.resolve(image.subor, `${path}/obrazok/subor`);
    const alt = 'alt' in image ? s.pick(image.alt) : { value: '', lang: undefined };
    obrazok = { ...file, alt: alt.value, lang: alt.lang };
  }
  return {
    nazov: s.pick(item.nazov),
    ...(item.popis !== undefined && { popis: { kind: 'content', value: s.pick(item.popis) } }),
    ...(item.stitok !== undefined && { stitok: s.pick(item.stitok) }),
    ...(item.podpis !== undefined && { podpis: s.pick(item.podpis) }),
    ...(item.odkaz !== undefined && { odkaz: s.href(item.odkaz, `${path}/odkaz`) }),
    ...(item.ikona !== undefined && { ikona: item.ikona }),
    ...(item.kategoria !== undefined && { kategoria: item.kategoria }),
    ...(obrazok !== undefined && { obrazok }),
    path,
  };
}

/** Výsledok dotazu (už overený) → karta; celá položka má jeden jazyk. / A query result as a card. */
export function fromResult(item: PolozkaDotazu, path: string): Card {
  const lang = item.lang;
  const text = (value: string): Picked<string> => ({ value, lang });
  const image = item.obrazok;
  const datum = item.datum === undefined ? undefined : parseDate(item.datum);
  return {
    nazov: text(item.nazov),
    ...(item.popis !== undefined && { popis: { kind: 'text', value: text(item.popis) } }),
    ...(item.stitok !== undefined && { stitok: text(item.stitok) }),
    ...(item.podpis !== undefined && { podpis: text(item.podpis) }),
    odkaz: item.odkaz,
    ...(item.kategoria !== undefined && { kategoria: item.kategoria }),
    ...(image !== undefined && {
      obrazok: { src: image.src, sirka: image.sirka, vyska: image.vyska, alt: image.alt ?? '', lang: image.alt === null ? undefined : lang },
    }),
    ...(datum !== undefined && { datum }),
    path,
  };
}

/** Povrch kategórie karty. / The card's category surface. */
export function category(card: Card): string | undefined {
  return card.kategoria === undefined ? undefined : `kat-${card.kategoria}`;
}

/** Text karty v prvku. / A card text inside an element. */
export function cardText(s: Stav, tag: Tag, text: CardText, className: string, path: string): void {
  if (text.kind === 'text') {
    s.textIn(tag, text.value.value, text.value.lang, [cls(className)]);
    return;
  }
  s.out.open(tag, [cls(className), ...s.langAttr(text.value.lang)]);
  s.inline(text.value.value, text.value.lang ?? s.jazyk, path);
  s.out.close(tag);
}

/**
 * Nadpis karty; s odkazom je to „roztiahnutý“ odkaz celej karty (`stretch`), inak obyčajný odkaz nadpisu.
 * The card title: a link stretched over the whole card, or a plain title link.
 */
export function cardTitle(s: Stav, card: Card, tag: Tag, className: string, stretch = true): void {
  const { out } = s;
  out.open(tag, [cls(className), ...s.langAttr(card.nazov.lang)]);
  if (card.odkaz !== undefined) {
    out.open('a', [cls(stretch ? 'karta-odkaz' : 'odkaz-nazvu'), ...s.linkAttrs(card.odkaz), ...s.currentAttr(card.odkaz)]);
    s.plain(card.nazov.value, undefined);
    out.close('a');
  } else {
    s.plain(card.nazov.value, undefined);
  }
  out.close(tag);
}

/** Dátum karty v <time>. / The card date. */
export function cardDate(s: Stav, date: CalendarDate, className = 'datum'): void {
  s.out.open('time', [cls(className), ['datetime', isoDate(date)]]);
  s.out.text(formatDate(s.jazyk, date));
  s.out.close('time');
}

/** Obrázok karty (výsledok dotazu alebo súbor stránky). / A card image. */
export function cardImage(s: Stav, image: CardImage, className: string): void {
  s.img({ src: image.src, sirka: image.sirka, vyska: image.vyska }, image.alt, image.lang, className);
}

/**
 * Generovaná obálka (bez nahraného obrázka): výplň kategórie, štítok a názov. Ak je názov aj v texte karty,
 * obálka je len ozdoba (`aria-hidden`). / A generated cover in the category colours.
 */
export function generatedCover(s: Stav, card: Card, className: string, decorative: boolean, title: () => void): void {
  const { out } = s;
  const attrs: Attrs = [cls('obalka', className), ['data-povrch', category(card) ?? 'akcent-plocha']];
  out.open('div', decorative ? [...attrs, ['aria-hidden', 'true']] : attrs);
  // Malá ozdobná obálka nesie len kresbu – štítok je v texte karty. / A small decorative cover carries no label.
  if (card.stitok !== undefined && className !== 'obalka-mala') s.textIn('p', card.stitok.value, card.stitok.lang, [cls('obalka-stitok')]);
  title();
  out.close('div');
}

/** Časť karty nad textom; vráti `true`, ak už obsahuje názov (generovaná obálka). / The part above the card text. */
type CardTop = (s: Stav, card: Card, heading: Tag) => boolean;

const iconTop: CardTop = (s, card) => {
  if (card.ikona !== undefined) {
    s.out.open('div', [cls('karta-ikona'), ['data-povrch', category(card) ?? 'akcent-plocha']]);
    s.icon(card.ikona);
    s.out.close('div');
  } else if (card.obrazok !== undefined) {
    cardImage(s, card.obrazok, 'karta-obraz');
  }
  return false;
};

/** Každý variant karty má vykreslenie (audit S8). / Exhaustive: a card variant without an entry fails type checking. */
export const VRCH_KARTY = Object.freeze({
  'ikona-hore': iconTop,
  'ikona-vedla': iconTop,
  'obraz-hore': (s, card) => {
    if (card.obrazok !== undefined) cardImage(s, card.obrazok, 'karta-obraz');
    return false;
  },
  obalka: (s, card, heading) => {
    if (card.obrazok === undefined) {
      generatedCover(s, card, '', false, () => cardTitle(s, card, heading, 'obalka-nazov'));
      return true;
    }
    cardImage(s, card.obrazok, 'obalka-obraz');
    return false;
  },
  'obalka-vedla': (s, card) => {
    if (card.obrazok !== undefined) cardImage(s, card.obrazok, 'obalka-obraz');
    else generatedCover(s, card, 'obalka-mala', true, () => undefined);
    return false;
  },
  'odkaz-s-ikonou': (s, card) => {
    if (card.ikona !== undefined) s.icon(card.ikona, 'karta-znak');
    return false;
  },
} satisfies Record<GridCard, CardTop>);

/** Vykreslí kartu mriežky podľa variantu. / Renders a grid card in its variant. */
export function renderCard(s: Stav, card: Card, karta: GridCard, heading: Tag): void {
  const { out } = s;
  out.open('li', [cls('karta', `karta-${karta}`, card.odkaz !== undefined && 'ma-odkaz')]);
  const titled = VRCH_KARTY[karta](s, card, heading);
  cardBody(s, card, karta, heading, !titled);
  out.close('li');
}

function cardBody(s: Stav, card: Card, karta: GridCard, heading: Tag, withTitle: boolean): void {
  const { out } = s;
  out.open('div', [cls('karta-telo')]);
  // Pri obálke je štítok už na obálke. / On a generated cover the label is already shown.
  if (card.stitok !== undefined && withTitle) s.textIn('p', card.stitok.value, card.stitok.lang, [cls('stitok')]);
  if (withTitle) cardTitle(s, card, heading, 'karta-nazov');
  if (card.datum !== undefined) cardDate(s, card.datum);
  if (card.podpis !== undefined) s.textIn('p', card.podpis.value, card.podpis.lang, [cls('podpis')]);
  if (card.popis !== undefined) cardText(s, karta === 'obalka-vedla' ? 'blockquote' : 'p', card.popis, 'karta-popis', `${card.path}/popis`);
  if (karta === 'ikona-hore' && card.odkaz !== undefined) {
    out.open('span', [cls('karta-dalej'), ['aria-hidden', 'true']]);
    out.text(s.say('portal.card.open'));
    out.close('span');
  }
  out.close('div');
}
