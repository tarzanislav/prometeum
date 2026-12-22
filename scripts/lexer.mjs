// Malý lexer JavaScriptu a TypeScriptu pre kontroly politiky (Strážca S2): odstráni komentáre a nič iné. Pozná reťazce,
// šablóny (aj vnorené `${…}`) a regulárne výrazy, takže „/*“ v reťazci či regexe neskryje kód medzi nimi – regulárny
// výraz nad textom to nevedel. „/“ nikdy neodhaduje: zlý odhad v ktoromkoľvek smere rozladí lexer voči reťazcom a „/*“
// v reťazci potom skryje kód (Strážca R3-N1). Delí len po tokene, ktorý isto končí výraz (meno, ktoré nie je vyhradené
// slovo, `this`, `super`, literál, „]“, „)“ mimo hlavičky príkazu, príponové `++`/`--` a TS `x!`); regex začína len po
// tokene, ktorý isto čaká výraz (začiatok, operátor, interpunkcia, vyhradené slovo, hlavička príkazu, predponové
// `++`/`--`). Inak – po „}“, `of`, `as`/`satisfies` a type za nimi, „>“ mimo „=>“, slovách vyhradených len v strict
// režime – je „/“ chyba („uzátvorkuj“). Hashbang na začiatku je komentár, komentár HTML (`<!--`, `-->`) je chyba.
// Escape `\u…` v menách rozvinie, takže `\u0065val` je vo výstupe `eval`. Neukončený komentár, reťazec, šablóna či
// regex = výnimka; volajúci ju hlási ako chybu. Bez závislostí, lineárny čas. Zmena tohto súboru je trieda R3.
// A tiny JS/TS lexer for the policy checks: removes comments only, knows strings, templates and regex literals,
// never guesses an ambiguous "/" (it throws) and unescapes \u… in identifiers. Anything unterminated throws.
// tokeny() vracia ten istý rozbor ako zoznam tokenov a spojRetazce() v ňom zloží konštantné reťazce ('a' + 'b') –
// pravidlá nad menami (scripts/kod.mjs, scripts/len-citanie.mjs) tak nevidia len holý text. / Tokens of the same pass.

export class ChybaLexera extends Error {}

// Po týchto slovách nasleduje výraz (alebo nič, čo by „/“ delilo), „/“ teda začína regex: slová vyhradené vždy, okrem
// hodnôt `this`, `super`, `null`, `true`, `false` (Strážca R2-N1: chýbalo napr. `default`).
// After these always-reserved words "/" starts a regex literal (value keywords excluded).
const SLOVA_PRED_VYRAZOM = new Set([
  'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete', 'do', 'else', 'enum', 'export',
  'extends', 'finally', 'for', 'function', 'if', 'import', 'in', 'instanceof', 'new', 'return', 'switch', 'throw', 'try',
  'typeof', 'var', 'void', 'while', 'with',
]);
// Po týchto slovách je „/“ nejasné – chyba (Strážca R3-N1): `of`, `as`, `satisfies` môžu byť aj mená; slová vyhradené
// len v strict režime sú v skripte (.cjs) mená (`var package = 1; package / 2`). / After these words "/" is ambiguous.
const SLOVA_NEJASNE = new Set([
  'of', 'as', 'satisfies', 'await', 'yield', 'let', 'static', 'implements', 'interface', 'package', 'private', 'protected', 'public',
]);
// Za `as`/`satisfies` ide typ – „/“ hneď za ním je tiež nejasné (`5 as const / 1`). / The type after as/satisfies.
const PRED_TYPOM = new Set(['as', 'satisfies']);
// Po „)“ týchto príkazov nasleduje príkaz – „/“ začína regex (`if (x) /a/.test(y)`). / Statement heads.
const PRIKAZY_SO_ZATVORKOU = new Set(['if', 'while', 'for', 'with']);
const KONIEC_RIADKA = /[\n\r\u2028\u2029]/;
const ZACIATOK_SLOVA = /[A-Za-z_$#\\\u0080-\uffff]/;
const CAST_SLOVA = /[A-Za-z0-9_$\\\u0080-\uffff]/;
// Escape v mene: \uXXXX alebo \u{X…}; rozvinutý znak musí patriť do mena. / An identifier escape and its result.
const ESCAPE_MENA = /\\u(?:([0-9A-Fa-f]{4})|\{([0-9A-Fa-f]{1,6})\})/y;
const ZNAK_MENA = /^[\p{ID_Continue}$\u200C\u200D]$/u;

/**
 * Vráti zdrojový text bez komentárov (blokový komentár → medzera, s koncom riadka → koniec riadka). Reťazce, šablóny
 * a regulárne výrazy ostanú bez zmeny; escape `\u…` v menách sa rozvinie (`rozvinutMena: false` ich ponechá – T34 ich
 * zakazuje všade). Neukončená konštrukcia či neplatný escape v mene vyhodí ChybaLexera.
 * Returns the source with comments removed; strings, templates and regex literals are kept verbatim, identifier
 * escapes are unescaped unless `rozvinutMena` is false.
 */
export function bezKomentarov(text, { rozvinutMena = true } = {}) {
  return rozober(text, rozvinutMena, null);
}

// Rozbor s voliteľným odberom tokenov: token(druh, text, začiatok). / One pass; an optional token callback.
function rozober(text, rozvinutMena, token) {
  let vystup = '';
  let i = 0;
  // Čo predchádzalo: „vyraz“ = hodnota (po nej „/“ delí), inak operátor či začiatok (po nich „/“ začína regex).
  let predchadza = 'zaciatok';
  let posledneSlovo = '';
  let predposledneSlovo = ''; // `for await (`, typ za `as` / for `for await (` and the type after `as`
  let riadokPrazdny = true; // na riadku zatiaľ len medzery a komentáre (pre `-->`) / only blanks so far on this line
  let poBodke = false; // slovo za „.“ je meno vlastnosti (x.of, x.if), nie kľúčové slovo / a property name
  // Od posledného tokenu bol koniec riadka: `a⏎++b` je predponové `++` (ASI), nie príponové. / A line break since.
  let novyRiadok = false;
  const zatvorky = []; // pre každú „(“: či ide o hlavičku príkazu if/while/for/with
  const zlozene = []; // pre každú „{“: 'blok' alebo 'sablona' (`${`)

  const chyba = (co, kde) => {
    const riadok = text.slice(0, kde).split('\n').length;
    throw new ChybaLexera(`${co} (riadok ${riadok})`);
  };

  // Číta šablónu od i (za „`“ alebo za „}“ substitúcie); vráti true, ak skončila „`“, false pri „${“.
  const sablona = (od) => {
    let j = od;
    while (j < text.length) {
      const z = text[j];
      if (z === '\\') j += 2;
      else if (z === '`') {
        vystup += text.slice(od, j + 1);
        i = j + 1;
        return true;
      } else if (z === '$' && text[j + 1] === '{') {
        vystup += text.slice(od, j + 2);
        i = j + 2;
        zlozene.push('sablona');
        return false;
      } else j += 1;
    }
    return chyba('neukončená šablóna', od);
  };

  // Hashbang na začiatku súboru (aj za BOM) je komentár (ako v JavaScripte). / A leading hashbang is a comment.
  if (text.startsWith('#!') || text.startsWith('\uFEFF#!')) {
    while (i < text.length && !KONIEC_RIADKA.test(text[i])) i += 1;
  }
  while (i < text.length) {
    const z = text[i];
    const dalsi = text[i + 1];
    // V skripte (.cjs) sú `<!--` a `-->` na začiatku riadka komentáre – lexer ich nevykladá, odmietne ich.
    // In scripts these are comments; the lexer refuses them instead of guessing.
    if (text.startsWith('<!--', i) || (riadokPrazdny && text.startsWith('-->', i))) chyba('komentár HTML (<!-- či -->) – v skripte je to komentár', i);
    if (z === '/' && dalsi === '/') {
      let j = i + 2;
      while (j < text.length && !KONIEC_RIADKA.test(text[j])) j += 1;
      i = j;
      continue;
    }
    if (z === '/' && dalsi === '*') {
      const koniec = text.indexOf('*/', i + 2);
      if (koniec === -1) chyba('neukončený komentár', i);
      const riadky = KONIEC_RIADKA.test(text.slice(i, koniec));
      vystup += riadky ? '\n' : ' ';
      novyRiadok ||= riadky;
      riadokPrazdny ||= riadky;
      i = koniec + 2;
      continue;
    }
    if (/\s/.test(z)) {
      vystup += z;
      i += 1;
      const koniecRiadka = KONIEC_RIADKA.test(z);
      novyRiadok ||= koniecRiadka;
      riadokPrazdny ||= koniecRiadka;
      continue;
    }
    riadokPrazdny = false;
    const poNovomRiadku = novyRiadok;
    novyRiadok = false;
    if (z === '/') {
      if (predchadza === 'nejasne') chyba('nejasné „/“ (delenie či regulárny výraz?) – uzátvorkuj výraz', i);
      if (predchadza === 'vyraz') {
        vystup += z;
        token?.('znak', z, i);
        i += 1;
        predchadza = 'operator';
        continue;
      }
      let j = i + 1;
      let trieda = false;
      for (;;) {
        if (j >= text.length || KONIEC_RIADKA.test(text[j])) chyba('neukončený regulárny výraz', i);
        const c = text[j];
        if (c === '\\') {
          if (j + 1 >= text.length || KONIEC_RIADKA.test(text[j + 1])) chyba('neukončený regulárny výraz', i);
          j += 2;
          continue;
        }
        if (c === '[') trieda = true;
        else if (c === ']') trieda = false;
        else if (c === '/' && !trieda) break;
        j += 1;
      }
      j += 1;
      while (j < text.length && CAST_SLOVA.test(text[j])) j += 1;
      vystup += text.slice(i, j);
      token?.('regex', text.slice(i, j), i);
      i = j;
      predchadza = 'vyraz';
      posledneSlovo = '';
      continue;
    }
    if (z === "'" || z === '"') {
      let j = i + 1;
      for (;;) {
        if (j >= text.length) chyba('neukončený reťazec', i);
        const c = text[j];
        // „\“ + koniec riadka je pokračovanie reťazca (aj CRLF). / A backslash-newline continues the string.
        if (c === '\\') j += text[j + 1] === '\r' && text[j + 2] === '\n' ? 3 : 2;
        else if (c === z) break;
        else if (c === '\n' || c === '\r') chyba('neukončený reťazec', i);
        else j += 1;
      }
      vystup += text.slice(i, j + 1);
      token?.('retazec', text.slice(i, j + 1), i);
      i = j + 1;
      predchadza = 'vyraz';
      posledneSlovo = '';
      continue;
    }
    if (z === '`') {
      const zaciatok = i;
      vystup += z;
      posledneSlovo = '';
      // Šablóna bez `${…}` je konštanta (retazec), inak len časť šablóny. / A template without substitutions is constant.
      const cela = sablona(i + 1);
      token?.(cela ? 'retazec' : 'sablona', text.slice(zaciatok, i), zaciatok);
      predchadza = cela ? 'vyraz' : 'operator';
      continue;
    }
    if (z === '}' && zlozene.at(-1) === 'sablona') {
      const zaciatok = i;
      zlozene.pop();
      predchadza = sablona(i) ? 'vyraz' : 'operator';
      token?.('sablona', text.slice(zaciatok, i), zaciatok);
      continue;
    }
    if (ZACIATOK_SLOVA.test(z)) {
      // Meno s rozvinutými escape `\u…` – `\u0065val` nesmie obísť hľadanie `eval` (Strážca R2-N1). / Unescaped name.
      let slovo = z === '#' ? z : '';
      let j = z === '#' ? i + 1 : i;
      while (j < text.length && CAST_SLOVA.test(text[j])) {
        if (text[j] !== '\\') {
          slovo += text[j];
          j += 1;
          continue;
        }
        ESCAPE_MENA.lastIndex = j;
        const escape = ESCAPE_MENA.exec(text);
        const kod = escape ? Number.parseInt(escape[1] ?? escape[2], 16) : -1;
        if (kod < 0 || kod > 0x10ffff || !ZNAK_MENA.test(String.fromCodePoint(kod))) chyba('neplatný escape v mene', j);
        slovo += rozvinutMena ? String.fromCodePoint(kod) : escape[0];
        j += escape[0].length;
      }
      vystup += slovo;
      token?.('slovo', slovo, i);
      i = j;
      predposledneSlovo = posledneSlovo;
      posledneSlovo = poBodke ? '' : slovo;
      if (SLOVA_NEJASNE.has(posledneSlovo) || PRED_TYPOM.has(predposledneSlovo)) predchadza = 'nejasne';
      else predchadza = SLOVA_PRED_VYRAZOM.has(posledneSlovo) ? 'operator' : 'vyraz';
      poBodke = false;
      continue;
    }
    if (/[0-9]/.test(z) || (z === '.' && /[0-9]/.test(dalsi ?? ''))) {
      let j = i + 1;
      while (j < text.length && /[0-9A-Za-z_.]/.test(text[j])) j += 1;
      vystup += text.slice(i, j);
      token?.('cislo', text.slice(i, j), i);
      i = j;
      predchadza = 'vyraz';
      posledneSlovo = '';
      continue;
    }
    vystup += z;
    token?.('znak', z, i);
    i += 1;
    poBodke = z === '.';
    if (z === '(') {
      zatvorky.push(PRIKAZY_SO_ZATVORKOU.has(posledneSlovo) || (posledneSlovo === 'await' && predposledneSlovo === 'for'));
      predchadza = 'operator';
    } else if (z === ')') {
      // Po hlavičke príkazu nasleduje príkaz (regex), inak hodnota (delenie). / Statement head → regex allowed.
      predchadza = zatvorky.pop() === true ? 'operator' : 'vyraz';
    } else if (z === '{') {
      zlozene.push('blok');
      predchadza = 'operator';
    } else if (z === '}') {
      zlozene.pop();
      // Koniec bloku aj objektu – nejasné: „/“ za ním je chyba, nie odhad (R3-N1). / Ambiguous: a following "/" throws.
      predchadza = 'nejasne';
    } else if (z === ']') {
      predchadza = 'vyraz';
    } else if ((z === '+' || z === '-') && dalsi === z) {
      // Príponové `a++` (hodnota na tom istom riadku) je hodnota – „/“ za ním delí. Predponové `++/[/*]/.x` (po
      // operátore, kľúčovom slove či novom riadku) čaká operand – „/“ za ním začína regex (Strážca R2-N1).
      // Postfix after a value on the same line keeps a value; a prefix operator expects an operand (regex).
      vystup += dalsi;
      token?.('znak', dalsi, i);
      i += 1;
      // Za nejasným slovom či „}“ ostáva nejasné aj príponové `of++` (Strážca R3-N1b). / Stays ambiguous after one.
      predchadza = poNovomRiadku ? 'operator' : predchadza === 'vyraz' || predchadza === 'nejasne' ? predchadza : 'operator';
    } else if (z === '!' && dalsi !== '=' && (predchadza === 'vyraz' || predchadza === 'nejasne') && !poNovomRiadku) {
      // TS `x!` (nie null) – hodnota, „/“ za ním delí; `of!` či `{…}!` ostávajú nejasné (R3-N1b).
      // A TS non-null assertion keeps the previous state: a value stays a value, an ambiguous token stays ambiguous.
    } else if (z === '>' && text[i - 2] !== '=') {
      predchadza = 'nejasne'; // porovnanie či koniec typových argumentov `<…>` / a comparison or the end of type arguments
    } else {
      predchadza = 'operator';
    }
    if (z !== ')' && z !== ']') posledneSlovo = '';
  }
  if (zlozene.includes('sablona')) chyba('neukončená šablóna', text.length);
  return vystup;
}

// Escape v reťazci: \u{…}, \uXXXX, \xXX, osmičkový, pokračovanie riadka a jednoznakový. / String escapes.
const ESCAPE_RETAZCA = /\\(?:u\{([0-9A-Fa-f]+)\}|u([0-9A-Fa-f]{4})|x([0-9A-Fa-f]{2})|([0-7]{1,3})|(\r\n|[\s\S]))/g;
const JEDNOZNAKOVE = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', '\n': '', '\r': '', '\r\n': '', '\u2028': '', '\u2029': '' };

/** Hodnota literálu (s úvodzovkami či „`“ na krajoch) po rozvinutí escape. / The value of a string literal. */
export function hodnotaRetazca(literal) {
  return literal.slice(1, -1).replace(ESCAPE_RETAZCA, (_, zlozeny, u, x, osmickovy, znak) => {
    if (znak !== undefined) return JEDNOZNAKOVE[znak] ?? znak;
    const kod = osmickovy === undefined ? Number.parseInt(zlozeny ?? u ?? x, 16) : Number.parseInt(osmickovy, 8);
    return kod <= 0x10ffff ? String.fromCodePoint(kod) : '';
  });
}

/**
 * Tokeny zdrojového textu bez komentárov: `{ druh, text, hodnota, pozicia }`; druh je slovo (escape rozvinuté),
 * retazec (aj šablóna bez `${…}`), sablona (časť so substitúciou), regex, cislo a znak (po jednom). `hodnota` je pri
 * reťazci jeho obsah, inak text. / Tokens without comments; string tokens carry their unescaped value.
 */
export function tokeny(text) {
  const vysledok = [];
  rozober(text, true, (druh, usek, pozicia) => {
    vysledok.push({ druh, text: usek, hodnota: druh === 'retazec' ? hodnotaRetazca(usek) : usek, pozicia });
  });
  return vysledok;
}

const jeZnak = (token, znak) => token?.druh === 'znak' && token.text === znak;
// Zátvorka za hodnotou je volanie – `f('a')` ani `x.delete('a')` sa neskladá, `return ('a')` áno. / A call, not a group.
const jeVolanie = (token, pred) => {
  if (token === undefined) return false;
  if (token.druh === 'slovo') return jeZnak(pred, '.') || !SLOVA_PRED_VYRAZOM.has(token.text);
  return token.druh !== 'znak' || token.text === ')' || token.text === ']';
};

/**
 * Zloží konštantné reťazce: `'inner' + 'HTML'`, `('ev' + 'al')` aj vnorené zátvorky budú jeden token. Premenné ani
 * volania nevyhodnocuje. Lineárny čas (každý token raz dnu, raz von). / Folds constant string concatenation.
 */
export function spojRetazce(zoznam) {
  const von = [];
  const pridaj = (token) => {
    if (token.druh === 'retazec' && jeZnak(von.at(-1), '+') && von.at(-2)?.druh === 'retazec') {
      von.pop();
      const lavy = von.pop();
      von.push({ ...lavy, hodnota: lavy.hodnota + token.hodnota });
    } else von.push(token);
  };
  for (const token of zoznam) {
    if (jeZnak(token, ')') && von.at(-1)?.druh === 'retazec' && jeZnak(von.at(-2), '(') && !jeVolanie(von.at(-3), von.at(-4))) {
      const vnutro = von.pop();
      von.pop();
      pridaj(vnutro);
    } else pridaj(token);
  }
  return von;
}
