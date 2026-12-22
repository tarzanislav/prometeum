// Spoločné statické súbory portálov (ADR-0016 bod 9): site/assets/ je aktuálny voči zdrojom, každé meno nesie
// hash obsahu, ikony a motívy sú len obrysy bez skriptov a odkazov, písma sú woff2 s licenciou, spoločné CSS
// dodržiava vrstvy, pohyb a nútené farby. / Shared portal assets: up to date, hashed, safe SVG, fonts, CSS rules.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { MENO_S_HASHOM, MODUL_ASSETS, SITE_ASSETS, hash16, jeGenerovany, zostavAssets } from '../scripts/assets.ts';
import { ASSETS } from '../src/assets.ts';
import { IKONY, MOTIVY, svgIkony, svgMotivu, type MenoIkony, type MenoMotivu } from '../src/ikony.ts';
import { PREDNACITAT, ROZSAH_PISIEM, SUBORY_PISIEM, ZALOZNE_PISMA, vytvorCssPisiem } from '../src/pisma.ts';
import { PISMA } from '../src/skala.ts';

const subory = await readdir(SITE_ASSETS);
const portalCss = await readFile(new URL('../css/portal.css', import.meta.url), 'utf8');
const bezKomentarov = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');

describe('site/assets', () => {
  it('matches the generator (pnpm --filter @prometeum/dizajn run generuj)', async () => {
    const { subory: ocakavane, modul } = await zostavAssets();
    for (const [meno, obsah] of ocakavane) assert.equal(await readFile(new URL(meno, SITE_ASSETS), 'utf8'), obsah, `${meno} je zastaraný`);
    for (const meno of subory) if (jeGenerovany(meno)) assert.ok(ocakavane.has(meno), `${meno} je navyše – spusti generuj`);
    assert.equal(await readFile(MODUL_ASSETS, 'utf8'), modul, 'src/assets.ts je zastaraný');
  });

  it('names every file meno.<hash>.<typ> by the SHA-256 of its content', async () => {
    for (const meno of subory) {
      const zhoda = MENO_S_HASHOM.exec(meno);
      assert.ok(zhoda, `${meno}: meno bez hashu`);
      assert.equal(hash16(await readFile(new URL(meno, SITE_ASSETS))), zhoda[2], meno);
    }
    assert.equal(jeGenerovany('portal.0123456789abcdef.css'), true);
    assert.equal(jeGenerovany('literata.0123456789abcdef.woff2'), false);
    assert.equal(jeGenerovany('portal.css'), false);
  });

  it('lists the shared stylesheet and the preloaded fonts in ASSETS', () => {
    assert.ok(Object.isFrozen(ASSETS) && Object.isFrozen(ASSETS.css));
    for (const cesta of [...ASSETS.css, ...ASSETS.pisma]) assert.ok(subory.includes(cesta.replace('/assets/', '')), cesta);
    assert.deepEqual(ASSETS.pisma.map((cesta) => cesta.replace(/^\/assets\/|\.[0-9a-f]{16}\.woff2$/g, '')), [...PREDNACITAT]);
  });

  it('draws icons and motifs as plain paths without scripts, styles or links', () => {
    for (const meno of Object.keys(IKONY) as MenoIkony[]) {
      const svg = svgIkony(meno);
      assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 24 24"[^<>]*><path d="[MmLlHhVvCcSsAaZz0-9 .,-]+"\/><\/svg>\n$/, meno);
    }
    for (const meno of Object.keys(MOTIVY) as MenoMotivu[]) {
      for (const vrstva of ['a', 'b'] as const) assert.match(svgMotivu(meno, vrstva), /^<svg [^<>]*><path fill="#000" fill-rule="evenodd" d="[MmLlHhVvCcSsAaZz0-9 .,-]+"\/><\/svg>\n$/, meno);
    }
    for (const meno of subory.filter((s) => s.endsWith('.svg'))) assert.ok(/^(ikona|motiv)-/.test(meno), meno);
  });

  it('ships every font as woff2 and declares it with swap, the subset range and a metric-adjusted fallback', async () => {
    for (const pismo of SUBORY_PISIEM) {
      const meno = subory.find((s) => s.startsWith(`${pismo.subor}.`) && s.endsWith('.woff2'));
      assert.ok(meno, pismo.subor);
      const bajty = await readFile(new URL(meno, SITE_ASSETS));
      assert.equal(bajty.subarray(0, 4).toString('latin1'), 'wOF2', meno);
      assert.ok(bajty.length < 100 * 1024, `${meno}: ${bajty.length} B`);
    }
    for (const licencia of ['OFL-literata.txt', 'OFL-atkinson-hyperlegible-next.txt', 'OFL-atkinson-hyperlegible-mono.txt']) {
      assert.match(await readFile(new URL(`../pisma/${licencia}`, import.meta.url), 'utf8'), /SIL Open Font License, Version 1\.1/);
    }
    const cesty = Object.fromEntries(SUBORY_PISIEM.map((p) => [p.subor, `/assets/${p.subor}.0123456789abcdef.woff2`]));
    const css = vytvorCssPisiem(cesty);
    assert.equal(css.split('font-display: swap;').length - 1, SUBORY_PISIEM.length);
    assert.equal(css.split(`unicode-range: ${ROZSAH_PISIEM};`).length - 1, SUBORY_PISIEM.length);
    for (const zaloha of ZALOZNE_PISMA) assert.ok(css.includes(`size-adjust: ${zaloha.sizeAdjust}%;`));
    assert.doesNotMatch(css, /url\((?!"\/assets\/)/, 'fonts only from /assets/');
    assert.throws(() => vytvorCssPisiem({ ...cesty, literata: 'https://fonts.example/l.woff2' }), RangeError);
    assert.throws(() => vytvorCssPisiem({}), RangeError);
    // Zásobníky tokenov začínajú vlastným písmom a jeho zálohou. / Stacks start with the own font and its fallback.
    assert.deepEqual([PISMA.kniha[0], PISMA.kniha[1], PISMA.rozhranie[1], PISMA.kod[1]], ['Literata', 'Literata zaloha', 'Atkinson zaloha', 'Atkinson Mono zaloha']);
  });

  // Text 200 % pri 390 px (WCAG 1.4.4): pretečenie sa meria v prehliadači, tu sú poistky jeho príčin.
  it('keeps the rules that stop enlarged text from overflowing on phones', () => {
    const css = bezKomentarov(portalCss);
    const telo = (selektor: string): string => [...css.matchAll(new RegExp(`\\n  ${selektor.replaceAll('.', '\\.')} \\{([^}]*)\\}`, 'g'))].map(([, t = '']) => t).join('');
    assert.match(telo('.kontakt'), /grid-template-columns: minmax\(0, 1fr\)/);
    assert.match(telo('.logo'), /flex-wrap: wrap/);
    assert.match(telo('.tlacidlo'), /max-inline-size: 100%;[^}]*overflow-wrap: anywhere/);
    assert.match(telo('.kalendar-tabulka td'), /font-size: min\(1em, \d+cqi\)/);
    // Pomenovaný kontajner obsahu: vnorené stĺpce by podmienku splnili aj pri 100 %. / Nested columns must not match.
    assert.match(telo('.obal'), /container: obal \/ inline-size/);
    assert.ok(css.includes('@container obal (width < 15rem)'));
  });

  it('keeps the shared portal CSS within layers, motion preferences and forced colours', () => {
    const css = bezKomentarov(portalCss);
    assert.ok(css.trimStart().startsWith('@layer tokeny, tema, zaklad, rozlozenie, komponenty, pomocky;'));
    assert.doesNotMatch(css, /!important|@import|url\(|expression|<\//);
    // Mimo vrstiev nie je nič (okrem poradia vrstiev). / Nothing lives outside a layer.
    let hlbka = 0;
    let mimo = '';
    for (const znak of css.slice(css.indexOf(';') + 1)) {
      if (znak === '{') hlbka += 1;
      if (hlbka === 0) mimo += znak;
      if (znak === '}') hlbka -= 1;
    }
    assert.match(mimo.replace(/\s+/g, ' ').trim(), /^(@layer [a-z]+ ?)+$/);
    // Pohyb len pri prefers-reduced-motion: no-preference. / Motion only without reduced-motion.
    const pohyb = css.split('@media (prefers-reduced-motion: no-preference)');
    assert.ok(pohyb.length > 1);
    assert.doesNotMatch(pohyb[0] ?? '', /transition:|animation:/);
    assert.ok(css.includes('@media (forced-colors: active)'));
    assert.ok(css.includes('@container'), 'container queries');
    assert.ok(css.includes(':focus-visible') && css.includes('box-shadow: 0 0 0 calc(var(--zameranie-odsadenie) + var(--zameranie-hrubka) + 0.125rem) var(--farba-pozadie)'), 'C40 focus ring');
  });
});
