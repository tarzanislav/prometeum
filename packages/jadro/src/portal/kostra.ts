// Kostra dokumentu portálu: hlavička <head> (canonical, hreflang, štýly, písma), hlavička stránky (preskočenie na
// obsah, lišta s jazykmi, logo, ponuka – na úzkom displeji <details> bez JS), <main> a päta s povinnými odkazmi
// platformy (prístupnosť, ochrana údajov, nahlásenie chyby, ©, „Beží na platforme Prometeum“ – nedajú sa vypnúť).
// Document shell of a portal page: head, header with a script-free menu, main and the footer with mandatory links.
import { LANGUAGES } from '../languages.ts';
import type { Language } from '../languages.ts';
import { message } from '../messages.ts';
import type { MessageKey } from '../messages.ts';
import type { LinkItem } from '../stranky/model.ts';
import { denListy } from './dnes.ts';
import type { PortalRenderContext } from './kontext.ts';
import { checkContext } from './overenie.ts';
import { Stav, cls, homePath } from './stav.ts';
import type { Attrs } from './stav.ts';
import { parseDate } from './texty.ts';

/** Stránky platformy, na ktoré vedú povinné odkazy päty (na doméne platformy). / Mandatory platform pages. */
export const PLATFORM_PAGES = Object.freeze({
  accessibility: 'pristupnost',
  privacy: 'ochrana-udajov',
  report: 'nahlasit-chybu',
} as const);

const ICON = '/favicon.svg';

export interface DocumentOptions {
  /** text v <title> pred názvom webu / the page part of the title */
  readonly title: { readonly text: string; readonly lang: Language | undefined };
  readonly description: string | undefined;
  /** 404: noindex, bez canonical a hreflang / not-found page */
  readonly notFound: boolean;
}

/** Cesta tejto stránky v jazyku kontextu. / This page's path in the context language. */
function currentPath(k: PortalRenderContext): string {
  const version = k.jazykoveVerzie.find((entry) => entry.jazyk === k.jazyk);
  return version === undefined ? homePath(k.jazyk, k.predvolenyJazyk) : version.cesta;
}

/** Brána platformy v jazyku (brána má sk, cs, en). / The platform gateway in a language. */
function platformUrl(k: PortalRenderContext, page = ''): string {
  const prefix = k.jazyk === 'sk' ? '' : `${k.jazyk}/`;
  return `https://${k.portal.domena}/${prefix}${page === '' ? '' : `${page}/`}`;
}

/**
 * Overí kontext a zloží celý dokument; `main` vykreslí obsah <main>. Výsledok je deterministický.
 * Validates the context and writes the whole document; `main` writes the content of <main>.
 */
export function renderDocument(k: PortalRenderContext, options: DocumentOptions, main: (s: Stav) => void): string {
  checkContext(k);
  const s = new Stav(k, options.notFound ? '' : currentPath(k));
  const { out } = s;
  s.line();
  out.open('html', [['lang', k.jazyk]]);
  s.line();
  head(s, options);
  out.open('body');
  s.line();
  out.open('a', [cls('preskocit'), ['href', '#obsah']]);
  out.text(message(k.jazyk, 'nav.skipToContent'));
  out.close('a');
  s.line();
  header(s);
  s.line();
  out.open('main', [['id', 'obsah']]);
  s.line();
  main(s);
  out.close('main');
  s.line();
  footer(s);
  s.line();
  out.close('body');
  s.line();
  out.close('html');
  s.line();
  return out.toString();
}

function head(s: Stav, options: DocumentOptions): void {
  const { out, k } = s;
  const origin = `https://${k.portal.slug}.${k.portal.domena}`;
  const meta = (attrs: Attrs): void => {
    out.empty('meta', attrs);
    s.line();
  };
  const link = (attrs: Attrs): void => {
    out.empty('link', attrs);
    s.line();
  };
  out.open('head');
  s.line();
  meta([['charset', 'utf-8']]);
  meta([['name', 'viewport'], ['content', 'width=device-width, initial-scale=1']]);
  const site = s.pick(k.web.nazov).value;
  out.open('title');
  out.text(message(k.jazyk, 'portal.title', { page: options.title.text, site }));
  out.close('title');
  s.line();
  if (options.description !== undefined) meta([['name', 'description'], ['content', options.description]]);
  if (options.notFound) meta([['name', 'robots'], ['content', 'noindex']]);
  meta([['name', 'color-scheme'], ['content', 'light dark']]);
  if (!options.notFound) {
    link([['rel', 'canonical'], ['href', `${origin}${s.cesta}`]]);
    // Poradie jazykov podľa LANGUAGES – výstup nezávisí od poradia vstupu. / Deterministic order.
    const versions = [...k.jazykoveVerzie].sort((a, b) => LANGUAGES.indexOf(a.jazyk) - LANGUAGES.indexOf(b.jazyk));
    if (versions.length > 1) {
      for (const version of versions) link([['rel', 'alternate'], ['hreflang', version.jazyk], ['href', `${origin}${version.cesta}`]]);
      const fallback = versions.find((version) => version.jazyk === k.predvolenyJazyk);
      if (fallback) link([['rel', 'alternate'], ['hreflang', 'x-default'], ['href', `${origin}${fallback.cesta}`]]);
    }
  }
  link([['rel', 'icon'], ['href', ICON], ['type', 'image/svg+xml']]);
  for (const font of k.assets.pisma) link([['rel', 'preload'], ['href', font], ['as', 'font'], ['type', 'font/woff2'], ['crossorigin', 'anonymous']]);
  for (const sheet of k.assets.css) link([['rel', 'stylesheet'], ['href', sheet]]);
  link([['rel', 'stylesheet'], ['href', k.cssTemy]]);
  out.close('head');
  s.line();
}

function languages(s: Stav): void {
  const { out, k } = s;
  if (k.jazyky.length < 2) return;
  out.open('nav', [cls('jazyky'), ['aria-label', message(k.jazyk, 'portal.nav.languages')]]);
  out.open('ul');
  for (const language of LANGUAGES) {
    const version = k.jazykoveVerzie.find((entry) => entry.jazyk === language);
    if (version === undefined) continue;
    // Aktuálna len skutočná stránka (pri 404 vedú odkazy na úvodné stránky). / Only a real current page is marked.
    const current: Attrs = version.cesta === s.cesta ? [['aria-current', 'page']] : [];
    out.open('li');
    out.open('a', [['href', version.cesta], ['hreflang', language], ['lang', language], ...current]);
    out.text(language.toUpperCase());
    out.open('span', [cls('vizualne-skryte')]);
    out.text(` ${message(language, 'language.name')}`);
    out.close('span');
    out.close('a');
    out.close('li');
  }
  out.close('ul');
  out.close('nav');
}

function logo(s: Stav): void {
  const { out, k } = s;
  const { web } = k;
  out.open('a', [cls('logo'), ['href', homePath(k.jazyk, k.predvolenyJazyk)]]);
  if (web.logo !== undefined) {
    if ('emblem' in web.logo) {
      out.open('span', [cls('logo-emblem'), ['aria-hidden', 'true']]);
      s.icon(web.logo.emblem);
      out.close('span');
    } else {
      const file = s.resolve(web.logo.subor, '/web/logo');
      const alt = s.pick(web.logo.alt);
      s.img(file, alt.value, alt.lang, 'logo-obrazok');
    }
  }
  out.open('span', [cls('logo-texty')]);
  s.localized('span', web.nazov, [cls('logo-nazov')]);
  if (web.podnadpis !== undefined) s.localized('span', web.podnadpis, [cls('logo-podnadpis')]);
  out.close('span');
  out.close('a');
}

function menuList(s: Stav, items: readonly LinkItem[], className: string): void {
  s.out.open('ul', [cls(className)]);
  items.forEach((item, index) => {
    s.out.open('li');
    s.link(item.odkaz, item.text, [], `/web/ponuka/${index}/odkaz`, true);
    s.out.close('li');
  });
  s.out.close('ul');
}

function header(s: Stav): void {
  const { out, k } = s;
  const { vzhlad } = k;
  out.open('header', [cls('hlavicka'), ['data-povrch', vzhlad.hlavicka]]);
  if (vzhlad.lista !== null) {
    out.open('div', [cls('lista'), ['data-povrch', vzhlad.lista]]);
    out.open('div', [cls('obal', 'lista-obsah')]);
    if (vzhlad.den === true) denListy(s);
    languages(s);
    out.close('div');
    out.close('div');
  }
  out.open('div', [cls('obal', 'hlavicka-obsah')]);
  logo(s);
  out.open('nav', [cls('ponuka'), ['aria-label', message(k.jazyk, 'portal.nav.main')]]);
  menuList(s, k.web.ponuka, 'ponuka-siroka');
  out.open('details', [cls('ponuka-uzka')]);
  out.open('summary');
  s.icon('ponuka');
  out.text(message(k.jazyk, 'portal.nav.menu'));
  out.close('summary');
  menuList(s, k.web.ponuka, 'ponuka-zoznam');
  out.close('details');
  out.close('nav');
  if (vzhlad.lista === null) languages(s);
  out.close('div');
  out.close('header');
}

function footerNav(s: Stav, title: { value: string; lang: Language | undefined }, links: () => void): void {
  const { out } = s;
  const id = s.nextId();
  out.open('nav', [cls('pata-stlpec'), ['aria-labelledby', id]]);
  s.textIn('h2', title.value, title.lang, [['id', id]]);
  out.open('ul');
  links();
  out.close('ul');
  out.close('nav');
}

function footer(s: Stav): void {
  const { out, k } = s;
  const { web } = k;
  const say = (key: MessageKey): string => message(k.jazyk, key);
  out.open('footer', [cls('pata'), ['data-povrch', k.vzhlad.pata]]);
  out.open('div', [cls('obal', 'pata-obsah')]);
  out.open('div', [cls('pata-web')]);
  s.localized('p', web.nazov, [cls('pata-nazov')]);
  if (web.popis !== undefined) s.localized('p', web.popis, [cls('pata-popis')]);
  const contact = web.kontakt;
  if (contact?.adresa !== undefined) s.textIn('p', contact.adresa, undefined, [cls('pata-adresa')]);
  if (contact?.telefon !== undefined) {
    out.open('p');
    out.text(`${say('portal.contact.phone')}: ${contact.telefon}`);
    out.close('p');
  }
  if (contact?.email !== undefined) {
    out.open('p');
    out.open('a', [['href', contact.email]]);
    out.text(contact.email.slice('mailto:'.length));
    out.close('a');
    out.close('p');
  }
  out.close('div');
  (web.pata ?? []).forEach((column, index) => {
    footerNav(s, s.pick(column.nadpis), () => {
      column.odkazy.forEach((item, at) => {
        out.open('li');
        s.link(item.odkaz, item.text, [], `/web/pata/${index}/odkazy/${at}/odkaz`, true);
        out.close('li');
      });
    });
  });
  footerNav(s, { value: say('portal.nav.platform'), lang: undefined }, () => {
    for (const [key, page] of [
      ['portal.footer.accessibility', PLATFORM_PAGES.accessibility],
      ['portal.footer.privacy', PLATFORM_PAGES.privacy],
      ['portal.footer.report', PLATFORM_PAGES.report],
    ] as const) {
      out.open('li');
      out.open('a', s.linkAttrs(platformUrl(k, page)));
      out.text(say(key));
      out.close('a');
      out.close('li');
    }
  });
  out.open('p', [cls('pata-spodok')]);
  const year = String(parseDate(k.datum)?.year);
  out.text(`${message(k.jazyk, 'portal.footer.copyright', { year, name: s.pick(web.nazov).value })} · `);
  out.open('a', s.linkAttrs(platformUrl(k)));
  out.text(say('portal.footer.poweredBy'));
  out.close('a');
  out.close('p');
  out.close('div');
  out.close('footer');
}
