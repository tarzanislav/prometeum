// T35 – model nákladov útoku (ADR-0020, bod 6; ADR-0017 bod 4 a 7). Ceny Workers Paid a R2 k 4. 12. 2026 (rešerš R4,
// S12, S17). Najhorší prípad: mesačné množstvá v cene sú už vyčerpané, takže každá požiadavka sa platí:
//   náklad/deň = R/10⁶ × 0,30 + R × c/10⁶ × 0,02 + B/10⁶ × 0,36   [USD]
// R = požiadavky Workera za deň, c = ms CPU na požiadavku, B = operácie R2 triedy B za deň (= R × b, b = operácie
// na požiadavku). Kritérium (rozhodnutie koordinátora): jedna IP na hranici rate limitu 1 500/10 s ≤ 4 USD/deň;
// roj obmedzí limit výdavkov V3 (20 USD, upozornenie pri 50 %), oneskorenie vynútenia ≤ 10 min sa pripočíta.
// Attack cost model with Workers Paid and R2 prices; worst case with the included monthly amounts already used up.

export const CENNIK = Object.freeze({
  /** USD za milión požiadaviek nad 10 mil./mes. / USD per million requests */
  poziadavky: 0.3,
  /** USD za milión ms CPU nad 30 mil./mes. / USD per million CPU ms */
  cpu: 0.02,
  /** USD za milión operácií R2 triedy B nad 10 mil./mes. / USD per million R2 class B operations */
  r2TriedaB: 0.36,
  /** v cene predplatného za mesiac / included per month */
  poziadavkyVCene: 10_000_000,
  cpuMsVCene: 30_000_000,
  r2TriedaBVCene: 10_000_000,
  predplatne: 5,
});

/** Rate limit jednej IP vo Workers Paid (ADR-0017 bod 4): 1 500 požiadaviek za 10 s. / Per-IP rate limit. */
export const RATE_LIMIT_ZA_10_S = 1500;
/** Kritérium T35 pre jednu IP (USD/deň). / The T35 criterion for one IP. */
export const KRITERIUM_JEDNA_IP_USD = 4;
/** Limit výdavkov V3 a upozornenie pri 50 % (ADR-0017 bod 7). / Spend limit and the 50 % alert. */
export const LIMIT_VYDAVKOV_USD = 20;
export const UPOZORNENIE_USD = 10;
/** Oneskorenie vynútenia limitu (Spend Management, R4 #6). / Enforcement delay. */
export const ONESKORENIE_LIMITU_MIN = 10;

export interface Rozpis {
  readonly poziadavkyZaDen: number;
  readonly usdPoziadavky: number;
  readonly usdCpu: number;
  readonly usdR2: number;
  readonly usdSpolu: number;
}

const usd = (x: number): number => Math.round(x * 10_000) / 10_000;

/** Náklad za deň pri rýchlosti `rps`, CPU `cpuMs` a `r2` operáciách na požiadavku. / Daily cost. */
export function nakladZaDen(rps: number, cpuMs: number, r2: number): Rozpis {
  const r = rps * 86_400;
  const usdPoziadavky = (r / 1e6) * CENNIK.poziadavky;
  const usdCpu = ((r * cpuMs) / 1e6) * CENNIK.cpu;
  const usdR2 = ((r * r2) / 1e6) * CENNIK.r2TriedaB;
  return { poziadavkyZaDen: r, usdPoziadavky: usd(usdPoziadavky), usdCpu: usd(usdCpu), usdR2: usd(usdR2), usdSpolu: usd(usdPoziadavky + usdCpu + usdR2) };
}

/**
 * Najvyššie CPU na požiadavku, pri ktorom jedna IP na hranici rate limitu ešte splní kritérium. / Break-even CPU.
 */
export function maxCpuPreJednuIp(r2: number): number {
  const bezCpu = nakladZaDen(RATE_LIMIT_ZA_10_S / 10, 0, r2).usdSpolu;
  const r = (RATE_LIMIT_ZA_10_S / 10) * 86_400;
  return Math.round((((KRITERIUM_JEDNA_IP_USD - bezCpu) * 1e6) / (r * CENNIK.cpu)) * 1000) / 1000;
}

export interface ModelT35 {
  readonly cpuMsNaPoziadavku: number;
  readonly r2NaPoziadavku: number;
  readonly jednaIp: Rozpis & { readonly ok: boolean; readonly maxCpuMs: number; readonly hodinDoUpozornenia: number; readonly dniDoVycerpaniaVCene: number };
  readonly roj: Rozpis & { readonly hodinDoUpozornenia: number; readonly hodinDoLimitu: number; readonly usdZaOneskorenie: number };
}

/**
 * Model T35 z nameraného CPU a operácií R2: jedna IP (150 požiadaviek/s, 24 h) a roj 1 000 IP × 10/s.
 * The T35 model from measured CPU and R2 operations: one IP at the rate limit and a 1 000-IP swarm.
 */
export function modelT35(cpuMsNaPoziadavku: number, r2NaPoziadavku: number): ModelT35 {
  const jedna = nakladZaDen(RATE_LIMIT_ZA_10_S / 10, cpuMsNaPoziadavku, r2NaPoziadavku);
  const roj = nakladZaDen(1000 * 10, cpuMsNaPoziadavku, r2NaPoziadavku);
  const hodin = (usdCiel: number, rozpis: Rozpis): number => Math.round((usdCiel / (rozpis.usdSpolu / 24)) * 100) / 100;
  return {
    cpuMsNaPoziadavku,
    r2NaPoziadavku,
    jednaIp: {
      ...jedna,
      ok: jedna.usdSpolu <= KRITERIUM_JEDNA_IP_USD,
      maxCpuMs: maxCpuPreJednuIp(r2NaPoziadavku),
      hodinDoUpozornenia: hodin(UPOZORNENIE_USD, jedna),
      dniDoVycerpaniaVCene: Math.round((CENNIK.poziadavkyVCene / jedna.poziadavkyZaDen) * 100) / 100,
    },
    roj: {
      ...roj,
      hodinDoUpozornenia: hodin(UPOZORNENIE_USD, roj),
      hodinDoLimitu: hodin(LIMIT_VYDAVKOV_USD, roj),
      usdZaOneskorenie: usd((roj.usdSpolu / (24 * 60)) * ONESKORENIE_LIMITU_MIN),
    },
  };
}
