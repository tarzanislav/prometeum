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
import { ChybaLexera, bezKomentarov } from '../scripts/lexer.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const zostane = (text, kod) => assert.ok(bezKomentarov(text).includes(kod), `${JSON.stringify(text)} → ${JSON.stringify(bezKomentarov(text))}`);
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

  it('nejasný „/“: regex po príkaze, slove a „}“; delenie po hodnote', () => {
    zostane('if (x) /\\/*/.test(s); eval(y); //*/', 'eval(y)');
    zostane('while (a(b)) /\\/*/.exec(s); eval(y); //*/', 'eval(y)');
    zostane('function f() {}\n/\\/*/.test(s); eval(y); //*/', 'eval(y)');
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
    for (const slovo of ['case', 'else', 'do', 'in', 'of', 'void', 'yield', 'await', 'export', 'extends', 'throw', 'typeof']) {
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
