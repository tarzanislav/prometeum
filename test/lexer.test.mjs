// Lexer kontrol politiky (scripts/lexer.mjs, Strážca S2): odstráni len komentáre; reťazce, šablóny a regulárne výrazy
// ostanú, takže „/*“ v nich neskryje kód. Nejasný „/“ sa vykladá tak, aby text ostal. Neukončené = chyba.
// The policy lexer removes comments only; "/*" inside strings, templates or regex literals never hides code.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { LINEARNE, pomerRastu } from '../packages/jadro/test/support/cas.ts';
import { ChybaLexera, bezKomentarov, hodnotaRetazca, spojRetazce, tokeny } from '../scripts/lexer.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const zostane = (text, kod) => assert.ok(bezKomentarov(text).includes(kod), `${JSON.stringify(text)} → ${JSON.stringify(bezKomentarov(text))}`);
const nejasne = (text) => assert.throws(() => bezKomentarov(text), (e) => e instanceof ChybaLexera && /nejasné „\/“/.test(e.message), text);
const zmizne = (text, kod) => assert.ok(!bezKomentarov(text).includes(kod), `${JSON.stringify(text)} → ${JSON.stringify(bezKomentarov(text))}`);

describe('scripts/lexer.mjs – komentáre / comments', () => {
  it('odstráni riadkové a blokové komentáre, koniec riadka ostane', () => {
    assert.equal(bezKomentarov('a // b\nc'), 'a \nc');
    assert.equal(bezKomentarov('a /* b */c'), 'a  c');
    assert.equal(bezKomentarov('a /* b\n */c'), 'a \nc');
    assert.equal(bezKomentarov('a/**/b'), 'a b');
    assert.equal(bezKomentarov('a // b c'), 'a  c');
    zmizne('x(); // eval(1)', 'eval');
    zmizne('/* env.ZVEREJNENE.put(k) */ x();', 'put');
  });

  it('„komentár“ v reťazci, šablóne či regexe neskryje kód (obchádzka S2)', () => {
    zostane('const a = "/*"; void env.ZVEREJNENE.put(k); const b = "*/";', 'env.ZVEREJNENE.put(k)');
    zostane("const a = '//'; eval(x);", 'eval(x)');
    zostane('const a = `/*`; eval(x); const b = `*/`;', 'eval(x)');
    zostane('const a = `${"/*"}`; eval(x); const b = `${"*/"}`;', 'eval(x)');
    zostane('const a = `x${`y${"/*"}`}z`; eval(x); `*/`;', 'eval(x)');
    zostane('const a = `${ { k: "/*" }.k }`; eval(x); "*/";', 'eval(x)');
    zostane('const r = /[/*]/; eval(x); /*/ */', 'eval(x)');
    zostane('const r = /a\\/*b/; eval(x); /*/ */', 'eval(x)');
    zostane('const s = "a\\"/*"; eval(x); "*/"', 'eval(x)');
    zostane("const s = 'a\\\n/*'; eval(x); '*/'", 'eval(x)');
    zostane("const s = 'a\\\r\n/*'; eval(x); '*/'", 'eval(x)');
    zostane('const u = "http://x/*y*/";', '"http://x/*y*/"');
  });

  it('„/“: regex po príkaze a slove, delenie po hodnote, po „}“ chyba', () => {
    zostane('if (x) /\\/*/.test(s); eval(y); //*/', 'eval(y)');
    zostane('while (a(b)) /\\/*/.exec(s); eval(y); //*/', 'eval(y)');
    nejasne('function f() {}\n/\\/*/.test(s); eval(y); //*/');
    zostane('return /\\/*/.test(s) && eval(y); //*/', 'eval(y)');
    zostane('x = typeof /\\/*/; eval(y); //*/', 'eval(y)');
    zostane('x = a => /\\/*/; eval(y); //*/', 'eval(y)');
    assert.equal(bezKomentarov('const p = a / b / 2; // pol'), 'const p = a / b / 2; ');
    assert.equal(bezKomentarov('const p = (a + b) / 2; /* c */'), 'const p = (a + b) / 2;  ');
    assert.equal(bezKomentarov('x = y[0] / 2 // k'), 'x = y[0] / 2 ');
    assert.equal(bezKomentarov('x = a++ / 2 // k'), 'x = a++ / 2 ');
    assert.equal(bezKomentarov('x = o.of / 2 // k'), 'x = o.of / 2 ');
    assert.equal(bezKomentarov('x = o.if(a) / 2 // k'), 'x = o.if(a) / 2 ');
    assert.equal(bezKomentarov('x = 1.5e3 / .5 // k'), 'x = 1.5e3 / .5 ');
    assert.equal(bezKomentarov('x = /a/gi.test(s) / 2 // k'), 'x = /a/gi.test(s) / 2 ');
  });

  it('predponové ++/-- a kľúčové slová (default…) čakajú operand – „/“ začína regex (Strážca R2-N1)', () => {
    // Obchádzky z 2. kola: JavaScript tu vidí regex /[/*]/ a eval spustí; lexer nesmie „/*“ v triede brať ako komentár.
    zostane("export const n = ++/[/*]/.lastIndex; export const x = eval('1'); /* */", "eval('1')");
    zostane("export const n = --/[/*]/.lastIndex; export const x = eval('1'); /* */", "eval('1')");
    zostane("export default /[/*]/; export const x = eval('1'); /* */", "eval('1')");
    zostane("x = a\n++/[/*]/.lastIndex; eval('1'); /* */", "eval('1')");
    zostane("x = a /*\n*/ ++/[/*]/.lastIndex; eval('1'); /* */", "eval('1')");
    zostane("x = y + ++/[/*]/.lastIndex; eval('1'); /* */", "eval('1')");
    for (const slovo of ['case', 'else', 'do', 'in', 'void', 'export', 'extends', 'throw', 'typeof']) {
      zostane(`${slovo} /[/*]/; eval('1'); /* */`, "eval('1')");
    }
    // Príponové ++ na tom istom riadku je hodnota – „/“ delí. Výklad „regex“ by tu text neponechal: regex „/ 1 + '/“
    // by skončil v reťazci a „/*“ v ďalšom reťazci by skryl eval. / Postfix keeps division; a regex here would hide eval.
    zostane("const n = a++ / 1 + '/'; const s = '/*'; eval(1); const t = '*/';", 'eval(1)');
    zostane("const n = a-- / 1 + '/'; const s = '/*'; eval(1); const t = '*/';", 'eval(1)');
    zostane("const n = (a)++ / 1 + '/'; const s = '/*'; eval(1); const t = '*/';", 'eval(1)');
    // Hodnoty this, super, null, true, false a meno za bodkou delia. / Value keywords and property names divide.
    assert.equal(bezKomentarov('x = this / 2 // k'), 'x = this / 2 ');
    assert.equal(bezKomentarov('x = o.default / 2 // k'), 'x = o.default / 2 ');
    assert.equal(bezKomentarov('x = true / 2 // k'), 'x = true / 2 ');
  });

  // Strážca R3-N1: odhad „regex“ skryje kód rovnako ako odhad „delenie“ – pri nejasnom „/“ lexer zlyhá. Každá zo 7
  // overených obchádzok musí skončiť chybou lexera, alebo eval vo výstupe ostane. / Each bypass throws or keeps eval.
  it('obchádzky R3-N1: }, of, for await, TS !, as const, hashbang, <!-- – chyba alebo eval ostane', () => {
    const SPOJKA = "; export const s = '//*'; eval('1'); export const u = '*/'; export const r = /'/;";
    const vzorky = [
      ['1 objekt', `export const x = { ...a } / 1${SPOJKA}`],
      ['2 TS !', `export const x = n! / 1${SPOJKA}`],
      ['3 of', `const of = Number('3');\nexport const x = of / 1${SPOJKA}`],
      ['4 for await', "for await (const x of [1]) /[/*]/.test(String(x)); eval('1'); /* */"],
      ['5 as const', `export const x = 5 as const / 1${SPOJKA}`],
      ['6 hashbang', "#!/*\neval('1');\n// */\nexport const x = 1;"],
      ['7 <!--', "<!-- /*\neval('1');\n--> */\nmodule.exports = 1;"],
      ['postfix (kontrola)', "let a = 1;\nexport const x = a++ / 1 + '/'; export const s = '/*'; eval('1'); export const t = '*/';"],
    ];
    for (const [meno, text] of vzorky) {
      let vystup = null;
      try {
        vystup = bezKomentarov(text);
      } catch (e) {
        assert.ok(e instanceof ChybaLexera, meno);
      }
      assert.ok(vystup === null || vystup.includes("eval('1')"), `${meno}: ${JSON.stringify(vystup)}`);
    }
    // Ktorá cesta platí: TS ! a for await rozlíši presne, hashbang je komentár, ostatné sú chyba. / Which way each goes.
    assert.ok(bezKomentarov(vzorky[1][1]).includes("eval('1')"));
    assert.ok(bezKomentarov(vzorky[3][1]).includes("eval('1')"));
    assert.equal(bezKomentarov(vzorky[5][1]), "\neval('1');\n\nexport const x = 1;");
    for (const index of [0, 2, 4]) nejasne(vzorky[index][1]);
    assert.throws(() => bezKomentarov(vzorky[6][1]), (e) => e instanceof ChybaLexera && /komentár HTML/.test(e.message));
  });

  // Strážca R3-N1b: príponové ++/-- a TS ! za nejasným slovom či „}“ nesmú nejasnosť zmazať; BOM pred hashbangom.
  it('obchádzky R3-N1b: of++, of!, {…}!, as++, satisfies--, package++ a await++ (.cjs), BOM + #! – chyba alebo eval ostane', () => {
    const SPOJKA = " / 1; export const s = '//*'; eval('1'); export const u = '*/'; export const r = /'/;";
    const vzorky = [
      ['08 of++', `let of = Number('8');\nexport const x = of++${SPOJKA}`],
      ['09 of!', `const of: number | undefined = Number('9');\nexport const x = of!${SPOJKA}`],
      ['10 {…}!', `const a: any = JSON.parse('{}');\nexport const x = { ...a }!${SPOJKA}`],
      ['11 as++', `let as = Number('11');\nexport const x = as++${SPOJKA}`],
      ['12 satisfies--', `let satisfies = Number('12');\nexport const x = satisfies--${SPOJKA}`],
      ['13 package++ .cjs', "var package = 1; var x = package++ / 1; var s = '//*'; eval('1'); var u = '*/'; var r = /'/;\nmodule.exports = x;"],
      ['14 await++ .cjs', "var await = 1; var x = await++ / 1; var s = '//*'; eval('1'); var u = '*/'; var r = /'/;\nmodule.exports = x;"],
      ['15 BOM + #!', "\uFEFF#!/*\neval('1');\n// */\nexport const x = 1;"],
    ];
    for (const [meno, text] of vzorky.slice(0, 7)) nejasne(text);
    assert.equal(bezKomentarov(vzorky[7][1]), "\neval('1');\n\nexport const x = 1;");
    // Za hodnotou ostáva hodnota, za novým riadkom predpona. / A value stays a value; a new line means a prefix.
    assert.equal(bezKomentarov('x = a++! / 2 // k'), 'x = a++! / 2 ');
    assert.equal(bezKomentarov('x = {}\n++/[/*]/.lastIndex; eval(1); /* */'), 'x = {}\n++/[/*]/.lastIndex; eval(1);  ');
  });

  it('nejasné „/“ je chyba; jasné prípady (=>, x!, príponové ++, for await) nie (R3-N1)', () => {
    for (const text of [
      'x = {} / 1', 'x = of / 2', 'x = a as T / 2', 'x = 5 satisfies number / 2', 'x = a > /[/*]/.test(s)', 'x = a >> /a/',
      'var package = 1; x = package / 2', 'x = await / 2', 'x = yield / 2', 'x = let / 2', 'x = [1].map(f) as unknown[] satisfies X / 2',
    ]) nejasne(text);
    assert.equal(bezKomentarov('f = (a) => /[/*]/.test(a); // k'), 'f = (a) => /[/*]/.test(a); ');
    assert.equal(bezKomentarov('x = n! / 2 // k'), 'x = n! / 2 ');
    assert.equal(bezKomentarov('x = f()! / 2 // k'), 'x = f()! / 2 ');
    assert.equal(bezKomentarov('x = f<T>() / 2 // k'), 'x = f<T>() / 2 ');
    assert.equal(bezKomentarov('x = !/[/*]/.test(s) // k'), 'x = !/[/*]/.test(s) ');
    assert.equal(bezKomentarov('x = a != /[/*]/.source // k'), 'x = a != /[/*]/.source ');
    assert.equal(bezKomentarov('x = a >= /[/*]/.lastIndex // k'), 'x = a >= /[/*]/.lastIndex ');
    assert.equal(bezKomentarov('x = o.of / 2 + o.as / 2 // k'), 'x = o.of / 2 + o.as / 2 ');
    assert.equal(bezKomentarov('for (const x of y) /[/*]/.test(x); // k'), 'for (const x of y) /[/*]/.test(x); ');
    // Komentár HTML: `<!--` kdekoľvek, `-->` na začiatku riadka (aj za medzerami či komentárom); `a-->b` nie.
    for (const text of ['x = 1 <!-- 2', '--> x', '  --> x', 'a\n  /* k */ --> x', 'a /*\n*/ --> x']) {
      assert.throws(() => bezKomentarov(text), (e) => e instanceof ChybaLexera && /komentár HTML/.test(e.message), text);
    }
    assert.equal(bezKomentarov('while (a-->b) f(); // k'), 'while (a-->b) f(); ');
    assert.equal(bezKomentarov('x = "<!--"; // k'), 'x = "<!--"; ');
    // Hashbang len na začiatku súboru. / A hashbang only at the very start.
    assert.equal(bezKomentarov('#!/usr/bin/env node\nx = 1;'), '\nx = 1;');
  });

  it('escape \\u v menách sa rozvinie; v reťazcoch ostane; neplatný je chyba (Strážca R2-N1)', () => {
    zostane("\\u0065val('1');", "eval('1')");
    zostane("\\u{65}v\\u0061l('1');", "eval('1')");
    zostane('x.\\u0069nnerHTML = y;', 'x.innerHTML');
    zostane('new \\u0046unction("1");', 'new Function(');
    zostane('const s = "\\u0065val";', '"\\u0065val"');
    // Rozvinuté kľúčové slovo platí ako kľúčové slovo – „/“ za ním začína regex. / An escaped keyword is a keyword.
    zostane("typ\\u0065of /[/*]/; eval('1'); /* */", "eval('1')");
    assert.equal(bezKomentarov('\\u0065val(1); // k', { rozvinutMena: false }), '\\u0065val(1); ');
    assert.equal(bezKomentarov('#\\u0061 = 1;'), '#a = 1;');
    for (const text of ['\\u00', '\\u{110000}x', '\\x41b', 'a\\u0028b', '\\u{}', 'a\\']) {
      assert.throws(() => bezKomentarov(text), (e) => e instanceof ChybaLexera && /neplatný escape v mene/.test(e.message), text);
    }
  });

  it('neukončené konštrukcie sú chyba / anything unterminated throws', () => {
    for (const [text, sprava] of [
      ['a /* b', /neukončený komentár \(riadok 1\)/],
      ['a\n"b', /neukončený reťazec \(riadok 2\)/],
      ["'a\nb'", /neukončený reťazec/],
      ['`a${b', /neukončená šablóna/],
      ['`a', /neukončená šablóna/],
      ['x = /a', /neukončený regulárny výraz/],
      ['x = /a\\\n/', /neukončený regulárny výraz/],
      ['x = /[/]\n/', /neukončený regulárny výraz/],
    ]) {
      assert.throws(() => bezKomentarov(text), (e) => e instanceof ChybaLexera && sprava.test(e.message), text);
    }
  });

  it('rozloží každý zdrojový súbor repozitára / lexes every source file of the repository', async () => {
    const subory = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
      .split('\0')
      .filter((f) => /\.[cm]?[jt]s$/.test(f));
    assert.ok(subory.length > 100);
    for (const f of subory) {
      const text = await readFile(join(root, f), 'utf8');
      const vystup = bezKomentarov(text);
      assert.equal(vystup.split('\n').length <= text.split('\n').length, true, f);
    }
  });

  it('lineárny čas na dlhých vstupoch – pomer rastu / linear time (growth ratio)', () => {
    for (const vytvor of [
      (n) => `${'"/*", '.repeat(n)}x`,
      (n) => '`${`${1}`}`'.repeat(n),
      (n) => `${'a / b / '.repeat(n)}c`,
      (n) => '/* x */'.repeat(n),
      (n) => `x = ${'(('.repeat(n)}1${'))'.repeat(n)}`,
      (n) => `${'\\u0061'.repeat(n)} = ${'a++ / '.repeat(n)}1`,
    ]) {
      const pomer = pomerRastu(vytvor, bezKomentarov, 5000);
      assert.ok(pomer < LINEARNE, `${vytvor(1)}: ${pomer.toFixed(2)}`);
    }
  });
});

describe('scripts/lexer.mjs – tokeny a konštantné reťazce / tokens and constant strings', () => {
  const druhy = (text) => tokeny(text).map((t) => `${t.druh}:${t.hodnota}`);
  const spojene = (text) => spojRetazce(tokeny(text)).map((t) => t.hodnota).join(' ');

  it('tokeny sú ten istý rozbor ako bezKomentarov', async () => {
    assert.deepEqual(druhy('a.b /* x */ = /r\\/x/g; // y'), ['slovo:a', 'znak:.', 'slovo:b', 'znak:=', 'regex:/r\\/x/g', 'znak:;']);
    assert.deepEqual(druhy('x++ / 1.5'), ['slovo:x', 'znak:+', 'znak:+', 'znak:/', 'cislo:1.5']);
    assert.deepEqual(druhy('`a` + `b${c}d${1}e`'), ['retazec:a', 'znak:+', 'sablona:`b${', 'slovo:c', 'sablona:}d${', 'cislo:1', 'sablona:}e`']);
    assert.deepEqual(druhy('\\u0065val(#sukromne)'), ['slovo:eval', 'znak:(', 'slovo:#sukromne', 'znak:)']);
    assert.throws(() => tokeny('"x'), ChybaLexera);
    // Nad skutočným kódom: tokeny spolu dajú presne kód bez komentárov a medzier. / Tokens add up to the source.
    const bezMedzier = (t) => t.replace(/\s+/g, '');
    const subory = execFileSync('git', ['ls-files', 'packages/*/src/*'], { cwd: root, encoding: 'utf8' }).split('\n').filter((f) => f.endsWith('.ts'));
    assert.ok(subory.length > 40);
    for (const f of subory) {
      const text = await readFile(join(root, f), 'utf8');
      assert.equal(bezMedzier(tokeny(text).map((t) => t.text).join('')), bezMedzier(bezKomentarov(text)), f);
    }
  });

  it('pozícia tokenu ukazuje na jeho začiatok', () => {
    const text = '/* a */ x\n  .y("z", `q`, 12, /r/)';
    for (const t of tokeny(text)) assert.ok(text.startsWith(t.text, t.pozicia), t.text);
  });

  it('hodnota reťazca s escape', () => {
    for (const [literal, hodnota] of [
      ["'eval'", 'eval'], ["'\\x65val'", 'eval'], ["'\\u0065val'", 'eval'], ["'\\u{65}val'", 'eval'], ["'\\u{0000000065}val'", 'eval'], ["'\\145val'", 'eval'],
      ["'e\\val'", 'e\val'], ["'e\\\nval'", 'eval'], ["'e\\\r\nval'", 'eval'], ["'a\\n\\\\b'", 'a\n\\b'], ["'\\u{ffffffff}x'", 'x'], ["''", ''],
    ]) {
      assert.equal(hodnotaRetazca(literal), hodnota, literal);
    }
  });

  it('spája len konštanty, volania nechá', () => {
    assert.equal(spojene("d['in' + ('ner' + `HT`) + 'ML']"), 'd [ innerHTML ]');
    assert.equal(spojene("f('a') + 'b'"), 'f ( a ) + b');
    assert.equal(spojene("return ('a') + 'b'"), 'return ab');
    assert.equal(spojene("m.delete('a')"), 'm . delete ( a )');
    assert.equal(spojene("((('a')))"), 'a');
    assert.equal(spojene("x[0]('a')"), 'x [ 0 ] ( a )');
    assert.equal(spojene("'a' + x + 'b'"), 'a + x + b');
  });

  it('rastie lineárne / linear time', () => {
    for (const [meno, vytvor] of [
      ['spájanie', (n) => `x = ${"'a' + ".repeat(n)}'b'`],
      ['zátvorky', (n) => `x = ${'('.repeat(n)}'a'${')'.repeat(n)}`],
      ['escape', (n) => `x = '${'\\u{'.repeat(n)}'`],
      ['šablóny', (n) => `x = ${'`${'.repeat(n)}1${'}`'.repeat(n)}`],
    ]) {
      const pomer = pomerRastu(vytvor, (text) => spojRetazce(tokeny(text)), 10_000);
      assert.ok(pomer < LINEARNE, `${meno}: ${pomer.toFixed(1)}`);
    }
  });
});
