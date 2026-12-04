// Vlastný histogram latencií (ADR-0020, kruh 1): logaritmické priehradky s krokom 1 %, pamäť O(1) bez ohľadu na
// počet meraní. Percentil vráti hornú hranicu priehradky – chyba ≤ 1 % hodnoty. / Log-bucket latency histogram.

const KROK = 1.01;
const LN_KROK = Math.log(KROK);
/** Najmenšia rozlíšená hodnota (ms); menšie padnú do prvej priehradky. / The smallest resolved value (ms). */
const MIN_MS = 0.001;
/** 0,001 ms × 1,01^2 400 ≈ 23 min – viac laboratórium nikdy nečaká. / Upper end of the range. */
const PRIEHRADKY = 2400;

export interface SuhrnLatencie {
  readonly pocet: number;
  readonly priemer: number;
  readonly min: number;
  readonly p50: number;
  readonly p95: number;
  readonly p99: number;
  readonly max: number;
}

export class Histogram {
  readonly #pocty = new Uint32Array(PRIEHRADKY);
  #pocet = 0;
  #sucet = 0;
  #min = Number.POSITIVE_INFINITY;
  #max = 0;

  /** Pridá jednu latenciu v ms. / Records one latency in milliseconds. */
  pridaj(ms: number): void {
    const hodnota = Number.isFinite(ms) && ms > 0 ? ms : 0;
    const index = hodnota <= MIN_MS ? 0 : Math.min(PRIEHRADKY - 1, Math.ceil(Math.log(hodnota / MIN_MS) / LN_KROK));
    this.#pocty[index] = (this.#pocty[index] ?? 0) + 1;
    this.#pocet += 1;
    this.#sucet += hodnota;
    if (hodnota < this.#min) this.#min = hodnota;
    if (hodnota > this.#max) this.#max = hodnota;
  }

  get pocet(): number {
    return this.#pocet;
  }

  /** p-tý percentil (0 – 100) v ms; prázdny histogram = 0. / The p-th percentile in ms. */
  percentil(p: number): number {
    if (this.#pocet === 0) return 0;
    const poradie = Math.max(1, Math.ceil((Math.min(100, Math.max(0, p)) / 100) * this.#pocet));
    let spolu = 0;
    for (let index = 0; index < PRIEHRADKY; index += 1) {
      spolu += this.#pocty[index] ?? 0;
      if (spolu >= poradie) return Math.min(this.#max, index === 0 ? MIN_MS : MIN_MS * KROK ** index);
    }
    return this.#max;
  }

  suhrn(): SuhrnLatencie {
    const zaokruhli = (ms: number): number => Math.round(ms * 1000) / 1000;
    return {
      pocet: this.#pocet,
      priemer: zaokruhli(this.#pocet === 0 ? 0 : this.#sucet / this.#pocet),
      min: zaokruhli(this.#pocet === 0 ? 0 : this.#min),
      p50: zaokruhli(this.percentil(50)),
      p95: zaokruhli(this.percentil(95)),
      p99: zaokruhli(this.percentil(99)),
      max: zaokruhli(this.#max),
    };
  }
}
