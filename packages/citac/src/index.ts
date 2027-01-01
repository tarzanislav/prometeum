// Čítač vytlačených portálov (ADR-0016, bod 8): Worker bez adresy, ktorý drží väzbu na bucket R2 prometeum-tlac za iné
// Workery. Volá ho len Worker s väzbou služby a vie jediné: get(kluc). Kľúč musí mať presný tvar z jadra, inak sa R2
// vôbec nečíta. Volanie metódy (RPC) namiesto adresy: kľúč neprechádza parserom URL a po HTTP čítač neodpovie nikomu.
// Do záznamov ide len kód chyby – nikdy kľúč ani text cudzej výnimky. Zmena tohto súboru je trieda R3.
// The reader of printed portals: a Worker without an address that holds the R2 binding for other Workers. Over a service
// binding it offers one method, get(key); a key of any other shape is refused without reading. RPC keeps the key out of
// URL parsing and leaves nothing to answer over HTTP. Logs carry error codes only.
import { WorkerEntrypoint } from 'cloudflare:workers';
import { jeKlucTlace } from '@prometeum/jadro';

export default class Citac extends WorkerEntrypoint<Env> {
  /** Žiadna odpoveď po HTTP, nech príde odkiaľkoľvek. / Nothing over HTTP, wherever it comes from. */
  override fetch(): Response {
    return new Response(null, { status: 404 });
  }

  /**
   * Objekt portálu – veľkosť a telo ako prúd –, alebo null, keď neexistuje či kľúč nemá správny tvar. Chyba R2 = výnimka.
   * An object's size and body stream, or null when it is missing or the key is malformed; an R2 failure throws.
   */
  async get(kluc: string): Promise<{ size: number; body: ReadableStream } | null> {
    if (!jeKlucTlace(kluc)) {
      console.error('citac: key.invalid');
      return null;
    }
    try {
      const objekt = await this.env.ZVEREJNENE.get(kluc);
      return objekt && { size: objekt.size, body: objekt.body };
    } catch {
      console.error('citac: r2.error');
      throw new Error('citac: r2.error');
    }
  }
}
