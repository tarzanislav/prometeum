// Rozbor zdrojového kódu pre statický test „sieť len cez poistku“ (ADR-0020, bod 3.1). Malý lexer JavaScriptu
// a TypeScriptu oddelí kód od komentárov, reťazcov, šablón a literálov RegExp – vzory v reťazcoch a komentároch teda
// nič nespustia. Z tokenov kódu vyberie špecifikátory modulov (`import`, `export … from`, `import()`, `require()`) a
// nájde cesty do siete mimo importov: globálny objekt cez `[` či alias, `globalThis.fetch`, holý `fetch`, `WebSocket`,
// `eval`, `Function`, `process.binding`. Je to záchranná sieť proti omylom, nie proti zámerne zakrytému kódu – ten
// stráži revízia R3. / A small JS/TS lexer: module specifiers and network escapes in code tokens only.

export type DruhTokenu = 'meno' | 'retazec' | 'sablona' | 'regex' | 'cislo' | 'znak';

export interface Token {
  readonly druh: DruhTokenu;
  /** meno (s rozvinutými \u…), obsah reťazca bez úvodzoviek, znak; pri šablóne a RegExp prázdne / token text */
  readonly text: string;
  readonly riadok: number;
}

export interface Modul {
  readonly specifikator: string;
  readonly riadok: number;
  /** `import type` / `export type` – TypeScript ho pri spustení zmaže / erased at run time */
  readonly lenTyp: boolean;
}

export interface Rozbor {
  readonly moduly: readonly Modul[];
  /** porušenia v tvare „riadok: kód“ / violations as "line: code" */
  readonly porusenia: readonly string[];
}

const MENO = /(?:[\p{ID_Start}$_]|\\u[0-9A-Fa-f]{4}|\\u\{[0-9A-Fa-f]+\})(?:[\p{ID_Continue}$‌‍]|\\u[0-9A-Fa-f]{4}|\\u\{[0-9A-Fa-f]+\})*/uy;
const CISLO = /[0-9][0-9A-Za-z_.]*/y;
// Po týchto menách začína výraz – „/“ je tam RegExp, nie delenie. / After these keywords a slash starts a regex.
const PRED_VYRAZOM = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);
// Globálny objekt – len ako `meno.vlastnosť`, nikdy `[`, alias ani nebezpečná vlastnosť. / Global object names.
const GLOBALNE = new Set(['globalThis', 'global', 'self', 'window']);
const SIET = new Set(['fetch', 'WebSocket', 'EventSource', 'XMLHttpRequest', 'eval', 'Function', 'require', 'process']);
const PROCES = new Set(['binding', '_linkedBinding', 'dlopen', 'mainModule']);

function rozvinMeno(surove: string): string {
  return surove.replace(/\\u\{([0-9A-Fa-f]+)\}|\\u([0-9A-Fa-f]{4})/g, (_, dlhy: string | undefined, kratky: string | undefined) => String.fromCodePoint(Number.parseInt(dlhy ?? kratky ?? '0', 16)));
}

/** Rozloží zdroj na tokeny kódu; komentáre vynechá, reťazce a šablóny sú samostatné tokeny. / Tokenizes code. */
export function tokeny(zdroj: string): Token[] {
  const vysledok: Token[] = [];
  let i = zdroj.startsWith('#!') ? zdroj.indexOf('\n') : 0;
  if (i < 0) return vysledok;
  let riadok = 1;
  // Zásobník šablón: hĺbka zátvoriek „{“ v každej otvorenej interpolácii „${“. / Open template interpolations.
  const sablony: number[] = [];
  const pridaj = (druh: DruhTokenu, text: string): void => {
    vysledok.push({ druh, text, riadok });
  };
  const posun = (koniec: number): void => {
    for (let j = i; j < koniec; j += 1) if (zdroj[j] === '\n') riadok += 1;
    i = koniec;
  };
  /** Prečíta zvyšok šablóny po „`“ alebo „}“; skončí na „`“ alebo vstúpi do „${“. / Reads a template chunk. */
  const sablona = (): void => {
    let j = i;
    while (j < zdroj.length) {
      const znak = zdroj[j];
      if (znak === '\\') j += 2;
      else if (znak === '`') {
        posun(j + 1);
        return;
      } else if (znak === '$' && zdroj[j + 1] === '{') {
        posun(j + 2);
        sablony.push(0);
        return;
      } else j += 1;
    }
    posun(zdroj.length);
  };
  const mozeRegex = (): boolean => {
    const predosly = vysledok.at(-1);
    if (predosly === undefined) return true;
    if (predosly.druh === 'meno') return PRED_VYRAZOM.has(predosly.text);
    if (predosly.druh !== 'znak') return false;
    return predosly.text !== ')' && predosly.text !== ']';
  };
  while (i < zdroj.length) {
    const znak = zdroj[i] as string;
    const dalsi = zdroj[i + 1];
    if (/\s/.test(znak)) posun(i + 1);
    else if (znak === '/' && dalsi === '/') {
      const koniec = zdroj.indexOf('\n', i);
      posun(koniec < 0 ? zdroj.length : koniec);
    } else if (znak === '/' && dalsi === '*') {
      const koniec = zdroj.indexOf('*/', i + 2);
      posun(koniec < 0 ? zdroj.length : koniec + 2);
    } else if (znak === '"' || znak === "'") {
      let j = i + 1;
      while (j < zdroj.length && zdroj[j] !== znak && zdroj[j] !== '\n') j += zdroj[j] === '\\' ? 2 : 1;
      pridaj('retazec', zdroj.slice(i + 1, j));
      posun(Math.min(j + 1, zdroj.length));
    } else if (znak === '`') {
      pridaj('sablona', '');
      posun(i + 1);
      sablona();
    } else if (znak === '/' && mozeRegex()) {
      let j = i + 1;
      let trieda = false;
      while (j < zdroj.length && zdroj[j] !== '\n' && (trieda || zdroj[j] !== '/')) {
        if (zdroj[j] === '\\') j += 1;
        else if (zdroj[j] === '[') trieda = true;
        else if (zdroj[j] === ']') trieda = false;
        j += 1;
      }
      if (zdroj[j] !== '/') {
        // Nie je to RegExp (koniec riadka) – berie sa ako znak. / Not a regex after all.
        pridaj('znak', '/');
        posun(i + 1);
      } else {
        j += 1;
        while (j < zdroj.length && /[a-z]/.test(zdroj[j] as string)) j += 1;
        pridaj('regex', '');
        posun(j);
      }
    } else if (znak === '{') {
      if (sablony.length > 0) sablony[sablony.length - 1] = (sablony.at(-1) as number) + 1;
      pridaj('znak', znak);
      posun(i + 1);
    } else if (znak === '}' && sablony.length > 0 && sablony.at(-1) === 0) {
      // Koniec interpolácie „${…}“ – pokračuje šablóna. / The end of an interpolation; the template continues.
      sablony.pop();
      posun(i + 1);
      sablona();
    } else if (znak === '}') {
      if (sablony.length > 0) sablony[sablony.length - 1] = (sablony.at(-1) as number) - 1;
      pridaj('znak', znak);
      posun(i + 1);
    } else {
      MENO.lastIndex = i;
      const meno = MENO.exec(zdroj);
      CISLO.lastIndex = i;
      const cislo = meno ? null : CISLO.exec(zdroj);
      if (meno) {
        pridaj('meno', rozvinMeno(meno[0]));
        posun(i + meno[0].length);
      } else if (cislo) {
        pridaj('cislo', cislo[0]);
        posun(i + cislo[0].length);
      } else {
        pridaj('znak', znak);
        posun(i + 1);
      }
    }
  }
  return vysledok;
}

/** Index zátvorky, ktorá uzatvára tú na indexe `od`. / The index of the matching closing parenthesis. */
function zatvorka(t: readonly Token[], od: number): number {
  let hlbka = 0;
  for (let j = od; j < t.length; j += 1) {
    const text = t[j]?.druh === 'znak' ? t[j]?.text : '';
    if (text === '(') hlbka += 1;
    else if (text === ')') {
      hlbka -= 1;
      if (hlbka === 0) return j;
    }
  }
  return -1;
}

/**
 * Rozbor súboru: moduly (aj `import type`) a porušenia mimo importov. Biely zoznam modulov uplatní volajúci.
 * Parses a file: module specifiers and network escapes outside imports. The caller applies the whitelist.
 */
export function rozober(zdroj: string): Rozbor {
  const t = tokeny(zdroj);
  const moduly: Modul[] = [];
  const porusenia: string[] = [];
  const je = (index: number, text: string): boolean => t[index]?.druh !== 'retazec' && t[index]?.druh !== 'sablona' && t[index]?.text === text;
  const retazec = (index: number): string | null => (t[index]?.druh === 'retazec' ? (t[index] as Token).text : null);
  // `from 'x'` po `import …` alebo `export … ` – prvý reťazec príkazu musí byť hneď po `from`. / Finds `from 'x'`.
  const odKial = (od: number): number => {
    for (let j = od; j < t.length && !je(j, ';'); j += 1) if (t[j]?.druh === 'retazec') return je(j - 1, 'from') ? j : -1;
    return -1;
  };
  t.forEach((token, i) => {
    if (token.druh !== 'meno' || je(i - 1, '.')) return;
    const kde = token.riadok;
    // Kľúč objektu či vlastnosť v type („{ fetch: … }“, „fetch?: …“) nie je volanie. / An object or type key.
    const kluc = (je(i - 1, '{') || je(i - 1, ',') || je(i - 1, ';')) && (je(i + 1, ':') || (je(i + 1, '?') && je(i + 2, ':')));
    if (kluc) return;
    if (token.text === 'import') {
      if (je(i + 1, '.')) return;
      if (je(i + 1, '(')) {
        const prvy = retazec(i + 2);
        if (prvy !== null && (je(i + 3, ')') || je(i + 3, ','))) moduly.push({ specifikator: prvy, riadok: kde, lenTyp: false });
        else {
          // import(String(new URL('…', import.meta.url))) – relatívna cesta ako pri statickom importe. / Relative URL.
          const vzor = ['String', '(', 'new', 'URL', '(', null, ',', 'import', '.', 'meta', '.', 'url', ')', ')', ')'];
          const url = retazec(i + 7);
          if (url !== null && vzor.every((text, k) => text === null || je(i + 2 + k, text))) moduly.push({ specifikator: url, riadok: kde, lenTyp: false });
          else porusenia.push(`${kde}: dynamickyImportBezRetazca`);
        }
        return;
      }
      const priamo = retazec(i + 1);
      if (priamo !== null) {
        moduly.push({ specifikator: priamo, riadok: kde, lenTyp: false });
        return;
      }
      const lenTyp = je(i + 1, 'type') && !je(i + 2, 'from') && !je(i + 2, ',') && !je(i + 2, '=');
      const j = odKial(i + 1);
      if (j < 0) porusenia.push(`${kde}: importBezModulu`);
      else moduly.push({ specifikator: retazec(j) as string, riadok: kde, lenTyp });
    } else if (token.text === 'export') {
      const lenTyp = je(i + 1, 'type');
      const od = lenTyp ? i + 2 : i + 1;
      if (!je(od, '*') && !je(od, '{')) return;
      const j = odKial(od);
      if (j >= 0) moduly.push({ specifikator: retazec(j) as string, riadok: kde, lenTyp });
    } else if (token.text === 'require') {
      const prvy = retazec(i + 2);
      if (je(i + 1, '(') && prvy !== null && je(i + 3, ')')) moduly.push({ specifikator: prvy, riadok: kde, lenTyp: false });
      else porusenia.push(`${kde}: require`);
    } else if (GLOBALNE.has(token.text)) {
      const vlastnost = t[i + 2];
      if (!je(i + 1, '.') || vlastnost?.druh !== 'meno' || SIET.has(vlastnost.text)) porusenia.push(`${kde}: globalnyObjekt`);
    } else if (token.text === 'process') {
      const vlastnost = t[i + 2];
      if (!je(i + 1, '.') || vlastnost?.druh !== 'meno' || PROCES.has(vlastnost.text)) porusenia.push(`${kde}: process`);
    } else if (SIET.has(token.text)) {
      // Definícia metódy „fetch(request, env, ctx) {“ vo vstupe Workera nie je volanie. / A method definition.
      const koniec = je(i + 1, '(') ? zatvorka(t, i + 1) : -1;
      const metoda = token.text === 'fetch' && (je(i - 1, '{') || je(i - 1, ',') || je(i - 1, '}') || je(i - 1, 'async')) && koniec > 0 && (je(koniec + 1, '{') || je(koniec + 1, ':'));
      if (!metoda) porusenia.push(`${kde}: ${token.text}`);
    }
  });
  return { moduly, porusenia };
}
