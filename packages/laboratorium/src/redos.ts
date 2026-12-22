// T09 – najhoršie vstupy v procese (ADR-0020): rast času procesora funkcií na ceste požiadavky (smerovanie,
// resolvePath, hostiteľ, If-None-Match) a brány tlače (tokenizér HTML, pravidlá CSS) pre nepriateľský vstup n a 4n
// (4n = 10⁵), a prehliadka každého literálu RegExp v packages/jadro/src a packages/verejna/src s „pumpovanými“ vstupmi
// končiacimi neúspechom. Kritérium: pomer t(4n)/t(n) ≤ 8 – inak podozrenie na ReDoS či O(n²).
// Worst-case inputs in-process: request-path and print-gate functions at n and 4n, plus a sweep of every regex
// literal in the core and the public Worker with pumped, failing inputs.
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkCss, normalizeHost, parseManifest, resolvePath, routeRequest } from '@prometeum/jadro';
import type { Manifest, Portal, PortalRegistry } from '@prometeum/jadro';
import { checkHtml } from '../../jadro/src/tlac/brana.ts';
import { kanonickaCesta } from '../../jadro/src/tlac/cesta.ts';
import { zhodaEtag } from '../../verejna/src/podavanie.ts';
import { LINEARNE, pomerRastu } from '../../jadro/test/support/cas.ts';

const KOREN = fileURLToPath(new URL('../../../', import.meta.url));

export interface MeranieFunkcie {
  readonly nazov: string;
  readonly n: number;
  /** čas procesora jedného behu pre n a 4n (ms, informatívne) / CPU time of one run (informative) */
  readonly tnMs: number;
  readonly t4nMs: number;
  /** pomer času procesora 4n / n (lineárne ≈ 4, kvadratické ≈ 16) / the 4n / n CPU-time ratio */
  readonly pomer: number;
  readonly ok: boolean;
}

/** Najkratší čas procesora tohto procesu z niekoľkých behov (ms); iné procesy ho nepredĺžia. / Fastest CPU time. */
function cas(funkcia: () => unknown, opakovania = 3): number {
  let najlepsi = Number.POSITIVE_INFINITY;
  for (let i = 0; i < opakovania; i += 1) {
    const zaciatok = process.cpuUsage();
    funkcia();
    const { user, system } = process.cpuUsage(zaciatok);
    najlepsi = Math.min(najlepsi, (user + system) / 1000);
  }
  return najlepsi;
}

/** Pod touto hranicou je pomer v prehliadke RegExp len šum. / Below this a sweep ratio is noise. */
const SUM_MS = 1;

/**
 * Rast funkcie ako pomer času procesora pre vstup 4n a n – ten istý prístup ako časové testy jadra (pomocník
 * packages/jadro/test/support/cas.ts, audit S9): bez absolútnych limitov, pomer ≤ 8 (medzi lineárnym 4 a kvadratickým
 * 16). Absolútne časy sú len informatívne. / Growth as the 4n / n CPU-time ratio, the same approach as the core tests.
 */
export function zmerajRast(nazov: string, vstup: (n: number) => string, funkcia: (text: string) => unknown, n: number): MeranieFunkcie {
  const pomer = pomerRastu(vstup, funkcia, n);
  const zaokruhli = (x: number): number => Math.round(x * 1000) / 1000;
  const a = vstup(n);
  const b = vstup(4 * n);
  return { nazov, n, tnMs: zaokruhli(cas(() => funkcia(a))), t4nMs: zaokruhli(cas(() => funkcia(b))), pomer: zaokruhli(pomer), ok: pomer <= LINEARNE };
}

/** Kontext funkcií: register a manifest vytlačenej ukážky. / Registry and a printed manifest. */
export interface KontextT09 {
  readonly register: PortalRegistry;
  readonly manifest: Manifest;
}

/** Overený manifest pre resolvePath a bránu. / Validates a manifest text for the probes. */
export function manifestPreT09(text: string, portal: Portal): Manifest {
  const vysledok = parseManifest(text, { portal, domena: 'prometeum.app' });
  if (!vysledok.ok) throw new Error('manifest ukážky je neplatný');
  return vysledok.manifest;
}

/** Funkcie na ceste požiadavky a v bráne tlače s nepriateľskými vstupmi. / Probes of the request path and gate. */
export function sondyFunkcii(kontext: KontextT09, n = 25_000): MeranieFunkcie[] {
  const { register, manifest } = kontext;
  const cesta = (text: string): unknown => routeRequest({ method: 'GET', host: 'kniznica.prometeum.app', pathname: text, search: '' }, register, 'prometeum.app');
  const hostitel = (text: string): unknown => routeRequest({ method: 'GET', host: text, pathname: '/', search: '' }, register, 'prometeum.app');
  const html = (text: string): unknown => checkHtml(text, { manifest, jazyk: 'sk', nenajdene: false, assets: new Set() });
  const sondy: [string, (n: number) => string, (text: string) => unknown][] = [
    ['routeRequest – cesta „/a/a/…“', (k) => `/${'a/'.repeat(k / 2)}`, cesta],
    ['routeRequest – cesta „%%%…“', (k) => `/${'%'.repeat(k)}`, cesta],
    ['routeRequest – dotaz pri www', (k) => `?${'a='.repeat(k / 2)}`, (text) => routeRequest({ method: 'GET', host: 'www.prometeum.app', pathname: '/', search: text }, register, 'prometeum.app')],
    ['routeRequest – hostiteľ „a.a.…“', (k) => `${'a.'.repeat(k / 2)}prometeum.app`, hostitel],
    ['routeRequest – hostiteľ „a-a-…!“', (k) => `${'a-'.repeat(k / 2)}!`, hostitel],
    ['normalizeHost – „0“ × n + port', (k) => `${'0'.repeat(k)}:99999`, normalizeHost],
    ['resolvePath – „/A/A/…“', (k) => `/${'A/'.repeat(k / 2)}`, (text) => resolvePath(text, manifest)],
    ['resolvePath – „/./…“', (k) => '/.'.repeat(k / 2), (text) => resolvePath(text, manifest)],
    ['kanonickaCesta – „/index.html“ × n', (k) => '/index.html'.repeat(k / 11), (text) => kanonickaCesta(text, 'sk')],
    ['If-None-Match – „W/\"a\",“ × n', (k) => 'W/"a",'.repeat(k / 6), (text) => zhodaEtag(text, 'a'.repeat(64))],
    ['brána HTML – „<p a=b “ × n', (k) => `<!doctype html><p ${'a=b '.repeat(k / 4)}`, html],
    ['brána HTML – „<div>“ × n', (k) => `<!doctype html>${'<div>'.repeat(k / 5)}`, html],
    ['brána HTML – neukončený komentár', (k) => `<!doctype html><!--${'-'.repeat(k)}`, html],
    ['brána HTML – „&#“ + číslice', (k) => `<!doctype html><p>&#${'9'.repeat(k)}`, html],
    ['brána CSS – „a{b:c}“ × n', (k) => 'a{b:c}'.repeat(k / 6), checkCss],
    ['brána CSS – „/*“ × n', (k) => '/*'.repeat(k / 2), checkCss],
    ['brána CSS – „url( “ × n', (k) => 'url( '.repeat(k / 5), checkCss],
    ['brána CSS – „"\\"“ × n', (k) => '"\\"'.repeat(k / 3), checkCss],
    ['brána CSS – „@media{“ × n', (k) => '@media{'.repeat(k / 7), checkCss],
    ['brána CSS – medzery + „behavior:“', (k) => `${' '.repeat(k)}behavior:`, checkCss],
  ];
  return sondy.map(([nazov, vstup, funkcia]) => zmerajRast(nazov, vstup, funkcia, n));
}

/** Literály RegExp v zdrojoch (heuristika: „/…/príznaky“ po =, (, „,“, :, [, !, &, |, ?, return). / Regex literals. */
export function literalyRegExp(zdroj: string): RegExp[] {
  const vysledok: RegExp[] = [];
  const LITERAL = /(?:^|[=(,:[!&|?]|\breturn)\s*\/((?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[*])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])*)\/([dgimsuyv]*)/gm;
  for (const zhoda of zdroj.matchAll(LITERAL)) {
    try {
      vysledok.push(new RegExp(zhoda[1] ?? '', (zhoda[2] ?? '').replace(/[gy]/g, '')));
    } catch {
      // nie je to regulárny výraz (delenie v komentári…) / not a regex
    }
  }
  return vysledok;
}

async function zdroje(priecinok: string): Promise<string[]> {
  const vysledok: string[] = [];
  for (const polozka of await readdir(priecinok, { withFileTypes: true })) {
    const cesta = join(priecinok, polozka.name);
    if (polozka.isDirectory()) vysledok.push(...(await zdroje(cesta)));
    // `.vzorka` = zámerne zlé výrazy pre test prehliadky; nie sú .ts, aby ich CodeQL nehlásil ako kód projektu.
    // `.vzorka` = deliberately bad expressions for the sweep test; not .ts, so CodeQL does not report them as project code.
    else if (polozka.name.endsWith('.ts') || polozka.name.endsWith('.vzorka')) vysledok.push(cesta);
  }
  return vysledok.sort();
}

export interface VysledokPrehliadky {
  readonly vyrazov: number;
  readonly vstupov: number;
  readonly podozrive: readonly { readonly subor: string; readonly vyraz: string; readonly vstup: string; readonly n: number; readonly ms: number; readonly pomer: number }[];
}

const PUMPY = ['a', 'A', '0', ' ', '-', '.', '/', '%', '\\', '"', '<', '=', ':', ';', ',', '_', '#', '\t', '\n', 'é', '​', 'ab', 'a-', 'a.', 'a ', '/a', '0.', '&#', '<a', 'a=', '--', 'W/"a",'];
const KONCE = ['!', '\u0000', '\n!'];

/**
 * Prehliadka všetkých literálov RegExp: pre každú pumpu zdvojnásobuje n od 2 po `maxN`; pri vstupe s časom
 * ≥ 1 ms a pomere > 2,5 (alebo čase > 100 ms) je výraz podozrivý. / Sweeps every regex literal with pumped inputs.
 */
export async function prehliadkaRegExp(maxN = 16_384, priecinky = ['packages/jadro/src', 'packages/verejna/src']): Promise<VysledokPrehliadky> {
  const podozrive: { subor: string; vyraz: string; vstup: string; n: number; ms: number; pomer: number }[] = [];
  let vyrazov = 0;
  let vstupov = 0;
  for (const priecinok of priecinky) {
    for (const subor of await zdroje(join(KOREN, priecinok))) {
      const relativny = subor.slice(KOREN.length);
      for (const vyraz of literalyRegExp(await readFile(subor, 'utf8'))) {
        vyrazov += 1;
        for (const pumpa of PUMPY) {
          for (const koniec of KONCE) {
            vstupov += 1;
            let predosly = 0;
            // Malé n po štyroch (exponenciálny rast sa prejaví skôr, než by test visel), potom zdvojovanie.
            // Small n in steps of four (exponential blow-up shows before it could hang), then doubling.
            for (let n = 4; n <= maxN; n = n < 32 ? n + 4 : n * 2) {
              const text = pumpa.repeat(n) + koniec;
              let ms = cas(() => vyraz.test(text), 2);
              let pomer = predosly > 0 ? ms / predosly : 1;
              if (ms <= 100 && ms >= SUM_MS && pomer > 3.2) {
                // Podozrenie potvrdí až opakované meranie n a predošlého n (GC či JIT by inak hlásili šum).
                // Confirm with repeated measurements of this and the previous n – GC or JIT would otherwise be noise.
                const predosleN = n <= 32 ? n - 4 : n / 2;
                const predosly2 = pumpa.repeat(predosleN) + koniec;
                ms = cas(() => vyraz.test(text), 5);
                pomer = ms / Math.max(cas(() => vyraz.test(predosly2), 5), 0.0001);
              }
              if (ms > 100 || (ms >= SUM_MS && pomer > 3.2)) {
                podozrive.push({ subor: relativny, vyraz: String(vyraz), vstup: `${JSON.stringify(pumpa)} × ${n} + ${JSON.stringify(koniec)}`, n, ms: Math.round(ms * 1000) / 1000, pomer: Math.round(pomer * 100) / 100 });
                break;
              }
              predosly = Math.max(ms, 0.0001);
            }
          }
        }
      }
    }
  }
  return { vyrazov, vstupov, podozrive };
}
