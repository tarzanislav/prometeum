// Rýchla sada Laboratória (ADR-0020, bod 8) – beží v `pnpm run test` pri každom PR, ≤ 60 s: skutočný verejný Worker
// s produkčnou konfiguráciou vo workerd, R2 naplnené tlačou ukážky knižnice, krátke verzie scenárov T00 – T35
// (T01b, T01c, T02, T03, T06/T07, T09, T13, T15, T20 – T22 s kritériami; T00, T01, T04, T35 len dym) a veľkosť balíka Workera
// voči zaklad.json; overenie identity skutočného workerd (výzva s kľúčom behu). CPU, latencie ani absolútne časy sa tu
// neposudzujú (súbežné testy, audit S9) – to robí skript `lab`.
// The fast suite: short scenario variants against the real Worker in workerd, the bundle-size baseline check and the
// identity check of the real workerd.
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { RIADENIE, konfiguraciaWorkerd, spustiProstredie, velkostBalika } from '../src/ciel.ts';
import type { Prostredie } from '../src/ciel.ts';
import { ChybaPoistky, jeLoopback, posli, spustiWorkerd } from '../src/poistka.ts';
import { spustiScenare } from '../src/scenare.ts';
import type { VysledokScenara } from '../src/scenare.ts';
import { citajZaklad, porovnajBalik } from '../src/zaklad.ts';

const zaciatok = performance.now();
let prostredie: Prostredie;
const vysledky = new Map<string, VysledokScenara>();

before(async () => {
  prostredie = await spustiProstredie();
  const behy = await spustiScenare(prostredie, { trvanieMs: 1000, rychlost: 100, subeznost: 64, rychla: true }, ['T00', 'T01', 'T01b', 'T01c', 'T02', 'T03', 'T04', 'T06', 'T07', 'T09', 'T13', 'T21', 'T22', 'T15', 'T20', 'T35']);
  for (const v of behy) vysledky.set(v.id, v);
});

after(async () => {
  await prostredie?.zatvor();
});

const zlyhane = (v: VysledokScenara | undefined): string => JSON.stringify(v?.kriteria.filter((k) => !k.ok) ?? 'scenár nebežal');

describe('rýchla sada laboratória vo workerd', { timeout: 90_000 }, () => {
  it('cieľ je loopback a workerd je meraný', () => {
    assert.equal(jeLoopback(prostredie.ciel.ip), true);
    assert.ok(prostredie.pids.length > 0 || process.platform !== 'linux', 'na Linuxe treba PID workerd');
  });

  it('skutočný workerd prešiel overením: odpovedá HMAC kľúča behu (32 bajtov), riadenie bez kľúča odmietne', async () => {
    const kluc = prostredie.riadiaceHlavicky['X-Laboratorium-Riadenie'] ?? '';
    assert.match(kluc, /^[0-9a-f]{64}$/);
    const vyzva = randomBytes(32).toString('hex');
    const odpoved = await posli(prostredie.ciel, { hostitel: RIADENIE, cesta: `/identita?vyzva=${vyzva}` });
    assert.equal(odpoved.status, 200);
    assert.equal(odpoved.telo.toString('latin1'), createHmac('sha256', Buffer.from(kluc, 'hex')).update(vyzva).digest('hex'));
    assert.equal((await posli(prostredie.ciel, { hostitel: RIADENIE, cesta: '/identita?vyzva=zla' })).status, 400);
    assert.equal((await posli(prostredie.ciel, { hostitel: RIADENIE, cesta: '/stav' })).status, 403);
    assert.equal((await posli(prostredie.ciel, { hostitel: RIADENIE, cesta: '/stav', hlavicky: { 'X-Laboratorium-Riadenie': '0'.repeat(64) } })).status, 403);
    // Porovnanie v konštantnom čase (R2-I4): kratší, dlhší či veľkými písmenami zapísaný kľúč neprejde, správny áno.
    for (const zly of [kluc.slice(0, 63), `${kluc}0`, kluc.toUpperCase(), `${kluc.slice(0, 63)}g`]) {
      assert.equal((await posli(prostredie.ciel, { hostitel: RIADENIE, cesta: '/stav', hlavicky: { 'X-Laboratorium-Riadenie': zly } })).status, 403, zly);
    }
    assert.equal((await posli(prostredie.ciel, { hostitel: RIADENIE, cesta: '/stav', hlavicky: { 'X-Laboratorium-Riadenie': kluc } })).status, 200);
  });

  it('workerd, ktorý kľúč behu nepozná (produkčný vstup bez /identita), cieľom nebude', async () => {
    await assert.rejects(
      async () => spustiWorkerd(await konfiguraciaWorkerd('../verejna/src/index.ts')),
      (error: unknown) => error instanceof ChybaPoistky && error.kod === 'ciel.neoverenyServer',
    );
  });

  for (const [id, popis] of [
    ['T01b', 'manifest v1 a v2 na hranici limitov (1 000 ciest, 256 KiB)'],
    ['T01c', 'manifest v2 – krok 1 varianty dňa ignoruje'],
    ['T02', 'náhodné dotazy neobídu cache'],
    ['T03', 'náhodné cesty – 404 portálu bez R2'],
    ['T06', 'obrie URL'],
    ['T07', 'obrie hlavičky'],
    ['T09', 'najhoršie vstupy (ReDoS, %, Unicode)'],
    ['T13', 'súbežné čítania R2'],
    ['T15', 'výnimka v ASSETS'],
    ['T20', 'výpadok a oneskorenie R2'],
    ['T21', 'dvaja hostitelia'],
    ['T22', 'zlý manifest – fail closed'],
    ['T00', 'dym: prázdna požiadavka'],
    ['T01', 'dym: bežné zobrazenia'],
    ['T04', 'dym: náhodné hostiteľské mená'],
  ] as const) {
    it(`${id}: ${popis}`, () => {
      const v = vysledky.get(id);
      assert.ok(v?.ok, zlyhane(v));
    });
  }

  it('T35: model nákladov sa vypočíta z nameraných čísel (verdikt až v skripte lab)', () => {
    const t35 = vysledky.get('T35')?.t35;
    assert.ok(t35, zlyhane(vysledky.get('T35')));
    assert.equal(t35.jednaIp.poziadavkyZaDen, 12_960_000);
    assert.ok(t35.jednaIp.usdPoziadavky === 3.888 && t35.jednaIp.maxCpuMs > 0);
  });

  it('veľkosť balíka Workera ≤ zaklad.json + 10 %', async () => {
    const zaklad = citajZaklad(await readFile(fileURLToPath(new URL('../zaklad.json', import.meta.url)), 'utf8'));
    const kriterium = porovnajBalik(zaklad, (await velkostBalika()).bajty);
    assert.ok(kriterium.ok, kriterium.hodnota);
  });

  // Trvanie sa len hlási (cieľ ≤ 60 s) – časy v rýchlej sade bez absolútnych limitov (audit S9). / Reported only.
  it('hlási trvanie rýchlej sady (cieľ ≤ 60 s)', (t) => {
    t.diagnostic(`rýchla sada laboratória: ${((performance.now() - zaciatok) / 1000).toFixed(1)} s`);
  });
});
