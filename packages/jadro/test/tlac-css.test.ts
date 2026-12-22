// Spoločné čítanie CSS (src/tlac/css.ts) pre bránu tlače a site/assets: scenáre z revízie (K1-N1, K3-N8, K3-N12),
// hranice reťazcov, komentárov a url(), a náhodné vstupy proti rozhodcovi, ktorý číta CSS presne podľa normy.
// The shared CSS reader: review scenarios, edges of strings, comments and url(), and a fuzz test against a referee.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkCss, checkStaticCss } from '../src/index.ts';
import { citajCss } from '../src/tlac/css.ts';
import { LINEARNE, pomerRastu } from './support/cas.ts';
import { citajAkoPrehliadac } from './support/css.ts';
import { Random } from './support/random.ts';

const PISMO = '/assets/pismo.0123456789abcdef.woff2';
const ASSETS = new Set([PISMO]);
const staticke = (css: string): string[] => checkStaticCss('a.css', css, ASSETS);
const VON = 'url(https://evil.example/x)';

/** Text, v ktorom prehliadač vidí cudziu adresu – obe kontroly ho musia odmietnuť. / A browser sees a foreign URL. */
const PODVRHY: readonly (readonly [string, string])[] = [
  ['K1-N1: „/*“ a „*/“ v reťazcoch', `a{content:"/*"}b{background:${VON}}c{content:"*/"}`],
  ['K1-N1: jednoduché úvodzovky', `a{content:'/*'}b{background:${VON}}c{content:'*/'}`],
  ['K1-N1: skryté @font-face', `a{content:"/*"}@font-face{font-family:x;src:${VON}}c{content:"*/"}`],
  ['K3-N8 A: FF v reťazci', `a{content:"x\f;} b{background:${VON}} @import "https://evil.example/y"; /* " */`],
  ['K3-N8 A: CR v reťazci', `a{content:"x\r;} b{background:${VON}} /* " */`],
  ['K3-N8 A: CRLF v reťazci', `a{content:"x\r\n;} b{background:${VON}} /* " */`],
  ['K3-N8 A: LF v reťazci', `a{content:"x\n;} b{background:${VON}} /* " */`],
  ['K3-N8 B: „/*“ v url()', `a{b:url(/*)} c{background:${VON}} d{b:url(*/${PISMO})}`],
  ['úvodzovka v komentári', `/* " */ a{background:${VON}} /* " */`],
  ['úvodzovka za „\\“ mimo reťazca', `a{b:\\"} c{background:${VON}} d{e:\\"}`],
  ['„<!--“ pred url()', `a{b:c}<!--${VON}`],
];

describe('citajCss()', () => {
  it('drops comments, keeps strings and url() targets aside and lists at-rules', () => {
    const r = citajCss(`@Media (x) { A::before { content: "a/*b*/" ; src: URL( "${PISMO}" ) , url( /x.svg ) } } /* " url( */ @ x`);
    assert.deepEqual(r.chyby, []);
    assert.deepEqual(r.retazce, ['a/*b*/']);
    assert.deepEqual(r.adresy, [PISMO, '/x.svg']);
    assert.deepEqual(r.pravidla, ['media', '']);
    assert.equal(r.kod, '@media (x) { a::before { content: "" ; src: url() , url() } }   @ x');
  });

  it('allows an escape inside a string only, and never before a line end', () => {
    assert.deepEqual(citajCss('a{content:"\\a0→ \\" \\\\"}').chyby, []);
    for (const zle of ['"a\\\nb"', '"a\\\rb"', '"a\\\fb"', '"a\\']) assert.deepEqual(citajCss(zle).chyby.at(-1), 'retazec', JSON.stringify(zle));
    assert.deepEqual(citajCss('a{b:u\\72l(x)}').chyby, ['escape']);
  });

  it('stops with an error at anything unterminated or doubtful', () => {
    const pripady: [string, string[]][] = [
      ['/* x', ['komentar']],
      ['/*/', ['komentar']],
      ['"x', ['retazec']],
      ["'x\"", ['retazec']],
      ['"x\ny"', ['retazec']],
      ['"x\ry"', ['znak', 'retazec']],
      ['"x\fy"', ['znak', 'retazec']],
      ['url(', ['url']],
      ['url(x', ['url']],
      ['url(x y)', ['url']],
      ['url(x"y)', ['url']],
      ['url(x(y))', ['url']],
      ['url(x\\)y)', ['url']],
      ['url(/*)', ['url']],
      ['url(x*/)', ['url']],
      ['url("x', ['retazec']],
      ['url("x" y)', ['url']],
      ['url("x"/**/)', ['url']],
      // Meno, ktoré na „url“ len končí: prehliadač v ňom číta komentáre, či je to url, sa normy líšia.
      ['a-url(x)', ['url']],
      ['1url(x)', ['url']],
      ['#url(x)', ['url']],
      ['@url(x)', ['url']],
      ['\u00A0url(x)', ['url']],
      ['<!-- x', ['html']],
      ['a{} -->', ['html']],
      ['a{}\u0000', ['znak']],
      ['a{}\uD800', ['znak']],
    ];
    for (const [css, chyby] of pripady) assert.deepEqual(citajCss(css).chyby, chyby, JSON.stringify(css));
    // „url“ bez zátvorky hneď za menom nie je adresa. / No parenthesis right after the name, no url token.
    for (const css of ['url (x)', 'url/**/(x)', 'a{b:url}', '']) assert.deepEqual([citajCss(css).chyby, citajCss(css).adresy], [[], []], css);
  });
});

describe('checkCss() and checkStaticCss() read CSS the same way', () => {
  for (const [nazov, css] of PODVRHY) {
    it(`refuse: ${nazov}`, () => {
      const prehliadac = citajAkoPrehliadac(css);
      if (!css.includes('<!--')) assert.ok(prehliadac.adresy.some((adresa) => adresa === 'https://evil.example/x'), 'podvrh má byť pre prehliadač živý');
      assert.notDeepEqual(checkCss(css), []);
      assert.notDeepEqual(staticke(css), []);
    });
  }

  it('static CSS accepts a comment mark inside a string and a quote inside a comment', () => {
    assert.deepEqual(staticke(`a{content:"/*"} b{src:url("${PISMO}")} /* don't */ c{content:'*/';d:url( ${PISMO} )}`), []);
    assert.deepEqual(checkCss('a{quotes:"/*" "*/"} /* don\'t */ b{c:d}'), []);
  });

  it('names an unterminated string and a line end in it with its own code', () => {
    assert.deepEqual(checkCss('a{b:"x'), ['css.string']);
    assert.deepEqual(checkCss('a{b:"x\n"}'), ['css.string']);
    assert.ok(staticke('a{b:"x\f"}').some((e) => e.includes('nový riadok v reťazci')));
  });

  it('runs in linear time on hostile input (K3-N12 was cubic)', () => {
    const vzory: ((n: number) => string)[] = [
      (n) => 'url( '.repeat(n),
      (n) => `url(${' '.repeat(n)}`,
      (n) => `url(${' '.repeat(n)}x `,
      (n) => `url(x)${'url( '.repeat(n)}`,
      (n) => `url( x )${' '.repeat(3)}`.repeat(n),
      (n) => '/*'.repeat(n),
      (n) => '/**/'.repeat(n),
      (n) => '"\\'.repeat(n),
      (n) => '""'.repeat(n),
      (n) => '"'.repeat(n),
      (n) => '@'.repeat(n),
      (n) => '@a '.repeat(n),
      (n) => 'a-'.repeat(n),
      (n) => '-'.repeat(n),
      (n) => '<'.repeat(n),
      (n) => 'behavior '.repeat(n),
    ];
    for (const [index, vzor] of vzory.entries()) {
      for (const [meno, kontrola] of [['téma', checkCss], ['site', staticke]] as const) {
        const pomer = pomerRastu(vzor, kontrola, 4000);
        assert.ok(pomer < LINEARNE, `vzor ${index}, ${meno}: pomer ${pomer.toFixed(2)}`);
      }
    }
  });
});

describe('random CSS against a referee that reads it like a browser (property)', () => {
  const NACITA = /^(?:url|src|image|expression|element|(?:-[a-z]+-)?(?:image-set|cross-fade))$/;
  const KUSY = [
    '/*', '*/', '/', '*', '"', "'", '\\', '\n', '\r', '\f', ' ', '(', ')', '{', '}', ';', ':', ',', '@', '#', '-', '--', '>', '<', '<!--', '-->', '!', '1', '.', '+',
    'a', 'e', 'é', '\u00A0', 'u', 'rl(', 'url', 'url(', 'URL(', 'url("', `url(${PISMO})`, `url("${PISMO}")`, 'url(/zle.png)', PISMO, 'image(', 'src(', 'content:', 'a{b:c}',
    '@import', '@media', '@layer x{', '@font-face{', '\\75', '\\22 ', '"/*"', '"*/"', "'*/'",
  ];
  const DOBRE = ['a{b:c}', '/* x */', '/* " */', "/* ' */", '"/*"', '"*/"', "'x'", '"\\""', `url(${PISMO})`, `url( "${PISMO}" )`, ' ', '\n', '@media (x){', '}', 'é', '-x', '#a', '1.5rem', 'url '];

  const skontroluj = (css: string): { tema: boolean; site: boolean } => {
    const vidi = citajAkoPrehliadac(css);
    const popis = JSON.stringify(css);
    const tema = checkCss(css).length === 0;
    if (tema) {
      assert.equal(vidi.rozbite, false, popis);
      assert.deepEqual(vidi.adresy, [], popis);
      assert.ok(vidi.funkcie.every((f) => !NACITA.test(f)), popis);
      assert.ok(vidi.pravidla.every((p) => ['layer', 'media', 'supports'].includes(p)), popis);
    }
    const site = staticke(css).length === 0;
    if (site) {
      assert.equal(vidi.rozbite, false, popis);
      assert.ok(vidi.adresy.every((adresa) => ASSETS.has(adresa)), popis);
      assert.deepEqual(vidi.adresy, citajCss(css).adresy, popis);
      assert.ok(vidi.funkcie.every((f) => !NACITA.test(f)), popis);
      assert.ok(!vidi.pravidla.includes('import'), popis);
    }
    return { tema, site };
  };

  it('whatever a check accepts, the referee reads as harmless', () => {
    const random = new Random(0xc551);
    let tema = 0;
    let site = 0;
    for (let i = 0; i < 40_000; i += 1) {
      const vysledok = skontroluj(random.string(KUSY, 9));
      tema += Number(vysledok.tema);
      site += Number(vysledok.site);
    }
    assert.ok(tema > 500 && site > 500, `test má skúšať aj prijaté vstupy (téma ${tema}, site ${site})`);
  });

  it('well-formed CSS is not refused: static CSS accepts any mix of good pieces', () => {
    const random = new Random(0xc552);
    for (let i = 0; i < 5_000; i += 1) {
      const css = random.string(DOBRE, 9);
      // Zlepené kusy môžu dať meno končiace na „url(“ alebo escape; rozhodca musí súhlasiť. / Glued pieces.
      if (/[-\wé]url\(|#url\(/.test(css)) continue;
      assert.deepEqual(staticke(css), [], JSON.stringify(css));
      assert.equal(citajAkoPrehliadac(css).rozbite, false, JSON.stringify(css));
    }
  });
});
