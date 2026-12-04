// Zapíše css/tokeny.css z tokenov v src/ a spoločné súbory portálov do site/assets/ (+ src/assets.ts).
// Spustenie: pnpm --filter @prometeum/dizajn run generuj. Testy zlyhajú, ak je niektorý súbor zastaraný.
// Writes css/tokeny.css and the shared portal assets; tests fail when a committed file is out of date.
import { readdir, rm, writeFile } from 'node:fs/promises';
import { vytvorCss } from '../src/css.ts';
import { MODUL_ASSETS, SITE_ASSETS, jeGenerovany, zostavAssets } from './assets.ts';

const ciel = new URL('../css/tokeny.css', import.meta.url);
await writeFile(ciel, vytvorCss(), 'utf8');
console.log(`Zapísané / Written: ${ciel.pathname}`);

const { subory, modul } = await zostavAssets();
for (const meno of await readdir(SITE_ASSETS)) {
  if (jeGenerovany(meno) && !subory.has(meno)) await rm(new URL(meno, SITE_ASSETS));
}
for (const [meno, obsah] of subory) await writeFile(new URL(meno, SITE_ASSETS), obsah, 'utf8');
await writeFile(MODUL_ASSETS, modul, 'utf8');
console.log(`Zapísané / Written: ${subory.size} súborov v site/assets/ a src/assets.ts`);
