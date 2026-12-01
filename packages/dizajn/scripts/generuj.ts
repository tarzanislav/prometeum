// Zapíše css/tokeny.css z tokenov v src/. Spustenie: pnpm --filter @prometeum/dizajn run generuj
// Writes css/tokeny.css from the tokens; a test fails when the committed file is out of date.
import { writeFile } from 'node:fs/promises';
import { vytvorCss } from '../src/css.ts';

const ciel = new URL('../css/tokeny.css', import.meta.url);
await writeFile(ciel, vytvorCss(), 'utf8');
console.log(`Zapísané / Written: ${ciel.pathname}`);
