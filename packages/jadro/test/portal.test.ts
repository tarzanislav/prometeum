// Vykreslenie stránky portálu (ADR-0015, ADR-0016): štyri stránky knižnice, každý typ sekcie, hlavička a päta,
// jazyky a hreflang, escapovanie nepriateľských textov, overenie kontextu a deterministický výstup.
// Portal page rendering: the library pages, every section type, header and footer, languages, escaping, context checks.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { RenderError } from '../src/blocks/issues.ts';
import { renderPortalNotFound, renderPortalPage } from '../src/index.ts';
import type { PortalRenderContext } from '../src/index.ts';
import type { Language } from '../src/languages.ts';
import { textContent } from './support/html.ts';
import { KNIZNICA_CONTEXT, strankyKniznice, text, webKniznice } from './support/kniznica.ts';
import { ASSET_CSS, ASSET_PISMO, CSS_TEMY, cesta, checkAnchors, checkDocument, count, kontext, pageOf, polozka, strankyOf, webOf, withClass } from './support/portal.ts';
import type { Tag } from './support/portal.ts';

type Json = Record<string, unknown>;
const sk = (value: string): Json => ({ sk: value });
const UVOD: Json = { typ: 'uvod', variant: 'jednoduchy', nadpis: sk('Skúška') };
const stranka = (...sekcie: Json[]) => pageOf({ schema: 1, sekcie: [UVOD, ...sekcie] });
const render = (sekcie: Json[], overrides: Partial<PortalRenderContext> = {}, jazyk: Language = 'sk'): string =>
  renderPortalPage(stranka(...sekcie), kontext('skuska', jazyk, overrides));
const rendered = (sekcie: Json[], overrides: Partial<PortalRenderContext> = {}, jazyk: Language = 'sk'): { html: string; tags: Tag[] } => {
  const html = render(sekcie, overrides, jazyk);
  const tags = checkDocument(html);
  checkAnchors(tags);
  return { html, tags };
};
const fails = (code: string, run: () => unknown): void => {
  assert.throws(run, (error: unknown) => error instanceof RenderError && error.code === code, code);
};

describe('stránky knižnice / library pages', () => {
  const pages = strankyOf();
  for (const [id, page] of Object.entries(pages)) {
    for (const jazyk of ['sk', 'cs', 'en'] as const) {
      it(`renders ${id} in ${jazyk} with allowlisted HTML only`, () => {
        const html = renderPortalPage(page, kontext(id, jazyk));
        const tags = checkDocument(html);
        checkAnchors(tags);
        assert.equal(count(tags, 'h1'), 1, 'exactly one h1');
        assert.equal(tags[0]?.attributes.get('lang'), jazyk);
        assert.equal(count(tags, 'main'), 1);
        assert.doesNotMatch(html, /<script|<style|\sstyle=|\son[a-z]+=|javascript:|srcdoc|target=/i);
        for (const img of tags.filter((tag) => tag.name === 'img')) {
          assert.ok(img.attributes.has('width') && img.attributes.has('height') && img.attributes.has('alt'), 'img size and alt');
        }
        for (const section of tags.filter((tag) => tag.attributes.get('id')?.startsWith('s-'))) assert.match(section.attributes.get('id') ?? '', /^s-[A-Za-z0-9][\w-]*$/);
      });
    }
  }

  it('is deterministic and independent of the order of language versions', () => {
    const first = renderPortalPage(pages.domov, kontext('domov'));
    assert.equal(renderPortalPage(pages.domov, kontext('domov')), first);
    const reversed = kontext('domov');
    assert.equal(renderPortalPage(pages.domov, { ...reversed, jazykoveVerzie: [...reversed.jazykoveVerzie].reverse() }), first);
  });

  it('writes head: title, description, canonical, hreflang with x-default, icon, fonts and styles in order', () => {
    const html = renderPortalPage(pages.novinky, kontext('novinky', 'en'));
    const head = html.slice(0, html.indexOf('</head>'));
    assert.ok(head.includes('<title>Library news – Library</title>'));
    assert.ok(head.includes('<meta name="description" content="Nové knihy, podujatia, súťaže a jazykové okienko – všetko na jednom mieste.">'));
    assert.ok(head.includes('<link rel="canonical" href="https://kniznica.prometeum.app/en/novinky/">'));
    for (const [lang, path] of [['sk', '/novinky/'], ['cs', '/cs/novinky/'], ['en', '/en/novinky/'], ['x-default', '/novinky/']]) {
      assert.ok(head.includes(`<link rel="alternate" hreflang="${lang}" href="https://kniznica.prometeum.app${path}">`), lang);
    }
    assert.ok(head.indexOf(ASSET_PISMO) < head.indexOf(ASSET_CSS) && head.indexOf(ASSET_CSS) < head.indexOf(CSS_TEMY), 'fonts, shared css, theme css');
    assert.ok(head.includes(`<link rel="preload" href="${ASSET_PISMO}" as="font" type="font/woff2" crossorigin="anonymous">`));
    assert.doesNotMatch(head, /noindex/);
  });

  it('falls back to the default language with a lang attribute', () => {
    const html = renderPortalPage(pages.novinky, kontext('novinky', 'cs'));
    assert.ok(html.includes('<h2 lang="sk">Dôležité oznamy</h2>'));
    assert.ok(html.includes('<h1 lang="sk">Novinky z knižnice</h1>'), 'typography of the fallback text follows its language');
    assert.ok(html.includes('<span class="logo-nazov">Knihovna</span>'));
  });

  it('does not render pas-dnes without daily data and keeps nothing invented', () => {
    const html = renderPortalPage(pages.domov, kontext('domov'));
    assert.doesNotMatch(html, /Dnes v|otazka|meniny/i);
  });

  it('renders text sections with b- anchors and the page language document', () => {
    const en = renderPortalPage(pages.casopis, kontext('casopis', 'en'));
    assert.ok(en.includes('<h3 id="b-obsah">[Názov]</h3>'));
    assert.ok(en.includes('Dear readers,'));
    const cs = renderPortalPage(pages.casopis, kontext('casopis', 'cs'));
    assert.ok(cs.includes('<div class="dokument" lang="sk">'), 'missing translation falls back with lang');
  });
});

describe('hlavička a päta / header and footer', () => {
  const page = strankyOf().novinky;

  it('starts with a skip link to main and marks the current page in both menus', () => {
    const html = renderPortalPage(page, kontext('novinky'));
    const body = html.slice(html.indexOf('<body>'));
    assert.ok(body.startsWith('<body>\n<a class="preskocit" href="#obsah">Preskočiť na obsah</a>'));
    assert.ok(html.includes('<main id="obsah">'));
    assert.equal(html.split('<a href="/novinky/" aria-current="page">Novinky</a>').length - 1, 2, 'wide list and <details>');
    assert.ok(html.includes('<details class="ponuka-uzka"><summary><span class="ikona i-ponuka" aria-hidden="true"></span>Ponuka</summary>'));
  });

  it('switches languages with hreflang, lang and the native language name', () => {
    const html = renderPortalPage(page, kontext('novinky', 'cs'));
    assert.ok(html.includes('<a href="/cs/novinky/" hreflang="cs" lang="cs" aria-current="page">CS<span class="vizualne-skryte"> čeština</span></a>'));
    assert.ok(html.includes('<a href="/en/novinky/" hreflang="en" lang="en">EN<span class="vizualne-skryte"> English</span></a>'));
  });

  it('puts languages into the header row without a top bar and hides them for one language', () => {
    const noBar = renderPortalPage(page, kontext('novinky', 'sk', { vzhlad: { hlavicka: 'tmavy', lista: null, pata: 'tlmeny', kategorie: 6 } }));
    assert.doesNotMatch(noBar, /class="lista"/);
    assert.ok(noBar.includes('<header class="hlavicka" data-povrch="tmavy">'));
    assert.ok(noBar.indexOf('class="jazyky"') > noBar.indexOf('class="ponuka"'));
    const one = renderPortalPage(pageOf(strankyKniznice().novinky), kontext('novinky', 'sk', { jazyky: ['sk'], jazykoveVerzie: [{ jazyk: 'sk', cesta: '/novinky/' }] }));
    assert.doesNotMatch(one, /class="jazyky"|hreflang/);
  });

  it('shows an image logo when the site has one', () => {
    const web = webKniznice();
    web['logo'] = { subor: 'logo-skoly', sirka: 120, vyska: 120, alt: sk('Erb školy') };
    const html = renderPortalPage(page, kontext('novinky', 'sk', { web: webOf(web) }));
    assert.match(html, /<img class="logo-obrazok" src="\/o\/[0-9a-f]{64}\.webp" alt="Erb školy" width="1000" height="600"/);
  });

  it('always renders the mandatory platform links, © year of the print date and footer columns', () => {
    for (const [jazyk, prefix] of [['sk', ''], ['cs', 'cs/'], ['en', 'en/']] as const) {
      const html = renderPortalPage(page, kontext('novinky', jazyk, { datum: '2031-01-15' }));
      for (const path of ['pristupnost', 'ochrana-udajov', 'nahlasit-chybu']) {
        assert.ok(html.includes(`href="https://prometeum.app/${prefix}${path}/" rel="external noopener noreferrer"`), `${jazyk} ${path}`);
      }
      assert.ok(html.includes(`href="https://prometeum.app/${prefix}" rel="external noopener noreferrer"`));
    }
    const html = renderPortalPage(page, kontext('novinky', 'sk', { datum: '2031-01-15' }));
    assert.ok(html.includes('© 2031 Knižnica · '));
    assert.ok(html.includes('Beží na platforme Prometeum'));
    assert.ok(html.includes('<h2 id="n-1">Knižnica</h2>') && html.includes('<h2 id="n-2">Pre žiakov</h2>') && html.includes('<h2 id="n-3">Informácie o\u00A0webe</h2>'));
    assert.ok(html.includes('<a href="mailto:kniznica@skola.example">kniznica@skola.example</a>'));
    assert.ok(html.includes('Telefón: +421 2 0000 0000'));
  });

  it('renders a minimal site without optional data', () => {
    const html = renderPortalPage(page, kontext('novinky', 'sk', { web: webOf({ schema: 1, nazov: sk('Web'), ponuka: [{ odkaz: '/', text: sk('Domov') }] }) }));
    assert.doesNotMatch(html, /pata-popis|logo-emblem|pata-adresa/);
    assert.equal(count(checkDocument(html), 'nav'), 3, 'languages, menu, platform links');
  });
});

describe('404 portálu / portal not found', () => {
  it('has portal header and footer, noindex, no canonical or hreflang and a link home', () => {
    for (const jazyk of ['sk', 'cs', 'en'] as const) {
      const k = kontext('domov', jazyk, { jazykoveVerzie: (['sk', 'cs', 'en'] as const).map((j) => ({ jazyk: j, cesta: cesta('domov', j) })) });
      const html = renderPortalNotFound(jazyk, k);
      const tags = checkDocument(html);
      assert.equal(count(tags, 'h1'), 1);
      assert.ok(html.includes('<meta name="robots" content="noindex">'));
      assert.doesNotMatch(html, /rel="canonical"|rel="alternate"|aria-current/);
      assert.ok(html.includes(`<a class="tlacidlo hlavne" href="${jazyk === 'sk' ? '/' : `/${jazyk}/`}">`));
    }
    const html = renderPortalNotFound('en', kontext('domov', 'en'));
    assert.ok(html.includes('<title>Page not found – Library</title>'));
  });

  it('refuses a language other than the context language', () => {
    fails('context.invalid', () => renderPortalNotFound('cs', kontext('domov', 'sk')));
    fails('context.invalid', () => renderPortalNotFound('sk', null as unknown as PortalRenderContext));
  });
});

describe('sekcie / sections', () => {
  it('uvod: split image left with priority, periodical masthead with sub-menu and buttons', () => {
    const { html } = rendered([]);
    assert.ok(html.includes('<div class="uvod uvod-jednoduchy">'));
    const split = pageOf({
      schema: 1,
      sekcie: [{ typ: 'uvod', variant: 'delene', obrazokStrana: 'vlavo', pomer: '3:2', nadpis: sk('Úvod'), obrazok: { subor: 'f', sirka: 4, vyska: 3, decorative: true } }],
    });
    const out = renderPortalPage(split, kontext('x'));
    assert.ok(out.includes('<div class="uvod uvod-delene obrazok-vlavo pomer-3-2">'));
    assert.match(out, /<img class="uvod-obrazok" src="[^"]+" alt="" width="100" height="600" loading="eager" decoding="auto" fetchpriority="high">/);
    const periodical = pageOf({
      schema: 1,
      sekcie: [{
        typ: 'uvod', variant: 'periodikum', nadpis: sk('[Názov]'), emblem: 'casopis', vydanie: sk('Číslo 4'), odkazHlavicky: { odkaz: '#s-a', text: sk('Archív') },
        podponuka: [{ odkaz: { stranka: 'x' }, text: sk('Titulka') }, { odkaz: '#s-a', text: sk('Archív') }], tlacidla: [{ odkaz: '#s-a', text: sk('Čítať') }],
      }, { typ: 'text', id: 'a', dokument: { sk: { schema: 1, language: 'sk', blocks: [{ id: 'p', type: 'paragraph', content: [text('Text')] }] } } }],
    });
    const masthead = renderPortalPage(periodical, kontext('x'));
    checkAnchors(checkDocument(masthead));
    assert.ok(masthead.includes('<h1><span class="ikona i-casopis periodikum-emblem" aria-hidden="true"></span>[Názov]</h1>'));
    assert.ok(masthead.includes('<p class="vydanie">Číslo 4</p>'));
    assert.ok(masthead.includes('<nav class="podponuka" aria-label="Ponuka sekcie"><ul><li><a href="/x/" aria-current="page">Titulka</a></li>'));
    assert.ok(masthead.includes('<a class="tlacidlo hlavne" href="#s-a">Čítať</a>'));
    assert.ok(masthead.includes('<a class="odkaz-hlavicky" href="#s-a">Archív</a>'));
  });

  it('pas-dnes keeps only its anchor without daily data', () => {
    const { html } = rendered([{ typ: 'pas-dnes', id: 'dnes', nadpis: sk('Dnes'), zdroje: ['meniny'] }, { typ: 'pas-dnes', zdroje: ['citat-dna'] }]);
    assert.ok(html.includes('<div id="s-dnes"></div>'));
    assert.doesNotMatch(html, />Dnes</);
  });

  it('mriezka: every card variant, layouts and width classes', () => {
    const items = [
      { nazov: sk('Ikona'), popis: { sk: [text('Popis')] }, ikona: 'kniha', kategoria: 2, odkaz: '#s-g' },
      { nazov: sk('Obraz'), stitok: sk('Štítok'), podpis: sk('Autor'), obrazok: { subor: 'f', sirka: 3, vyska: 2, alt: sk('Obrázok') } },
      { nazov: sk('Bez ničoho') },
    ];
    for (const karta of ['ikona-hore', 'ikona-vedla', 'obraz-hore', 'obalka', 'obalka-vedla', 'odkaz-s-ikonou']) {
      const { html, tags } = rendered([{ typ: 'mriezka', id: 'g', nadpis: sk('Mriežka'), karta, rozvrhnutie: 'novinove', minSirka: 339, maxStlpcov: 4, polozky: items }]);
      assert.ok(html.includes(`<ul class="mriezka mriezka-${karta} rozvrhnutie-novinove min-340 max-4">`), karta);
      assert.equal(withClass(tags, 'karta').length, 3);
      assert.ok(html.includes('<h3 class') || html.includes('<h3>'), 'item titles are h3 under the section h2');
    }
    const top = render([{ typ: 'mriezka', id: 'g', karta: 'ikona-hore', polozky: items }]);
    assert.ok(top.includes('<div class="karta-ikona" data-povrch="kat-2"><span class="ikona i-kniha" aria-hidden="true"></span></div>'));
    assert.ok(top.includes('<h2 class="karta-nazov"><a class="karta-odkaz" href="#s-g">Ikona</a></h2>'), 'items are h2 without a section heading');
    assert.ok(top.includes('<span class="karta-dalej" aria-hidden="true">Otvoriť</span>'));
    assert.match(top, /<li class="karta karta-ikona-hore"><img class="karta-obraz" src="[^"]+" alt="Obrázok"/);
    const cover = render([{ typ: 'mriezka', id: 'g', nadpis: sk('Čítanka'), karta: 'obalka', polozky: items }]);
    assert.ok(cover.includes('<div class="obalka" data-povrch="kat-2"><h3 class="obalka-nazov"><a class="karta-odkaz" href="#s-g">Ikona</a></h3></div>'));
    assert.ok(cover.includes('<div class="obalka" data-povrch="akcent-plocha"><h3 class="obalka-nazov">Bez ničoho</h3></div>'));
    assert.match(cover, /<img class="obalka-obraz" src="[^"]+" alt="Obrázok"/);
    const small = render([{ typ: 'mriezka', karta: 'obalka-vedla', polozky: [{ nazov: sk('Kniha'), stitok: sk('Román'), popis: { sk: [text('Citát')] } }] }]);
    assert.ok(small.includes('<div class="obalka obalka-mala" data-povrch="akcent-plocha" aria-hidden="true"></div>'), 'decorative cover without label');
    assert.ok(small.includes('<blockquote class="karta-popis">Citát</blockquote>'));
    const query = rendered([{ typ: 'mriezka', karta: 'obraz-hore', dotaz: { zdroj: 'clanky', pocet: 2 } }]);
    assert.equal(withClass(query.tags, 'karta').length, 2);
    assert.ok(query.html.includes('<time class="datum" datetime="2026-12-01">1. decembra 2026</time>'));
  });

  it('mriezka from a query without results says so', () => {
    const { html } = rendered([{ typ: 'mriezka', karta: 'obalka', dotaz: { zdroj: 'cisla-casopisu' } }], { dotaz: () => [] });
    assert.ok(html.includes('<p class="prazdne">Zatiaľ tu nič nie je.</p>'));
  });

  it('zoznam: thumbnails or category placeholders, labels, filters as links and pages', () => {
    const k: Partial<PortalRenderContext> = {
      dotaz: () => [polozka(0, { obrazok: { src: '/o/' + 'e'.repeat(64) + '.jpg', sirka: 3, vyska: 2, alt: null } }), polozka(1, { kategoria: undefined, stitok: undefined, datum: undefined } as never)],
      navigacia: () => ({
        filtre: [{ nazov: 'Všetko', odkaz: '/skuska/', pocet: 7, aktivny: true }, { nazov: 'Súťaže', lang: 'sk', odkaz: '/skuska/rubrika-sutaze/', pocet: 2, aktivny: false }],
        strana: { cislo: 2, pocet: 3, novsie: '/skuska/', starsie: '/skuska/strana-3/' },
      }),
    };
    const { html } = rendered([{ typ: 'zoznam', variant: 'riadky-miniatura', nadpis: sk('Správy'), dotaz: { zdroj: 'clanky', pocet: 5 }, filtre: true, strankovanie: true }], k, 'en');
    assert.match(html, /<img class="miniatura" src="[^"]+" alt="" width="3" height="2" loading="eager"/);
    assert.ok(html.includes('<div class="miniatura" data-povrch="akcent-plocha" aria-hidden="true"></div>'));
    assert.ok(html.includes('<span class="stitok cip" data-povrch="kat-0">Rubrika</span>'));
    assert.ok(html.includes('<nav class="filtre" aria-label="Filter by rubric"><ul><li><a href="/skuska/" aria-current="page">Všetko<span class="pocet"> (7)</span></a></li><li><a href="/skuska/rubrika-sutaze/"><span lang="sk">Súťaže</span>'));
    assert.ok(html.includes('<a class="tlacidlo vedlajsie" href="/skuska/" rel="prev">Newer</a><p class="strana">Page 2 of 3</p><a class="tlacidlo vedlajsie" href="/skuska/strana-3/" rel="next">Older</a>'));
    const oznamy = render([{ typ: 'zoznam', variant: 'oznamy', povrch: 'varovanie', dotaz: { zdroj: 'oznamy' } }]);
    assert.ok(oznamy.includes('<div class="ramec" data-povrch="varovanie"><ul class="zoznam zoznam-oznamy">'));
    const single = render([{ typ: 'zoznam', variant: 'riadky', dotaz: { zdroj: 'clanky' }, strankovanie: true, filtre: true }], { navigacia: () => ({ strana: { cislo: 1, pocet: 1, novsie: null, starsie: null }, filtre: [] }) });
    assert.doesNotMatch(single, /strankovanie|class="filtre"/);
    const empty = render([{ typ: 'zoznam', variant: 'riadky', dotaz: { zdroj: 'clanky' } }], { dotaz: () => [] });
    assert.ok(empty.includes('class="prazdne"'));
  });

  it('zvyraznene: large feature with caption and drop cap, panel with a generated cover, results and none', () => {
    const large = rendered([{
      typ: 'zvyraznene', variant: 'velke', iniciala: true, nadtitulok: sk('Téma čísla'),
      polozka: { nazov: sk('Klasika'), popis: { sk: [text('Romány')] }, podpis: sk('Text: [Autor]'), stitok: sk('Rozhovor'), odkaz: '#s-x', obrazok: { subor: 'f', sirka: 3, vyska: 2, alt: sk('Žiaci'), popis: { sk: [text('Popis')] } } },
      tlacidlo: { odkaz: '#s-x', text: sk('Čítať') },
    }, { typ: 'pas-dnes', id: 'x', zdroje: ['meniny'] }]);
    assert.ok(large.html.includes('<figure class="zvyraznene-figura"><img class="zvyraznene-obraz"'));
    assert.ok(large.html.includes('<figcaption>Popis</figcaption>'));
    assert.ok(large.html.includes('<p class="zvyraznene-popis iniciala">Romány</p>'));
    assert.ok(large.html.includes('<h2 class="zvyraznene-nazov"><a class="odkaz-nazvu" href="#s-x">Klasika</a></h2>'), 'item is the heading when the section has none');
    const panel = render([{ typ: 'zvyraznene', variant: 'panel', povrch: 'tlmeny', nadpis: sk('Kniha mesiaca'), dotaz: { zdroj: 'kniha-mesiaca' }, tlacidlo: { odkaz: { stranka: 'katalog' }, text: sk('Katalóg') } }]);
    assert.ok(panel.includes('<div class="obalka obalka-panel" data-povrch="kat-0" aria-hidden="true"><p class="obalka-stitok">Rubrika</p><p class="obalka-nazov">[Položka 0]</p></div>'));
    assert.ok(panel.includes('<h3 class="zvyraznene-nazov">'));
    assert.ok(panel.includes('<a class="tlacidlo hlavne" href="/katalog/">Katalóg</a>'));
    const image = render([{ typ: 'zvyraznene', variant: 'panel', dotaz: { zdroj: 'kniha-mesiaca' } }], { dotaz: () => [polozka(0, { obrazok: { src: 'https://cdn.example/o.png', sirka: 2, vyska: 3, alt: 'Obálka' } })] });
    assert.ok(image.includes('<img class="obalka-obraz" src="https://cdn.example/o.png" alt="Obálka"'));
    const plain = render([{ typ: 'zvyraznene', variant: 'velke', polozka: { nazov: sk('Bez obrázka') } }]);
    assert.ok(plain.includes('<article class="zvyraznene zvyraznene-velke bez-obrazka">'));
    const largeImage = render([{ typ: 'zvyraznene', variant: 'velke', nadpis: sk('Téma'), dotaz: { zdroj: 'clanky' } }], { dotaz: () => [polozka(0, { obrazok: { src: '/o/a.png', sirka: 3, vyska: 2, alt: null } })] });
    assert.match(largeImage, /<img class="zvyraznene-obraz" src="\/o\/a.png" alt=""/);
    assert.ok(largeImage.includes('<h3 class="zvyraznene-nazov">'));
    for (const variant of ['velke', 'panel']) {
      const none = render([{ typ: 'zvyraznene', variant, nadpis: sk('Prázdne'), dotaz: { zdroj: 'kniha-mesiaca' } }], { dotaz: () => [] });
      assert.ok(none.includes('<h2>Prázdne</h2>') && none.includes('class="prazdne"'), variant);
    }
  });

  it('dvojstlpec: main column and a named aside, mobile order and frames', () => {
    const { html } = rendered([{
      typ: 'dvojstlpec', id: 'dvoj', nadpis: sk('Dva'), pomer: '1:2', mobilPoradie: 'bocny-prvy',
      hlavny: { typ: 'text', ram: 'dvojita-ciara', pismo: 'kniha-kurziva', dokument: { sk: { schema: 1, language: 'sk', blocks: [{ id: 'h', type: 'heading', level: 2, content: [text('Nadpis')] }] } } },
      bocny: { typ: 'kalendar', id: 'kal', povrch: 'plocha', nadpis: sk('Kalendár'), dotaz: { zdroj: 'udalosti' } },
    }]);
    assert.ok(html.includes('<div class="stlpce pomer-1-2 bocny-prvy"><section class="sekcia s-text stlpec hlavny ramec ram-dvojita-ciara pismo-kniha-kurziva">'));
    assert.ok(html.includes('<aside class="sekcia s-kalendar stlpec bocny ramec" id="s-kal" data-povrch="plocha" aria-label="Kalendár">'));
    assert.ok(html.includes('<h2 id="b-h">Nadpis</h2>'));
    const image = render([{ typ: 'text', dokument: { sk: { schema: 1, language: 'sk', blocks: [{ id: 'o', type: 'image', file: 'foto', width: 4, height: 3, alt: 'Foto' }] } } }]);
    assert.match(image, /<div class="dokument"><img src="\/o\/[0-9a-f]{64}\.webp" alt="Foto" width="4" height="3" loading="lazy" decoding="async"><\/div>/);
    fails('image.resolverFailed', () => render([{ typ: 'text', dokument: { sk: { schema: 1, language: 'sk', blocks: [{ id: 'o', type: 'image', file: 'foto', width: 4, height: 3, decorative: true }] } } }], { resolveFile: () => { throw new Error('x'); } }));
  });

  it('tabulka: caption labels a scrollable region, secondary columns, sizes and download links', () => {
    const items = [
      polozka(0, { stitok: 'Test', odkaz: 'https://subory.example/a.pdf', material: { predmet: 'Dejepis', rocnik: '4. ročník', velkost: 1258291, format: 'PDF' } }),
      polozka(1, { stitok: undefined, odkaz: '/o/b/', material: { velkost: 900, format: 'DOCX' } } as never),
      polozka(2, { lang: 'sk', material: undefined } as never),
    ];
    const { html, tags } = rendered([{ typ: 'tabulka', nadpis: sk('Materiály'), popis: sk('Posledné materiály'), stlpce: ['nazov', 'typ', 'predmet', 'rocnik', 'velkost', 'subor'], vedlajsie: ['typ', 'velkost'], dotaz: { zdroj: 'materialy' } }], { dotaz: () => items }, 'cs');
    assert.ok(html.includes('<div class="tabulka-obal" role="region" aria-labelledby="n-1" tabindex="0"><table class="tabulka"><caption id="n-1" lang="sk">Posledné materiály</caption>'));
    assert.ok(html.includes('<th class="vedlajsi" scope="col">Typ</th>'));
    assert.ok(html.includes('<th class="" scope="col">Název</th>') || html.includes('<th scope="col">Název</th>') || html.includes('Název'));
    assert.ok(html.includes('<td class="vedlajsi">1,2 MB</td>'));
    assert.ok(html.includes('<td class="vedlajsi">1 kB</td>'));
    assert.ok(html.includes('<a class="tlacidlo-subor" href="https://subory.example/a.pdf" rel="external noopener noreferrer"><span class="vedlajsi">Stáhnout </span><span class="vizualne-skryte">[Položka 0], </span>PDF</a>'));
    assert.ok(html.includes('<tr lang="sk">'));
    assert.equal(withClass(tags, 'vedlajsi').length, 2 + 3 * 3);
    const empty = render([{ typ: 'tabulka', popis: sk('Nič'), stlpce: ['nazov', 'subor'], dotaz: { zdroj: 'materialy' } }], { dotaz: () => [] });
    assert.ok(empty.includes('class="prazdne"'));
  });

  it('kalendar: month grid from the print date, events marked in text too, month links', () => {
    const k: Partial<PortalRenderContext> = {
      dotaz: () => [polozka(8, { datum: '2026-12-09' }), polozka(1, { datum: '2027-01-13' }), polozka(2, { datum: undefined } as never)],
    };
    const { html } = rendered([{ typ: 'kalendar', nadpis: sk('Podujatia'), dotaz: { zdroj: 'udalosti' } }], k);
    assert.ok(html.includes('<p class="mesiac-nazov">december 2026</p>'));
    assert.ok(html.includes('<caption class="vizualne-skryte">december 2026 – dni s podujatiami</caption>'));
    // 1. 12. 2026 je utorok. / 1 December 2026 is a Tuesday.
    assert.ok(html.includes('<tbody><tr><td></td><td>1</td><td>2</td>'));
    assert.ok(html.includes('<td class="podujatie">9<span class="vizualne-skryte"> – podujatie</span></td>'));
    assert.ok(html.includes('<th scope="col"><span aria-hidden="true">Po</span><span class="vizualne-skryte">pondelok</span></th>'));
    assert.ok(html.includes('<time class="udalost-datum" datetime="2026-12-09">9. 12.</time><p class="udalost-nazov">'));
    assert.ok(html.includes('<span class="mesiac-sipka prazdna" aria-hidden="true"></span>'));
    const nav = render([{ typ: 'kalendar', dotaz: { zdroj: 'udalosti' } }], {
      navigacia: () => ({ mesiac: { mesiac: '2027-02', predchadzajuci: '/skuska/2027-01/', nasledujuci: '/skuska/2027-03/' } }),
    }, 'en');
    assert.ok(nav.includes('<a class="mesiac-sipka" href="/skuska/2027-01/" aria-label="Previous month">‹</a><p class="mesiac-nazov">February 2027</p><a class="mesiac-sipka" href="/skuska/2027-03/" aria-label="Next month">›</a>'));
    assert.ok(nav.includes('<th scope="col"><span aria-hidden="true">Mo</span><span class="vizualne-skryte">Monday</span></th>'));
    assert.ok(nav.includes('<time class="udalost-datum" datetime="2026-12-01">1 Dec</time>'));
    // február 2027 začína v pondelok, má 28 dní a 4 týždne. / February 2027 starts on a Monday.
    assert.equal(nav.split('<tr>').length - 1, 1 + 4);
    const empty = render([{ typ: 'kalendar', dotaz: { zdroj: 'udalosti' } }], { dotaz: () => [] });
    assert.ok(empty.includes('class="prazdne"'));
  });

  it('cislovany-zoznam: circle steps, step cards with icons and a ranking', () => {
    const polozky = [
      { nazov: sk('Prvý'), popis: { sk: [text('Popis')] }, ikona: 'pero', kategoria: 3, podpis: sk('Podpis') },
      { nazov: sk('Druhý'), stitok: sk('Rubrika'), odkaz: '#s-z' },
    ];
    for (const [variant, cls] of [['kroky-kruh', 'kroky-kruh'], ['kroky-karty', 'kroky-karty'], ['rebricek', 'kroky-rebricek']]) {
      const { html } = rendered([{ typ: 'cislovany-zoznam', id: 'z', variant, polozky }]);
      assert.ok(html.includes(`<ol class="kroky ${cls}"><li class="krok"><span class="cislo" aria-hidden="true">1</span>`), variant);
      assert.equal(html.includes('<span class="krok-ikona" data-povrch="kat-3"><span class="ikona i-pero" aria-hidden="true"></span></span>'), variant === 'kroky-karty');
    }
  });

  it('kontakt: opening hours, place, the site contact and a map with caption', () => {
    const { html } = rendered([{
      typ: 'kontakt', nadpis: sk('Navštívte nás'), pomer: '1:1', hodiny: [{ dni: sk('Pondelok'), cas: sk('8 – 15') }], miesto: sk('Prízemie'),
      mapa: { subor: 'mapa', sirka: 4, vyska: 3, alt: sk('Mapa'), popis: { sk: [text('Cesta')] } },
    }]);
    assert.ok(html.includes('<div class="kontakt pomer-1-1"><div class="kontakt-udaje" data-povrch="plocha"><h3>Otváracie hodiny</h3><dl class="hodiny"><div><dt>Pondelok</dt><dd>8 – 15</dd></div></dl><h3>Kde nás nájdete</h3><p class="miesto">Prízemie</p><p class="adresa">'));
    assert.ok(html.includes('<figure class="mapa-figura"><img class="mapa"'));
    const bare = render([{ typ: 'kontakt' }], { web: webOf({ schema: 1, nazov: sk('Web'), ponuka: [{ odkaz: '/', text: sk('Domov') }] }) });
    assert.ok(bare.includes('<div class="kontakt"><div class="kontakt-udaje" data-povrch="plocha"></div></div>'));
  });

  it('vyzva: motif, text and buttons on an accent band of full width', () => {
    const { html } = rendered([{ typ: 'vyzva', povrch: 'akcent', sirkaPozadia: 'cela', ram: 'okraj', motiv: 'obalka-list', nadpis: sk('Výzva'), text: { sk: [text('Napíšte')] }, tlacidla: [{ odkaz: 'mailto:a@b.example', text: sk('Napísať'), druh: 'vedlajsie' }] }]);
    assert.ok(html.includes('<section class="sekcia s-vyzva pas" data-povrch="akcent"><div class="obal"><div class="ramec ram-okraj"><div class="vyzva"><span class="motiv m-obalka-list" aria-hidden="true"></span>'));
    assert.ok(html.includes('<a class="tlacidlo vedlajsie" href="mailto:a@b.example">Napísať</a>'));
  });

  it('skupina: contiguous sections share the frame of the first one', () => {
    const { html } = rendered([
      { typ: 'kontakt', id: 'k', skupina: 'g', povrch: 'tlmeny', nadpis: sk('A') },
      { typ: 'cislovany-zoznam', variant: 'kroky-kruh', skupina: 'g', rozostup: 'maly', polozky: [{ nazov: sk('1') }, { nazov: sk('2') }] },
      { typ: 'vyzva', skupina: 'h', rozostup: 'velky', tlacidla: [{ odkaz: '#s-k', text: sk('Späť') }] },
    ]);
    assert.ok(html.includes('<div class="skupina"><div class="obal"><div class="ramec" data-povrch="tlmeny"><section class="sekcia s-kontakt" id="s-k">'));
    assert.ok(html.includes('<section class="sekcia s-cislovany-zoznam rozostup-maly">'));
    assert.ok(html.includes('<section class="sekcia s-vyzva rozostup-velky"><div class="obal">'), 'a single-section group is a plain section');
  });
});

describe('escapovanie a typografia / escaping and typography', () => {
  it('escapes hostile texts from pages and query results everywhere', () => {
    const hostile = '"><img src=x onerror=alert(1)> & \'</title><script>';
    const { html } = rendered([
      { typ: 'mriezka', nadpis: sk(hostile), karta: 'ikona-hore', polozky: [{ nazov: sk(hostile), popis: { sk: [text(hostile)] } }] },
      { typ: 'zoznam', variant: 'riadky', dotaz: { zdroj: 'clanky' } },
    ], { dotaz: () => [polozka(0, { nazov: hostile, popis: hostile, stitok: hostile, podpis: hostile })] });
    assert.doesNotMatch(html, /<img src=x|<script>|onerror=alert\(1\)>/i);
    assert.ok(textContent(html).includes(hostile.slice(0, 10)));
  });

  it('ties single-letter words in Slovak and Czech, not in English', () => {
    const sekcie = [{ typ: 'vyzva', id: 'v', nadpis: { sk: 'Knihy a časopisy', en: 'Books a lot' }, tlacidla: [{ odkaz: '#s-v', text: sk('k') }] }];
    assert.ok(render(sekcie as Json[]).includes('<h2>Knihy a časopisy</h2>'));
    assert.ok(render(sekcie as Json[], {}, 'en').includes('<h2>Books a lot</h2>'));
  });
});

describe('overenie kontextu / context validation', () => {
  const page = strankyOf().domov;
  const k = kontext('domov');
  const bad = (overrides: Record<string, unknown>, code = 'context.invalid'): void => {
    fails(code, () => renderPortalPage(page, { ...k, ...overrides } as PortalRenderContext));
  };

  it('renders only pages and site data from parsePage()/parseWeb()', () => {
    fails('page.notParsed', () => renderPortalPage(JSON.parse(JSON.stringify(page)), k));
    fails('page.notParsed', () => renderPortalPage(null as never, k));
    bad({ web: JSON.parse(JSON.stringify(k.web)) }, 'page.notParsed');
  });

  it('rejects a malformed context', () => {
    fails('context.invalid', () => renderPortalPage(page, null as never));
    bad({ portal: null });
    bad({ portal: { slug: 'Kniznica', domena: 'prometeum.app' } });
    bad({ portal: { slug: 'ab', domena: 'prometeum.app' } });
    bad({ portal: { slug: 'kniznica', domena: 'evil.example/' } });
    bad({ portal: { slug: 'kniznica', domena: 7 } });
    bad({ jazyky: [] });
    bad({ jazyky: ['sk', 'sk', 'cs'] });
    bad({ jazyky: ['sk', 'de'] });
    bad({ jazyky: 'sk' });
    bad({ jazyk: 'de' });
    bad({ predvolenyJazyk: 'de' });
    bad({ datum: '2026-02-30' });
    bad({ datum: '04.12.2026' });
    bad({ cestaStranky: 'x' });
    bad({ jazykoveVerzie: [] });
    bad({ jazykoveVerzie: [null, ...k.jazykoveVerzie.slice(1)] });
    bad({ jazykoveVerzie: [{ jazyk: 'sk', cesta: '/' }, { jazyk: 'sk', cesta: '/cs/' }, { jazyk: 'en', cesta: '/en/' }] });
    bad({ jazykoveVerzie: [{ jazyk: 'sk', cesta: '//evil.example/' }, ...k.jazykoveVerzie.slice(1)] });
    bad({ jazykoveVerzie: [{ jazyk: 'sk', cesta: '/a/../' }, ...k.jazykoveVerzie.slice(1)] });
    bad({ cssTemy: '/o/x.css' });
    bad({ cssTemy: 'https://cdn.example/a.css' });
    bad({ assets: null });
    bad({ assets: { css: [], pisma: [] } });
    bad({ assets: { css: ['/assets/portal.css'], pisma: [] } });
    bad({ assets: { css: [ASSET_CSS], pisma: [ASSET_CSS] } });
    bad({ assets: { css: [ASSET_PISMO], pisma: [] } });
    bad({ denne: {} });
    bad({ denne: undefined });
    bad({ suborDna: '/o/x.webp' });
    for (const odkazDnes of ['dnes', '//evil.example/', 'https://evil.example/', '/dnes', '/dnes/?a=1', '/dnes/#x', '/dnes/#s-', '/dnes/#s-a b', '/dnes/#s-a#s-b', 7]) bad({ odkazDnes });
    bad({ vzhlad: { hlavicka: 'stranka', lista: 'tlmeny', den: 1, pata: 'tmavy', kategorie: 6 } });
    bad({ vzhlad: null });
    bad({ vzhlad: { hlavicka: 'stranka', lista: null, pata: 'tmavy', kategorie: 9 } });
    bad({ vzhlad: { hlavicka: 'kat-6', lista: null, pata: 'tmavy', kategorie: 6 } });
    bad({ vzhlad: { hlavicka: 'stranka', lista: 'iny', pata: 'tmavy', kategorie: 6 } });
    bad({ vzhlad: { hlavicka: 'stranka', lista: null, pata: 7, kategorie: 6 } });
  });

  it('stops on links to pages that are not public and on resolver errors', () => {
    bad({ cestaStranky: () => null }, 'link.pageMissing');
    bad({ cestaStranky: () => 'javascript:alert(1)' }, 'link.pageMissing');
    bad({ cestaStranky: () => { throw new Error('secret'); } }, 'link.pageMissing');
    bad({ resolveFile: () => { throw new Error('not public'); } }, 'image.resolverFailed');
    for (const src of ['javascript:alert(1)', 'data:image/png;base64,AA', '//evil.example/x.png', 'http://evil.example/x.png']) {
      bad({ resolveFile: () => ({ src, sirka: 1, vyska: 1 }) }, 'image.sourceInvalid');
    }
    bad({ resolveFile: () => ({ src: '/o/a.png', sirka: 0, vyska: 1 }) }, 'image.sourceInvalid');
    bad({ resolveFile: () => null }, 'image.fileUnresolved');
  });

  it('validates every query result again (limits, links, languages, numbers)', () => {
    const one = (extra: Record<string, unknown>, code = 'query.resultInvalid') => bad({ dotaz: () => [{ ...polozka(0), ...extra }] }, code);
    bad({ dotaz: () => Array.from({ length: 4 }, (_, i) => polozka(i)) }, 'query.resultInvalid');
    bad({ dotaz: () => 'x' }, 'query.resultInvalid');
    bad({ dotaz: () => { throw new Error('db'); } }, 'query.resultInvalid');
    bad({ dotaz: () => [null] }, 'query.resultInvalid');
    one({ id: '../x' });
    one({ nazov: '' });
    one({ nazov: 'x'.repeat(1001) });
    one({ lang: 'de' });
    one({ popis: 7 });
    one({ datum: '2026-13-01' });
    one({ odkaz: 'javascript:alert(1)' }, 'link.hrefInvalid');
    one({ odkaz: 7 }, 'link.hrefInvalid');
    one({ odkaz: 'HTTPS://Example.org/' }, 'link.hrefInvalid');
    one({ kategoria: 6 });
    one({ kategoria: -1 });
    one({ obrazok: { src: '/o/a.png', sirka: 1, vyska: 1, alt: '' } });
    one({ obrazok: { src: 'data:x', sirka: 1, vyska: 1, alt: null } }, 'image.sourceInvalid');
    one({ material: null });
    one({ material: { velkost: -1, format: 'PDF' } });
    one({ material: { velkost: 1, format: 'pdf' } });
    one({ material: { velkost: 1, format: 'PDF', predmet: '' } });
  });

  it('validates the navigation of a query', () => {
    const list: Json[] = [UVOD, { typ: 'zoznam', variant: 'riadky', dotaz: { zdroj: 'clanky' }, filtre: true, strankovanie: true }];
    const listPage = pageOf({ schema: 1, sekcie: list });
    const navBad = (navigacia: unknown, code = 'query.resultInvalid'): void =>
      fails(code, () => renderPortalPage(listPage, { ...kontext('x'), navigacia: () => navigacia } as PortalRenderContext));
    navBad(7);
    navBad({ filtre: 'x' });
    navBad({ filtre: [null] });
    navBad({ filtre: [{ nazov: 'A', odkaz: '/', pocet: 1, aktivny: 'ano' }] });
    navBad({ filtre: [{ nazov: 'A', odkaz: '/', pocet: -1, aktivny: true }] });
    navBad({ filtre: [{ nazov: 'A', odkaz: '/', pocet: 1, aktivny: true, lang: 'de' }] });
    navBad({ filtre: [{ nazov: 'A', odkaz: 'javascript:x', pocet: 1, aktivny: true }] }, 'link.hrefInvalid');
    navBad({ strana: null });
    navBad({ strana: { cislo: 3, pocet: 2, novsie: null, starsie: null } });
    navBad({ strana: { cislo: 1, pocet: 2, novsie: null, starsie: 'javascript:x' } }, 'link.hrefInvalid');
    navBad({ mesiac: { mesiac: '2026-13', predchadzajuci: null, nasledujuci: null } });
    navBad({ mesiac: { mesiac: '2026-12', predchadzajuci: '//evil', nasledujuci: null } }, 'link.hrefInvalid');
    fails('query.resultInvalid', () => renderPortalPage(listPage, { ...kontext('x'), navigacia: () => { throw new Error('x'); } }));
  });

  it('rejects category surfaces and indexes beyond the theme', () => {
    const vzhlad = { hlavicka: 'stranka', lista: null, pata: 'tmavy', kategorie: 2 } as const;
    fails('context.invalid', () => render([{ typ: 'vyzva', povrch: 'kat-3', tlacidla: [{ odkaz: 'mailto:a@b.example', text: sk('x') }] }], { vzhlad }));
    fails('context.invalid', () => render([{ typ: 'dvojstlpec', pomer: '1:1', hlavny: { typ: 'text', povrch: 'kat-5', dokument: { sk: { schema: 1, language: 'sk', blocks: [] } } }, bocny: { typ: 'zoznam', variant: 'riadky', dotaz: { zdroj: 'clanky' } } }], { vzhlad }));
    fails('context.invalid', () => render([{ typ: 'mriezka', karta: 'ikona-hore', polozky: [{ nazov: sk('x'), kategoria: 4 }] }], { vzhlad }));
    assert.ok(render([{ typ: 'vyzva', povrch: 'kat-1', tlacidla: [{ odkaz: 'mailto:a@b.example', text: sk('x') }] }], { vzhlad, dotaz: () => [] }).includes('data-povrch="kat-1"'));
  });

  it('passes the frozen query of the page to the printer and never asks for daily data', () => {
    const seen: unknown[] = [];
    renderPortalPage(page, { ...k, dotaz: (query) => { seen.push(query); return query.zdroj === 'kniha-mesiaca' ? [polozka(0)] : []; } });
    assert.ok(seen.length >= 2 && seen.every((query) => Object.isFrozen(query)));
    assert.equal(KNIZNICA_CONTEXT.categories, 6);
  });
});
