// Čítač pre integračný test vo workerd: skutočný kód packages/citac nad skutočným (lokálnym) R2. Len portály s poruchou
// dostanú pokazené úložisko – výpadok, oneskorenie, pretrhnutý prúd a priveľký objekt – a počítadlo ukáže, čo sa čítalo.
// The real reader over the local R2; only the faulty portals get a broken storage, and the reads are counted.
import Citac from '../../../citac/src/index.ts';

const citania = {};
let zrusene = 0;

const PORUCHY = {
  vypadok: () => Promise.reject(new Error('vnutorny detail')),
  pomaly: async (citaj) => {
    await new Promise((resolve) => setTimeout(resolve, 5000));
    return citaj();
  },
  pretrhnuty: async (citaj) => {
    const objekt = await citaj();
    const pretrhni = new TransformStream({
      transform(kus, ovladac) {
        ovladac.enqueue(kus.slice(0, 100));
        ovladac.error(new Error('vnutorny detail'));
      },
    });
    return { size: objekt.size, body: objekt.body.pipeThrough(pretrhni) };
  },
  velky: () => {
    const body = new ReadableStream({ type: 'bytes', pull: (ovladac) => ovladac.enqueue(new Uint8Array(65_536)), cancel: () => { zrusene += 1; } });
    return Promise.resolve({ size: 64 * 1024 * 1024, body });
  },
};

export default class extends Citac {
  constructor(ctx, env) {
    const get = (kluc) => {
      citania[kluc] = (citania[kluc] ?? 0) + 1;
      const citaj = () => env.ZVEREJNENE.get(kluc);
      const porucha = PORUCHY[kluc.split('/')[0]];
      return porucha ? porucha(citaj) : citaj();
    };
    super(ctx, { ZVEREJNENE: { get } });
  }

  /** Čo čítač čítal z úložiska – len v tomto skúšobnom Workeri. / What was read, in this test Worker only. */
  stav() {
    return { citania, zrusene };
  }
}
