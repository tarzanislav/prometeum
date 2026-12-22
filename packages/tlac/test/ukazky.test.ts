// Integrácia kroku 3 (ADR-0016): ovládač vytlačí celú ukážku ukazky/kniznica skutočným rendererom jadra, CSS témy
// a spoločnými súbormi z dizajnu; každá stránka a CSS prejdú bránou a nezverejnené položky ani súbory sa do výstupu
// nedostanú (IDOR). Dočasné súbory cez mkdtemp, na konci zmazané.
// Integration: the driver prints the whole library sample with the real renderer; nothing unpublished gets out.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ASSETS } from '@prometeum/dizajn';
import { checkCss, parseManifest, parseRegistry } from '@prometeum/jadro';
import type { Manifest } from '@prometeum/jadro';
import { spustiOvladac } from '../scripts/tlac.ts';
import { testovaciRegister } from './support/portal.ts';

const UKAZKA = fileURLToPath(new URL('../../../ukazky/kniznica/', import.meta.url));
const koren = await mkdtemp(join(tmpdir(), 'prometeum-ukazka-'));
const vystup = join(koren, 'vystup');
let manifest: Manifest;
let subory: string[] = [];
const text = (kluc: string): Promise<string> => readFile(join(vystup, kluc), 'utf8');
const json = async (meno: string): Promise<any> => JSON.parse(await readFile(join(UKAZKA, meno), 'utf8'));

before(async () => {
  const register = join(koren, 'register.json');
  await writeFile(register, JSON.stringify(testovaciRegister()));
  const result = await spustiOvladac({ vstup: UKAZKA, vystup, datum: '2026-12-04', domena: 'prometeum.app', register });
  assert.ok(result.ok, JSON.stringify(result));
  subory = [...result.subory];
  const registry = parseRegistry(testovaciRegister());
  assert.ok(registry.ok && registry.registry.portals[0]);
  const parsed = parseManifest(await text('kniznica/manifest.json'), { portal: registry.registry.portals[0], domena: 'prometeum.app' });
  assert.ok(parsed.ok, JSON.stringify(parsed));
  manifest = parsed.manifest;
});

after(() => rm(koren, { recursive: true, force: true }));

describe('ukazky/kniznica printed with the real renderer (ADR-0016)', () => {
  it('prints every page of stranky.json in sk, cs and en, a 404 per language, the theme CSS and the images', async () => {
    const stranky = (await json('stranky.json')) as { cesta: string }[];
    for (const { cesta } of stranky) {
      for (const predpona of ['/', '/cs/', '/en/']) {
        const path = `${predpona}${cesta === '' ? '' : `${cesta}/`}`;
        assert.equal(manifest.subory[path]?.typ, 'html', path);
      }
    }
    assert.deepEqual(Object.keys(manifest.nenajdene).sort(), ['cs', 'en', 'sk']);
    const typy = Object.values(manifest.subory).map((polozka) => polozka.typ);
    assert.equal(typy.filter((typ) => typ === 'css').length, 1);
    assert.ok(typy.filter((typ) => typ === 'webp' || typ === 'jpg' || typ === 'png').length >= 4);
    assert.equal(subory.at(-1), 'kniznica/manifest.json');
  });

  it('every page links the hashed shared CSS and fonts, and the theme CSS passes the gate rules', async () => {
    for (const [cesta, polozka] of Object.entries(manifest.subory)) {
      const kluc = `kniznica/o/${polozka.hash}.${polozka.typ}`;
      if (polozka.typ === 'html') {
        const html = await text(kluc);
        assert.ok(html.includes(`<link rel="stylesheet" href="${ASSETS.css[0]}">`), cesta);
        for (const pismo of ASSETS.pisma) assert.ok(html.includes(`href="${pismo}"`), `${cesta} ${pismo}`);
        assert.doesNotMatch(html, /<script|<style|\son[a-z]+=|\sstyle=|javascript:/i, cesta);
      }
      if (polozka.typ === 'css') assert.deepEqual(checkCss(await text(kluc)), []);
    }
  });

  // Dodatok ADR-0015 (22. 12. 2026): jedna stránka ukazuje všetky doplnené typy vo všetkých jazykoch bez náhrad.
  it('prints the page with every added section type fully translated, larger images included', async () => {
    const stranka = (await json('stranky/svetlo.json')) as { sekcie: { typ: string; variant?: string; rozvrhnutie?: string; medzery?: string }[] };
    const druhy = stranka.sekcie.map((s) => [s.typ, s.variant ?? s.rozvrhnutie, s.medzery].filter(Boolean).join('/'));
    for (const druh of ['uvod/na-pozadi', 'fakty/cisla', 'fakty/casova-os', 'mriezka/mozaika/ciary', 'tabulka/rozvrh', 'galeria', 'kviz']) assert.ok(druhy.includes(druh), druh);
    for (const cesta of ['/svetlo/', '/cs/svetlo/', '/en/svetlo/']) {
      const polozka = manifest.subory[cesta];
      assert.ok(polozka, cesta);
      const html = await text(`kniznica/o/${polozka.hash}.html`);
      const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
      assert.doesNotMatch(main, / lang="/, `${cesta}: every text is translated`);
      const vacsie = [...main.matchAll(/<a class="galeria-odkaz" href="([^"]+)"/g)].map(([, href = '']) => href);
      assert.equal(vacsie.length, 3);
      for (const href of vacsie) assert.equal(manifest.subory[href]?.typ, 'webp', href);
    }
  });

  it('prints nothing when a gallery links an unpublished or unknown larger file (IDOR)', async () => {
    for (const vacsi of ['koncept-foto', 'neznamy-subor']) {
      const vstup = join(koren, `vstup-${vacsi}`);
      await cp(UKAZKA, vstup, { recursive: true });
      const subor = join(vstup, 'stranky', 'svetlo.json');
      const stranka = JSON.parse(await readFile(subor, 'utf8')) as { sekcie: { typ: string; polozky?: { vacsi?: string }[] }[] };
      const galeria = stranka.sekcie.find((s) => s.typ === 'galeria');
      assert.ok(galeria?.polozky?.[0]);
      galeria.polozky[0].vacsi = vacsi;
      await writeFile(subor, JSON.stringify(stranka));
      const ciel = join(koren, `vystup-${vacsi}`);
      const result = await spustiOvladac({ vstup, vystup: ciel, datum: '2026-12-04', domena: 'prometeum.app', register: join(koren, 'register.json') });
      assert.deepEqual(result.ok ? [] : [...new Set(result.chyby.map((chyba) => `${chyba.subor} ${chyba.code}`))], ['stranky/svetlo.json render.failed']);
      await assert.rejects(readdir(ciel), 'no output folder');
    }
  });

  it('never prints unpublished items or files (IDOR)', async () => {
    const tajne: string[] = [];
    for (const meno of await readdir(join(UKAZKA, 'polozky'))) {
      for (const polozka of (await json(`polozky/${meno}`)) as { id: string; zverejnene: boolean; nazov: Record<string, string> }[]) {
        if (polozka.zverejnene === false) tajne.push(...Object.values(polozka.nazov));
      }
    }
    assert.ok(tajne.length >= 5 && tajne.every((nazov) => nazov.includes('NEZVEREJNENÉ')));
    const nezverejneneSubory = ((await json('subory.json')) as { subor: string; zverejnene: boolean }[]).filter((s) => !s.zverejnene);
    assert.ok(nezverejneneSubory.length > 0);
    const hashe = await Promise.all(nezverejneneSubory.map(async (s) => createHash('sha256').update(await readFile(join(UKAZKA, 'subory', s.subor))).digest('hex')));
    for (const kluc of subory) {
      assert.ok(hashe.every((hash) => !kluc.includes(hash)), kluc);
      if (!/\.(html|css|json)$/.test(kluc)) continue;
      const obsah = await text(kluc);
      assert.doesNotMatch(obsah, /NEZVEREJNEN|koncept-clanku|koncept-foto|material-koncept|udalost-koncept|kniha-januar|cislo-koncept/, kluc);
    }
  });
});
