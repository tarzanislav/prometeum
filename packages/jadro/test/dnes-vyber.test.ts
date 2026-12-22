// vyberDna() (ADR-0019, bod 4 a 8): pravidlá výročí, menín, pamätných dní, pranostík a rotácie na ručne
// zostavených vymyslených dátach. / Selection rules on hand-made, made-up data.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DenneUdaje } from '../src/dnes/model.ts';
import { iso, jdn, zJdn } from '../src/dnes/kalendar.ts';
import { parseDnes } from '../src/dnes/parse.ts';
import { KATEGORIE, KATEGORIE_S_BONUSOM } from '../src/dnes/model.ts';
import { jeDenneUdaje, okruhlost, poradieVyrocia, skoreVyrocia, vyberDna, vyberOkno } from '../src/dnes/vyber.ts';
import {
  anekdota,
  citat,
  data,
  datum,
  dielo,
  ludovy,
  meniny,
  obrazok,
  obsah,
  osoba,
  otazka,
  preklad,
  pranostika,
  prislovie,
  rada,
  text,
  udalost,
} from './support/dnes.ts';
import type { Json } from './support/dnes.ts';
import { LINEARNE, pomerRastu } from './support/cas.ts';
import { hasOnlyNullPrototypes, plain } from './support/plain.ts';

const narodeny = (id: string, rok: number, mesiac: number, den: number, zmena: Json = {}): Json =>
  osoba(id, { narodenie: { datum: datum(rok, mesiac, den), denVyrocia: { mesiac, den } }, ...zmena });

const vyrocia = (u: DenneUdaje): string[] => u.vyrocia.map((v) => `${v.id} ${v.n} ${v.skore}${v.zvyraznene ? ' !' : ''}${v.posun === 0 ? '' : ` ${v.datum}`}`);

describe('vyberDna() – vstupy', () => {
  it('accepts only parseDnes() data, real days and page languages', () => {
    const d = data([]);
    assert.throws(() => vyberDna('2026-12-09', 'sk', plain(d)), TypeError);
    assert.throws(() => vyberDna('2026-02-29', 'sk', d), TypeError);
    assert.throws(() => vyberDna('1500-01-01', 'sk', d), TypeError);
    assert.throws(() => vyberDna('2026-12-09', 'hu' as never, d), TypeError);
    const u = vyberDna('2026-12-09', 'sk', d);
    assert.deepEqual(plain(u), {
      datum: '2026-12-09', jazyk: 'sk', vyrocia: [], meniny: null, pamatneDni: [], pranostiky: [], prislovie: null, rada: null, citat: null, otazka: null, anekdota: null, nahlasenia: [],
    });
    assert.ok(Object.isFrozen(u) && hasOnlyNullPrototypes(u));
  });

  it('registers its output for the renderer (WeakSet) with the same day and language', () => {
    const u = vyberDna('2026-12-09', 'cs', data([]));
    assert.equal(jeDenneUdaje(u, '2026-12-09', 'cs'), true);
    assert.equal(jeDenneUdaje(u, '2026-12-10', 'cs'), false);
    assert.equal(jeDenneUdaje(u, '2026-12-09', 'sk'), false);
    assert.equal(jeDenneUdaje(plain(u), '2026-12-09', 'cs'), false);
    assert.equal(jeDenneUdaje(null, '2026-12-09', 'cs'), false);
  });
});

describe('vyberDna() – výročia', () => {
  it('scores roundness as the best match, Slovakia, weight and literature or art', () => {
    assert.deepEqual([100, 200, 50, 150, 25, 75, 10, 30, 5, 15, 7].map(okruhlost), [8, 8, 6, 6, 4, 4, 3, 3, 1, 1, 0]);
    const d = data([
      narodeny('a', 1926, 3, 15, { slovensko: 'slovenska', vaha: 3, kategorie: ['literatura'] }),
      narodeny('b', 1976, 3, 15, { slovensko: 'suvis', vaha: 2, kategorie: ['vytvarne-umenie', 'veda'] }),
      narodeny('c', 2001, 3, 15),
      narodeny('d', 2019, 3, 15, { kategorie: ['historia'] }),
    ]);
    assert.deepEqual(vyrocia(vyberDna('2026-03-15', 'sk', d)), ['a 100 18 !', 'b 50 12 !', 'c 25 4 !']);
  });

  // Nález J-N5: bonus len z uzavretého zoznamu – literatúra a umelecké kategórie. / The bonus from a closed list.
  it('gives the bonus to literature and the arts from the closed list of categories', () => {
    assert.deepEqual(KATEGORIE_S_BONUSOM.filter((k) => !KATEGORIE.includes(k)), []);
    const zaznam = (kategorie: string[]): Parameters<typeof skoreVyrocia>[0] => {
      const z = data([osoba('x', { kategorie })]).zaznamy[0];
      assert.ok(z?.typ === 'osoba');
      return z;
    };
    for (const k of ['literatura', 'architektura', 'divadlo', 'film', 'hudba', 'vytvarne-umenie']) assert.equal(skoreVyrocia(zaznam([k]), 7), 2, k);
    for (const k of KATEGORIE.filter((x) => !KATEGORIE_S_BONUSOM.includes(x))) assert.equal(skoreVyrocia(zaznam([k]), 7), 0, k);
    assert.equal(skoreVyrocia(zaznam(['veda', 'hudba']), 7), 2);
  });

  it('always shows three, a fourth and fifth only with a score of at least 6', () => {
    const d = data([
      narodeny('a', 1926, 3, 15),
      narodeny('b', 1925, 3, 15),
      narodeny('c', 1924, 3, 15),
      narodeny('e', 1976, 3, 15),
      narodeny('f', 1923, 3, 15, { slovensko: 'slovenska', vaha: 2 }),
      narodeny('g', 1922, 3, 15, { slovensko: 'slovenska', vaha: 3 }),
    ]);
    // Skóre: a 8, e 6, g 8, f 6, b 0, c 0. / Scores.
    const u = vyberDna('2026-03-15', 'sk', d);
    assert.equal(u.vyrocia.length, 4);
    assert.deepEqual(u.vyrocia.map((v) => v.skore).slice(0, 3), [8, 8, 6]);
    assert.ok(u.vyrocia.every((v) => v.posun === 0));
  });

  it('takes at most two from one main category while others remain', () => {
    const lit = (id: string, rok: number): Json => narodeny(id, rok, 3, 15, { kategorie: ['literatura'], slovensko: 'slovenska', vaha: 3 });
    const d = data([lit('a', 1926), lit('b', 1976), lit('c', 2016), narodeny('z', 1990, 3, 15, { kategorie: ['veda', 'literatura'] })]);
    const u = vyberDna('2026-03-15', 'sk', d);
    // „z“ (hlavná kategória veda, skóre 2) predbehne tretiu literatúru, tá ide až štvrtá (skóre ≥ 6).
    assert.deepEqual(u.vyrocia.map((v) => v.id), ['a', 'b', 'z', 'c']);
  });

  it('fills up from D ± 3 days with their own date when fewer than three', () => {
    const d = data([narodeny('a', 1900, 1, 1), narodeny('b', 1900, 12, 30), narodeny('c', 1900, 1, 4, { vaha: 3 }), narodeny('x', 1900, 1, 5, { vaha: 3 })]);
    const u = vyberDna('2027-01-01', 'sk', d);
    assert.deepEqual(vyrocia(u), ['a 127 0', 'c 127 4 2027-01-04', 'b 126 0 2026-12-30']);
    assert.deepEqual(u.vyrocia.map((v) => v.posun), [0, 3, -2]);
  });

  it('shows 29 February on 28 February in common years', () => {
    const d = data([osoba('a', { narodenie: { datum: datum(1904, 2, 29), denVyrocia: { mesiac: 2, den: 29 } } })]);
    assert.deepEqual(vyrocia(vyberDna('2026-02-28', 'sk', d)), ['a 122 0']);
    assert.deepEqual(vyrocia(vyberDna('2028-02-29', 'sk', d)), ['a 124 0']);
    assert.deepEqual(vyrocia(vyberDna('2028-02-28', 'sk', d)), ['a 124 0 2028-02-29']);
    assert.deepEqual(vyrocia(vyberDna('2026-03-01', 'sk', d)), ['a 122 0 2026-02-28']);
  });

  it('counts years before Christ without a year zero and converts old-style dates', () => {
    assert.equal(poradieVyrocia({ rok: -44, mesiac: 3, den: 15, presnost: 'den', kalendar: 'juliansky' }, 2026), 2069);
    assert.equal(poradieVyrocia({ rok: -1, presnost: 'rok', kalendar: 'juliansky' }, 2026), 2026);
    assert.equal(poradieVyrocia({ rok: 1800, mesiac: 12, den: 25, presnost: 'den', kalendar: 'juliansky' }, 2026), 225);
    const d = data([
      udalost('u', { datum: datum(-44, 3, 15, { kalendar: 'juliansky' }), denVyrocia: { mesiac: 3, den: 15 } }),
      osoba('o', { narodenie: { datum: datum(1800, 12, 25, { kalendar: 'juliansky' }), denVyrocia: { mesiac: 1, den: 6 } } }),
    ]);
    assert.deepEqual(vyrocia(vyberDna('2026-03-15', 'sk', d)), ['u 2069 0']);
    assert.deepEqual(vyrocia(vyberDna('2026-01-06', 'sk', d)), ['o 225 4 !']);
  });

  // Nález J-N8: ponechaný juliánsky deň cez Nový rok sa ráta z pôvodného roku. / A kept Julian day across New Year.
  it('counts a kept Julian anniversary day from the original year', () => {
    const jul = { rok: 1800, mesiac: 12, den: 25, presnost: 'den', kalendar: 'juliansky' } as const;
    assert.equal(poradieVyrocia(jul, 2026, { mesiac: 12, den: 25 }), 226);
    assert.equal(poradieVyrocia(jul, 2026, { mesiac: 1, den: 6 }), 225);
    assert.equal(poradieVyrocia({ ...jul, mesiac: 3, den: 1 }, 2026, { mesiac: 3, den: 1 }), 226);
    const d = data([osoba('o', { narodenie: { datum: datum(1800, 12, 25, { kalendar: 'juliansky' }), denVyrocia: { mesiac: 12, den: 25 } } })]);
    assert.deepEqual(vyrocia(vyberDna('2026-12-25', 'sk', d)), ['o 226 0']);
  });

  it('leaves out and reports events in year R or later; only day precision counts', () => {
    const d = data([narodeny('a', 2026, 3, 15), narodeny('b', 2030, 3, 15), narodeny('c', 2025, 3, 15), osoba('m', { narodenie: { datum: datum(1900, 3) } })]);
    const u = vyberDna('2026-03-15', 'sk', d);
    assert.deepEqual(u.vyrocia.map((v) => v.id), ['c']);
    assert.deepEqual(plain(u.nahlasenia), [{ id: 'a', kod: 'vyrocie.rokNeskor' }, { id: 'b', kod: 'vyrocie.rokNeskor' }]);
  });

  it('uses only published records and never mixes languages', () => {
    const d = data([
      narodeny('a', 1900, 3, 15, { stav: 'overene' }),
      narodeny('b', 1900, 3, 15, { popis: [text('sk', obsah('Popis')), text('en', obsah('Draft'), { stav: 'navrh' })] }),
      udalost('u', { nazov: [text('sk', 'Udalosť')] }),
      udalost('w', { stav: 'vyradene', dovod: 'Chyba' }),
    ]);
    const sk = vyberDna('2026-03-15', 'sk', d);
    assert.deepEqual(sk.vyrocia.map((v) => v.id).sort(), ['b', 'u']);
    assert.equal(sk.vyrocia.find((v) => v.id === 'u')?.nazov?.text, 'Udalosť');
    assert.equal(sk.vyrocia.find((v) => v.id === 'b')?.popis?.jazyk, 'sk');
    const en = vyberDna('2026-03-15', 'en', d);
    assert.deepEqual(en.vyrocia.map((v) => v.id), ['b']);
    assert.equal(en.vyrocia[0]?.popis, undefined);
  });

  // Nález J-S3 (c): osoba bez mena v jazyku stránky by zmiešala jazyky. / A person needs a name in the page language.
  it('takes a person only with a name in the page language and carries that name', () => {
    const d = data([
      narodeny('uk', 1900, 3, 15, { mena: [{ jazyk: 'uk', text: 'Особа' }] }),
      narodeny('sk', 1901, 3, 15, { mena: [{ jazyk: 'sk', text: 'Jana Vymyslená' }] }),
      narodeny('vsetky', 1902, 3, 15, { mena: [{ jazyk: 'sk', text: 'Ján Vymyslený' }, { jazyk: 'cs', text: 'Jan Vymyšlený' }, { jazyk: 'en', text: 'John Madeup' }] }),
    ]);
    const mena = (jazyk: 'sk' | 'cs' | 'en'): string[] => vyberDna('2026-03-15', jazyk, d).vyrocia.filter((v) => v.posun === 0).map((v) => `${v.id}:${v.meno}`).sort();
    assert.deepEqual(mena('sk'), ['sk:Jana Vymyslená', 'vsetky:Ján Vymyslený']);
    assert.deepEqual(mena('cs'), ['vsetky:Jan Vymyšlený']);
    assert.deepEqual(mena('en'), ['vsetky:John Madeup']);
  });

  // Nález J-N2: renderer dostane len vybrané a publikované – bez zdrojov, návrhov a príznakov politika.
  it('outputs only the fields the renderer needs, never sources, drafts or politician flags', () => {
    const tajne = { zdroje: ['Archív, článok 123'] };
    const d = data([
      dielo('zbierka', tajne),
      narodeny('o', 1926, 3, 15, {
        ...tajne,
        qid: 'Q42',
        povolania: ['Q36180'],
        politik: true,
        schvalenie: 'vlastnik',
        umrtie: { datum: datum(1990, 1, 2), denVyrocia: { mesiac: 1, den: 2 } },
        popis: [text('sk', obsah('Popis')), text('cs', obsah('Návrh popisu'), { stav: 'navrh' })],
        obrazok: 'img',
      }),
      udalost('u', { ...tajne, nazov: [text('sk', 'Udalosť'), text('cs', 'Návrh názvu', { stav: 'navrh' })] }),
      obrazok('img', { ...tajne, alt: [text('sk', 'Kresba'), text('cs', 'Návrh altu', { stav: 'navrh' })] }),
      citat('c', { ...tajne, preklady: [preklad('sk', 'Citát', 'la'), { ...preklad('cs', 'Návrh citátu', 'la'), stav: 'navrh' }] }),
      prislovie('p', tajne),
    ]);
    const u = vyberDna('2026-03-15', 'sk', d);
    const json = JSON.stringify(plain(u));
    for (const zakazane of ['Archív', 'zdroje', 'Návrh', 'politik', 'schvalenie', 'slovensko', 'vaha', '"stav"']) assert.ok(!json.includes(zakazane), zakazane);
    const o = u.vyrocia.find((v) => v.id === 'o');
    assert.deepEqual(plain(o), {
      id: 'o', qid: 'Q42', typ: 'osoba', povolania: ['Q36180'], kategorie: ['veda'], druh: 'narodenie',
      datumUdalosti: { rok: 1926, mesiac: 3, den: 15, presnost: 'den', kalendar: 'gregoriansky' },
      narodenie: { rok: 1926, mesiac: 3, den: 15, presnost: 'den', kalendar: 'gregoriansky' },
      umrtie: { rok: 1990, mesiac: 1, den: 2, presnost: 'den', kalendar: 'gregoriansky' },
      n: 100, skore: 8, zvyraznene: true, datum: '2026-03-15', posun: 0, meno: 'Osoba o',
      popis: { jazyk: 'sk', text: [{ type: 'text', text: 'Popis' }], povod: 'vlastny' },
      obrazok: {
        id: 'img', subor: 'subor-img', sirka: 800, vyska: 600, autor: 'Neznámy kresliar', licencia: { kod: 'CC0', verzia: '1.0' }, zbierka: 'commons',
        idSuboru: 'File:Vymyslena kresba.jpg', alt: { jazyk: 'sk', text: 'Kresba', povod: 'vlastny' },
      },
    });
    assert.deepEqual(plain(u.vyrocia.find((v) => v.id === 'u')?.nazov), { jazyk: 'sk', text: 'Udalosť', povod: 'vlastny' });
    assert.deepEqual(plain(u.citat?.original.dielo), { id: 'zbierka', nazov: 'Vymyslená zbierka', pramen: 'Vymyslené vydanie, s. 1', autori: [{ meno: 'Anonym Starý', rokUmrtia: 1850 }] });
    assert.deepEqual(Object.keys(u.citat ?? {}), ['id', 'autor', 'pramen', 'original', 'preklad']);
    assert.ok(hasOnlyNullPrototypes(u));
  });

  // Nález J2-N2: preklad bez záznamu kontroly, sprostredkujúci preklad s dielom na uvedenie. / Translation output.
  it('outputs translations without the comparison record and with the relay work', () => {
    const relay = { ...preklad('sk', 'Citát', 'la'), preklad: { z: 'la', prekladatel: { meno: 'Prekladateľka' }, druh: 'volny', skratene: true, sprostredkujuci: { jazyk: 'de', dielo: 'nemecky' }, kontrola: { vysledok: 'porovnane', datum: '2026-12-01', s: 'Chránený preklad X, 1990' } } };
    const d = data([dielo(), dielo('nemecky', { nazov: 'Nemecký preklad', zdroje: ['Archív'] }), citat('c', { preklady: [relay] }), prislovie('p')]);
    const sk = vyberDna('2026-12-09', 'sk', d);
    assert.deepEqual(plain(sk.citat?.preklad?.preklad), {
      z: 'la', prekladatel: { meno: 'Prekladateľka' }, druh: 'volny', skratene: true,
      sprostredkujuci: { jazyk: 'de', dielo: { id: 'nemecky', nazov: 'Nemecký preklad', pramen: 'Vymyslené vydanie, s. 1', autori: [{ meno: 'Anonym Starý', rokUmrtia: 1850 }] } },
    });
    const en = vyberDna('2026-12-09', 'en', d);
    assert.deepEqual(plain(en.prislovie?.preklad?.preklad), { z: 'sk', prekladatel: 'redakcia', druh: 'doslovny', skratene: false });
    const json = JSON.stringify([plain(sk), plain(en)]);
    for (const zakazane of ['kontrola', 'Chránený', 'Archív']) assert.ok(!json.includes(zakazane), zakazane);
  });

  it('adds an image only with a licence valid in year R and an alt text in the language', () => {
    const d = data([
      narodeny('a', 1900, 3, 15, { obrazok: 'cc0' }),
      narodeny('b', 1901, 3, 15, { obrazok: 'pd' }),
      narodeny('c', 1902, 3, 15, { obrazok: 'bezalt' }),
      narodeny('e', 1903, 3, 15, { obrazok: 'chyba' }),
      obrazok('cc0'),
      obrazok('pd', { licencia: { kod: 'PD', zaklad: { druh: 'autor-zomrel', rok: 1955 } } }),
      obrazok('bezalt', { alt: [text('cs', 'Kresba')] }),
    ]);
    const obrazky = (datumDna: string): string[] => vyberDna(datumDna, 'sk', d).vyrocia.filter((v) => v.obrazok).map((v) => `${v.id}:${v.obrazok?.id}:${v.obrazok?.alt.text}`).sort();
    assert.deepEqual(obrazky('2026-03-15'), ['a:cc0:Kresba', 'b:pd:Kresba']);
    assert.deepEqual(obrazky('2025-03-15'), ['a:cc0:Kresba']);
  });
});

describe('vyberDna() – meniny a pamätné dni', () => {
  it('uses the Slovak calendar for sk and en and the Czech one for cs', () => {
    const d = data([meniny('sk', 12, 9, ['Vratko', 'Vratislava']), meniny('cs', 12, 9, ['Vratislav'], { kalendar: 'cs' }), meniny('hu', 12, 9, ['Vratko'], { kalendar: 'hu' })]);
    assert.deepEqual(plain(vyberDna('2026-12-09', 'sk', d).meniny), { kalendar: 'sk', mena: ['Vratko', 'Vratislava'] });
    assert.deepEqual(plain(vyberDna('2026-12-09', 'en', d).meniny), { kalendar: 'sk', mena: ['Vratko', 'Vratislava'] });
    assert.deepEqual(plain(vyberDna('2026-12-09', 'cs', d).meniny), { kalendar: 'cs', mena: ['Vratislav'] });
  });

  it('respects validity, reports conflicts and names a holiday on a day without a name', () => {
    const d = data([
      meniny('stare', 1, 2, ['Stary'], { platnost: { do: '2020-12-31' } }),
      meniny('nove', 1, 2, ['Novy'], { platnost: { od: '2021-01-01' } }),
      meniny('s1', 1, 3, ['A']),
      meniny('s2', 1, 3, ['B']),
      meniny('sviatok', 1, 1, [], { sviatok: [text('sk', 'Deň vymysleného sviatku')] }),
      meniny('navrh', 1, 4, ['C'], { stav: 'navrh' }),
    ]);
    assert.deepEqual(vyberDna('2020-01-02', 'sk', d).meniny?.mena, ['Stary']);
    assert.deepEqual(vyberDna('2021-01-02', 'sk', d).meniny?.mena, ['Novy']);
    const konflikt = vyberDna('2026-01-03', 'sk', d);
    assert.equal(konflikt.meniny?.mena.length, 1);
    assert.deepEqual(plain(konflikt.nahlasenia).map((n) => n.kod), ['meniny.konflikt', 'meniny.konflikt']);
    assert.equal(vyberDna('2026-01-01', 'sk', d).meniny?.sviatok?.text, 'Deň vymysleného sviatku');
    assert.equal(vyberDna('2026-01-01', 'en', d).meniny, null);
    assert.equal(vyberDna('2026-01-04', 'sk', d).meniny, null);
  });

  it('lists memorial days of the language country first, then international ones', () => {
    const den = (id: string, krajina: string, vazba: Json): Json => ({ id, typ: 'pamatny-den', stav: 'publikovane', krajina, vazba, nazov: [text('sk', id), text('cs', id)] });
    const d = data([
      den('svet', 'medzinarodny', { typ: 'nty-den', mesiac: 5, poradie: 2, denTyzdna: 7 }),
      den('sk', 'sk', { typ: 'den', mesiac: 5, den: 10, kalendar: 'gregoriansky' }),
      den('cz', 'cz', { typ: 'den', mesiac: 5, den: 10, kalendar: 'gregoriansky' }),
      den('pl', 'pl', { typ: 'den', mesiac: 5, den: 10, kalendar: 'gregoriansky' }),
      den('mesiac', 'sk', { typ: 'mesiac', mesiac: 5 }),
    ]);
    assert.deepEqual(vyberDna('2026-05-10', 'sk', d).pamatneDni.map((p) => p.id).slice(-1), ['svet']);
    assert.deepEqual(vyberDna('2026-05-10', 'sk', d).pamatneDni.map((p) => p.id).sort(), ['mesiac', 'sk', 'svet']);
    assert.deepEqual(vyberDna('2026-05-10', 'cs', d).pamatneDni.map((p) => p.id), ['cz', 'svet']);
    assert.deepEqual(vyberDna('2026-05-10', 'en', d).pamatneDni, []);
    assert.deepEqual(vyberDna('2026-05-11', 'cs', d).pamatneDni, []);
  });

  it('orders memorial days by weight, then the page country, then the tie-breaker', () => {
    const den = (id: string, krajina: string, vaha?: number): Json => ({ id, typ: 'pamatny-den', stav: 'publikovane', krajina, ...(vaha === undefined ? {} : { vaha }), vazba: { typ: 'mesiac', mesiac: 5 }, nazov: [text('sk', id)] });
    const poradie = (...dni: Json[]): string[] => vyberDna('2026-05-10', 'sk', data(dni)).pamatneDni.map((p) => p.id);
    assert.deepEqual(poradie(den('a', 'medzinarodny', 1), den('b', 'sk', 2), den('c', 'medzinarodny', 3), den('d', 'sk'), den('e', 'medzinarodny', 2)), ['c', 'b', 'e', 'd', 'a']);
    // Bez poľa je váha 1. / A missing weight is 1.
    assert.deepEqual(poradie(den('x', 'sk'), den('y', 'sk')), poradie(den('x', 'sk', 1), den('y', 'sk', 1)));
    assert.deepEqual(Object.keys(vyberDna('2026-05-10', 'sk', data([den('a', 'sk', 3)])).pamatneDni[0] ?? {}).sort(), ['id', 'krajina', 'nazov']);
  });
});

describe('vyberDna() – pranostiky', () => {
  const den = (mesiac: number, d: number): Json => ({ typ: 'den', mesiac, den: d, kalendar: 'gregoriansky' });

  it('takes bindings to D (at most six), the page nation first, other nations one each and only translated', () => {
    const zaznamy: Json[] = [dielo()];
    for (let i = 0; i < 8; i += 1) zaznamy.push(pranostika(`sk${i}`, [den(11, 11)]));
    zaznamy.push(pranostika('de1', [den(11, 11)], { original: ludovy('de', 'Martini') }));
    zaznamy.push(pranostika('de2', [den(11, 11)], { original: ludovy('de', 'Martini 2') }));
    zaznamy.push(pranostika('la', [den(11, 11)], { original: ludovy('la', 'Martinus'), preklady: [preklad('cs', 'Martin', 'la')] }));
    const d = data(zaznamy);
    const sk = vyberDna('2026-11-11', 'sk', d);
    assert.equal(sk.pranostiky.length, 6);
    assert.ok(sk.pranostiky.every((p) => p.id.startsWith('sk') && p.druh === 'den' && p.posun === 0 && p.preklad === undefined));
    const iba = data([
      dielo(),
      pranostika('sk0', [den(11, 11)]),
      pranostika('de1', [den(11, 11)], { original: ludovy('de', 'M'), preklady: [preklad('sk', 'M sk', 'de'), preklad('cs', 'M cs', 'de')] }),
      pranostika('de2', [den(11, 11)], { original: ludovy('de', 'M2'), preklady: [preklad('sk', 'M2 sk', 'de')] }),
      pranostika('la', [den(11, 11)], { original: ludovy('la', 'L'), preklady: [preklad('cs', 'L', 'la')] }),
    ]);
    const u = vyberDna('2026-11-11', 'sk', iba);
    assert.equal(u.pranostiky[0]?.id, 'sk0');
    assert.deepEqual(u.pranostiky.map((p) => p.original.jazyk), ['sk', 'de']);
    assert.equal(u.pranostiky[1]?.preklad?.jazyk, 'sk');
    // cs: žiadna česká, cudzie po jednej z národa a len s prekladom do cs (de2 ho nemá). / Czech page.
    assert.deepEqual(vyberDna('2026-11-11', 'cs', iba).pranostiky.map((p) => p.original.jazyk).sort(), ['de', 'la', 'sk']);
  });

  it('adds the nearest past and future daily ones when fewer than three, then periods', () => {
    const d = data([
      dielo(),
      pranostika('dnes', [den(3, 15)]),
      pranostika('minula', [den(3, 12)]),
      pranostika('davno', [den(3, 1)]),
      pranostika('buduca', [den(3, 20)]),
      pranostika('obdobie', [{ typ: 'obdobie', od: { mesiac: 3, den: 10 }, do: { mesiac: 3, den: 20 } }]),
    ]);
    const u = vyberDna('2026-03-15', 'sk', d);
    assert.deepEqual(u.pranostiky.map((p) => `${p.id} ${p.druh} ${p.posun} ${p.datum}`), ['dnes den 0 2026-03-15', 'minula blizka -3 2026-03-12', 'buduca blizka 5 2026-03-20']);
    const malo = data([dielo(), pranostika('mesiac', [{ typ: 'mesiac', mesiac: 3 }]), pranostika('jar', [{ typ: 'rocne-obdobie', obdobie: 'jar' }]), pranostika('obd', [{ typ: 'obdobie', od: { mesiac: 12, den: 1 }, do: { mesiac: 3, den: 31 } }]), pranostika('leto', [{ typ: 'rocne-obdobie', obdobie: 'leto' }])]);
    assert.deepEqual(vyberDna('2026-03-15', 'sk', malo).pranostiky.map((p) => `${p.id} ${p.druh}`), ['obd obdobie', 'mesiac obdobie', 'jar obdobie']);
    assert.deepEqual(vyberDna('2026-12-31', 'sk', malo).pranostiky.map((p) => p.id), ['obd']);
  });

  it('resolves bindings across the year boundary, Julian days, saints and movable feasts', () => {
    const d = data([
      dielo(),
      pranostika('jul', [{ typ: 'den', mesiac: 12, den: 25, kalendar: 'juliansky' }]),
      pranostika('popolec', [{ typ: 'pohyblivy', od: 'velka-noc', posun: -46 }]),
      pranostika('advent', [{ typ: 'pohyblivy', od: 'advent', posun: 70 }]),
      pranostika('svaty-hu', [{ typ: 'svaty', svaty: 's' }], { original: ludovy('hu', 'Márton'), preklady: [preklad('sk', 'Martin', 'hu')] }),
      pranostika('svaty-sk', [{ typ: 'svaty', svaty: 's' }]),
      pranostika('nedela', [{ typ: 'nty-den', mesiac: 5, poradie: -1, denTyzdna: 7 }]),
      pranostika('prestupny', [den(2, 29)]),
      { id: 's', typ: 'svaty', stav: 'publikovane', meno: [text('sk', 'Svätý')], dni: [{ tradicia: 'vseobecna', mesiac: 11, den: 11 }, { tradicia: 'hu', mesiac: 11, den: 12 }] },
    ]);
    const naDen = (datumDna: string): string[] => vyberDna(datumDna, 'sk', d).pranostiky.filter((p) => p.druh === 'den').map((p) => p.id);
    assert.deepEqual(naDen('2026-01-07'), ['jul']);
    assert.deepEqual(naDen('2026-02-18'), ['popolec']);
    assert.deepEqual(naDen('2026-02-08'), ['advent']);
    assert.deepEqual(naDen('2026-11-11'), ['svaty-sk']);
    assert.deepEqual(naDen('2026-11-12'), ['svaty-hu']);
    assert.deepEqual(naDen('2026-05-31'), ['nedela']);
    assert.deepEqual(naDen('2028-02-29'), ['prestupny']);
    assert.deepEqual(naDen('2026-02-28'), []);
    // Najbližšia budúca cez Nový rok. / The nearest future one across New Year.
    const blizke = vyberDna('2026-12-31', 'sk', d).pranostiky.map((p) => `${p.id} ${p.datum}`);
    assert.ok(blizke.includes('jul 2027-01-07'), blizke.join());
  });

  it('needs a free record of the folk text and a translation into the page language', () => {
    const d = data([
      dielo(),
      dielo('mlade', { autori: [{ meno: 'Zberateľ', rokUmrtia: 1960 }] }),
      pranostika('volna', [den(3, 15)]),
      pranostika('chranena', [den(3, 15)], { original: ludovy('sk', 'x', 'mlade') }),
      pranostika('bez-en', [den(3, 15)], { preklady: [] }),
      pranostika('navrh-prekladu', [den(3, 15)], { preklady: [preklad('en', 'Draft')].map((p) => ({ ...p, stav: 'overene' })) }),
    ]);
    assert.deepEqual(vyberDna('2026-03-15', 'sk', d).pranostiky.map((p) => p.id).sort(), ['bez-en', 'navrh-prekladu', 'volna']);
    assert.deepEqual(vyberDna('2032-03-15', 'sk', d).pranostiky.map((p) => p.id).sort(), ['bez-en', 'chranena', 'navrh-prekladu', 'volna']);
    assert.deepEqual(vyberDna('2026-03-15', 'en', d).pranostiky.map((p) => p.id), ['volna']);
  });
});

describe('vyberDna() – rotácia', () => {
  it('picks the longest unseen record and keeps a frozen or pinned day', () => {
    const zaznamy = [dielo(), prislovie('a'), prislovie('b'), prislovie('c')];
    const nikdy = vyberDna('2026-12-09', 'sk', data(zaznamy)).prislovie?.id;
    assert.ok(nikdy !== undefined);
    const rozpis = [
      { druh: 'prislovie', jazyk: 'sk', kluc: '2026-12-01', id: 'a', pripnute: false },
      { druh: 'prislovie', jazyk: 'sk', kluc: '2026-12-05', id: 'b', pripnute: false },
      { druh: 'prislovie', jazyk: 'sk', kluc: '2026-12-07', id: 'c', pripnute: false },
      { druh: 'prislovie', jazyk: 'sk', kluc: '2026-12-20', id: 'a', pripnute: false },
      { druh: 'prislovie', jazyk: 'cs', kluc: '2026-12-01', id: 'b', pripnute: false },
    ];
    assert.equal(vyberDna('2026-12-09', 'sk', data(zaznamy, rozpis)).prislovie?.id, 'a');
    assert.equal(vyberDna('2026-12-09', 'cs', data(zaznamy, rozpis)).prislovie?.id === 'b', false);
    const pripnute = [...rozpis, { druh: 'prislovie', jazyk: 'sk', kluc: '2026-12-09', id: 'c', pripnute: true }];
    assert.equal(vyberDna('2026-12-09', 'sk', data(zaznamy, pripnute)).prislovie?.id, 'c');
  });

  // Nález J-I2: história jedného id sa skladala kvadraticky. / The history of one id was built quadratically.
  it('stays linear in the schedule history of one record', () => {
    const zaznamy = [dielo(), prislovie('a'), prislovie('b')];
    const vstup = (n: number): unknown => ({ zaznamy, rozpis: Array.from({ length: n }, (_, i) => ({ druh: 'prislovie', jazyk: 'sk', kluc: iso(zJdn(jdn(1900, 1, 1) + i)), id: 'a', pripnute: false })) });
    const spusti = (v: unknown): unknown => {
      const result = parseDnes(v, { ucel: 'tlac', bajty: JSON.stringify(v).length });
      assert.ok(result.ok);
      return vyberDna('2200-01-01', 'sk', result.data).prislovie?.id;
    };
    assert.equal(spusti(vstup(2000)), 'b');
    const pomer = pomerRastu(vstup, spusti, 1000);
    assert.ok(pomer < LINEARNE, pomer.toFixed(2));
  });

  // Nález J-N1: pokazený odkaz sa nahlási, otázka na nepublikovaný záznam sa vyradí. / Broken references.
  it('reports broken references and leaves out questions about unpublished records', () => {
    const svaty = { id: 's', typ: 'svaty', stav: 'publikovane', meno: [text('sk', 'Svätý')], dni: [{ tradicia: 'vseobecna', mesiac: 3, den: 15 }] };
    const relay = (dieloId: string): Json => ({ ...preklad('sk', 'Citát', 'la'), preklad: { z: 'la', prekladatel: 'redakcia', druh: 'volny', skratene: false, sprostredkujuci: { jazyk: 'de', dielo: dieloId }, kontrola: { vysledok: 'neporovnane-nedostupne', datum: '2026-12-01' } } });
    const d = data([
      dielo(),
      dielo('navrh-diela', { stav: 'navrh' }),
      svaty,
      narodeny('bez-obrazka', 1900, 3, 15, { obrazok: 'nikde' }),
      narodeny('obrazok-iny-typ', 1901, 3, 15, { obrazok: 'zbierka' }),
      narodeny('v-poriadku', 1902, 3, 15),
      pranostika('bez-diela', [{ typ: 'den', mesiac: 3, den: 15, kalendar: 'gregoriansky' }], { original: ludovy('sk', 'P', 'navrh-diela') }),
      pranostika('bez-svateho', [{ typ: 'svaty', svaty: 'nikto' }]),
      pranostika('so-svatym', [{ typ: 'svaty', svaty: 's' }]),
      citat('relay', { preklady: [relay('chyba')] }),
      // Nepublikovaný text s pokazeným odkazom nevadí. / A draft text with a broken reference does not count.
      prislovie('navrh-textu', { preklady: [text('cs', 'P', { povod: 'volne-dielo', dielo: 'nikde', stav: 'navrh' })] }),
      otazka('q-navrh', { vazba: 'stary' }),
      otazka('q-vyradeny', { vazba: 'vyradeny' }),
      otazka('q-nikde', { vazba: 'nikde' }),
      otazka('q-ok', { vazba: 'v-poriadku' }),
      narodeny('stary', 1900, 1, 1, { stav: 'navrh' }),
      narodeny('vyradeny', 1900, 1, 1, { stav: 'vyradene', dovod: 'Chyba' }),
      otazka('vyradena', { vazba: 'nikde', stav: 'vyradene', dovod: 'Chyba' }),
    ]);
    const u = vyberDna('2026-03-15', 'sk', d);
    assert.deepEqual(
      plain(u.nahlasenia).filter((n) => n.kod === 'odkaz.chyba').map((n) => n.id),
      ['bez-diela', 'bez-obrazka', 'bez-svateho', 'obrazok-iny-typ', 'q-navrh', 'q-nikde', 'q-vyradeny', 'relay'],
    );
    assert.equal(u.otazka?.id, 'q-ok');
    assert.equal(u.vyrocia.find((v) => v.id === 'bez-obrazka')?.obrazok, undefined);
    assert.deepEqual(u.pranostiky.filter((p) => p.druh === 'den').map((p) => p.id), ['so-svatym']);
    // Bez otázky s platnou väzbou ide rotácia, nikdy otázka na nepublikovaný záznam. / Never an unpublished binding.
    const bez = data([narodeny('stary', 1900, 1, 1, { stav: 'navrh' }), otazka('q-navrh', { vazba: 'stary' })]);
    assert.equal(vyberDna('2026-03-15', 'sk', bez).otazka, null);
  });

  // Nález J2-S1: hlásenia pokazených odkazov vznikajú raz pre dáta, nie pre každý deň a jazyk. / Created once.
  it('creates broken-reference notices once and shares them between days and languages', () => {
    const zaznamy: Json[] = [dielo('zbierka', { stav: 'vyradene', dovod: 'Chyba' })];
    for (let i = 0; i < 4000; i += 1) zaznamy.push(prislovie(`p${i}`));
    const d = data(zaznamy);
    const dni = [...vyberOkno('2026-12-09', 15, 'sk', d), ...vyberOkno('2026-12-09', 15, 'cs', d)];
    const prvy = dni[0]?.nahlasenia ?? [];
    assert.equal(prvy.length, 4000);
    assert.ok(prvy.every((n) => n.kod === 'odkaz.chyba'));
    assert.equal(dni[0]?.prislovie, null);
    // Tie isté zmrazené objekty v každom dni a jazyku, len pole je vlastné. / The same objects, a day's own array.
    for (const u of dni.slice(1)) {
      assert.notEqual(u.nahlasenia, prvy);
      assert.ok(u.nahlasenia.length === prvy.length && u.nahlasenia.every((n, i) => n === prvy[i]));
    }
  });

  it('replaces a retired record of a frozen day and reports it', () => {
    const rozpis = [{ druh: 'rada', jazyk: 'sk', kluc: '2026-12-09', id: 'x', pripnute: false }];
    const u = vyberDna('2026-12-09', 'sk', data([rada('x', { stav: 'vyradene', dovod: 'Chyba' }), rada('y')], rozpis));
    assert.equal(u.rada?.id, 'y');
    assert.deepEqual(plain(u.nahlasenia), [{ id: 'x', kod: 'rozpis.neplatny' }]);
  });

  it('prefers a seasonal record unseen for 30 days', () => {
    const zaznamy = [dielo(), prislovie('a'), prislovie('zima', { sezona: [{ typ: 'mesiac', mesiac: 12 }] })];
    const videne = (kluc: string): unknown[] => [{ druh: 'prislovie', jazyk: 'sk', kluc, id: 'zima', pripnute: false }];
    assert.equal(vyberDna('2026-12-09', 'sk', data(zaznamy, videne('2026-11-08'))).prislovie?.id, 'zima');
    assert.equal(vyberDna('2026-12-09', 'sk', data(zaznamy, videne('2026-11-09'))).prislovie?.id, 'a');
    assert.equal(vyberDna('2026-07-09', 'sk', data(zaznamy, videne('2025-12-09'))).prislovie?.id, 'a');
  });

  it('keeps the anecdote for the whole ISO week', () => {
    const zaznamy = [anekdota('a'), anekdota('b'), anekdota('c'), anekdota('d')];
    const tyzden = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'].map((x) => vyberDna(x, 'sk', data(zaznamy)).anekdota);
    assert.ok(tyzden.every((a) => a?.id === tyzden[0]?.id && a?.tyzden === '2026-W50'));
    const rozpis = [{ druh: 'anekdota', jazyk: 'sk', kluc: '2026-W50', id: 'd', pripnute: true }];
    assert.equal(vyberDna('2026-12-13', 'sk', data(zaznamy, rozpis)).anekdota?.id, 'd');
    assert.equal(vyberDna('2026-12-13', 'sk', data([anekdota('a', { sezona: [{ typ: 'den', mesiac: 12, den: 13, kalendar: 'gregoriansky' }] }), anekdota('b')])).anekdota?.id, 'a');
    const volna = anekdota('a', { podla: undefined, texty: [text('sk', obsah('Z voľného diela'), { povod: 'volne-dielo', dielo: 'zbierka' })] });
    assert.equal(vyberDna('2026-12-13', 'sk', data([dielo(), volna])).anekdota?.podla, undefined);
  });

  it('prefers a question bound to a record shown today', () => {
    const zaznamy = [narodeny('o', 1926, 3, 15), otazka('q1'), otazka('q2'), otazka('q3'), otazka('viazana', { vazba: 'o' }), otazka('ina', { vazba: 'nikto' })];
    assert.equal(vyberDna('2026-03-15', 'sk', data(zaznamy)).otazka?.id, 'viazana');
    assert.notEqual(vyberDna('2026-03-16', 'sk', data(zaznamy)).otazka?.id, undefined);
    const en = data([otazka('q', { znenia: [{ jazyk: 'sk', stav: 'publikovane', povod: 'vlastny', metoda: 'clovek', zadanie: 'Z?', odpoved: 'O' }] })]);
    assert.equal(vyberDna('2026-03-15', 'en', en).otazka, null);
  });

  it('needs an explanation in the language for tips and free works for quotes', () => {
    const d = data([dielo(), dielo('mlade', { autori: [{ meno: 'Autor', rokUmrtia: 1990 }] }), rada('sk-len', { vysvetlenie: [text('sk', obsah('Iba po slovensky'))] }), citat('volny'), citat('chraneny', { original: text('la', 'X', { povod: 'volne-dielo', dielo: 'mlade' }) })]);
    assert.equal(vyberDna('2026-12-09', 'en', d).rada, null);
    assert.equal(vyberDna('2026-12-09', 'sk', d).rada?.vysvetlenie.jazyk, 'sk');
    assert.equal(vyberDna('2026-12-09', 'sk', d).citat?.id, 'volny');
    assert.equal(vyberDna('2026-12-09', 'sk', d).citat?.original.dielo?.id, 'zbierka');
    // Sprostredkujúci preklad musí byť voľný. / A relay translation must be free.
    const relay = data([dielo(), dielo('mlade', { autori: [{ meno: 'Autor', rokUmrtia: 1990 }] }), citat('c', { preklady: [{ ...preklad('sk', 'Citát', 'la'), preklad: { z: 'la', prekladatel: 'redakcia', druh: 'volny', skratene: false, sprostredkujuci: { jazyk: 'de', dielo: 'mlade' }, kontrola: { vysledok: 'neporovnane-nedostupne', datum: '2026-12-01' } } }] })]);
    assert.equal(vyberDna('2026-12-09', 'sk', relay).citat, null);
    assert.equal(vyberDna('2026-12-09', 'sk', data([dielo(), citat('c', { preklady: [] })])).citat, null);
  });

  it('shows the original alone when it is in the page language', () => {
    const d = data([dielo(), prislovie('p'), citat('c', { original: text('sk', 'Citát', { povod: 'volne-dielo', dielo: 'zbierka' }), preklady: [] })]);
    const u = vyberDna('2026-12-09', 'sk', d);
    assert.equal(u.prislovie?.original.jazyk, 'sk');
    assert.equal(u.prislovie?.preklad, undefined);
    assert.equal(u.citat?.preklad, undefined);
    assert.equal(vyberDna('2026-12-09', 'en', d).prislovie?.preklad?.text, 'Proverb p');
    assert.equal(vyberDna('2026-12-09', 'en', data([dielo(), dielo('d2', { autori: [], rokVydania: 1980 }), prislovie('p', { original: ludovy('sk', 'P', 'd2') })])).prislovie, null);
  });
});

// Nález J-S2: nezmrazené dni okna tlače nesmú dostať ten istý záznam. / Unfrozen window days must not repeat.
describe('vyberOkno()', () => {
  const zaznamy = (): Json[] => {
    const z: Json[] = [dielo()];
    for (let i = 0; i < 20; i += 1) z.push(prislovie(`p${i}`), rada(`r${i}`), citat(`c${i}`), otazka(`q${i}`));
    for (let i = 0; i < 4; i += 1) z.push(anekdota(`a${i}`));
    return z;
  };

  it('does not repeat unfrozen days while there are enough candidates', () => {
    const d = data(zaznamy());
    for (const jazyk of ['sk', 'cs', 'en'] as const) {
      const okno = vyberOkno('2026-12-09', 15, jazyk, d);
      assert.equal(okno.length, 15);
      assert.ok(Object.isFrozen(okno));
      assert.deepEqual(okno.map((u) => u.datum), Array.from({ length: 15 }, (_, i) => iso(zJdn(jdn(2026, 12, 9) + i))));
      for (const druh of ['prislovie', 'rada', 'citat', 'otazka'] as const) assert.equal(new Set(okno.map((u) => u[druh]?.id)).size, 15, druh);
      // Anekdota: jedna na ISO týždeň, iná v každom z troch týždňov okna. / One anecdote per week, a new one each week.
      const tyzdne = new Map(okno.map((u) => [u.anekdota?.tyzden, u.anekdota?.id]));
      assert.equal(tyzdne.size, 3);
      assert.equal(new Set(tyzdne.values()).size, 3);
      assert.ok(okno.every((u) => jeDenneUdaje(u, u.datum, jazyk)));
      assert.deepEqual(plain(okno[0]), plain(vyberDna('2026-12-09', jazyk, d)));
    }
  });

  it('keeps frozen days and counts them as shown', () => {
    const rozpis = [
      { druh: 'prislovie', jazyk: 'sk', kluc: '2026-12-09', id: 'p7', pripnute: false },
      { druh: 'prislovie', jazyk: 'sk', kluc: '2026-12-10', id: 'p3', pripnute: false },
      { druh: 'prislovie', jazyk: 'sk', kluc: '2026-12-20', id: 'p3', pripnute: true },
    ];
    const okno = vyberOkno('2026-12-09', 15, 'sk', data(zaznamy(), rozpis));
    const ids = okno.map((u) => u.prislovie?.id);
    assert.equal(ids[0], 'p7');
    assert.equal(ids[1], 'p3');
    assert.equal(ids[11], 'p3');
    assert.equal(new Set(ids).size, 14);
  });

  it('repeats only after every candidate was shown', () => {
    const okno = vyberOkno('2026-12-09', 7, 'sk', data([dielo(), prislovie('a'), prislovie('b'), prislovie('c')]));
    const ids = okno.map((u) => u.prislovie?.id);
    assert.equal(new Set(ids.slice(0, 3)).size, 3);
    assert.deepEqual(ids.slice(3), [...ids.slice(0, 3), ids[0]]);
  });

  it('accepts only parseDnes() data, real days, page languages and 1 to 15 days', () => {
    const d = data([]);
    assert.throws(() => vyberOkno('2026-12-09', 15, 'sk', plain(d)), TypeError);
    assert.throws(() => vyberOkno('2026-02-29', 15, 'sk', d), TypeError);
    assert.throws(() => vyberOkno('2026-12-09', 15, 'hu' as never, d), TypeError);
    for (const pocet of [0, 16, 1.5, Number.NaN]) assert.throws(() => vyberOkno('2026-12-09', pocet, 'sk', d), TypeError);
    assert.throws(() => vyberOkno('9999-12-30', 3, 'sk', d), TypeError);
    assert.equal(vyberOkno('9999-12-30', 2, 'sk', d).length, 2);
  });
});
