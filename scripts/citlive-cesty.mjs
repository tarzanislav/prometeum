// Zmenené citlivé cesty (K3-N1) – v CI vypíše hneď na začiatku behu, či zmena siaha na kontroly, testy alebo nastavenia.
// NIE JE TO OCHRANA: skript beží z tej istej vetvy, ktorú opisuje, takže zmanipulovaný PR ho vie zmazať alebo umlčať.
// Je to pomôcka pre človeka – upozornenie hovorí, že pri tomto PR nestačí zelené CI. Skutočnú ochranu dávajú len
// nastavenia GitHubu a revízia (docs/prevadzka/github.md). Chýbajúce upozornenie preto nič nedokazuje.
// Lists changed sensitive paths as a CI warning. This is NOT protection: it runs from the very branch it describes.
// Porovnáva HEAD s jeho prvým rodičom: pri PR je HEAD skúšobné zlúčenie (rodič = main), na main zlučovací commit.
// Potrebuje `fetch-depth: 2`. Bez siete a bez závislostí. Zmena tohto súboru je trieda R3.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { printable } from './retazec.mjs';

/** Skupiny citlivých ciest; prvá zhoda platí. / Groups of sensitive paths, first match wins. */
export const SKUPINY = Object.freeze([
  ['kontroly', /^(?:scripts|packages\/[^/]+\/scripts)\//],
  ['CI a GitHub', /^\.github\//],
  ['testy kontrol', /^test\//],
  ['závislosti a pnpm', /(?:^|\/)(?:package\.json|pnpm-[^/]*|\.?pnpmfile[^/]*|\.npmrc)$/],
  ['konfigurácie', /(?:^|\/)(?:tsconfig[^/]*\.json|wrangler\.[^/]*|\.gitattributes|\.gitignore|\.editorconfig|worker-configuration\.d\.ts)$/],
  ['pravidlá', /^(?:CLAUDE\.md|SECURITY\.md|docs\/(?:adr|prevadzka)\/)/],
  ['čítač R2', /^packages\/citac\/src\//],
  ['hlavičky a portály', /^(?:site\/(?:_|\.)|portaly\/)/],
]);
const NAJVIAC = 40;

/** Zo zmien `{ stav, path }` vyberie citlivé a pridá skupinu. / Picks the sensitive changes. */
export function citlive(zmeny) {
  return zmeny.flatMap(({ stav, path }) => {
    const skupina = SKUPINY.find(([, vzor]) => vzor.test(path));
    return skupina ? [{ stav, path, skupina: skupina[0] }] : [];
  });
}

/** Výstup `git diff --name-status -z --no-renames`: striedavo stav a cesta. / Parses NUL-separated git output. */
export function parseZmeny(vystup) {
  const polia = vystup.split('\0');
  const zmeny = [];
  for (let i = 0; i + 1 < polia.length; i += 2) zmeny.push({ stav: polia[i], path: polia[i + 1] });
  return zmeny;
}

const STAVY = { A: 'nový', M: 'zmenený', D: 'zmazaný', T: 'zmenený druh' };
// Príkaz GitHub Actions `::warning::`: %, CR a LF sa kódujú, v názve aj „:“ a „,“. / Workflow-command escaping.
const zakoduj = (text) => text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
const zakodujNazov = (text) => zakoduj(text).replaceAll(':', '%3A').replaceAll(',', '%2C');

/** Riadky výpisu: upozornenie a celý zoznam, alebo jedna veta. / The report lines. */
export function sprava(zmeny) {
  const zoznam = citlive(zmeny);
  if (zoznam.length === 0) return ['Citlivé cesty (kontroly, CI, testy, nastavenia) sa nezmenili. / No sensitive paths changed.'];
  const riadky = zoznam.map(({ stav, path, skupina }) => `${printable(path)} – ${STAVY[stav] ?? stav} (${skupina})`);
  const skratene = riadky.length > NAJVIAC ? [...riadky.slice(0, NAJVIAC), `… a ďalšie: ${riadky.length - NAJVIAC} (celý zoznam je v zázname kroku)`] : riadky;
  const text = ['Zelené CI tu nestačí: zmena siaha na súbory, ktoré CI samy riadia. Pozri ich rozdiel pred zlúčením (docs/prevadzka/github.md). Je to upozornenie, nie ochrana.', ...skratene].join('\n');
  return [
    `::warning title=${zakodujNazov(`Zmenené citlivé cesty: ${zoznam.length} / Sensitive paths changed`)}::${zakoduj(text)}`,
    ...riadky.map((riadok) => `- ${riadok}`),
  ];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  let vystup;
  try {
    vystup = execFileSync('git', ['diff', '--name-status', '-z', '--no-renames', '--no-ext-diff', 'HEAD^1', 'HEAD', '--'], {
      cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch {
    // Bez rodiča sa zoznam nedá zistiť – radšej zlyhať, než mlčať. / Fail rather than stay silent.
    console.error('::error::Zoznam zmenených ciest sa nedá zistiť – chýba rodič commitu (actions/checkout potrebuje fetch-depth: 2).');
    process.exit(1);
  }
  for (const riadok of sprava(parseZmeny(vystup))) console.log(riadok);
}
