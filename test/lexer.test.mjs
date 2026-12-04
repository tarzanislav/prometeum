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
    ]) {
      const pomer = pomerRastu(vytvor, bezKomentarov, 5000);
      assert.ok(pomer < LINEARNE, `${vytvor(1)}: ${pomer.toFixed(2)}`);
    }
  });
});
