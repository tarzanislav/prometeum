// Podpora testov stránky portálu: kontext vykreslenia nad dátami knižnice a nezávislá kontrola celého dokumentu
// (vlastný zoznam značiek a atribútov, nič nezdieľa s HtmlWriter). / Test helpers for portal pages.
import assert from 'node:assert/strict';
import type { PortalRenderContext, PolozkaDotazu } from '../../src/portal/kontext.ts';
import type { Language } from '../../src/languages.ts';
import type { Page, Query, Web } from '../../src/stranky/model.ts';
import { parsePage, parseWeb } from '../../src/stranky/parse.ts';
import { KNIZNICA_CONTEXT, strankyKniznice, webKniznice } from './kniznica.ts';
import { decode } from './html.ts';

export const DOMENA = 'prometeum.app';
export const CSS_TEMY = `/o/${'ab'.repeat(32)}.css`;
export const ASSET_CSS = '/assets/portal.0123456789abcdef.css';
export const ASSET_PISMO = '/assets/literata.0123456789abcdef.woff2';

export function webOf(input: unknown = webKniznice()): Web {
  const result = parseWeb(input, KNIZNICA_CONTEXT);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.web;
}

export function pageOf(input: unknown, categories = 6): Page {
  const result = parsePage(input, { ...KNIZNICA_CONTEXT, categories });
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.page;
}

export function strankyOf(): Record<'domov' | 'novinky' | 'maturanti' | 'casopis' | 'svetlo', Page> {
  const raw = strankyKniznice();
  return { domov: pageOf(raw.domov), novinky: pageOf(raw.novinky), maturanti: pageOf(raw.maturanti), casopis: pageOf(raw.casopis), svetlo: pageOf(raw.svetlo) };
}

export const home = (jazyk: Language): string => (jazyk === 'sk' ? '/' : `/${jazyk}/`);
export const cesta = (id: string, jazyk: Language): string => home(jazyk) + (id === 'domov' ? '' : `${id}/`);

/** Položka dotazu (syntetická). / A synthetic query result. */
export function polozka(index: number, extra: Partial<PolozkaDotazu> = {}): PolozkaDotazu {
  return {
    id: `p-${index}`,
    nazov: `[Položka ${index}]`,
    popis: 'Krátky popis a text',
    datum: `2026-12-${String(index + 1).padStart(2, '0')}`,
    odkaz: '/novinky/',
    stitok: 'Rubrika',
    kategoria: index % 6,
    ...extra,
  };
}

/** Kontext vykreslenia stránky `id` v jazyku; dotazy vrátia `pocet` syntetických položiek. / A rendering context. */
export function kontext(id: string, jazyk: Language = 'sk', overrides: Partial<PortalRenderContext> = {}): PortalRenderContext {
  return {
    portal: { slug: 'kniznica', domena: DOMENA },
    jazyk,
    jazyky: ['sk', 'cs', 'en'],
    predvolenyJazyk: 'sk',
    web: webOf(),
    datum: '2026-12-04',
    cestaStranky: (stranka, j) => cesta(stranka, j),
    jazykoveVerzie: (['sk', 'cs', 'en'] as const).map((j) => ({ jazyk: j, cesta: cesta(id, j) })),
    cssTemy: CSS_TEMY,
    assets: { css: [ASSET_CSS], pisma: [ASSET_PISMO] },
    resolveFile: (subor) => ({ src: `/o/${'cd'.repeat(32)}.webp`, sirka: subor.length * 100, vyska: 600 }),
    dotaz: (query: Query) => Array.from({ length: query.zdroj === 'kniha-mesiaca' ? 1 : Math.min(query.pocet ?? 3, 3) }, (_, index) => polozka(index)),
    navigacia: () => null,
    denne: null,
    vzhlad: { hlavicka: 'stranka', lista: 'tlmeny', pata: 'tmavy', kategorie: 6 },
    ...overrides,
  };
}

// ——— Nezávislá kontrola dokumentu / Independent document checker ———
const PAGE_TAGS: ReadonlyMap<string, readonly string[]> = new Map([
  ['html', ['lang']], ['head', []], ['title', []], ['body', []],
  ['meta', ['charset', 'name', 'content']], ['link', ['rel', 'href', 'hreflang', 'type', 'as', 'crossorigin']],
  ['header', ['class', 'data-povrch']], ['footer', ['class', 'data-povrch']], ['main', ['id']],
  ['nav', ['class', 'aria-label', 'aria-labelledby']], ['section', ['class', 'id', 'data-povrch']], ['aside', ['class', 'id', 'data-povrch', 'aria-label']],
  ['article', ['class']], ['div', ['class', 'id', 'data-povrch', 'aria-hidden', 'role', 'aria-labelledby', 'tabindex', 'lang']],
  ['span', ['class', 'aria-hidden', 'lang', 'data-povrch']], ['details', ['class']], ['summary', []],
  ['h1', ['lang']], ['h2', ['id', 'lang', 'class']], ['h3', ['id', 'lang', 'class']], ['h4', ['id']], ['p', ['class', 'lang', 'aria-hidden']],
  ['ul', ['class']], ['ol', ['class']], ['li', ['class']], ['a', ['class', 'href', 'rel', 'hreflang', 'lang', 'aria-current', 'aria-label']],
  ['img', ['class', 'src', 'alt', 'width', 'height', 'loading', 'decoding', 'fetchpriority', 'lang']],
  ['figure', ['class']], ['figcaption', ['lang']], ['blockquote', ['class', 'lang']], ['strong', []], ['em', []], ['code', []], ['sub', []], ['sup', []], ['br', []], ['hr', []],
  ['table', ['class']], ['caption', ['id', 'class', 'lang']], ['thead', []], ['tbody', []], ['tr', ['lang']], ['th', ['class', 'scope', 'lang']], ['td', ['class']],
  ['dl', ['class']], ['dt', ['lang']], ['dd', ['lang']], ['time', ['class', 'datetime']],
]);
const VOID = new Set(['meta', 'link', 'img', 'br', 'hr']);
const ATTRIBUTE = /^ ([a-z][a-z-]*)="([^"]*)"/;

export interface Tag {
  readonly name: string;
  readonly attributes: ReadonlyMap<string, string>;
}

function escaped(text: string, where: string): void {
  assert.doesNotMatch(text, /[<>"']/, `${where}: unescaped character`);
  assert.doesNotMatch(text, /&(?!(?:amp|lt|gt|quot|#39);)/, `${where}: bare ampersand`);
}

/**
 * Overí celý dokument: doctype, len povolené prvky a atribúty, vnorenie, escapovanie. Vráti otváracie značky.
 * Checks a whole document: doctype, allowlisted elements and attributes, nesting and escaping.
 */
export function checkDocument(html: string): Tag[] {
  assert.ok(html.startsWith('<!doctype html>\n'), 'doctype');
  const body = html.slice('<!doctype html>'.length);
  const tags: Tag[] = [];
  const open: string[] = [];
  let i = 0;
  let text = '';
  while (i < body.length) {
    const char = body.charAt(i);
    if (char !== '<') {
      text += char;
      i += 1;
      continue;
    }
    escaped(text, 'text');
    text = '';
    const end = body.indexOf('>', i);
    assert.notEqual(end, -1, 'unterminated tag');
    const inner = body.slice(i + 1, end);
    i = end + 1;
    if (inner.startsWith('/')) {
      assert.equal(open.pop(), inner.slice(1), `unexpected </${inner.slice(1)}>`);
      continue;
    }
    const name = /^[a-z0-9]+/.exec(inner)?.[0] ?? '';
    const allowed = PAGE_TAGS.get(name);
    assert.ok(allowed, `tag not allowed: <${inner}>`);
    const attributes = new Map<string, string>();
    let rest = inner.slice(name.length);
    while (rest.length > 0) {
      const match = ATTRIBUTE.exec(rest);
      assert.ok(match, `malformed attributes: <${inner}>`);
      const [whole, attribute = '', value = ''] = match;
      assert.ok(allowed.includes(attribute), `attribute not allowed: ${attribute} on <${name}>`);
      assert.ok(!attributes.has(attribute), `duplicate attribute ${attribute}`);
      escaped(value, `<${name} ${attribute}>`);
      attributes.set(attribute, decode(value));
      rest = rest.slice(whole.length);
    }
    tags.push({ name, attributes });
    if (!VOID.has(name)) open.push(name);
  }
  escaped(text, 'text');
  assert.deepEqual(open, [], 'unclosed elements');
  return tags;
}

/** Všetky `id` a ciele `#…` dokumentu: každá kotva musí mať cieľ, id sú jedinečné. / Anchors resolve, ids unique. */
export function checkAnchors(tags: readonly Tag[]): void {
  const ids = tags.flatMap((tag) => (tag.attributes.has('id') ? [tag.attributes.get('id') as string] : []));
  assert.equal(new Set(ids).size, ids.length, 'duplicate id');
  for (const tag of tags) {
    for (const name of ['href', 'aria-labelledby']) {
      const value = tag.attributes.get(name);
      if (name === 'href' && value?.startsWith('#')) assert.ok(ids.includes(value.slice(1)), `missing anchor ${value}`);
      if (name === 'aria-labelledby' && value !== undefined) assert.ok(ids.includes(value), `missing label ${value}`);
    }
  }
}

export const count = (tags: readonly Tag[], name: string): number => tags.filter((tag) => tag.name === name).length;
export const withClass = (tags: readonly Tag[], className: string): Tag[] =>
  tags.filter((tag) => (tag.attributes.get('class') ?? '').split(' ').includes(className));
