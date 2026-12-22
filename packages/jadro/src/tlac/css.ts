// Jedno spoločné čítanie CSS pre bránu tlače (checkCss) aj kontrolu site/assets (checkStaticCss) – ADR-0016, bod 7.
// Číta CSS po znakoch tak ako prehliadač (CSS Syntax 3): komentár v reťazci nie je komentár, reťazec v komentári nie
// je reťazec a `url(…)` je celok, v ktorom `/*` nič nezačína. Kde by sa prehliadače či verzie normy mohli rozísť,
// čítanie skončí chybou – volajúci taký súbor odmietne. Lineárny čas: každý znak sa prečíta raz.
// The one CSS reader shared by the print gate and the static-site check. It walks the text the way a browser does
// (strings, comments, url(…) as one token) and stops with an error wherever the reading is in doubt. Linear time.

/**
 * `znak` – riadiaci znak (aj CR a FF) či osamelá polovica páru; `komentar`, `retazec` – bez konca (reťazec aj s novým
 * riadkom); `escape` – „\“ mimo reťazca; `url` – adresa, ktorú nevieme prečítať celú; `html` – „<!--“ či „-->“.
 * Reading errors: control characters, unterminated comments and strings, escapes, unreadable url(), HTML comments.
 */
export type ChybaCss = 'znak' | 'komentar' | 'retazec' | 'escape' | 'url' | 'html';

export interface PrecitaneCss {
  /** Prázdne = CSS je prečítané celé; inak sa zvyšok za chybou nečítal a súbor treba odmietnuť. / Empty = all read. */
  readonly chyby: readonly ChybaCss[];
  /** Kód malými písmenami: komentár → medzera, reťazec → `""`, adresa → `url()`. / Code without comments and values. */
  readonly kod: string;
  /** Obsah reťazcov mimo `url(…)`, bez úvodzoviek. / Contents of strings outside url(). */
  readonly retazce: readonly string[];
  /** Obsah každého `url(…)`, bez medzier a úvodzoviek na okraji. / The target of every url(). */
  readonly adresy: readonly string[];
  /** Mená pravidiel za „@“ malými písmenami; samotný „@“ = prázdne meno. / At-rule names. */
  readonly pravidla: readonly string[];
}

// Riadiace znaky okrem tabulátora a LF; CR a FF sú pre prehliadač nový riadok. / CR and FF are newlines in CSS.
const ZAKAZANY_ZNAK = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/;
// Výrazy s príznakom `y` čítajú len od danej pozície, každý znak raz. / Sticky: they read on from one position.
const MENO = /[-\w\u0080-\uFFFF]+/y;
const OSTATNE = /[^-\w\u0080-\uFFFF"'\\/<]+/y;
const MEDZERY = /[ \t\n\r\f]*/y;
// Adresa bez úvodzoviek: bez medzier, úvodzoviek, zátvoriek, „\“ a riadiacich znakov. / An unquoted url() target.
const ADRESA = /[^\s"'()\\\u0000-\u001F\u007F-\u009F]*/y;

/** Najdlhšia zhoda od pozície `od` (aj prázdna). / The longest match at a position, possibly empty. */
function od(vyraz: RegExp, css: string, pozicia: number): string {
  vyraz.lastIndex = pozicia;
  return vyraz.exec(css)?.[0] ?? '';
}

const novyRiadok = (znak: string): boolean => znak === '\n' || znak === '\r' || znak === '\f';

/** Pozícia koncovej úvodzovky; −1 bez konca, s novým riadkom či s „\“ pred ním. / The closing quote, or −1. */
function koniecRetazca(css: string, zaciatok: number): number {
  const uvodzovka = css.charAt(zaciatok);
  for (let i = zaciatok + 1; i < css.length; i += 1) {
    const znak = css.charAt(i);
    if (znak === uvodzovka) return i;
    if (novyRiadok(znak)) return -1;
    if (znak === '\\') {
      i += 1;
      if (novyRiadok(css.charAt(i))) return -1;
    }
  }
  return -1;
}

/** Prečíta CSS; nikdy nevyhodí výnimku. / Reads CSS; never throws. */
export function citajCss(css: string): PrecitaneCss {
  const chyby: ChybaCss[] = !css.isWellFormed() || ZAKAZANY_ZNAK.test(css) ? ['znak'] : [];
  const kod: string[] = [];
  const retazce: string[] = [];
  const adresy: string[] = [];
  const pravidla: string[] = [];
  const hotovo = (chyba?: ChybaCss): PrecitaneCss => {
    if (chyba !== undefined) chyby.push(chyba);
    return { chyby, kod: kod.join(''), retazce, adresy, pravidla };
  };
  let i = 0;
  while (i < css.length) {
    const znak = css.charAt(i);
    if (css.startsWith('/*', i)) {
      const koniec = css.indexOf('*/', i + 2);
      if (koniec === -1) return hotovo('komentar');
      kod.push(' ');
      i = koniec + 2;
      continue;
    }
    if (znak === '"' || znak === "'") {
      const koniec = koniecRetazca(css, i);
      if (koniec === -1) return hotovo('retazec');
      retazce.push(css.slice(i + 1, koniec));
      kod.push('""');
      i = koniec + 1;
      continue;
    }
    if (znak === '\\') return hotovo('escape');
    // „<!--“ a „-->“ prehliadač v CSS preskočí a za nimi číta nové meno. / A browser skips these HTML comment marks.
    if (css.startsWith('<!--', i) || css.startsWith('-->', i)) return hotovo('html');
    const napisane = od(MENO, css, i);
    if (napisane === '') {
      const kus = od(OSTATNE, css, i) || znak;
      kod.push(kus);
      // „@“ na konci úseku bez mena (`@ x`, `@"x"`); s menom ho zapíše vetva nižšie. / A bare "@".
      for (let j = kus.indexOf('@'); j !== -1; j = kus.indexOf('@', j + 1)) {
        if (j < kus.length - 1 || od(MENO, css, i + kus.length) === '') pravidla.push('');
      }
      i += kus.length;
      continue;
    }
    const pred = i === 0 ? '' : css.charAt(i - 1);
    const meno = napisane.toLowerCase();
    if (pred === '@') pravidla.push(meno);
    i += napisane.length;
    if (css.charAt(i) !== '(' || !meno.endsWith('url')) {
      kod.push(meno);
      continue;
    }
    // Meno, ktoré na „url“ len končí (`a-url(`, `1url(`, `#url(`), číta každá norma inak. / Doubtful names are refused.
    if (meno !== 'url' || pred === '@' || pred === '#') return hotovo('url');
    i += 1 + od(MEDZERY, css, i + 1).length;
    if (css.charAt(i) === '"' || css.charAt(i) === "'") {
      const koniec = koniecRetazca(css, i);
      if (koniec === -1) return hotovo('retazec');
      adresy.push(css.slice(i + 1, koniec));
      i = koniec + 1;
    } else {
      const adresa = od(ADRESA, css, i);
      // Komentár v adrese nie je; kto ho tam napíše, chce čítanie pomýliť. / There are no comments inside url().
      if (adresa.includes('/*') || adresa.includes('*/')) return hotovo('url');
      adresy.push(adresa);
      i += adresa.length;
    }
    i += od(MEDZERY, css, i).length;
    if (css.charAt(i) !== ')') return hotovo('url');
    kod.push('url()');
    i += 1;
  }
  return hotovo();
}
