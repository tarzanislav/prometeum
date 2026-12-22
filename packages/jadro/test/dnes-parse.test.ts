// parseDnes() (ADR-0019, bod 5): každý typ záznamu, každý kód chyby, neznáme kľúče, zlé typy, dĺžky, dátumy,
// jazyky, licencie a stavy; duplicitné id sa vyradia všetky, výsledok nezávisí od poradia. Len vymyslené dáta.
// Validation of daily records: every record type, every issue code, order independence. Made-up data only.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DAILY_ISSUE_CODES, LIMITY_DNES, STROPY_DNES } from '../src/dnes/model.ts';
import type { DnesResult } from '../src/dnes/model.ts';
import { iso, jdn, zJdn } from '../src/dnes/kalendar.ts';
import { jeDnesData, parseDnes } from '../src/dnes/parse.ts';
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
  prekladInfo,
  pranostika,
  prislovie,
  rada,
  text,
  udalost,
} from './support/dnes.ts';
import type { Json } from './support/dnes.ts';
import { hasOnlyNullPrototypes, plain } from './support/plain.ts';

const VYROBENE = new Set<string>();

/** Chyby jedného záznamu ako „cesta kód“. / Issues of a single record. */
function chyby(zaznam: unknown): string[] {
  const result = parseDnes({ zaznamy: [zaznam], rozpis: [] });
  assert.ok(result.ok, JSON.stringify(result));
  assert.equal(result.data.zaznamy.length, 0, 'záznam mal byť vynechaný / expected the record to be skipped');
  for (const issue of result.issues) VYROBENE.add(issue.code);
  return result.issues.map((issue) => `${issue.path} ${issue.code}`);
}

function korenoveChyby(result: DnesResult): string[] {
  assert.equal(result.ok, false);
  for (const issue of result.issues) VYROBENE.add(issue.code);
  return result.issues.map((issue) => `${issue.path} ${issue.code}`);
}

const VSETKY: Json[] = [
  dielo(),
  osoba('o1', { qid: 'Q42', povolania: ['Q36180'], popis: [text('sk', obsah('Popis')), preklad('en', obsah('Description'))], obrazok: 'img1', umrtie: { datum: datum(1950, 1, 2), denVyrocia: { mesiac: 1, den: 2 } }, zdroje: ['Vymyslený zdroj, s. 2'] }),
  udalost('u1', { druh: 'dielo', datum: datum(1700, 2, 18, { kalendar: 'juliansky', neisty: true, alternativa: datum(1700, 2, 19, { kalendar: 'juliansky' }) }), denVyrocia: { mesiac: 3, den: 1 } }),
  { id: 'p1', typ: 'pamatny-den', stav: 'publikovane', krajina: 'medzinarodny', vazba: { typ: 'nty-den', mesiac: 5, poradie: 2, denTyzdna: 7 }, nazov: [text('sk', 'Deň vymyslený')] },
  meniny('m1', 12, 24, [], { sviatok: [text('sk', 'Štedrý deň')], platnost: { od: '2000-01-01', do: '2099-12-31' } }),
  { id: 'n1', typ: 'meno', stav: 'navrh', meno: 'Vymyslena', povod: [text('sk', obsah('Pôvod mena.'))] },
  { id: 's1', typ: 'svaty', stav: 'publikovane', meno: [text('sk', 'Svätý Vymyslený')], dni: [{ tradicia: 'vseobecna', mesiac: 11, den: 11 }, { tradicia: 'hu', mesiac: 11, den: 12 }] },
  pranostika('pr1', [{ typ: 'svaty', svaty: 's1' }, { typ: 'pohyblivy', od: 'velka-noc', posun: -46 }, { typ: 'obdobie', od: { mesiac: 12, den: 20 }, do: { mesiac: 1, den: 6 } }, { typ: 'rocne-obdobie', obdobie: 'zima' }], { paralely: ['pr2'] }),
  pranostika('pr2', [{ typ: 'den', mesiac: 2, den: 29, kalendar: 'juliansky' }, { typ: 'mesiac', mesiac: 2 }]),
  prislovie('pv1', { sezona: [{ typ: 'mesiac', mesiac: 1 }] }),
  rada('r1'),
  anekdota('a1'),
  citat('c1', { autor: { meno: 'Auctor', qid: 'Q1' }, rok: -50 }),
  otazka('q1', { vazba: 'o1' }),
  obrazok('img1', { licencia: { kod: 'CC-BY-SA', verzia: '3.0', port: 'cz' }, nazovDiela: 'Kresba', uvedenie: 'Kresliar, CC BY-SA 3.0', upravene: true }),
  obrazok('img2', { licencia: { kod: 'PD', zaklad: { druh: 'autor-zomrel', rok: 1900 } } }),
  obrazok('img3', { licencia: { kod: 'PDM', zaklad: { druh: 'uradne-dielo' } } }),
  dielo('d2', { autori: [], rokVydania: 1800, prekladatel: { meno: 'Prekladateľ', rokUmrtia: null } }),
  osoba('o2', { politik: true, schvalenie: 'vlastnik' }),
  osoba('o3', { stav: 'vyradene', dovod: 'Duplicita' }),
];

describe('parseDnes() – platné záznamy', () => {
  it('accepts every record type and returns frozen null-prototype data sorted by id', () => {
    const result = parseDnes({ zaznamy: VSETKY, rozpis: [{ druh: 'prislovie', jazyk: 'sk', kluc: '2026-12-09', id: 'pv1', pripnute: true }, { druh: 'anekdota', jazyk: 'en', kluc: '2026-W50', id: 'a1', pripnute: false }] });
    assert.ok(result.ok);
    assert.deepEqual(result.issues, []);
    const ids = result.data.zaznamy.map((z) => z.id);
    assert.deepEqual(ids, [...ids].sort());
    assert.equal(ids.length, VSETKY.length);
    assert.ok(hasOnlyNullPrototypes(result.data));
    assert.ok(Object.isFrozen(result.data) && Object.isFrozen(result.data.zaznamy) && Object.isFrozen(result.data.zaznamy[0]));
    assert.ok(jeDnesData(result.data));
    assert.equal(jeDnesData(plain(result.data)), false);
    assert.equal(jeDnesData(null), false);
    // Výsledok prejde cez JSON nezmenený a znova overený je rovnaký. / Stable through JSON.
    const znova = parseDnes(plain(result.data));
    assert.ok(znova.ok);
    assert.deepEqual(plain(znova.data), plain(result.data));
  });

  it('does not depend on the input order', () => {
    const a = parseDnes({ zaznamy: VSETKY, rozpis: [] });
    const b = parseDnes({ zaznamy: [...VSETKY].reverse(), rozpis: [] });
    assert.ok(a.ok && b.ok);
    assert.deepEqual(plain(a.data), plain(b.data));
  });

  it('normalises texts to NFC and keeps -0 out', () => {
    const d = data([pranostika('x', [{ typ: 'pohyblivy', od: 'advent', posun: -0 }], { original: ludovy('sk', 'é') }), dielo()]);
    const z = d.zaznamy.find((r) => r.id === 'x');
    assert.ok(z?.typ === 'pranostika');
    assert.equal(z.original.text, 'é');
    assert.ok(Object.is((z.vazby[0] as { posun: number }).posun, 0));
  });
});

describe('parseDnes() – koreň', () => {
  it('rejects unreadable roots', () => {
    assert.deepEqual(korenoveChyby(parseDnes(undefined)), [' type.notObject']);
    assert.deepEqual(korenoveChyby(parseDnes([])), [' type.notObject']);
    assert.deepEqual(korenoveChyby(parseDnes({ zaznamy: [] })), ['/rozpis field.missing']);
    assert.deepEqual(korenoveChyby(parseDnes({ zaznamy: {}, rozpis: [], x: 1 })), ['/x field.unknown', '/zaznamy type.notArray']);
    assert.deepEqual(korenoveChyby(parseDnes({ zaznamy: new Array(STROPY_DNES.import.zaznamy + 1).fill(null), rozpis: [] })), ['/zaznamy daily.tooManyRecords']);
    assert.deepEqual(korenoveChyby(parseDnes({ zaznamy: [], rozpis: new Array(STROPY_DNES.import.rozpis + 1).fill(null) })), ['/rozpis schedule.tooManyEntries']);
    assert.deepEqual(korenoveChyby(parseDnes({ zaznamy: new Array(STROPY_DNES.tlac.zaznamy + 1).fill(null), rozpis: [] }, { ucel: 'tlac', bajty: 1 })), ['/zaznamy daily.tooManyRecords']);
    assert.deepEqual(korenoveChyby(parseDnes({ zaznamy: [], rozpis: new Array(STROPY_DNES.tlac.rozpis + 1).fill(null) }, { ucel: 'tlac', bajty: 1 })), ['/rozpis schedule.tooManyEntries']);
    const zly = new Proxy({}, { ownKeys: () => { throw new Error('x'); } });
    assert.deepEqual(korenoveChyby(parseDnes(zly)), [' document.unreadable']);
  });

  // Nález J-S1: čítanie pre tlač má vlastný, vyšší strop – rast dát nevypne „Dnes“ celé. / Printing has its own limit.
  it('reads more records and schedule entries for printing than for an import', () => {
    const zaznamy = [dielo(), ...Array.from({ length: 6000 }, (_, i) => prislovie(`p${i}`))];
    // Posledné zobrazenie každého (druh, jazyk, id) – 3 jazyky × záznamy. / The last showing per kind, language and id.
    const rozpis = Array.from({ length: STROPY_DNES.import.rozpis + 1 }, (_, i) => ({
      druh: 'prislovie', jazyk: (['sk', 'cs', 'en'] as const)[i % 3], kluc: iso(zJdn(jdn(2000, 1, 1) + Math.floor(i / 3))), id: `p${i % 6000}`, pripnute: false,
    }));
    assert.deepEqual(korenoveChyby(parseDnes({ zaznamy, rozpis: [] })), ['/zaznamy daily.tooManyRecords']);
    assert.deepEqual(korenoveChyby(parseDnes({ zaznamy: [], rozpis }, { ucel: 'import' })), ['/rozpis schedule.tooManyEntries']);
    const tlac = parseDnes({ zaznamy, rozpis }, { ucel: 'tlac', bajty: STROPY_DNES.tlac.bajty });
    assert.ok(tlac.ok);
    assert.deepEqual(tlac.issues, []);
    assert.equal(tlac.data.zaznamy.length, 6001);
    assert.equal(tlac.data.rozpis.length, STROPY_DNES.import.rozpis + 1);
  });

  // Nález J2-N1: strop tlače 10 000 záznamov a strop bajtov vstupu; pri tlači sú bajty povinné. / Byte limits.
  it('limits the input bytes per purpose and needs them when printing', () => {
    assert.equal(STROPY_DNES.tlac.zaznamy, 10_000);
    assert.equal(STROPY_DNES.tlac.rozpis, 31_000);
    assert.equal(STROPY_DNES.import.bajty, 8 * 1024 * 1024);
    const prazdne = { zaznamy: [], rozpis: [] };
    assert.ok(parseDnes(prazdne).ok);
    assert.ok(parseDnes(prazdne, { bajty: STROPY_DNES.import.bajty }).ok);
    assert.ok(parseDnes(prazdne, { ucel: 'tlac', bajty: STROPY_DNES.tlac.bajty }).ok);
    assert.deepEqual(korenoveChyby(parseDnes(prazdne, { ucel: 'tlac' })), [' document.tooLarge']);
    assert.deepEqual(korenoveChyby(parseDnes(prazdne, { bajty: STROPY_DNES.import.bajty + 1 })), [' document.tooLarge']);
    assert.deepEqual(korenoveChyby(parseDnes(prazdne, { ucel: 'tlac', bajty: STROPY_DNES.tlac.bajty + 1 })), [' document.tooLarge']);
    for (const bajty of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) assert.deepEqual(korenoveChyby(parseDnes(prazdne, { ucel: 'tlac', bajty })), [' document.tooLarge'], String(bajty));
  });

  it('skips a record whose getters throw', () => {
    const zaznam = Object.defineProperty({ ...osoba('o') }, 'mena', { enumerable: true, get: () => { throw new Error('x'); } });
    assert.deepEqual(chyby(zaznam), ['/zaznamy/0 document.unreadable']);
  });

  it('caps the reported issues', () => {
    const zle = new Array(200).fill(0).map((_, i) => ({ id: `x${i}`, typ: 'osoba', a: 1, b: 2, c: 3, d: 4, e: 5, f: 6, g: 7 }));
    const result = parseDnes({ zaznamy: zle, rozpis: [] });
    assert.ok(result.ok);
    assert.equal(result.issues.length, LIMITY_DNES.chyby + 1);
    assert.equal(result.issues.at(-1)?.code, 'document.tooManyIssues');
    VYROBENE.add('document.tooManyIssues');
  });

  it('ignores a polluted Object.prototype', () => {
    const proto = Object.prototype as Record<string, unknown>;
    proto['politik'] = true;
    proto['schvalenie'] = 'vlastnik';
    try {
      const zaznam = osoba('o');
      delete zaznam['politik'];
      assert.deepEqual(chyby(zaznam), ['/zaznamy/0/politik field.missing']);
    } finally {
      delete proto['politik'];
      delete proto['schvalenie'];
    }
  });
});

describe('parseDnes() – chyby záznamov', () => {
  it('rejects unknown types, keys and bad ids', () => {
    assert.deepEqual(chyby({ id: 'a', typ: 'x' }), ['/zaznamy/0/typ daily.typeUnknown']);
    assert.deepEqual(chyby(null), ['/zaznamy/0 type.notObject']);
    assert.deepEqual(chyby(osoba('ž')), ['/zaznamy/0/id daily.idInvalid']);
    assert.deepEqual(chyby(osoba('a', { html: '<b>' })), ['/zaznamy/0/html field.unknown']);
    assert.deepEqual(chyby(osoba('a', { obrazok: 'a b' })), ['/zaznamy/0/obrazok daily.referenceInvalid']);
    assert.deepEqual(chyby(osoba('a', { qid: 'Q0' })), ['/zaznamy/0/qid daily.qidInvalid']);
    assert.deepEqual(chyby(osoba('a', { povolania: ['P31'] })), ['/zaznamy/0/povolania/0 daily.qidInvalid']);
    assert.deepEqual(chyby(osoba('a', { stav: 'hotovo' })), ['/zaznamy/0/stav option.invalid']);
    assert.deepEqual(chyby(osoba('a', { vaha: 4 })), ['/zaznamy/0/vaha option.invalid']);
    assert.deepEqual(chyby(osoba('a', { kategorie: [] })), ['/zaznamy/0/kategorie items.countInvalid']);
    assert.deepEqual(chyby(osoba('a', { kategorie: ['literatúra'] })), ['/zaznamy/0/kategorie/0 option.invalid']);
    // Uzavretý zoznam (J-N5): preklep ani synonymum neprejde. / A closed list: no typos or synonyms.
    for (const k of ['literature', 'Literatura', 'umenie', 'dejiny', 'toString', '__proto__']) assert.deepEqual(chyby(osoba('a', { kategorie: ['veda', k] })), ['/zaznamy/0/kategorie/1 option.invalid'], k);
    data([osoba('b', { kategorie: ['vytvarne-umenie', 'historia', 'kultura', 'media', 'zdravie'] })]);
  });

  it('drops every record with a duplicate id', () => {
    const result = parseDnes({ zaznamy: [osoba('a'), udalost('a'), osoba('b')], rozpis: [] });
    assert.ok(result.ok);
    assert.deepEqual(result.data.zaznamy.map((z) => z.id), ['b']);
    assert.deepEqual(result.issues.map((i) => `${i.path} ${i.code}`), ['/zaznamy/0/id daily.idDuplicate', '/zaznamy/1/id daily.idDuplicate']);
    VYROBENE.add('daily.idDuplicate');
  });

  it('checks statuses, reasons and politicians', () => {
    assert.deepEqual(chyby(osoba('a', { stav: 'vyradene' })), ['/zaznamy/0/dovod daily.reasonMissing']);
    assert.deepEqual(chyby(osoba('a', { dovod: 'x' })), ['/zaznamy/0/dovod daily.reasonNotAllowed']);
    assert.deepEqual(chyby(osoba('a', { politik: true })), ['/zaznamy/0 daily.politicianNotApproved']);
    assert.deepEqual(chyby(osoba('a', { schvalenie: 'vlastnik' })), ['/zaznamy/0/schvalenie section.fieldNotAllowed']);
    assert.deepEqual(chyby(osoba('a', { politik: true, schvalenie: 'redaktor' })), ['/zaznamy/0/schvalenie option.invalid', '/zaznamy/0 daily.politicianNotApproved']);
    // Nález J-N7: bez schválenia len návrh či vyradený, povolanie politika vynúti príznak. / Politicians.
    assert.deepEqual(chyby(osoba('a', { politik: true, stav: 'overene' })), ['/zaznamy/0 daily.politicianNotApproved']);
    data([osoba('c', { politik: true, stav: 'vyradene', dovod: 'Bez schválenia' }), osoba('d', { politik: true, schvalenie: 'vlastnik', stav: 'overene' })]);
    assert.deepEqual(chyby(osoba('a', { povolania: ['Q36180', 'Q82955'] })), ['/zaznamy/0/politik daily.politicianUndeclared']);
    data([osoba('e', { povolania: ['Q82955'], politik: true, stav: 'navrh' })]);
    // Návrh žijúceho politika ani zosnulý politik schválenie nepotrebujú. / Drafts and deceased politicians pass.
    data([osoba('a', { politik: true, stav: 'navrh' }), osoba('b', { politik: true, umrtie: { datum: datum(1950) } })]);
  });

  it('checks event dates and anniversary days', () => {
    const narodenie = (d: Json, vyrocie?: Json): Json => osoba('a', { narodenie: { datum: d, ...(vyrocie === undefined ? {} : { denVyrocia: vyrocie }) } });
    assert.deepEqual(chyby(narodenie(datum(0), undefined)), ['/zaznamy/0/narodenie/datum/rok date.yearZero']);
    assert.deepEqual(chyby(narodenie(datum(10_000))), ['/zaznamy/0/narodenie/datum/rok date.yearRange']);
    assert.deepEqual(chyby(narodenie(datum(1900, 2, 29), { mesiac: 2, den: 29 })), ['/zaznamy/0/narodenie/datum/den date.invalid']);
    assert.deepEqual(chyby(narodenie(datum(-2, 2, 29, { kalendar: 'juliansky' }), { mesiac: 2, den: 29 })), ['/zaznamy/0/narodenie/datum/den date.invalid']);
    data([narodenie(datum(-1, 2, 29, { kalendar: 'juliansky' }), { mesiac: 2, den: 29 })]);
    assert.deepEqual(chyby(narodenie(datum(1900, 4, 31), { mesiac: 4, den: 30 })), ['/zaznamy/0/narodenie/datum/den date.invalid']);
    assert.deepEqual(chyby(narodenie({ ...datum(1900, 3), den: 1, presnost: 'mesiac' })), ['/zaznamy/0/narodenie/datum date.precisionMismatch']);
    assert.deepEqual(chyby(narodenie({ ...datum(1900), presnost: 'den' })), ['/zaznamy/0/narodenie/datum date.precisionMismatch']);
    assert.deepEqual(chyby(narodenie({ ...datum(1900, 3), presnost: 'storocie' })), ['/zaznamy/0/narodenie/datum date.precisionMismatch']);
    assert.deepEqual(chyby(narodenie(datum(1900, 3, 1))), ['/zaznamy/0/narodenie/denVyrocia date.anniversaryMissing']);
    assert.deepEqual(chyby(narodenie(datum(1900, 3), { mesiac: 3, den: 1 })), ['/zaznamy/0/narodenie/denVyrocia date.anniversaryNotAllowed']);
    assert.deepEqual(chyby(narodenie(datum(1900, 3, 1), { mesiac: 2, den: 30 })), ['/zaznamy/0/narodenie/denVyrocia/den date.invalid']);
    assert.deepEqual(chyby(narodenie(datum(1900, 3, 1, { kalendar: 'arabsky' }), { mesiac: 3, den: 1 })), ['/zaznamy/0/narodenie/datum/kalendar option.invalid']);
    assert.deepEqual(chyby(narodenie(datum(1900, 3, 1, { alternativa: datum(1900, 3, 2, { alternativa: datum(1900, 3, 3) }) }), { mesiac: 3, den: 1 })), ['/zaznamy/0/narodenie/datum/alternativa/alternativa field.unknown']);
    assert.deepEqual(chyby(udalost('a', { datum: datum(1900, 3), denVyrocia: { mesiac: 3, den: 1 } })), ['/zaznamy/0/denVyrocia date.anniversaryNotAllowed']);
    assert.deepEqual(chyby(udalost('a', { datum: datum(0, 3, 1) })), ['/zaznamy/0/datum/rok date.yearZero']);
    assert.deepEqual(chyby(udalost('a', { mesiac: 1 })), ['/zaznamy/0/mesiac field.unknown']);
  });

  it('checks texts: languages, lengths, hidden characters and origins', () => {
    const popis = (texty: unknown): Json => osoba('a', { popis: texty });
    assert.deepEqual(chyby(popis([text('xx', obsah('a'))])), ['/zaznamy/0/popis/0/jazyk daily.textLanguageInvalid']);
    assert.deepEqual(chyby(popis([text('sk', obsah('a')), text('sk', obsah('b'))])), ['/zaznamy/0/popis/1/jazyk daily.textLanguageDuplicate']);
    assert.deepEqual(chyby(popis([text('sk', obsah('a'.repeat(LIMITY_DNES.popis + 1)))])), ['/zaznamy/0/popis/0/text text.tooLong']);
    assert.deepEqual(chyby(popis([text('sk', [{ type: 'link', href: 'https://example.org/', content: obsah('a'.repeat(LIMITY_DNES.popis + 1)) }])])), ['/zaznamy/0/popis/0/text text.tooLong']);
    data([osoba('b', { popis: [text('sk', [{ type: 'link', href: 'https://example.org/', content: obsah('odkaz') }, { type: 'break' }, { type: 'text', text: 'x' }])] })]);
    assert.deepEqual(chyby(popis([text('sk', 'retazec')])), ['/zaznamy/0/popis/0/text type.notArray']);
    // Nález J-N9: len absolútne https, najviac 5 odkazov, adresy sa rátajú do limitu. / Links in daily texts.
    const odkaz = (href: string): Json => ({ type: 'link', href, content: obsah('o') });
    for (const href of ['/kontakt', '#s-uvod', 'mailto:a@example.org', 'http://example.org/']) {
      assert.deepEqual(chyby(popis([text('sk', [odkaz(href)])])), ['/zaznamy/0/popis/0/text/0/href link.schemeNotAllowed'], href);
    }
    assert.deepEqual(chyby(popis([text('sk', new Array(6).fill(odkaz('https://example.org/')))])), ['/zaznamy/0/popis/0/text daily.tooManyLinks']);
    data([osoba('c', { popis: [text('sk', new Array(5).fill(odkaz('https://example.org/')))] })]);
    const dlha = `https://example.org/${'a'.repeat(LIMITY_DNES.popis - 20)}`;
    assert.deepEqual(chyby(popis([text('sk', [odkaz(dlha)])])), ['/zaznamy/0/popis/0/text text.tooLong']);
    data([osoba('d', { popis: [text('sk', [{ type: 'link', href: dlha.slice(0, -1), content: obsah('o') }])] })]);
    assert.deepEqual(chyby(popis([text('sk', obsah('a'), { povod: 'volne-dielo', dielo: 'zbierka' })])), ['/zaznamy/0/popis/0/povod license.notAllowed']);
    assert.deepEqual(chyby(popis([text('sk', obsah('a'), { metoda: 'ai' })])), ['/zaznamy/0/popis/0/metoda option.invalid']);
    assert.deepEqual(chyby(osoba('a', { mena: [{ jazyk: 'sk', text: 'Meno\u200B' }] })), ['/zaznamy/0/mena/0/text text.forbiddenChar']);
    assert.deepEqual(chyby(osoba('a', { mena: [{ jazyk: 'sk', text: 'a\u202Eb' }] })), ['/zaznamy/0/mena/0/text text.forbiddenChar']);
    assert.deepEqual(chyby(osoba('a', { mena: [{ jazyk: 'sk', text: 'x'.repeat(LIMITY_DNES.meno + 1) }] })), ['/zaznamy/0/mena/0/text text.tooLong']);
    assert.deepEqual(chyby(osoba('a', { mena: [{ jazyk: 'sk', text: ' ' }] })), ['/zaznamy/0/mena/0/text text.empty']);
    assert.deepEqual(chyby(osoba('a', { mena: [] })), ['/zaznamy/0/mena items.countInvalid']);
    assert.deepEqual(chyby(pranostika('a', [{ typ: 'mesiac', mesiac: 1 }], { original: text('sk', 'x'.repeat(LIMITY_DNES.pranostika + 1), { povod: 'ludova', dielo: 'z' }) })), ['/zaznamy/0/original/text text.tooLong']);
    assert.deepEqual(chyby(rada('a', { vysvetlenie: [text('sk', obsah('x'.repeat(LIMITY_DNES.rada + 1)))] })), ['/zaznamy/0/vysvetlenie/0/text text.tooLong']);
    assert.deepEqual(chyby(anekdota('a', { texty: [text('sk', obsah('x'.repeat(LIMITY_DNES.anekdota + 1)))] })), ['/zaznamy/0/texty/0/text text.tooLong']);
    data([anekdota('b', { texty: [text('sk', obsah('x'.repeat(LIMITY_DNES.anekdota)))] })]);
  });

  // Nález J-S3 (a): skryté znaky v dlhých textoch (skrytý kanál v textoch z AI a Wikidata). / Hidden characters.
  it('rejects hidden characters in long texts but keeps the soft hyphen and emoji joiners', () => {
    const popis = (hodnota: string): Json => osoba('a', { popis: [text('sk', [{ type: 'text', text: 'a' }, { type: 'link', href: 'https://example.org/', content: obsah(hodnota) }])] });
    const skryte = ['\u200B', '\u2060', '\uFEFF', '\u034F', '\u180E', '\u17B4', '\u115F', '\u1160', '\u3164', '\uFFA0', '\u200C', '\uFFF9', '\u2800', '\u200B'.repeat(64)];
    for (const znak of skryte) {
      assert.deepEqual(chyby(osoba('a', { popis: [text('sk', obsah(`Popis${znak}x`))] })), ['/zaznamy/0/popis/0/text/0/text text.forbiddenChar'], JSON.stringify(znak));
      assert.deepEqual(chyby(popis(`x${znak}`)), ['/zaznamy/0/popis/0/text/1/content/0/text text.forbiddenChar']);
    }
    assert.deepEqual(chyby(rada('r', { vysvetlenie: [text('sk', obsah('Rada\u200B'))] })), ['/zaznamy/0/vysvetlenie/0/text/0/text text.forbiddenChar']);
    assert.deepEqual(chyby(anekdota('n', { texty: [text('sk', obsah('Anekdota\u2060'))] })), ['/zaznamy/0/texty/0/text/0/text text.forbiddenChar']);
    assert.deepEqual(chyby({ id: 'n', typ: 'meno', stav: 'navrh', meno: 'Meno', povod: [text('sk', obsah('Pôvod\uFEFF'))] }), ['/zaznamy/0/povod/0/text/0/text text.forbiddenChar']);
    assert.deepEqual(chyby(otazka('q', { znenia: [{ jazyk: 'sk', stav: 'publikovane', povod: 'vlastny', metoda: 'clovek', zadanie: 'Z?', odpoved: 'O', vysvetlenie: obsah('Preto\u3164') }] })), ['/zaznamy/0/znenia/0/vysvetlenie/0/text text.forbiddenChar']);
    // Mäkký rozdeľovník, ZWJ v emoji a výber variantu po piktograme ostávajú. / Allowed ones.
    data([osoba('b', { popis: [text('sk', obsah('roz\u00ADde\u00ADľov\u00ADník \u{1F469}\u200D\u{1F467} \u2764\uFE0F'))] })]);
  });

  // Nález J-S3 (b): písma sprava doľava až s <bdi>. / Right-to-left scripts only once <bdi> exists.
  it('rejects right-to-left scripts in every text and name', () => {
    const rtl = ['\u05D0', '\u0627', '\u0710', '\u0780', '\u07CA', '\u0800', '\u0840', '\uFB50', '\uFE70', '\u{10C80}', '\u{1E900}', '\u{10D40}', '\u08A0'];
    for (const znak of rtl) {
      assert.deepEqual(chyby(osoba('a', { mena: [{ jazyk: 'sk', text: `Meno ${znak}` }] })), ['/zaznamy/0/mena/0/text daily.scriptNotAllowed'], JSON.stringify(znak));
      assert.deepEqual(chyby(osoba('a', { popis: [text('sk', obsah(`Popis ${znak}`))] })), ['/zaznamy/0/popis/0/text/0/text daily.scriptNotAllowed']);
    }
    assert.deepEqual(chyby(pranostika('a', [{ typ: 'mesiac', mesiac: 1 }], { original: ludovy('la', '\u05E9\u05DC\u05D5\u05DD') })), ['/zaznamy/0/original/text daily.scriptNotAllowed']);
    assert.deepEqual(chyby(udalost('a', { nazov: [text('sk', 'Udalosť \u0645')] })), ['/zaznamy/0/nazov/0/text daily.scriptNotAllowed']);
    assert.deepEqual(chyby(obrazok('i', { autor: '\u05D3\u05D5\u05D3' })), ['/zaznamy/0/autor daily.scriptNotAllowed']);
    assert.deepEqual(chyby(osoba('a', { popis: [text('sk', [{ type: 'link', href: 'https://example.org/', content: obsah('\u0627') }])] })), ['/zaznamy/0/popis/0/text/0/content/0/text daily.scriptNotAllowed']);
    // Latinka, cyrilika, gréčtina a emoji prejdú. / Left-to-right scripts pass.
    data([osoba('b', { mena: [{ jazyk: 'uk', text: 'Тарас' }, { jazyk: 'sk', text: 'Žofia Ωmega' }] })]);
  });

  it('allows folk and free texts only where the ADR does, with their work and translation data', () => {
    assert.deepEqual(chyby(pranostika('a', [{ typ: 'mesiac', mesiac: 1 }], { original: text('sk', 'x') })), ['/zaznamy/0/original/povod license.notAllowed']);
    assert.deepEqual(chyby(citat('a', { original: text('la', 'x', { povod: 'preklad', preklad: prekladInfo('sk') }) })), ['/zaznamy/0/original/povod license.notAllowed']);
    assert.deepEqual(chyby(anekdota('a', { texty: [text('sk', obsah('x'), { povod: 'ludova', dielo: 'z' })] })), ['/zaznamy/0/texty/0/povod license.notAllowed']);
    assert.deepEqual(chyby(prislovie('a', { original: text('sk', 'x', { povod: 'ludova' }) })), ['/zaznamy/0/original/dielo license.workMissing']);
    // Nález J-N3: prerozprávaná anekdota bez údaja „Podľa:“ neprejde. / A retold anecdote needs its source.
    assert.deepEqual(chyby(anekdota('a', { podla: undefined })), ['/zaznamy/0/podla license.sourceMissing']);
    assert.deepEqual(chyby(anekdota('a', { podla: undefined, texty: [text('sk', obsah('Z diela'), { povod: 'volne-dielo', dielo: 'z' }), preklad('cs', obsah('Preklad'))] })), ['/zaznamy/0/podla license.sourceMissing']);
    data([dielo(), anekdota('b', { podla: undefined, texty: [text('sk', obsah('Z diela'), { povod: 'volne-dielo', dielo: 'zbierka' })] })]);
    assert.deepEqual(chyby(prislovie('a', { original: text('sk', 'x', { povod: 'ludova', dielo: 'z', preklad: prekladInfo('cs') }) })), ['/zaznamy/0/original/preklad translation.infoNotAllowed']);
    assert.deepEqual(chyby(prislovie('a', { preklady: [text('cs', 'x', { povod: 'preklad' })] })), ['/zaznamy/0/preklady/0/preklad translation.infoMissing']);
    assert.deepEqual(chyby(prislovie('a', { preklady: [text('cs', 'x', { povod: 'preklad', preklad: prekladInfo('cs') })] })), ['/zaznamy/0/preklady/0/preklad/z translation.sameLanguage']);
    // Nález J-N6: preklad z jazyka originálu, sprostredkujúci jazyk iný ako oba. / Source and relay languages.
    assert.deepEqual(chyby(citat('a', { preklady: [preklad('sk', 'x', 'de')] })), ['/zaznamy/0/preklady/0/preklad/z translation.languageMismatch']);
    assert.deepEqual(chyby(pranostika('a', [{ typ: 'mesiac', mesiac: 1 }], { original: ludovy('de', 'x'), preklady: [preklad('sk', 'x', 'la')] })), ['/zaznamy/0/preklady/0/preklad/z translation.languageMismatch']);
    const relay = (jazyk: string): Json => prislovie('a', { preklady: [text('cs', 'x', { povod: 'preklad', preklad: prekladInfo('sk', { sprostredkujuci: { jazyk, dielo: 'zbierka' } }) })] });
    assert.deepEqual(chyby(relay('sk')), ['/zaznamy/0/preklady/0/preklad/sprostredkujuci/jazyk translation.languageMismatch']);
    assert.deepEqual(chyby(relay('cs')), ['/zaznamy/0/preklady/0/preklad/sprostredkujuci/jazyk translation.languageMismatch']);
    assert.deepEqual(chyby(rada('r', { vysvetlenie: [text('sk', obsah('x')), text('en', obsah('x'), { povod: 'preklad', preklad: prekladInfo('sk', { sprostredkujuci: { jazyk: 'en', dielo: 'zbierka' } }) })] })), ['/zaznamy/0/vysvetlenie/1/preklad/sprostredkujuci/jazyk translation.languageMismatch']);
    data([dielo(), relay('de')]);
    assert.deepEqual(chyby(prislovie('a', { preklady: [text('cs', 'x', { povod: 'preklad', preklad: prekladInfo('sk'), dielo: 'z' })] })), ['/zaznamy/0/preklady/0/dielo section.fieldNotAllowed']);
    const kontrola = (k: Json): Json => prislovie('a', { preklady: [text('cs', 'x', { povod: 'preklad', preklad: prekladInfo('sk', { kontrola: k }) })] });
    assert.deepEqual(chyby(kontrola({ vysledok: 'porovnane', datum: '2026-12-01' })), ['/zaznamy/0/preklady/0/preklad/kontrola/s translation.comparisonMissing']);
    assert.deepEqual(chyby(kontrola({ vysledok: 'bez-chraneneho', datum: '2026-12-01', s: 'x' })), ['/zaznamy/0/preklady/0/preklad/kontrola/s section.fieldNotAllowed']);
    assert.deepEqual(chyby(kontrola({ vysledok: 'bez-chraneneho', datum: '2026-02-30' })), ['/zaznamy/0/preklady/0/preklad/kontrola/datum date.invalid']);
    data([dielo(), kontrola({ vysledok: 'porovnane', datum: '2026-12-01', s: 'Vymyslený preklad (1990)' })]);
    const p = (zmena: Json): Json => prislovie('a', { preklady: [text('cs', 'x', { povod: 'preklad', preklad: prekladInfo('sk', zmena) })] });
    data([dielo(), p({ prekladatel: { meno: 'Prekladateľka' }, druh: 'volny', sprostredkujuci: { jazyk: 'de', dielo: 'zbierka' }, skratene: true })]);
    assert.deepEqual(chyby(p({ prekladatel: 'ai' })), ['/zaznamy/0/preklady/0/preklad/prekladatel type.notObject']);
  });

  it('checks bindings', () => {
    const v = (vazba: unknown): Json => pranostika('a', [vazba as Json]);
    assert.deepEqual(chyby(v({ typ: 'x' })), ['/zaznamy/0/vazby/0/typ binding.invalid']);
    assert.deepEqual(chyby(v({ typ: 'pohyblivy', od: 'velka-noc', posun: 71 })), ['/zaznamy/0/vazby/0/posun binding.offsetRange']);
    assert.deepEqual(chyby(v({ typ: 'pohyblivy', od: 'velka-noc', posun: 1.5 })), ['/zaznamy/0/vazby/0/posun number.invalid']);
    assert.deepEqual(chyby(v({ typ: 'pohyblivy', od: 'turice', posun: 1 })), ['/zaznamy/0/vazby/0/od option.invalid']);
    assert.deepEqual(chyby(v({ typ: 'nty-den', mesiac: 5, poradie: 6, denTyzdna: 7 })), ['/zaznamy/0/vazby/0/poradie binding.invalid']);
    assert.deepEqual(chyby(v({ typ: 'nty-den', mesiac: 5, poradie: 0, denTyzdna: 8 })), ['/zaznamy/0/vazby/0/poradie binding.invalid', '/zaznamy/0/vazby/0/denTyzdna binding.invalid']);
    assert.deepEqual(chyby(v({ typ: 'den', mesiac: 2, den: 30, kalendar: 'gregoriansky' })), ['/zaznamy/0/vazby/0/den date.invalid']);
    assert.deepEqual(chyby(v({ typ: 'den', mesiac: 2, den: 3 })), ['/zaznamy/0/vazby/0/kalendar field.missing']);
    assert.deepEqual(chyby(v({ typ: 'mesiac', mesiac: 13 })), ['/zaznamy/0/vazby/0/mesiac date.invalid']);
    assert.deepEqual(chyby(v({ typ: 'obdobie', od: { mesiac: 1, den: 32 }, do: { mesiac: 2 } })), ['/zaznamy/0/vazby/0/od/den date.invalid', '/zaznamy/0/vazby/0/do/den field.missing']);
    assert.deepEqual(chyby(v({ typ: 'rocne-obdobie', obdobie: 'monzun' })), ['/zaznamy/0/vazby/0/obdobie option.invalid']);
    assert.deepEqual(chyby(v({ typ: 'svaty', svaty: 'a', mesiac: 1 })), ['/zaznamy/0/vazby/0/mesiac field.unknown']);
    assert.deepEqual(chyby(v('den')), ['/zaznamy/0/vazby/0 type.notObject']);
    assert.deepEqual(chyby(pranostika('a', [])), ['/zaznamy/0/vazby items.countInvalid']);
    assert.deepEqual(chyby(pranostika('a', new Array(5).fill({ typ: 'mesiac', mesiac: 1 }))), ['/zaznamy/0/vazby items.countInvalid']);
  });

  it('checks name days, memorial days and saints', () => {
    assert.deepEqual(chyby(meniny('a', 1, 2, [])), ['/zaznamy/0/mena daily.nameDayEmpty']);
    assert.deepEqual(chyby(meniny('a', 2, 30, ['X'])), ['/zaznamy/0/den date.invalid']);
    assert.deepEqual(chyby(meniny('a', 1, 2, ['X'], { kalendar: 'de' })), ['/zaznamy/0/kalendar option.invalid']);
    assert.deepEqual(chyby(meniny('a', 1, 2, ['X'], { platnost: { od: '2020-01-01', do: '2019-01-01' } })), ['/zaznamy/0/platnost daily.validityInvalid']);
    assert.deepEqual(chyby(meniny('a', 1, 2, ['X'], { zdroj: undefined })), ['/zaznamy/0/zdroj field.missing']);
    assert.deepEqual(chyby(meniny('a', 1, 2, new Array(11).fill('X'))), ['/zaznamy/0/mena items.countInvalid']);
    assert.deepEqual(chyby({ id: 'p', typ: 'pamatny-den', stav: 'publikovane', krajina: 'cs', vazba: { typ: 'mesiac', mesiac: 1 }, nazov: [text('sk', 'X')] }), ['/zaznamy/0/krajina option.invalid']);
    const den = (vaha: unknown): Json => ({ id: 'p', typ: 'pamatny-den', stav: 'publikovane', krajina: 'sk', vaha, vazba: { typ: 'mesiac', mesiac: 1 }, nazov: [text('sk', 'X')] });
    for (const vaha of [1, 2, 3]) data([den(vaha)]);
    for (const vaha of [0, 4, 1.5, '3', null]) assert.deepEqual(chyby(den(vaha)), ['/zaznamy/0/vaha option.invalid'], String(vaha));
    const svaty = (dni: unknown): Json => ({ id: 's', typ: 'svaty', stav: 'publikovane', meno: [text('sk', 'S')], dni });
    assert.deepEqual(chyby(svaty([{ tradicia: 'sk', mesiac: 1, den: 1 }, { tradicia: 'sk', mesiac: 1, den: 2 }])), ['/zaznamy/0/dni/1/tradicia daily.textLanguageDuplicate']);
    assert.deepEqual(chyby(svaty([{ tradicia: 'xx', mesiac: 4, den: 31 }])), ['/zaznamy/0/dni/0/den date.invalid', '/zaznamy/0/dni/0/tradicia daily.textLanguageInvalid']);
  });

  it('checks images and their licences', () => {
    const l = (licencia: Json, zmena: Json = {}): Json => obrazok('i', { licencia, ...zmena });
    assert.deepEqual(chyby(l({ kod: 'CC-BY-NC', verzia: '4.0' })), ['/zaznamy/0/licencia/kod license.notAllowed']);
    assert.deepEqual(chyby(l({ kod: 'GFDL' })), ['/zaznamy/0/licencia/kod license.notAllowed']);
    assert.deepEqual(chyby(l({ kod: 'CC0' })), ['/zaznamy/0/licencia license.versionInvalid']);
    assert.deepEqual(chyby(l({ kod: 'CC-BY', verzia: '1.0' })), ['/zaznamy/0/licencia license.versionInvalid']);
    assert.deepEqual(chyby(l({ kod: 'CC-BY', verzia: '4.0', port: 'cz' })), ['/zaznamy/0/licencia license.versionInvalid']);
    // Port mimo tabuľky jadra: popis by nemal kam odkázať. / A port outside the core table has no deed to link.
    assert.deepEqual(chyby(l({ kod: 'CC-BY', verzia: '3.0', port: 'xx' }, { nazovDiela: 'X' })), ['/zaznamy/0/licencia license.versionInvalid']);
    assert.deepEqual(chyby(l({ kod: 'CC-BY', verzia: '3.5' })), ['/zaznamy/0/licencia/verzia license.versionInvalid']);
    assert.deepEqual(chyby(l({ kod: 'CC-BY', verzia: '3.0', port: 'SVK' }, { nazovDiela: 'X' })), ['/zaznamy/0/licencia/port license.versionInvalid']);
    assert.deepEqual(chyby(l({ kod: 'CC-BY-SA', verzia: '2.5' })), ['/zaznamy/0/nazovDiela license.titleMissing']);
    data([l({ kod: 'CC-BY', verzia: '4.0' })]);
    assert.deepEqual(chyby(l({ kod: 'PD' })), ['/zaznamy/0/licencia/zaklad license.basisMissing']);
    assert.deepEqual(chyby(l({ kod: 'PD', verzia: '1.0', zaklad: { druh: 'uradne-dielo' } })), ['/zaznamy/0/licencia license.versionInvalid']);
    assert.deepEqual(chyby(l({ kod: 'PDM', zaklad: { druh: 'autor-zomrel' } })), ['/zaznamy/0/licencia/zaklad/rok license.basisMissing']);
    assert.deepEqual(chyby(l({ kod: 'PDM', zaklad: { druh: 'uradne-dielo', rok: 1900 } })), ['/zaznamy/0/licencia/zaklad/rok section.fieldNotAllowed']);
    assert.deepEqual(chyby(l({ kod: 'PD', zaklad: { druh: 'PD-US' } })), ['/zaznamy/0/licencia/zaklad/druh option.invalid']);
    assert.deepEqual(chyby(l({ kod: 'CC0', verzia: '1.0', zaklad: { druh: 'uradne-dielo' } })), ['/zaznamy/0/licencia/zaklad license.basisNotAllowed']);
    assert.deepEqual(chyby(obrazok('i', { sha1: 'ABC' })), ['/zaznamy/0/sha1 daily.hashInvalid']);
    assert.deepEqual(chyby(obrazok('i', { sirka: 0, vyska: 20_000 })), ['/zaznamy/0/sirka image.sizeInvalid', '/zaznamy/0/vyska image.sizeInvalid']);
    assert.deepEqual(chyby(obrazok('i', { subor: '../x' })), ['/zaznamy/0/subor image.fileInvalid']);
    assert.deepEqual(chyby(obrazok('i', { zbierka: 'flickr' })), ['/zaznamy/0/zbierka option.invalid']);
    // Nález J-N4: id súboru len „File:…“ s rastrovou príponou. / File ids: "File:…" with a raster extension.
    for (const zly of ['https://example.org/x.jpg', 'File:a/../../b?x=1#y', 'File:Kresba.svg', 'File:.jpg', 'Kresba.jpg', 'File:a[b].png', 'File:a|b.png', `File:${'a'.repeat(231)}.png`]) {
      assert.deepEqual(chyby(obrazok('i', { idSuboru: zly })), ['/zaznamy/0/idSuboru image.fileInvalid'], zly);
    }
    data(['File:Kresba.JPG', 'File:Mapa 1850 (výrez).jpeg', 'File:Portrét.png', 'File:Obraz.webp', 'File:Sken.TIF', 'File:Sken.tiff'].map((id, i) => obrazok(`i${i}`, { idSuboru: id })));
    assert.deepEqual(chyby(obrazok('i', { alt: [] })), ['/zaznamy/0/alt items.countInvalid']);
    assert.deepEqual(chyby(obrazok('i', { alt: [text('sk', '')] })), ['/zaznamy/0/alt/0/text image.altMissing']);
    assert.deepEqual(chyby(obrazok('i', { autor: undefined })), ['/zaznamy/0/autor field.missing']);
  });

  it('checks works, quotes and questions', () => {
    assert.deepEqual(chyby(dielo('d', { autori: [{ meno: 'A', rokUmrtia: 0 }] })), ['/zaznamy/0/autori/0/rokUmrtia date.yearZero']);
    assert.deepEqual(chyby(dielo('d', { autori: [{ meno: 'A' }] })), ['/zaznamy/0/autori/0/rokUmrtia field.missing']);
    assert.deepEqual(chyby(dielo('d', { autori: new Array(11).fill({ meno: 'A', rokUmrtia: 1 }) })), ['/zaznamy/0/autori items.countInvalid']);
    assert.deepEqual(chyby(citat('c', { pramen: undefined })), ['/zaznamy/0/pramen field.missing']);
    assert.deepEqual(chyby(citat('c', { autor: { meno: 'A', qid: 'x' } })), ['/zaznamy/0/autor/qid daily.qidInvalid']);
    const znenie = { jazyk: 'sk', stav: 'publikovane', povod: 'vlastny', metoda: 'clovek', zadanie: 'Z?', odpoved: 'O' };
    data([otazka('q', { znenia: [{ ...znenie, vysvetlenie: obsah('Preto.') }] })]);
    assert.deepEqual(chyby(otazka('q', { znenia: [{ ...znenie, nespravne: ['a'] }] })), ['/zaznamy/0/znenia/0/nespravne items.countInvalid']);
    assert.deepEqual(chyby(otazka('q', { znenia: [{ ...znenie, povod: 'ludova' }] })), ['/zaznamy/0/znenia/0/povod option.invalid']);
    assert.deepEqual(chyby(otazka('q', { znenia: [znenie, znenie] })), ['/zaznamy/0/znenia/1/jazyk daily.textLanguageDuplicate']);
    // Zhodné možnosti (aj až po zlúčení bielych znakov) by na stránke vyzerali rovnako. / Options must differ as displayed.
    const moznosti = (odpoved: string, nespravne: string[]): string[] => chyby(otazka('q', { znenia: [{ ...znenie, odpoved, nespravne }] }));
    assert.deepEqual(moznosti('áno', ['nie', 'áno']), ['/zaznamy/0/znenia/0/nespravne/1 option.duplicate']);
    assert.deepEqual(moznosti('áno', ['nie', 'možno', 'nie']), ['/zaznamy/0/znenia/0/nespravne/2 option.duplicate']);
    assert.deepEqual(moznosti('1 000', ['1\u00A0000', '2 000']), ['/zaznamy/0/znenia/0/nespravne/0 option.duplicate']);
    data([otazka('q', { znenia: [{ ...znenie, odpoved: 'áno', nespravne: ['Áno, ale', 'nie', 'možno'] }] })]);
    assert.deepEqual(chyby(rada('r', { tvary: { spravne: [], nespravne: [] } })), ['/zaznamy/0/tvary/spravne items.countInvalid']);
  });
});

describe('parseDnes() – rozpis', () => {
  const polozka = (zmena: Json = {}): Json => ({ druh: 'prislovie', jazyk: 'sk', kluc: '2026-12-09', id: 'p', pripnute: false, ...zmena });
  const rozpis = (polozky: unknown[]): string[] => {
    const result = parseDnes({ zaznamy: [], rozpis: polozky });
    assert.ok(result.ok);
    for (const issue of result.issues) VYROBENE.add(issue.code);
    return result.issues.map((issue) => `${issue.path} ${issue.code}`);
  };

  it('checks keys, kinds and languages', () => {
    assert.deepEqual(rozpis([polozka(), polozka({ druh: 'anekdota', kluc: '2026-W50' })]), []);
    assert.deepEqual(rozpis([polozka({ kluc: '2026-W50' })]), ['/rozpis/0/kluc schedule.keyInvalid']);
    assert.deepEqual(rozpis([polozka({ druh: 'anekdota' })]), ['/rozpis/0/kluc schedule.keyInvalid']);
    assert.deepEqual(rozpis([polozka({ druh: 'anekdota', kluc: '2025-W53' })]), ['/rozpis/0/kluc schedule.keyInvalid']);
    assert.deepEqual(rozpis([polozka({ kluc: 20261209 })]), ['/rozpis/0/kluc schedule.keyInvalid']);
    assert.deepEqual(rozpis([polozka({ jazyk: 'hu' })]), ['/rozpis/0/jazyk option.invalid']);
    assert.deepEqual(rozpis([polozka({ druh: 'vyrocie' })]), ['/rozpis/0/druh option.invalid']);
    assert.deepEqual(rozpis([polozka({ id: 'a b', x: 1 })]), ['/rozpis/0/x field.unknown', '/rozpis/0/id daily.referenceInvalid']);
  });

  it('drops every entry sharing a kind, language and key', () => {
    const result = parseDnes({ zaznamy: [], rozpis: [polozka(), polozka({ id: 'q' }), polozka({ jazyk: 'cs' })] });
    assert.ok(result.ok);
    assert.deepEqual(result.data.rozpis.map((p) => p.jazyk), ['cs']);
    assert.deepEqual(result.issues.map((i) => `${i.path} ${i.code}`), ['/rozpis/0 schedule.duplicate', '/rozpis/1 schedule.duplicate']);
    VYROBENE.add('schedule.duplicate');
  });
});

describe('parseDnes() – pokrytie kódov', () => {
  it('produces every daily issue code somewhere in this file', () => {
    assert.deepEqual(DAILY_ISSUE_CODES.filter((code) => !VYROBENE.has(code)), []);
  });
});
