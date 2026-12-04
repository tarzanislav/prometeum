// Malý lexer JavaScriptu a TypeScriptu pre kontroly politiky (Strážca S2): odstráni komentáre a nič iné. Pozná reťazce,
// šablóny (aj vnorené `${…}`) a regulárne výrazy, takže „/*“ v reťazci či regexe neskryje kód medzi nimi – regulárny
// výraz nad textom to nevedel. Pri nejasnom „/“ volí výklad, ktorý text ponechá (regex, nie delenie): kontrola potom
// skôr nahlási viac, nikdy menej. Neukončený komentár, reťazec, šablóna či regex = výnimka; volajúci ju hlási ako chybu.
// Bez závislostí, lineárny čas. Zmena tohto súboru je trieda R3.
// A tiny JS/TS lexer for the policy checks: removes comments only, knows strings, templates and regex literals, and
// resolves an ambiguous "/" towards keeping text. Anything unterminated throws.

export class ChybaLexera extends Error {}

// Po týchto slovách nasleduje výraz, „/“ teda začína regex. / After these words "/" starts a regex literal.
const SLOVA_PRED_VYRAZOM = new Set([
  'return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await', 'extends',
]);
// Po „)“ týchto príkazov nasleduje príkaz – „/“ začína regex (`if (x) /a/.test(y)`). / Statement heads.
const PRIKAZY_SO_ZATVORKOU = new Set(['if', 'while', 'for', 'with']);
const KONIEC_RIADKA = /[\n\r\u2028\u2029]/;
const ZACIATOK_SLOVA = /[A-Za-z_$#\\\u0080-\uffff]/;
const CAST_SLOVA = /[A-Za-z0-9_$\\\u0080-\uffff]/;

/**
 * Vráti zdrojový text bez komentárov (blokový komentár → medzera, s koncom riadka → koniec riadka). Reťazce, šablóny
 * a regulárne výrazy ostanú bez zmeny. Neukončená konštrukcia vyhodí ChybaLexera.
 * Returns the source with comments removed; strings, templates and regex literals are kept verbatim.
 */
export function bezKomentarov(text) {
  let vystup = '';
  let i = 0;
  // Čo predchádzalo: „vyraz“ = hodnota (po nej „/“ delí), inak operátor či začiatok (po nich „/“ začína regex).
  let predchadza = 'zaciatok';
  let posledneSlovo = '';
  let poBodke = false; // slovo za „.“ je meno vlastnosti (x.of, x.if), nie kľúčové slovo / a property name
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

  while (i < text.length) {
    const z = text[i];
    const dalsi = text[i + 1];
    if (z === '/' && dalsi === '/') {
      let j = i + 2;
      while (j < text.length && !KONIEC_RIADKA.test(text[j])) j += 1;
      i = j;
      continue;
    }
    if (z === '/' && dalsi === '*') {
      const koniec = text.indexOf('*/', i + 2);
      if (koniec === -1) chyba('neukončený komentár', i);
      vystup += KONIEC_RIADKA.test(text.slice(i, koniec)) ? '\n' : ' ';
      i = koniec + 2;
      continue;
    }
    if (z === '/') {
      if (predchadza === 'vyraz') {
        vystup += z;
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
      i = j + 1;
      predchadza = 'vyraz';
      posledneSlovo = '';
      continue;
    }
    if (z === '`') {
      vystup += z;
      posledneSlovo = '';
      if (sablona(i + 1)) predchadza = 'vyraz';
      else predchadza = 'operator';
      continue;
    }
    if (z === '}' && zlozene.at(-1) === 'sablona') {
      zlozene.pop();
      if (sablona(i)) predchadza = 'vyraz';
      else predchadza = 'operator';
      continue;
    }
    if (ZACIATOK_SLOVA.test(z)) {
      let j = i + 1;
      while (j < text.length && CAST_SLOVA.test(text[j])) j += 1;
      const slovo = text.slice(i, j);
      vystup += slovo;
      i = j;
      posledneSlovo = poBodke ? '' : slovo;
      predchadza = SLOVA_PRED_VYRAZOM.has(posledneSlovo) ? 'operator' : 'vyraz';
      poBodke = false;
      continue;
    }
    if (/[0-9]/.test(z) || (z === '.' && /[0-9]/.test(dalsi ?? ''))) {
      let j = i + 1;
      while (j < text.length && /[0-9A-Za-z_.]/.test(text[j])) j += 1;
      vystup += text.slice(i, j);
      i = j;
      predchadza = 'vyraz';
      posledneSlovo = '';
      continue;
    }
    vystup += z;
    i += 1;
    if (/\s/.test(z)) continue;
    poBodke = z === '.';
    if (z === '(') {
      zatvorky.push(predchadza === 'vyraz' && PRIKAZY_SO_ZATVORKOU.has(posledneSlovo));
      predchadza = 'operator';
    } else if (z === ')') {
      // Po hlavičke príkazu nasleduje príkaz (regex), inak hodnota (delenie). / Statement head → regex allowed.
      predchadza = zatvorky.pop() === true ? 'operator' : 'vyraz';
    } else if (z === '{') {
      zlozene.push('blok');
      predchadza = 'operator';
    } else if (z === '}') {
      zlozene.pop();
      // Koniec bloku aj objektu – nejasné; regex text ponechá. / Ambiguous: prefer the reading that keeps text.
      predchadza = 'operator';
    } else if (z === ']') {
      predchadza = 'vyraz';
    } else if ((z === '+' || z === '-') && dalsi === z) {
      vystup += dalsi;
      i += 1;
      predchadza = 'vyraz';
    } else {
      predchadza = 'operator';
    }
    if (z !== ')' && z !== ']') posledneSlovo = '';
  }
  if (zlozene.includes('sablona')) chyba('neukončená šablóna', text.length);
  return vystup;
}
