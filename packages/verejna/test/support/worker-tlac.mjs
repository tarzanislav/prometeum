// Vstup Workera pre integračný test tlače vo workerd (ADR-0016, bod 12 b): produkčný vytvorWorker() z src/index.ts
// s testovacím registrom – publikované portály existujú len tu, produkčný portaly/register.json sa nemení. Hlavička
// X-Test-Odide napodobní návštevníka, ktorý odíde počas čítania cez čítač (V-1): „volanie“ skôr, než čítač odpovie,
// „telo“ uprostred prúdu – v oboch prípadoch všetka jeho práca zanikne. Pri „dobehne“ odíde počas volania čítača
// a dobehne len to, čo Worker odovzdal do waitUntil, ako v prevádzke.
// Worker entry for the workerd printing test: the production factory with a test registry. The X-Test-Odide header
// simulates a visitor who leaves while the reader is being called or in the middle of the body stream; with „dobehne“
// only the work handed to waitUntil survives, as in production.
import { vytvorWorker } from '../../src/index.ts';

const portal = (slug, status, languages, name) => ({ slug, status, languages, defaultLanguage: languages[0], name });

const worker = vytvorWorker({
  schema: 1,
  portals: [
    portal('kniznica', 'published', ['sk', 'cs', 'en'], { sk: 'Knižnica', cs: 'Knihovna', en: 'Library' }),
    portal('galeria', 'published', ['sk', 'en'], { sk: 'Galéria', en: 'Gallery' }),
    portal('ucebne', 'preparing', ['sk'], { sk: 'Učebne' }),
    portal('prazdny', 'published', ['sk'], { sk: 'Prázdny' }),
    portal('odchod', 'published', ['sk', 'cs', 'en'], { sk: 'Odchod', cs: 'Odchod', en: 'Leaving' }),
    portal('netrpezlivi', 'published', ['sk', 'cs', 'en'], { sk: 'Netrpezliví', cs: 'Netrpěliví', en: 'Impatient' }),
    // Poruchy úložiska za čítačom (support/citac-porucha.mjs). / Storage faults behind the reader.
    ...['vypadok', 'pomaly', 'pretrhnuty', 'velky'].map((slug) => portal(slug, 'published', ['sk'], { sk: slug })),
  ],
});

/**
 * Začne tú istú prácu ako skutočná požiadavka, no odpovie hneď, ako sa začne čítanie: kontext požiadavky tým zanikne
 * a s ním všetko jej I/O – ako keď návštevník zruší spojenie (lokálny workerd zrušenie sám nenapodobní).
 * Starts the real work and answers as soon as the read begins, so the request context ends with its I/O pending.
 */
function odide(request, env, ctx, kedy) {
  let zacalo;
  const citanie = new Promise((resolve) => {
    zacalo = resolve;
  });
  const pockaj = () => new Promise((resolve) => setTimeout(resolve, 1000));
  const CITAC = {
    async get(kluc) {
      if (kedy !== 'telo') zacalo(kluc);
      if (kedy === 'volanie') await pockaj();
      const objekt = await env.CITAC.get(kluc);
      const pomaly = new TransformStream({
        async transform(kus, ovladac) {
          zacalo(kluc);
          await pockaj();
          ovladac.enqueue(kus);
        },
      });
      return kedy === 'telo' ? { size: objekt.size, body: objekt.body.pipeThrough(pomaly) } : objekt;
    },
  };
  const waitUntil = (praca) => (kedy === 'dobehne' ? ctx.waitUntil(praca) : undefined);
  const odpoved = worker.fetch(request, { ...env, CITAC }, { waitUntil });
  odpoved.catch(() => undefined);
  // Bez čítania (všetko je v cache) dostane návštevník odpoveď. / Without any read the visitor gets the answer.
  return Promise.race([citanie.then((kluc) => new Response(kluc)), odpoved]);
}

export default {
  fetch: (request, env, ctx) => (request.headers.has('X-Test-Odide') ? odide(request, env, ctx, request.headers.get('X-Test-Odide')) : worker.fetch(request, env, ctx)),
};
