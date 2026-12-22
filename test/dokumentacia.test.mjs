// Dokumentácia zodpovedá repozitáru (audit S11): stav ADR v súbore a v prehľade docs/adr/README.md sa zhoduje a oba
// README uvádzajú každý balík a priečinok s dátami. / ADR status and both READMEs match the repository.
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { ACTIONS, parseJsonc } from '../scripts/retazec.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const citaj = (cesta) => readFile(join(root, cesta), 'utf8');

describe('dokumentácia / documentation (S11)', () => {
  it('stav ADR v súbore zodpovedá prehľadu / ADR status matches the index', async () => {
    const riadky = (await citaj('docs/adr/README.md')).split('\n').filter((r) => /^\| \[\d{4}\]\(/.test(r));
    const subory = (await readdir(join(root, 'docs/adr'))).filter((f) => /^\d{4}-.+\.md$/.test(f));
    assert.equal(riadky.length, subory.length);
    for (const riadok of riadky) {
      const [, subor, stav] = /^\| \[\d{4}\]\(([^)]+)\) \| .+ \| ([^|]+) \|$/.exec(riadok) ?? [];
      assert.ok(subor && stav, riadok);
      const stavSuboru = (await citaj(`docs/adr/${subor}`)).split('\n')[2] ?? '';
      assert.ok(stavSuboru.startsWith(`- Stav: ${stav.split(/[ ,]/)[0]}`), `${subor}: „${stav}“ oproti „${stavSuboru}“`);
      for (const adr of stav.match(/\d{4}/g) ?? []) assert.ok(stavSuboru.includes(`ADR-${adr}`), `${subor}: ADR-${adr}`);
    }
  });

  it('README uvádzajú každý balík a priečinok s dátami / READMEs list every package and data folder', async () => {
    const baliky = (await readdir(join(root, 'packages'), { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => `packages/${d.name}/`);
    for (const readme of ['README.md', 'README.sk.md']) {
      const text = await citaj(readme);
      for (const cesta of [...baliky, 'portaly/', 'ukazky/', 'site/', 'scripts/', 'docs/adr/']) {
        assert.ok(text.includes(`| \`${cesta}\` |`), `${readme}: ${cesta}`);
      }
      assert.match(text, /R2/);
    }
  });

  // docs/prevadzka/github.md (K3-N1): návod sedí s CI, neprikrášľuje upozornenie a nemá v sebe tajomstvá.
  it('nastavenia GitHubu: schválené akcie sedia, upozornenie nie je ochrana, žiadne tajomstvá', async () => {
    const text = await citaj('docs/prevadzka/github.md');
    for (const meno of ACTIONS.keys()) assert.ok(text.includes(`\`${meno}\``), meno);
    const ci = await citaj('.github/workflows/ci.yml');
    assert.ok(text.includes('Kontroly / Checks') && ci.includes('name: Kontroly / Checks'));
    assert.match(text, /Je to pomôcka, nie ochrana/);
    assert.match(text, /bez prístupu k nastaveniam/);
    for (const vzor of [/\b[0-9a-f]{32}\b/i, /[\w.+-]+@[\w-]+\.[a-z]{2,}/i]) assert.doesNotMatch(text, vzor);
  });

  it('popis Workerov sedí s väzbami: R2 má len čítač / the descriptions match the bindings', async () => {
    const popis = async (balik) => JSON.parse(await citaj(`packages/${balik}/package.json`)).description;
    const vazby = async (balik) => parseJsonc(await citaj(`packages/${balik}/wrangler.jsonc`));
    const [verejna, citac] = await Promise.all([vazby('verejna'), vazby('citac')]);
    assert.equal(verejna.r2_buckets, undefined);
    assert.deepEqual(verejna.services.map(({ service }) => service), [citac.name]);
    assert.match(await popis('verejna'), /R2 through the reader Worker \(packages\/citac\); no storage binding/);
    assert.equal(citac.r2_buckets.length, 1);
    assert.match(await popis('citac'), /the only Worker with the R2 binding/);
    // Verejný Worker sa dá nasadiť s inou konfiguráciou – README sľubuje „nemení“, nie „nemôže“ (Strážca I2).
    const [en, sk] = await Promise.all([citaj('README.md'), citaj('README.sk.md')]);
    assert.match(en, /public site does not change content/);
    assert.doesNotMatch(en, /cannot change content/);
    assert.match(sk, /Verejná časť nemení obsah/);
    assert.doesNotMatch(sk, /nemôže meniť obsah/);
  });
});
