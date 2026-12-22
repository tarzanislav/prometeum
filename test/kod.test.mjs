// Zakázané API (scripts/kod.mjs, K3-N10): nerozhoduje tvar zápisu – priame volanie, prezývka, hranaté zátvorky ani
// poskladaný reťazec. Každé pravidlo má prípad „prejde“ aj „zlyhá“ a dnešný kód prejde.
// Forbidden APIs are found in any spelling; every rule passes and fails and today's code passes.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { LINEARNE, pomerRastu } from '../packages/jadro/test/support/cas.ts';
import { zakazaneApi } from '../scripts/kod.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const mena = (text) => zakazaneApi(text).map((n) => n.meno);

describe('zakázané API / forbidden APIs (K3-N10)', () => {
  it('dnešný kód balíkov prejde / today\'s sources pass', async () => {
    const subory = execFileSync('git', ['ls-files', 'packages/*/src/*'], { cwd: root, encoding: 'utf8' }).split('\n').filter((f) => f.endsWith('.ts'));
    assert.ok(subory.length > 40);
    for (const f of subory) assert.deepEqual(zakazaneApi(await readFile(join(root, f), 'utf8')), [], f);
  });

  const zle = [
    ['eval(s)', 'eval'], ['(0, eval)(s)', 'eval'], ['eval?.(s)', 'eval'], ['const e = eval; e(s)', 'eval'], ['globalThis["eval"](s)', 'eval'],
    ["globalThis['ev' + 'al'](s)", 'eval'], ["const k = 'ev' + ('a' + `l`); g[k](s)", 'eval'], ["g['\\x65val'](s)", 'eval'], ['\\u0065val(s)', 'eval'],
    ['const { eval: e } = g', 'eval'], ['new Function(s)', 'Function'], ['const F = Function', 'Function'], ["g['Func' + 'tion'](s)", 'Function'],
    ['el.innerHTML = s', 'innerHTML'], ['el["inner" + "HTML"] = s', 'innerHTML'], ['el[`outerHTML`] = s', 'outerHTML'],
    ["Object.assign(el, { innerHTML: s })", 'innerHTML'], ["el['insertAdjacent' + 'HTML']('x', s)", 'insertAdjacentHTML'], ["Reflect.set(el, 'innerHTML', s)", 'innerHTML'],
    ['document.write(s)', 'document.write'], ['document . writeln(s)', 'document.writeln'], ['document["write"](s)', 'document.write'], ['const d = document; d.write(s)', 'document.write'],
    ["d['wri' + 'te'](s)", 'document.write'], ['const { write } = document', 'document.write'],
    ['[].constructor.constructor(s)()', 'constructor (prezývka Function)'], ["(() => {})['constructor'](s)", 'constructor (prezývka Function)'],
    ["f['con' + 'structor'](s)", 'constructor (prezývka Function)'], ['const { constructor: F } = f', 'constructor (prezývka Function)'],
  ];
  for (const [text, meno] of zle) it(`odmietne ${text}`, () => assert.deepEqual(mena(text), [meno]));

  it('neškodný kód prejde / harmless code passes', () => {
    for (const text of [
      '// eval(s) a el.innerHTML v komentári', "const s = 'wasm-unsafe-eval';", "const s = 'zakázané: eval, Function';", 'const evaluate = 1; evaluate(2);',
      'type Functional = 1;', 'class A { constructor(a) { this.a = a; } }', "const rola = 'write';", "if (rola === 'write') f();", 'const rewrite = 1;', "const k = 'constructor';",
      "x('inner', 'HTML');", 'const r = /eval/;',
    ]) assert.deepEqual(mena(text), [], text);
  });

  it('hlási riadok a každé meno raz / reports the line, each name once', () => {
    assert.deepEqual(zakazaneApi('const a = 1;\n\n  eval(a); eval(a);\nx.innerHTML = 1;'), [{ riadok: 3, meno: 'eval' }, { riadok: 4, meno: 'innerHTML' }]);
    assert.throws(() => zakazaneApi('const a = "x'), /neukončený reťazec/);
  });

  it('rastie lineárne / linear time', () => {
    const pomer = pomerRastu((n) => "eval(x['a' + 'b']);\n".repeat(n), zakazaneApi, 4_000);
    assert.ok(pomer < LINEARNE, pomer.toFixed(1));
  });
});
