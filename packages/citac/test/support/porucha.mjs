// Skutočný kód čítača (src/index.ts) nad falošným R2: počíta čítania, zlyhá, alebo vráti veľký prúd a pozná, či ho
// niekto zrušil. Len pre testy vo workerd. / The real reader over a fake R2 that counts, fails or streams.
import Citac from '../../src/index.ts';

const KUS = 65_536;
const KUSOV = 256;
const pocty = { citania: 0, kusy: 0, zrusenia: 0 };

const r2 = {
  async get(kluc) {
    pocty.citania += 1;
    if (kluc.startsWith('porucha/')) throw new Error(`vnutorny detail ${kluc}`);
    let kusov = 0;
    const body = new ReadableStream({
      type: 'bytes',
      pull(ovladac) {
        pocty.kusy += 1;
        ovladac.enqueue(new Uint8Array(KUS));
        if (++kusov === KUSOV) ovladac.close();
      },
      cancel() {
        pocty.zrusenia += 1;
      },
    });
    return { size: KUS * KUSOV, body };
  },
};

export default class extends Citac {
  constructor(ctx) {
    super(ctx, { ZVEREJNENE: r2 });
  }

  /** Stav falošného R2 – len v tomto skúšobnom Workeri. / The fake R2 counters, in this test Worker only. */
  pocty() {
    return pocty;
  }
}
