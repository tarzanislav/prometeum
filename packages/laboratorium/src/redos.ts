// T09 – najhoršie vstupy v procese (ADR-0020): čas funkcií na ceste požiadavky (smerovanie, resolvePath, hostiteľ,
// If-None-Match) a brány tlače (tokenizér HTML, pravidlá CSS) pre nepriateľský vstup dĺžky n a 2n, a prehliadka
// každého literálu RegExp v packages/jadro/src a packages/verejna/src s „pumpovanými“ vstupmi končiacimi neúspechom.
// Kritérium (R4): t(2n)/t(n) ≤ 2,5 a čas ≤ 10 ms pri n = 10⁵ – inak podozrenie na ReDoS či O(n²).
// Worst-case inputs in-process: request-path and print-gate functions at n and 2n, plus a sweep of every regex
// literal in the core and the public Worker with pumped, failing inputs.
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkCss, normalizeHost, parseManifest, resolvePath, routeRequest } from '@prometeum/jadro';
import type { Manifest, Portal, PortalRegistry } from '@prometeum/jadro';
import { checkHtml } from '../../jadro/src/tlac/brana.ts';
import { kanonickaCesta } from '../../jadro/src/tlac/cesta.ts';
import { zhodaEtag } from '../../verejna/src/podavanie.ts';

const KOREN = fileURLToPath(new URL('../../../', import.meta.url));

export interface MeranieFunkcie {
  readonly nazov: string;
  readonly n: number;
  readonly tnMs: number;
  readonly t2nMs: number;
  readonly pomer: number;
  readonly ok: boolean;
}

/** Najkratší z niekoľkých behov (ms) – menej šumu z GC a plánovača. / The fastest of a few runs. */
function cas(funkcia: () => unknown, opakovania = 3): number {
  let najlepsi = Number.POSITIVE_INFINITY;
  for (let i = 0; i < opakovania; i += 1) {
    const zaciatok = performance.now();
    funkcia();
    najlepsi = Math.min(najlepsi, performance.now() - zaciatok);
  }
  return najlepsi;
}

/** Pod touto hranicou je pomer len šum. / Below this the ratio is noise. */
const SUM_MS = 1;
const MAX_POMER = 2.5;

/** Odmeria funkciu pre n a 2n; pomer sa posudzuje, len ak 2n trvá aspoň SUM_MS. / Measures n and 2n. */
export function zmerajRast(nazov: string, vstup: (n: number) => string, funkcia: (text: string) => unknown, n: number, limitMs = 10): MeranieFunkcie {
  const a = vstup(n);
  const b = vstup(2 * n);
  const tn = cas(() => funkcia(a), 5);
  const t2n = cas(() => funkcia(b), 5);
  const pomer = t2n / Math.max(tn, 0.001);
  const zaokruhli = (x: number): number => Math.round(x * 1000) / 1000;
  return { nazov, n, tnMs: zaokruhli(tn), t2nMs: zaokruhli(t2n), pomer: zaokruhli(pomer), ok: t2n <= 2 * limitMs && (t2n < SUM_MS || pomer <= MAX_POMER) };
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
export function sondyFunkcii(kontext: KontextT09, n = 100_000): MeranieFunkcie[] {
  const { register, manifest } = kontext;
  const cesta = (text: string): unknown => routeRequest({ method: 'GET', host: 'kniznica.prometeum.app', pathname: text, search: '' }, register, 'prometeum.app');
  const hostitel = (text: string): unknown => routeRequest({ method: 'GET', host: text, pathname: '/', search: '' }, register, 'prometeum.app');
  const html = (text: string): unknown => checkHtml(text, { manifest, jazyk: 'sk', nenajdene: false, assets: undefined });
  // Cesta požiadavky: ≤ 10 ms pri 2n (R4); brána tlače beží pri tlači, nie pri čítaní: ≤ 100 ms (HTML ≤ 1 MiB).
  // Request path ≤ 10 ms at 2n; the print gate runs at print time: ≤ 100 ms.
  const sondy: [string, (n: number) => string, (text: string) => unknown, number?][] = [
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
    ['brána HTML – „<p a=b “ × n', (k) => `<!doctype html><p ${'a=b '.repeat(k / 4)}`, html, 50],
    ['brána HTML – „<div>“ × n', (k) => `<!doctype html>${'<div>'.repeat(k / 5)}`, html, 50],
    ['brána HTML – neukončený komentár', (k) => `<!doctype html><!--${'-'.repeat(k)}`, html, 50],
    ['brána HTML – „&#“ + číslice', (k) => `<!doctype html><p>&#${'9'.repeat(k)}`, html, 50],
    ['brána CSS – „a{b:c}“ × n', (k) => 'a{b:c}'.repeat(k / 6), checkCss, 50],
    ['brána CSS – „/*“ × n', (k) => '/*'.repeat(k / 2), checkCss, 50],
    ['brána CSS – „@media{“ × n', (k) => '@media{'.repeat(k / 7), checkCss, 50],
    ['brána CSS – medzery + „behavior:“', (k) => `${' '.repeat(k)}behavior:`, checkCss, 50],
  ];
  return sondy.map(([nazov, vstup, funkcia, limit]) => zmerajRast(nazov, vstup, funkcia, n, limit));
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
    else if (polozka.name.endsWith('.ts')) vysledok.push(cesta);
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
