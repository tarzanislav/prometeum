import assert from 'node:assert/strict';
import { it } from 'node:test';
import * as core from '../src/index.ts';
import type { Block, BlockType, Catalog, ContentDocument, Issue, ParseResult } from '../src/index.ts';

it('exposes the public API', () => {
  assert.deepEqual(Object.keys(core).sort(), [
    'ALLOWED_METHODS',
    'BLOCK_TYPES',
    'CATALOGS',
    'DAILY_SOURCES',
    'DEFAULT_LANGUAGE',
    'EMPTY_REGISTRY',
    'HTML_ALLOWLIST',
    'ICONS',
    'ISSUE_CODES',
    'LANGUAGES',
    'LIMITS',
    'MARKS',
    'MOTIFS',
    'PAGE_ISSUE_CODES',
    'PAGE_LIMITS',
    'PAGE_SCHEMA_VERSION',
    'PORTAL_STATUSES',
    'QUERY_SOURCES',
    'REGISTRY_ISSUE_CODES',
    'REGISTRY_LIMITS',
    'REGISTRY_SCHEMA_VERSION',
    'RENDER_ERROR_CODES',
    'RESERVED_NAMES',
    'RenderError',
    'SCHEMA_VERSION',
    'SECTION_TYPES',
    'SECURITY_TXT_PATH',
    'SURFACES',
    'classifyHost',
    'findPortal',
    'isLanguage',
    'isReservedName',
    'message',
    'negotiateLanguage',
    'normalizeHost',
    'parseDocument',
    'parsePage',
    'parseRegistry',
    'parseWeb',
    'placeholderNames',
    'portalName',
    'renderDocument',
    'renderPage',
    'renderPortalNotFound',
    'renderPortalPage',
    'routeRequest',
  ]);
});

it('exports only deeply frozen objects, so nobody can change the rules at runtime', () => {
  const unfrozen: string[] = [];
  const visit = (value: unknown, path: string): void => {
    if (typeof value !== 'object' || value === null) return;
    if (!Object.isFrozen(value)) unfrozen.push(path);
    for (const [key, child] of Object.entries(value)) visit(child, `${path}.${key}`);
  };
  for (const [name, value] of Object.entries(core)) visit(value, name);
  assert.deepEqual(unfrozen, []);
});

it('parses and renders through the public API', () => {
  const result: ParseResult = core.parseDocument({
    schema: core.SCHEMA_VERSION,
    language: core.DEFAULT_LANGUAGE,
    blocks: [{ id: 'a', type: 'paragraph', content: [{ type: 'text', text: 'Ahoj <svet>' }] }],
  });
  assert.ok(result.ok);
  const document: ContentDocument = result.document;
  assert.equal(core.renderDocument(document), '<p>Ahoj &lt;svet&gt;</p>');
  const failed = core.parseDocument({});
  const issues: readonly Issue[] = failed.ok ? [] : failed.issues;
  assert.deepEqual(JSON.parse(JSON.stringify(issues)), [{ path: '/schema', code: 'field.missing' }]);
});

// Typ bloku z únie Block sa musí zhodovať so zoznamom BLOCK_TYPES. / Block['type'] must equal BlockType.
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const blockTypesMatch: Equal<Block['type'], BlockType> = true;
void blockTypesMatch;

// Kontroly typov: neúplný alebo rozšírený katalóg musí zlyhať už pri `pnpm run typecheck`.
// Type-level checks: an incomplete or extended catalog must fail type checking.
// @ts-expect-error – chýbajúce kľúče / missing keys
const incomplete: Catalog = { 'app.name': 'Prometeum' };
const extended: Catalog = {
  ...core.CATALOGS.sk,
  // @ts-expect-error – kľúč, ktorý slovenčina nepozná / a key Slovak does not define
  'extra.key': 'x',
};
void incomplete;
void extended;
