// Vymyslené záznamy „Dnes v Prometeu“ pre testy (ADR-0019, bod 9) – žiadne skutočné dáta knižnice ani osobné údaje.
// Stavebnice vracajú obyčajné objekty ako z JSON.parse; `zmena` prepíše či doplní polia.
// Made-up daily records for tests; builders return plain JSON-like objects, `zmena` overrides fields.
import assert from 'node:assert/strict';
import { pravidloDnaVyrocia } from '../../src/dnes/kalendar.ts';
import { parseDnes } from '../../src/dnes/parse.ts';
import type { DnesData } from '../../src/dnes/model.ts';
import type { Random } from './random.ts';

export type Json = Record<string, unknown>;

/** Vlastný text (publikovaný). / An own, published text. */
export function text(jazyk: string, hodnota: unknown, zmena: Json = {}): Json {
  return { jazyk, text: hodnota, stav: 'publikovane', povod: 'vlastny', metoda: 'clovek', ...zmena };
}

/** Vnútorný text ADR-0011. / ADR-0011 inline content. */
export const obsah = (hodnota: string): Json[] => [{ type: 'text', text: hodnota }];

/** Údaje prekladu redakcie. / Editorial translation data. */
export function prekladInfo(z: string, zmena: Json = {}): Json {
  return { z, prekladatel: 'redakcia', druh: 'doslovny', skratene: false, kontrola: { vysledok: 'bez-chraneneho', datum: '2026-12-01' }, ...zmena };
}

/** Preklad do jazyka. / A translation. */
export function preklad(jazyk: string, hodnota: unknown, z = 'sk'): Json {
  return text(jazyk, hodnota, { povod: 'preklad', metoda: 'ai+clovek', preklad: prekladInfo(z) });
}

/** Ľudový text zo zápisu vo voľnom diele `dielo`. / A folk text recorded in a free work. */
export function ludovy(jazyk: string, hodnota: string, dielo = 'zbierka'): Json {
  return text(jazyk, hodnota, { povod: 'ludova', dielo });
}

export function datum(rok: number, mesiac?: number, den?: number, zmena: Json = {}): Json {
  const presnost = den !== undefined ? 'den' : mesiac !== undefined ? 'mesiac' : 'rok';
  return { rok, ...(mesiac === undefined ? {} : { mesiac }), ...(den === undefined ? {} : { den }), presnost, kalendar: 'gregoriansky', ...zmena };
}

export function osoba(id: string, zmena: Json = {}): Json {
  return {
    id,
    typ: 'osoba',
    stav: 'publikovane',
    mena: [{ jazyk: 'sk', text: `Osoba ${id}` }, { jazyk: 'cs', text: `Osoba ${id}` }, { jazyk: 'en', text: `Person ${id}` }],
    kategorie: ['veda'],
    slovensko: 'ziadna',
    vaha: 1,
    politik: false,
    narodenie: { datum: datum(1900, 3, 15), denVyrocia: { mesiac: 3, den: 15 } },
    ...zmena,
  };
}

export function udalost(id: string, zmena: Json = {}): Json {
  return {
    id,
    typ: 'udalost',
    stav: 'publikovane',
    druh: 'historicka',
    nazov: [text('sk', `Udalosť ${id}`), text('cs', `Událost ${id}`), text('en', `Event ${id}`)],
    kategorie: ['historia'],
    slovensko: 'ziadna',
    vaha: 1,
    datum: datum(1900, 3, 15),
    denVyrocia: { mesiac: 3, den: 15 },
    ...zmena,
  };
}

/** Voľné dielo (autor zomrel dávno). / A free work. */
export function dielo(id = 'zbierka', zmena: Json = {}): Json {
  return { id, typ: 'dielo', stav: 'publikovane', nazov: 'Vymyslená zbierka', pramen: 'Vymyslené vydanie, s. 1', autori: [{ meno: 'Anonym Starý', rokUmrtia: 1850 }], ...zmena };
}

export function meniny(id: string, mesiac: number, den: number, mena: string[], zmena: Json = {}): Json {
  return { id, typ: 'meniny', stav: 'publikovane', kalendar: 'sk', mesiac, den, mena, zdroj: 'Vymyslený kalendár', ...zmena };
}

/** Pranostika; predvolené preklady sú z jazyka originálu do ostatných jazykov stránky. / Default translations. */
export function pranostika(id: string, vazby: Json[], zmena: Json = {}): Json {
  const original = (zmena['original'] as Json | undefined) ?? ludovy('sk', `Pranostika ${id}`);
  const z = original['jazyk'] as string;
  const preklady = ['sk', 'cs', 'en'].filter((j) => j !== z).map((j) => preklad(j, `Pranostika ${id} ${j}`, z));
  return { id, typ: 'pranostika', stav: 'publikovane', original, preklady, vazby, ...zmena };
}

export function prislovie(id: string, zmena: Json = {}): Json {
  return { id, typ: 'prislovie', stav: 'publikovane', original: ludovy('sk', `Príslovie ${id}`), preklady: [preklad('cs', `Přísloví ${id}`), preklad('en', `Proverb ${id}`)], ...zmena };
}

export function rada(id: string, zmena: Json = {}): Json {
  return {
    id,
    typ: 'rada',
    stav: 'publikovane',
    tvary: { spravne: [`tvar-${id}`], nespravne: [`chyba-${id}`] },
    vysvetlenie: [text('sk', obsah(`Rada ${id}`)), preklad('cs', obsah(`Rada ${id} cs`)), preklad('en', obsah(`Tip ${id}`))],
    ...zmena,
  };
}

export function anekdota(id: string, zmena: Json = {}): Json {
  return { id, typ: 'anekdota', stav: 'publikovane', texty: [text('sk', obsah(`Anekdota ${id}`)), preklad('cs', obsah(`Anekdota ${id} cs`)), preklad('en', obsah(`Anecdote ${id}`))], podla: 'Podľa: Vymyslená kniha, s. 3', ...zmena };
}

export function citat(id: string, zmena: Json = {}): Json {
  return {
    id,
    typ: 'citat',
    stav: 'publikovane',
    original: text('la', `Citatum ${id}`, { povod: 'volne-dielo', dielo: 'zbierka' }),
    preklady: [preklad('sk', `Citát ${id}`, 'la'), preklad('cs', `Citát ${id} cs`, 'la'), preklad('en', `Quote ${id}`, 'la')],
    autor: { meno: 'Auctor Fictus' },
    pramen: 'Vymyslené vydanie, s. 7',
    ...zmena,
  };
}

export function otazka(id: string, zmena: Json = {}): Json {
  const znenie = (jazyk: string): Json => ({ jazyk, stav: 'publikovane', povod: 'vlastny', metoda: 'clovek', zadanie: `Otázka ${id} ${jazyk}`, odpoved: 'áno', nespravne: ['nie', 'možno'] });
  return { id, typ: 'otazka', stav: 'publikovane', znenia: [znenie('sk'), znenie('cs'), znenie('en')], ...zmena };
}

export function obrazok(id: string, zmena: Json = {}): Json {
  return {
    id,
    typ: 'obrazok',
    stav: 'publikovane',
    subor: `subor-${id}`,
    sirka: 800,
    vyska: 600,
    alt: [text('sk', 'Kresba'), text('cs', 'Kresba'), text('en', 'Drawing')],
    autor: 'Neznámy kresliar',
    licencia: { kod: 'CC0', verzia: '1.0' },
    zbierka: 'commons',
    idSuboru: 'File:Vymyslena kresba.jpg',
    sha1: '0123456789abcdef0123456789abcdef01234567',
    ...zmena,
  };
}

/** Dáta z parseDnes(), ktoré musia prejsť bez chyby. / Parsed data that must pass cleanly. */
export function data(zaznamy: unknown[], rozpis: unknown[] = []): DnesData {
  const result = parseDnes({ zaznamy, rozpis });
  assert.ok(result.ok, JSON.stringify(result));
  assert.deepEqual(result.issues, [], JSON.stringify(result.issues));
  return result.data;
}

const KATEGORIE = ['literatura', 'vytvarne-umenie', 'veda', 'historia', 'hudba', 'divadlo', 'sport'];
const SLOVENSKO = ['slovenska', 'suvis', 'ziadna'];
const STAVY = ['publikovane', 'publikovane', 'publikovane', 'navrh', 'overene'];

/** Náhodná väzba (vymyslená), aj na svätého `sv0`. / A random binding, also to the saint `sv0`. */
export function nahodnaVazba(r: Random): Json {
  switch (r.int(7)) {
    case 6:
      return { typ: 'svaty', svaty: r.pick(['sv0', 'sv0', 'sv-chyba']) };
    case 0:
      return { typ: 'den', mesiac: 1 + r.int(12), den: 1 + r.int(28), kalendar: r.chance(0.8) ? 'gregoriansky' : 'juliansky' };
    case 1:
      return { typ: 'pohyblivy', od: r.pick(['velka-noc', 'advent']), posun: r.int(141) - 70 };
    case 2:
      return { typ: 'nty-den', mesiac: 1 + r.int(12), poradie: r.pick([1, 2, 3, 4, 5, -1]), denTyzdna: 1 + r.int(7) };
    case 3:
      return { typ: 'mesiac', mesiac: 1 + r.int(12) };
    case 4:
      return { typ: 'obdobie', od: { mesiac: 1 + r.int(12), den: 1 + r.int(28) }, do: { mesiac: 1 + r.int(12), den: 1 + r.int(28) } };
    default:
      return { typ: 'rocne-obdobie', obdobie: r.pick(['jar', 'leto', 'jesen', 'zima']) };
  }
}

/**
 * Náhodná sada vymyslených záznamov s rôznymi stavmi, dátumami (aj 29. 2. a pred Kr.), väzbami a jazykmi.
 * A random set of made-up records with mixed statuses, dates, bindings and languages.
 */
export function nahodneZaznamy(r: Random, pocet: number): Json[] {
  const zaznamy: Json[] = [
    dielo(),
    dielo('chranene', { autori: [{ meno: 'Autor Mladý', rokUmrtia: 2000 }] }),
    obrazok('img0'),
    obrazok('img1', { licencia: { kod: 'PD', zaklad: { druh: 'autor-zomrel', rok: 1960 } } }),
    { id: 'sv0', typ: 'svaty', stav: 'publikovane', meno: [text('sk', 'Svätý')], dni: [{ tradicia: 'vseobecna', mesiac: 1 + r.int(12), den: 1 + r.int(28) }, { tradicia: 'de', mesiac: 1 + r.int(12), den: 1 + r.int(28) }] },
  ];
  for (let i = 0; i < pocet; i += 1) {
    const id = `z${i}`;
    const stav = r.pick(STAVY);
    switch (r.int(9)) {
      case 8:
        zaznamy.push({ id, typ: 'pamatny-den', stav, krajina: r.pick(['sk', 'cz', 'pl', 'medzinarodny']), vazba: nahodnaVazba(r), nazov: [text('sk', `Deň ${id}`), text('cs', `Den ${id}`), text('en', `Day ${id}`)] });
        break;
      case 0:
      case 1: {
        const mesiac = 1 + r.int(12);
        const den = mesiac === 2 && r.chance(0.3) ? 29 : 1 + r.int(28);
        // 29. 2. len v prestupnom roku juliánskeho kalendára. / 29 Feb only in a Julian leap year.
        const rok = mesiac === 2 && den === 29 ? 1004 + 4 * r.int(200) : r.chance(0.05) ? -(1 + r.int(500)) : 1000 + r.int(1100);
        const kalendar = mesiac === 2 && den === 29 ? 'juliansky' : r.chance(0.2) ? 'juliansky' : 'gregoriansky';
        // Starý štýl po reforme: deň výročia prevedený podľa pravidla jadra, alebo ponechaný. / Converted or kept.
        const prevedeny = kalendar === 'juliansky' && rok > 1583 && r.chance(0.5) ? pravidloDnaVyrocia(rok, mesiac, den, 'juliansky') : { mesiac, den };
        const vyrocie = { datum: datum(rok, mesiac, den, { kalendar }), denVyrocia: { mesiac: prevedeny.mesiac, den: prevedeny.den } };
        const kategorie = r.chance(0.3) ? [r.pick(KATEGORIE), r.pick(KATEGORIE)].filter((k, i, a) => a.indexOf(k) === i) : [r.pick(KATEGORIE)];
        const spolocne = { stav, kategorie, slovensko: r.pick(SLOVENSKO), vaha: 1 + r.int(3), ...(r.chance(0.2) ? { obrazok: r.pick(['img0', 'img1', 'img-chyba']) } : {}) };
        if (r.chance(0.6)) {
          // Aj úmrtie, mená len v niektorých jazykoch a politici. / Deaths, names in some languages, politicians.
          const umrtie = r.chance(0.3) ? { umrtie: { datum: datum(Math.abs(rok) + 1 + r.int(80), 1 + (r.int(12)), 1 + r.int(28)), denVyrocia: { mesiac: 1 + r.int(12), den: 1 + r.int(28) } } } : {};
          const mena = r.chance(0.2) ? { mena: [{ jazyk: r.pick(['sk', 'cs', 'uk']), text: `Osoba ${id}` }] } : {};
          const politik = r.chance(0.1) ? { politik: true, ...(r.chance(0.5) || stav === 'navrh' ? { schvalenie: 'vlastnik' } : { stav: 'navrh' }) } : {};
          zaznamy.push(osoba(id, { ...spolocne, narodenie: vyrocie, ...umrtie, ...mena, ...politik }));
        } else {
          zaznamy.push(udalost(id, { ...spolocne, datum: vyrocie.datum, denVyrocia: vyrocie.denVyrocia }));
        }
        break;
      }
      case 2:
        zaznamy.push(meniny(id, 1 + r.int(12), 1 + r.int(28), r.chance(0.9) ? [`Meno${i}`] : [], { stav, kalendar: r.pick(['sk', 'cs']), sviatok: [text('sk', 'Sviatok'), text('cs', 'Svátek'), text('en', 'Holiday')] }));
        break;
      case 3: {
        const vazby = Array.from({ length: 1 + r.int(4) }, () => nahodnaVazba(r));
        const jazyk = r.pick(['sk', 'sk', 'cs', 'de', 'la']);
        zaznamy.push(pranostika(id, vazby, { stav, original: ludovy(jazyk, `Pranostika ${id}`) }));
        break;
      }
      case 4:
        zaznamy.push(prislovie(id, { stav, ...(r.chance(0.3) ? { sezona: [nahodnaVazba(r)] } : {}) }));
        break;
      case 5:
        zaznamy.push(r.chance(0.5) ? rada(id, { stav }) : citat(id, { stav, ...(r.chance(0.2) ? { original: text('la', 'X', { povod: 'volne-dielo', dielo: 'chranene' }) } : {}) }));
        break;
      case 6:
        zaznamy.push(anekdota(id, { stav, ...(r.chance(0.3) ? { sezona: [nahodnaVazba(r)] } : {}) }));
        break;
      default:
        zaznamy.push(otazka(id, { stav, ...(r.chance(0.5) ? { vazba: `z${r.int(pocet)}` } : {}) }));
    }
  }
  return zaznamy;
}

/**
 * Náhodný rozpis k záznamom: zmrazené a pripnuté dni aj týždne 2026 – 2028, aj s nepublikovanými či chýbajúcimi
 * záznamami. / A random schedule with frozen and pinned days, also pointing to unpublished or missing records.
 */
export function nahodnyRozpis(r: Random, zaznamy: readonly Json[], pocet: number): Json[] {
  const druhy = ['prislovie', 'rada', 'citat', 'otazka', 'anekdota'];
  const rozpis: Json[] = [];
  const kluce = new Set<string>();
  for (let i = 0; i < pocet; i += 1) {
    const druh = r.pick(druhy);
    const jazyk = r.pick(['sk', 'cs', 'en']);
    const rok = 2026 + r.int(3);
    const kluc = druh === 'anekdota' ? `${rok}-W${String(1 + r.int(52)).padStart(2, '0')}` : `${rok}-${String(1 + r.int(12)).padStart(2, '0')}-${String(1 + r.int(28)).padStart(2, '0')}`;
    if (kluce.has(`${druh} ${jazyk} ${kluc}`)) continue;
    kluce.add(`${druh} ${jazyk} ${kluc}`);
    const ids = zaznamy.filter((z) => z['typ'] === druh).map((z) => z['id'] as string);
    rozpis.push({ druh, jazyk, kluc, id: ids.length > 0 && r.chance(0.9) ? r.pick(ids) : 'chyba', pripnute: r.chance(0.2) });
  }
  return rozpis;
}

/** Zamieša kópiu poľa (Fisher – Yates). / Shuffles a copy. */
export function zamiesaj<T>(r: Random, polozky: readonly T[]): T[] {
  const kopia = [...polozky];
  for (let i = kopia.length - 1; i > 0; i -= 1) {
    const j = r.int(i + 1);
    [kopia[i], kopia[j]] = [kopia[j] as T, kopia[i] as T];
  }
  return kopia;
}
