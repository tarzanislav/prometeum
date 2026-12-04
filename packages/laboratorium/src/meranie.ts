// Meranie procesu workerd (ADR-0020, metriky): CPU a pamäť z /proc (Linux). Worker beží v podprocese workerd, nie
// v Node.js – process.cpuUsage() by meral len generátor záťaže. CPU = súčet času na procesore všetkých vlákien
// procesu (/proc/<pid>/task/<tid>/schedstat, ns), spolu aj pre každý proces workerd zvlášť: Miniflare má dva – vstupný
// (smerovanie) a ten s naším izolátom. Zahŕňa aj parsovanie HTTP, vstup Miniflare a simulované R2 a Cache API – preto
// je lokálne CPU len relatívne (porovnanie so základom a s prázdnou požiadavkou T00), nie odhad faktúry. Mimo Linuxu
// meranie chýba (null) a porovnanie so základom zlyhá.
// Measures the workerd child processes from /proc: on-CPU time of every thread and resident memory. Relative only.
import { readFile, readdir } from 'node:fs/promises';

/** Koreň /proc – vymeniteľný v testoch. / The /proc root, replaceable in tests. */
export interface ZdrojProc {
  readonly koren: string;
  readonly rodic: number;
}

const PROC: ZdrojProc = { koren: '/proc', rodic: process.pid };

async function citaj(cesta: string): Promise<string | null> {
  try {
    return await readFile(cesta, 'utf8');
  } catch {
    return null;
  }
}

interface Proces {
  readonly pid: number;
  readonly comm: string;
  readonly ppid: number;
}

/** Všetky procesy z /proc/<pid>/stat (pid, meno, rodič). / Every process with its name and parent. */
async function procesy(zdroj: ZdrojProc): Promise<Proces[]> {
  const mena = await readdir(zdroj.koren).catch(() => [] as string[]);
  const vysledok: Proces[] = [];
  for (const pid of mena.filter((x) => /^\d+$/.test(x))) {
    const stat = await citaj(`${zdroj.koren}/${pid}/stat`);
    if (stat === null) continue;
    const koniecMena = stat.lastIndexOf(')');
    vysledok.push({ pid: Number(pid), comm: stat.slice(stat.indexOf('(') + 1, koniecMena), ppid: Number(stat.slice(koniecMena + 2).split(' ')[1]) });
  }
  return vysledok;
}

/** PID priamych potomkov `rodic` s menom `meno` (pole comm v /proc/<pid>/stat). / Direct children by name. */
export async function potomkovia(meno: string, zdroj: ZdrojProc = PROC): Promise<number[]> {
  return (await procesy(zdroj))
    .filter((proces) => proces.comm === meno && proces.ppid === zdroj.rodic)
    .map((proces) => proces.pid)
    .sort((a, b) => a - b);
}

/**
 * PID všetkých potomkov `rodic` (deti, vnúčatá…), bez neho samého – poistka nimi overí, komu patrí socket cieľa.
 * Every descendant of `rodic` (not itself) – the scope guard checks who owns a target's listening socket.
 */
export async function vsetciPotomkovia(zdroj: ZdrojProc = PROC): Promise<number[]> {
  const deti = new Map<number, number[]>();
  for (const proces of await procesy(zdroj)) deti.set(proces.ppid, [...(deti.get(proces.ppid) ?? []), proces.pid]);
  const vysledok: number[] = [];
  const fronta = [zdroj.rodic];
  for (let rodic = fronta.shift(); rodic !== undefined; rodic = fronta.shift()) {
    for (const pid of deti.get(rodic) ?? []) {
      if (pid === zdroj.rodic || vysledok.includes(pid)) continue;
      vysledok.push(pid);
      fronta.push(pid);
    }
  }
  return vysledok.sort((a, b) => a - b);
}

/** Čas na procesore všetkých vlákien procesu v ms (schedstat, ns), null ak sa nedá čítať. / On-CPU ms of a process. */
export async function cpuProcesuMs(pid: number, zdroj: ZdrojProc = PROC): Promise<number | null> {
  const vlakna = await readdir(`${zdroj.koren}/${pid}/task`).catch(() => null);
  if (vlakna === null) return null;
  let ns = 0;
  let precitane = 0;
  for (const tid of vlakna) {
    const riadok = await citaj(`${zdroj.koren}/${pid}/task/${tid}/schedstat`);
    const hodnota = Number(riadok?.split(' ')[0]);
    if (riadok === null || !Number.isFinite(hodnota)) continue;
    ns += hodnota;
    precitane += 1;
  }
  return precitane === 0 ? null : ns / 1e6;
}

/** Rezidentná pamäť procesu v kB (VmRSS), null ak sa nedá čítať. / Resident memory in kB. */
export async function rssProcesuKb(pid: number, zdroj: ZdrojProc = PROC): Promise<number | null> {
  const status = await citaj(`${zdroj.koren}/${pid}/status`);
  const kb = /^VmRSS:\s+(\d+) kB$/m.exec(status ?? '')?.[1];
  return kb === undefined ? null : Number(kb);
}

export interface Snimka {
  /** CPU všetkých procesov workerd (ms) / CPU of all workerd processes */
  readonly cpuMs: number | null;
  /** CPU jednotlivých procesov (ms) / CPU per process */
  readonly cpuPodlaPid: Readonly<Record<number, number | null>>;
  /** pamäť všetkých procesov workerd (kB) / resident memory of all workerd processes */
  readonly rssKb: number | null;
  /** CPU tohto procesu Node.js – generátor a ovládanie (ms) / CPU of this Node.js process */
  readonly generatorMs: number;
}

/** Súčasný stav procesov workerd a generátora. / A snapshot of workerd and the generator. */
export async function snimka(pids: readonly number[], zdroj: ZdrojProc = PROC): Promise<Snimka> {
  let cpu: number | null = pids.length === 0 ? null : 0;
  let rss: number | null = pids.length === 0 ? null : 0;
  const cpuPodlaPid: Record<number, number | null> = {};
  for (const pid of pids) {
    const c = await cpuProcesuMs(pid, zdroj);
    const r = await rssProcesuKb(pid, zdroj);
    cpuPodlaPid[pid] = c;
    cpu = c === null || cpu === null ? null : cpu + c;
    rss = r === null || rss === null ? null : rss + r;
  }
  const { user, system } = process.cpuUsage();
  return { cpuMs: cpu, cpuPodlaPid, rssKb: rss, generatorMs: (user + system) / 1000 };
}
