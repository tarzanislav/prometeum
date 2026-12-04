// Základ laboratória (ADR-0020, bod 8): packages/laboratorium/zaklad.json – jediný výsledok v repozitári. Zhoršenie
// CPU či veľkosti balíka Workera o viac než prah (10 %) voči základu je chyba; prah aj základ mení len PR so Strážcom.
// CPU sa porovnáva ako index = CPU procesu workerd s naším izolátom na požiadavku scenára / to isté pre prázdnu
// požiadavku T00 z toho istého behu – rýchlosť stroja sa tak vykráti. Latencie sú len informatívne.
// The Laboratory baseline; CPU is compared as a ratio to the empty request T00 so machine speed cancels out.

export interface Kriterium {
  readonly nazov: string;
  readonly ok: boolean;
  readonly hodnota: string;
}

export interface Zaklad {
  readonly schema: 1;
  readonly datum: string;
  readonly prah: number;
  readonly balik: { readonly bajty: number; readonly gzip: number };
  /** index CPU podľa scenára (CPU scenára / CPU T00) / CPU index per scenario */
  readonly cpuIndex: Readonly<Record<string, number>>;
  /** informatívne: p50 a p99 v ms a CPU T00 v ms na stroji, kde vznikol základ / informative only */
  readonly informativne: Readonly<Record<string, unknown>>;
}

const DATUM = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^T\d{2}$/;

const kladne = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0;

/** Prečíta zaklad.json prísne – neznámy kľúč či zlá hodnota je chyba. / Parses the baseline strictly. */
export function citajZaklad(text: string): Zaklad {
  const data = JSON.parse(text) as unknown;
  const objekt = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
  if (!objekt(data)) throw new Error('zaklad.json: nie je objekt');
  const kluce = Object.keys(data).sort().join(',');
  if (kluce !== 'balik,cpuIndex,datum,informativne,prah,schema') throw new Error(`zaklad.json: kľúče ${kluce}`);
  const { schema, datum, prah, balik, cpuIndex, informativne } = data;
  if (schema !== 1 || typeof datum !== 'string' || !DATUM.test(datum)) throw new Error('zaklad.json: schema alebo dátum');
  if (!kladne(prah) || prah > 0.5) throw new Error('zaklad.json: prah musí byť v (0; 0,5]');
  if (!objekt(balik) || !kladne(balik['bajty']) || !kladne(balik['gzip']) || Object.keys(balik).length !== 2) throw new Error('zaklad.json: balik');
  if (!objekt(cpuIndex) || !Object.entries(cpuIndex).every(([id, hodnota]) => ID.test(id) && kladne(hodnota))) throw new Error('zaklad.json: cpuIndex');
  if (!objekt(informativne)) throw new Error('zaklad.json: informativne');
  return { schema: 1, datum, prah, balik: { bajty: balik['bajty'] as number, gzip: balik['gzip'] as number }, cpuIndex: cpuIndex as Record<string, number>, informativne };
}

/** Tolerancia zaokrúhlenia pri porovnaní s prahom. / Rounding tolerance. */
const EPSILON = 1e-9;
const percent = (x: number): string => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)} %`;

/** Porovná veľkosť balíka so základom. / Compares the bundle size with the baseline. */
export function porovnajBalik(zaklad: Zaklad, bajty: number): Kriterium {
  const zmena = bajty / zaklad.balik.bajty - 1;
  return { nazov: `veľkosť balíka Workera ≤ základ + ${zaklad.prah * 100} %`, ok: zmena <= zaklad.prah + EPSILON, hodnota: `${bajty} B (${percent(zmena)} voči ${zaklad.balik.bajty} B)` };
}

/**
 * Porovná indexy CPU so základom; scenár bez merania či bez základu je chyba (nedá sa overiť = neprejde).
 * Compares CPU indices with the baseline; a missing measurement or baseline fails.
 */
export function porovnajCpu(zaklad: Zaklad, indexy: Readonly<Record<string, number | null>>): Kriterium[] {
  return Object.entries(indexy).map(([id, index]) => {
    const zakladny = zaklad.cpuIndex[id];
    if (index === null || zakladny === undefined) return { nazov: `${id}: index CPU ≤ základ + ${zaklad.prah * 100} %`, ok: false, hodnota: index === null ? 'CPU sa nedalo zmerať' : 'scenár nemá základ' };
    const zmena = index / zakladny - 1;
    return { nazov: `${id}: index CPU ≤ základ + ${zaklad.prah * 100} %`, ok: zmena <= zaklad.prah + EPSILON, hodnota: `${index.toFixed(3)} (${percent(zmena)} voči ${zakladny})` };
  });
}
