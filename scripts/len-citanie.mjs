// Verejný Worker z R2 len číta (ADR-0016, bod 8; P0-3; T34) – čistá funkcia pre scripts/check-policy.mjs.
// Väzba R2 vie aj zapisovať (analýza v3, Z16), preto kód: väzbu ZVEREJNENE smie spomenúť len src/index.ts a len ako
// env.ZVEREJNENE.get(…); `env` z index.ts neodíde inak než po poliach ASSETS, PLATFORM_DOMAIN a ZVEREJNENE.get;
// nikde list, viacdielne nahrávanie ani import tlače; v index.ts ani put a delete. Zmena tohto súboru je trieda R3.
// The public Worker only reads R2: the binding appears only as env.ZVEREJNENE.get(…) in src/index.ts and env never
// leaves index.ts in any other form; no list, multipart upload or printer import anywhere. Risk class R3.

export const VEREJNA_SRC = 'packages/verejna/src/';
export const VEREJNA_VSTUP = 'packages/verejna/src/index.ts';

// Rovnaké odstránenie komentárov ako v check-policy.mjs (komentár smie zakázané slová spomenúť).
export const bezKomentarov = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');

// Volanie aj cez „?.“ či hranaté zátvorky. / Calls also through "?." or brackets.
const VSADE = [
  [/\.\s*list\s*(?:\?\.\s*)?\(|\[\s*['"`]list['"`]\s*\]/, 'list() – verejný Worker R2 nelistuje'],
  [/MultipartUpload|uploadPart/, 'viacdielne nahrávanie do R2'],
  [/@prometeum\/tlac/, 'import @prometeum/tlac – tlač do verejného Workera nepatrí'],
];
const VO_VSTUPE = [
  [/\.\s*put\b|\[\s*['"`]put['"`]\s*\]/, 'put() vo vstupnom bode – R2 sa zo verejného Workera nezapisuje'],
  [/\.\s*delete\b|\[\s*['"`]delete['"`]\s*\]/, 'delete() vo vstupnom bode – R2 sa zo verejného Workera nemaže'],
];

/**
 * Skontroluje zdrojové súbory verejného Workera a jeho package.json. `subory` sú `{ path, text }` (cesty od koreňa).
 * Checks the public Worker's sources and package.json; returns a list of errors.
 */
export function checkLenCitanie(subory, balik) {
  const chyby = [];
  for (const { path, text } of subory) {
    if (!path.startsWith(VEREJNA_SRC)) continue;
    const kod = bezKomentarov(text);
    const vstup = path === VEREJNA_VSTUP;
    for (const [vzor, popis] of [...VSADE, ...(vstup ? VO_VSTUPE : [])]) {
      if (vzor.test(kod)) chyby.push(`${path}: ${popis} (ADR-0016, bod 8)`);
    }
    for (const m of kod.matchAll(/ZVEREJNENE/g)) {
      const ok = vstup && kod.startsWith('env.ZVEREJNENE.get(', m.index - 4);
      if (!ok) chyby.push(`${path}: väzba ZVEREJNENE len ako env.ZVEREJNENE.get(…) v src/index.ts (ADR-0016, bod 8)`);
    }
    for (const m of kod.matchAll(/\benv\b/g)) {
      const zvysok = kod.slice(m.index);
      const parameter = /\(\s*request\s*,\s*$/.test(kod.slice(Math.max(0, m.index - 40), m.index)) && /^env\s*,\s*ctx\s*\)/.test(zvysok);
      const pole = /^env\.(?:ASSETS|PLATFORM_DOMAIN)\b/.test(zvysok) || zvysok.startsWith('env.ZVEREJNENE.get(');
      if (!vstup || !(parameter || pole)) chyby.push(`${path}: env len ako env.ASSETS, env.PLATFORM_DOMAIN či env.ZVEREJNENE.get(…) v src/index.ts (ADR-0016, bod 8)`);
    }
  }
  for (const pole of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    if (balik?.[pole] && Object.hasOwn(balik[pole], '@prometeum/tlac')) chyby.push(`packages/verejna/package.json: ${pole} nesmie obsahovať @prometeum/tlac (ADR-0016, bod 8)`);
  }
  return [...new Set(chyby)];
}
