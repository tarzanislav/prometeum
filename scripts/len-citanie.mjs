// NIE JE TO BEZPEČNOSTNÁ HRANICA. Tú robí platforma: verejný Worker nemá väzbu na úložisko a číta cez Worker-čítač s jedinou
// metódou get (ADR-0016, bod 8); že väzbu R2 nikto iný nedostane, stráži zoznam vo scripts/retazec.mjs. Kontrola kódu
// chráni pred omylom: meno poskladané za behu (premenná, `join`, `Reflect.ownKeys`) zo zdroja nevyčíta, zámer má
// zastaviť revízia R3.
//
// Verejný Worker (ADR-0016, bod 8; P0-3; T34; K3-N9) – čisté funkcie pre scripts/check-policy.mjs:
// - väzba R2 nikde; služba CITAC len v src/index.ts a len ako env.CITAC.get(…); `env` odtiaľ inak neodíde než po poliach
//   ASSETS, PLATFORM_DOMAIN a CITAC.get; obsluha je len fetch(request, env, ctx) a `arguments` nikde;
// - index.ts vyváža len vytvorWorker a predvolené vytvorWorker(registerData) – iný či opätovný vývoz by dostal väzby;
// - put a delete v žiadnom súbore okrem src/podavanie.ts, kde patria Cache API a pamäti izolátu (vymenované mená);
// - importy len zo src/, z portaly/register.json (index.ts) a z balíkov @prometeum okrem tlače a laboratória;
// - nikde list, viacdielne nahrávanie, `cloudflare:` (globálne env), dynamický import, `globalThis[…]` ani escape,
//   ktorý by meno skryl. Vstup Workera je pripnutý na src/index.ts (scripts/retazec.mjs).
// Meno Cache API `prometeum-tlac-…` smie použiť len verejný Worker (K1-N8): telu z cache verí bez nového hashu, iný
// Worker tej istej zóny by mu ho mohol podstrčiť.
// Čítač R2 (packages/citac) má prísnejšie pravidlá: jediný súbor, jediné použitie väzby a dve metódy (checkCitac).
// Zmena tohto súboru je trieda R3.
// NOT A SECURITY BOUNDARY: the platform is – the public Worker has no storage binding and reads through the reader Worker
// (the allow-list is in scripts/retazec.mjs). These source rules guard against mistakes: no R2 in the public Worker, the
// service only as env.CITAC.get(…) in src/index.ts, put/delete only on the Cache API and in-memory maps, imports stay
// inside src/, and only the public Worker may use its Cache API name.
import { posix } from 'node:path';
import { bezKomentarov, spojRetazce, tokeny } from './lexer.mjs';

export { bezKomentarov };
export const VEREJNA_SRC = 'packages/verejna/src/';
export const VEREJNA_VSTUP = 'packages/verejna/src/index.ts';
export const VEREJNA_KES = 'packages/verejna/src/podavanie.ts';
const REGISTER = 'portaly/register.json';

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
// Zápis: na čom ho podavanie.ts smie volať – `kes` je Cache API, ostatné sú mapy v pamäti izolátu. / Allowed receivers.
const ZAPIS = new Map([
  ['put', new Set(['kes'])],
  ['delete', new Set(['kes', 'mapa', 'manifesty', 'obnovy', 'citania', 'neuspechy', 'bezManifestu'])],
]);
// Metódy R2 v hranatých zátvorkách (aj poskladané z konštánt) nikde. / R2 methods as computed keys – nowhere.
const METODY_R2 = new Set(['put', 'delete', 'list', 'createMultipartUpload', 'resumeMultipartUpload', 'uploadPart']);
// Služba čítača vo vstupnom bode: volanie a dve miesta v type väzieb. / The reader service: its call and its type.
const TVARY_SLUZBY = [['env.', '.get('], ["Omit<Env, '", "'>"], ['readonly ', ': CitacR2;']];
// Ďalšie obsluhy udalostí Workera tiež dostanú väzby. / Other Worker handlers would receive the bindings too.
const OBSLUHY = new Set(['scheduled', 'queue', 'email', 'tail', 'tailStream', 'trace']);

const jeZnak = (token, znak) => token?.druh === 'znak' && token.text === znak;
const jeSlovo = (token, slovo) => token?.druh === 'slovo' && (slovo === undefined || token.text === slovo);

/** Pravidlá nad tokenmi jedného súboru: zápis, importy, vývoz, obsluhy. / Token rules for one file. */
function pravidlaTokenov(path, zoznam) {
  const chyby = [];
  const vstup = path === VEREJNA_VSTUP;
  // Zodpovedajú tokeny od `i` tomuto textu? / Do the tokens starting at `i` match this text?
  const sedi = (i, ...ocakavane) => ocakavane.every((text, k) => zoznam[i + k]?.text === text && zoznam[i + k].druh !== 'retazec');
  for (const [i, token] of zoznam.entries()) {
    const pred = zoznam[i - 1];
    const po = zoznam[i + 1];
    if (token.druh === 'retazec') {
      if (METODY_R2.has(token.hodnota) && jeZnak(pred, '[') && jeZnak(po, ']')) chyby.push(`[„${token.hodnota}“] – metóda R2 cez hranaté zátvorky`);
      // Statický import či vývoz: `from '…'` alebo `import '…'`. / Static import and re-export specifiers.
      if ((jeSlovo(pred, 'from') || jeSlovo(pred, 'import')) && !jeZnak(zoznam[i - 2], '.')) {
        const chyba = chybaImportu(path, token.hodnota);
        if (chyba) chyby.push(chyba);
      }
      continue;
    }
    if (token.druh !== 'slovo') continue;
    const prijemcovia = ZAPIS.get(token.text);
    if (prijemcovia) {
      const volanie = jeZnak(pred, '.') && jeZnak(po, '(');
      const prijemca = jeZnak(zoznam[i - 2], '?') ? zoznam[i - 3] : zoznam[i - 2];
      // Podpis metódy v rozhraní: `put(kluc: …`. / A method signature in an interface.
      const podpis = !jeZnak(pred, '.') && jeZnak(po, '(') && jeSlovo(zoznam[i + 2]) && jeZnak(zoznam[i + 3], ':');
      if (path !== VEREJNA_KES || !(podpis || (volanie && jeSlovo(prijemca) && prijemcovia.has(prijemca.text)))) {
        chyby.push(`${token.text}() – zápis a mazanie len v src/podavanie.ts nad Cache API a pamäťou izolátu (${[...prijemcovia].join(', ')}), R2 sa zo verejného Workera nemení`);
      }
    }
    if (token.text === 'arguments') chyby.push('arguments – väzby by odišli mimo mena env');
    if (!vstup) continue;
    if (OBSLUHY.has(token.text)) chyby.push(`obsluha ${token.text} – verejný Worker má len fetch(request, env, ctx)`);
    if (token.text === 'fetch' && !sedi(i, 'fetch', '(', 'request', ',', 'env', ',', 'ctx', ')')) chyby.push('fetch vo vstupnom bode len ako fetch(request, env, ctx)');
    if (token.text === 'export' && !sedi(i, 'export', 'function', 'vytvorWorker', '(') && !(sedi(i, 'export', 'default', 'vytvorWorker', '(', 'registerData', ')') && (zoznam[i + 6] === undefined || jeZnak(zoznam[i + 6], ';')))) {
      chyby.push('vývoz zo vstupného bodu len vytvorWorker a predvolené vytvorWorker(registerData) – iný či opätovný vývoz by dostal väzby');
    }
  }
  return chyby;
}

function chybaImportu(path, ciel) {
  if (/^@prometeum\/[a-z0-9-]+$/.test(ciel)) return null; // tlač a laboratórium odmietne VSADE
  if (/^\.{1,2}\//.test(ciel)) {
    const subor = posix.join(posix.dirname(path), ciel);
    if (subor.startsWith(VEREJNA_SRC) && subor.endsWith('.ts')) return null;
    if (path === VEREJNA_VSTUP && subor === REGISTER) return null;
  }
  return `import „${ciel}“ – len moduly zo src/, ${REGISTER} (v index.ts) a balíky @prometeum`;
}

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
    let zoznam;
    try {
      kod = bezKomentarov(text);
      sEscape = bezKomentarov(text, { rozvinutMena: false });
      zoznam = spojRetazce(tokeny(text));
    } catch (e) {
      chyby.push(`${path}: kód sa nedá rozložiť – ${e.message} (ADR-0016, bod 8)`);
      continue;
    }
    const vstup = path === VEREJNA_VSTUP;
    for (const [vzor, popis] of VSADE) {
      if (vzor.test(kod)) chyby.push(`${path}: ${popis} (ADR-0016, bod 8)`);
    }
    for (const popis of pravidlaTokenov(path, zoznam)) chyby.push(`${path}: ${popis} (ADR-0016, bod 8)`);
    if (ESCAPE[0].test(sEscape)) chyby.push(`${path}: ${ESCAPE[1]} (ADR-0016, bod 8)`);
    if (/ZVEREJNENE|\bR2Bucket\b/.test(kod)) chyby.push(`${path}: verejná časť nemá väzbu R2 – číta len cez službu CITAC (ADR-0016, bod 8)`);
    for (const m of kod.matchAll(/\bCITAC\b/g)) {
      const ok = vstup && TVARY_SLUZBY.some(([pred, po]) => kod.startsWith(`${pred}CITAC${po}`, m.index - pred.length));
      if (!ok) chyby.push(`${path}: služba CITAC len ako env.CITAC.get(…) v src/index.ts (ADR-0016, bod 8)`);
    }
    for (const m of kod.matchAll(/\benv\b/g)) {
      const zvysok = kod.slice(m.index);
      const parameter = /\(\s*request\s*,\s*$/.test(kod.slice(Math.max(0, m.index - 40), m.index)) && /^env\s*,\s*ctx\s*\)/.test(zvysok);
      const pole = /^env\.(?:ASSETS|PLATFORM_DOMAIN)\b/.test(zvysok) || zvysok.startsWith('env.CITAC.get(');
      if (!vstup || !(parameter || pole)) chyby.push(`${path}: env len ako env.ASSETS, env.PLATFORM_DOMAIN či env.CITAC.get(…) v src/index.ts (ADR-0016, bod 8)`);
    }
  }
  for (const pole of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    if (balik?.[pole] && Object.hasOwn(balik[pole], '@prometeum/tlac')) chyby.push(`packages/verejna/package.json: ${pole} nesmie obsahovať @prometeum/tlac (ADR-0016, bod 8)`);
  }
  return [...new Set(chyby)];
}

export const CITAC_SRC = 'packages/citac/src/';
export const CITAC_VSTUP = 'packages/citac/src/index.ts';
// Povolené tvary, token po tokene. / The allowed shapes, token by token.
const CITAC_IMPORT = ['import', '{', 'WorkerEntrypoint', '}', 'from'];
const CITAC_TRIEDA = ['export', 'default', 'class', 'Citac', 'extends', 'WorkerEntrypoint', '<', 'Env', '>', '{'];
const CITAC_VAZBA = ['this', '.', 'env', '.', 'ZVEREJNENE', '.', 'get', '(', 'kluc', ')'];
const CITAC_MODULY = ['cloudflare:workers', '@prometeum/jadro'];
const CITAC_METODY = ['fetch', 'get'];
// Mimo triedy sú len importy a jej hlavička – pomocný kód by triede vedel pridať metódu. / Imports and the class head.
const CITAC_VONKU = ['import', 'from', 'export', 'default', 'class', 'Citac', 'extends', 'WorkerEntrypoint', 'Env'];
// Čím by sa metóda dala triede pridať inak než v jej tele. Zoznam nie je úplný: zámerne skrytý zápis v tele get() (mená
// až za behu) nezachytí, ten zastavuje revízia R3. / Ways to add a method from outside the class body; not exhaustive.
const CITAC_DOPLNENIE = ['accessor', 'static', 'prototype', '__proto__', 'defineProperty', 'setPrototypeOf'];

/**
 * Čítač R2 (ADR-0016, bod 8): jediný súbor, z R2 len this.env.ZVEREJNENE.get(kluc) a navonok len fetch a get – každá
 * metóda triedy sa dá zavolať cez väzbu služby. Poistka proti omylu, zámer zastaví revízia R3.
 * The R2 reader: one file, one use of the binding and no method besides fetch and get (any class method is callable
 * over the service binding). A guard against mistakes; intent is stopped by the R3 review.
 */
export function checkCitac(subory) {
  const chyby = [];
  for (const { path, text } of subory) {
    if (!path.startsWith(CITAC_SRC)) continue;
    const zle = (popis) => chyby.push(`${path}: ${popis} (ADR-0016, bod 8)`);
    if (path !== CITAC_VSTUP) {
      zle('čítač má jediný súbor src/index.ts');
      continue;
    }
    let zoznam;
    try {
      zoznam = spojRetazce(tokeny(text));
      if (ESCAPE[0].test(bezKomentarov(text, { rozvinutMena: false }))) zle(ESCAPE[1]);
    } catch (e) {
      zle(`kód sa nedá rozložiť – ${e.message}`);
      continue;
    }
    const sedi = (i, vzor) => vzor.every((slovo, k) => zoznam[i + k]?.text === slovo && zoznam[i + k].druh !== 'retazec');
    let pouziti = 0;
    let hlbka = 0; // zložené zátvorky, 1 = telo triedy / braces, 1 is the class body
    let okruhle = 0;
    for (const [i, { druh, text: slovo, hodnota }] of zoznam.entries()) {
      const pred = zoznam[i - 1];
      if (hlbka === 0 && jeZnak(pred, '}') && slovo !== 'from') zle('za triedou už nič – vonku by sa dala doplniť');
      if (hlbka === 0 && (druh === 'slovo' ? !CITAC_VONKU.includes(slovo) : druh === 'znak' ? !'{}<>;'.includes(slovo) : druh !== 'retazec')) zle(`„${slovo}“ – mimo triedy len importy`);
      if (CITAC_DOPLNENIE.includes(hodnota) || slovo === '@') zle(`„${slovo}“ – metódy čítača len v tele triedy, bez accessor, static, prototype a dekorátorov`);
      if (druh === 'znak') {
        // Čo je v tele triedy pred „(“, je meno metódy – aj v úvodzovkách, hranatých zátvorkách či s „#“. / A method name.
        if (slovo === '(' && hlbka === 1 && okruhle === 0 && !(jeSlovo(pred) && CITAC_METODY.includes(pred.text))) zle(`metóda „${pred?.text ?? ''}“ – čítač má len ${CITAC_METODY.join(' a ')}`);
        if (slovo === '{') hlbka += 1;
        else if (slovo === '}') hlbka -= 1;
        else if (slovo === '(') okruhle += 1;
        else if (slovo === ')') okruhle -= 1;
      } else if (METODY_R2.has(hodnota) || hodnota === 'head') zle(`„${hodnota}“ – čítač z R2 len číta (get)`);
      else if (druh === 'retazec') {
        if ((jeSlovo(pred, 'from') || jeSlovo(pred, 'import')) && !CITAC_MODULY.includes(hodnota)) zle(`import „${hodnota}“ – len ${CITAC_MODULY.join(' a ')}`);
        // `env` z cloudflare:workers je tá istá väzba. / The global env of cloudflare:workers is the same binding.
        if (hodnota.startsWith('cloudflare:') && !sedi(i - CITAC_IMPORT.length, CITAC_IMPORT)) zle('z cloudflare:workers len WorkerEntrypoint');
      } else if (druh === 'slovo') {
        if (slovo === 'export' && !sedi(i, CITAC_TRIEDA)) zle('vývoz len export default class Citac extends WorkerEntrypoint<Env>');
        if (['arguments', 'globalThis', 'super'].includes(slovo)) zle(`${slovo} – väzba len cez this.env`);
        if ((slovo === 'this' && !sedi(i, CITAC_VAZBA)) || (slovo === 'env' && !sedi(i - 2, CITAC_VAZBA)) || (slovo === 'ZVEREJNENE' && !sedi(i - 4, CITAC_VAZBA))) zle('väzba len ako this.env.ZVEREJNENE.get(kluc)');
        if (slovo === 'ZVEREJNENE') pouziti += 1;
      }
    }
    if (pouziti !== 1) zle(`väzba sa použije presne raz, nie ${pouziti}×`);
  }
  return [...new Set(chyby)];
}

const MENO_KESE = 'prometeum-tlac-';
/** Kód balíkov mimo verejného Workera a mimo testov, kde sa meno cache nesmie objaviť. / Where the rule applies. */
export const jeMimoVerejnej = (path) => /^packages\/.+\.[cm]?[jt]sx?$/.test(path) && !path.startsWith(VEREJNA_SRC) && !/^packages\/[^/]+\/test\//.test(path);

/**
 * Meno priestoru Cache API verejného Workera (`prometeum-tlac-…`, NAZOV_KESE) mimo verejna/src (K1-N8). Vstup sú
 * `{ path, text }`; súbor, ktorý lexer nerozloží, sa hľadá ako text. / The public Worker's cache name used elsewhere.
 */
export function checkMenoKese(subory) {
  const chyby = [];
  for (const { path, text } of subory) {
    if (!jeMimoVerejnej(path)) continue;
    let pouzite;
    try {
      pouzite = spojRetazce(tokeny(text)).some((t) => (t.druh === 'slovo' ? t.text === 'NAZOV_KESE' : (t.druh === 'retazec' || t.druh === 'sablona') && t.hodnota.includes(MENO_KESE)));
    } catch {
      pouzite = text.includes(MENO_KESE) || text.includes('NAZOV_KESE');
    }
    if (pouzite) chyby.push(`${path}: cache „${MENO_KESE}…“ smie použiť len verejný Worker – jej obsahu verí bez nového hashu (ADR-0018)`);
  }
  return chyby;
}
