// Spoločné statické súbory portálov v site/assets/ (ADR-0016 bod 9): ploché mená `meno.<hash>.<typ>`, kde hash je
// prvých 16 znakov SHA-256 obsahu v hex. Z tokenov, základu, písiem, ikon a css/portal.css vznikne jeden súbor
// `portal.<hash>.css`; ikony a motívy sa zapíšu ako SVG; písma (woff2) sú v site/assets/ priamo (PISMA.md).
// Modul src/assets.ts so zoznamom ciest je tiež vygenerovaný. Test overí, že všetko je aktuálne.
// Builds the shared hashed assets and the src/assets.ts module; a test checks that the committed files are current.
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { PORADIE_VRSTIEV_PORTALU } from '../src/css-temy.ts';
import { vytvorCss } from '../src/css.ts';
import { IKONY, MOTIVY, svgIkony, svgMotivu, type MenoIkony, type MenoMotivu } from '../src/ikony.ts';
import { PREDNACITAT, SUBORY_PISIEM, vytvorCssPisiem } from '../src/pisma.ts';

export const SITE_ASSETS = new URL('../../../site/assets/', import.meta.url);
export const MODUL_ASSETS = new URL('../src/assets.ts', import.meta.url);
const CSS = new URL('../css/', import.meta.url);

/** Prvých 16 znakov SHA-256 v hex. / The first 16 hex digits of SHA-256. */
export function hash16(obsah: string | Uint8Array): string {
  return createHash('sha256').update(obsah).digest('hex').slice(0, 16);
}

/** Meno súboru s hashom; vzor zhodný so smerovaním (ADR-0013). / A hashed asset name. */
export const MENO_S_HASHOM = /^([a-z0-9]+(?:-[a-z0-9]+)*)\.([0-9a-f]{16})\.([a-z0-9]+)$/;

/** Súbory, ktoré generátor vytvára (staré verzie zmaže). / Files the generator owns. */
export function jeGenerovany(meno: string): boolean {
  const zhoda = MENO_S_HASHOM.exec(meno);
  if (!zhoda) return false;
  const [, kmen = '', , typ] = zhoda;
  return (kmen === 'portal' && typ === 'css') || (typ === 'svg' && (kmen.startsWith('ikona-') || kmen.startsWith('motiv-')));
}

export interface Assets {
  /** meno súboru v site/assets → obsah / generated file name → content */
  readonly subory: ReadonlyMap<string, string>;
  /** obsah src/assets.ts / the generated module */
  readonly modul: string;
}

const cesta = (meno: string): string => `/assets/${meno}`;

/** Zloží všetky generované súbory (čistá funkcia nad súbormi repozitára). / Builds all generated files. */
export async function zostavAssets(): Promise<Assets> {
  const subory = new Map<string, string>();
  const pridaj = (kmen: string, typ: string, obsah: string): string => {
    const meno = `${kmen}.${hash16(obsah)}.${typ}`;
    subory.set(meno, obsah);
    return meno;
  };

  // Písma: súbory s hashom už ležia v site/assets/ (binárne, zdroj v PISMA.md). / Fonts are committed as is.
  const pisma: Record<string, string> = {};
  for (const meno of await readdir(SITE_ASSETS)) {
    const zhoda = MENO_S_HASHOM.exec(meno);
    if (zhoda && zhoda[3] === 'woff2') pisma[zhoda[1] ?? ''] = cesta(meno);
  }

  const ikony: string[] = [];
  for (const meno of Object.keys(IKONY) as MenoIkony[]) {
    ikony.push(`  .i-${meno} { --ikona: url("${cesta(pridaj(`ikona-${meno}`, 'svg', svgIkony(meno)))}"); }`);
  }
  for (const meno of Object.keys(MOTIVY) as MenoMotivu[]) {
    const a = cesta(pridaj(`motiv-${meno}-a`, 'svg', svgMotivu(meno, 'a')));
    const b = cesta(pridaj(`motiv-${meno}-b`, 'svg', svgMotivu(meno, 'b')));
    ikony.push(`  .m-${meno} { --motiv-a: url("${a}"); --motiv-b: url("${b}"); }`);
  }

  const portal = [
    '/* Prometeum – spoločné CSS stránok portálu (ADR-0016 bod 9). VYGENEROVANÝ SÚBOR: tokeny.css, pisma.ts, ikony.ts,',
    '   zaklad.css a portal.css z packages/dizajn – pnpm --filter @prometeum/dizajn run generuj. */',
    PORADIE_VRSTIEV_PORTALU,
    '',
    vytvorCss(),
    vytvorCssPisiem(pisma),
    '/* Ikony a motívy (ikony.ts) ako masky. / Icons and motifs as masks. */',
    '@layer komponenty {',
    ...ikony,
    '}',
    '',
    await readFile(new URL('zaklad.css', CSS), 'utf8'),
    await readFile(new URL('portal.css', CSS), 'utf8'),
  ].join('\n');
  const css = pridaj('portal', 'css', portal);

  const prednacitat = PREDNACITAT.map((kmen) => {
    const subor = pisma[kmen];
    if (subor === undefined) throw new Error(`Chýba písmo ${kmen} v site/assets/`);
    return subor;
  });
  for (const pismo of SUBORY_PISIEM) if (pisma[pismo.subor] === undefined) throw new Error(`Chýba písmo ${pismo.subor} v site/assets/`);

  const modul = [
    '// Spoločné súbory portálov v site/assets/ (ADR-0016 bod 9). VYGENEROVANÝ SÚBOR – zdroj: scripts/assets.ts;',
    '// nové vygenerovanie: pnpm --filter @prometeum/dizajn run generuj. Tlač ich dá do kontextu vykreslenia (`assets`).',
    '// Generated list of the shared assets for the rendering context.',
    "import { nemenne } from './zaznam.ts';",
    '',
    'export const ASSETS = nemenne({',
    '  /** štýly v poradí / stylesheets in order */',
    `  css: [${JSON.stringify(cesta(css))}],`,
    '  /** písma na prednačítanie / fonts to preload */',
    `  pisma: [${prednacitat.map((p) => JSON.stringify(p)).join(', ')}],`,
    '} as const);',
    '',
  ].join('\n');
  return { subory, modul };
}
