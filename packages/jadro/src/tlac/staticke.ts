// Pravidlá statických stránok (site/) presunuté zo scripts/check-site.mjs do jadra (ADR-0016, bod 7 a 10): hlavičky
// v _headers a ich zhoda s kódom Workera, CSP (biely zoznam a výslovné zákazy), security.txt a HTML (tokenizér vo
// voľnom režime namiesto regulárnych výrazov). Čisté funkcie vracajú zoznam chýb (prázdny = v poriadku).
// Static-site rules moved from check-site.mjs into the core: headers, CSP, security.txt and HTML via the tokenizer.
import { citajCss } from './css.ts';
import type { ChybaCss } from './css.ts';
import { tokenizeHtml } from './tokenizer.ts';
import type { HtmlToken } from './tokenizer.ts';

/** Bezpečnostné hlavičky, ktoré smie nastaviť len pravidlo `/*`. / Headers only the `/*` rule may set. */
export const STATIC_SECURITY_HEADERS = Object.freeze([
  'content-security-policy', 'strict-transport-security', 'x-content-type-options', 'x-frame-options',
  'referrer-policy', 'permissions-policy', 'cross-origin-opener-policy', 'cross-origin-resource-policy',
  'cross-origin-embedder-policy', 'x-permitted-cross-domain-policies', 'origin-agent-cluster',
]);

export interface HeaderRule {
  readonly pattern: string;
  readonly set: ReadonlyMap<string, string>;
  readonly removed: readonly string[];
}

const SECURITY_TXT = '/.well-known/security.txt';
/**
 * Jediné pravidlá, ktoré smú byť v _headers popri `/*` (to sa musí rovnať sade Workera): presný vzor, presná hlavička
 * a presná hodnota. Čokoľvek iné – `Refresh`, `Set-Cookie`, `Location`, CORS, iný vzor – je chyba (K3-N7).
 * The only rules allowed next to `/*`: an exact pattern with an exact header and value; anything else is an error.
 */
const HEADER_PAIRS: ReadonlyMap<string, readonly [name: string, value: string]> = new Map([
  ['/assets/*', ['cache-control', 'public, max-age=31536000, immutable'] as const],
  [SECURITY_TXT, ['content-type', 'text/plain; charset=utf-8'] as const],
]);

/** Prečíta súbor _headers (Cloudflare): pravidlá a chyby zápisu. / Parses a Cloudflare _headers file. */
export function parseHeadersFile(text: string): { readonly rules: readonly HeaderRule[]; readonly errors: readonly string[] } {
  const rules: { pattern: string; set: Map<string, string>; removed: string[] }[] = [];
  const errors: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    if (/^\s*(#|$)/.test(raw)) continue;
    if (!/^\s/.test(raw)) {
      rules.push({ pattern: raw.trim(), set: new Map(), removed: [] });
      continue;
    }
    const rule = rules.at(-1);
    if (!rule) {
      errors.push(`_headers: hlavička bez pravidla: ${raw.trim()}`);
      continue;
    }
    const removal = /^\s+!\s*([A-Za-z-]+)\s*$/.exec(raw);
    // Meno a dvojbodka regexom, hodnota cez trim(): `\s*(.*?)\s*$` by bol na dlhých medzerách polynomiálny (CodeQL).
    // Name and colon by regex, value by trim(): `\s*(.*?)\s*$` would be polynomial on long runs of spaces (CodeQL).
    const header = /^\s+([A-Za-z-]+)\s*:/.exec(raw);
    const value = header === null ? '' : raw.slice(header[0].length).trim();
    if (removal?.[1] !== undefined) rule.removed.push(removal[1].toLowerCase());
    else if (header?.[1] !== undefined && !/[\n\r\u2028\u2029]/.test(value)) {
      const name = header[1].toLowerCase();
      if (rule.set.has(name)) errors.push(`_headers: ${rule.pattern} nastavuje ${name} dvakrát`);
      rule.set.set(name, value);
    } else errors.push(`_headers: nezrozumiteľný riadok: ${raw.trim()}`);
  }
  return { rules, errors };
}

/**
 * Celá kontrola _headers: pravidlá, zhoda pravidla `/*` so sadou Workera (jediný zdroj pravdy je `headers.ts`),
 * CSP a hodnoty bezpečnostných hlavičiek. / The whole _headers check, including equality with the Worker set.
 */
export function checkHeadersFile(text: string, worker: readonly (readonly [string, string])[], securityTxtType: string): string[] {
  const parsed = parseHeadersFile(text);
  const { rules } = parsed;
  const errors = [...parsed.errors];
  const fail = (message: string): void => {
    errors.push(message);
  };
  const globals = rules.filter((rule) => rule.pattern === '/*');
  if (globals.length !== 1) fail('_headers: musí existovať práve jedno pravidlo /*');
  const seen = new Set<string>();
  for (const rule of rules) {
    const pair = HEADER_PAIRS.get(rule.pattern);
    if (rule.pattern !== '/*') {
      // Dve pravidlá s tým istým vzorom Cloudflare spojí do jednej hodnoty. / Cloudflare joins repeated rules.
      if (pair === undefined || seen.has(rule.pattern)) fail(`_headers: nepovolené alebo opakované pravidlo ${rule.pattern}`);
      seen.add(rule.pattern);
      for (const [name, value] of rule.set) {
        if (pair === undefined || name !== pair[0]) fail(`_headers: pravidlo ${rule.pattern} nesmie nastaviť ${name}`);
        else if (value !== pair[1]) fail(`_headers: pravidlo ${rule.pattern} má nastaviť ${name}: ${pair[1]}`);
      }
    }
    // „! Názov“ je povolené jedine na prepísanie Content-Type súboru security.txt (RFC 9116).
    for (const name of rule.removed) {
      if (!(rule.pattern === SECURITY_TXT && name === 'content-type' && rule.set.has(name))) fail(`_headers: pravidlo ${rule.pattern} odstraňuje hlavičku ${name}`);
    }
    for (const [name, value] of rule.set) {
      if (name === 'content-type' && !(rule.pattern === SECURITY_TXT && value === 'text/plain; charset=utf-8')) fail(`_headers: pravidlo ${rule.pattern} mení Content-Type`);
      if (rule.pattern !== '/*' && STATIC_SECURITY_HEADERS.includes(name)) fail(`_headers: bezpečnostnú hlavičku ${name} smie nastaviť len pravidlo /*`);
    }
  }
  const security = rules.find((rule) => rule.pattern === SECURITY_TXT);
  if (security?.set.get('content-type') !== 'text/plain; charset=utf-8') fail('_headers: chýba Content-Type text/plain; charset=utf-8 pre security.txt');
  if (securityTxtType !== security?.set.get('content-type')) fail('Worker a _headers sa líšia v Content-Type pre security.txt');
  const headers = globals[0]?.set ?? new Map<string, string>();
  // Worker nastavuje hlavičky v kóde (_headers na odpovede kódu neplatí): sada musí byť rovnaká (ADR-0013, 0016).
  const workerHeaders = new Map(worker.map(([name, value]) => [name.toLowerCase(), value]));
  if (workerHeaders.size !== worker.length) fail('Worker: hlavička je v SECURITY_HEADERS dvakrát');
  for (const [name, value] of workerHeaders) {
    if (headers.get(name) !== value) fail(`Worker a _headers sa líšia v hlavičke ${name} (packages/verejna/src/headers.ts)`);
  }
  for (const name of headers.keys()) if (!workerHeaders.has(name)) fail(`_headers nastavuje ${name}, Worker nie (packages/verejna/src/headers.ts)`);
  errors.push(...checkCsp(headers.get('content-security-policy') ?? ''), ...checkSecurityValues(headers));
  return errors;
}

// CSP: povolené direktívy a len hodnoty 'none' / 'self'. / Allowed directives and values.
const CSP_ALLOWED: Readonly<Record<string, readonly string[]>> = Object.freeze({
  'default-src': ["'none'"], 'img-src': ["'self'", "'none'"], 'style-src': ["'self'", "'none'"],
  'font-src': ["'self'", "'none'"], 'manifest-src': ["'self'", "'none'"], 'base-uri': ["'none'"],
  'form-action': ["'none'"], 'frame-ancestors': ["'none'"], 'require-trusted-types-for': ["'script'"],
  'trusted-types': ["'none'"], 'upgrade-insecure-requests': [],
});
const CSP_REQUIRED = Object.freeze(['default-src', 'base-uri', 'form-action', 'frame-ancestors']);

/**
 * Výslovne zakázané hodnoty CSP (ADR-0016, bod 10) – hlásia sa aj vtedy, keby ich niekto pridal do bieleho zoznamu:
 * `'strict-dynamic'`, `'unsafe-*'`, `data:`, `blob:`, `*`, schéma či hostiteľ. / Explicitly banned CSP sources.
 */
export function forbiddenCspSource(value: string): boolean {
  const lower = value.toLowerCase();
  // Aj 'wasm-unsafe-eval' (Strážca I9) – biely zoznam ho odmietne tiež, toto je výslovný zákaz. / Explicit ban.
  return lower === "'strict-dynamic'" || lower.includes('unsafe-') || lower.includes('*') || lower.includes(':') || lower.includes('.') || !lower.startsWith("'");
}

/** CSP: biely zoznam direktív a hodnôt a výslovné zákazy. / CSP allowlist and explicit bans. */
export function checkCsp(policy: string): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const part of policy.split(';')) {
    const [name, ...values] = part.trim().split(/\s+/).filter(Boolean);
    if (name === undefined) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) errors.push(`CSP: direktíva ${key} je dvakrát`);
    seen.add(key);
    for (const value of values) if (forbiddenCspSource(value)) errors.push(`CSP: ${key} obsahuje zakázanú hodnotu ${value}`);
    const allowed = Object.hasOwn(CSP_ALLOWED, key) ? CSP_ALLOWED[key] : undefined;
    if (allowed === undefined) {
      errors.push(`CSP: nepovolená direktíva ${key}`);
      continue;
    }
    if (allowed.length === 0 && values.length > 0) errors.push(`CSP: ${key} nemá mať hodnotu`);
    if (allowed.length > 0 && values.length === 0) errors.push(`CSP: ${key} nemá hodnotu`);
    for (const value of values) if (!allowed.includes(value)) errors.push(`CSP: ${key} obsahuje nepovolenú hodnotu ${value}`);
  }
  for (const directive of CSP_REQUIRED) if (!seen.has(directive)) errors.push(`CSP: chýba ${directive}`);
  return errors;
}

function checkSecurityValues(headers: ReadonlyMap<string, string>): string[] {
  const errors: string[] = [];
  const hsts = /^max-age=(\d+)(;|$)/.exec(headers.get('strict-transport-security') ?? '');
  if (!hsts || Number(hsts[1]) < 31_536_000) errors.push('HSTS chýba alebo max-age < 1 rok');
  const expected: readonly (readonly [string, string | RegExp])[] = [
    ['x-content-type-options', 'nosniff'],
    ['referrer-policy', /^(no-referrer|strict-origin-when-cross-origin|same-origin)$/],
    ['cross-origin-opener-policy', 'same-origin'],
    ['cross-origin-resource-policy', 'same-origin'],
    ['x-frame-options', 'DENY'],
  ];
  for (const [name, want] of expected) {
    const got = headers.get(name);
    const ok = typeof want === 'string' ? got === want : want.test(got ?? '');
    if (!ok) errors.push(`Hlavička ${name} chýba alebo má nesprávnu hodnotu (${got ?? 'chýba'})`);
  }
  const permissions = headers.get('permissions-policy') ?? '';
  for (const feature of ['camera', 'microphone', 'geolocation', 'payment', 'usb']) {
    if (!new RegExp(`(^|,\\s*)${feature}=\\(\\)(,|$)`).test(permissions)) errors.push(`Permissions-Policy nevypína ${feature}`);
  }
  return errors;
}

/** security.txt podľa RFC 9116; `now` v ms (platnosť Expires). / security.txt checks; `now` in ms. */
export function checkSecurityTxt(text: string, now: number): string[] {
  const errors: string[] = [];
  // Len ASCII: Cloudflare podáva .txt bez charset a prehliadač by diakritiku zobrazil zle.
  if (/[^\x09\x0a\x0d\x20-\x7e]/.test(text)) errors.push('security.txt: obsahuje znaky mimo ASCII');
  if (!/^Contact: (mailto:|https:\/\/)\S+$/m.test(text)) errors.push('security.txt: chýba platný Contact');
  const expires = /^Expires: (\S+)$/m.exec(text);
  if (!expires?.[1]) errors.push('security.txt: chýba Expires');
  else {
    const days = (Date.parse(expires[1]) - now) / 86_400_000;
    if (Number.isNaN(days)) errors.push('security.txt: Expires nie je platný dátum');
    else if (days < 30) errors.push(`security.txt: platnosť končí o ${Math.floor(days)} dní – obnov Expires`);
    else if (days > 366) errors.push('security.txt: Expires je viac ako rok dopredu');
  }
  return errors;
}

// Prvky, ktoré statická stránka nesmie mať (presmerovanie, rámy, formuláre, vložené SVG, surový text). / Banned elements.
const STATIC_FORBIDDEN = new Set(['base', 'iframe', 'frame', 'object', 'embed', 'form', 'svg', 'math', 'template', 'xmp', 'noembed', 'noframes', 'noscript', 'plaintext', 'textarea']);
// Atribúty s adresou; ping je zoznam adries oddelených medzerou (Strážca N1). / URL attributes; ping is a list.
const URL_ATTRIBUTES = new Set(['src', 'href', 'srcset', 'data', 'poster', 'action', 'formaction', 'xlink:href', 'background', 'ping', 'cite', 'longdesc']);

/** Adresa tak, ako ju prečíta prehliadač: bez tabulátorov, nových riadkov a okrajových riadiacich znakov. */
function urlAsParsed(value: string): string {
  return value.replace(/[\t\n\r]/g, '').replace(/^[\u0000- ]+|[\u0000- ]+$/g, '');
}

/**
 * Pravidlá ručne písanej stránky zo site/: bez skriptov, obsluhy udalostí, vložených štýlov, zakázaných prvkov
 * a cudzích zdrojov; známy `lang`, neprázdny `<title>`, bez zástupného textu. S `assets` musí každá adresa
 * `/assets/…` viesť na existujúci súbor. / Rules for a hand-written page; with `assets`, /assets/ links must exist.
 */
export function checkStaticHtml(rel: string, html: string, assets?: ReadonlySet<string>): string[] {
  const errors = new Set<string>();
  const result = tokenizeHtml(html, false);
  if (!result.ok) return [`${rel}: HTML sa nedá prečítať (${result.kod} na pozícii ${result.pozicia})`];
  if (/javascript:/i.test(html)) errors.add(`${rel}: obsahuje srcdoc alebo javascript:`);
  if (/\{\{|TODO/.test(html)) errors.add(`${rel}: obsahuje zástupný text`);
  let lang = false;
  let title = false;
  for (const [index, token] of result.tokeny.entries()) {
    if (token.typ !== 'zaciatok') continue;
    const { meno, atributy } = token;
    if (meno === 'script') errors.add(`${rel}: obsahuje <script>`);
    if (meno === 'style') errors.add(`${rel}: obsahuje vložené štýly (CSP ich zablokuje)`);
    const attribute = (name: string): string | undefined => atributy.find(([key]) => key === name)?.[1];
    if (STATIC_FORBIDDEN.has(meno) || (meno === 'meta' && attribute('http-equiv') !== undefined)) errors.add(`${rel}: obsahuje zakázaný prvok`);
    if (meno === 'html' && /^(sk|cs|en)$/.test(attribute('lang') ?? '')) lang = true;
    if (meno === 'title') title = titleText(result.tokeny, index);
    for (const [name, value] of atributy) {
      if (name.startsWith('on')) errors.add(`${rel}: obsahuje obsluhu udalosti on*=`);
      if (name === 'style') errors.add(`${rel}: obsahuje vložené štýly (CSP ich zablokuje)`);
      if (name === 'srcdoc' || /javascript:/i.test(urlAsParsed(value))) errors.add(`${rel}: obsahuje srcdoc alebo javascript:`);
      if (!URL_ATTRIBUTES.has(name)) continue;
      const urls = name === 'srcset' ? value.split(',').map((item) => item.trim().split(/\s+/)[0] ?? '') : name === 'ping' ? value.split(/\s+/).filter(Boolean) : [value];
      for (const raw of urls) {
        const url = urlAsParsed(raw);
        if (assets && url.startsWith('/assets/') && !assets.has(url)) errors.add(`${rel}: <${meno} ${name}> odkazuje na neexistujúci súbor ${url}`);
        // Cudzie zdroje sú povolené len ako bežné odkazy <a> (https:, mailto:). / Foreign sources only as links.
        const external = /^(?:[a-z][a-z0-9+.-]*:|\/\/|\\\\|\/\\|\\\/)/i.test(url) && !url.startsWith('https://prometeum.app/');
        if (!external || (meno === 'a' && name === 'href' && /^(https:|mailto:)/i.test(url))) continue;
        errors.add(`${rel}: <${meno} ${name}> odkazuje na cudzí zdroj ${url}`);
      }
    }
  }
  if (!lang) errors.add(`${rel}: chýba alebo je neznámy atribút lang`);
  if (!title) errors.add(`${rel}: chýba <title>`);
  return [...errors];
}

// Mená zátvoriek v HTML; číselné odkazy sa dekódujú zvlášť. / Named bracket references.
const BRACKET_NAMES: ReadonlyMap<string, string> = new Map([
  ['lsqb', '['], ['lbrack', '['], ['rsqb', ']'], ['rbrack', ']'], ['lcub', '{'], ['lbrace', '{'], ['rcub', '}'], ['rbrace', '}'],
]);
/** Text tak, ako ho uvidí čitateľ: dekódované odkazy na znaky a NFKC („［“ → „[“). / Text as a reader sees it. */
function visibleText(text: string): string {
  return text
    .replace(/&#(?:x([0-9a-f]+)|([0-9]+));?/gi, (_, hex: string | undefined, decimal: string | undefined) => {
      const code = hex === undefined ? Number(decimal) : Number.parseInt(hex, 16);
      return code <= 0x10ffff ? String.fromCodePoint(code) : '\uFFFD';
    })
    .replace(/&([a-z]{4,6});/g, (whole, name: string) => BRACKET_NAMES.get(name) ?? whole)
    .normalize('NFKC');
}
// Zátvorky okrem okrúhlych; „ a ‚ sú v Unicode tiež otváracia interpunkcia. / Brackets except (), without „ and ‚.
const PLACEHOLDER = /(?![()„‚])\p{Ps}[^\p{Ps}\p{Pe}\n]{0,80}(?:(?!\))\p{Pe})?|(?!\))\p{Pe}/gu;
// Údaje vlastníka zapísané veľkými písmenami aj bez zátvoriek. / The owner's items in capitals, even without brackets.
const OWNER_WORDS = /PREVÁDZKOVATEĽ|LEHOTA|KONTAKTNÝ E-MAIL|ZODPOVEDNÝ ZA SÚHLASY/g;

/**
 * Zástupný text (napr. „[PREVÁDZKOVATEĽ]“), ktorý má pred zverejnením nahradiť údaj vlastníka. Chybou je každá
 * zátvorka okrem okrúhlej, aj osamotená, zapísaná entitou či v inej podobe, a meno údaja veľkými písmenami –
 * v súboroch site/ (okrem assets/) nemajú čo robiť.
 * A placeholder must never be published; any bracket but the round one and the item names in capitals are errors.
 */
export function checkPlaceholders(rel: string, text: string): string[] {
  const visible = visibleText(text);
  const found = new Set([...(visible.match(PLACEHOLDER) ?? []), ...(visible.replace(PLACEHOLDER, ' ').match(OWNER_WORDS) ?? [])]);
  return [...found].map((item) => `${rel}: zástupný text ${item} – pred zverejnením ho nahraď skutočným údajom`);
}

function titleText(tokens: readonly HtmlToken[], index: number): boolean {
  const text = tokens[index + 1];
  const close = tokens[index + 2];
  return text?.typ === 'text' && text.text.trim() !== '' && close?.typ === 'koniec' && close.meno === 'title';
}

/** Štruktúra tela stránky (mená začiatočných značiek od <body>) – preklady ju musia mať rovnakú. / Body structure. */
export function structureSignature(html: string): string {
  const result = tokenizeHtml(html, false);
  if (!result.ok) return '';
  const names: string[] = [];
  for (const token of result.tokeny) {
    if (token.typ !== 'zaciatok') continue;
    if (token.meno === 'body' || names.length > 0) names.push(token.meno);
  }
  return names.join(' ');
}

/** Má stránka `<link rel="alternate" hreflang="<jazyk>" href=…>`? / Does the page link this language version? */
export function hasHreflang(html: string, language: string): boolean {
  const result = tokenizeHtml(html, false);
  if (!result.ok) return false;
  return result.tokeny.some((token) => {
    if (token.typ !== 'zaciatok' || token.meno !== 'link') return false;
    const get = (name: string): string | undefined => token.atributy.find(([key]) => key === name)?.[1];
    return get('rel') === 'alternate' && get('hreflang') === language && (get('href') ?? '') !== '';
  });
}

/** Meno spoločného súboru: `meno.<16 hex>.<typ>` (ADR-0016 bod 9). / A shared asset name with a content hash. */
export const ASSET_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*\.([0-9a-f]{16})\.[a-z0-9]+$/;

/**
 * Súbor v site/assets/: plochý, meno s hashom obsahu (prvých 16 hex číslic SHA-256, ktoré dodá volajúci).
 * A file in site/assets/: a flat name carrying the first 16 hex digits of the content's SHA-256.
 */
export function checkAssetName(name: string, sha256: string): string | null {
  const match = ASSET_NAME.exec(name);
  if (!match) return `assets/${name}: meno nemá tvar meno.<hash>.<typ> (ADR-0016, bod 9)`;
  return match[1] === sha256.slice(0, 16) ? null : `assets/${name}: hash v mene nesedí s obsahom (ADR-0016, bod 9)`;
}

const STATIC_CSS_FORBIDDEN = ['@import', 'expression(', 'javascript:', 'image-set(', 'image(', 'src(', 'element(', 'cross-fade(', '-moz-binding'];
// Vlastnosť IE „behavior“ (nie scroll-behavior). / The IE behavior property, not scroll-behavior.
const BEHAVIOR = /(?:^|[^a-z0-9-])behavior\s*:/;
const URL_LEN_ASSETS = 'url() smie viesť len na existujúci súbor /assets/ s hashom';
const CHYBY_CSS: Readonly<Record<ChybaCss, string>> = Object.freeze({
  znak: 'obsahuje riadiaci znak (aj CR či FF)',
  komentar: 'neukončený komentár',
  retazec: 'neukončený reťazec alebo nový riadok v reťazci',
  escape: 'escape „\\“ mimo reťazca',
  url: URL_LEN_ASSETS,
  html: 'obsahuje „<!--“ alebo „-->“',
});

/**
 * Spoločné statické CSS (site/assets/): `url(…)` len na existujúce súbory `/assets/meno.<hash>.<typ>`, žiadne
 * `@import`, výrazy ani iné načítanie, escape „\“ len v reťazcoch a nikdy „</“. Komentáre sa nečítajú; čo spoločné
 * čítanie (css.ts) neprečíta, je chyba.
 * Shared static CSS: url() only to existing hashed assets, no other loading, escapes only inside strings; anything
 * the shared reader cannot read is an error.
 */
export function checkStaticCss(rel: string, css: string, assets: ReadonlySet<string>): string[] {
  const errors = new Set<string>();
  if (css.includes('</')) errors.add(`${rel}: obsahuje „</“`);
  const { chyby, kod, adresy } = citajCss(css);
  for (const chyba of chyby) errors.add(`${rel}: ${CHYBY_CSS[chyba]}`);
  for (const word of STATIC_CSS_FORBIDDEN) if (kod.includes(word)) errors.add(`${rel}: obsahuje zakázané ${word}`);
  if (BEHAVIOR.test(kod)) errors.add(`${rel}: obsahuje zakázané behavior:`);
  for (const adresa of adresy) {
    if (!adresa.startsWith('/assets/') || !ASSET_NAME.test(adresa.slice('/assets/'.length)) || !assets.has(adresa)) errors.add(`${rel}: ${URL_LEN_ASSETS}`);
  }
  return [...errors];
}
