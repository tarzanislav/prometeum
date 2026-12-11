// Podvrh servera len pre testy poistky (Strážca R2-I3): namiesto workerd „harness“ s listen() na zvolenú adresu.
// Prejde tým istým overením ako workerd (overServer), no s novým náhodným kľúčom, ktorý podvrh nepozná, a cieľ z neho
// nevznikne nikdy – ani keby overením prešiel (`ciel.podvrh`). Produkčné spustiWorkerd() podvrh neprijíma.
// Tests only: a forged server goes through the same check as workerd and never yields a target.
import { randomBytes } from 'node:crypto';
import { ChybaPoistky, overServer } from '../../src/poistka.ts';
import type { SpustitelnyServer, VolbyOverenia } from '../../src/poistka.ts';

/** Podvrhnutý server a voľby jeho overenia. / A forged server and its check options. */
export interface PodvrhServera extends VolbyOverenia {
  readonly vytvor: () => SpustitelnyServer;
}

/**
 * Overí podvrh ako spustiWorkerd overuje workerd; vždy skončí chybou (overenia alebo `ciel.podvrh`) a server zavrie.
 * Checks a forged server like spustiWorkerd checks workerd; always throws and always closes the server.
 */
export async function overPodvrh(podvrh: PodvrhServera): Promise<never> {
  const server = podvrh.vytvor();
  await overServer(server, randomBytes(32), podvrh);
  await server.close();
  throw new ChybaPoistky('ciel.podvrh');
}
