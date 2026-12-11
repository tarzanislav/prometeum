// Verejný Worker z R2 len číta (ADR-0016, bod 8; P0-3; T34) – čistá funkcia pre scripts/check-policy.mjs.
// Väzba R2 vie aj zapisovať (analýza v3, Z16), preto kód: väzbu ZVEREJNENE smie spomenúť len src/index.ts a len ako
// env.ZVEREJNENE.get(…); `env` z index.ts neodíde inak než po poliach ASSETS, PLATFORM_DOMAIN a ZVEREJNENE.get;
// nikde list, viacdielne nahrávanie, import tlače či laboratória, `cloudflare:` (globálne env), dynamický import,
// `globalThis[…]` ani escape, ktorý by meno skryl; v index.ts ani put a delete. Vstup Workera je pripnutý na
// src/index.ts (scripts/retazec.mjs). Chráni len pred omylom, nie je to bezpečnostná hranica: zámerné obídenie
// (napr. `Reflect.get(arguments[1], …)`, Strážca R3-N2) zastaví revízia R3. Skutočné len-čítanie (verejný Worker bez
// väzby so zápisom) príde v M1-6 pred prvým zápisom do R2 (ADR-0016, bod 8). Zmena tohto súboru je trieda R3.
// The public Worker only reads R2: the binding appears only as env.ZVEREJNENE.get(…) in src/index.ts and env never
// leaves index.ts in any other form; no list, multipart upload, printer or lab import, cloudflare: module, dynamic
// import, globalThis[…] or escapes anywhere. Guards against mistakes only – not a security boundary; real read-only
// access comes in M1-6 before the first write to R2. Risk class R3.
import { bezKomentarov } from './lexer.mjs';

export { bezKomentarov };
export const VEREJNA_SRC = 'packages/verejna/src/';
export const VEREJNA_VSTUP = 'packages/verejna/src/index.ts';

// Volanie aj cez „?.“ či hranaté zátvorky. / Calls also through "?." or brackets.
const VSADE = [
  [/\.\s*list\s*(?:\?\.\s*)?\(|\[\s*['"`]list['"`]\s*\]/, 'list() – verejný Worker R2 nelistuje'],
  [/MultipartUpload|uploadPart/, 'viacdielne nahrávanie do R2'],
  [/@prometeum\/tlac/, 'import @prometeum/tlac – tlač do verejného Workera nepatrí'],
  [/@prometeum\/laboratorium|\/laboratorium(?:[/'"`]|$)/m, 'import laboratória – do verejného Workera nepatrí (L-I3)'],
  [/\bcloudflare:/, 'modul cloudflare:… – väzby (aj globálne env) len cez env v src/index.ts'],
  [/\bimport\s*\(|\brequire\s*\(/, 'dynamický import() či require() – len statické importy'],
  [/\bglobalThis\s*(?:\?\.\s*)?\[/, 'globalThis[…] – meno by sa dalo poskladať'],
];
// Escape hľadáme v kóde s ponechanými escape v menách – v rozvinutom by `\u0065nv` bolo už len `env`. / Kept escapes.
const ESCAPE = [/\\(?:u|x|\r|\n|\u2028|\u2029)/, 'escape \\u, \\x či pokračovanie riadka – mohli by skryť meno (napr. cloudflare:)'];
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
    let kod;
    let sEscape;
    try {
      kod = bezKomentarov(text);
      sEscape = bezKomentarov(text, { rozvinutMena: false });
    } catch (e) {
      chyby.push(`${path}: kód sa nedá rozložiť – ${e.message} (ADR-0016, bod 8)`);
      continue;
    }
    const vstup = path === VEREJNA_VSTUP;
    for (const [vzor, popis] of [...VSADE, ...(vstup ? VO_VSTUPE : [])]) {
      if (vzor.test(kod)) chyby.push(`${path}: ${popis} (ADR-0016, bod 8)`);
    }
    if (ESCAPE[0].test(sEscape)) chyby.push(`${path}: ${ESCAPE[1]} (ADR-0016, bod 8)`);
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
