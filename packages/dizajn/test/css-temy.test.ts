// CSS témy a portálu (ADR-0014, ADR-0016 bod 7): brána tlače (bez @import, url(, expression, </; len @layer,
// @media, @supports), každý povrch vo štyroch témach v OKLCH aj sRGB, kontrast zamerania a textu, akcent portálu,
// nepriateľské témy, varianty a deterministický výstup.
// The theme stylesheet: print gate rules, every surface in four themes, contrast, portal accent, hostile themes.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PORADIE_VRSTIEV_PORTALU, vytvorCssTemy, vzhladTemy } from '../src/css-temy.ts';
import { SYSTEMOVE_FARBY } from '../src/css.ts';
import { formatujOklch, kontrast, naHex } from '../src/farby.ts';
import { POVRCHY } from '../src/povrchy.ts';
import { odvodPovrchy, parseTemaSablony, type TemaSablony } from '../src/sablona.ts';
import { LYCEUM } from '../src/temy-sablon/lyceum.ts';
import { FAREBNE_TOKENY, MIN_KONTRAST, MIN_KONTRAST_VYSOKY, TEMY_ID, jeVysokyKontrast, type Tema } from '../src/temy.ts';

const kopia = <T>(hodnota: T): T => JSON.parse(JSON.stringify(hodnota)) as T;
function tema(zmena: (vstup: Record<string, any>) => void = () => undefined): TemaSablony {
  const vstup = kopia(LYCEUM) as unknown as Record<string, any>;
  zmena(vstup);
  const vysledok = parseTemaSablony(vstup);
  assert.ok(vysledok.ok, JSON.stringify(vysledok.ok ? [] : vysledok.issues));
  return vysledok.tema;
}

/** Pravidlá brány tlače pre CSS (ADR-0016 bod 7), nezávisle od generátora. / The print gate rules for CSS. */
function overBranu(css: string): void {
  const bez = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(bez, /@import|url\(|expression|<\/|javascript:|\\|!important/i);
  for (const at of bez.matchAll(/@([a-z-]+)/gi)) assert.ok(['layer', 'media', 'supports'].includes(at[1] ?? ''), `@${at[1]}`);
  let hlbka = 0;
  for (const znak of bez) {
    if (znak === '{') hlbka += 1;
    if (znak === '}') hlbka -= 1;
    assert.ok(hlbka >= 0, 'unbalanced braces');
  }
  assert.equal(hlbka, 0, 'unbalanced braces');
  // Len znaky, ktoré generátor používa. / Only characters the generator writes.
  assert.doesNotMatch(bez, /[^\x20-\x7e\n–„“·čšžáíéúóýľťňď]/);
}

describe('CSS témy / theme stylesheet', () => {
  const lyceum = tema();
  const css = vytvorCssTemy(lyceum);

  it('passes the print gate and is deterministic', () => {
    overBranu(css);
    assert.equal(vytvorCssTemy(lyceum), css);
    assert.equal(vytvorCssTemy(tema()), css, 'the same theme parsed twice');
    assert.ok(css.startsWith('/* Prometeum – téma „lyceum“'));
    assert.ok(css.includes(PORADIE_VRSTIEV_PORTALU));
    assert.ok(css.length < 256 * 1024, 'ADR-0016 limit for CSS');
  });

  it('writes every surface in all four themes in OKLCH and in the sRGB fallback', () => {
    const farby = odvodPovrchy(lyceum);
    const povrchy = POVRCHY.slice(0, 7 + LYCEUM.kategorie.odtiene.length);
    const [oklch = '', srgb = ''] = css.split('@supports not (color: oklch(0% 0 0))');
    for (const id of TEMY_ID) {
      for (const povrch of povrchy) {
        const tokeny = farby.temy[id][povrch] as Tema;
        const selektor = povrch === 'stranka' ? ':root, [data-povrch="stranka"] {' : `[data-povrch="${povrch}"] {`;
        const riadokO = oklch.split('\n').find((r) => r.includes(selektor) && r.includes(formatujOklch(tokeny.pozadie)) && r.includes(formatujOklch(tokeny.zameranie)));
        assert.ok(riadokO, `${id}/${povrch} oklch`);
        for (const token of FAREBNE_TOKENY) assert.ok(riadokO.includes(`--farba-${token}: ${formatujOklch(tokeny[token])};`), `${id}/${povrch}/${token}`);
        const riadokH = srgb.split('\n').find((r) => r.includes(selektor) && r.includes(naHex(tokeny.pozadie)) && r.includes(naHex(tokeny.text)));
        assert.ok(riadokH, `${id}/${povrch} hex`);
      }
    }
    assert.doesNotMatch(css, /data-povrch="kat-6"/, 'only the theme categories');
    for (const media of ['(prefers-color-scheme: dark)', '(prefers-contrast: more)', '(prefers-contrast: more) and (prefers-color-scheme: dark)']) {
      assert.equal(css.split(`@media ${media} {`).length - 1, 2, media);
    }
  });

  it('keeps text, links and the two-colour focus ring readable on every surface (C40)', () => {
    const farby = odvodPovrchy(lyceum);
    for (const id of TEMY_ID) {
      const minText = jeVysokyKontrast(id) ? MIN_KONTRAST_VYSOKY : MIN_KONTRAST.text;
      const minUi = jeVysokyKontrast(id) ? MIN_KONTRAST_VYSOKY : MIN_KONTRAST.ui;
      for (const [povrch, t] of Object.entries(farby.temy[id]) as [string, Tema][]) {
        for (const popredie of ['text', 'text-tlmeny', 'odkaz'] as const) {
          assert.ok(kontrast(t[popredie], t.pozadie) >= minText, `${id}/${povrch}: ${popredie}`);
        }
        assert.ok(kontrast(t['akcent-na'], t.akcent) >= minText, `${id}/${povrch}: button`);
        // Obrys zameranie na leme vo farbe pozadia toho istého povrchu. / The ring sits on a rim of the surface background.
        assert.ok(kontrast(t.zameranie, t.pozadie) >= minUi, `${id}/${povrch}: focus`);
      }
      // Obrátené tlačidlo na páse akcent má farbu obrysu – oddelí ich medzera vo farbe pásu. / Inverted button on the band.
      const pas = farby.temy[id].akcent as Tema;
      assert.equal(formatujOklch(pas.akcent), formatujOklch(pas.zameranie));
      assert.ok(kontrast(pas.zameranie, pas.pozadie) >= minUi);
    }
  });

  it('writes shape and type tokens from the numbers of the theme', () => {
    for (const riadok of [
      '--tema-zaoblenie-ovladac: var(--zaoblenie-plne);', '--tema-zaoblenie-karta: 1.5rem;', '--tema-zaoblenie-sekcia: 1.75rem;',
      '--tema-sirka: 75rem;', '--tema-ciel: 2.75rem;', '--tema-pismo-nadpisy: var(--pismo-kniha);', '--tema-hrubka-nadpisov: 600;',
      '--tema-h1: var(--typo-5);', '--tema-h2: var(--typo-3);', '--tema-nadtitulok-farba: var(--farba-odkaz);', '--tema-ponuka-riadok: 100%;',
      '--tema-pata-stlpce: 3;', '--tema-zdvih: -0.125rem;', '--tema-ciara-sekcii: var(--tema-okraj) solid var(--farba-okraj);',
    ]) assert.ok(css.includes(riadok), riadok);
    const ina = vytvorCssTemy(tema((t) => {
      t['zaoblenie'] = { ovladac: 6, karta: 0, sekcia: 48, obrazok: 0 };
      t['okraj'] = { hrubka: 2, farba: 'kontrastna' };
      t['ciara'] = { sekcie: 'dvojita' };
      t['tien'] = 'tvrdy';
      t['pohyb'] = { hover: 'ziadny' };
      t['pisma'] = { ...t['pisma'], nadpisy: { ...t['pisma'].nadpisy, rodina: 'rozhranie', velkePismena: true, mierka: 'vyrazna' }, displej: false, nadtitulok: { velkePismena: false, prestrkanie: 0, farba: 'tlmeny', styl: 'cislo-sekcie' }, citat: { rodina: 'rozhranie', kurziva: false } };
      t['obrazky'] = { popis: 'kurziva', ram: 'tenky' };
      t['hlavicka'] = { ...t['hlavicka'], variant: 'jeden-riadok', aktivna: 'pilulka', jazyky: 'kruhy' };
      t['pata'] = { ...t['pata'], dekor: 'zvisle-ciary', zaoblenieHore: true };
    }));
    overBranu(ina);
    for (const riadok of [
      '--tema-zaoblenie-ovladac: 0.375rem;', '--tema-okraj-farba: var(--farba-text);', '--tema-ciara-sekcii: 0.3125rem double var(--farba-text);',
      '--tema-tien: 0.25rem 0.25rem 0 var(--farba-text);', '--tema-zdvih: 0;', '--tema-nadpisy-pismena: uppercase;', '--tema-h1: var(--typo-6);',
      '--tema-displej: var(--typo-6);', '--tema-nadtitulok-farba: var(--farba-text-tlmeny);', '--tema-citat-styl: normal;', '--tema-popis-obrazka: italic;',
      '--tema-ponuka-riadok: auto;', '--tema-pata-zaoblenie: var(--tema-zaoblenie-sekcia);', 'counter(sekcia, decimal-leading-zero)',
      'border-radius: var(--zaoblenie-plne); min-inline-size: var(--tema-ciel)', 'background: var(--farba-akcent); color: var(--farba-akcent-na)',
      '.pata-stlpec { border-inline-start',
    ]) assert.ok(ina.includes(riadok), riadok);
    const vyplna = vytvorCssTemy(tema((t) => {
      t['hlavicka'] = { ...t['hlavicka'], aktivna: 'vyplna' };
      t['pata'] = { ...t['pata'], dekor: 'pruh-kategorii' };
      t['tien'] = 'farebny-spodny';
    }));
    overBranu(vyplna);
    assert.ok(vyplna.includes('.ponuka-siroka a[aria-current="page"] { background: var(--farba-plocha-tlmena); }'));
    assert.match(vyplna, /border-image: linear-gradient\(90deg, (oklch\([^)]+\) [\d.]+% [\d.]+%(, )?){6}\) 1;/);
    assert.ok(vyplna.includes('--tema-tien: 0 0.375rem 0 var(--farba-akcent);'));
  });

  // Vlastnosť s `var()` sa vyhodnotí tam, kde je zapísaná: len na :root by mal nadtitulok na tmavom povrchu farbu
  // odkazu zo stránky. / A custom property resolves where it is declared, so colour-based ones belong to every surface.
  it('declares every token that takes a surface colour on every surface, never on :root only', () => {
    for (const vstup of [css, vytvorCssTemy(tema((t) => { t['tien'] = 'tvrdy'; t['obrazky'] = { popis: 'normalny', ram: 'tenky' }; t['pisma'].nadtitulok.farba = 'tlmeny'; }))]) {
      const pravidla = [...vstup.matchAll(/^ {2}([^{}\n@][^{}\n]*) \{\n([^{}]*)\n {2}\}/gm)];
      const farebne = pravidla.flatMap(([, selektor = '', telo = '']) => telo.split('\n').filter((r) => /^\s*--tema-[a-z0-9-]+:.*var\(--farba-/.test(r)).map((r) => [selektor, r.trim()] as const));
      assert.ok(farebne.length >= 3);
      for (const [selektor, riadok] of farebne) assert.equal(selektor, ':root, [data-povrch]', riadok);
      assert.ok(farebne.some(([, riadok]) => riadok.startsWith('--tema-nadtitulok-farba:')));
    }
  });

  it('uses system colours on every surface in forced-colours mode', () => {
    const blok = css.slice(css.indexOf('@media (forced-colors: active)'));
    assert.ok(blok.includes(':root, [data-povrch] {'));
    for (const token of FAREBNE_TOKENY) assert.ok(blok.includes(`--farba-${token}: ${SYSTEMOVE_FARBY[token]};`), token);
  });

  it('takes a valid portal accent and ignores an invalid or hostile one', () => {
    const modry = vytvorCssTemy(lyceum, { odtien: 262, sytost: 0.12 });
    overBranu(modry);
    assert.notEqual(modry, css);
    assert.ok(modry.includes(formatujOklch((odvodPovrchy(lyceum, { odtien: 262, sytost: 0.12 }).temy.svetla.stranka as Tema).akcent)));
    for (const zly of [{ odtien: '1;}</style>', sytost: 0.1 }, { odtien: 400, sytost: 0.1 }, 'red', { odtien: Number.NaN, sytost: 0.1 }, { odtien: 10, sytost: 0.5 }]) {
      assert.equal(vytvorCssTemy(lyceum, zly), css, JSON.stringify(zly));
    }
    assert.equal(vytvorCssTemy(lyceum, null), css);
  });

  it('accepts only themes from parseTemaSablony and survives a polluted prototype', () => {
    assert.throws(() => vytvorCssTemy(kopia(lyceum)), TypeError);
    assert.throws(() => vytvorCssTemy(LYCEUM), TypeError);
    assert.throws(() => vzhladTemy(kopia(lyceum)), TypeError);
    const proto = Object.prototype as Record<string, unknown>;
    try {
      proto['ovladac'] = '1px;}</style><script>';
      proto['id'] = '*/ @import url(x)';
      const znovu = vytvorCssTemy(tema());
      assert.equal(znovu, css);
    } finally {
      delete proto['ovladac'];
      delete proto['id'];
    }
    // Text z témy sa do CSS nedostane – id má prísnu syntax. / Theme text never reaches the CSS; ids are strict.
    assert.equal(parseTemaSablony({ ...kopia(LYCEUM), id: 'x*/ @import' }).ok, false);
  });

  it('derives the HTML-relevant choices for the core rendering context', () => {
    assert.deepEqual({ ...vzhladTemy(lyceum) }, { hlavicka: 'stranka', lista: 'tlmeny', den: true, pata: 'tmavy', kategorie: 6 });
    assert.ok(Object.isFrozen(vzhladTemy(lyceum)));
    const bez = tema((t) => {
      t['hlavicka'] = { ...t['hlavicka'], povrch: 'tmavy', lista: null };
      t['pata'] = { ...t['pata'], povrch: 'tlmeny' };
      t['kategorie'] = { odtiene: [], sytost: 0.1 };
    });
    assert.deepEqual({ ...vzhladTemy(bez) }, { hlavicka: 'tmavy', lista: null, den: false, pata: 'tlmeny', kategorie: 0 });
    overBranu(vytvorCssTemy(bez));
    assert.doesNotMatch(vytvorCssTemy(bez), /kat-0/);
  });
});
