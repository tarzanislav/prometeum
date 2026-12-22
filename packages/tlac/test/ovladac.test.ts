// Ovládač tlače (packages/tlac/scripts/tlac.ts): priečinok → priečinok s kľúčmi R2, bez siete; číta len známe
// mená, žiadne odkazy ani nezverejnené súbory, zapisuje len do prázdneho priečinka. Dočasné súbory cez mkdtemp.
// The print driver: folder to folder, reads only known names, writes only into an empty folder.
import assert from 'node:assert/strict';
import { copyFile, cp, mkdtemp, open, readFile, readdir, rename, rm, symlink, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ASSETS } from '@prometeum/dizajn';
import { STROPY_DNES } from '@prometeum/jadro';
import { spustiOvladac } from '../scripts/tlac.ts';
import type { ZadanieOvladaca } from '../scripts/tlac.ts';
import { tlacPortal } from '../src/index.ts';
import { DEN_UKAZKY, dnesUkazky, vytlacOkno } from './support/dnes.ts';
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

describe('print driver with --dnes (ADR-0019)', () => {
  const UKAZKY = fileURLToPath(new URL('../../../ukazky/', import.meta.url));
  const ukazka = (dnes?: string): ZadanieOvladaca => {
    const { cssTemy: _c, vzhlad: _v, vykresliStranku: _s, vykresli404: _n, ...bez } = zadanie({ vstup: join(UKAZKY, 'kniznica'), datum: DEN_UKAZKY });
    return dnes === undefined ? bez : { ...bez, dnes };
  };
  const chyba = async (dnes: string): Promise<string> => {
    const z = ukazka(dnes);
    const vysledok = await spustiOvladac(z);
    assert.ok(!vysledok.ok, dnes);
    assert.equal(await readdir(z.vystup).catch(() => null), null, 'nothing is written');
    return vysledok.chyby.map(({ subor, code }) => `${subor} ${code}`).join();
  };
  const priecinok = (): Promise<string> => mkdtemp(join(koren, 'dnes-'));

  it('prints the same output as tlacPortal() with the sample data', async () => {
    const z = ukazka(join(UKAZKY, 'dnes'));
    const vysledok = await spustiOvladac(z);
    assert.ok(vysledok.ok, JSON.stringify(vysledok));
    assert.deepEqual([vysledok.dni.length, vysledok.dni[0], vysledok.upozornenia], [15, DEN_UKAZKY, []]);
    const ocakavane = await vytlacOkno(DEN_UKAZKY, await dnesUkazky());
    assert.equal(await readFile(join(z.vystup, 'kniznica/manifest.json'), 'utf8'), ocakavane.manifest);
    assert.deepEqual(await subory(z.vystup), [...ocakavane.objekty.keys()].sort());
    const bez = await spustiOvladac(ukazka());
    assert.ok(bez.ok);
    assert.deepEqual([bez.dni, bez.upozornenia], [[], []]);
  });

  it('merges batches and reports an invalid record with its batch, place and code', async () => {
    const dir = await priecinok();
    const { zaznamy } = JSON.parse(await readFile(join(UKAZKY, 'dnes/zaznamy.json'), 'utf8')) as { zaznamy: Record<string, unknown>[] };
    const davka = (cast: unknown[]): string => JSON.stringify({ zaznamy: cast, rozpis: [] });
    await writeFile(join(dir, '01-prva.json'), davka(zaznamy.slice(0, 5)));
    await writeFile(join(dir, '02-druha.json'), davka([zaznamy[5], { ...zaznamy[6], vaha: 9 }, ...zaznamy.slice(7)]));
    await cp(join(UKAZKY, 'dnes/subory'), join(dir, 'subory'), { recursive: true });
    const vysledok = await spustiOvladac(ukazka(dir));
    assert.ok(vysledok.ok, JSON.stringify(vysledok));
    assert.equal(vysledok.dni.length, 15);
    assert.deepEqual(vysledok.upozornenia.map(({ subor, path, code }) => `${subor} ${path} ${code}`), ['dnes/02-druha.json /zaznamy/1/vaha option.invalid']);
  });

  it('refuses unreadable or unknown batches, links and too much data before printing', async () => {
    assert.equal(await chyba(''), 'zadanie input.folderMissing');
    assert.equal(await chyba(join(koren, 'nie-je')), 'dnes input.fileMissing');
    const dir = await priecinok();
    assert.equal(await chyba(dir), 'dnes input.fileMissing');
    const davka = join(dir, 'davka.json');
    for (const [obsah, kod] of [['{', 'input.unreadable'], ['null', 'input.unreadable'], ['[]', 'input.unreadable'], ['{"zaznamy":[]}', 'input.unreadable'], ['{"zaznamy":[],"rozpis":[],"x":1}', 'input.unreadable']] as const) {
      await writeFile(davka, obsah);
      assert.equal(await chyba(dir), `dnes/davka.json ${kod}`, obsah);
    }
    await writeFile(davka, JSON.stringify({ zaznamy: Array.from({ length: STROPY_DNES.tlac.zaznamy + 1 }, () => 0), rozpis: [] }));
    assert.equal(await chyba(dir), 'dnes daily.tooManyRecords');
    // Strop platí pre všetky dávky spolu. / The limit covers all batches together.
    const velka = await open(davka, 'w');
    await velka.truncate(STROPY_DNES.tlac.bajty);
    await velka.close();
    await writeFile(join(dir, 'a.json'), '{"zaznamy":[],"rozpis":[]}');
    assert.equal(await chyba(dir), 'dnes/davka.json input.fileTooLarge');
    await rm(davka);
    await symlink(join(UKAZKY, 'dnes/zaznamy.json'), davka);
    assert.equal(await chyba(dir), 'dnes/davka.json input.notRegularFile');
    await rm(davka);
    await copyFile(join(UKAZKY, 'README.md'), join(dir, 'README.md'));
    assert.equal(await chyba(dir), 'dnes/README.md input.sourceUnknown');
  });

  it('opens only images of picked published records; an unusable one costs only the days that show it', async () => {
    const dir = await priecinok();
    const vstupDnes = JSON.parse(await readFile(join(UKAZKY, 'dnes/zaznamy.json'), 'utf8')) as { zaznamy: Record<string, unknown>[] };
    await mkdir(join(dir, 'subory'));
    // Odkaz namiesto súboru: otvorenie by zlyhalo. / A link instead of the file: opening it would fail.
    await symlink('/etc/hostname', join(dir, 'subory/silueta.webp'));
    await writeFile(join(dir, 'davka.json'), JSON.stringify(vstupDnes));
    const sObrazkom = await spustiOvladac(ukazka(dir));
    assert.ok(sObrazkom.ok, JSON.stringify(sObrazkom));
    assert.equal(sObrazkom.dni.length, 11);
    assert.ok(sObrazkom.upozornenia.some(({ subor, path, code }) => subor === `dni/${DEN_UKAZKY}` && path === 'silueta' && code === 'input.fileUnreadable'));
    for (const zaznam of vstupDnes.zaznamy) if (zaznam['typ'] === 'obrazok') zaznam['stav'] = 'navrh';
    await writeFile(join(dir, 'davka.json'), JSON.stringify(vstupDnes));
    const bezObrazka = await spustiOvladac(ukazka(dir));
    assert.ok(bezObrazka.ok, JSON.stringify(bezObrazka));
    assert.equal(bezObrazka.dni.length, 15);
    assert.deepEqual(bezObrazka.upozornenia.map(({ subor, code }) => `${subor} ${code}`), ['dnes odkaz.chyba']);
  });
});
