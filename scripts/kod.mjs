// Zakázané API v kóde balíkov (CLAUDE.md 2.4, ADR-0018 dodatok, K3-N10) – čisté funkcie pre scripts/check-policy.mjs.
// Regulárny výraz nad textom videl len `eval(` a `document.write`; tu sa čítajú tokeny z lexera, takže nerozhoduje
// tvar volania: `(0, eval)(s)`, `eval?.(s)`, `const F = Function`, `globalThis['ev' + 'al']`, `el['inner' + 'HTML']`,
// `d['write']` aj `[].constructor.constructor` skončia rovnako. Meno poskladané až za behu (premenná, `join`,
// `fromCharCode`) sa zo zdroja vyčítať nedá – kontrola chráni pred omylom, zámer zastaví CSP a revízia R3.
// Forbidden APIs found on lexer tokens instead of text, with constant strings folded. Names built at run time are out
// of reach: a guard against mistakes, not a security boundary. Risk class R3.
import { spojRetazce, tokeny } from './lexer.mjs';

// Mená zakázané ako slovo kdekoľvek (volanie, prezývka, vlastnosť) aj ako celý reťazec. / Banned words and strings.
const MENA = new Set([
  'eval', 'Function', 'innerHTML', 'outerHTML', 'insertAdjacentHTML',
  'setHTMLUnsafe', 'parseHTMLUnsafe', 'createContextualFragment', 'parseFromString', // text → HTML inou cestou (O-3)
]);
// srcdoc je text → HTML ako vlastnosť či atribút; ako obyčajný údaj ho má zoznam zakázaných atribútov brány tlače.
// Banned as a property, a computed key and an attribute name; as plain data the print gate lists it.
const ATRIBUTY = new Set(['srcdoc']);
// document.write(ln): prezývku dokumentu (`const d = document`) bez analýzy typov nespoznáme, preto je slovo zakázané
// celé; ako reťazec len v hranatých zátvorkách („write“ môže byť bežný údaj). / Banned as a word or a computed key.
const PISANIE = new Set(['write', 'writeln']);

// Časovač s textom namiesto funkcie text vykoná ako eval. / A timer given a string runs it like eval.
const CASOVACE = new Set(['setTimeout', 'setInterval']);
// Dynamický import() (aj import.defer, import.source) vie načítať kód z adresy či z `data:`. Výnimky sú presné volania
// v laboratóriu, ktoré beží len v Node.js a do Workera sa nedostane. / Dynamic import: two exact Laboratory calls only.
export const DYNAMICKE_IMPORTY = new Map([
  ['packages/laboratorium/src/ciel.ts', "import(String(new URL('../../../scripts/retazec.mjs', import.meta.url)))"],
  ['packages/laboratorium/src/poistka.ts', "import('wrangler')"],
]);
const FAZY_IMPORTU = new Set(['defer', 'source']);

const znak = (token, text) => token?.druh === 'znak' && token.text === text;
const vZatvorkach = (zoznam, i) => znak(zoznam[i - 1], '[') && znak(zoznam[i + 1], ']');

// Začína sa na `i` volanie, ktorého prvý parameter je text či šablóna? / Is this a call whose first argument is text?
function textAkoPrvy(zoznam, i) {
  let j = i;
  if (znak(zoznam[j], '?') && znak(zoznam[j + 1], '.')) j += 2;
  if (!znak(zoznam[j], '(')) return false;
  while (znak(zoznam[j], '(')) j += 1;
  return zoznam[j]?.druh === 'retazec' || zoznam[j]?.druh === 'sablona';
}

// Dynamický import, ktorý nie je povoleným volaním súboru (porovnávajú sa tokeny). / Dynamic imports not on the list.
function prejdiImporty(zoznam, povolene, nahlas) {
  for (const [i, token] of zoznam.entries()) {
    if (token.druh !== 'slovo' || token.text !== 'import') continue;
    // `x.import(…)` je metóda, `...import(…)` nie: rozbalenie sú tri bodky (D-5). / A method call, not a spread.
    if (znak(zoznam[i - 1], '.') && !znak(zoznam[i - 2], '.')) continue;
    const faza = znak(zoznam[i + 1], '.') && FAZY_IMPORTU.has(zoznam[i + 2]?.text);
    if (!znak(zoznam[i + (faza ? 3 : 1)], '(')) continue;
    if (povolene.length > 0 && povolene.every((t, k) => zoznam[i + k]?.druh === t.druh && zoznam[i + k].text === t.text)) continue;
    nahlas(token, 'dynamický import()');
  }
}

function prejdi(zoznam, nahlas) {
  for (const [i, token] of zoznam.entries()) {
    const { druh, hodnota } = token;
    if (druh !== 'slovo' && druh !== 'retazec') continue;
    const slovo = druh === 'slovo';
    if (MENA.has(hodnota)) nahlas(token, hodnota);
    else if (PISANIE.has(hodnota) && (slovo || vZatvorkach(zoznam, i))) nahlas(token, `document.${hodnota}`);
    else if (ATRIBUTY.has(hodnota) && (slovo || vZatvorkach(zoznam, i) || (znak(zoznam[i - 1], '(') && znak(zoznam[i + 1], ',')))) nahlas(token, hodnota);
    else if (CASOVACE.has(hodnota) && (slovo || vZatvorkach(zoznam, i)) && textAkoPrvy(zoznam, i + (slovo ? 1 : 2))) nahlas(token, `${hodnota} s textom`);
    // `x.constructor` je prezývka Function; `constructor(` v tele triedy je v poriadku. / An alias of Function.
    else if (hodnota === 'constructor' && (slovo ? znak(zoznam[i - 1], '.') || !znak(zoznam[i + 1], '(') : vZatvorkach(zoznam, i))) {
      nahlas(token, 'constructor (prezývka Function)');
    }
  }
}

/**
 * Zakázané API v zdrojovom texte: zoznam `{ riadok, meno }` bez opakovania. Nerozložiteľný kód vyhodí ChybaLexera.
 * `path` (od koreňa) určuje povolený dynamický import. / Forbidden APIs in a source text; unparsable code throws.
 */
export function zakazaneApi(text, path = '') {
  const najdene = new Map();
  const nahlas = (token, meno) => {
    if (!najdene.has(meno)) najdene.set(meno, token.pozicia);
  };
  const surove = tokeny(text);
  prejdiImporty(surove, tokeny(DYNAMICKE_IMPORTY.get(path) ?? ''), nahlas);
  prejdi(surove, nahlas);
  prejdi(spojRetazce(surove), nahlas);
  return [...najdene].map(([meno, pozicia]) => ({ riadok: text.slice(0, pozicia).split('\n').length, meno }));
}
