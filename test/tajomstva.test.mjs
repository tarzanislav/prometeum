// Tajomstvá v repozitári (scripts/tajomstva.mjs, K3-N11). Vzorky sa skladajú za behu – v súbore by ich zachytila ochrana
// GitHubu aj vlastná kontrola. / Samples are assembled at run time so that no secret-shaped text is ever committed.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { LINEARNE, pomerRastu } from '../packages/jadro/test/support/cas.ts';
import { jeSuborTajomstiev, najdiTajomstva } from '../scripts/tajomstva.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const vypln = (dlzka, znaky = 'aB3dE5gH7jK9mN1p') => znaky.repeat(Math.ceil(dlzka / znaky.length)).slice(0, dlzka);
const pomlcky = '-'.repeat(5);
const pem = (druh) => `${pomlcky}BEGIN ${druh}PRIVATE KEY${pomlcky}`;

const VZORKY = [
  ['súkromný kľúč', pem('')], ['súkromný kľúč', pem('RSA ')], ['súkromný kľúč', pem('OPENSSH ')], ['súkromný kľúč', pem('ENCRYPTED ')],
  ['súkromný kľúč', pem('PGP ').replace('KEY', 'KEY BLOCK')],
  ...['p', 'o', 'u', 's', 'r'].map((x) => ['token GitHubu', [`gh${x}`, vypln(36)].join('_')]),
  ['token GitHubu', ['github', 'pat', vypln(22), vypln(59)].join('_')],
  ['token npm', ['npm', vypln(36)].join('_')],
  ['kľúč AWS', ['AK', 'IA', vypln(16, 'A2B4C6D8')].join('')],
  ['kľúč Google', ['AI', 'za', vypln(35)].join('')],
  ['token Slacku', ['xoxb', vypln(12, '12'), vypln(24)].join('-')],
  ['kľúč Stripe', ['sk', 'live', vypln(24)].join('_')],
  ['kľúč služby AI', ['sk', 'ant', 'api03', vypln(40)].join('-')],
  ['token JWT', [`ey${'J'}${vypln(20)}`, `ey${'J'}${vypln(30)}`, vypln(20)].join('.')],
  ['token Cloudflaru', `${['CLOUDFLARE', 'API', 'TOKEN'].join('_')}=${vypln(40)}`],
  ['token Cloudflaru', `"${['CF', 'API', 'KEY'].join('_')}": "${vypln(37)}"`],
];

describe('tajomstvá / secrets (K3-N11)', () => {
  it('dnešný repozitár je čistý / today\'s repository is clean', async () => {
    for (const f of execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean)) {
      assert.deepEqual(najdiTajomstva(await readFile(join(root, f), 'latin1')), [], f);
    }
  });

  for (const [i, [druh, vzorka]] of VZORKY.entries()) {
    it(`nájde vzorku ${i + 1}: ${druh}`, () => {
      assert.deepEqual(najdiTajomstva(`riadok\nconst x = '${vzorka}';\n`), [{ riadok: 2, druh }]);
    });
  }

  it('podobné texty prejdú / lookalikes pass', () => {
    for (const text of [
      'BEGIN PUBLIC KEY', pem('').replace('PRIVATE', 'PUBLIC'), ['ghp', 'kratke'].join('_'), 'npm_config_ignore_pnpmfile=true', `${['CLOUDFLARE', 'API', 'TOKEN'].join('_')} patrí do nastavení`,
      `sha512-${vypln(86)}==`, 'eyJ.eyJ', 'sk-SK', vypln(400),
    ]) assert.deepEqual(najdiTajomstva(text), [], text);
  });

  it('viac nálezov, správne riadky, nikdy nie hodnota', () => {
    const token = VZORKY[5][1];
    const nalezy = najdiTajomstva(`${token}\n\n${token} ${token}\n${VZORKY[0][1]}`);
    assert.deepEqual(nalezy, [
      { riadok: 4, druh: 'súkromný kľúč' }, { riadok: 1, druh: 'token GitHubu' }, { riadok: 3, druh: 'token GitHubu' }, { riadok: 3, druh: 'token GitHubu' },
    ]);
    assert.ok(!JSON.stringify(nalezy).includes(token.slice(4, 14)));
  });

  it('mená súborov / file names', () => {
    for (const meno of ['a.pem', 'a.key', 'a.p12', 'a.pfx', 'a.jks', 'a.keystore', 'a.ppk', 'a.env', '.env', 'a.env.local', 'id_rsa', 'credentials']) assert.equal(jeSuborTajomstiev(meno), true, meno);
    for (const meno of ['env.ts', 'keys.ts', 'pem.md', 'environment', 'key', 'id_rsa.md']) assert.equal(jeSuborTajomstiev(meno), false, meno);
  });

  it('rastie lineárne aj na nepriateľskom vstupe / linear on hostile input', () => {
    for (const [meno, kus] of [
      ['začiatky PEM', `${pomlcky}BEGIN AAAA AAAA `], ['predpony', 'ghp_ghp_npm_AIza xoxb-xoxb-'], ['jwt', '-eyJaaaaaaaaaaaa'], ['nálezy na jednom riadku', `${VZORKY[5][1]} `],
      ['cloudflare', ['CLOUDFLARE', 'API', 'TOKEN'].join('_')],
    ]) {
      const pomer = pomerRastu((n) => kus.repeat(n), najdiTajomstva, 2_000);
      assert.ok(pomer < LINEARNE, `${meno}: ${pomer.toFixed(1)}`);
    }
  });
});
