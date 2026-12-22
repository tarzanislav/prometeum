// Kontrast textov nových sekcií (ADR-0015, dodatok 22. 12. 2026) výpočtom: z portal.css sa prečíta každá farba textu
// a každé pozadie ich pravidiel a každá dvojica musí mať ≥ 4,5 : 1 (vysoký kontrast 7 : 1) na každom povrchu vo všetkých
// 4 témach – aj pri veľkom písme. Nová farba v pravidle sa tak skontroluje sama.
// Computed text contrast of the added sections: every text colour × background used by their rules, on every surface.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { kontrast } from '../src/farby.ts';
import { odvodPovrchy, parseTemaSablony } from '../src/sablona.ts';
import { LYCEUM } from '../src/temy-sablon/lyceum.ts';
import { FAREBNE_TOKENY, MIN_KONTRAST, MIN_KONTRAST_VYSOKY, TEMY_ID, jeVysokyKontrast, type FarebnyToken, type Tema } from '../src/temy.ts';

const css = (await readFile(new URL('../css/portal.css', import.meta.url), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '');
const NOVE = /\.(?:scena|uvod-na-pozadi|uvod-typograficky|rozvrhnutie-mozaika|medzery-ciary|fakt|galeria|kviz|otazk|moznost|pismeno|odpoved|spravna|rozvrh|volno|stlpcov|dnes|lista-den)/;
/** Pozadia bez textu: čiara typografického úvodu, väzba kalendárneho listu. / Backgrounds that never carry text. */
const OZDOBA = new Set(['.uvod-typograficky .uvod-text::before', '.dnes-listok::before']);

const pravidla = [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)].map(([, selektor = '', telo = '']) => [selektor.trim().replace(/\s+/g, ' '), telo] as const).filter(([selektor]) => NOVE.test(selektor));

function tokeny(vlastnost: RegExp): FarebnyToken[] {
  const mena = pravidla.filter(([selektor]) => !OZDOBA.has(selektor)).flatMap(([, telo]) => [...telo.matchAll(vlastnost)].map(([, token = '']) => token));
  for (const meno of mena) assert.ok((FAREBNE_TOKENY as readonly string[]).includes(meno), meno);
  return [...new Set(mena)] as FarebnyToken[];
}

// Strážca N1, N2, N4: pretečenie vidno len v prehliadači (meranie pri revízii), tu sú poistky jeho príčin v CSS.
// Overflow shows only in a browser; these guards cover its causes in the stylesheet.
describe('nové sekcie nepretečú / the added sections do not overflow', () => {
  const telo = (selektor: string): string => pravidla.filter(([s]) => s === selektor).map(([, t]) => t).join('\n');

  it('gives every grid columns that may shrink below the longest word', () => {
    const mriezky = pravidla.filter(([, t]) => /display:\s*grid/.test(t));
    assert.ok(mriezky.length >= 5, String(mriezky.length));
    for (const [selektor, t] of mriezky) assert.match(t, /grid-template-columns:[^;]*(?:minmax\(0,|min\(100%,|minmax\(13rem, 1fr\))/, selektor);
  });

  it('never lays out a value as a flex row, limits big type by its container and lets long words wrap', () => {
    for (const [selektor, t] of pravidla) if (selektor.includes('.fakt-hodnota')) assert.doesNotMatch(t, /display:\s*flex/, selektor);
    assert.match(telo('.fakt-hodnota'), /overflow-wrap:\s*anywhere/);
    assert.match(telo('.fakty-cisla .fakt'), /container-type:\s*inline-size/);
    for (const selektor of ['.uvod-typograficky h1', '.uvod-typograficky.dlhe-slovo h1', '.uvod-typograficky.dlhy-nadpis.dlhe-slovo h1', '.fakty-cisla .fakt-hodnota.dlha', '.fakty-cisla .fakt-hodnota.najdlhsia']) {
      assert.match(telo(selektor), /font-size:\s*min\([^;]*cqi\)/, selektor);
    }
    assert.match(telo('.fakty-cisla .fakt-hodnota'), /--cislo:\s*min\([^;]*cqi\)/);
    assert.match(telo('.moznost > :last-child'), /min-inline-size:\s*0/);
    // Dlhé tlačidlo nestlačí perex typografického úvodu pod 28 znakov, radšej pôjde pod text. / Buttons wrap below.
    assert.match(telo('.uvod-typograficky .uvod-text'), /flex-wrap:\s*wrap/);
    assert.match(telo('.uvod-typograficky .perex'), /flex:\s*1 1 28ch/);
  });
});

describe('papier / paper', () => {
  it('prints the address of the image licence, which a printed link would hide', () => {
    const tlac = css.slice(css.indexOf('@media print'));
    assert.match(tlac, /\.dnes-figura figcaption a\[href\^="https:\/\/creativecommons\.org\/"\]::after\s*\{\s*content:\s*" \(" attr\(href\) "\)"/);
  });
});

describe('kontrast nových sekcií / contrast of the added sections', () => {
  const texty = new Set<FarebnyToken>(['text', ...tokeny(/(?:^|[\s;])color:\s*var\(--farba-([a-z-]+)\)/g)]);
  const pozadia = new Set<FarebnyToken>(['pozadie', ...tokeny(/background(?:-color)?:\s*var\(--farba-([a-z-]+)\)/g)]);

  it('reads the rules it checks', () => {
    assert.ok(pravidla.length > 60, String(pravidla.length));
    assert.deepEqual([...texty].sort(), ['odkaz', 'text', 'text-tlmeny']);
    assert.deepEqual([...pozadia].sort(), ['plocha', 'plocha-tlmena', 'pozadie']);
    // Farby len z tokenov, žiadna priama hodnota ani priehľadnosť pod textom. / Tokens only, no raw colours or opacity.
    for (const [selektor, telo] of pravidla) assert.doesNotMatch(telo, /#[0-9a-f]{3}|\b(?:rgb|hsl|oklch|color-mix)\(|opacity:/i, selektor);
  });

  it('keeps every text at 4.5 : 1 or more on every surface in all four themes', () => {
    const tema = parseTemaSablony(JSON.parse(JSON.stringify(LYCEUM)));
    assert.ok(tema.ok);
    const farby = odvodPovrchy(tema.tema);
    let dvojice = 0;
    for (const id of TEMY_ID) {
      const minimum = jeVysokyKontrast(id) ? MIN_KONTRAST_VYSOKY : MIN_KONTRAST.text;
      for (const [povrch, farebnost] of Object.entries(farby.temy[id]) as [string, Tema][]) {
        for (const popredie of texty) {
          for (const pozadie of pozadia) {
            const pomer = kontrast(farebnost[popredie], farebnost[pozadie]);
            assert.ok(pomer >= minimum, `${id}/${povrch}: ${popredie} na ${pozadie} = ${pomer.toFixed(2)}`);
            dvojice += 1;
          }
        }
      }
    }
    assert.equal(dvojice, 4 * 13 * 3 * 3);
  });
});
