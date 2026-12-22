// Jednotkové testy laboratória: histogram, generátor s otvorenou slučkou, meranie z /proc, model nákladov T35,
// základ (zaklad.json) a nástroje T09. Servery len v tomto procese cez poistku. / Unit tests of the Laboratory parts.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { spustiZataz } from '../src/generator.ts';
import { Histogram } from '../src/histogram.ts';
import { cpuProcesuMs, potomkovia, rssProcesuKb, snimka, vsetciPotomkovia } from '../src/meranie.ts';
import { CENNIK, KRITERIUM_JEDNA_IP_USD, maxCpuPreJednuIp, modelT35, nakladZaDen } from '../src/naklady.ts';
import { spustiServerProcesu, zatvorCiel } from '../src/poistka.ts';
import { literalyRegExp, prehliadkaRegExp, zmerajRast } from '../src/redos.ts';
import { cistyCpu, t35 } from '../src/scenare.ts';
import { LIMITY_TLACE, parseManifest } from '@prometeum/jadro';
import { doplnDniNaLimity, doplnNaLimity, obsahR2, registerLaboratoria } from '../src/ciel.ts';
import type { Manifest, Prostredie } from '../src/ciel.ts';
import { citajZaklad, porovnajBalik, porovnajCpu } from '../src/zaklad.ts';

const zatvorit: (() => Promise<void>)[] = [];
after(async () => {
  for (const zatvor of zatvorit) await zatvor();
});

describe('histogram', () => {
  it('percentily s chybou ≤ 1 % a súhrn', () => {
    const h = new Histogram();
    assert.deepEqual(h.suhrn(), { pocet: 0, priemer: 0, min: 0, p50: 0, p95: 0, p99: 0, max: 0 });
    for (let i = 1; i <= 1000; i += 1) h.pridaj(i / 10);
    const s = h.suhrn();
    assert.equal(s.pocet, 1000);
    assert.ok(Math.abs(s.p50 - 50) / 50 <= 0.011, String(s.p50));
    assert.ok(Math.abs(s.p99 - 99) / 99 <= 0.011, String(s.p99));
    assert.equal(s.max, 100);
    assert.equal(s.min, 0.1);
    assert.ok(Math.abs(s.priemer - 50.05) < 0.001);
    assert.equal(h.percentil(100), 100);
    assert.ok(h.percentil(0) > 0);
  });

  it('nulové, záporné, nekonečné a obrovské hodnoty nezhodia histogram', () => {
    const h = new Histogram();
    for (const x of [0, -5, Number.NaN, Number.POSITIVE_INFINITY, 1e-9, 1e12]) h.pridaj(x);
    assert.equal(h.pocet, 6);
    assert.equal(h.suhrn().max, 1e12);
    assert.ok(h.percentil(50) >= 0);
  });
});

describe('generátor záťaže (otvorená slučka)', () => {
  it('drží frekvenciu, počíta statusy, kontroly a bajty', async () => {
    const { ciel, server } = await spustiServerProcesu((req, res) => {
      res.writeHead(req.url === '/zle' ? 503 : 200);
      res.end('telo');
    });
    zatvorit.push(() => new Promise((resolve) => server.close(() => resolve())));
    const vysledok = await spustiZataz({
      ciel,
      rychlost: 200,
      trvanieMs: 500,
      subeznost: 16,
      poziadavka: (i) => ({ hostitel: 'kniznica.prometeum.app', cesta: i % 10 === 0 ? '/zle' : '/' }),
      kontrola: (odpoved) => (odpoved.status === 200 ? null : `status.${odpoved.status}`),
    });
    assert.equal(vysledok.naplanovane, 100);
    assert.equal(vysledok.odoslane, 100);
    assert.equal(vysledok.nespustene, 0);
    assert.deepEqual(vysledok.statusy, { 200: 90, 503: 10 });
    assert.deepEqual(vysledok.zlyhaneKontroly, { 'status.503': 10 });
    assert.equal(vysledok.bajty, 400);
    assert.ok(vysledok.trvanieMs >= 490 && vysledok.trvanieMs < 2500, String(vysledok.trvanieMs));
    assert.ok(vysledok.latencia.p99 >= vysledok.latencia.p50);
    assert.ok(vysledok.obsluha.pocet === 100);
  });

  it('pri nasýtení meria latenciu od plánu a hlási nespustené; chyby siete počíta podľa kódu', async () => {
    const { ciel, server } = await spustiServerProcesu((_req, res) => {
      setTimeout(() => res.end('pomaly'), 300);
    });
    zatvorit.push(() => new Promise((resolve) => server.close(() => resolve())));
    const nasytene = await spustiZataz({ ciel, rychlost: 100, trvanieMs: 300, subeznost: 1, poziadavka: () => ({ hostitel: 'a.prometeum.app', cesta: '/' }) });
    assert.ok(nasytene.nespustene > 0, JSON.stringify(nasytene));
    assert.ok(nasytene.latencia.max >= 290);
    const chyby = await spustiZataz({ ciel, rychlost: 50, trvanieMs: 100, subeznost: 4, poziadavka: () => ({ hostitel: 'a.prometeum.app', cesta: 'zla' }) });
    assert.deepEqual(chyby.chybySiete, { 'poziadavka.zlaCesta': 5 });
    assert.equal(chyby.odpovede, 0);
    zatvorCiel(ciel);
    const zatvoreny = await spustiZataz({ ciel, rychlost: 50, trvanieMs: 40, subeznost: 4, poziadavka: () => ({ hostitel: 'a.prometeum.app', cesta: '/' }) });
    assert.deepEqual(zatvoreny.chybySiete, { 'ciel.zatvoreny': 2 });
    const neznama = await spustiZataz({
      ciel,
      rychlost: 50,
      trvanieMs: 20,
      subeznost: 1,
      poziadavka: () => {
        throw new TypeError('chyba generátora');
      },
    });
    assert.deepEqual(neznama.chybySiete, { neznama: 1 });
  });

  it('odmietne nezmyselné parametre', () => {
    const ciel = { druh: 'lokalny', ip: '127.0.0.1', port: 1 } as const;
    for (const zle of [{ rychlost: 0 }, { trvanieMs: 0 }, { subeznost: 0 }]) {
      assert.throws(() => spustiZataz({ ciel, rychlost: 10, trvanieMs: 10, subeznost: 1, poziadavka: () => ({ hostitel: 'a', cesta: '/' }), ...zle }), RangeError);
    }
  });
});

describe('meranie z /proc', { skip: !existsSync('/proc/self/stat') }, () => {
  // Bez node:child_process (ten smie len scripts/lab.ts): meraný potomok je tento proces – dieťa svojho rodiča.
  // Without child processes: the measured child is this very process, a child of its parent.
  it('nájde potomka podľa mena a zmeria jeho CPU a pamäť', async () => {
    const meno = (await readFile('/proc/self/comm', 'utf8')).trim();
    const koniec = Date.now() + 100;
    for (let x = 0; Date.now() < koniec; x += 1);
    const pids = await potomkovia(meno, { koren: '/proc', rodic: process.ppid });
    assert.ok(pids.includes(process.pid), JSON.stringify(pids));
    assert.ok(((await cpuProcesuMs(process.pid)) ?? 0) > 50);
    assert.ok(((await rssProcesuKb(process.pid)) ?? 0) > 1000);
    const s = await snimka([process.pid]);
    assert.ok((s.cpuMs ?? 0) > 50 && (s.rssKb ?? 0) > 1000 && s.generatorMs > 0);
  });

  it('všetci potomkovia: deti aj vnúčatá, nikdy proces sám', async () => {
    const stat = await readFile(`/proc/${process.ppid}/stat`, 'utf8');
    const staryRodic = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]);
    if (staryRodic > 0) {
      const vnucata = await vsetciPotomkovia({ koren: '/proc', rodic: staryRodic });
      assert.ok(vnucata.includes(process.ppid) && vnucata.includes(process.pid), JSON.stringify(vnucata));
      assert.ok(!vnucata.includes(staryRodic));
    }
    assert.ok(!(await vsetciPotomkovia({ koren: '/proc', rodic: process.pid })).includes(process.pid));
    assert.deepEqual(await vsetciPotomkovia({ koren: '/neexistuje', rodic: process.pid }), []);
  });

  it('chýbajúci proces či /proc = null, nie výnimka', async () => {
    assert.equal(await cpuProcesuMs(2 ** 30), null);
    assert.equal(await rssProcesuKb(2 ** 30), null);
    assert.deepEqual(await potomkovia('workerd', { koren: '/neexistuje', rodic: process.pid }), []);
    const s = await snimka([]);
    assert.equal(s.cpuMs, null);
    assert.equal(s.rssKb, null);
    const zle = await snimka([2 ** 30]);
    assert.equal(zle.cpuMs, null);
    assert.equal(zle.rssKb, null);
  });
});

describe('T35 – model nákladov', () => {
  it('vzorec: požiadavky + CPU + R2 za deň v najhoršom prípade', () => {
    const jedna = nakladZaDen(150, 0, 0);
    assert.equal(jedna.poziadavkyZaDen, 12_960_000);
    assert.equal(jedna.usdPoziadavky, 3.888);
    assert.equal(jedna.usdCpu, 0);
    const s = nakladZaDen(150, 1, 0.1);
    assert.equal(s.usdCpu, 0.2592);
    assert.equal(s.usdR2, Math.round(((1_296_000 * CENNIK.r2TriedaB) / 1e6) * 10_000) / 10_000);
    assert.equal(s.usdSpolu, 4.6138);
  });

  it('hranica CPU pre 4 USD/deň a kritérium jednej IP', () => {
    const hranica = maxCpuPreJednuIp(0);
    assert.equal(hranica, 0.432);
    assert.equal(modelT35(hranica, 0).jednaIp.ok, true);
    assert.equal(modelT35(hranica + 0.01, 0).jednaIp.ok, false);
    assert.ok(nakladZaDen(150, hranica, 0).usdSpolu <= KRITERIUM_JEDNA_IP_USD);
  });

  it('roj 1 000 IP × 10/s: čas do upozornenia a limitu V3, oneskorenie vynútenia', () => {
    const model = modelT35(0.5, 0);
    assert.equal(model.roj.poziadavkyZaDen, 864_000_000);
    assert.equal(model.roj.usdSpolu, 267.84);
    assert.equal(model.roj.hodinDoUpozornenia, 0.9);
    assert.equal(model.roj.hodinDoLimitu, 1.79);
    assert.equal(model.roj.usdZaOneskorenie, 1.86);
    assert.equal(model.jednaIp.dniDoVycerpaniaVCene, 0.77);
  });
});

describe('T35 bez meraní', () => {
  it('bez T00 a útokov T02 – T04 neprejde a čisté CPU je null', async () => {
    const v = await t35({} as Prostredie, { trvanieMs: 1, rychlost: 1, subeznost: 1, rychla: false }, new Map());
    assert.equal(v.ok, false);
    assert.match(v.kriteria[0]?.hodnota ?? '', /chýba meranie/);
    assert.equal(cistyCpu(undefined, undefined), null);
  });
});

describe('základ (zaklad.json)', () => {
  const platny = { schema: 1, datum: '2026-12-04', prah: 0.1, balik: { bajty: 1000, gzip: 300 }, cpuIndex: { T01: 1.2, T03: 1.3 }, informativne: {} };

  it('súbor v repozitári je platný', async () => {
    const zaklad = citajZaklad(await readFile(fileURLToPath(new URL('../zaklad.json', import.meta.url)), 'utf8'));
    assert.equal(zaklad.prah, 0.1);
    assert.ok(Object.keys(zaklad.cpuIndex).length >= 4);
  });

  it('prísne čítanie', () => {
    assert.equal(citajZaklad(JSON.stringify(platny)).balik.bajty, 1000);
    const zle: unknown[] = [[], 'x', { ...platny, navyse: 1 }, { ...platny, schema: 2 }, { ...platny, datum: '4. 12.' }, { ...platny, prah: 0.6 }, { ...platny, prah: 0 }, { ...platny, balik: { bajty: 0, gzip: 1 } }, { ...platny, balik: { bajty: 1, gzip: 1, x: 1 } }, { ...platny, balik: [] }, { ...platny, cpuIndex: { X1: 1 } }, { ...platny, cpuIndex: { T01: -1 } }, { ...platny, cpuIndex: [] }, { ...platny, informativne: null }];
    for (const data of zle) assert.throws(() => citajZaklad(JSON.stringify(data)), Error, JSON.stringify(data));
  });

  it('zhoršenie o > 10 % je chyba, zlepšenie nie; chýbajúce meranie je chyba', () => {
    const zaklad = citajZaklad(JSON.stringify(platny));
    assert.equal(porovnajBalik(zaklad, 1100).ok, true);
    assert.equal(porovnajBalik(zaklad, 1101).ok, false);
    assert.equal(porovnajBalik(zaklad, 500).ok, true);
    const cpu = porovnajCpu(zaklad, { T01: 1.32, T03: 1.44, T02: 1, T04: null });
    assert.deepEqual(
      cpu.map((k) => k.ok),
      [true, false, false, false],
    );
    assert.match(cpu[2]?.hodnota ?? '', /nemá základ/);
    assert.match(cpu[3]?.hodnota ?? '', /nedalo zmerať/);
  });
});

describe('T09 – nástroje', () => {
  it('rast lineárnej funkcie prejde, kvadratickej nie', () => {
    const linearna = zmerajRast('lineárna', (n) => 'a'.repeat(n), (text) => text.split('').reverse().join(''), 50_000);
    assert.equal(linearna.ok, true, JSON.stringify(linearna));
    const kvadraticka = zmerajRast(
      'kvadratická',
      (n) => 'a'.repeat(n),
      (text) => {
        let x = 0;
        for (let i = 0; i < text.length; i += 1) for (let j = 0; j < text.length; j += 1) x += i ^ j;
        return x;
      },
      1000,
    );
    assert.equal(kvadraticka.ok, false, JSON.stringify(kvadraticka));
    assert.ok(kvadraticka.pomer > 8 && kvadraticka.t4nMs > kvadraticka.tnMs);
  });

  it('nájde literály RegExp v zdroji a preskočí delenie', () => {
    const najdene = literalyRegExp("const A = /^[a-z]+$/u;\nconst b = x / 2 / y;\nif (/a\\/b/.test(s)) return /[/]x/i.exec(t);\nconst c = (/(/);").map(String);
    assert.deepEqual(najdene, ['/^[a-z]+$/u', '/a\\/b/', '/[/]x/i']);
  });

  it('prehliadka odhalí katastrofický výraz a lineárny nechá tak', async () => {
    const vysledok = await prehliadkaRegExp(4096, ['packages/laboratorium/test/vzorky']);
    assert.equal(vysledok.vyrazov, 2);
    assert.ok(vysledok.podozrive.length > 0);
    assert.ok(vysledok.podozrive.every((p) => p.vyraz === '/^(a+)+$/'), JSON.stringify(vysledok.podozrive));
  });
});

describe('T01b – manifest na hranici limitov (Strážca L-I4)', () => {
  it('portál limity: presne 1 000 ciest, ≤ 256 KiB a nad 99 % limitu; jadro ho prijme', async () => {
    const register = await registerLaboratoria();
    const { objekty, manifesty } = await obsahR2(register);
    const text = new TextDecoder().decode(objekty.get('limity/manifest.json'));
    assert.equal(manifesty.get('limity'), text);
    assert.ok(text.length <= LIMITY_TLACE.manifest && text.length > 0.99 * LIMITY_TLACE.manifest, String(text.length));
    const portal = register.portals.find((x) => x.slug === 'limity');
    assert.ok(portal);
    const vysledok = parseManifest(text, { portal, domena: 'prometeum.app' });
    assert.ok(vysledok.ok, JSON.stringify(vysledok.ok ? null : vysledok.issues.slice(0, 3)));
    assert.equal(Object.keys(vysledok.manifest.subory).length, LIMITY_TLACE.cesty);
    for (const cesta of Object.keys(vysledok.manifest.subory)) assert.ok(cesta.length <= LIMITY_TLACE.dlzkaCesty, cesta);
    // O cestu či bajt viac by už jadro odmietlo. / One path or byte more would be rejected.
    const navyse = JSON.parse(text) as Manifest;
    const dlha = Object.keys(navyse.subory).find((cesta) => cesta.startsWith('/hranica-')) as string;
    delete navyse.subory[dlha];
    for (const cesta of ['/navyse-a/', '/navyse-b/']) navyse.subory[cesta] = navyse.subory['/'] as Manifest['subory'][string];
    const priVela = parseManifest(JSON.stringify(navyse), { portal, domena: 'prometeum.app' });
    assert.ok(!priVela.ok && priVela.issues.some((i) => i.code === 'manifest.tooManyPaths'));
    const dlhy = parseManifest(`${text}${' '.repeat(LIMITY_TLACE.manifest - text.length + 1)}`, { portal, domena: 'prometeum.app' });
    assert.ok(!dlhy.ok && dlhy.issues.some((i) => i.code === 'manifest.tooLarge'));
  });

  it('portál limity-dni: 1 000 ciest a varianty dní do 256 KiB; jadro ho prijme, o položku viac už nie', async () => {
    const register = await registerLaboratoria();
    const { manifesty } = await obsahR2(register);
    const portal = register.portals.find((x) => x.slug === 'limity-dni');
    assert.ok(portal);
    const text = manifesty.get('limity-dni') ?? '';
    const vysledok = parseManifest(text, { portal, domena: 'prometeum.app' });
    assert.ok(vysledok.ok && vysledok.manifest.schema === 2, JSON.stringify(vysledok.ok ? null : vysledok.issues.slice(0, 3)));
    const varianty = Object.values(vysledok.manifest.dni).map((den) => Object.keys(den).length);
    assert.equal(Object.keys(vysledok.manifest.subory).length, LIMITY_TLACE.cesty);
    assert.ok(varianty.length === LIMITY_TLACE.dni && Math.max(...varianty) - Math.min(...varianty) <= 1, varianty.join());
    assert.ok(varianty.reduce((a, b) => a + b, 0) > 1000 && text.length > 0.999 * LIMITY_TLACE.manifest, `${text.length} B`);
    const navyse = JSON.parse(text) as Manifest;
    const [prvyDen] = Object.values(navyse.dni ?? {});
    assert.ok(prvyDen);
    prvyDen['/'] = navyse.subory['/'] as Manifest['subory'][string];
    const priVelky = parseManifest(JSON.stringify(navyse), { portal, domena: 'prometeum.app' });
    assert.ok(!priVelky.ok && priVelky.issues.some((i) => i.code === 'manifest.tooLarge'));
    // Pri krátkych cestách rozhodne strop položiek, nie bajty. / With room to spare the entry limit decides.
    const maly: Manifest = { portal: 'x', vytlacene: '2026-12-04T00:00:00Z', jazyky: ['sk'], subory: { '/': { hash: 'a'.repeat(64), typ: 'html', velkost: 1 } }, nenajdene: {} };
    doplnDniNaLimity(maly, 200, 1_000_000);
    assert.equal(Object.values(maly.dni ?? {}).reduce((spolu, den) => spolu + Object.keys(den).length, 0), LIMITY_TLACE.polozkyDni);
    assert.throws(() => doplnDniNaLimity({ ...maly, subory: {} }), /nedá doplniť/);
  });

  it('doplnenie odmietne manifest bez úvodu alebo už plný', () => {
    const zaklad = (): Manifest => ({ portal: 'x', jazyky: ['sk'], subory: { '/': { hash: 'a'.repeat(64), typ: 'html', velkost: 1 } }, nenajdene: {} });
    assert.throws(() => doplnNaLimity({ ...zaklad(), subory: {} }), /nedá doplniť/);
    assert.throws(() => doplnNaLimity(zaklad(), 1), /nedá doplniť/);
    assert.throws(() => doplnNaLimity(zaklad(), 10, 100), /nad limitom/);
    const maly = zaklad();
    doplnNaLimity(maly, 10, 2000);
    assert.equal(Object.keys(maly.subory).length, 10);
    assert.ok(JSON.stringify(maly).length <= 2000 && JSON.stringify(maly).length > 1990, String(JSON.stringify(maly).length));
  });
});
