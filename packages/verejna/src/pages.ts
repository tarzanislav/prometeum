// Stránky, ktoré skladá Worker: zástupná stránka portálu a všeobecná 404 (ADR-0013). Obsah je blokový dokument,
// kostru stránky vykreslí šablóna z jadra (renderPage cez HtmlWriter) – tu sa HTML neskladá vôbec.
// Pages composed by the Worker: content is a block document, the core page template renders the whole HTML.
import { LANGUAGES, message, parseDocument, portalName, renderPage } from '@prometeum/jadro';
import type { ContentDocument, Language, Portal } from '@prometeum/jadro';

/** Jeden odsek textu ako overený dokument; neplatný text = výnimka (Worker vráti 500). / One validated paragraph. */
export function paragraph(language: Language, text: string): ContentDocument {
  const parsed = parseDocument({
    schema: 1,
    language,
    blocks: [{ id: 'text', type: 'paragraph', content: [{ type: 'text', text }] }],
  });
  if (!parsed.ok) throw new Error('Invalid page content');
  return parsed.document;
}

/** Zástupná stránka portálu v stave „pripravuje sa“. / The coming-soon page of a portal. */
export function portalPage(portal: Portal, language: Language, domain: string): string {
  const name = portalName(portal, language);
  return renderPage({
    content: paragraph(language, message(language, 'portal.preparing.text')),
    title: message(language, 'portal.preparing.title', { name }),
    heading: name,
    status: message(language, 'portal.preparing.status'),
    domain,
    noindex: false,
  });
}

// Všeobecná 404 závisí len od jazyka a domény – skladá sa raz na izolát (Laboratórium, náhodné cesty T03).
// The generic 404 depends on the language and domain only – composed once per isolate.
const vseobecne404 = new Map<string, string>();
/** Zložené všeobecné 404 v izoláte (pre testy). / The composed generic 404 pages of this isolate. */
export const VSEOBECNE_404: ReadonlyMap<string, string> = vseobecne404;

/** Všeobecná 404 – rovnaká pre každého hostiteľa a cestu. / The generic 404, identical for every host and path. */
export function notFoundPage(language: Language, domain: string): string {
  const kluc = `${language} ${domain}`;
  const hotova = vseobecne404.get(kluc);
  if (hotova !== undefined) return hotova;
  const html = renderPage({
    content: paragraph(language, message(language, 'error.notFound.text')),
    title: message(language, 'error.notFound.pageTitle'),
    heading: message(language, 'error.notFound.title'),
    domain,
    noindex: true,
  });
  if (vseobecne404.size >= 16) vseobecne404.clear();
  vseobecne404.set(kluc, html);
  return html;
}

/** Text chyby servera vo všetkých jazykoch, bez technických detailov. / The server error text in every language. */
export function serverErrorText(): string {
  return `${LANGUAGES.map((language) => message(language, 'error.server')).join('\n')}\n`;
}
