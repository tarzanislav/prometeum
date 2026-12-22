// Varianty dňa a manifest v2 (ADR-0019, body 3 a 9): okno dní v každom jazyku, základ bajtovo bez zmeny, chyba variantu
// stojí len svoj deň (aj s obrázkom), limity manifestu, núdzové vypnutie. Vymyslené dáta z ukazky/dnes.
// Day variants and manifest v2: the base stays byte-identical, a failing variant costs only its own day, limits, switch-off.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LIMITY_TLACE, oknoTlace, parseManifest, renderPortalPage, vyberDna, vyberOkno } from '@prometeum/jadro';
import type { ManifestV2, Page, PortalRenderContext } from '@prometeum/jadro';
import { tlacPortal, vypniDni } from '../src/index.ts';
import type { MoznostiTlace, VstupDnes, VysledokTlace } from '../src/index.ts';
import { vyberDni } from '../src/dni.ts';
import { objekt, zostavVystup } from '../src/zostava.ts';
import type { VariantDna, Zaklad } from '../src/zostava.ts';
import { DEN_UKAZKY, dnesUkazky, strankyDna, vstupKniznice, vytlacOkno } from './support/dnes.ts';
import { DOMENA, moznosti, png, register, vstup, vstupneSubory, vykresliStranku } from './support/portal.ts';

type Ok = Extract<VysledokTlace, { ok: true }>;

const [portal] = register().portals;
assert.ok(portal);
const kontext = { portal, domena: DOMENA };
const OKNO = oknoTlace(`${DEN_UKAZKY}T00:00:00Z`);
const DRUHY = '2026-12-05';
const CESTY = ['/', '/cs/', '/cs/dnes/', '/dnes/', '/en/', '/en/dnes/'];

function manifestV2(vysledok: Ok): ManifestV2 {
  const manifest = parseManifest(vysledok.manifest, kontext);
  assert.ok(manifest.ok && manifest.manifest.schema === 2, JSON.stringify(manifest));
  return manifest.manifest;
}
const upozornenia = (vysledok: Ok): string[] => vysledok.upozornenia.map(({ subor, path, code }) => `${subor} ${path} ${code}`);
/** Skutočný renderer so zásahom do hotového HTML. / The real renderer with a change to its output. */
const uprav = (zmena: (html: string, k: PortalRenderContext, stranka: Page) => string): Partial<MoznostiTlace> => ({ vykresliStranku: (stranka, k) => zmena(renderPortalPage(stranka, k), k, stranka) });
const bezDna = (den: string): string[] => OKNO.filter((iny) => iny !== den);

/** Každý objekt výstupu niekto používa a nič nechýba. / Every object is used and none is missing. */
function assertUplne(vysledok: Ok): void {
  const manifest = JSON.parse(vysledok.manifest) as { subory: object; nenajdene: object; dni?: Record<string, object> };
  const polozky = [manifest.subory, manifest.nenajdene, ...Object.values(manifest.dni ?? {})].flatMap((o) => Object.values(o) as { hash: string; typ: string }[]);
  assert.deepEqual(new Set([...vysledok.objekty.keys()].slice(0, -1)), new Set(polozky.map(({ hash, typ }) => `kniznica/o/${hash}.${typ}`)));
}

describe('tlacPortal() – day variants', () => {
  it('prints daily pages for fifteen days in every language and leaves the base byte-identical', async () => {
    const zaklad = await vytlacOkno(DEN_UKAZKY, undefined);
    const vysledok = await vytlacOkno(DEN_UKAZKY, await dnesUkazky());
    assert.deepEqual([zaklad.dni, zaklad.upozornenia, JSON.parse(zaklad.manifest).schema], [[], [], 1]);
    assert.deepEqual([vysledok.dni, vysledok.upozornenia], [OKNO, []]);
    const { dni, subory } = manifestV2(vysledok);
    assert.deepEqual(Object.keys(dni), OKNO);
    for (const [den, varianty] of Object.entries(dni)) {
      assert.deepEqual(Object.keys(varianty), CESTY, den);
      for (const [cesta, html] of strankyDna(vysledok, den)) {
        const dniStranky = [...html.matchAll(/class="den-variantu" datetime="([^"]*)"/g)].map(([, d]) => d);
        assert.ok(dniStranky.length > 0 && dniStranky.every((d) => d === den), `${den} ${cesta}`);
      }
    }
    // Základ aj jeho objekty sú tie isté; pribudol len obrázok dňa a varianty. / Only the image and variants are new.
    const povodny = JSON.parse(zaklad.manifest) as { subory: object; nenajdene: object };
    const nove = Object.keys(subory).filter((cesta) => !(cesta in povodny.subory));
    assert.deepEqual([nove.length, subory[nove[0] ?? '']?.typ], [1, 'webp']);
    for (const [kluc, bajty] of zaklad.objekty) if (!kluc.endsWith('manifest.json')) assert.deepEqual(vysledok.objekty.get(kluc), bajty, kluc);
    assert.deepEqual(JSON.parse(vysledok.manifest).nenajdene, povodny.nenajdene);
    assert.equal([...vysledok.objekty.keys()].at(-1), 'kniznica/manifest.json');
    assertUplne(vysledok);
    // Rovnaký vstup = rovnaké bajty. / The same input gives the same bytes.
    assert.deepEqual(await vytlacOkno(DEN_UKAZKY, await dnesUkazky()), vysledok);
  });

  it('stays at v1, byte-identical, when no page has daily sections', async () => {
    const bez = await tlacPortal(vstup(), moznosti());
    const s = await tlacPortal({ ...vstup(), dnes: await dnesUkazky() }, moznosti());
    assert.ok(bez.ok);
    assert.deepEqual(s, bez);
  });

  it('takes the base day and the window from the Bratislava day of the print time', async () => {
    const dni: string[] = [];
    const vecer = { vytlacene: '2026-12-03T23:30:00Z', ...uprav((html, k) => (dni.push(`${k.datum} ${k.denne?.datum ?? 'základ'}`), html)) };
    assert.deepEqual((await vytlacOkno('x', await dnesUkazky(), vecer)).dni, OKNO);
    assert.deepEqual([...new Set(dni)], [`${DEN_UKAZKY} základ`, ...OKNO.map((den) => `${den} ${den}`)]);
    // Čas pred rokom 1996 nemá bratislavský deň: základ áno, varianty nie. / No Bratislava day, no variants.
    const stare = await vytlacOkno('1990-01-01', await dnesUkazky());
    assert.deepEqual([stare.dni, JSON.parse(stare.manifest).schema], [[], 1]);
  });

  it('never prints records that are not published', async () => {
    const osoba = (vstupDnes: { zaznamy: Record<string, any>[] }): Record<string, any> => vstupDnes.zaznamy.find(({ id }) => id === 'os-ukazka-1') as Record<string, any>;
    const vsetko = strankyDna(await vytlacOkno(DEN_UKAZKY, await dnesUkazky()), DEN_UKAZKY).get('/dnes/') ?? '';
    assert.match(vsetko, /Eva Príkladná/);
    for (const stav of ['navrh', 'overene']) {
      const vysledok = await vytlacOkno(DEN_UKAZKY, await dnesUkazky((v) => { osoba(v)['stav'] = stav; }));
      for (const [kluc, bajty] of vysledok.objekty) assert.doesNotMatch(new TextDecoder().decode(bajty), /Eva Príkladná|Exemplary/, `${stav} ${kluc}`);
      // Otázka viazaná na nepublikovaný záznam sa ohlási raz za okno. / One notice for the whole window.
      assert.deepEqual(upozornenia(vysledok), ['dnes otazka-ukazka odkaz.chyba']);
    }
  });

  it('leaves out a page that has nothing daily that day instead of failing the day', async () => {
    const vstupy = await vstupKniznice();
    const tema = JSON.parse(JSON.stringify(vstupy.tema));
    tema.hlavicka.lista.den = false;
    const domov = JSON.parse(JSON.stringify(vstupy.obsahStranok.get('domov')));
    domov.sekcie.find(({ typ }: { typ: string }) => typ === 'pas-dnes').zdroje = ['meniny'];
    const vysledok = await tlacPortal({ ...vstupy, tema, obsahStranok: new Map([...vstupy.obsahStranok, ['domov', domov]]), dnes: await dnesUkazky() }, { register: register(), domena: DOMENA, vytlacene: `${DEN_UKAZKY}T00:00:00Z` });
    assert.ok(vysledok.ok, JSON.stringify(vysledok));
    assert.deepEqual([vysledok.dni, vysledok.upozornenia], [OKNO, []]);
    const { dni } = manifestV2(vysledok);
    assert.deepEqual(Object.keys(dni[DEN_UKAZKY] ?? {}), CESTY);
    for (const den of bezDna(DEN_UKAZKY)) assert.deepEqual(Object.keys(dni[den] ?? {}), ['/cs/dnes/', '/dnes/', '/en/dnes/'], den);
  });

  it('evaluates queries for the day of the variant and ships the images only that day needs', async () => {
    const subory = vstupneSubory() as Record<string, any>;
    const polozka = (id: string, datum: string, obrazok?: string): unknown => ({ id, zverejnene: true, nazov: { sk: `[${id}]` }, datum, odkaz: { stranka: 'novinky' }, ...(obrazok && { obrazok: { subor: obrazok, decorative: true } }) });
    subory['polozky/cisla-casopisu.json'] = [polozka('dnesna', DEN_UKAZKY), polozka('zajtrajsia', DRUHY, 'nepouzity')];
    subory['stranky/domov.json'].sekcie.push({ typ: 'dnes', zdroje: ['citat-dna'] }, { typ: 'mriezka', karta: 'obraz-hore', dotaz: { zdroj: 'cisla-casopisu', poradie: 'najblizsie', pocet: 1 } });
    const den = (html: string, k: PortalRenderContext): string => (k.denne ? html.replace('</main>', `<time class="den-variantu" datetime="${k.datum}">x</time></main>`) : html);
    const vytlac = (zmena: (html: string, k: PortalRenderContext) => string): Promise<VysledokTlace> => dnesUkazky().then((dnes) => tlacPortal({ ...vstup(subory), dnes }, moznosti({ vykresliStranku: (stranka, k) => zmena(vykresliStranku(stranka, k), k) })));
    const obrazok = (v: Ok): boolean => [...v.objekty.values()].some((bajty) => Buffer.compare(bajty, png(1, 1, 3)) === 0);
    const vysledok = await vytlac(den);
    assert.ok(vysledok.ok, JSON.stringify(vysledok));
    assert.match(strankyDna(vysledok).get('/') ?? '', /\[dnesna\]/);
    assert.match(strankyDna(vysledok, DEN_UKAZKY).get('/') ?? '', /\[dnesna\]/);
    assert.match(strankyDna(vysledok, DRUHY).get('/') ?? '', /\[zajtrajsia\]/);
    assert.ok(obrazok(vysledok));
    // Keď deň vypadne, vypadne aj obrázok, ktorý používal len on. / The image goes with its only day.
    const bez = await vytlac((html, k) => den(html, k).replace(k.datum === DRUHY ? '<main>' : '\0', '<main onclick="x">'));
    assert.ok(bez.ok, JSON.stringify(bez));
    assert.ok(!bez.dni.includes(DRUHY) && !obrazok(bez));
    assertUplne(bez);
  });
});

describe('tlacPortal() – a failing variant costs only its own day', () => {
  it('drops the day of a bad daily image together with the image', async () => {
    const dnes = await dnesUkazky();
    const silueta = await dnes.obrazok('silueta');
    assert.ok(silueta);
    const poskodena = new Uint8Array(silueta.bajty);
    poskodena[0] = 0;
    const zle: [string, VstupDnes['obrazok']][] = [
      ['input.fileMissing', async () => undefined],
      ['input.fileUnreadable', async () => Promise.reject(new Error('x'))],
      ['input.fileUnreadable', () => { throw new Error('x'); }],
      ['input.fileTooLarge', async () => ({ typ: 'webp', bajty: new Uint8Array(LIMITY_TLACE.obrazok + 1) })],
      ['input.imageMismatch', async () => ({ typ: 'webp', bajty: poskodena })],
      ['input.imageMismatch', async () => ({ typ: 'png', bajty: png(480, 601) })],
    ];
    const zaklad = strankyDna(await vytlacOkno(DEN_UKAZKY, undefined));
    // Výročie s obrázkom sa ukáže v svoj deň a ako doplnok tri dni po ňom (ADR-0019, bod 4). / The day and three after.
    const sObrazkom = OKNO.slice(0, 4);
    for (const [kod, obrazok] of zle) {
      const vysledok = await vytlacOkno(DEN_UKAZKY, { ...dnes, obrazok });
      assert.deepEqual(vysledok.dni, OKNO.slice(4), kod);
      for (const den of sObrazkom) assert.ok(upozornenia(vysledok).includes(`dni/${den} silueta ${kod}`), `${den} ${kod}`);
      assert.ok(vysledok.upozornenia.every(({ subor }) => sObrazkom.some((den) => subor === `dni/${den}`)), kod);
      assert.deepEqual(strankyDna(vysledok), zaklad);
      assertUplne(vysledok);
    }
  });

  it('drops the day whose page the gate, the manifest or the renderer refuses', async () => {
    const len = (den: string, zmena: (html: string) => string) => uprav((html, k) => (k.denne?.datum === den && k.jazyk === 'cs' ? zmena(html) : html));
    const pripady: [string, Partial<MoznostiTlace>][] = [
      ['html.forbiddenTag', len(DRUHY, (html) => html.replace('</main>', '<script></script></main>'))],
      ['html.dayMismatch', len(DRUHY, (html) => html.replaceAll(`class="den-variantu" datetime="${DRUHY}"`, `class="den-variantu" datetime="${DEN_UKAZKY}"`))],
      ['manifest.sizeInvalid', len(DRUHY, (html) => html.replace('</main>', `<p>${'x'.repeat(LIMITY_TLACE.html)}</p></main>`))],
      ['render.failed', len(DRUHY, () => { throw new Error('x'); })],
    ];
    for (const [kod, zmena] of pripady) {
      const vysledok = await vytlacOkno(DEN_UKAZKY, await dnesUkazky(), zmena);
      assert.deepEqual(vysledok.dni, bezDna(DRUHY), kod);
      assert.deepEqual([...new Set(vysledok.upozornenia.map(({ subor, code }) => `${subor} ${code}`))], [`dni/${DRUHY} ${kod}`]);
      assertUplne(vysledok);
      for (const [kluc, bajty] of vysledok.objekty) assert.doesNotMatch(new TextDecoder().decode(bajty), /<script|x{99}/, kluc);
    }
  });

  it('prints the plain base when every day fails, and nothing when the base itself fails', async () => {
    const zaklad = await vytlacOkno(DEN_UKAZKY, undefined);
    const vsetkyZle = uprav((html, k) => (k.denne ? html.replace('<main', '<main onclick="x"') : html));
    const vysledok = await vytlacOkno(DEN_UKAZKY, await dnesUkazky(), vsetkyZle);
    assert.equal(new Set(vysledok.upozornenia.map(({ subor }) => subor)).size, OKNO.length);
    assert.deepEqual({ ...vysledok, upozornenia: [] }, zaklad);
    // Dáta, ktoré neprešli parseDnes(), a neočakávaná výnimka tlač základu tiež nezastavia. / Neither do bad data.
    const cudzie = await vytlacOkno(DEN_UKAZKY, { data: { zaznamy: [], rozpis: [] }, obrazok: async () => undefined });
    assert.deepEqual(upozornenia(cudzie), OKNO.map((den) => `dni/${den}  select.failed`));
    assert.deepEqual({ ...cudzie, upozornenia: [] }, zaklad);
    const vynimka = await vytlacOkno(DEN_UKAZKY, { get data(): never { throw new Error('x'); }, obrazok: async () => undefined });
    assert.deepEqual(upozornenia(vynimka), ['dni  print.failed']);
    assert.deepEqual({ ...vynimka, upozornenia: [] }, zaklad);
    // Chyba základu: žiadny výstup a chyby len základu. / A base issue: no output, only base issues reported.
    const zlyZaklad = uprav((html, _, stranka) => (stranka.sekcie.some(({ typ }) => typ === 'dnes') ? html : html.replace('<main', '<main onclick="x"')));
    const nic = await tlacPortal({ ...(await vstupKniznice()), dnes: await dnesUkazky() }, { register: register(), domena: DOMENA, vytlacene: `${DEN_UKAZKY}T00:00:00Z`, ...zlyZaklad });
    assert.ok(!nic.ok && nic.chyby.length > 0 && nic.chyby.every(({ subor, code }) => subor === 'vystup' && code === 'html.forbiddenAttribute'), JSON.stringify(nic));
    // Základ, ktorý sa tvári ako deň, je chyba základu. / A base page naming a day is a base issue.
    const sDnom = await tlacPortal({ ...(await vstupKniznice()), dnes: await dnesUkazky() }, { register: register(), domena: DOMENA, vytlacene: `${DEN_UKAZKY}T00:00:00Z`, ...uprav((html) => html.replace('</main>', `<time class="den-variantu" datetime="${DEN_UKAZKY}">x</time></main>`)) });
    assert.ok(!sDnom.ok && sDnom.chyby.every(({ code }) => code === 'html.dayMismatch'));
  });

  it('vyberDni(): when the window fails, days are picked one by one and only the faulty one is missing', async () => {
    const { data } = await dnesUkazky();
    const cele = vyberDni(OKNO, ['sk', 'cs'], data);
    assert.deepEqual([...cele.keys()], OKNO);
    for (const [den, jazyky] of cele) assert.deepEqual([...jazyky].map(([jazyk, d]) => [jazyk, d.datum, d.jazyk]), [['sk', den, 'sk'], ['cs', den, 'cs']]);
    const zlyhaj = (): never => { throw new Error('x'); };
    const okno: typeof vyberOkno = (od, pocet, jazyk, d) => (jazyk === 'cs' ? zlyhaj() : vyberOkno(od, pocet, jazyk, d));
    const den: typeof vyberDna = (d, jazyk, udaje) => (d === DRUHY ? zlyhaj() : vyberDna(d, jazyk, udaje));
    const sChybou = vyberDni(OKNO, ['sk', 'cs'], data, { okno, den });
    for (const [d, jazyky] of sChybou) assert.deepEqual([...jazyky.keys()], d === DRUHY ? ['sk'] : ['sk', 'cs'], d);
  });
});

describe('zostavVystup() – manifest limits', () => {
  const html = (jazyk: string, den?: string, robots = false): string =>
    `<!doctype html><html lang="${jazyk}"><head><title>x</title>${robots ? '<meta name="robots" content="noindex">' : ''}</head><body>${den ? `<time class="den-variantu" datetime="${den}">x</time>` : ''}</body></html>`;

  async function zaklad(stranok: number, obrazkov = 0): Promise<Zaklad> {
    const sk = await objekt('html', html('sk'));
    const stranky = new Map([['/', sk], ['/cs/', await objekt('html', html('cs'))], ['/en/', await objekt('html', html('en'))]]);
    for (let i = stranky.size; i < stranok; i += 1) stranky.set(`/s-${i}/`, sk);
    const nenajdene = new Map(await Promise.all((['sk', 'cs', 'en'] as const).map(async (jazyk) => [jazyk, await objekt('html', html(jazyk, undefined, true))] as const)));
    return { stranky, nenajdene, ostatne: await Promise.all(Array.from({ length: obrazkov }, (_, i) => objekt('png', png(i + 1, 1)))) };
  }
  const varianty = (stranok: number, obrazkov = 0): Promise<VariantDna[]> => Promise.all(OKNO.map(async (den) => {
    const o = await objekt('html', html('sk', den));
    return { den, stranky: new Map(Array.from({ length: stranok }, (_, i) => [`/s-${i + 3}/`, o])), obrazky: new Set(await Promise.all(Array.from({ length: obrazkov }, (_, i) => objekt('png', png(i + 1, 2 + OKNO.indexOf(den)))))) };
  }));
  const zostav = async (z: Zaklad, dni: readonly VariantDna[]) => zostavVystup(z, dni, { portal, domena: DOMENA, vytlacene: `${DEN_UKAZKY}T00:00:00Z`, assets: new Set() });

  it('keeps the nearest days that fit into 2,000 entries, 256 KiB and 1,000 paths', async () => {
    const pripady: [string, number, Zaklad, VariantDna[]][] = [
      ['položky', 6, await zaklad(303), await varianty(300)],
      ['cesty', 4, await zaklad(100, 800), await varianty(1, 25)],
      ['bajty', 6, await zaklad(900), await varianty(220)],
    ];
    for (const [co, pocet, z, dni] of pripady) {
      const { zostava, upozornenia: u } = await zostav(z, dni);
      assert.deepEqual(zostava?.dni, OKNO.slice(0, pocet), co);
      assert.deepEqual(u.map(({ subor, path, code }) => `${subor}${path} ${code}`), OKNO.slice(pocet).map((den) => `dni/${den} print.dayDoesNotFit`), co);
      assert.ok(zostava.manifest.length <= LIMITY_TLACE.manifest);
      const den = JSON.stringify((JSON.parse(zostava.manifest) as ManifestV2).dni[DEN_UKAZKY]).length;
      if (co === 'bajty') assert.ok(zostava.manifest.length + den > LIMITY_TLACE.manifest, 'one more day would not fit');
    }
  });

  it('prints without days when not even three fit, and refuses a base that is too large on its own', async () => {
    const { zostava, upozornenia: u } = await zostav(await zaklad(803), await varianty(800));
    assert.ok(zostava);
    assert.deepEqual([zostava.dni, JSON.parse(zostava.manifest).schema, 'dni' in JSON.parse(zostava.manifest), u.length], [[], 1, false, OKNO.length]);
    // Dva dni, ktoré sa zmestia celé, ostanú – pravidlo troch platí len pri nedostatku miesta. / Two that fit, stay.
    assert.deepEqual((await zostav(await zaklad(10), (await varianty(5)).slice(0, 2))).zostava?.dni, OKNO.slice(0, 2));
    const priVela = await zostav(await zaklad(LIMITY_TLACE.cesty + 1), await varianty(1));
    assert.equal(priVela.zostava, undefined);
    assert.deepEqual(priVela.chyby.map(({ subor, path, code }) => `${subor} ${path} ${code}`), ['manifest.json /subory manifest.tooManyPaths']);
  });
});

describe('vypniDni() – the emergency switch', () => {
  it('only empties `dni`: same pages, same objects, still a valid v2 manifest', async () => {
    const { manifest } = await vytlacOkno(DEN_UKAZKY, await dnesUkazky());
    const vypnuty = vypniDni(manifest, kontext);
    assert.ok(vypnuty.ok);
    const { dni, ...ostatne } = JSON.parse(vypnuty.manifest);
    const { dni: povodne, ...povodneOstatne } = JSON.parse(manifest);
    assert.deepEqual([dni, ostatne], [{}, povodneOstatne]);
    assert.equal(Object.keys(povodne).length, OKNO.length);
    const precitany = parseManifest(vypnuty.manifest, kontext);
    assert.ok(precitany.ok && precitany.manifest.schema === 2);
    // Druhé vypnutie nič nezmení, v1 ostane v1. / Idempotent; v1 stays v1.
    assert.deepEqual(vypniDni(vypnuty.manifest, kontext), vypnuty);
    const v1 = (await vytlacOkno(DEN_UKAZKY, undefined)).manifest;
    assert.deepEqual(vypniDni(v1, kontext), { ok: true, manifest: v1 });
  });

  it('refuses a manifest the Worker would refuse', async () => {
    const { manifest } = await vytlacOkno(DEN_UKAZKY, await dnesUkazky());
    for (const zly of ['{', `${manifest} `, manifest.replace(DEN_UKAZKY, '2026-11-04')]) assert.equal(vypniDni(zly, kontext).ok, false, zly.slice(0, 40));
    const [, galeria] = register().portals;
    assert.ok(galeria);
    assert.equal(vypniDni(manifest, { portal: galeria, domena: DOMENA }).ok, false);
  });
});
