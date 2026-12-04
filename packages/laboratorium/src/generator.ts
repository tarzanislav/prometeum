// Vlastný generátor záťaže (ADR-0020, kruh 1): otvorená slučka s pevnou frekvenciou – požiadavka i je naplánovaná
// na čas začiatok + i / rýchlosť bez ohľadu na odpovede, latencia sa meria od naplánovaného času (pri preťažení
// zahŕňa čakanie – bez „coordinated omission“). Súbežnosť je strop rozbehnutých požiadaviek; čo sa do konca behu
// (+ 2 s) nestihne spustiť, je „nespustené“ (znak nasýtenia). Všetko ide cez posli() z poistky.
// Open-loop load generator with a fixed rate; latency from the scheduled time; a concurrency cap; posli() only.
import { Histogram } from './histogram.ts';
import type { SuhrnLatencie } from './histogram.ts';
import { ChybaPoistky, posli } from './poistka.ts';
import type { Ciel, Odpoved, Poziadavka } from './poistka.ts';

/** Kontrola odpovede: null = v poriadku, inak kód chyby. / A response check: null when fine, else an error code. */
export type Kontrola = (odpoved: Odpoved, index: number) => string | null;

export interface Zataz {
  readonly ciel: Ciel;
  /** požiadavky za sekundu / requests per second */
  readonly rychlost: number;
  readonly trvanieMs: number;
  /** najviac rozbehnutých požiadaviek / the concurrency cap */
  readonly subeznost: number;
  readonly poziadavka: (index: number) => Poziadavka;
  readonly kontrola?: Kontrola;
}

export interface VysledokZataze {
  readonly naplanovane: number;
  readonly odoslane: number;
  readonly nespustene: number;
  readonly odpovede: number;
  readonly statusy: Readonly<Record<string, number>>;
  readonly chybySiete: Readonly<Record<string, number>>;
  readonly zlyhaneKontroly: Readonly<Record<string, number>>;
  /** od naplánovaného času po celé telo / from the scheduled time to the whole body */
  readonly latencia: SuhrnLatencie;
  /** od odoslania po celé telo / from sending to the whole body */
  readonly obsluha: SuhrnLatencie;
  readonly bajty: number;
  readonly trvanieMs: number;
  readonly dosiahnutaRychlost: number;
}

/** Rezerva po skončení plánovania na spustenie oneskorených požiadaviek. / Grace period for late starts. */
const REZERVA_MS = 2000;

function pripocitaj(mapa: Record<string, number>, kluc: string): void {
  mapa[kluc] = (mapa[kluc] ?? 0) + 1;
}

/** Spustí záťaž s otvorenou slučkou a počká na všetky rozbehnuté požiadavky. / Runs an open-loop load. */
export function spustiZataz(zataz: Zataz): Promise<VysledokZataze> {
  if (!(zataz.rychlost > 0) || !(zataz.trvanieMs > 0) || !(zataz.subeznost >= 1)) throw new RangeError('zlé parametre záťaže');
  const interval = 1000 / zataz.rychlost;
  const naplanovane = Math.max(1, Math.floor(zataz.trvanieMs / interval));
  const latencia = new Histogram();
  const obsluha = new Histogram();
  const statusy: Record<string, number> = {};
  const chybySiete: Record<string, number> = {};
  const zlyhaneKontroly: Record<string, number> = {};
  let dalsi = 0;
  let bezi = 0;
  let odpovede = 0;
  let bajty = 0;
  let planovanieSkoncilo = false;
  const zaciatok = performance.now();

  return new Promise<VysledokZataze>((resolve) => {
    const dokonci = (): void => {
      const trvanie = performance.now() - zaciatok;
      resolve({
        naplanovane,
        odoslane: dalsi,
        nespustene: naplanovane - dalsi,
        odpovede,
        statusy,
        chybySiete,
        zlyhaneKontroly,
        latencia: latencia.suhrn(),
        obsluha: obsluha.suhrn(),
        bajty,
        trvanieMs: Math.round(trvanie),
        dosiahnutaRychlost: Math.round((odpovede / (trvanie / 1000)) * 10) / 10,
      });
    };
    const spusti = (index: number, planovany: number): void => {
      bezi += 1;
      Promise.resolve()
        .then(() => posli(zataz.ciel, zataz.poziadavka(index)))
        .then(
          (odpoved) => {
            odpovede += 1;
            bajty += odpoved.telo.length;
            latencia.pridaj(performance.now() - planovany);
            obsluha.pridaj(odpoved.ms);
            pripocitaj(statusy, String(odpoved.status));
            const chyba = zataz.kontrola?.(odpoved, index) ?? null;
            if (chyba !== null) pripocitaj(zlyhaneKontroly, chyba);
          },
          (error: unknown) => pripocitaj(chybySiete, error instanceof ChybaPoistky ? error.kod : 'neznama'),
        )
        .finally(() => {
          bezi -= 1;
          if (planovanieSkoncilo && bezi === 0) dokonci();
        });
    };
    const tik = (): void => {
      const teraz = performance.now();
      while (dalsi < naplanovane && zaciatok + dalsi * interval <= teraz && bezi < zataz.subeznost) {
        spusti(dalsi, zaciatok + dalsi * interval);
        dalsi += 1;
      }
      if (dalsi >= naplanovane || teraz - zaciatok > zataz.trvanieMs + REZERVA_MS) {
        planovanieSkoncilo = true;
        if (bezi === 0) dokonci();
        return;
      }
      setTimeout(tik, 1);
    };
    tik();
  });
}
