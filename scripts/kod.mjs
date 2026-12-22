// Zakázané API v kóde balíkov (CLAUDE.md 2.4, ADR-0018 dodatok, K3-N10) – čisté funkcie pre scripts/check-policy.mjs.
// Regulárny výraz nad textom videl len `eval(` a `document.write`; tu sa čítajú tokeny z lexera, takže nerozhoduje
// tvar volania: `(0, eval)(s)`, `eval?.(s)`, `const F = Function`, `globalThis['ev' + 'al']`, `el['inner' + 'HTML']`,
// `d['write']` aj `[].constructor.constructor` skončia rovnako. Meno poskladané až za behu (premenná, `join`,
// `fromCharCode`) sa zo zdroja vyčítať nedá – kontrola chráni pred omylom, zámer zastaví CSP a revízia R3.
// Forbidden APIs found on lexer tokens instead of text, with constant strings folded. Names built at run time are out
// of reach: a guard against mistakes, not a security boundary. Risk class R3.
import { spojRetazce, tokeny } from './lexer.mjs';

// Mená zakázané ako slovo kdekoľvek (volanie, prezývka, vlastnosť) aj ako celý reťazec. / Banned words and strings.
const MENA = new Set(['eval', 'Function', 'innerHTML', 'outerHTML', 'insertAdjacentHTML']);
// document.write(ln): prezývku dokumentu (`const d = document`) bez analýzy typov nespoznáme, preto je slovo zakázané
// celé; ako reťazec len v hranatých zátvorkách („write“ môže byť bežný údaj). / Banned as a word or a computed key.
const PISANIE = new Set(['write', 'writeln']);

const znak = (token, text) => token?.druh === 'znak' && token.text === text;
const vZatvorkach = (zoznam, i) => znak(zoznam[i - 1], '[') && znak(zoznam[i + 1], ']');

function prejdi(zoznam, nahlas) {
  for (const [i, token] of zoznam.entries()) {
    const { druh, hodnota } = token;
    if (druh !== 'slovo' && druh !== 'retazec') continue;
    const slovo = druh === 'slovo';
    if (MENA.has(hodnota)) nahlas(token, hodnota);
    else if (PISANIE.has(hodnota) && (slovo || vZatvorkach(zoznam, i))) nahlas(token, `document.${hodnota}`);
    // `x.constructor` je prezývka Function; `constructor(` v tele triedy je v poriadku. / An alias of Function.
    else if (hodnota === 'constructor' && (slovo ? znak(zoznam[i - 1], '.') || !znak(zoznam[i + 1], '(') : vZatvorkach(zoznam, i))) {
      nahlas(token, 'constructor (prezývka Function)');
    }
  }
}

/**
 * Zakázané API v zdrojovom texte: zoznam `{ riadok, meno }` bez opakovania. Nerozložiteľný kód vyhodí ChybaLexera.
 * Forbidden APIs in a source text; unparsable code throws.
 */
export function zakazaneApi(text) {
  const najdene = new Map();
  const nahlas = (token, meno) => {
    if (!najdene.has(meno)) najdene.set(meno, token.pozicia);
  };
  const surove = tokeny(text);
  prejdi(surove, nahlas);
  prejdi(spojRetazce(surove), nahlas);
  return [...najdene].map(([meno, pozicia]) => ({ riadok: text.slice(0, pozicia).split('\n').length, meno }));
}
