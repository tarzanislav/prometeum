// Vstup Workera pre integračný test tlače vo workerd (ADR-0016, bod 12 b): produkčný vytvorWorker() z src/index.ts
// s testovacím registrom – publikované portály existujú len tu, produkčný portaly/register.json sa nemení.
// Worker entry for the workerd printing test: the production factory with a test registry.
import { vytvorWorker } from '../../src/index.ts';

const portal = (slug, status, languages, name) => ({ slug, status, languages, defaultLanguage: languages[0], name });

export default vytvorWorker({
  schema: 1,
  portals: [
    portal('kniznica', 'published', ['sk', 'cs', 'en'], { sk: 'Knižnica', cs: 'Knihovna', en: 'Library' }),
    portal('galeria', 'published', ['sk', 'en'], { sk: 'Galéria', en: 'Gallery' }),
    portal('ucebne', 'preparing', ['sk'], { sk: 'Učebne' }),
    portal('prazdny', 'published', ['sk'], { sk: 'Prázdny' }),
  ],
});
