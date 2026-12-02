// Kontroly dočasnej stránky (M0) – vlastný kód bez závislostí, spúšťa sa v CI aj lokálne: pnpm run check
// Checks for the coming-soon page: security headers, security.txt, language versions, no scripts.
import { readFile, readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
// Hlavičky, ktoré nastavuje Worker (ADR-0013). Node.js načíta .ts priamo (odstránenie typov).
import { SECURITY_HEADERS as WORKER_HEADERS, SECURITY_TXT_CONTENT_TYPE } from '../packages/verejna/src/headers.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const site = join(root, 'site');
const errors = [];
const fail = (msg) => errors.push(msg);

async function listFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listFiles(full)));
    else out.push(full);
  }
  return out;
}

// 1) Bezpečnostné hlavičky v site/_headers
//    Všetky pravidlá sa načítajú; bezpečnostné hlavičky smie nastaviť iba globálne pravidlo /*
//    a žiadne pravidlo ich nesmie odstrániť (riadok „! Názov“).
const SECURITY_HEADERS = [
  'content-security-policy', 'strict-transport-security', 'x-content-type-options', 'x-frame-options',
  'referrer-policy', 'permissions-policy', 'cross-origin-opener-policy', 'cross-origin-resource-policy',
  'cross-origin-embedder-policy', 'x-permitted-cross-domain-policies', 'origin-agent-cluster',
];
const headersText = await readFile(join(site, '_headers'), 'utf8');
const rules = [];
for (const raw of headersText.split(/\r?\n/)) {
  if (/^\s*(#|$)/.test(raw)) continue;
  if (!/^\s/.test(raw)) { rules.push({ pattern: raw.trim(), set: new Map(), removed: [] }); continue; }
  const rule = rules.at(-1);
  if (!rule) { fail(`_headers: hlavička bez pravidla: ${raw.trim()}`); continue; }
  const removal = /^\s+!\s*([A-Za-z-]+)\s*$/.exec(raw);
  const header = /^\s+([A-Za-z-]+)\s*:\s*(.*?)\s*$/.exec(raw);
  if (removal) rule.removed.push(removal[1].toLowerCase());
  else if (header) {
    const name = header[1].toLowerCase();
    if (rule.set.has(name)) fail(`_headers: ${rule.pattern} nastavuje ${name} dvakrát`);
    rule.set.set(name, header[2]);
  } else fail(`_headers: nezrozumiteľný riadok: ${raw.trim()}`);
}
const globals = rules.filter((r) => r.pattern === '/*');
if (globals.length !== 1) fail('_headers: musí existovať práve jedno pravidlo /*');
for (const r of rules) {
  // „! Názov“ je povolené jedine na prepísanie Content-Type súboru security.txt (RFC 9116).
  for (const name of r.removed) {
    const ok = r.pattern === '/.well-known/security.txt' && name === 'content-type' && r.set.has(name);
    if (!ok) fail(`_headers: pravidlo ${r.pattern} odstraňuje hlavičku ${name}`);
  }
  for (const [name, value] of r.set) {
    if (name === 'content-type' && !(r.pattern === '/.well-known/security.txt' && value === 'text/plain; charset=utf-8')) {
      fail(`_headers: pravidlo ${r.pattern} mení Content-Type`);
    }
  }
  if (r.pattern !== '/*') {
    for (const name of r.set.keys()) {
      if (SECURITY_HEADERS.includes(name)) fail(`_headers: bezpečnostnú hlavičku ${name} smie nastaviť len pravidlo /*`);
    }
  }
}
const secRule = rules.find((r) => r.pattern === '/.well-known/security.txt');
if (secRule?.set.get('content-type') !== 'text/plain; charset=utf-8') fail('_headers: chýba Content-Type text/plain; charset=utf-8 pre security.txt');
const headers = globals[0]?.set ?? new Map();

// Worker beží pred statickými súbormi a hlavičky nastavuje v kóde pre každú odpoveď (_headers na odpovede kódu
// neplatí). Sada v kóde a v pravidle /* musí byť rovnaká – nižšie kontroly tak platia pre obe (ADR-0013).
const workerHeaders = new Map(WORKER_HEADERS.map(([name, value]) => [name.toLowerCase(), value]));
if (workerHeaders.size !== WORKER_HEADERS.length) fail('Worker: hlavička je v SECURITY_HEADERS dvakrát');
for (const [name, value] of workerHeaders) {
  if (headers.get(name) !== value) fail(`Worker a _headers sa líšia v hlavičke ${name} (packages/verejna/src/headers.ts)`);
}
for (const name of headers.keys()) {
  if (!workerHeaders.has(name)) fail(`_headers nastavuje ${name}, Worker nie (packages/verejna/src/headers.ts)`);
}
if (SECURITY_TXT_CONTENT_TYPE !== secRule?.set.get('content-type')) fail('Worker a _headers sa líšia v Content-Type pre security.txt');

// CSP sa overuje bielym zoznamom: povolené direktívy a len hodnoty 'none' / 'self'.
const CSP_ALLOWED = {
  'default-src': ["'none'"], 'img-src': ["'self'", "'none'"], 'style-src': ["'self'", "'none'"],
  'font-src': ["'self'", "'none'"], 'manifest-src': ["'self'", "'none'"], 'base-uri': ["'none'"],
  'form-action': ["'none'"], 'frame-ancestors': ["'none'"], 'require-trusted-types-for': ["'script'"],
  'trusted-types': ["'none'"], 'upgrade-insecure-requests': [],
};
const CSP_REQUIRED = ['default-src', 'base-uri', 'form-action', 'frame-ancestors'];
const csp = new Map();
for (const part of (headers.get('content-security-policy') ?? '').split(';')) {
  const [name, ...values] = part.trim().split(/\s+/).filter(Boolean);
  if (!name) continue;
  const key = name.toLowerCase();
  if (csp.has(key)) fail(`CSP: direktíva ${key} je dvakrát`);
  csp.set(key, values);
  if (!(key in CSP_ALLOWED)) { fail(`CSP: nepovolená direktíva ${key}`); continue; }
  if (CSP_ALLOWED[key].length === 0 && values.length) fail(`CSP: ${key} nemá mať hodnotu`);
  for (const v of values) if (!CSP_ALLOWED[key].includes(v)) fail(`CSP: ${key} obsahuje nepovolenú hodnotu ${v}`);
  if (CSP_ALLOWED[key].length && values.length === 0) fail(`CSP: ${key} nemá hodnotu`);
}
for (const d of CSP_REQUIRED) if (!csp.has(d)) fail(`CSP: chýba ${d}`);
const hsts = /^max-age=(\d+)(;|$)/.exec(headers.get('strict-transport-security') ?? '');
if (!hsts || Number(hsts[1]) < 31536000) fail('HSTS chýba alebo max-age < 1 rok');
const expected = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': /^(no-referrer|strict-origin-when-cross-origin|same-origin)$/,
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'x-frame-options': 'DENY',
};
for (const [name, want] of Object.entries(expected)) {
  const got = headers.get(name);
  const ok = typeof want === 'string' ? got === want : want.test(got ?? '');
  if (!ok) fail(`Hlavička ${name} chýba alebo má nesprávnu hodnotu (${got ?? 'chýba'})`);
}
const pp = headers.get('permissions-policy') ?? '';
for (const f of ['camera', 'microphone', 'geolocation', 'payment', 'usb']) {
  if (!new RegExp(`(^|,\\s*)${f}=\\(\\)(,|$)`).test(pp)) fail(`Permissions-Policy nevypína ${f}`);
}

// 2) security.txt (RFC 9116)
const sec = await readFile(join(site, '.well-known', 'security.txt'), 'utf8');
// Len ASCII: Cloudflare podáva .txt bez charset a prehliadač by diakritiku zobrazil zle.
if (/[^\x09\x0a\x0d\x20-\x7e]/.test(sec)) fail('security.txt: obsahuje znaky mimo ASCII');
if (!/^Contact: (mailto:|https:\/\/)\S+$/m.test(sec)) fail('security.txt: chýba platný Contact');
const exp = /^Expires: (\S+)$/m.exec(sec);
if (!exp) fail('security.txt: chýba Expires');
else {
  const days = (Date.parse(exp[1]) - Date.now()) / 86_400_000;
  if (Number.isNaN(days)) fail('security.txt: Expires nie je platný dátum');
  else if (days < 30) fail(`security.txt: platnosť končí o ${Math.floor(days)} dní – obnov Expires`);
  else if (days > 366) fail('security.txt: Expires je viac ako rok dopredu');
}

// 3) HTML: jazykové verzie, žiadne skripty, žiadne cudzie zdroje, rovnaká štruktúra prekladov
const files = await listFiles(site);
const pages = { sk: 'index.html', cs: join('cs', 'index.html'), en: join('en', 'index.html') };
const signatures = {};
for (const file of files.filter((f) => f.endsWith('.html'))) {
  const rel = relative(site, file);
  const html = await readFile(file, 'utf8');
  if (/<script\b/i.test(html)) fail(`${rel}: obsahuje <script>`);
  if (/\son[a-z]+\s*=/i.test(html)) fail(`${rel}: obsahuje obsluhu udalosti on*=`);
  if (/\sstyle\s*=/i.test(html) || /<style\b/i.test(html)) fail(`${rel}: obsahuje vložené štýly (CSP ich zablokuje)`);
  // Zakázané prvky a atribúty (presmerovanie, rámy, formuláre, vložené SVG, javascript: adresy).
  if (/<(meta\s[^>]*http-equiv|base|iframe|frame|object|embed|form|svg|math|template)\b/i.test(html)) fail(`${rel}: obsahuje zakázaný prvok`);
  if (/\ssrcdoc\s*=/i.test(html) || /javascript:/i.test(html)) fail(`${rel}: obsahuje srcdoc alebo javascript:`);
  // Adresy vo všetkých značkách (aj bez úvodzoviek): cudzie zdroje sú povolené len ako bežné odkazy <a>.
  for (const tag of html.matchAll(/<([a-z][a-z0-9-]*)\b([^>]*)>/gi)) {
    const name = tag[1].toLowerCase();
    const attrRe = /\s([a-z:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;
    for (const a of tag[2].matchAll(attrRe)) {
      const attr = a[1].toLowerCase();
      if (!['src', 'href', 'srcset', 'data', 'poster', 'action', 'formaction', 'xlink:href', 'background'].includes(attr)) continue;
      const value = a[2] ?? a[3] ?? a[4] ?? '';
      for (const url of attr === 'srcset' ? value.split(',').map((x) => x.trim().split(/\s+/)[0]) : [value.trim()]) {
        const external = /^(?:[a-z][a-z0-9+.-]*:|\/\/|\\\\)/i.test(url) && !url.startsWith('https://prometeum.app/');
        if (!external) continue;
        if (name === 'a' && attr === 'href' && /^(https:|mailto:)/i.test(url)) continue;
        fail(`${rel}: <${name} ${attr}> odkazuje na cudzí zdroj ${url}`);
      }
    }
  }
  if (!/<html lang="(sk|cs|en)">/.test(html)) fail(`${rel}: chýba alebo je neznámy atribút lang`);
  if (!/<title>[^<]+<\/title>/.test(html)) fail(`${rel}: chýba <title>`);
  if (/\{\{|TODO/.test(html)) fail(`${rel}: obsahuje zástupný text`);
  const body = html.slice(html.indexOf('<body'));
  signatures[rel] = [...body.matchAll(/<([a-z0-9]+)[\s>]/g)].map((m) => m[1]).join(' ');
}
for (const [lang, rel] of Object.entries(pages)) {
  if (!(rel in signatures)) fail(`Chýba jazyková verzia ${lang}: site/${rel}`);
}
const base = signatures[pages.sk];
for (const [lang, rel] of Object.entries(pages)) {
  if (rel in signatures && signatures[rel] !== base) fail(`Preklad ${lang} (${rel}) má inú štruktúru ako slovenská verzia`);
}
for (const rel of Object.values(pages)) {
  const html = await readFile(join(site, rel), 'utf8').catch(() => '');
  for (const lang of [...Object.keys(pages), 'x-default']) {
    if (!html.includes(`hreflang="${lang}" href=`)) fail(`${rel}: chýba odkaz hreflang="${lang}"`);
  }
}

if (errors.length) {
  for (const e of errors) console.error(`CHYBA: ${e}`);
  console.error(`\nPočet chýb: ${errors.length} / Errors: ${errors.length}`);
  process.exit(1);
}
console.log(`OK – ${files.length} súborov skontrolovaných. / All checks passed.`);
