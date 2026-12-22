// Stav vykresľovania jednej stránky portálu: zapisovač HtmlWriter.page(), jazyk, kontext a spoločné pomôcky
// (texty s náhradou jazyka, vnútorný text, odkazy, obrázky, ikony). Všetko HTML vzniká len cez HtmlWriter.
// Rendering state of one portal page and the shared helpers; every piece of HTML goes through HtmlWriter.
import { renderContent } from '../blocks/inline.ts';
import { RenderError } from '../blocks/issues.ts';
import type { InlineContent } from '../blocks/model.ts';
import { HtmlWriter } from '../html.ts';
import type { ContainerTag, PageAttribute, PageContainerTag } from '../html.ts';
import type { Language } from '../languages.ts';
import { message } from '../messages.ts';
import type { MessageKey, MessageParams } from '../messages.ts';
import type { Icon, Localized, LocalizedContent, LocalizedText, PageImage, PageLink } from '../stranky/model.ts';
import { typeset } from '../typography.ts';
import type { PortalRenderContext, SuborObrazka } from './kontext.ts';
import { checkHref, checkImage, isPagePath } from './overenie.ts';
import { pick, typesetText } from './texty.ts';
import type { Picked } from './texty.ts';

export type Tag = ContainerTag | PageContainerTag;
export type Attrs = PageAttribute[];
/** Úroveň nadpisu položiek podľa toho, či má sekcia vlastný nadpis. / Heading level of items. */
export type Heading = 'h2' | 'h3';

const EXTERNAL_REL = 'external noopener noreferrer';

/** Trieda z častí; prázdne a `false` sa vynechajú. Časti sú len konštanty a hodnoty enumov. / Class list. */
export function cls(...parts: (string | false | undefined)[]): PageAttribute {
  return ['class', parts.filter((part): part is string => typeof part === 'string' && part !== '').join(' ')];
}

/** Úvodná stránka jazyka (ADR-0016: `/` = predvolený jazyk, inak `/<jazyk>/`). / The language's home path. */
export function homePath(language: Language, defaultLanguage: Language): string {
  return language === defaultLanguage ? '/' : `/${language}/`;
}

export class Stav {
  readonly out = HtmlWriter.page();
  readonly k: PortalRenderContext;
  readonly jazyk: Language;
  /** kanonická cesta vykresľovanej stránky / canonical path of the page being rendered */
  readonly cesta: string;
  #ids = 0;
  #priority = true;

  constructor(k: PortalRenderContext, cesta: string) {
    this.k = k;
    this.jazyk = k.jazyk;
    this.cesta = cesta;
  }

  /** Nové id pre aria-labelledby (`n-1`, `n-2`…; nekoliduje s `s-` ani `b-`). / A fresh id for labelling. */
  nextId(): string {
    this.#ids += 1;
    return `n-${this.#ids}`;
  }

  /** Prvý obrázok stránky sa načíta prednostne (LCP), ostatné lenivo. / The first image loads eagerly. */
  takePriority(): boolean {
    const priority = this.#priority;
    this.#priority = false;
    return priority;
  }

  /**
   * Povrch `kat-N` platí len pre kategórie témy (stránka sa mohla overiť s inou témou). / Category surfaces exist
   * only below the theme's category count.
   */
  checkSurface(surface: string, path: string): void {
    if (surface.startsWith('kat-') && Number(surface.slice(4)) >= this.k.vzhlad.kategorie) throw new RenderError('context.invalid', path);
  }

  /** Index kategórie položky stránky. / A page item's category index. */
  checkCategory(index: number | undefined, path: string): void {
    if (index !== undefined && index >= this.k.vzhlad.kategorie) throw new RenderError('context.invalid', path);
  }

  /** Text rozhrania v jazyku stránky. / A UI message in the page language. */
  say(key: MessageKey, params?: MessageParams): string {
    return message(this.jazyk, key, params);
  }

  line(): void {
    this.out.text('\n');
  }

  pick<T>(value: Localized<T>): Picked<T> {
    return pick(value, this.jazyk, this.k.predvolenyJazyk);
  }

  /** Atribút `lang`, ak text nie je v jazyku stránky. / The lang attribute of a fallback text. */
  langAttr(lang: Language | undefined): Attrs {
    return lang === undefined || lang === this.jazyk ? [] : [['lang', lang]];
  }

  /** Prvok s krátkym textom (už vybraným). / An element with a chosen short text. */
  textIn(tag: Tag, text: string, lang: Language | undefined, attrs: Attrs = []): void {
    this.out.open(tag, [...attrs, ...this.langAttr(lang)]);
    this.out.text(typesetText(lang ?? this.jazyk, text));
    this.out.close(tag);
  }

  /** Prvok s lokalizovaným krátkym textom. / An element with a localized short text. */
  localized(tag: Tag, value: LocalizedText, attrs: Attrs = []): void {
    const { value: text, lang } = this.pick(value);
    this.textIn(tag, text, lang, attrs);
  }

  /** Krátky text bez obalu (napr. v odkaze). / A short text without a wrapper element. */
  plain(text: string, lang: Language | undefined): void {
    if (lang !== undefined && lang !== this.jazyk) {
      this.textIn('span', text, lang);
      return;
    }
    this.out.text(typesetText(this.jazyk, text));
  }

  /** Vnútorný text (ADR-0011) v prvku; odkazy overí renderer blokov znova. / Inline content inside an element. */
  content(tag: Tag, value: LocalizedContent, attrs: Attrs, path: string): void {
    const { value: content, lang } = this.pick(value);
    this.out.open(tag, [...attrs, ...this.langAttr(lang)]);
    this.inline(content, lang ?? this.jazyk, path);
    this.out.close(tag);
  }

  inline(content: InlineContent, lang: Language, path: string): void {
    const part = new HtmlWriter();
    renderContent(part, typeset(lang, content), path);
    this.out.append(part);
  }

  /**
   * Adresa odkazu: reťazec ADR-0011 sa overí znova, `{ stranka }` preloží tlač na kanonickú cestu zverejnenej stránky –
   * neznáma alebo neverejná stránka zastaví vykresľovanie. / A link target; unknown pages stop rendering.
   */
  href(link: PageLink, path: string): string {
    if (typeof link === 'string') return checkHref(link, path);
    const resolve = this.k.cestaStranky;
    let target: unknown;
    try {
      target = resolve(link.stranka, this.jazyk);
    } catch {
      throw new RenderError('link.pageMissing', path);
    }
    if (!isPagePath(target)) throw new RenderError('link.pageMissing', path);
    return target;
  }

  /** Atribúty odkazu; externé dostanú rel ako v blokoch (ADR-0011). / Link attributes with rel for external links. */
  linkAttrs(href: string): Attrs {
    const external = href.startsWith('https://') || href.startsWith('http://');
    return external ? [['href', href], ['rel', EXTERNAL_REL]] : [['href', href]];
  }

  /** `aria-current="page"`, ak odkaz vedie na túto stránku. / Marks a link to the current page. */
  currentAttr(href: string): Attrs {
    return href === this.cesta ? [['aria-current', 'page']] : [];
  }

  /** Odkaz s lokalizovaným textom. / A link with a localized text. */
  link(link: PageLink, text: LocalizedText, attrs: Attrs, path: string, current = false): void {
    const href = this.href(link, path);
    this.localized('a', text, [...attrs, ...this.linkAttrs(href), ...(current ? this.currentAttr(href) : [])]);
  }

  /**
   * Obrázok súboru stránky: `resolveFile` (s právami verejnosti) vráti adresu a rozmery; chyba = RenderError bez
   * príčiny. / An image of a page file; resolver errors are wrapped without their cause.
   */
  resolve(fileId: string, path: string): SuborObrazka {
    const resolveFile = this.k.resolveFile;
    let resolved: unknown;
    try {
      resolved = resolveFile(fileId);
    } catch {
      throw new RenderError('image.resolverFailed', path);
    }
    return checkImage(resolved, path);
  }

  /** `<img>` s rozmermi, alt a lenivým načítaním. / An image element with size, alt and loading hints. */
  img(file: SuborObrazka, alt: string, altLang: Language | undefined, className: string): void {
    const attrs: Attrs = [cls(className), ['src', file.src], ['alt', alt], ['width', String(file.sirka)], ['height', String(file.vyska)]];
    if (this.takePriority()) attrs.push(['loading', 'eager'], ['decoding', 'auto'], ['fetchpriority', 'high']);
    else attrs.push(['loading', 'lazy'], ['decoding', 'async']);
    this.out.empty('img', [...attrs, ...this.langAttr(alt === '' ? undefined : altLang)]);
  }

  /** Obrázok stránky (ADR-0015) s nepovinným popisom. / A page image with an optional caption. */
  pageImage(image: PageImage, className: string, path: string, figure = true): void {
    const file = this.resolve(image.subor, `${path}/subor`);
    const alt = 'alt' in image ? this.pick(image.alt) : { value: '', lang: undefined };
    if (!figure || image.popis === undefined) {
      this.img(file, alt.value, alt.lang, className);
      return;
    }
    this.out.open('figure', [cls(`${className}-figura`)]);
    this.img(file, alt.value, alt.lang, className);
    this.content('figcaption', image.popis, [], `${path}/popis`);
    this.out.close('figure');
  }

  /** Ikona zo vstavanej sady (kresba v CSS ako maska; súbory v site/assets). / A built-in icon. */
  icon(name: Icon | 'ponuka' | 'sipka', className = ''): void {
    this.out.open('span', [cls('ikona', `i-${name}`, className), ['aria-hidden', 'true']]);
    this.out.close('span');
  }
}
