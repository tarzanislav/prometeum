// Stránky platformy v site/ (audit V2): kam vedie päta každého portálu, tam musí byť súbor; jazykové verzie na seba
// ukazujú, vnútorné odkazy a kotvy existujú a kontaktný e-mail je všade rovnaký.
// Platform pages: every mandatory footer link resolves to a file in site/; hreflang, links and contact are consistent.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PLATFORM_PAGES, renderPortalPage } from '../src/index.ts';
import type { Language } from '../src/index.ts';
import { tokenizeHtml } from '../src/tlac/tokenizer.ts';
import { DOMENA, checkDocument, kontext, strankyOf } from './support/portal.ts';

const JAZYKY: readonly Language[] = ['sk', 'cs', 'en'];
const BRANA = `https://${DOMENA}`;
/** Súbor, ktorý statická brána podá na ceste (auto-trailing-slash). / The file the gateway serves for a path. */
const subor = (cesta: string): string => fileURLToPath(new URL(`../../../site${cesta.endsWith('/') ? `${cesta}index.html` : cesta}`, import.meta.url));
const cestaStranky = (slug: string, jazyk: Language): string => `/${jazyk === 'sk' ? '' : `${jazyk}/`}${slug}/`;

interface Znacka {
  readonly meno: string;
  readonly atributy: ReadonlyMap<string, string>;
}
async function znacky(cesta: string): Promise<Znacka[]> {
  const vysledok = tokenizeHtml(await readFile(subor(cesta), 'utf8'), false);
  assert.ok(vysledok.ok, cesta);
  return vysledok.tokeny.flatMap((token) => (token.typ === 'zaciatok' ? [{ meno: token.meno, atributy: new Map(token.atributy) }] : []));
}

describe('stránky platformy / platform pages (audit V2)', () => {
  it('every link from the portal footer to the platform exists in site/ (sk, cs, en)', () => {
    for (const jazyk of JAZYKY) {
      const odkazy = checkDocument(renderPortalPage(strankyOf().novinky, kontext('novinky', jazyk)))
        .flatMap((tag) => (tag.name === 'a' ? [tag.attributes.get('href') ?? ''] : []))
        .filter((href) => href.startsWith(`${BRANA}/`))
        .map((href) => href.slice(BRANA.length));
      for (const slug of Object.values(PLATFORM_PAGES)) assert.ok(odkazy.includes(cestaStranky(slug, jazyk)), `${jazyk}: ${slug}`);
      for (const cesta of odkazy) assert.ok(existsSync(subor(cesta)), `${jazyk}: päta vedie na ${cesta}, súbor v site/ chýba`);
    }
  });

  it('each page declares its language, canonical address and all language versions, and its links resolve', async () => {
    for (const slug of Object.values(PLATFORM_PAGES)) {
      for (const jazyk of JAZYKY) {
        const cesta = cestaStranky(slug, jazyk);
        const vsetky = await znacky(cesta);
        assert.equal(vsetky.find((z) => z.meno === 'html')?.atributy.get('lang'), jazyk, cesta);
        const linky = vsetky.filter((z) => z.meno === 'link');
        assert.equal(linky.find((z) => z.atributy.get('rel') === 'canonical')?.atributy.get('href'), BRANA + cesta);
        assert.deepEqual(
          linky.filter((z) => z.atributy.get('rel') === 'alternate').map((z) => [z.atributy.get('hreflang'), z.atributy.get('href')]),
          [...JAZYKY.map((j) => [j, BRANA + cestaStranky(slug, j)]), ['x-default', BRANA + cestaStranky(slug, 'sk')]],
          cesta,
        );
        const odkazy = vsetky.filter((z) => z.meno === 'a');
        for (const j of JAZYKY) assert.ok(odkazy.some((z) => z.atributy.get('href') === cestaStranky(slug, j) && z.atributy.get('hreflang') === j), `${cesta}: prepínač ${j}`);
        for (const odkaz of odkazy) {
          const href = odkaz.atributy.get('href') ?? '';
          if (href.startsWith('/')) assert.ok(existsSync(subor(href)), `${cesta}: ${href}`);
          else assert.match(href, /^(?:https:\/\/|mailto:)/, cesta);
        }
      }
    }
  });

  it('the home page links to all platform pages in its own language', async () => {
    for (const jazyk of JAZYKY) {
      const uvod = jazyk === 'sk' ? '/' : `/${jazyk}/`;
      const odkazy = (await znacky(uvod)).filter((z) => z.meno === 'a').map((z) => z.atributy.get('href'));
      for (const slug of Object.values(PLATFORM_PAGES)) assert.ok(odkazy.includes(cestaStranky(slug, jazyk)), `${uvod}: ${slug}`);
    }
  });

  it('names one operator, not empty and the same in sk, cs and en, next to the contact address', async () => {
    const prevadzkovatelia = new Set<string>();
    for (const jazyk of JAZYKY) {
      const cesta = cestaStranky(PLATFORM_PAGES.privacy, jazyk);
      const udaje = /<dl class="udaje">([\s\S]*?)<\/dl>/.exec(await readFile(subor(cesta), 'utf8'))?.[1] ?? '';
      const hodnoty = [...udaje.matchAll(/<dd>([\s\S]*?)<\/dd>/g)].map(([, hodnota = '']) => hodnota.replace(/<[^>]*>|&nbsp;/g, ' ').trim());
      assert.equal(hodnoty.length, 2, `${cesta}: prevádzkovateľ a e-mail`);
      for (const hodnota of hodnoty) assert.notEqual(hodnota, '', `${cesta}: prázdny údaj`);
      prevadzkovatelia.add(hodnoty[0] ?? '');
    }
    assert.equal(prevadzkovatelia.size, 1, [...prevadzkovatelia].join(' | '));
  });

  it('gives one contact address, visible as text and as a mailto: link, on the privacy and report pages', async () => {
    const adresy = new Set<string>();
    for (const slug of [PLATFORM_PAGES.privacy, PLATFORM_PAGES.report]) {
      for (const jazyk of JAZYKY) {
        const cesta = cestaStranky(slug, jazyk);
        const html = await readFile(subor(cesta), 'utf8');
        const zhody = [...html.matchAll(/<a class="kontakt-email" href="mailto:([^"]+)">([^<]+)<\/a>/g)];
        assert.ok(zhody.length > 0, `${cesta}: kontaktný e-mail`);
        assert.equal(html.split('mailto:').length - 1, zhody.length, `${cesta}: iný odkaz mailto:`);
        for (const [, ciel, text = ''] of zhody) {
          assert.equal(ciel, text, cesta);
          adresy.add(text);
        }
      }
    }
    assert.equal(adresy.size, 1, [...adresy].join(', '));
  });
});
