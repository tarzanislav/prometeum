// Nezávislá prísna kontrola výstupu renderera: len povolené značky a atribúty, správne vnorenie,
// žiadny neescapovaný znak. Zámerne nepoužíva nič z testovaného kódu.
// Independent strict checker for renderer output; deliberately shares no code with the renderer.
import assert from 'node:assert/strict';

const ALLOWED: ReadonlyMap<string, readonly string[]> = new Map([
  ['p', []], ['h2', ['id']], ['h3', ['id']], ['h4', ['id']], ['ul', []], ['ol', []], ['li', []],
  ['blockquote', []], ['figure', []], ['figcaption', []], ['a', ['href', 'rel']],
  ['strong', []], ['em', []], ['code', []], ['sub', []], ['sup', []], ['br', []], ['hr', []],
  ['img', ['src', 'alt', 'width', 'height', 'loading', 'decoding', 'fetchpriority']],
]);
const VOID = new Set(['br', 'hr', 'img']);
const ENTITIES = new Map([['&amp;', '&'], ['&lt;', '<'], ['&gt;', '>'], ['&quot;', '"'], ['&#39;', "'"]]);
const ATTRIBUTE = /^ ([a-z]+)="([^"]*)"/;

export interface Tag {
  readonly name: string;
  readonly attributes: ReadonlyMap<string, string>;
}

/** Nahradí päť povolených entít znakmi. / Decodes the five entities the renderer may emit. */
export function decode(text: string): string {
  return text.replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => ENTITIES.get(entity) ?? entity);
}

/**
 * Text bez značiek: úseky medzi značkami sa dekódujú každý zvlášť a spoja. Značky sa nečistia regexom (CodeQL
 * „Incomplete multi-character sanitization“ – `a<script` by regex nechal celé); neukončená značka = chyba, takže
 * z HTML vo výsledku nikdy neostane „<“ (len z entity `&lt;` v texte). / Text content between tags, entities decoded;
 * an unterminated tag fails instead of leaking markup.
 */
export function textContent(html: string): string {
  let text = '';
  let i = 0;
  while (i < html.length) {
    const start = html.indexOf('<', i);
    if (start === -1) {
      text += decode(html.slice(i));
      break;
    }
    text += decode(html.slice(i, start));
    const end = html.indexOf('>', start);
    assert.notEqual(end, -1, 'unterminated tag');
    i = end + 1;
  }
  return text;
}

function checkEscaped(text: string, where: string): void {
  for (let i = 0; i < text.length; i += 1) {
    const char = text.charAt(i);
    assert.ok(!'<>"\''.includes(char), `${where}: unescaped ${JSON.stringify(char)}`);
    if (char === '&') {
      const entity = [...ENTITIES.keys()].find((name) => text.startsWith(name, i));
      assert.ok(entity, `${where}: bare ampersand`);
    }
  }
}

function parseTag(inner: string): Tag {
  const name = /^[a-z0-9]+/.exec(inner)?.[0] ?? '';
  const allowed = ALLOWED.get(name);
  assert.ok(allowed, `tag not allowed: <${inner}>`);
  const attributes = new Map<string, string>();
  let rest = inner.slice(name.length);
  while (rest.length > 0) {
    const match = ATTRIBUTE.exec(rest);
    assert.ok(match, `malformed attributes: <${inner}>`);
    const [whole, attribute = '', value = ''] = match;
    assert.ok(allowed.includes(attribute), `attribute not allowed: ${attribute} on <${name}>`);
    assert.ok(!attributes.has(attribute), `duplicate attribute ${attribute}`);
    checkEscaped(value, `<${name} ${attribute}>`);
    attributes.set(attribute, decode(value));
    rest = rest.slice(whole.length);
  }
  return { name, attributes };
}

/**
 * Overí, že HTML obsahuje len povolené prvky a atribúty, je dobre vnorené a všetko je escapované.
 * Asserts allowlisted elements and attributes, proper nesting and escaping; returns the opening tags.
 */
export function checkHtml(html: string): Tag[] {
  const tags: Tag[] = [];
  const open: string[] = [];
  let text = '';
  let i = 0;
  while (i < html.length) {
    const char = html.charAt(i);
    if (char !== '<') {
      text += char;
      i += 1;
      continue;
    }
    checkEscaped(text, 'text');
    text = '';
    const end = html.indexOf('>', i);
    assert.notEqual(end, -1, 'unterminated tag');
    const inner = html.slice(i + 1, end);
    if (inner.startsWith('/')) {
      assert.equal(open.pop(), inner.slice(1), `unexpected </${inner.slice(1)}>`);
    } else {
      const tag = parseTag(inner);
      tags.push(tag);
      if (!VOID.has(tag.name)) open.push(tag.name);
    }
    i = end + 1;
  }
  checkEscaped(text, 'text');
  assert.deepEqual(open, [], 'unclosed elements');
  return tags;
}

/** Bezpečné tvary adries vo výstupe (nezávisle od url.ts). / Safe URL shapes, checked independently of url.ts. */
const SAFE_HREF = /^(?:https?:\/\/[a-z0-9.-]+(?::[0-9]+)?(?:[/?#][\x21-\x7e]*)?|mailto:[A-Za-z0-9._+-]+@[a-z0-9.-]+|\/(?![/\\])[\x21-\x7e]*|#[\x21-\x7e]+)$/;
const SAFE_SRC = /^(?:https:\/\/[a-z0-9.-]+(?::[0-9]+)?(?:[/?#][\x21-\x7e]*)?|\/(?![/\\])[\x21-\x7e]*)$/;
const UNSAFE_IN_URL = /[\\"'<>`\s]/;

export function checkUrls(tags: readonly Tag[]): void {
  for (const tag of tags) {
    const href = tag.attributes.get('href');
    if (href !== undefined) {
      assert.match(href, SAFE_HREF);
      assert.doesNotMatch(href.replaceAll("'", ''), UNSAFE_IN_URL);
    }
    const src = tag.attributes.get('src');
    if (src !== undefined) {
      assert.match(src, SAFE_SRC);
      assert.doesNotMatch(src.replaceAll("'", ''), UNSAFE_IN_URL);
    }
    const rel = tag.attributes.get('rel');
    if (rel !== undefined) assert.equal(rel, 'external noopener noreferrer');
  }
}
