// Ovládač tlače (packages/tlac/scripts/tlac.ts): priečinok → priečinok s kľúčmi R2, bez siete; číta len známe
// mená, žiadne odkazy ani nezverejnené súbory, zapisuje len do prázdneho priečinka. Dočasné súbory cez mkdtemp.
// The print driver: folder to folder, reads only known names, writes only into an empty folder.
import assert from 'node:assert/strict';
import { readFile, readdir, rm, symlink, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import * as dizajn from '@prometeum/dizajn';
import { spustiOvladac } from '../scripts/tlac.ts';
import type { ZadanieOvladaca } from '../scripts/tlac.ts';
import { tlacPortal } from '../src/index.ts';
import { cssTemy, moznosti, testovaciRegister, vstup, vykresli404, vykresliStranku, vzhlad } from './support/portal.ts';
import { docasnyPriecinok } from './support/priecinok.ts';

const koren = await docasnyPriecinok(['kniznica']);
after(() => rm(koren, { recursive: true, force: true }));
const registerCesta = join(koren, 'register.json');
await writeFile(registerCesta, JSON.stringify(testovaciRegister()));

let cislo = 0;
const zadanie = (zmena: Partial<ZadanieOvladaca> = {}): ZadanieOvladaca => {
  cislo += 1;
  return {
    vstup: join(koren, 'vstup', 'kniznica'),
    vystup: join(koren, `vystup-${cislo}`),
    datum: '2026-12-04',
    domena: 'prometeum.app',
    register: registerCesta,
    cssTemy,
    vzhlad,
    vykresliStranku,
    vykresli404,
    assetsPriecinok: join(koren, 'ziadne-assets'),
    ...zmena,
  };
};

async function subory(dir: string, prefix = ''): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) out.push(...(await subory(join(dir, entry.name), `${prefix}${entry.name}/`)));
    else out.push(`${prefix}${entry.name}`);
  }
  return out.sort();
}

describe('print driver', () => {
  it('writes exactly the output of tlacPortal(), as R2 keys', async () => {
    const z = zadanie();
    const result = await spustiOvladac(z);
    assert.ok(result.ok, JSON.stringify(result));
    assert.equal(result.subory.at(-1), 'kniznica/manifest.json');
    const expected = await tlacPortal(vstup(), moznosti());
    assert.ok(expected.ok);
    assert.deepEqual(await subory(z.vystup), [...expected.objekty.keys()].sort());
    for (const [kluc, bajty] of expected.objekty) assert.deepEqual(new Uint8Array(await readFile(join(z.vystup, kluc))), bajty, kluc);
  });

  it('writes nothing when printing fails and refuses a non-empty output folder', async () => {
    const z = zadanie({ cssTemy: () => 'a { b: url(x) }' });
    const failed = await spustiOvladac(z);
    assert.equal(failed.ok, false);
    assert.equal(await readdir(z.vystup).catch(() => null), null);
    const full = zadanie();
    await mkdir(full.vystup, { recursive: true });
    await writeFile(join(full.vystup, 'x'), 'x');
    assert.deepEqual(await spustiOvladac(full), { ok: false, chyby: [{ subor: 'vystup', path: '', code: 'output.notEmpty' }] });
  });

  it('checks the date, the registry and the design functions', async () => {
    assert.deepEqual(await spustiOvladac(zadanie({ datum: '4. 12. 2026' })), { ok: false, chyby: [{ subor: 'zadanie', path: '', code: 'input.dateInvalid' }] });
    const zly = join(koren, 'zly-register.json');
    await writeFile(zly, JSON.stringify({ schema: 1, portals: [{ slug: 'www' }] }));
    const bad = await spustiOvladac(zadanie({ register: zly }));
    assert.ok(!bad.ok && bad.chyby.every((chyba) => chyba.subor === 'register'));
    // Kým C3 nedodá vytvorCssTemy a vzhladTemy, ovládač bez nich skončí zrozumiteľnou chybou. / Until C3 delivers.
    const { cssTemy: _c, vzhlad: _v, ...bez } = zadanie();
    const dodane = typeof (dizajn as Record<string, unknown>)['vytvorCssTemy'] === 'function' && typeof (dizajn as Record<string, unknown>)['vzhladTemy'] === 'function';
    const vysledok = await spustiOvladac(bez as ZadanieOvladaca);
    if (!dodane) assert.deepEqual(vysledok, { ok: false, chyby: [{ subor: 'dizajn', path: '', code: 'print.designMissing' }] });
    else assert.ok(vysledok.ok || vysledok.chyby.every((chyba) => chyba.code !== 'print.designMissing'));
  });

  it('reads only regular files and known names', async () => {
    const vlastny = await docasnyPriecinok(['kniznica']);
    try {
      const priecinok = join(vlastny, 'vstup', 'kniznica');
      await rm(join(priecinok, 'web.json'));
      await symlink(join(priecinok, 'portal.json'), join(priecinok, 'web.json'));
      assert.deepEqual(await spustiOvladac(zadanie({ vstup: priecinok })), { ok: false, chyby: [{ subor: 'web.json', path: '', code: 'input.notRegularFile' }] });
      await rm(join(priecinok, 'web.json'));
      assert.deepEqual(await spustiOvladac(zadanie({ vstup: priecinok })), { ok: false, chyby: [{ subor: 'web.json', path: '', code: 'input.fileMissing' }] });
      await writeFile(join(priecinok, 'web.json'), '{ nie json');
      assert.deepEqual(await spustiOvladac(zadanie({ vstup: priecinok })), { ok: false, chyby: [{ subor: 'web.json', path: '', code: 'input.unreadable' }] });
      await writeFile(join(priecinok, 'web.json'), 'x'.repeat(1024 * 1024 + 1));
      assert.deepEqual(await spustiOvladac(zadanie({ vstup: priecinok })), { ok: false, chyby: [{ subor: 'web.json', path: '', code: 'input.fileTooLarge' }] });
      await writeFile(join(priecinok, 'polozky', 'Zle Meno.json'), '[]');
      const odd = await spustiOvladac(zadanie({ vstup: priecinok }));
      assert.ok(!odd.ok && odd.chyby[0]?.code === 'input.sourceUnknown');
    } finally {
      await rm(vlastny, { recursive: true, force: true });
    }
  });

  it('never opens unpublished files', async () => {
    const vlastny = await docasnyPriecinok(['kniznica']);
    try {
      const priecinok = join(vlastny, 'vstup', 'kniznica');
      // Nezverejnený súbor je odkaz – keby ho ovládač otvoril, zlyhal by. / An unpublished file is a symlink.
      await rm(join(priecinok, 'subory', 'tajny.png'));
      await symlink('/etc/hostname', join(priecinok, 'subory', 'tajny.png'));
      const result = await spustiOvladac(zadanie({ vstup: priecinok }));
      assert.ok(result.ok, JSON.stringify(result));
    } finally {
      await rm(vlastny, { recursive: true, force: true });
    }
  });
});
