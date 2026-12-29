// Falošné R2 a Cache API pre testy podávania (ADR-0016, bod 12 a): R2 s počítadlom podľa kľúča, oneskorením,
// výnimkou a zlým obsahom či veľkosťou; Cache API s hodinami (záznam vyprší po max-age). Plus vytlačené portály.
// Fake R2 (per-key counters, delay, exceptions, bad content or size) and a Cache API with a clock; printed portals.
import { createHash } from 'node:crypto';
import { parseRegistry } from '@prometeum/jadro';
import type { PortalRegistry } from '@prometeum/jadro';
import type { CitacR2, KesTlace, ObjektR2 } from '../../src/podavanie.ts';

export const DOMAIN = 'prometeum.app';

export class Hodiny {
  cas = Date.parse('2026-12-04T10:00:00Z');
  readonly teraz = (): number => this.cas;
  posun(ms: number): void {
    this.cas += ms;
  }
}

/** Objekt, aký vracia čítač: veľkosť a telo ako prúd. / An object as the reader returns it. */
export function objektR2(bajty: Uint8Array, size = bajty.length, zrusene?: () => void): ObjektR2 {
  const body = new ReadableStream<Uint8Array>({
    pull(ovladac) {
      if (bajty.length > 0) ovladac.enqueue(bajty.slice());
      ovladac.close();
    },
    cancel: () => zrusene?.(),
  }, { highWaterMark: 0 });
  return { size, body };
}

/** Falošné R2 za čítačom: len `get`. / A fake read-only R2 behind the reader. */
export class FalosneR2 implements CitacR2 {
  readonly objekty = new Map<string, Uint8Array>();
  readonly pocty = new Map<string, number>();
  oneskorenie = 0;
  /** kľúče objektov, ktorých telo podávanie zrušilo bez čítania / keys whose body was cancelled unread */
  readonly zrusene: string[] = [];
  /** R2 nikdy neodpovie (uviaznuté I/O). / R2 never answers. */
  visi = false;
  vypadok = false;
  /** obsah, ktorý R2 vráti namiesto uloženého (poškodenie) / content returned instead of the stored one */
  readonly podvrhy = new Map<string, Uint8Array>();
  /** veľkosť, ktorú R2 ohlási namiesto skutočnej / a size reported instead of the real one */
  readonly velkosti = new Map<string, number>();

  get celkom(): number {
    return [...this.pocty.values()].reduce((a, b) => a + b, 0);
  }

  async get(kluc: string): Promise<ObjektR2 | null> {
    this.pocty.set(kluc, (this.pocty.get(kluc) ?? 0) + 1);
    if (this.visi) return new Promise<never>(() => undefined);
    if (this.oneskorenie > 0) await new Promise((resolve) => setTimeout(resolve, this.oneskorenie));
    if (this.vypadok) throw new Error('R2 unavailable: internal detail');
    const bajty = this.podvrhy.get(kluc) ?? this.objekty.get(kluc);
    if (!bajty) return null;
    return objektR2(bajty, this.velkosti.get(kluc), () => this.zrusene.push(kluc));
  }
}

/** Prísľub, ktorý sa nikdy nesplní. / A promise that never settles. */
export const NIKDY = new Promise<never>(() => undefined);

interface Zaznam {
  readonly bajty: Uint8Array;
  readonly hlavicky: [string, string][];
  readonly ulozene: number;
  readonly maxAge: number;
}

/** Falošná Cache API s hodinami: záznam platí max-age sekúnd od uloženia. / A fake Cache API with a clock. */
export class FalosnaKes implements KesTlace {
  readonly zaznamy = new Map<string, Zaznam>();
  /** koľkokrát sa začalo čítať telo záznamu (podľa kľúča) / how often a cached body was read, by key */
  readonly citaniTiel = new Map<string, number>();
  matchov = 0;
  putov = 0;
  deletov = 0;
  vypadok = false;
  /** o koľko ms sa oneskorí otvorenie a vyhľadanie záznamu / delay of open and match in ms */
  oneskorenie = 0;
  /** operácie, ktoré nikdy neodpovedia (uviaznutá Cache API) / operations that never answer */
  readonly visi = new Set<'otvorenie' | 'match' | 'telo' | 'put' | 'delete'>();
  readonly hodiny: Hodiny;

  constructor(hodiny: Hodiny) {
    this.hodiny = hodiny;
  }

  /** `caches.open` – vráti túto cache, alebo uviazne. / Opens this cache, or hangs. */
  readonly otvor = async (): Promise<KesTlace> => {
    if (this.visi.has('otvorenie')) return NIKDY;
    if (this.oneskorenie > 0) await new Promise((resolve) => setTimeout(resolve, this.oneskorenie));
    return this;
  };

  async match(kluc: string): Promise<Response | undefined> {
    this.matchov += 1;
    if (this.visi.has('match')) return NIKDY;
    if (this.oneskorenie > 0) await new Promise((resolve) => setTimeout(resolve, this.oneskorenie));
    if (this.vypadok) throw new Error('cache down');
    const zaznam = this.zaznamy.get(kluc);
    if (!zaznam) return undefined;
    if (this.hodiny.teraz() - zaznam.ulozene >= zaznam.maxAge * 1000) {
      this.zaznamy.delete(kluc);
      return undefined;
    }
    // Telo ako prúd, ktorý sa začne čítať až na požiadanie – počítadlo vidí, či Worker telo naozaj čítal.
    const bajty = zaznam.bajty.slice();
    const telo = new ReadableStream<Uint8Array>({
      pull: (ovladac) => {
        this.citaniTiel.set(kluc, (this.citaniTiel.get(kluc) ?? 0) + 1);
        if (this.visi.has('telo')) return NIKDY;
        if (bajty.length > 0) ovladac.enqueue(bajty);
        ovladac.close();
        return undefined;
      },
    }, { highWaterMark: 0 });
    return new Response(telo, { headers: zaznam.hlavicky });
  }

  async put(kluc: string, odpoved: Response): Promise<void> {
    this.putov += 1;
    if (this.visi.has('put')) return NIKDY;
    if (this.vypadok) throw new Error('cache down');
    const maxAge = Number(/max-age=(\d+)/.exec(odpoved.headers.get('Cache-Control') ?? '')?.[1] ?? 0);
    this.zaznamy.set(kluc, { bajty: new Uint8Array(await odpoved.arrayBuffer()), hlavicky: [...odpoved.headers], ulozene: this.hodiny.teraz(), maxAge });
  }

  async delete(kluc: string): Promise<boolean> {
    this.deletov += 1;
    if (this.visi.has('delete')) return NIKDY;
    if (this.vypadok) throw new Error('cache down');
    return this.zaznamy.delete(kluc);
  }
}

const sha = (bajty: Uint8Array): string => createHash('sha256').update(bajty).digest('hex');
const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

export interface Vytlacene {
  readonly manifest: string;
  readonly objekty: Map<string, Uint8Array>;
  /** cesta → telo (pre porovnanie) / path → body */
  readonly tela: Map<string, string>;
  readonly css: string;
}

/**
 * Vytlačený portál na testy Workera: HTML je obyčajný text (Worker ho neoveruje, len veľkosť a hash), objekty sú
 * pomenované SHA-256. `verzia` mení obsah (nová tlač). / A printed portal for Worker tests.
 */
export function vytlac(slug: string, jazyky: readonly string[], verzia = 1): Vytlacene {
  const objekty = new Map<string, Uint8Array>();
  const tela = new Map<string, string>();
  const subory: Record<string, unknown> = {};
  const pridaj = (typ: string, obsah: Uint8Array): { hash: string; typ: string; velkost: number } => {
    const hash = sha(obsah);
    objekty.set(`${slug}/o/${hash}.${typ}`, obsah);
    return { hash, typ, velkost: obsah.length };
  };
  const stranka = (cesta: string): void => {
    const telo = `<!doctype html><title>${slug} ${cesta} v${verzia}</title>`;
    tela.set(cesta, telo);
    subory[cesta] = pridaj('html', utf8(telo));
  };
  const [predvoleny = 'sk'] = jazyky;
  for (const jazyk of jazyky) {
    const uvod = jazyk === predvoleny ? '/' : `/${jazyk}/`;
    stranka(uvod);
    stranka(`${uvod}novinky/`);
  }
  stranka('/novinky/strana-2/');
  const css = `@layer tema { :root { --portal: "${slug}"; } }`;
  const cssPolozka = pridaj('css', utf8(css));
  subory[`/o/${cssPolozka.hash}.css`] = cssPolozka;
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, slug.length, verzia]);
  const pngPolozka = pridaj('png', png);
  subory[`/o/${pngPolozka.hash}.png`] = pngPolozka;
  const nenajdene: Record<string, unknown> = {};
  for (const jazyk of jazyky) {
    const telo = `<!doctype html><title>404 ${slug} ${jazyk}</title><meta name="robots" content="noindex">`;
    tela.set(`404:${jazyk}`, telo);
    nenajdene[jazyk] = pridaj('html', utf8(telo));
  }
  const manifest = JSON.stringify({ schema: 1, portal: slug, domena: DOMAIN, vytlacene: '2026-12-04T00:00:00Z', jazyky, predvolenyJazyk: predvoleny, subory, nenajdene });
  objekty.set(`${slug}/manifest.json`, utf8(manifest));
  return { manifest, objekty, tela, css: `/o/${cssPolozka.hash}.css` };
}

export function registerPublikovanych(): PortalRegistry {
  const result = parseRegistry({
    schema: 1,
    portals: [
      { slug: 'kniznica', status: 'published', languages: ['sk', 'cs', 'en'], defaultLanguage: 'sk', name: { sk: 'Knižnica', cs: 'Knihovna', en: 'Library' } },
      { slug: 'galeria', status: 'published', languages: ['sk', 'en'], defaultLanguage: 'sk', name: { sk: 'Galéria', en: 'Gallery' } },
      { slug: 'ucebne', status: 'preparing', languages: ['sk', 'en'], defaultLanguage: 'sk', name: { sk: 'Učebne', en: 'Classrooms' } },
    ],
  });
  if (!result.ok) throw new Error('register');
  return result.registry;
}
