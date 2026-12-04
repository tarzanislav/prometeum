// Ovládač tlače (packages/tlac/scripts/tlac.ts): priečinok → priečinok s kľúčmi R2, bez siete; číta len známe
// mená, žiadne odkazy ani nezverejnené súbory, zapisuje len do prázdneho priečinka. Dočasné súbory cez mkdtemp.
// The print driver: folder to folder, reads only known names, writes only into an empty folder.
import assert from 'node:assert/strict';
import { readFile, readdir, rename, rm, symlink, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { ASSETS } from '@prometeum/dizajn';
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
    // Bez parametrov použije skutočné predvolené hodnoty: renderer jadra, vytvorCssTemy, vzhladTemy a ASSETS.
    // Without parameters the driver uses the real defaults: the core renderer and the design package.
    const { cssTemy: _c, vzhlad: _v, vykresliStranku: _s, vykresli404: _n, ...bez } = zadanie();
    const vysledok = await spustiOvladac(bez);
    assert.ok(vysledok.ok, JSON.stringify(vysledok));
    const domov = (await readdir(join(bez.vystup, 'kniznica', 'o'))).filter((meno) => meno.endsWith('.html'));
    const texty = await Promise.all(domov.map((meno) => readFile(join(bez.vystup, 'kniznica', 'o', meno), 'utf8')));
    assert.ok(texty.every((text) => text.includes(`href="${ASSETS.css[0]}"`)), 'spoločné CSS z ASSETS / shared CSS from ASSETS');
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

  // Strážca I1: odkaz na priečinok (subory/, stranky/, polozky/) by čítal súbory mimo koreňa vstupu.
  // A link to a folder would read files outside the input root.
  it('refuses a symbolic link to a folder anywhere in the path', async () => {
    for (const [priecinokOdkazu, ocakavany] of [['subory', 'subory/'], ['stranky', 'stranky/'], ['polozky', 'polozky/']] as const) {
      const vlastny = await docasnyPriecinok(['kniznica']);
      try {
        const priecinok = join(vlastny, 'vstup', 'kniznica');
        const inde = join(vlastny, 'inde');
        await rename(join(priecinok, priecinokOdkazu), inde);
        await symlink(inde, join(priecinok, priecinokOdkazu));
        const result = await spustiOvladac(zadanie({ vstup: priecinok }));
        assert.equal(result.ok, false, priecinokOdkazu);
        assert.ok(!result.ok && result.chyby[0]?.code === 'input.notRegularFile' && result.chyby[0].subor.startsWith(ocakavany), JSON.stringify(result));
      } finally {
        await rm(vlastny, { recursive: true, force: true });
      }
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
