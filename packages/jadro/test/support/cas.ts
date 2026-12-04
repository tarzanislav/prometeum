// Časové vlastnosti bez absolútnych limitov (audit S9): pomer času pre vstup veľkosti 4n a n. Lineárny kód dá ≈ 4,
// konštantný ≈ 1, kvadratický ≈ 16 – limit 8 ich rozlíši s rezervou aj na pomalom CI. Meria sa čas procesora tohto
// procesu (`process.cpuUsage`), nie čas na hodinách – iné procesy na stroji ho nepredĺžia. Po zahriatí sa meria
// v opakovaniach (≥ 4 ms na meranie), malý a veľký vstup sa striedajú a porovnávajú sa najkratšie časy z troch meraní
// (zber odpadu čas len predlžuje). Pomer nad limitom sa zmeria ešte dvakrát – kvadratický kód prekročí limit vždy.
// Timing properties without absolute limits: the CPU-time ratio of inputs of size 4n and n (linear ≈ 4, quadratic ≈ 16),
// from the fastest of three interleaved measurements after a warm-up; a ratio over the limit is measured twice more.

/** Najväčší dovolený pomer pri štvornásobnom vstupe – medzi lineárnym (4) a kvadratickým (16). / The largest ratio. */
export const LINEARNE = 8;

const MERANI = 3;
const MIN_MS = 4;
const POKUSY = 3;

/** Pomer najkratších časov pre vstup 4n a n (najmenší z pokusov). / Ratio of the fastest times for input 4n and n. */
export function pomerRastu<T>(vytvor: (n: number) => T, spusti: (vstup: T) => unknown, n: number): number {
  const maly = vytvor(n);
  const velky = vytvor(4 * n);
  const cas = (vstup: T, opakovani: number): number => {
    const start = process.cpuUsage();
    for (let i = 0; i < opakovani; i += 1) spusti(vstup);
    const { user, system } = process.cpuUsage(start);
    return (user + system) / 1000;
  };
  spusti(maly);
  spusti(velky);
  let opakovani = 1;
  while (cas(maly, opakovani) < MIN_MS && opakovani < 65_536) opakovani *= 2;
  let pomer = Number.POSITIVE_INFINITY;
  for (let pokus = 0; pokus < POKUSY && pomer >= LINEARNE; pokus += 1) {
    let najmensi = Number.POSITIVE_INFINITY;
    let najvacsi = Number.POSITIVE_INFINITY;
    for (let i = 0; i < MERANI; i += 1) {
      najmensi = Math.min(najmensi, cas(maly, opakovani));
      najvacsi = Math.min(najvacsi, cas(velky, opakovani));
    }
    pomer = Math.min(pomer, najvacsi / Math.max(najmensi, 0.001));
  }
  return pomer;
}
