// Vlastnostné testy stránky a údajov webu s deterministickým generátorom: platné stránky knižnice sa náhodne
// pokazia (zmazané, nahradené a pridané polia, zákerné hodnoty, cudzie sekcie) a k nim náhodné sekcie od nuly.
// Vlastnosti: overenie nikdy nevyhodí výnimku, vždy vráti buď zmrazený výsledok bez prototypov, alebo chyby
// so známymi kódmi a cestami JSON Pointer; platný výsledok prejde cez JSON nezmenený.
// Property tests: mutated library pages and random sections never throw and always yield a result or known issues.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ISSUE_CODES } from '../src/blocks/issues.ts';
import { LIMITS } from '../src/blocks/model.ts';
import { ICONS, PAGE_ISSUE_CODES, QUERY_SOURCES, SECTION_TYPES, SURFACES } from '../src/stranky/model.ts';
import type { PageContext, PageIssue } from '../src/stranky/model.ts';
import { parsePage, parseWeb } from '../src/stranky/parse.ts';
import { KNIZNICA_CONTEXT, strankyKniznice, text, webKniznice } from './support/kniznica.ts';
import { hasOnlyNullPrototypes } from './support/plain.ts';
import { FORBIDDEN_PIECES, Random, TEXT_PIECES, URL_PIECES } from './support/random.ts';

const RUNS = 1500;
const KNOWN_CODES = new Set<string>([...ISSUE_CODES, ...PAGE_ISSUE_CODES]);
const KEYS = ['typ', 'id', 'nadpis', 'perex', 'povrch', 'skupina', 'polozky', 'dotaz', 'odkaz', 'sk', 'cs', 'en', 'hu', 'stranka', 'obrazok', 'alt', 'decorative', 'hlavny', 'bocny', 'dokument', 'variant', 'zdroj', 'pocet', 'kategoria', 'tlacidla', 'medzery', 'rozvrhnutie', 'hlavicky', 'riadky', 'bunky', 'otazky', 'moznosti', 'spravna', 'vacsi', 'hodnota', '__proto__', 'constructor', 'style', 'html'];
const CONTEXTS: readonly PageContext[] = [
  KNIZNICA_CONTEXT,
  { languages: ['sk'], defaultLanguage: 'sk', categories: 0 },
  { languages: ['cs', 'sk'], defaultLanguage: 'cs', categories: 8 },
  { languages: ['en', 'sk', 'cs'], defaultLanguage: 'en', categories: 3 },
];

type Json = Record<string, unknown>;

function randomString(r: Random): string {
  const pieces = r.pick([TEXT_PIECES, URL_PIECES, FORBIDDEN_PIECES, ['#s-novinky', '#b-obsah', '#s-', 'kat-', 'kat-7', 'kat-9', ...SURFACES, ...ICONS, ...QUERY_SOURCES, ...SECTION_TYPES]]);
  return r.string(pieces, 4);
}

/** Zákerná hodnota (typy, hranice, prototypy, hlboké vnorenie). / A hostile value. */
function hostile(r: Random, depth = 0): unknown {
  switch (r.int(14)) {
    case 0:
      return null;
    case 1:
      return r.pick([0, -1, 1.5, 6, 7, 8, 21, 401, Number.NaN, Number.MAX_SAFE_INTEGER + 2, -0]);
    case 2:
      return r.chance(0.5);
    case 3:
      return randomString(r);
    case 4:
      return [];
    case 5:
      return {};
    case 6:
      return JSON.parse('{"__proto__":{"sk":"x"},"sk":"y"}') as unknown;
    case 7:
      return { sk: randomString(r) };
    case 8:
      return { sk: [text(randomString(r))] };
    case 9:
      return { stranka: randomString(r) };
    case 10:
      return depth < 3 ? Array.from({ length: r.int(4) }, () => hostile(r, depth + 1)) : 'x';
    case 11:
      return depth < 3 ? { [r.pick(KEYS)]: hostile(r, depth + 1) } : {};
    case 12:
      return { typ: r.pick(SECTION_TYPES) };
    default:
      return new Array<unknown>(r.pick([13, 41, 100_000]));
  }
}

/** Náhodný kontajner (objekt alebo pole) vnútri hodnoty. / A random object or array inside the value. */
function containers(value: unknown, found: object[] = []): object[] {
  if (typeof value === 'object' && value !== null) {
    found.push(value);
    for (const child of Object.values(value)) containers(child, found);
  }
  return found;
}

/** Jedna náhodná zmena na náhodnom mieste. / One random change at a random place. */
function mutate(r: Random, root: Json, donors: readonly Json[]): void {
  const target = r.pick(containers(root)) as Record<string, unknown>;
  const keys = Object.keys(target);
  const key = keys.length > 0 && r.chance(0.8) ? r.pick(keys) : Array.isArray(target) ? String(target.length) : r.pick(KEYS);
  switch (r.int(5)) {
    case 0:
      if (Array.isArray(target)) target.splice(Number(key), 1);
      else delete target[key];
      break;
    case 1: {
      // Cudzia sekcia na nečakanom mieste. / A section from another page in an unexpected place.
      const donor = r.pick(donors);
      const sections = donor['sekcie'] as unknown[];
      target[key] = structuredClone(r.pick(sections));
      break;
    }
    case 2:
      if (Array.isArray(target) && target.length > 0) target.push(structuredClone(target[r.int(target.length)]));
      else target[key] = hostile(r);
      break;
    default:
      target[key] = hostile(r);
  }
}

function checkResult(result: ReturnType<typeof parsePage> | ReturnType<typeof parseWeb>, label: string): void {
  assert.ok(Object.isFrozen(result), label);
  assert.ok(hasOnlyNullPrototypes(result), label);
  if (result.ok) return;
  const issues: readonly PageIssue[] = result.issues;
  assert.ok(issues.length > 0 && issues.length <= LIMITS.issues + 1, label);
  assert.ok(Object.isFrozen(issues), label);
  for (const issue of issues) {
    assert.ok(KNOWN_CODES.has(issue.code), `${label}: ${issue.code}`);
    assert.ok(issue.path === '' || issue.path.startsWith('/'), `${label}: ${issue.path}`);
  }
}

describe('parsePage – properties', () => {
  it('never throws on mutated library pages and keeps every result well-formed', () => {
    const r = new Random(0x5eed_0015);
    const pages = Object.values(strankyKniznice());
    let accepted = 0;
    for (let run = 0; run < RUNS; run += 1) {
      const page = structuredClone(r.pick(pages));
      const changes = r.chance(0.3) ? 0 : 1 + r.int(3);
      for (let change = 0; change < changes; change += 1) mutate(r, page, pages);
      const context = r.chance(0.7) ? KNIZNICA_CONTEXT : r.pick(CONTEXTS);
      let result: ReturnType<typeof parsePage> | undefined;
      assert.doesNotThrow(() => {
        result = parsePage(page, context);
      }, `run ${run}`);
      assert.ok(result);
      checkResult(result, `run ${run}`);
      if (result.ok) {
        accepted += 1;
        assert.deepEqual(parsePage(JSON.parse(JSON.stringify(result.page)), context), result, `run ${run}: idempotent`);
      }
    }
    // Generátor musí skúšať platné aj neplatné stránky. / The generator must exercise both outcomes.
    assert.ok(accepted > RUNS / 10 && accepted < RUNS * 0.9, `accepted ${accepted} of ${RUNS}`);
  });

  it('never throws on random sections built from scratch', () => {
    const r = new Random(0xc0ffee);
    for (let run = 0; run < RUNS; run += 1) {
      const sections = Array.from({ length: 1 + r.int(4) }, () => {
        const section: Json = { typ: r.chance(0.9) ? r.pick(SECTION_TYPES) : randomString(r) };
        const fields = r.int(6);
        for (let index = 0; index < fields; index += 1) section[r.pick(KEYS)] = hostile(r);
        return section;
      });
      const result = parsePage({ schema: 1, sekcie: sections }, r.pick(CONTEXTS));
      checkResult(result, `run ${run}`);
    }
  });
});

describe('parseWeb – properties', () => {
  it('never throws on mutated site data and keeps every result well-formed', () => {
    const r = new Random(0x0bad_f00d);
    let accepted = 0;
    for (let run = 0; run < RUNS; run += 1) {
      const site = webKniznice();
      const changes = r.chance(0.3) ? 0 : 1 + r.int(2);
      for (let change = 0; change < changes; change += 1) mutate(r, site, [{ sekcie: [site['ponuka'], site['kontakt']] }]);
      const context = r.chance(0.7) ? KNIZNICA_CONTEXT : r.pick(CONTEXTS);
      const result = parseWeb(site, context);
      checkResult(result, `run ${run}`);
      if (result.ok) {
        accepted += 1;
        assert.deepEqual(parseWeb(JSON.parse(JSON.stringify(result.web)), context), result, `run ${run}: idempotent`);
      }
    }
    assert.ok(accepted > RUNS / 10 && accepted < RUNS * 0.9, `accepted ${accepted} of ${RUNS}`);
  });
});
