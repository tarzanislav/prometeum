// parseDnes() – overenie nedôveryhodných záznamov „Dnes“ (ADR-0019, bod 5) pri každom zápise aj čítaní pre tlač:
// „parse, don't trust“ ako ADR-0011/0015 a tie isté sloty (texty, vnútorný text, zoznamy). Neplatný záznam sa
// vynechá a nahlási, ostatné prejdú. Výsledok je hlboko zmrazený, bez prototypov, záznamy zoradené podľa id –
// nezávisle od poradia vstupu. Nikdy nevyhodí výnimku.
// Validates untrusted daily records; invalid ones are skipped and reported. Output is frozen and sorted by id.
import { parseContent } from '../blocks/inline.ts';
import { LIMITS, record } from '../blocks/model.ts';
import type { InlineContent } from '../blocks/model.ts';
import { HIDDEN_IN_LONG_TEXT } from '../blocks/unicode.ts';
import { StopValidation, asArray, element, field, isIdentifier } from '../blocks/validator.ts';
import { isLanguage } from '../languages.ts';
import { Checker, readContext } from '../stranky/checker.ts';
import type { CheckedContext } from '../stranky/checker.ts';
import type { PageIssueCode } from '../stranky/model.ts';
import { Fields, bool, compact, list, oneOf, plainText } from '../stranky/slots.ts';
import type { Slot } from '../stranky/slots.ts';
import { citajDen, dniMesiaca, pondelokTyzdna } from './kalendar.ts';
import { udajLicencie } from './licencie.ts';
import {
  DRUHY_PREKLADU,
  DRUHY_ROTACIE,
  JAZYKY_TEXTOV,
  KALENDARE,
  KALENDARE_MENIN,
  KATEGORIE,
  KONTROLY_PREKLADU,
  KRAJINY,
  LICENCIE_OBRAZKOV,
  LIMITY_DNES,
  METODY,
  POLITICKE_POVOLANIA,
  POHYBLIVE_ZAKLADY,
  POVODY,
  PRESNOSTI,
  ROCNE_OBDOBIA,
  STAVY,
  STROPY_DNES,
  TYPY_ZAZNAMOV,
  VAZBY,
  VERZIE_LICENCII,
  VZTAHY_K_SLOVENSKU,
  ZAKLADY_VOLNEHO_DIELA,
  ZBIERKY,
} from './model.ts';
import type {
  AutorDiela,
  DailyIssueCode,
  DatumUdalosti,
  DenSvateho,
  DnesData,
  DnesIssue,
  DnesResult,
  JazykTextu,
  LicenciaObrazkaInfo,
  MesiacDen,
  MenoOsoby,
  Platnost,
  PolozkaRozpisu,
  Povod,
  PrekladInfo,
  TextZaznamu,
  UcelDnes,
  UdalostOsoby,
  Vazba,
  Zaznam,
  ZnenieOtazky,
} from './model.ts';

// Vyberať sa smú len dáta z parseDnes() (obrana do hĺbky ako WeakSet dokumentov, ADR-0011).
// Only data created by parseDnes() may be used for selection.
const PARSED = new WeakSet<DnesData>();

/** Vznikli dáta v parseDnes()? / Were the data created by parseDnes()? */
export function jeDnesData(value: unknown): value is DnesData {
  return typeof value === 'object' && value !== null && PARSED.has(value as DnesData);
}

const KONTEXT = readContext({ languages: ['sk'], defaultLanguage: 'sk', categories: 0 }, false) as CheckedContext;

/** Chyba „Dnes“ do zoznamu kontrolóra (započíta sa ako každá iná). / Records a daily issue in the checker. */
function chyba(c: Checker, path: string, code: DnesIssue['code']): undefined {
  (c.issues as DnesIssue[]).push(record({ path, code }));
  return undefined;
}

/** Slot s vlastnou podmienkou a kódom. / A slot with a custom test and code. */
function test<T>(code: DnesIssue['code'], ok: (value: unknown) => value is T): Slot<T> {
  return (c, value, path) => (ok(value) ? value : chyba(c, path, code));
}

/** Celé číslo v rozsahu s kódom „Dnes“. / A safe integer within a range. */
function cislo(min: number, max: number, code: DnesIssue['code']): Slot<number> {
  return test(code, (value): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max);
}

// Písma sprava doľava (ADR-0019, N7): kým renderer nemá <bdi>, ich znaky sa odmietnu v každom texte a mene. Rozsahy
// s predvoleným smerom R a AL podľa DerivedBidiClass – aj nepriradené body, ktoré prehliadač vykreslí sprava doľava:
// hebrejčina, arabčina, sýrčina, thaana, N'Ko, samaritánčina, mandejčina (U+0590–U+08FF), prezentačné tvary
// (U+FB1D–U+FDFF, U+FE70–U+FEFF), staré písma (U+10800–U+10FFF) a mende, adlam, arabské matematické (U+1E800–U+1EFFF).
// Znaky obrátenia smeru (RLM, RLO…) odmietne už FORBIDDEN_TEXT. Jedna trieda znakov – lineárny čas.
// Right-to-left scripts are rejected until the renderer isolates them with <bdi>.
const SPRAVA_DOLAVA = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;

/** Krátky text ADR-0011 bez skrytých znakov a bez písma sprava doľava. / A short text without right-to-left scripts. */
function riadok(max: number, empty?: PageIssueCode): Slot<string> {
  const read = plainText(max, empty);
  return (c, value, path) => {
    const hodnota = read(c, value, path);
    return hodnota !== undefined && SPRAVA_DOLAVA.test(hodnota) ? chyba(c, path, 'daily.scriptNotAllowed') : hodnota;
  };
}

const QID = /^Q[1-9][0-9]{0,11}$/;
const SHA1 = /^[0-9a-f]{40}$/;
const PORT = /^[a-z]{2}$/;
const id = test('daily.idInvalid', isIdentifier);
const odkaz = test('daily.referenceInvalid', isIdentifier);
const qid = test('daily.qidInvalid', (value): value is string => typeof value === 'string' && QID.test(value));
const sha1 = test('daily.hashInvalid', (value): value is string => typeof value === 'string' && SHA1.test(value));
const jazykTextu = test('daily.textLanguageInvalid', (value): value is JazykTextu => typeof value === 'string' && (JAZYKY_TEXTOV as readonly string[]).includes(value));
const datumDna = test('date.invalid', (value): value is string => citajDen(value) !== undefined);
const mesiac = cislo(1, 12, 'date.invalid');
const stav = oneOf(STAVY);
const metoda = oneOf(METODY);
const meno = riadok(LIMITY_DNES.meno);
const nazov = riadok(LIMITY_DNES.nazov);
const zdroj = riadok(LIMITY_DNES.zdroj);

/**
 * Vnútorný text ADR-0011 s limitom znakov úsekov aj adries; navyše (N7) bez skrytých znakov okrem mäkkého
 * rozdeľovníka a ZWJ v emoji a bez písma sprava doľava. Dáta sú spoločné pre všetky portály, preto odkazy len
 * absolútne `https://` (relatívny odkaz či kotva by na každom portáli znamenali niečo iné) a najviac 5 (J-N9).
 * ADR-0011 inline content; no hidden characters, no right-to-left scripts, at most five absolute https links.
 */
function vnutorny(max: number): Slot<InlineContent> {
  return (c, value, path) => {
    const content = c.block((v) => parseContent(v, value, path));
    if (content === undefined) return undefined;
    const before = c.count;
    const odkazy = content.filter((uzol) => uzol.type === 'link').length;
    if (odkazy > LIMITY_DNES.odkazy) chyba(c, path, 'daily.tooManyLinks');
    const over = (uzly: InlineContent, cesta: string): void =>
      uzly.forEach((uzol, index) => {
        if (uzol.type === 'link') {
          if (!uzol.href.startsWith('https://')) c.report(`${cesta}/${index}/href`, 'link.schemeNotAllowed');
          over(uzol.content, `${cesta}/${index}/content`);
        }
        if (uzol.type !== 'text') return;
        if (HIDDEN_IN_LONG_TEXT.test(uzol.text)) c.report(`${cesta}/${index}/text`, 'text.forbiddenChar');
        else if (SPRAVA_DOLAVA.test(uzol.text)) chyba(c, `${cesta}/${index}/text`, 'daily.scriptNotAllowed');
      });
    over(content, path);
    if (c.count !== before) return undefined;
    return dlzka(content) > max ? c.report(path, 'text.tooLong') : content;
  };
}

function dlzka(content: InlineContent): number {
  let total = 0;
  // Adresa odkazu sa ráta do limitu (J-N9). / Link addresses count towards the limit.
  for (const node of content) total += node.type === 'text' ? node.text.length : node.type === 'link' ? node.href.length + dlzka(node.content) : 0;
  return total;
}

/** Objekt s pevným zoznamom polí; `check` môže doplniť krížové pravidlá. / An object with fixed fields. */
function objekt<T>(allowed: readonly string[], read: (f: Fields, c: Checker, path: string) => object | undefined): Slot<T> {
  const fields = Object.freeze([...allowed]);
  return (c, value, path) => {
    const input = c.object(value, path);
    if (!input) return undefined;
    const before = c.count;
    c.size(1, 0);
    c.fields(input, path, fields);
    const result = read(new Fields(c, input, path), c, path);
    return result !== undefined && c.count === before ? (compact(result) as T) : undefined;
  };
}

const den = objekt<MesiacDen>(['mesiac', 'den'], (f, c, path) => {
  const m = f.need('mesiac', mesiac);
  const d = f.need('den', cislo(1, 31, 'date.invalid'));
  if (m === undefined || d === undefined) return undefined;
  // 29. 2. je platný deň výročia (v neprestupnom roku sa ukáže 28. 2.). / 29 Feb is a valid anniversary day.
  return d > dniMesiaca(2000, m) ? chyba(c, `${path}/den`, 'date.invalid') : { mesiac: m, den: d };
});

const ROK = 9999;
const rok: Slot<number> = (c, value, path) => {
  if (value === 0) return chyba(c, path, 'date.yearZero');
  return cislo(-ROK, ROK, 'date.yearRange')(c, value, path);
};

const DATUM_POLIA = ['rok', 'mesiac', 'den', 'presnost', 'kalendar', 'neisty', 'alternativa'];

/** Dátum udalosti (bod 1); alternatíva sa nevnára. / An event date; an alternative does not nest. */
function datumUdalosti(sAlternativou: boolean): Slot<DatumUdalosti> {
  return objekt<DatumUdalosti>(sAlternativou ? DATUM_POLIA : DATUM_POLIA.slice(0, -1), (f, c, path) => {
    const r = f.need('rok', rok);
    const m = f.may('mesiac', mesiac);
    const d = f.may('den', cislo(1, 31, 'date.invalid'));
    const presnost = f.need('presnost', oneOf(PRESNOSTI));
    const kalendar = f.need('kalendar', oneOf(KALENDARE));
    const neisty = f.may('neisty', bool);
    const alternativa = sAlternativou ? f.may('alternativa', datumUdalosti(false)) : undefined;
    if (r === undefined || presnost === undefined || kalendar === undefined) return undefined;
    const mesiacOk = presnost === 'den' || presnost === 'mesiac' ? m !== undefined : m === undefined;
    const denOk = presnost === 'den' ? d !== undefined : d === undefined;
    if (!mesiacOk || !denOk) return chyba(c, path, 'date.precisionMismatch');
    if (m !== undefined && d !== undefined && d > dniMesiaca(r, m, kalendar)) return chyba(c, `${path}/den`, 'date.invalid');
    return { rok: r, mesiac: m, den: d, presnost, kalendar, neisty, alternativa };
  });
}

/** Deň výročia je povinný práve pri presnosti `den`. / The anniversary day exists exactly for day precision. */
function denVyrocia(f: Fields, c: Checker, path: string, datum: DatumUdalosti | undefined): MesiacDen | undefined {
  const hodnota = f.may('denVyrocia', den);
  if (datum === undefined) return hodnota;
  if (datum.presnost === 'den' && !f.has('denVyrocia')) return chyba(c, `${path}/denVyrocia`, 'date.anniversaryMissing');
  if (datum.presnost !== 'den' && f.has('denVyrocia')) return chyba(c, `${path}/denVyrocia`, 'date.anniversaryNotAllowed');
  return hodnota;
}

const udalostOsoby = objekt<UdalostOsoby>(['datum', 'denVyrocia'], (f, c, path) => {
  const datum = f.need('datum', datumUdalosti(true));
  const vyrocie = denVyrocia(f, c, path, datum);
  return datum === undefined ? undefined : { datum, denVyrocia: vyrocie };
});

const prekladatel: Slot<PrekladInfo['prekladatel']> = (c, value, path) =>
  value === 'redakcia' ? 'redakcia' : objekt<{ readonly meno: string }>(['meno'], (f) => ({ meno: f.need('meno', meno) }))(c, value, path);

const kontrola = objekt<PrekladInfo['kontrola']>(['vysledok', 'datum', 's'], (f, c, path) => {
  const vysledok = f.need('vysledok', oneOf(KONTROLY_PREKLADU));
  const datum = f.need('datum', datumDna);
  // „s čím sa porovnal“ práve pri porovnaní. / What it was compared with, exactly when compared.
  const s = f.may('s', nazov, vysledok === 'porovnane');
  if (vysledok === 'porovnane' && !f.has('s')) return chyba(c, `${path}/s`, 'translation.comparisonMissing');
  return { vysledok, datum, s };
});

const sprostredkujuci = objekt<NonNullable<PrekladInfo['sprostredkujuci']>>(['jazyk', 'dielo'], (f) => ({
  jazyk: f.need('jazyk', jazykTextu),
  dielo: f.need('dielo', odkaz),
}));

const preklad = objekt<PrekladInfo>(['z', 'prekladatel', 'druh', 'sprostredkujuci', 'skratene', 'kontrola'], (f) => ({
  z: f.need('z', jazykTextu),
  prekladatel: f.need('prekladatel', prekladatel),
  druh: f.need('druh', oneOf(DRUHY_PREKLADU)),
  sprostredkujuci: f.may('sprostredkujuci', sprostredkujuci),
  skratene: f.need('skratene', bool),
  kontrola: f.need('kontrola', kontrola),
}));

const TEXT_POLIA = ['jazyk', 'text', 'stav', 'povod', 'metoda', 'dielo', 'preklad'];
const VLASTNE: readonly Povod[] = ['vlastny', 'preklad'];
const VOLNE: readonly Povod[] = ['volne-dielo', 'ludova'];

/**
 * Text záznamu: povolené pôvody podľa druhu (bod 6), voľné dielo a ľudová slovesnosť s `dielo`, preklad s údajmi.
 * A record text: allowed origins per kind, free works with `dielo`, translations with their data.
 */
function text<T>(obsah: Slot<T>, povody: readonly Povod[]): Slot<TextZaznamu<T>> {
  return objekt<TextZaznamu<T>>(TEXT_POLIA, (f, c, path) => {
    const jazyk = f.need('jazyk', jazykTextu);
    const hodnota = f.need('text', obsah);
    const s = f.need('stav', stav);
    const povod = f.need('povod', oneOf(POVODY));
    const m = f.need('metoda', metoda);
    if (povod === undefined) return undefined;
    if (!povody.includes(povod)) return chyba(c, `${path}/povod`, 'license.notAllowed');
    const volne = VOLNE.includes(povod);
    const dielo = f.may('dielo', odkaz, volne);
    if (volne && !f.has('dielo')) chyba(c, `${path}/dielo`, 'license.workMissing');
    if (povod === 'preklad' && !f.has('preklad')) chyba(c, `${path}/preklad`, 'translation.infoMissing');
    if (povod !== 'preklad' && f.has('preklad')) chyba(c, `${path}/preklad`, 'translation.infoNotAllowed');
    const p = povod === 'preklad' ? f.may('preklad', preklad) : undefined;
    if (p !== undefined && jazyk !== undefined && p.z === jazyk) chyba(c, `${path}/preklad/z`, 'translation.sameLanguage');
    // Sprostredkujúci jazyk nie je jazyk originálu ani prekladu (J-N6). / A relay language differs from both.
    const relay = p?.sprostredkujuci?.jazyk;
    if (relay !== undefined && (relay === p?.z || relay === jazyk)) chyba(c, `${path}/preklad/sprostredkujuci/jazyk`, 'translation.languageMismatch');
    return { jazyk, text: hodnota, stav: s, povod, metoda: m, dielo, preklad: p };
  });
}

/** Texty jedného poľa: 1 – 12, každý jazyk najviac raz. / Texts of one field, one per language. */
function texty<T extends { readonly jazyk: string }>(slot: Slot<T>, min = 1): Slot<readonly T[]> {
  const read = list(slot, min, LIMITY_DNES.texty);
  return (c, value, path) => {
    const items = read(c, value, path);
    if (items === undefined) return undefined;
    const before = c.count;
    items.forEach((item, index) => {
      if (items.findIndex((other) => other.jazyk === item.jazyk) !== index) chyba(c, `${path}/${index}/jazyk`, 'daily.textLanguageDuplicate');
    });
    return c.count === before ? items : undefined;
  };
}

const kratky = (max: number, povody: readonly Povod[] = VLASTNE): Slot<readonly TextZaznamu[]> => texty(text(riadok(max), povody));
const dlhy = (max: number, povody: readonly Povod[] = VLASTNE, min = 1): Slot<readonly TextZaznamu<InlineContent>[]> =>
  texty(text(vnutorny(max), povody), min);

// --- Väzby / Bindings ---

const pohyblivyZaklad = oneOf(POHYBLIVE_ZAKLADY);
const posun: Slot<number> = (c, value, path) => {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) return c.report(path, 'number.invalid');
  return Math.abs(value) <= LIMITY_DNES.posun ? (value === 0 ? 0 : value) : chyba(c, path, 'binding.offsetRange');
};

const VAZBA_POLIA: Readonly<Record<string, readonly string[]>> = Object.freeze({
  den: ['typ', 'mesiac', 'den', 'kalendar'],
  svaty: ['typ', 'svaty'],
  pohyblivy: ['typ', 'od', 'posun'],
  'nty-den': ['typ', 'mesiac', 'poradie', 'denTyzdna'],
  mesiac: ['typ', 'mesiac'],
  obdobie: ['typ', 'od', 'do'],
  'rocne-obdobie': ['typ', 'obdobie'],
});

const poradie = test('binding.invalid', (value): value is number => value === -1 || (typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= 5));

/** Väzba opakovaného dňa (bod 1). / A recurring-day binding. */
const vazba: Slot<Vazba> = (c, value, path) => {
  const input = c.object(value, path);
  if (!input) return undefined;
  const typ = field(input, 'typ');
  if (typeof typ !== 'string' || !(VAZBY as readonly string[]).includes(typ)) return chyba(c, `${path}/typ`, 'binding.invalid');
  const read = objekt<Vazba>(VAZBA_POLIA[typ] ?? [], (f, c2, p) => {
    switch (typ) {
      case 'den': {
        const m = f.need('mesiac', mesiac);
        const d = f.need('den', cislo(1, 31, 'date.invalid'));
        const kalendar = f.need('kalendar', oneOf(KALENDARE));
        if (m !== undefined && d !== undefined && d > dniMesiaca(2000, m)) return chyba(c2, `${p}/den`, 'date.invalid');
        return { typ, mesiac: m, den: d, kalendar };
      }
      case 'svaty':
        return { typ, svaty: f.need('svaty', odkaz) };
      case 'pohyblivy':
        return { typ, od: f.need('od', pohyblivyZaklad), posun: f.need('posun', posun) };
      case 'nty-den':
        return { typ, mesiac: f.need('mesiac', mesiac), poradie: f.need('poradie', poradie), denTyzdna: f.need('denTyzdna', cislo(1, 7, 'binding.invalid')) };
      case 'mesiac':
        return { typ, mesiac: f.need('mesiac', mesiac) };
      case 'obdobie':
        return { typ, od: f.need('od', den), do: f.need('do', den) };
      default:
        return { typ, obdobie: f.need('obdobie', oneOf(ROCNE_OBDOBIA)) };
    }
  });
  return read(c, input, path);
};

const vazby = (min: number): Slot<readonly Vazba[]> => list(vazba, min, LIMITY_DNES.vazby);
const odkazy = list(odkaz, 0, LIMITY_DNES.paralely);

// --- Záznamy / Records ---

const SPOLOCNE = ['id', 'typ', 'qid', 'stav', 'dovod', 'zdroje'];

/** Spoločné polia; dôvod práve pri `vyradene`. / Shared fields; a reason exactly when retired. */
function spolocne(f: Fields, c: Checker, path: string): object {
  const s = f.need('stav', stav);
  const vyradeny = s === 'vyradene';
  if (vyradeny && !f.has('dovod')) chyba(c, `${path}/dovod`, 'daily.reasonMissing');
  if (!vyradeny && f.has('dovod')) chyba(c, `${path}/dovod`, 'daily.reasonNotAllowed');
  const dovod = vyradeny ? f.may('dovod', nazov) : undefined;
  return {
    id: f.need('id', id),
    qid: f.may('qid', qid),
    stav: s,
    dovod,
    zdroje: f.may('zdroje', list(zdroj, 0, LIMITY_DNES.zdroje)),
  };
}

type Citac = (f: Fields, c: Checker, path: string) => object | undefined;

const menoOsoby = objekt<MenoOsoby>(['jazyk', 'text'], (f) => ({ jazyk: f.need('jazyk', jazykTextu), text: f.need('text', meno) }));
const kategoria = oneOf(KATEGORIE);
/** Váha osoby, udalosti a pamätného dňa. / The weight of a person, an event or a memorial day. */
const vaha = cislo(1, 3, 'option.invalid');

/** Polia výročia (osoba aj udalosť). / Anniversary fields. */
function vyrocie(f: Fields): object {
  return {
    povolania: f.may('povolania', list(qid, 0, LIMITY_DNES.povolania)),
    kategorie: f.need('kategorie', list(kategoria, 1, LIMITY_DNES.kategorie)),
    slovensko: f.need('slovensko', oneOf(VZTAHY_K_SLOVENSKU)),
    vaha: f.need('vaha', vaha),
    popis: f.may('popis', dlhy(LIMITY_DNES.popis)),
    obrazok: f.may('obrazok', odkaz),
  };
}
const VYROCIE = ['povolania', 'kategorie', 'slovensko', 'vaha', 'popis', 'obrazok'];

const osoba: Citac = (f, c, path) => {
  const narodenie = f.may('narodenie', udalostOsoby);
  const umrtie = f.may('umrtie', udalostOsoby);
  const politik = f.need('politik', bool);
  const schvalenie = f.may('schvalenie', oneOf(['vlastnik'] as const), politik === true);
  const zaklad = spolocne(f, c, path) as { stav?: string };
  const polia = vyrocie(f) as { povolania?: readonly string[] };
  // Povolanie politika z uzavretého zoznamu jadra vynúti príznak (J-N7). / A politician's occupation needs the flag.
  if (politik === false && polia.povolania?.some((q) => POLITICKE_POVOLANIA.includes(q)) === true) chyba(c, `${path}/politik`, 'daily.politicianUndeclared');
  // Žijúci politik bez schválenia vlastníka ostane návrhom (bod 8): nie overený ani publikovaný.
  // A living politician without the owner's approval stays a draft (or is retired).
  if (politik === true && !f.has('umrtie') && schvalenie === undefined && (zaklad.stav === 'publikovane' || zaklad.stav === 'overene')) chyba(c, path, 'daily.politicianNotApproved');
  return { ...zaklad, typ: 'osoba', mena: f.need('mena', texty(menoOsoby)), ...polia, narodenie, umrtie, politik, schvalenie };
};

const udalost: Citac = (f, c, path) => {
  const datum = f.need('datum', datumUdalosti(true));
  return {
    ...spolocne(f, c, path),
    typ: 'udalost',
    druh: f.need('druh', oneOf(['dielo', 'historicka'] as const)),
    nazov: f.need('nazov', kratky(LIMITY_DNES.nazov)),
    ...vyrocie(f),
    datum,
    denVyrocia: denVyrocia(f, c, path, datum),
  };
};

const pamatnyDen: Citac = (f, c, path) => ({
  ...spolocne(f, c, path),
  typ: 'pamatny-den',
  krajina: f.need('krajina', oneOf(KRAJINY)),
  vaha: f.may('vaha', vaha),
  vazba: f.need('vazba', vazba),
  nazov: f.need('nazov', kratky(LIMITY_DNES.nazov)),
});

const platnost = objekt<Platnost>(['od', 'do'], (f, c, path) => {
  const od = f.may('od', datumDna);
  const doDna = f.may('do', datumDna);
  if (od !== undefined && doDna !== undefined && od > doDna) return chyba(c, path, 'daily.validityInvalid');
  return { od, do: doDna };
});

const meniny: Citac = (f, c, path) => {
  const m = f.need('mesiac', mesiac);
  const d = f.need('den', cislo(1, 31, 'date.invalid'));
  if (m !== undefined && d !== undefined && d > dniMesiaca(2000, m)) chyba(c, `${path}/den`, 'date.invalid');
  const mena = f.need('mena', list(meno, 0, LIMITY_DNES.menaDna));
  const sviatok = f.may('sviatok', kratky(LIMITY_DNES.nazov));
  // Deň bez mena → názov sviatku. / A day without a name needs a holiday name.
  if (mena !== undefined && mena.length === 0 && !f.has('sviatok')) chyba(c, `${path}/mena`, 'daily.nameDayEmpty');
  return {
    ...spolocne(f, c, path),
    typ: 'meniny',
    kalendar: f.need('kalendar', oneOf(KALENDARE_MENIN)),
    mesiac: m,
    den: d,
    mena,
    sviatok,
    platnost: f.may('platnost', platnost),
    zdroj: f.need('zdroj', zdroj),
  };
};

const menoZaznam: Citac = (f, c, path) => ({
  ...spolocne(f, c, path),
  typ: 'meno',
  meno: f.need('meno', meno),
  povod: f.may('povod', dlhy(LIMITY_DNES.popis)),
});

const tradicia = test('daily.textLanguageInvalid', (value): value is DenSvateho['tradicia'] => value === 'vseobecna' || (typeof value === 'string' && (JAZYKY_TEXTOV as readonly string[]).includes(value)));
const denSvateho = objekt<DenSvateho>(['tradicia', 'mesiac', 'den'], (f, c, path) => {
  const m = f.need('mesiac', mesiac);
  const d = f.need('den', cislo(1, 31, 'date.invalid'));
  if (m !== undefined && d !== undefined && d > dniMesiaca(2000, m)) chyba(c, `${path}/den`, 'date.invalid');
  return { tradicia: f.need('tradicia', tradicia), mesiac: m, den: d };
});

const svaty: Citac = (f, c, path) => {
  const dni = f.need('dni', list(denSvateho, 1, LIMITY_DNES.texty));
  dni?.forEach((item, index) => {
    if (dni.findIndex((other) => other.tradicia === item.tradicia) !== index) chyba(c, `${path}/dni/${index}/tradicia`, 'daily.textLanguageDuplicate');
  });
  return { ...spolocne(f, c, path), typ: 'svaty', meno: f.need('meno', kratky(LIMITY_DNES.meno)), dni };
};

/** Pranostiky a príslovia len zo zápisu vo voľnom diele; preklady vlastné alebo voľné. / Folk texts: free records only. */
const ORIGINAL_LUDOVY: readonly Povod[] = ['ludova', 'volne-dielo'];
const PREKLAD_TEXTU: readonly Povod[] = ['preklad', 'volne-dielo'];

/**
 * Originál a preklady: preklad sa robí z jazyka originálu (J-N6) – inak by formulka „Z latinčiny preložila…“ bola
 * nepravdivá. / The original and its translations; a translation is made from the original's language.
 */
function originalAPreklady(f: Fields, c: Checker, path: string, max: number): { original: TextZaznamu | undefined; preklady: readonly TextZaznamu[] | undefined } {
  const original = f.need('original', text(riadok(max), ORIGINAL_LUDOVY));
  const preklady = f.may('preklady', texty(text(riadok(max), PREKLAD_TEXTU), 0));
  preklady?.forEach((p, index) => {
    if (original !== undefined && p.preklad !== undefined && p.preklad.z !== original.jazyk) chyba(c, `${path}/preklady/${index}/preklad/z`, 'translation.languageMismatch');
  });
  return { original, preklady };
}

const pranostika: Citac = (f, c, path) => ({
  ...spolocne(f, c, path),
  typ: 'pranostika',
  ...originalAPreklady(f, c, path, LIMITY_DNES.pranostika),
  vazby: f.need('vazby', vazby(1)),
  paralely: f.may('paralely', odkazy),
});

const prislovie: Citac = (f, c, path) => ({
  ...spolocne(f, c, path),
  typ: 'prislovie',
  ...originalAPreklady(f, c, path, LIMITY_DNES.prislovie),
  sezona: f.may('sezona', vazby(0)),
  paralely: f.may('paralely', odkazy),
});

const tvary = objekt<{ readonly spravne: readonly string[]; readonly nespravne: readonly string[] }>(['spravne', 'nespravne'], (f) => ({
  spravne: f.need('spravne', list(meno, 1, LIMITY_DNES.menaDna)),
  nespravne: f.need('nespravne', list(meno, 0, LIMITY_DNES.menaDna)),
}));

const rada: Citac = (f, c, path) => ({
  ...spolocne(f, c, path),
  typ: 'rada',
  tvary: f.need('tvary', tvary),
  vysvetlenie: f.need('vysvetlenie', dlhy(LIMITY_DNES.rada)),
  sezona: f.may('sezona', vazby(0)),
});

/**
 * Anekdota len prerozprávaná vlastnými slovami (s údajom „Podľa:“), z voľného diela alebo jeho preklad. Doslovné
 * zverejnenie z vydania s licenciou je pozastavené (bod 6) – iný pôvod odmietne `license.notAllowed`. Prerozprávaný
 * text (vlastný či jeho preklad) musí mať presný bibliografický údaj `podla` (J-N3); renderer podľa neho určí licenciu.
 * Anecdotes: own retelling, a free work or its translation only; a retelling needs its exact source.
 */
const anekdota: Citac = (f, c, path) => {
  const zaklad = spolocne(f, c, path);
  const texty = f.need('texty', dlhy(LIMITY_DNES.anekdota, ['vlastny', 'preklad', 'volne-dielo']));
  if (texty?.some((t) => VLASTNE.includes(t.povod)) === true && !f.has('podla')) chyba(c, `${path}/podla`, 'license.sourceMissing');
  return { ...zaklad, typ: 'anekdota', texty, podla: f.may('podla', nazov), sezona: f.may('sezona', vazby(0)) };
};

const autorCitatu = objekt<{ readonly meno: string; readonly qid?: string }>(['meno', 'qid'], (f) => ({ meno: f.need('meno', meno), qid: f.may('qid', qid) }));

/** Citát: originál len voľné dielo či ľudová slovesnosť, preklad vlastný alebo voľný. / Quotes from free works only. */
const citat: Citac = (f, c, path) => ({
  ...spolocne(f, c, path),
  typ: 'citat',
  ...originalAPreklady(f, c, path, LIMITY_DNES.citat),
  autor: f.need('autor', autorCitatu),
  pramen: f.need('pramen', nazov),
  rok: f.may('rok', rok),
  sezona: f.may('sezona', vazby(0)),
});

const kratkaOtazka = riadok(LIMITY_DNES.otazka);
/** Možnosť tak, ako sa zobrazí: biele znaky sa zlúčia (ako v kvíze, ADR-0015). / An option as displayed. */
const zobrazena = (moznost: string): string => moznost.replace(/\s+/g, ' ').trim();
const znenie = objekt<ZnenieOtazky>(['jazyk', 'stav', 'povod', 'metoda', 'zadanie', 'odpoved', 'nespravne', 'vysvetlenie'], (f, c, path) => {
  const odpoved = f.need('odpoved', kratkaOtazka);
  const nespravne = f.may('nespravne', list(kratkaOtazka, 2, 3));
  // Zhodné možnosti by na stránke vyzerali rovnako a správna by bola len jedna. / Equal options would look the same.
  const videne = new Set(odpoved === undefined ? [] : [zobrazena(odpoved)]);
  nespravne?.forEach((moznost, index) => {
    if (videne.has(zobrazena(moznost))) c.report(`${path}/nespravne/${index}`, 'option.duplicate');
    videne.add(zobrazena(moznost));
  });
  return {
    jazyk: f.need('jazyk', jazykTextu),
    stav: f.need('stav', stav),
    povod: f.need('povod', oneOf(VLASTNE as readonly ('vlastny' | 'preklad')[])),
    metoda: f.need('metoda', metoda),
    zadanie: f.need('zadanie', kratkaOtazka),
    odpoved,
    nespravne,
    vysvetlenie: f.may('vysvetlenie', vnutorny(LIMITY_DNES.popis)),
  };
});

const otazka: Citac = (f, c, path) => ({
  ...spolocne(f, c, path),
  typ: 'otazka',
  znenia: f.need('znenia', texty(znenie)),
  vazba: f.may('vazba', odkaz),
  sezona: f.may('sezona', vazby(0)),
});

const zaklad = objekt<NonNullable<LicenciaObrazkaInfo['zaklad']>>(['druh', 'rok'], (f, c, path) => {
  const druh = f.need('druh', oneOf(ZAKLADY_VOLNEHO_DIELA));
  const r = f.may('rok', rok, druh !== 'uradne-dielo');
  // Rok úmrtia autora či zverejnenia anonymného diela. / Death year or year of anonymous publication.
  if (druh !== undefined && druh !== 'uradne-dielo' && !f.has('rok')) return chyba(c, `${path}/rok`, 'license.basisMissing');
  return { druh, rok: r };
});

/**
 * Licencia obrázka (bod 6): CC0 1.0; CC BY a CC BY-SA 2.0 – 4.0 (port len 2.0 – 3.0 a len z tabuľky licencie.ts, inak
 * by popis nemal kam odkázať); PD a PDM len so základom.
 * An image licence: CC0 1.0, CC BY / BY-SA 2.0 – 4.0 (only the ports of the core table), PD and PDM with a basis.
 */
const licencia = objekt<LicenciaObrazkaInfo>(['kod', 'verzia', 'port', 'zaklad'], (f, c, path) => {
  const before = c.count;
  const kod = f.need('kod', test('license.notAllowed', (value): value is LicenciaObrazkaInfo['kod'] => typeof value === 'string' && (LICENCIE_OBRAZKOV as readonly string[]).includes(value)));
  const verzia = f.may('verzia', test('license.versionInvalid', (value): value is LicenciaObrazkaInfo['verzia'] & string => typeof value === 'string' && (VERZIE_LICENCII as readonly string[]).includes(value)));
  const port = f.may('port', test('license.versionInvalid', (value): value is string => typeof value === 'string' && PORT.test(value)));
  if (kod === undefined || c.count !== before) return undefined;
  const pd = kod === 'PD' || kod === 'PDM';
  if (pd && !f.has('zaklad')) return chyba(c, `${path}/zaklad`, 'license.basisMissing');
  if (!pd && f.has('zaklad')) return chyba(c, `${path}/zaklad`, 'license.basisNotAllowed');
  const z = pd ? f.may('zaklad', zaklad) : undefined;
  const cc = kod === 'CC-BY' || kod === 'CC-BY-SA';
  const verziaOk = kod === 'CC0' ? verzia === '1.0' : cc ? verzia !== undefined && verzia !== '1.0' : verzia === undefined;
  const portOk = port === undefined || (cc && verzia !== '4.0');
  const udaj = { kod, verzia, port, zaklad: z } as LicenciaObrazkaInfo;
  if (!verziaOk || !portOk || udajLicencie(udaj) === undefined) return chyba(c, path, 'license.versionInvalid');
  return udaj;
});

const ID_SUBORU = 240;
// Id súboru v zbierke (J-N4): „File:“, meno bez riadiacich znakov, „/“, „?“, „#“ a znakov wiki syntaxe, len raster
// (prípona bez ohľadu na veľkosť písmen). Adresu „zdroj“ z neho zloží a zakóduje renderer.
// A collection file id: "File:", a name without controls, slashes or wiki syntax, raster extensions only.
const SUBOR_ZBIERKY = /^File:[^\x00-\x1F\x7F#<>[\]|{}/?]{1,230}\.(?:[jJ][pP][eE]?[gG]|[pP][nN][gG]|[wW][eE][bB][pP]|[tT][iI][fF][fF]?)$/;
const idSuboru: Slot<string> = (c, value, path) => {
  const hodnota = riadok(ID_SUBORU)(c, value, path);
  return hodnota === undefined || SUBOR_ZBIERKY.test(hodnota) ? hodnota : c.report(path, 'image.fileInvalid');
};
const rozmer = cislo(1, LIMITS.imageDimension, 'image.sizeInvalid');

const obrazok: Citac = (f, c, path) => {
  const l = f.need('licencia', licencia);
  const nazovDiela = f.may('nazovDiela', nazov);
  // Pri licenciách 2.0 – 3.0 patrí do uvedenia aj názov diela. / Versions 2.0 – 3.0 require the title of the work.
  if (l?.verzia !== undefined && l.verzia !== '1.0' && l.verzia !== '4.0' && !f.has('nazovDiela')) chyba(c, `${path}/nazovDiela`, 'license.titleMissing');
  return {
    ...spolocne(f, c, path),
    typ: 'obrazok',
    subor: f.need('subor', test('image.fileInvalid', isIdentifier)),
    sirka: f.need('sirka', rozmer),
    vyska: f.need('vyska', rozmer),
    alt: f.need('alt', texty(text(riadok(LIMITS.altLength, 'image.altMissing'), VLASTNE))),
    autor: f.need('autor', meno),
    licencia: l,
    zbierka: f.need('zbierka', oneOf(ZBIERKY)),
    idSuboru: f.need('idSuboru', idSuboru),
    sha1: f.need('sha1', sha1),
    uvedenie: f.may('uvedenie', nazov),
    nazovDiela,
    upravene: f.may('upravene', bool),
  };
};

const rokUmrtia: Slot<number | null> = (c, value, path) => (value === null ? null : rok(c, value, path));
const autorDiela = objekt<AutorDiela>(['meno', 'rokUmrtia'], (f) => ({ meno: f.need('meno', meno), rokUmrtia: f.need('rokUmrtia', rokUmrtia) }));

const dielo: Citac = (f, c, path) => ({
  ...spolocne(f, c, path),
  typ: 'dielo',
  nazov: f.need('nazov', nazov),
  pramen: f.need('pramen', nazov),
  autori: f.need('autori', list(autorDiela, 0, LIMITY_DNES.autori)),
  prekladatel: f.may('prekladatel', autorDiela),
  rokVydania: f.may('rokVydania', rok),
});

/** Polia a čítačky podľa typu. / Fields and readers per record type. */
const TYPY: Readonly<Record<string, readonly [readonly string[], Citac]>> = Object.freeze({
  osoba: [['mena', ...VYROCIE, 'narodenie', 'umrtie', 'politik', 'schvalenie'], osoba],
  udalost: [['druh', 'nazov', ...VYROCIE, 'datum', 'denVyrocia'], udalost],
  'pamatny-den': [['krajina', 'vaha', 'vazba', 'nazov'], pamatnyDen],
  meniny: [['kalendar', 'mesiac', 'den', 'mena', 'sviatok', 'platnost', 'zdroj'], meniny],
  meno: [['meno', 'povod'], menoZaznam],
  svaty: [['meno', 'dni'], svaty],
  pranostika: [['original', 'preklady', 'vazby', 'paralely'], pranostika],
  prislovie: [['original', 'preklady', 'sezona', 'paralely'], prislovie],
  rada: [['tvary', 'vysvetlenie', 'sezona'], rada],
  anekdota: [['texty', 'podla', 'sezona'], anekdota],
  citat: [['original', 'preklady', 'autor', 'pramen', 'rok', 'sezona'], citat],
  otazka: [['znenia', 'vazba', 'sezona'], otazka],
  obrazok: [['subor', 'sirka', 'vyska', 'alt', 'autor', 'licencia', 'zbierka', 'idSuboru', 'sha1', 'uvedenie', 'nazovDiela', 'upravene'], obrazok],
  dielo: [['nazov', 'pramen', 'autori', 'prekladatel', 'rokVydania'], dielo],
});

const zaznam: Slot<Zaznam> = (c, value, path) => {
  const input = c.object(value, path);
  if (!input) return undefined;
  const typ = field(input, 'typ');
  if (typeof typ !== 'string' || !(TYPY_ZAZNAMOV as readonly string[]).includes(typ)) return chyba(c, `${path}/typ`, 'daily.typeUnknown');
  const [polia, citac] = TYPY[typ] as readonly [readonly string[], Citac];
  return objekt<Zaznam>([...SPOLOCNE, ...polia], citac)(c, input, path);
};

const TYZDEN = /^\d{4}-W\d{2}$/;

const polozkaRozpisu = objekt<PolozkaRozpisu>(['druh', 'jazyk', 'kluc', 'id', 'pripnute'], (f, c, path) => {
  const druh = f.need('druh', oneOf(DRUHY_ROTACIE));
  const kluc = f.need('kluc', test('schedule.keyInvalid', (value): value is string => typeof value === 'string'));
  // Anekdota má ISO týždeň, ostatné deň. / Anecdotes are keyed by ISO week, the rest by day.
  if (druh !== undefined && kluc !== undefined) {
    const ok = druh === 'anekdota' ? TYZDEN.test(kluc) && pondelokTyzdna(kluc) !== undefined : citajDen(kluc) !== undefined;
    if (!ok) chyba(c, `${path}/kluc`, 'schedule.keyInvalid');
  }
  return {
    druh,
    jazyk: f.need('jazyk', test('option.invalid', isLanguage)),
    kluc,
    id: f.need('id', odkaz),
    pripnute: f.need('pripnute', bool),
  };
});

/** Zhromaždí chyby so stropom. / Collects issues up to the limit. */
class Chyby {
  readonly zoznam: DnesIssue[] = [];
  #prekrocene = false;

  pridaj(issues: readonly DnesIssue[]): void {
    for (const issue of issues) {
      if (this.zoznam.length < LIMITY_DNES.chyby) this.zoznam.push(issue);
      else this.#prekrocene = true;
    }
  }

  vysledok(): readonly DnesIssue[] {
    if (this.#prekrocene) this.zoznam.push(record({ path: '', code: 'document.tooManyIssues' }));
    return Object.freeze(this.zoznam);
  }
}

/** Prečíta jednu položku vlastným kontrolórom; výnimka = nečitateľná. / Reads one entry with its own checker. */
function polozka<T>(slot: Slot<T>, value: unknown, path: string, chyby: Chyby): T | undefined {
  const c = new Checker(KONTEXT);
  let result: T | undefined;
  try {
    result = slot(c, value, path);
  } catch (error) {
    if (!(error instanceof StopValidation)) c.issues.push(record({ path, code: 'document.unreadable' }));
    result = undefined;
  }
  chyby.pridaj(c.issues);
  return c.count === 0 ? result : undefined;
}

/**
 * Položky so zhodným kľúčom sa vyradia všetky – inak by o víťazovi rozhodlo poradie vstupu.
 * Entries sharing a key are all dropped, otherwise the input order would decide.
 */
function jedinecne<T>(polozky: readonly { readonly hodnota: T; readonly path: string }[], kluc: (value: T) => string, code: DailyIssueCode, chyby: Chyby): T[] {
  const pocty = new Map<string, number>();
  for (const { hodnota } of polozky) pocty.set(kluc(hodnota), (pocty.get(kluc(hodnota)) ?? 0) + 1);
  const vysledok: T[] = [];
  for (const { hodnota, path } of polozky) {
    if (pocty.get(kluc(hodnota)) === 1) vysledok.push(hodnota);
    else chyby.pridaj([record({ path, code })]);
  }
  return vysledok;
}

const ROOT_FIELDS = Object.freeze(['zaznamy', 'rozpis']);

function zlyhanie(issues: readonly DnesIssue[]): DnesResult {
  return record({ ok: false as const, issues: Object.freeze([...issues]) });
}

/**
 * Overí nedôveryhodné dáta „Dnes“ `{ zaznamy: [...], rozpis: [...] }` (výsledok JSON.parse; API obmedzí telo na
 * 8 MiB ešte pred JSON.parse). Neplatné záznamy a položky rozpisu sa vynechajú a nahlásia (JSON Pointer a kód),
 * duplicitné id sa vyradia všetky. Nikdy nevyhodí výnimku. `ucel` určí stropy (STROPY_DNES): predvolený je
 * prísnejší `import`; tlač číta len publikované záznamy a rozpis podľa zmluvy v STROPY_DNES s `ucel: 'tlac'`.
 * `bajty` je počet bajtov, ktoré volajúci prečítal pred zostavením vstupu (telo, riadky D1); nad stropom účelu
 * `document.tooLarge`. Pri tlači je povinný – bez neho tlač „Dnes“ neprečíta (bezpečný stav pri zlyhaní).
 * Validates untrusted daily data; invalid records are skipped and reported, duplicate ids all dropped. Never throws.
 */
export function parseDnes(vstup: unknown, moznosti?: { readonly ucel?: UcelDnes; readonly bajty?: number }): DnesResult {
  const strop = moznosti?.ucel === 'tlac' ? STROPY_DNES.tlac : STROPY_DNES.import;
  const bajty = moznosti?.bajty;
  const bajtyOk = bajty === undefined ? moznosti?.ucel !== 'tlac' : Number.isSafeInteger(bajty) && bajty >= 0 && bajty <= strop.bajty;
  if (!bajtyOk) return zlyhanie([record({ path: '', code: 'document.tooLarge' })]);
  const c = new Checker(KONTEXT);
  let zaznamy: readonly unknown[] | undefined;
  let rozpis: readonly unknown[] | undefined;
  try {
    const root = vstup === undefined ? c.report('', 'type.notObject') : c.object(vstup, '');
    if (root) {
      c.fields(root, '', ROOT_FIELDS);
      zaznamy = c.block((v) => asArray(v, field(root, 'zaznamy'), '/zaznamy'));
      rozpis = c.block((v) => asArray(v, field(root, 'rozpis'), '/rozpis'));
      // Počty pred prechodom – obrovské pole sa neprechádza. / Counts are checked before iterating.
      if (zaznamy !== undefined && zaznamy.length > strop.zaznamy) chyba(c, '/zaznamy', 'daily.tooManyRecords');
      if (rozpis !== undefined && rozpis.length > strop.rozpis) chyba(c, '/rozpis', 'schedule.tooManyEntries');
    }
  } catch (error) {
    if (!(error instanceof StopValidation)) c.issues.push(record({ path: '', code: 'document.unreadable' }));
  }
  if (c.count > 0 || zaznamy === undefined || rozpis === undefined) return zlyhanie(c.issues);
  const chyby = new Chyby();
  const nacitane: { hodnota: Zaznam; path: string }[] = [];
  const pocet = zaznamy.length;
  for (let index = 0; index < pocet; index += 1) {
    const path = `/zaznamy/${index}`;
    const hodnota = polozka(zaznam, element(zaznamy, index), path, chyby);
    if (hodnota !== undefined) nacitane.push({ hodnota, path: `${path}/id` });
  }
  const polozky: { hodnota: PolozkaRozpisu; path: string }[] = [];
  const pocetRozpisu = rozpis.length;
  for (let index = 0; index < pocetRozpisu; index += 1) {
    const path = `/rozpis/${index}`;
    const hodnota = polozka(polozkaRozpisu, element(rozpis, index), path, chyby);
    if (hodnota !== undefined) polozky.push({ hodnota, path });
  }
  const platne = jedinecne(nacitane, (z) => z.id, 'daily.idDuplicate', chyby).sort((a, b) => (a.id < b.id ? -1 : 1));
  const kluc = (p: PolozkaRozpisu): string => `${p.druh} ${p.jazyk} ${p.kluc}`;
  const platnyRozpis = jedinecne(polozky, kluc, 'schedule.duplicate', chyby).sort((a, b) => (kluc(a) < kluc(b) ? -1 : 1));
  const data: DnesData = record({ zaznamy: Object.freeze(platne), rozpis: Object.freeze(platnyRozpis) });
  PARSED.add(data);
  return record({ ok: true as const, data, issues: chyby.vysledok() });
}
