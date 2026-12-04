// Register rozložení sekcií v1 (ADR-0015): každý typ má na jednom mieste zoznam polí a overenie. Nový typ = nová
// položka tu, v SECTION_TYPES a v únii Section – bez zmeny `schema`. Register je hlboko zmrazený.
// Section layout registry v1: fields and validation per type. Adding a type means adding an entry here.
import { parseDocument } from '../blocks/document.ts';
import type { ContentDocument, InlineContent, List } from '../blocks/model.ts';
import { field } from '../blocks/validator.ts';
import type { Checker } from './checker.ts';
import { BACKGROUND_WIDTHS, COLUMN_TYPES, DAILY_SOURCES, FRAMES, MOTIFS, PAGE_LIMITS, SECTION_FONTS, SPACINGS, TABLE_COLUMNS } from './model.ts';
import type {
  CalendarSection,
  CallSection,
  ColumnSection,
  ColumnsSection,
  ContactSection,
  FeatureSection,
  GridSection,
  IntroSection,
  ListSection,
  Localized,
  OpeningHours,
  Section,
  SectionBase,
  SectionType,
  StepsSection,
  TableSection,
  TextSection,
  TodaySection,
} from './model.ts';
import {
  Fields,
  bool,
  button,
  compact,
  content,
  icon,
  identifier,
  image,
  integer,
  item,
  label,
  linkItem,
  list,
  localized,
  object,
  oneOf,
  options,
  query,
  surface,
  title,
  visitLinks,
} from './slots.ts';
import type { Loose, Slot } from './slots.ts';

/** Vlastné polia typu (bez spoločných). / The type's own fields, without the shared ones. */
type Body<S extends Section> = Loose<Omit<S, keyof SectionBase | 'typ'>>;

export interface SectionDefinition<S extends Section> {
  /** Polia typu okrem spoločných. / Fields besides the shared ones. */
  readonly fields: readonly string[];
  parse(f: Fields, c: Checker, path: string): Body<S>;
}

type Registry = { readonly [T in SectionType]: SectionDefinition<Extract<Section, { readonly typ: T }>> };

/** Čo potrebuje overenie celej stránky (skupiny, počet úvodov). / What the page-level checks need. */
export interface SectionMeta {
  typ?: SectionType;
  skupina?: string;
  /** prítomné polia rámu (povrch, ram, sirkaPozadia) / frame fields present */
  frame: string[];
}

const COMMON_FIELDS = Object.freeze(['typ', 'id', 'nadpis', 'nadtitulok', 'perex', 'odkazHlavicky', 'povrch', 'ram', 'sirkaPozadia', 'rozostup', 'pismo', 'skupina']);
const FRAME_FIELDS = Object.freeze(['povrch', 'ram', 'sirkaPozadia']);

function define<S extends Section>(definition: SectionDefinition<S>): SectionDefinition<S> {
  return Object.freeze({ ...definition, fields: Object.freeze([...definition.fields]) });
}

/** Ak sú obe polia prítomné alebo obe chýbajú, nahlási fields.exactlyOne. / Exactly one of two fields. */
function exactlyOne(f: Fields, c: Checker, path: string, first: string, second: string): void {
  if (f.has(first) === f.has(second)) c.report(path, 'fields.exactlyOne');
}

const frame = oneOf(FRAMES);
const backgroundWidth = oneOf(BACKGROUND_WIDTHS);
const spacing = oneOf(SPACINGS);
const font = oneOf(SECTION_FONTS);
const groupId = identifier('option.invalid');
const items = list(item, 1, PAGE_LIMITS.items);
const buttons = list(button, 1, 2);

const sectionIdSyntax = identifier('section.idInvalid');

/** Id sekcie: syntax id bloku, jedinečné na stránke (aj vo vnorených). / Unique on the page, nested ones included. */
const sectionId: Slot<string> = (c, value, path) => {
  if (!sectionIdSyntax(c, value, path)) return undefined;
  const anchor = `s-${value as string}`;
  if (c.anchors.has(anchor)) return c.report(path, 'section.idDuplicate');
  c.anchors.add(anchor);
  return value as string;
};

const uvod = define<IntroSection>({
  fields: ['variant', 'tlacidla', 'obrazok', 'obrazokStrana', 'pomer', 'emblem', 'vydanie', 'podponuka'],
  parse(f) {
    const variant = f.need('variant', oneOf(['jednoduchy', 'delene', 'periodikum']));
    // Pri neznámom variante polia variantov neobmedzujeme – chyba je už nahlásená. / Unknown variant: no extra noise.
    const split = variant === undefined || variant === 'delene';
    const periodical = variant === undefined || variant === 'periodikum';
    return {
      variant,
      tlacidla: f.may('tlacidla', buttons),
      obrazok: variant === 'delene' ? f.need('obrazok', image) : f.may('obrazok', image, split),
      obrazokStrana: f.may('obrazokStrana', oneOf(['vlavo', 'vpravo']), split),
      pomer: f.may('pomer', oneOf(['1:1', '3:2']), split),
      emblem: f.may('emblem', icon, periodical),
      vydanie: f.may('vydanie', title, periodical),
      podponuka: f.may('podponuka', list(linkItem, 1, 8), periodical),
    };
  },
});

const pasDnes = define<TodaySection>({
  fields: ['zdroje'],
  parse(f) {
    return { zdroje: f.need('zdroje', options(DAILY_SOURCES, 1, DAILY_SOURCES.length)) };
  },
});

const mriezka = define<GridSection>({
  fields: ['karta', 'rozvrhnutie', 'minSirka', 'maxStlpcov', 'polozky', 'dotaz'],
  parse(f, c, path) {
    exactlyOne(f, c, path, 'polozky', 'dotaz');
    return {
      karta: f.need('karta', oneOf(['ikona-hore', 'ikona-vedla', 'obraz-hore', 'obalka', 'obalka-vedla', 'odkaz-s-ikonou'])),
      rozvrhnutie: f.may('rozvrhnutie', oneOf(['rovnomerne', 'novinove', 'prva-velka'])),
      minSirka: f.may('minSirka', integer(120, 400)),
      maxStlpcov: f.may('maxStlpcov', integer(1, 6)),
      polozky: f.may('polozky', items),
      dotaz: f.may('dotaz', query(['clanky', 'odporucania', 'cisla-casopisu', 'materialy'], PAGE_LIMITS.items)),
    };
  },
});

const zoznam = define<ListSection>({
  fields: ['variant', 'dotaz', 'filtre', 'strankovanie'],
  parse(f) {
    return {
      variant: f.need('variant', oneOf(['riadky-miniatura', 'riadky', 'oznamy'])),
      dotaz: f.need('dotaz', query(['clanky', 'oznamy'], PAGE_LIMITS.queryCount)),
      filtre: f.may('filtre', bool),
      strankovanie: f.may('strankovanie', bool),
    };
  },
});

const zvyraznene = define<FeatureSection>({
  fields: ['variant', 'polozka', 'dotaz', 'tlacidlo', 'iniciala'],
  parse(f, c, path) {
    exactlyOne(f, c, path, 'polozka', 'dotaz');
    const variant = f.need('variant', oneOf(['velke', 'panel']));
    return {
      variant,
      polozka: f.may('polozka', item),
      dotaz: f.may('dotaz', query(['clanky', 'kniha-mesiaca'], 1)),
      tlacidlo: f.may('tlacidlo', button),
      iniciala: f.may('iniciala', bool, variant !== 'panel'),
    };
  },
});

/** Stĺpec dvojstĺpca: sekcia z povolenej sady, vnorenie len jedna úroveň. / A column: one level of nesting. */
const column: Slot<ColumnSection> = (c, value, path) => readSection(c, value, path, true, { frame: [] }) as ColumnSection | undefined;

const dvojstlpec = define<ColumnsSection>({
  fields: ['pomer', 'hlavny', 'bocny', 'mobilPoradie'],
  parse(f) {
    return {
      pomer: f.need('pomer', oneOf(['2:1', '3:2', '1:1', '1:2'])),
      hlavny: f.need('hlavny', column),
      bocny: f.need('bocny', column),
      mobilPoradie: f.may('mobilPoradie', oneOf(['hlavny-prvy', 'bocny-prvy'])),
    };
  },
});

const tabulka = define<TableSection>({
  fields: ['popis', 'stlpce', 'vedlajsie', 'dotaz'],
  parse(f, c, path) {
    const stlpce = f.need('stlpce', options(TABLE_COLUMNS, 2, 6));
    const vedlajsie = f.may('vedlajsie', options(TABLE_COLUMNS, 1, 5));
    if (stlpce && vedlajsie) {
      // Vedľajšie stĺpce sú podmnožinou a aspoň jeden stĺpec ostane viditeľný. / A subset; one column stays visible.
      vedlajsie.forEach((name, index) => {
        if (!stlpce.includes(name)) c.report(`${path}/vedlajsie/${index}`, 'option.invalid');
      });
      if (vedlajsie.length >= stlpce.length) c.report(`${path}/vedlajsie`, 'items.countInvalid');
    }
    return {
      popis: f.need('popis', title),
      stlpce,
      vedlajsie,
      dotaz: f.need('dotaz', query(['materialy'], PAGE_LIMITS.queryCount)),
    };
  },
});

const kalendar = define<CalendarSection>({
  fields: ['dotaz', 'mesiace', 'sviatky'],
  parse(f) {
    return {
      dotaz: f.need('dotaz', query(['udalosti'], 10)),
      mesiace: f.may('mesiace', integer(0, 3)),
      sviatky: f.may('sviatky', bool),
    };
  },
});

const cislovanyZoznam = define<StepsSection>({
  fields: ['variant', 'polozky'],
  parse(f) {
    return {
      variant: f.need('variant', oneOf(['kroky-kruh', 'kroky-karty', 'rebricek'])),
      polozky: f.need('polozky', list(item, 2, 8)),
    };
  },
});

const openingHours = object<OpeningHours>(['dni', 'cas'], (f) => ({ dni: f.need('dni', label), cas: f.need('cas', label) }));

const kontakt = define<ContactSection>({
  fields: ['hodiny', 'miesto', 'mapa', 'pomer'],
  parse(f) {
    return {
      hodiny: f.may('hodiny', list(openingHours, 1, 7)),
      miesto: f.may('miesto', title),
      mapa: f.may('mapa', image),
      pomer: f.may('pomer', oneOf(['1:1', '5:7'])),
    };
  },
});

const vyzva = define<CallSection>({
  fields: ['motiv', 'text', 'tlacidla'],
  parse(f) {
    return {
      motiv: f.may('motiv', oneOf(MOTIFS)),
      text: f.may('text', content),
      tlacidla: f.need('tlacidla', buttons),
    };
  },
});

const document: Slot<ContentDocument> = (c, value, path) => {
  const result = parseDocument(value);
  if (result.ok) return result.document;
  for (const issue of result.issues) c.report(`${path}${issue.path}`, issue.code);
  return undefined;
};

/**
 * Dokumenty sekcie `text`: jazyk dokumentu = kľúč; id nadpisov (kotvy `b-<id>`) sú jedinečné naprieč sekciami
 * `text` na stránke (preklady jednej sekcie ich zdieľajú); veľkosť sa počíta do limitov stránky.
 * Documents of a text section: language equals the key, heading ids are unique across text sections.
 */
const documents: Slot<Localized<ContentDocument>> = (c, value, path) => {
  const result = localized(document)(c, value, path);
  if (!result) return undefined;
  const before = c.count;
  const headings = new Map<string, string>();
  for (const [language, parsed] of Object.entries(result) as [string, ContentDocument][]) {
    if (parsed.language !== language) c.report(`${path}/${language}/language`, 'language.mismatch');
    walkDocument(c, parsed, `${path}/${language}`, headings);
  }
  for (const [id, at] of headings) if (c.anchors.has(`b-${id}`)) c.report(at, 'block.idDuplicate');
  for (const id of headings.keys()) c.anchors.add(`b-${id}`);
  return c.count === before ? result : undefined;
};

/** Prejde overený dokument: veľkosť, odkazy „#…“ a id nadpisov. / Walks a parsed document. */
function walkDocument(c: Checker, parsed: ContentDocument, path: string, headings: Map<string, string>): void {
  let nodes = 0;
  let characters = 0;
  const visit = (flow: InlineContent, at: string): void => {
    visitLinks(c, flow, at);
    for (const node of flow) {
      nodes += 1;
      if (node.type === 'text') characters += node.text.length;
      if (node.type !== 'link') continue;
      characters += node.href.length;
      for (const inner of node.content) {
        nodes += 1;
        if (inner.type === 'text') characters += inner.text.length;
      }
    }
  };
  const visitList = (body: List, at: string): void => {
    body.items.forEach((entry, index) => {
      nodes += 1;
      visit(entry.content, `${at}/items/${index}/content`);
      if (entry.list) visitList(entry.list, `${at}/items/${index}/list`);
    });
  };
  parsed.blocks.forEach((block, index) => {
    const at = `${path}/blocks/${index}`;
    nodes += 1;
    if (block.type === 'heading' && !headings.has(block.id)) headings.set(block.id, `${at}/id`);
    if (block.type === 'list') visitList(block, at);
    else if (block.type === 'image') {
      if ('alt' in block) characters += block.alt.length;
      if (block.caption) visit(block.caption, `${at}/caption`);
    } else if (block.type !== 'divider') {
      visit(block.content, `${at}/content`);
      if (block.type === 'quote' && block.source) visit(block.source, `${at}/source`);
    }
  });
  c.size(nodes, characters);
}

const text = define<TextSection>({
  fields: ['dokument'],
  parse(f) {
    return { dokument: f.need('dokument', documents) };
  },
});

export const SECTIONS: Registry = Object.freeze({
  uvod,
  'pas-dnes': pasDnes,
  mriezka,
  zoznam,
  zvyraznene,
  dvojstlpec,
  tabulka,
  kalendar,
  'cislovany-zoznam': cislovanyZoznam,
  kontakt,
  vyzva,
  text,
});

/** Len vlastné kľúče registra (nie „constructor“, „__proto__“…). / Own registry keys only. */
export function isSectionType(value: unknown): value is SectionType {
  return typeof value === 'string' && Object.hasOwn(SECTIONS, value);
}

/**
 * Overí jednu sekciu. `nested` = stĺpec dvojstĺpca: len povolené typy, bez skupiny a šírky pozadia; hĺbka sa
 * kontroluje pred rekurziou. Do `meta` zapíše údaje pre pravidlá celej stránky (aj pri chybe sekcie).
 * Validates one section; `nested` marks a column. `meta` receives what the page-level rules need.
 */
export function readSection(c: Checker, value: unknown, path: string, nested: boolean, meta: SectionMeta): Section | undefined {
  const input = c.object(value, path);
  if (!input) return undefined;
  c.size(1, 0);
  const typ = field(input, 'typ');
  if (typ === undefined) return c.report(`${path}/typ`, 'field.missing');
  if (!isSectionType(typ)) return c.report(`${path}/typ`, 'section.typeUnknown');
  if (nested && !(COLUMN_TYPES as readonly string[]).includes(typ)) {
    return c.report(`${path}/typ`, typ === 'dvojstlpec' ? 'section.nestedTooDeep' : 'section.childTypeInvalid');
  }
  meta.typ = typ;
  const definition: SectionDefinition<Section> = SECTIONS[typ];
  const before = c.count;
  c.fields(input, path, [...COMMON_FIELDS, ...definition.fields]);
  const f = new Fields(c, input, path);
  const common: Loose<SectionBase> = {
    id: f.may('id', sectionId),
    nadpis: typ === 'uvod' ? f.need('nadpis', title) : f.may('nadpis', title),
    nadtitulok: f.may('nadtitulok', label),
    perex: f.may('perex', content),
    odkazHlavicky: f.may('odkazHlavicky', linkItem),
    povrch: f.may('povrch', surface),
    ram: f.may('ram', frame),
    sirkaPozadia: f.may('sirkaPozadia', backgroundWidth, !nested),
    rozostup: f.may('rozostup', spacing),
    pismo: f.may('pismo', font),
    skupina: f.may('skupina', groupId, !nested),
  };
  if (common.skupina !== undefined) meta.skupina = common.skupina;
  meta.frame = FRAME_FIELDS.filter((key) => f.has(key));
  const body = definition.parse(f, c, path);
  return c.count === before ? (compact({ typ, ...common, ...body }) as Section) : undefined;
}
