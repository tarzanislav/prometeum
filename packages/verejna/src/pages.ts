// Stránky, ktoré skladá Worker: zástupná stránka portálu a všeobecná 404 (ADR-0013). Obsah sú bloky z jadra,
// vykreslí ich náš renderer (ADR-0001, ADR-0002); kostru stránky tvoria pevné značky a každá vložená hodnota
// sa escapuje. Bez skriptov, vložených štýlov a cudzích zdrojov – štýl a ikona sú zo stránky „pripravujeme“.
// Pages composed by the Worker. Content is blocks rendered by our renderer; the shell is fixed markup with every
// inserted value escaped. No scripts, no inline styles, no third-party resources.
import { LANGUAGES, escapeHtml, message, parseDocument, portalName, renderDocument } from '@prometeum/jadro';
import type { Language, Portal } from '@prometeum/jadro';

export interface Page {
  readonly language: Language;
  /** Doména platformy pre odkaz na bránu (už overená). / Platform domain for the gateway link (already validated). */
  readonly domain: string;
  readonly title: string;
  readonly heading: string;
  readonly status?: string;
  readonly text: string;
  readonly noindex: boolean;
}

/** Celý dokument HTML. Pri chybe obsahu vyhodí výnimku – Worker vráti 500. / A full HTML document; throws on bad content. */
export function renderPage(page: Page): string {
  const { language } = page;
  const parsed = parseDocument({
    schema: 1,
    language,
    blocks: [{ id: 'text', type: 'paragraph', content: [{ type: 'text', text: page.text }] }],
  });
  if (!parsed.ok) throw new Error('Invalid page content');
  const e = escapeHtml;
  const appName = message(language, 'app.name');
  const year = String(new Date().getUTCFullYear());
  return [
    '<!doctype html>',
    `<html lang="${e(language)}">`,
    '  <head>',
    '    <meta charset="utf-8">',
    '    <meta name="viewport" content="width=device-width, initial-scale=1">',
    `    <title>${e(page.title)}</title>`,
    ...(page.noindex ? ['    <meta name="robots" content="noindex">'] : []),
    '    <meta name="color-scheme" content="light dark">',
    '    <link rel="icon" href="/favicon.svg" type="image/svg+xml">',
    '    <link rel="stylesheet" href="/assets/pripravujeme.css">',
    '  </head>',
    '  <body>',
    `    <nav class="jazyky"><a href="https://${e(page.domain)}/">${e(appName)}</a></nav>`,
    '    <main>',
    '      <img class="plamen" src="/favicon.svg" alt="" width="56" height="56">',
    `      <h1>${e(page.heading)}</h1>`,
    ...(page.status === undefined ? [] : [`      <p class="stav">${e(page.status)}</p>`]),
    `      ${renderDocument(parsed.document)}`,
    '    </main>',
    '    <footer>',
    `      <p>${e(message(language, 'footer.copyright', { year }))}</p>`,
    '    </footer>',
    '  </body>',
    '</html>',
    '',
  ].join('\n');
}

/** Zástupná stránka portálu v stave „pripravuje sa“. / The coming-soon page of a portal. */
export function portalPage(portal: Portal, language: Language, domain: string): string {
  const name = portalName(portal, language);
  return renderPage({
    language,
    domain,
    title: message(language, 'portal.preparing.title', { name }),
    heading: name,
    status: message(language, 'portal.preparing.status'),
    text: message(language, 'portal.preparing.text'),
    noindex: false,
  });
}

/** Všeobecná 404 – rovnaká pre každého hostiteľa a cestu. / The generic 404, identical for every host and path. */
export function notFoundPage(language: Language, domain: string): string {
  return renderPage({
    language,
    domain,
    title: message(language, 'error.notFound.pageTitle'),
    heading: message(language, 'error.notFound.title'),
    text: message(language, 'error.notFound.text'),
    noindex: true,
  });
}

/** Text chyby servera vo všetkých jazykoch, bez technických detailov. / The server error text in every language. */
export function serverErrorText(): string {
  return `${LANGUAGES.map((language) => message(language, 'error.server')).join('\n')}\n`;
}
