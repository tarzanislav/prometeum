// docs/prevadzka/zona.md (ADR-0017, bod 9; audit S11): želaný stav zóny sa nesmie rozísť s kódom – každý portál registra
// má záznam DNS (a žiadny navyše), Workery, route a R2 sedia s wrangler.jsonc, blokované AI roboty sú v robots.txt,
// pravidlá WAF sú presne tie z ADR – a v súbore nie sú tvary ID, adries ani overovacích hodnôt.
// The zone document matches the registry, every wrangler.jsonc file, robots.txt and ADR-0017, and holds no secrets.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { ROBOTS_TXT } from '../packages/jadro/src/index.ts';
import { COMMANDS, parseJsonc } from '../scripts/retazec.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const citaj = (cesta) => readFile(join(root, cesta), 'utf8');
const ZONA = await citaj('docs/prevadzka/zona.md');
const ADR = await citaj('docs/adr/0017-zona-dns-a-vydavky.md');
const REGISTER = JSON.parse(await citaj('portaly/register.json'));
const BRANA = parseJsonc(await citaj('wrangler.jsonc'));
const VEREJNA = parseJsonc(await citaj('packages/verejna/wrangler.jsonc'));
const CITAC = parseJsonc(await citaj('packages/citac/wrangler.jsonc'));

/** Riadky tabuľky ako polia buniek bez okrajových `|`. / Markdown table rows as cells. */
const bunky = (text) => text.split('\n').filter((r) => r.startsWith('| ')).map((r) => r.slice(2, -2).split(' | '));
const kapitola = (cislo) => {
  const start = ZONA.indexOf(`\n## ${cislo}. `);
  assert.ok(start !== -1, `kapitola ${cislo}`);
  const koniec = ZONA.indexOf('\n## ', start + 1);
  return ZONA.slice(start, koniec === -1 ? undefined : koniec);
};

describe('docs/prevadzka/zona.md (ADR-0017, bod 9)', () => {
  it('DNS: AAAA 100:: proxované práve pre www a každý portál registra', () => {
    const aaaa = bunky(kapitola(1)).filter(([, typ]) => typ === 'AAAA');
    for (const [, , obsah, proxy] of aaaa) assert.deepEqual([obsah, proxy], ['`100::`', 'áno']);
    const mena = aaaa.map(([meno]) => meno.replaceAll('`', '')).sort();
    assert.deepEqual(mena, ['www', ...REGISTER.portals.map((p) => p.slug)].sort());
    assert.ok(bunky(kapitola(1)).some(([meno, , obsah]) => meno === '`*`' && obsah === 'zrušený'));
  });

  it('Workery, route a R2 sedia s wrangler.jsonc', () => {
    const k2 = kapitola(2);
    assert.ok(BRANA.routes.some((r) => r.custom_domain === true && k2.includes(`Custom Domain \`${r.pattern}\``)));
    for (const route of VEREJNA.routes) assert.ok(k2.includes(`route \`${route.pattern}\`, zóna \`${route.zone_name}\``), route.pattern);
    for (const worker of [BRANA.name, VEREJNA.name, CITAC.name]) assert.ok(k2.includes(`| \`${worker}\` |`), worker);
    const riadok = (worker) => k2.split('\n').find((r) => r.startsWith(`| \`${worker.name}\` |`));
    // Väzba R2 a limit v riadku každého Workera (Strážca N4): R2 má len čítač, verejná časť len jeho službu.
    // Each Worker's own row: the reader holds the R2 binding, the public Worker only its service.
    for (const worker of [VEREJNA, CITAC]) {
      assert.deepEqual(riadok(worker).match(/väzba R2 `(\w+)`/)?.[1], worker.r2_buckets?.[0]?.binding, worker.name);
      assert.ok(riadok(worker).includes(`\`limits.cpu_ms\` ${worker.limits.cpu_ms}`), worker.name);
    }
    const [sluzba] = VEREJNA.services;
    assert.equal(sluzba.service, CITAC.name);
    assert.ok(riadok(VEREJNA).includes(`služba \`${sluzba.binding}\` → \`${sluzba.service}\`; väzbu R2 nemá`));
    assert.match(k2, /\*\*Poradie nasadenia:\*\* `prometeum-citac` musí byť nasadený skôr než `prometeum-verejna`/);
    assert.ok(riadok(CITAC).includes('bez adresy') && CITAC.routes === undefined && CITAC.workers_dev === false && CITAC.preview_urls === false);
    const [r2] = CITAC.r2_buckets;
    assert.ok(k2.includes(`bucket \`${r2.bucket_name}\`, jurisdikcia ${r2.jurisdiction.toUpperCase()}`));
    // Workers Logs (K1-N6): dokument hovorí to isté, čo konfigurácia. / The document matches the logging configuration.
    assert.deepEqual([VEREJNA.observability.logs.invocation_logs, VEREJNA.observability.redact_query_string], [false, true]);
    assert.match(k2, /záznam o každej požiadavke \(`invocation_logs`\) a trasovanie sú vypnuté/);
    assert.match(k2, /`redact_query_string`/);
  });

  // Kroky vlastníka: preklep v mene či príkaze by zastavil nasadenie. / The owner's steps match the configuration.
  it('postup pre čítač: meno a príkaz sedia, kroky idú za sebou, čítač ide pred verejnú časť', () => {
    const postup = ZONA.slice(ZONA.indexOf(`### Nový Worker \`${CITAC.name}\``), ZONA.indexOf('\n## 3. '));
    assert.ok(postup.includes(`| \`${CITAC.name}\` – presne takto`));
    // Príkaz ako v CI, len bez --dry-run; `npx` smie stiahnuť iný Wrangler (Strážca N2). / The CI command, never npx.
    const prikaz = 'pnpm exec wrangler deploy -c packages/citac/wrangler.jsonc';
    assert.ok(postup.includes(`| Deploy command | \`${prikaz}\` |`));
    assert.ok(COMMANDS.has(prikaz.replace('deploy', 'deploy --dry-run')));
    const kroky = [...postup.matchAll(/^(\d+)\. /gm)].map(([, cislo]) => Number(cislo));
    assert.deepEqual(kroky, kroky.map((_, i) => i + 1));
    // Úložisko sa skontroluje pred vytvorením, premenná je pred prvým buildom (Strážca N1). / Order of the checks.
    const poradie = ['**European Union (EU)**', '**Create application**', '`npm_config_ignore_pnpmfile`', 'Prvý build', 'Domains & Routes', 'zlúč druhý PR'].map((text) => postup.indexOf(text));
    assert.ok(poradie.every((miesto, i) => miesto > (poradie[i - 1] ?? -1)), JSON.stringify(poradie));
    assert.ok(postup.includes(`\`${CITAC.r2_buckets[0].binding}\` → \`${CITAC.r2_buckets[0].bucket_name}\``));
    assert.match(postup, /Na poradí záleží/);
    // Každý krok má postup pri chybe; po zlúčení druhého PR je iný (Strážca N2). / Every step says what to do on failure.
    const zlucenie = kroky.find((cislo) => postup.includes(`\n${cislo}. Až potom zlúč druhý PR`));
    assert.ok(postup.includes(`**Keď niečo nesedí v krokoch 1 – ${zlucenie - 1}:**`));
    assert.ok(postup.includes(`**Keď nesedí krok ${zlucenie + 1} – ${kroky.at(-1)}**`));
    assert.match(postup, /Čítač sa tým ešte neoverí/);
  });

  it('pravidlá WAF a rate limiting presne podľa ADR-0017', () => {
    const vyrazy = (text) => text.match(/`\((?:not |len\(|http\.request\.uri\.path contains)[^`]*\)`/g) ?? [];
    assert.equal(vyrazy(ZONA).length, 3);
    assert.deepEqual(vyrazy(ZONA), vyrazy(ADR));
    assert.ok(kapitola(4).includes('**600**') && kapitola(4).includes('**1 500**'));
    // Strážca I4: IPv6 v rate limitingu na overenie; upozornenie pri 4 $ a postup pri 20 $. / Finding I4.
    assert.match(kapitola(4), /Overiť po nasadení.*IPv6/s);
    assert.match(kapitola(7), /\*\*4 \$\*\* \(20 % limitu/);
    assert.match(kapitola(7), /Pri dosiahnutí 20 \$/);
    assert.match(kapitola(7), /Notifications/);
  });

  it('blokovaní AI roboti sú aj v robots.txt jadra', () => {
    const riadok = kapitola(5).split('\n').find((r) => r.includes('Crawlers → Block:'));
    assert.ok(riadok);
    const roboti = riadok.split(':** ')[1].replace(/\.$/, '').split(', ');
    assert.equal(roboti.length, 8);
    for (const robot of roboti) assert.ok(ROBOTS_TXT.includes(`\nUser-agent: ${robot}\n`), robot);
  });

  it('bez tajomstiev, ID a osobných údajov / no secrets', () => {
    for (const [vzor, co] of [
      [/\b[0-9a-f]{32}\b/i, 'ID účtu či zóny'],
      [/[\w.+-]+@[\w-]+\.[a-z]{2,}/i, 'e-mailová adresa'],
      [/site-verification|v=spf1|v=DMARC1|_cf-custom-hostname/i, 'hodnota záznamu TXT'],
      [/\b(?:\d{1,3}\.){3}\d{1,3}\b/, 'adresa IPv4'],
      [/\b(?:api[_-]?key|token|secret)\s*[:=]/i, 'tajomstvo'],
    ]) {
      assert.doesNotMatch(ZONA, vzor, co);
    }
    assert.ok(/\| \d{4}-\d{2}-\d{2} \| .+ \| .+ \| .+ \|/.test(kapitola(10)), 'denník zmien má riadok');
  });
});
