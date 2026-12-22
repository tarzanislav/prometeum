// Register portálov, normalizácia hostiteľa a smerovanie verejnej časti (ADR-0013), vrátane zákerných vstupov.
// Portal registry, host normalisation and public routing, including hostile input.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAX_HOST_LENGTH } from '../src/portals/host.ts';
import {
  EMPTY_REGISTRY,
  REGISTRY_LIMITS,
  RESERVED_NAMES,
  classifyHost,
  findPortal,
  isReservedName,
  languageFromPath,
  normalizeHost,
  parseRegistry,
  portalName,
  routeRequest,
} from '../src/index.ts';
import type { Portal, PortalRegistry, RegistryResult, Route, RouteRequest } from '../src/index.ts';

const DOMAIN = 'prometeum.app';

const kniznica = () => ({
  slug: 'kniznica',
  status: 'preparing',
  languages: ['sk', 'cs', 'en'],
  defaultLanguage: 'sk',
  name: { sk: 'Knižnica', cs: 'Knihovna', en: 'Library' },
});

const registryInput = (...portals: unknown[]) => ({ schema: 1, portals });

function valid(input: unknown): PortalRegistry {
  const result = parseRegistry(input);
  assert.ok(result.ok, JSON.stringify(result));
  return result.registry;
}

function issues(input: unknown): string[] {
  const result: RegistryResult = parseRegistry(input);
  assert.equal(result.ok, false, 'expected the registry to be rejected');
  return result.ok ? [] : result.issues.map((issue) => `${issue.path} ${issue.code}`);
}

/** Jeden portál s upraveným poľom. / One portal with one field changed. */
function portalIssues(change: Record<string, unknown>): string[] {
  return issues(registryInput({ ...kniznica(), ...change }));
}

describe('normalizeHost()', () => {
  it('lowercases ASCII and drops the port and one trailing dot', () => {
    assert.equal(normalizeHost('prometeum.app'), 'prometeum.app');
    assert.equal(normalizeHost('KNIZNICA.Prometeum.APP'), 'kniznica.prometeum.app');
    assert.equal(normalizeHost('prometeum.app:443'), 'prometeum.app');
    assert.equal(normalizeHost('prometeum.app:8443'), 'prometeum.app');
    assert.equal(normalizeHost('prometeum.app:65535'), 'prometeum.app');
    assert.equal(normalizeHost('prometeum.app.'), 'prometeum.app');
    assert.equal(normalizeHost('Prometeum.App.:443'), 'prometeum.app');
  });

  it('keeps punycode (IDN) labels and plain IPv4 shapes', () => {
    assert.equal(normalizeHost('xn--kninica-0ya.prometeum.app'), 'xn--kninica-0ya.prometeum.app');
    assert.equal(normalizeHost('127.0.0.1'), '127.0.0.1');
  });

  it('rejects empty, malformed and non-string input', () => {
    for (const raw of ['', '.', '..', '.prometeum.app', 'prometeum.app..', 'prometeum..app', ':443', 'prometeum.app:', 'prometeum.app:65536', 'prometeum.app:123456', 'prometeum.app:-1', '-a.prometeum.app', 'a-.prometeum.app']) {
      assert.equal(normalizeHost(raw), null, raw);
    }
    for (const raw of [undefined, null, 1, {}, ['prometeum.app']]) assert.equal(normalizeHost(raw), null);
  });

  it('rejects anything outside ASCII letters, digits, dots and hyphens', () => {
    const hostile = [
      'knižnica.prometeum.app', // IDN v Unicode – len punycode / Unicode IDN, only punycode is accepted
      '\u212Aniznica.prometeum.app', // znak kelvina → „k“ po toLowerCase / the Kelvin sign lowercases to "k"
      'prometeum.\u0130pp', // „\u0130“ → „i\u0307“
      'prometeum\u3002app', // ideografická bodka / ideographic full stop
      'prometeum.app\u200b', // nulová šírka / zero width space
      'prometeum.app\u0000',
      'prometeum.app\n',
      ' prometeum.app',
      'pro meteum.app',
      'a_b.prometeum.app',
      'user@prometeum.app',
      'prometeum.app/x',
      'prometeum.app\\x',
      '%6bniznica.prometeum.app',
      '[::1]',
      '[::1]:443',
    ];
    for (const raw of hostile) assert.equal(normalizeHost(raw), null, JSON.stringify(raw));
  });

  it('limits the whole name to 253 characters and labels to 63', () => {
    const label = 'a'.repeat(63);
    const longest = [label, label, label, 'a'.repeat(61)].join('.');
    assert.equal(longest.length, MAX_HOST_LENGTH);
    assert.equal(normalizeHost(longest), longest);
    assert.equal(normalizeHost(`${longest}.`), longest);
    assert.equal(normalizeHost(`${longest}:443`), longest);
    assert.equal(normalizeHost(`${longest}a`), null);
    assert.equal(normalizeHost(`${longest}a.`), null);
    assert.equal(normalizeHost(`${'a'.repeat(64)}.prometeum.app`), null);
    assert.equal(normalizeHost('a'.repeat(100_000)), null);
  });
});

describe('classifyHost()', () => {
  it('recognises the platform domain and one level of subdomains', () => {
    assert.deepEqual(classifyHost('prometeum.app', DOMAIN), { kind: 'apex' });
    assert.deepEqual(classifyHost('PROMETEUM.APP.:443', DOMAIN), { kind: 'apex' });
    assert.deepEqual(classifyHost('kniznica.prometeum.app', DOMAIN), { kind: 'subdomain', label: 'kniznica' });
    assert.deepEqual(classifyHost('Kniznica.Prometeum.App.:8443', DOMAIN), { kind: 'subdomain', label: 'kniznica' });
    assert.ok(Object.isFrozen(classifyHost('kniznica.prometeum.app', DOMAIN)));
  });

  it('treats other hosts, deeper levels and look-alikes as foreign', () => {
    for (const host of ['a.kniznica.prometeum.app', 'evilprometeum.app', 'prometeum.app.evil.example', 'prometeum.ap', 'app', 'localhost', '127.0.0.1', 'example.org', '', 'knižnica.prometeum.app']) {
      assert.deepEqual(classifyHost(host, DOMAIN), { kind: 'foreign' }, host);
    }
  });

  it('rejects everything when the platform domain itself is not valid', () => {
    for (const domain of ['', 'app', 'Prometeum.app', 'prometeum.app.', 'prometeum.app:443', 'pro meteum.app']) {
      assert.deepEqual(classifyHost('prometeum.app', domain), { kind: 'foreign' }, domain);
      assert.deepEqual(classifyHost('kniznica.prometeum.app', domain), { kind: 'foreign' }, domain);
    }
  });
});

describe('RESERVED_NAMES', () => {
  it('reserves the platform modules and technical names', () => {
    for (const name of ['sprava', 'hra', 'subory', 'aktivity', 'skuska', 'dielna', 'api', 'www', 'mail', 'admin', 'status', 'cdn', 'static']) {
      assert.ok(isReservedName(name), name);
    }
    assert.equal(isReservedName('kniznica'), false);
    assert.equal(isReservedName('WWW'), false, 'names are compared after normalisation only');
  });

  it('is a frozen list of unique, valid lowercase labels', () => {
    assert.ok(Object.isFrozen(RESERVED_NAMES));
    assert.equal(new Set(RESERVED_NAMES).size, RESERVED_NAMES.length);
    for (const name of RESERVED_NAMES) assert.equal(normalizeHost(`${name}.${DOMAIN}`), `${name}.${DOMAIN}`, name);
  });
});

describe('parseRegistry()', () => {
  it('accepts the first portal and returns a deeply frozen registry without prototypes', () => {
    const registry = valid(registryInput(kniznica()));
    assert.equal(registry.schema, 1);
    assert.equal(registry.portals.length, 1);
    const [portal] = registry.portals;
    assert.ok(portal);
    assert.equal(portal.slug, 'kniznica');
    assert.equal(portal.status, 'preparing');
    assert.deepEqual([...portal.languages], ['sk', 'cs', 'en']);
    assert.equal(portal.defaultLanguage, 'sk');
    assert.deepEqual({ ...portal.name }, { sk: 'Knižnica', cs: 'Knihovna', en: 'Library' });
    for (const object of [registry, registry.portals, portal, portal.languages, portal.name]) assert.ok(Object.isFrozen(object));
    for (const object of [registry, portal, portal.name]) assert.equal(Object.getPrototypeOf(object), null);
  });

  it('treats array holes as missing values, also with a polluted Object.prototype', () => {
    const polluted = Object.prototype as Record<string, unknown>;
    try {
      polluted[1] = { ...kniznica(), slug: 'podvrh' };
      assert.deepEqual(issues({ schema: 1, portals: [kniznica(), , ] }), ['/portals/1 field.missing']);
      polluted[1] = 'cs';
      assert.deepEqual(issues(registryInput({ ...kniznica(), languages: ['sk', , 'en'] })), ['/portals/0/languages portal.languagesInvalid']);
    } finally {
      delete polluted[1];
    }
  });

  it('accepts an empty registry and portals with fewer languages', () => {
    assert.equal(valid(registryInput()).portals.length, 0);
    const portal = valid(registryInput({ ...kniznica(), languages: ['en'], defaultLanguage: 'en', name: { en: 'Library' } })).portals[0];
    assert.deepEqual(portal?.languages, ['en']);
  });

  it('normalises names to NFC and returns a copy', () => {
    const input = registryInput({ ...kniznica(), name: { sk: 'Kniz\u030cnica', cs: 'Knihovna', en: 'Library' } });
    const registry = valid(input);
    assert.equal(registry.portals[0]?.name.sk, 'Knižnica');
    input.portals.length = 0;
    assert.equal(registry.portals.length, 1);
  });

  it('rejects a document that is not a plain object', () => {
    for (const input of [undefined, null, 'x', 1, [], new Date(), new (class Registry {})()]) {
      assert.ok(issues(input).length > 0);
    }
    assert.deepEqual(issues(undefined), [' field.missing']);
    assert.deepEqual(issues([]), [' type.notObject']);
    assert.ok(parseRegistry(Object.assign(Object.create(null) as object, registryInput(kniznica()))).ok);
  });

  it('rejects unknown fields, including __proto__ and symbols', () => {
    assert.deepEqual(issues({ ...registryInput(), extra: 1 }), ['/extra field.unknown']);
    assert.deepEqual(issues(JSON.parse('{"schema":1,"portals":[],"__proto__":{"x":1}}')), ['/__proto__ field.unknown']);
    assert.deepEqual(issues({ ...registryInput(), [Symbol('x')]: 1 }), [' field.unknown']);
    assert.deepEqual(issues({ ...registryInput(), ['a b']: 1 }), [' field.unknown']);
    assert.deepEqual(portalIssues({ owner: 'someone' }), ['/portals/0/owner field.unknown']);
    assert.deepEqual(portalIssues({ name: { sk: 'Knižnica', cs: 'Knihovna', en: 'Library', hu: 'Könyvtár' } }), ['/portals/0/name/hu field.unknown']);
  });

  it('ignores inherited fields', () => {
    const input = Object.assign(Object.create({ extra: 1 }) as object, registryInput());
    assert.deepEqual(issues(input), [' type.notObject']);
    const portal = Object.assign(Object.create(null) as object, kniznica());
    Object.setPrototypeOf(portal, null);
    assert.ok(parseRegistry(registryInput(portal)).ok);
  });

  it('checks the schema version and the portal list', () => {
    assert.deepEqual(issues({ portals: [] }), ['/schema field.missing']);
    assert.deepEqual(issues({ schema: 2, portals: [] }), ['/schema registry.schemaUnsupported']);
    assert.deepEqual(issues({ schema: '1', portals: [] }), ['/schema registry.schemaUnsupported']);
    assert.deepEqual(issues({ schema: 1 }), ['/portals field.missing']);
    assert.deepEqual(issues({ schema: 1, portals: {} }), ['/portals type.notArray']);
    const many = Array.from({ length: REGISTRY_LIMITS.portals + 1 }, () => ({}));
    assert.deepEqual(issues({ schema: 1, portals: many }), ['/portals registry.tooManyPortals']);
    assert.deepEqual(issues(registryInput(null, [])), ['/portals/0 type.notObject', '/portals/1 type.notObject']);
    assert.deepEqual(issues(registryInput(undefined)), ['/portals/0 field.missing']);
  });

  it('accepts only safe, unreserved and unique slugs', () => {
    for (const slug of ['abc', 'kniznica', 'zs-hlavna', 'gymnazium2', 'a1b', 'a'.repeat(REGISTRY_LIMITS.slugMax)]) {
      assert.ok(parseRegistry(registryInput({ ...kniznica(), slug })).ok, slug);
    }
    const invalid = ['', 'ab', 'a'.repeat(REGISTRY_LIMITS.slugMax + 1), 'Kniznica', '1zs', '-abc', 'abc-', 'ab--cd', 'xn--kninica-0ya', 'knižnica', 'kniz_nica', 'kniz.nica', 'kniz nica', ' abc', 7, null, ['abc']];
    for (const slug of invalid) assert.deepEqual(portalIssues({ slug }), ['/portals/0/slug portal.slugInvalid'], String(slug));
    assert.deepEqual(portalIssues({ slug: undefined }), ['/portals/0/slug field.missing']);
    for (const slug of ['www', 'sprava', 'api', 'admin', 'mta-sts']) assert.deepEqual(portalIssues({ slug }), ['/portals/0/slug portal.slugReserved'], slug);
    assert.deepEqual(issues(registryInput(kniznica(), kniznica())), ['/portals/1/slug portal.slugDuplicate']);
  });

  it('checks the status', () => {
    assert.equal(valid(registryInput({ ...kniznica(), status: 'published' })).portals[0]?.status, 'published');
    assert.deepEqual(portalIssues({ status: undefined }), ['/portals/0/status field.missing']);
    for (const status of ['public', 'Preparing', '', 1, null]) {
      assert.deepEqual(portalIssues({ status }), ['/portals/0/status portal.statusInvalid'], String(status));
    }
  });

  it('checks the languages and the default language', () => {
    assert.deepEqual(portalIssues({ languages: undefined }), ['/portals/0/languages field.missing']);
    assert.deepEqual(portalIssues({ languages: 'sk' }), ['/portals/0/languages type.notArray']);
    for (const languages of [[], ['sk', 'sk'], ['sk', 'cz'], ['sk', 'cs', 'en', 'hu'], ['SK'], [null]]) {
      assert.deepEqual(portalIssues({ languages, name: { sk: 'Knižnica' } }), ['/portals/0/languages portal.languagesInvalid'], JSON.stringify(languages));
    }
    assert.deepEqual(portalIssues({ defaultLanguage: undefined }), ['/portals/0/defaultLanguage field.missing']);
    assert.deepEqual(portalIssues({ defaultLanguage: 'hu' }), ['/portals/0/defaultLanguage portal.defaultLanguageInvalid']);
    assert.deepEqual(
      portalIssues({ languages: ['cs', 'en'], name: { cs: 'Knihovna', en: 'Library' } }),
      ['/portals/0/defaultLanguage portal.defaultLanguageInvalid'],
    );
  });

  it('requires a valid name in every language of the portal and in no other', () => {
    assert.deepEqual(portalIssues({ name: undefined }), ['/portals/0/name field.missing']);
    assert.deepEqual(portalIssues({ name: 'Knižnica' }), ['/portals/0/name type.notObject']);
    assert.deepEqual(portalIssues({ name: { sk: 'Knižnica', cs: 'Knihovna' } }), ['/portals/0/name/en field.missing']);
    const bad = ['', ' Knižnica', 'Knižnica ', '\u200b', '\u2800', 'Kni\u0000žnica', 'Kni\u202ežnica', 'Kni\u{E0041}žnica', '\ud800', 'K'.repeat(REGISTRY_LIMITS.nameLength + 1), 7, null];
    // Skryté a formátovacie znaky kdekoľvek v názve (nález N2). / Hidden and format characters anywhere (N2).
    const hidden = ['\u00ad', '\u2060', '\ufeff', '\u200b', '\u200c', '\u200d', '\u200e', '\u061c', '\u180e', '\u0600', '\ufe0f', '\u3164', '\u115f', '\u2800', '\u{E0001}', '\u{1D173}'];
    for (const character of hidden) bad.push(`Kni${character}žnica`, `Knižnica${character}`);
    for (const sk of bad) {
      assert.deepEqual(portalIssues({ name: { sk, cs: 'Knihovna', en: 'Library' } }), ['/portals/0/name/sk portal.nameInvalid'], JSON.stringify(sk));
    }
    // Text, ktorý sa po NFC predĺži nad limit. / Text that grows beyond the limit under NFC.
    const growing = '\u0958'.repeat(REGISTRY_LIMITS.nameLength);
    assert.equal(growing.normalize('NFC').length > REGISTRY_LIMITS.nameLength, true);
    assert.deepEqual(portalIssues({ name: { sk: growing, cs: 'Knihovna', en: 'Library' } }), ['/portals/0/name/sk portal.nameInvalid']);
  });

  it('keeps ordinary names with spaces, dashes, digits and accents', () => {
    for (const sk of ['Školská knižnica', 'Knižnica – Brno 2', 'Bibliothèque', 'Kniha\u00a0a\u00a0svet']) {
      assert.equal(valid(registryInput({ ...kniznica(), name: { sk, cs: 'Knihovna', en: 'Library' } })).portals[0]?.name.sk, sk);
    }
  });

  it('reports every issue at once and never returns part of a registry', () => {
    const result = parseRegistry(registryInput(kniznica(), { ...kniznica(), slug: 'admin', status: 'x' }));
    assert.equal(result.ok, false);
    assert.deepEqual(result.ok ? [] : result.issues.map((issue) => issue.code), ['portal.slugReserved', 'portal.statusInvalid']);
    assert.ok(!result.ok && Object.isFrozen(result.issues) && Object.isFrozen(result.issues[0]));
  });

  it('rejects input that throws while being read', () => {
    const trap = new Proxy({}, { ownKeys: () => { throw new Error('boom'); } });
    assert.deepEqual(issues(trap), [' registry.unreadable']);
    const getter = { schema: 1, get portals(): unknown { throw new Error('boom'); } };
    assert.deepEqual(issues(getter), [' registry.unreadable']);
  });

  it('finds portals by slug and names them in a language', () => {
    const registry = valid(registryInput(kniznica()));
    const portal = findPortal(registry, 'kniznica');
    assert.ok(portal);
    assert.equal(findPortal(registry, 'neznamy'), undefined);
    assert.equal(findPortal(EMPTY_REGISTRY, 'kniznica'), undefined);
    assert.equal(portalName(portal, 'cs'), 'Knihovna');
    const english = valid(registryInput({ ...kniznica(), languages: ['en'], defaultLanguage: 'en', name: { en: 'Library' } })).portals[0];
    assert.ok(english);
    assert.equal(portalName(english, 'sk'), 'kniznica', 'a language outside the portal falls back to the slug');
    assert.ok(Object.isFrozen(EMPTY_REGISTRY) && Object.isFrozen(EMPTY_REGISTRY.portals));
  });
});

describe('routeRequest()', () => {
  const registry = valid(registryInput(kniznica()));
  const request = (host: string, pathname = '/', extra: Partial<RouteRequest> = {}): RouteRequest => ({
    method: 'GET',
    host,
    pathname,
    search: '',
    ...extra,
  });
  // Výsledky sú objekty bez prototypu; na porovnanie ich skopírujeme. / Routes have no prototype; copy to compare.
  const route = (host: string, pathname = '/', extra: Partial<RouteRequest> = {}): Route => ({
    ...routeRequest(request(host, pathname, extra), registry, DOMAIN),
  });
  const kind = (host: string, pathname = '/', extra: Partial<RouteRequest> = {}): string => route(host, pathname, extra).kind;

  it('serves the gateway on the platform domain for GET and HEAD', () => {
    assert.equal(kind('prometeum.app'), 'gateway');
    assert.equal(kind('prometeum.app', '/cs/'), 'gateway');
    assert.equal(kind('prometeum.app', '/.well-known/security.txt'), 'gateway');
    assert.equal(kind('PROMETEUM.APP.:443', '/', { method: 'HEAD' }), 'gateway');
  });

  it('allows only GET and HEAD on platform hosts, and rejects foreign hosts first', () => {
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS', 'TRACE', 'CONNECT', 'get', '']) {
      assert.equal(kind('prometeum.app', '/', { method }), 'methodNotAllowed', method);
      assert.equal(kind('kniznica.prometeum.app', '/', { method }), 'methodNotAllowed', method);
      assert.equal(kind('nic.prometeum.app', '/', { method }), 'methodNotAllowed', method);
      assert.equal(kind('example.org', '/', { method }), 'misdirected', method);
    }
  });

  it('redirects www permanently to the platform domain with path and query', () => {
    assert.deepEqual(route('www.prometeum.app', '/cs/', { search: '?a=1&b=%20' }), { kind: 'redirect', location: 'https://prometeum.app/cs/?a=1&b=%20' });
    assert.deepEqual(route('WWW.prometeum.app.', '/'), { kind: 'redirect', location: 'https://prometeum.app/' });
    // Cesta „//…“ ostáva cestou na doméne platformy, nie inou adresou. / "//…" stays a path on the platform domain.
    assert.deepEqual(route('www.prometeum.app', '//evil.example/'), { kind: 'redirect', location: 'https://prometeum.app//evil.example/' });
    for (const [pathname, search] of [['@evil.example', ''], ['evil', ''], ['/a b', ''], ['/a\r\nSet-Cookie: x', ''], ['/', 'x'], ['/', '?a b'], ['/ž', '']] as const) {
      assert.deepEqual(route('www.prometeum.app', pathname, { search }), { kind: 'redirect', location: 'https://prometeum.app/' }, JSON.stringify([pathname, search]));
    }
  });

  it('serves the coming-soon page on / and /<language>/ of the portal, and the same 404 for every other path', () => {
    const home = routeRequest(request('kniznica.prometeum.app'), registry, DOMAIN);
    assert.equal(home.kind, 'portal');
    assert.equal(home.kind === 'portal' ? home.portal : undefined, registry.portals[0]);
    assert.ok(Object.isFrozen(home) && Object.getPrototypeOf(home) === null);
    assert.deepEqual(route('kniznica.prometeum.app', '/cs/'), { kind: 'portal', portal: registry.portals[0], language: 'cs' });
    assert.deepEqual(route('kniznica.prometeum.app', '/en/'), { kind: 'portal', portal: registry.portals[0], language: 'en' });
    assert.deepEqual(route('kniznica.prometeum.app', '/'), { kind: 'portal', portal: registry.portals[0], language: 'sk' });
    // Jazyk len z cesty – Accept-Language sa nečíta. / The language comes from the path only.
    assert.equal(kind('kniznica.prometeum.app', '/', { search: '?utm=x' }), 'portal');
    for (const [pathname, language] of [['/cs/x', 'cs'], ['/en/x/', 'en'], ['/hu/', 'sk'], ['/x', 'sk'], ['//', 'sk'], ['/.well-known/', 'sk'], ['/.well-known/x', 'sk'], ['/sk/x/', 'sk'], ['/%73k/', 'sk']] as const) {
      assert.deepEqual(route('kniznica.prometeum.app', pathname), { kind: 'notFound', language }, pathname);
    }
    // Nekanonické podoby úvodných adries: jediné 301 ako pri vytlačenom portáli. / Non-canonical homes get one 301.
    for (const [pathname, location] of [['/sk/', '/'], ['/sk', '/'], ['/SK/', '/'], ['/index.html', '/'], ['/sk/index.html', '/'], ['/cs', '/cs/'], ['/EN/', '/en/'], ['/cs/index.html', '/cs/']] as const) {
      assert.deepEqual(route('kniznica.prometeum.app', pathname), { kind: 'redirect', location }, pathname);
    }
    const english = valid(registryInput({ ...kniznica(), languages: ['en'], defaultLanguage: 'en', name: { en: 'Library' } }));
    assert.deepEqual({ ...routeRequest(request('kniznica.prometeum.app'), english, DOMAIN) }, { kind: 'portal', portal: english.portals[0], language: 'en' });
    assert.equal(routeRequest(request('kniznica.prometeum.app', '/cs/'), english, DOMAIN).kind, 'notFound');
  });

  // K1-N5: bodka na konci a port sú pre prehliadač iný pôvod. / A trailing dot or a port is another origin.
  it('redirects a non-canonical host of a known portal to its only address, whatever the status and path', () => {
    const published = valid(registryInput({ ...kniznica(), status: 'published' }));
    for (const register of [registry, published]) {
      for (const host of ['kniznica.prometeum.app.', 'kniznica.prometeum.app:8443', 'kniznica.prometeum.app.:8443', 'Kniznica.Prometeum.App.', 'kniznica.prometeum.app:80']) {
        for (const [pathname, search, location] of [
          ['/', '', '/'], ['/cs/', '?a=1', '/cs/?a=1'], ['/nic', '', '/nic'], ['/robots.txt', '', '/robots.txt'], ['/favicon.svg', '', '/favicon.svg'],
          // Cudzia adresa z cesty nevznikne a znaky mimo ASCII či riadok hlavičky neprejdú. / No open redirect.
          ['//evil.example/', '', '//evil.example/'], ['@evil.example', '', '/'], ['/a\r\nSet-Cookie: x', '', '/'], ['/', '?a b', '/'],
        ] as const) {
          for (const method of ['GET', 'HEAD']) {
            assert.deepEqual({ ...routeRequest(request(host, pathname, { search, method }), register, DOMAIN) }, { kind: 'redirect', location: `https://kniznica.prometeum.app${location}` }, `${host}${pathname}`);
          }
        }
        assert.equal(routeRequest(request(host, '/', { method: 'POST' }), register, DOMAIN).kind, 'methodNotAllowed');
        assert.deepEqual({ ...routeRequest(request(host, '/.well-known/security.txt'), register, DOMAIN) }, { kind: 'redirect', location: 'https://prometeum.app/.well-known/security.txt' });
      }
    }
    // Kanonický tvar (aj veľkými písmenami – prehliadač ich nerozlišuje) sa nepresmeruje. / The canonical form stays.
    for (const host of ['kniznica.prometeum.app', 'KNIZNICA.prometeum.app']) assert.equal(kind(host), 'portal', host);
    // Neznáme, vyhradené a cudzie mená ako doteraz – odpoveď neprezradí nič navyše. / Unknown names are unchanged.
    for (const meno of ['neznamy', 'sprava', 'admin']) {
      for (const pripona of ['.', ':8443', '.:8443']) assert.deepEqual(route(`${meno}.prometeum.app${pripona}`), { kind: 'notFound', language: 'sk' }, `${meno}${pripona}`);
    }
    for (const host of ['example.org.', 'kniznica.prometeum.app.evil.example:8443', 'kniznica.prometeum.app..', 'a.kniznica.prometeum.app.']) assert.equal(kind(host), 'misdirected', host);
  });

  it('hands every path of a published portal to the printed manifest', () => {
    const published = valid(registryInput({ ...kniznica(), status: 'published' }));
    for (const pathname of ['/', '/cs/', '/x', '/index.html', '/.well-known/x', '/o/x.css']) {
      assert.deepEqual({ ...routeRequest(request('kniznica.prometeum.app', pathname), published, DOMAIN) }, { kind: 'published', portal: published.portals[0] }, pathname);
    }
    assert.equal(routeRequest(request('kniznica.prometeum.app', '/favicon.svg'), published, DOMAIN).kind, 'shared');
  });

  it('serves the platform robots.txt on every subdomain except www', () => {
    for (const host of ['kniznica.prometeum.app', 'neznamy.prometeum.app', 'sprava.prometeum.app']) assert.deepEqual(route(host, '/robots.txt'), { kind: 'robots' }, host);
    assert.equal(kind('www.prometeum.app', '/robots.txt'), 'redirect');
    assert.equal(kind('prometeum.app', '/robots.txt'), 'gateway');
    assert.equal(kind('kniznica.prometeum.app', '/robots.txt/'), 'notFound');
  });

  it('takes the language of a path from its first segment only', () => {
    for (const [pathname, language] of [['/', 'sk'], ['/cs', 'cs'], ['/en/a/b', 'en'], ['/sk/', 'sk'], ['/CS/', 'sk'], ['/hu/', 'sk'], ['', 'sk'], ['/cs%2F', 'sk']] as const) {
      assert.equal(languageFromPath(pathname), language, pathname);
    }
  });

  it('answers reserved and unknown names exactly like a missing page', () => {
    for (const host of ['sprava.prometeum.app', 'api.prometeum.app', 'admin.prometeum.app', 'neznamy.prometeum.app', 'xn--kninica-0ya.prometeum.app', 'ab.prometeum.app', '1.prometeum.app']) {
      assert.deepEqual(route(host), { kind: 'notFound', language: 'sk' }, host);
      assert.deepEqual(route(host, '/en/x'), { kind: 'notFound', language: 'en' }, host);
    }
    // Aj keby sa vyhradené meno dostalo do registra mimo parseRegistry. / Even if a reserved name bypassed parseRegistry.
    const forged = { schema: 1, portals: [{ ...registry.portals[0], slug: 'admin' } as Portal] } as const;
    assert.equal(routeRequest(request('admin.prometeum.app'), forged, DOMAIN).kind, 'notFound');
  });

  it('serves shared files on every subdomain, without traversal', () => {
    for (const host of ['kniznica.prometeum.app', 'neznamy.prometeum.app', 'sprava.prometeum.app']) {
      assert.equal(kind(host, '/favicon.svg'), 'shared', host);
      assert.equal(kind(host, '/assets/pripravujeme.17618b48be397c0c.css'), 'shared', host);
      assert.equal(kind(host, '/assets/font-1.v2.woff2'), 'shared', host);
    }
    const blocked = ['/assets/', '/assets/x', '/assets/.css', '/assets/a..css', '/assets/../index.html', '/assets/%2e%2e/index.html', '/assets/a/b.css', '/assets/A.css', '/assets/a.css/', '/favicon.svg/', '/favicon.ico', '/site/assets/x.css'];
    for (const pathname of blocked) assert.equal(kind('kniznica.prometeum.app', pathname), 'notFound', pathname);
  });

  it('redirects security.txt on every subdomain to the platform domain', () => {
    for (const host of ['kniznica.prometeum.app', 'neznamy.prometeum.app', 'sprava.prometeum.app']) {
      assert.deepEqual(route(host, '/.well-known/security.txt'), { kind: 'redirect', location: 'https://prometeum.app/.well-known/security.txt' });
    }
  });

  it('rejects foreign, deeper, malformed and look-alike hosts', () => {
    for (const host of ['example.org', 'a.kniznica.prometeum.app', 'prometeum.app.evil.example', 'evilprometeum.app', 'localhost:8787', '127.0.0.1', '[::1]', '', 'knižnica.prometeum.app', `${'a'.repeat(64)}.prometeum.app`]) {
      assert.deepEqual(route(host), { kind: 'misdirected' }, host);
    }
    assert.equal(routeRequest(request('prometeum.app'), registry, 'not a domain').kind, 'misdirected');
  });
});
