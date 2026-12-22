// Šablóna stránky v1 (ADR-0013): kostra dočasných stránok verejnej časti – zástupná stránka portálu a všeobecná 404.
// Celá sa skladá cez HtmlWriter.page() (zoznam povolených značiek a atribútov, každá hodnota escapovaná); obsah je
// jeden odsek textu z katalógu textov. Blokový dokument tu zámerne nie je: s ním by sa do verejného Workera pribalil
// celý vykresľovač článkov (štvrtina balíka, audit S1). Bez skriptov, vložených štýlov a cudzích zdrojov – štýl a ikona
// sú zo stránky „pripravujeme“ na tom istom pôvode.
// Page template v1: everything is written through HtmlWriter.page(); the content is one paragraph of catalog text, so
// the block renderer stays out of the public Worker bundle.
import { HtmlWriter } from './html.ts';
import { isLanguage } from './languages.ts';
import type { Language } from './languages.ts';
import { message } from './messages.ts';
import { normalizeHost } from './portals/host.ts';
import { typesetText } from './typography.ts';

/** Štýl a ikona stránky „pripravujeme“ (site/). / Stylesheet and icon of the coming-soon page. */
const STYLESHEET = '/assets/pripravujeme.17618b48be397c0c.css';
const ICON = '/favicon.svg';

export interface PageOptions {
  /** Jazyk stránky. / The page language. */
  readonly language: Language;
  /** Jediný odsek obsahu – obyčajný text. / The only content paragraph, plain text. */
  readonly text: string;
  /** Text v <title>. / The <title> text. */
  readonly title: string;
  /** Text v <h1>. / The <h1> text. */
  readonly heading: string;
  /** Nepovinný štítok pod nadpisom (napr. „Pripravujeme“). / Optional status label under the heading. */
  readonly status?: string;
  /** Doména platformy pre odkaz na bránu https://<doména>/. / Platform domain for the gateway link. */
  readonly domain: string;
  /** Zakázať indexovanie (404). / Ask search engines not to index the page. */
  readonly noindex: boolean;
  /** Rok v päte; predvolene aktuálny (UTC). / Footer year; defaults to the current UTC year. */
  readonly year?: number;
}

/**
 * Vykreslí celý dokument HTML. Neznámy jazyk alebo neplatná doména znamená výnimku, nikdy čiastočnú
 * stránku. / Renders a whole HTML document; throws instead of emitting anything doubtful.
 */
export function renderPage(options: PageOptions): string {
  const { language, domain } = options;
  if (!isLanguage(language)) throw new Error('renderPage: invalid language');
  if (normalizeHost(domain) !== domain) throw new Error('renderPage: invalid domain');
  const year = String(options.year ?? new Date().getUTCFullYear());
  const out = HtmlWriter.page();
  const line = (): void => out.text('\n');

  line();
  out.open('html', [['lang', language]]);
  line();
  out.open('head');
  line();
  out.empty('meta', [['charset', 'utf-8']]);
  line();
  out.empty('meta', [['name', 'viewport'], ['content', 'width=device-width, initial-scale=1']]);
  line();
  out.open('title');
  out.text(options.title);
  out.close('title');
  line();
  if (options.noindex) {
    out.empty('meta', [['name', 'robots'], ['content', 'noindex']]);
    line();
  }
  out.empty('meta', [['name', 'color-scheme'], ['content', 'light dark']]);
  line();
  out.empty('link', [['rel', 'icon'], ['href', ICON], ['type', 'image/svg+xml']]);
  line();
  out.empty('link', [['rel', 'stylesheet'], ['href', STYLESHEET]]);
  line();
  out.close('head');
  line();
  out.open('body');
  line();
  out.open('nav', [['class', 'jazyky']]);
  out.open('a', [['href', `https://${domain}/`]]);
  out.text(message(language, 'app.name'));
  out.close('a');
  out.close('nav');
  line();
  out.open('main');
  line();
  out.empty('img', [['class', 'plamen'], ['src', ICON], ['alt', ''], ['width', '56'], ['height', '56']]);
  line();
  out.open('h1');
  out.text(options.heading);
  out.close('h1');
  line();
  if (options.status !== undefined) {
    out.open('p', [['class', 'stav']]);
    out.text(options.status);
    out.close('p');
    line();
  }
  out.open('p');
  out.text(typesetText(language, options.text));
  out.close('p');
  line();
  out.close('main');
  line();
  out.open('footer');
  out.open('p');
  out.text(message(language, 'footer.copyright', { year }));
  out.close('p');
  out.close('footer');
  line();
  out.close('body');
  line();
  out.close('html');
  line();
  return out.toString();
}
