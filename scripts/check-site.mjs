// Kontroly statických stránok (site/) – spúšťa sa v CI aj lokálne: pnpm run check. Pravidlá sú čisté funkcie v jadre
// (packages/jadro/src/tlac/staticke.ts, ADR-0016), tie isté používa brána tlače; tu sa len čítajú súbory.
// Checks for the static site: security headers, CSP, security.txt, robots.txt, language versions, no scripts.
// The rules live in the core (shared with the print gate); this script only reads files. Node.js runs .ts directly.
import { readFile, readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ROBOTS_TXT, checkHeadersFile, checkSecurityTxt, checkStaticHtml, hasHreflang, structureSignature,
} from '../packages/jadro/src/index.ts';
// Hlavičky, ktoré nastavuje Worker (ADR-0013) – jediný zdroj pravdy; _headers sa mu musí rovnať.
import { SECURITY_HEADERS as WORKER_HEADERS, SECURITY_TXT_CONTENT_TYPE } from '../packages/verejna/src/headers.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const site = join(root, 'site');
const errors = [];

async function listFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listFiles(full)));
    else out.push(full);
  }
  return out;
}

// 1) Bezpečnostné hlavičky v site/_headers, ich zhoda s Workerom a CSP (biely zoznam aj výslovné zákazy).
errors.push(...checkHeadersFile(await readFile(join(site, '_headers'), 'utf8'), WORKER_HEADERS, SECURITY_TXT_CONTENT_TYPE));

// 2) security.txt (RFC 9116) a robots.txt (konštanta jadra, ADR-0017 – rovnaká na bráne aj na portáloch).
errors.push(...checkSecurityTxt(await readFile(join(site, '.well-known', 'security.txt'), 'utf8'), Date.now()));
if ((await readFile(join(site, 'robots.txt'), 'utf8')) !== ROBOTS_TXT) errors.push('robots.txt: líši sa od ROBOTS_TXT v jadre (ADR-0017)');

// 3) HTML: jazykové verzie, žiadne skripty ani cudzie zdroje, rovnaká štruktúra prekladov.
const files = await listFiles(site);
const pages = { sk: 'index.html', cs: join('cs', 'index.html'), en: join('en', 'index.html') };
const signatures = {};
const texts = {};
for (const file of files.filter((f) => f.endsWith('.html'))) {
  const rel = relative(site, file);
  const html = await readFile(file, 'utf8');
  texts[rel] = html;
  errors.push(...checkStaticHtml(rel, html));
  signatures[rel] = structureSignature(html);
}
for (const [lang, rel] of Object.entries(pages)) {
  if (!(rel in signatures)) errors.push(`Chýba jazyková verzia ${lang}: site/${rel}`);
}
const base = signatures[pages.sk];
for (const [lang, rel] of Object.entries(pages)) {
  if (rel in signatures && signatures[rel] !== base) errors.push(`Preklad ${lang} (${rel}) má inú štruktúru ako slovenská verzia`);
}
for (const rel of Object.values(pages)) {
  for (const lang of [...Object.keys(pages), 'x-default']) {
    if (!hasHreflang(texts[rel] ?? '', lang)) errors.push(`${rel}: chýba odkaz hreflang="${lang}"`);
  }
}

if (errors.length) {
  for (const e of errors) console.error(`CHYBA: ${e}`);
  console.error(`\nPočet chýb: ${errors.length} / Errors: ${errors.length}`);
  process.exit(1);
}
console.log(`OK – ${files.length} súborov skontrolovaných. / All checks passed.`);
