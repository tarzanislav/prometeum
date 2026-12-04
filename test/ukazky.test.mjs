// Ukážky ukazky/kniznica (ADR-0016): údaje prejdú overením, obrázky sú rastre so správnym podpisom a rozmermi,
// každá stránka sa vykreslí v každom jazyku len s povolenými značkami a atribútmi (HTML_ALLOWLIST), interné odkazy
// vedú na vytlačené stránky či kotvy a nezverejnené položky ani súbory sa na stránku nedostanú (IDOR).
// Minimálny ovládač podľa ukazky/README.md – skutočnú tlač píše C1 v @prometeum/tlac.
// The library samples: data parse, images are valid rasters, every page renders with allowlisted HTML only,
// internal links resolve and unpublished items never reach a page. A minimal driver following ukazky/README.md.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { ASSETS, parseTemaSablony, vytvorCssTemy, vzhladTemy } from '../packages/dizajn/src/index.ts';
import { HTML_ALLOWLIST, LANGUAGES, parsePage, parseWeb, renderPortalNotFound, renderPortalPage } from '../packages/jadro/src/index.ts';

const KOREN = new URL('../ukazky/kniznica/', import.meta.url);
const json = async (cesta) => JSON.parse(await readFile(new URL(cesta, KOREN), 'utf8'));
const sha = (obsah) => createHash('sha256').update(obsah).digest('hex');
const DATUM = '2026-12-04';

const portal = await json('portal.json');
const temaVstup = await json('tema.json');
const stranky = await json('stranky.json');
const subory = await json('subory.json');

/** Rozmery rastra z hlavičky súboru (PNG, JPEG, WebP). / Raster size from the file header. */
function rozmery(typ, b) {
  if (typ === 'png') {
    assert.equal(b.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    return [b.readUInt32BE(16), b.readUInt32BE(20)];
  }
  if (typ === 'jpg') {
    assert.equal(b.subarray(0, 3).toString('hex'), 'ffd8ff');
    for (let i = 2; i < b.length;) {
      const znacka = b[i + 1];
      if (znacka >= 0xc0 && znacka <= 0xc3) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
      i += 2 + b.readUInt16BE(i + 2);
    }
    throw new Error('JPEG bez SOF');
  }
  assert.equal(typ, 'webp');
  assert.equal(b.subarray(0, 4).toString('latin1') + b.subarray(8, 12).toString('latin1'), 'RIFFWEBP');
  const druh = b.subarray(12, 16).toString('latin1');
  if (druh === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  if (druh === 'VP8L') {
    const v = b.readUInt32LE(21);
    return [(v & 0x3fff) + 1, ((v >> 14) & 0x3fff) + 1];
  }
  return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
}

/** Ovládač nad priečinkom ukážok (len zverejnené, práva verejnosti). / A driver over the samples. */
async function tlac() {
  const jazyky = portal.jazyky;
  const pred = portal.predvolenyJazyk;
  const tema = parseTemaSablony(temaVstup);
  assert.ok(tema.ok, 'tema.json');
  const css = vytvorCssTemy(tema.tema, portal.akcent);
  const web = parseWeb(await json('web.json'), { languages: jazyky, defaultLanguage: pred });
  assert.ok(web.ok, JSON.stringify(web.issues));
  const subor = new Map();
  for (const s of subory) {
    const bajty = await readFile(new URL(`subory/${s.subor}`, KOREN));
    assert.deepEqual(rozmery(s.typ, bajty), [s.sirka, s.vyska], s.id);
    if (s.zverejnene === true) subor.set(s.id, { src: `/o/${sha(bajty)}.${s.typ}`, sirka: s.sirka, vyska: s.vyska });
  }
  const domov = (j) => (j === pred ? '/' : `/${j}/`);
  const cestaStranky = (id, j) => {
    const s = stranky.find((x) => x.id === id);
    return s ? domov(j) + (s.cesta ? `${s.cesta}/` : '') : null;
  };
  const zdroje = new Map();
  const polozky = async (zdroj) => {
    if (!zdroje.has(zdroj)) zdroje.set(zdroj, await json(`polozky/${zdroj}.json`));
    return zdroje.get(zdroj);
  };
  for (const zdroj of ['clanky', 'oznamy', 'udalosti', 'materialy', 'odporucania', 'kniha-mesiaca', 'cisla-casopisu']) await polozky(zdroj);
  const preloz = (p, j) => {
    const jazyk = p.nazov[j] !== undefined ? j : pred;
    const L = (v) => (v === undefined ? undefined : (v[jazyk] ?? v[pred]));
    const out = { id: p.id, nazov: L(p.nazov), odkaz: typeof p.odkaz === 'string' ? p.odkaz : cestaStranky(p.odkaz.stranka, j) };
    if (jazyk !== j) out.lang = jazyk;
    for (const k of ['popis', 'stitok', 'podpis']) if (p[k] !== undefined) out[k] = L(p[k]);
    if (p.datum !== undefined) out.datum = p.datum;
    if (p.kategoria !== undefined) out.kategoria = p.kategoria;
    if (p.obrazok !== undefined) {
      const s = subor.get(p.obrazok.subor);
      if (s === undefined) throw new Error('nezverejnený súbor');
      out.obrazok = { ...s, alt: p.obrazok.decorative ? null : L(p.obrazok.alt) };
    }
    if (p.material !== undefined) {
      out.material = { velkost: p.material.velkost, format: p.material.format };
      if (p.material.predmet) out.material.predmet = L(p.material.predmet);
      if (p.material.rocnik) out.material.rocnik = L(p.material.rocnik);
    }
    return out;
  };
  const dotaz = (j) => (q) => {
    let vsetky = zdroje.get(q.zdroj).filter((p) => p.zverejnene === true);
    if (q.filter) vsetky = vsetky.filter((p) => p.zaradenie?.includes(q.filter));
    if (q.poradie === 'najnovsie') vsetky.sort((a, b) => (a.datum < b.datum ? 1 : -1));
    if (q.poradie === 'najblizsie') vsetky = vsetky.filter((p) => p.datum >= DATUM).sort((a, b) => (a.datum < b.datum ? -1 : 1));
    return vsetky.slice(0, q.pocet ?? (q.zdroj === 'kniha-mesiaca' ? 1 : 20)).map((p) => preloz(p, j));
  };
  const zaklad = {
    portal: { slug: portal.slug, domena: 'prometeum.app' }, jazyky, predvolenyJazyk: pred, web: web.web, datum: DATUM, cestaStranky,
    cssTemy: `/o/${sha(css)}.css`, assets: { css: [...ASSETS.css], pisma: [...ASSETS.pisma] }, denne: null, vzhlad: vzhladTemy(tema.tema),
    resolveFile: (id) => {
      const s = subor.get(id);
      if (s === undefined) throw new Error('nezverejnený súbor');
      return s;
    },
    navigacia: () => null,
  };
  const vystup = new Map();
  for (const s of stranky) {
    const stranka = parsePage(await json(`stranky/${s.id}.json`), { languages: jazyky, defaultLanguage: pred, categories: tema.tema.kategorie.odtiene.length });
    assert.ok(stranka.ok, `${s.id}: ${JSON.stringify(stranka.issues)}`);
    for (const j of jazyky) {
      const kontext = { ...zaklad, jazyk: j, dotaz: dotaz(j), jazykoveVerzie: jazyky.map((x) => ({ jazyk: x, cesta: cestaStranky(s.id, x) })) };
      vystup.set(cestaStranky(s.id, j), renderPortalPage(stranka.page, kontext));
    }
  }
  for (const j of jazyky) {
    vystup.set(`404:${j}`, renderPortalNotFound(j, { ...zaklad, jazyk: j, dotaz: () => [], jazykoveVerzie: jazyky.map((x) => ({ jazyk: x, cesta: domov(x) })) }));
  }
  return { vystup, css, subor };
}

/** Tokenizér brány (zjednodušený): značky a atribúty len zo zoznamov HtmlWriter. / A simplified gate tokenizer. */
function brana(html) {
  const povolene = new Set([...HTML_ALLOWLIST.page.containers, ...HTML_ALLOWLIST.page.voids]);
  const atributy = new Set(HTML_ALLOWLIST.page.attributes);
  const odkazy = [];
  const idcka = new Set();
  for (const [, meno, zvysok] of html.matchAll(/<([a-z0-9]+)((?:\s[a-z-]+="[^"]*")*)\s*>/g)) {
    assert.ok(povolene.has(meno), `<${meno}>`);
    for (const [, atribut, hodnota] of zvysok.matchAll(/\s([a-z-]+)="([^"]*)"/g)) {
      assert.ok(atributy.has(atribut), `${meno} ${atribut}`);
      if (atribut === 'id') idcka.add(hodnota);
      if ((atribut === 'href' && meno === 'a') || atribut === 'src') odkazy.push(hodnota.replaceAll('&amp;', '&'));
    }
  }
  assert.doesNotMatch(html, /<(?!\/?[a-z0-9]+[\s>]|!doctype html>)/, 'only plain tags');
  return { odkazy, idcka };
}

describe('ukážky knižnice / library samples', async () => {
  const { vystup, css, subor } = await tlac();

  it('render every page in every language through the gate rules', () => {
    assert.equal(vystup.size, stranky.length * portal.jazyky.length + portal.jazyky.length);
    for (const [cesta, html] of vystup) {
      const { odkazy, idcka } = brana(html);
      for (const odkaz of odkazy) {
        if (odkaz.startsWith('#')) assert.ok(idcka.has(odkaz.slice(1)), `${cesta}: ${odkaz}`);
        else if (odkaz.startsWith('/o/')) assert.match(odkaz, /^\/o\/[0-9a-f]{64}\.(webp|png|jpg)$/);
        else if (odkaz.startsWith('/')) assert.ok(vystup.has(odkaz), `${cesta}: ${odkaz} nie je vytlačená stránka`);
        else assert.match(odkaz, /^(https:\/\/[a-z0-9.-]+\.(example|app)\/|mailto:[a-z0-9.]+@[a-z.]+example$)/, `${cesta}: ${odkaz}`);
      }
    }
  });

  it('never publishes unpublished items or files (IDOR)', async () => {
    const tajne = [];
    for (const zdroj of ['clanky', 'oznamy', 'udalosti', 'materialy', 'odporucania', 'kniha-mesiaca', 'cisla-casopisu']) {
      for (const p of await json(`polozky/${zdroj}.json`)) if (p.zverejnene !== true) tajne.push(...Object.values(p.nazov));
    }
    assert.ok(tajne.length >= 7, 'the samples contain unpublished items');
    const koncept = subory.find((s) => s.zverejnene !== true);
    assert.ok(koncept && !subor.has(koncept.id));
    for (const [cesta, html] of vystup) {
      for (const text of tajne) assert.ok(!html.includes(text.replaceAll('"', '&quot;')), `${cesta}: ${text}`);
      assert.doesNotMatch(html, /NEZVEREJNEN/);
    }
  });

  it('keep the samples synthetic: placeholders, example domains, no personal data', async () => {
    const vsetko = JSON.stringify(await Promise.all(['web.json', ...stranky.map((s) => `stranky/${s.id}.json`)].map(json)));
    assert.doesNotMatch(vsetko, /@(?!skola\.example)[a-z0-9-]+\.[a-z]/, 'e-mail only at skola.example');
    assert.doesNotMatch(vsetko, /https?:\/\/(?![a-z0-9.-]*\.example\/)/, 'links only to .example');
    assert.deepEqual([...LANGUAGES], portal.jazyky);
  });

  it('produce a theme stylesheet that passes the gate', () => {
    assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ''), /@import|url\(|expression|<\/|@(?!layer|media|supports)[a-z]/);
  });
});
