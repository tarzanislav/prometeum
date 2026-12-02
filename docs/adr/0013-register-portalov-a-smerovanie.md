# ADR-0013: Register portálov a smerovanie verejnej časti
*English: The production Worker routes by host – gateway on the apex, registered portals on one subdomain level, one generic 404 otherwise – using a printed, schema-checked registry file and no storage binding, with security headers set in code on every response.*
- Stav: navrhnuté · Dátum: 2026-12-02 · Schválil: vlastník (zlúčením PR)

## Kontext
V M0 podával Worker `prometeum-pripravujeme` len statické súbory zo `site/` na `prometeum.app`. Režim A (ADR-0007) potrebuje portály na `<meno>.prometeum.app` – prvý je knižnica. Verejná časť nesmie vedieť nič zapísať (README, zásada 1), názvy a adresy sú dáta, nie kód (ADR-0007). Súbor `_headers` platí len pre statické súbory, nie pre odpovede kódu Workera. Trieda rizika R3 (nasadenie, smerovanie, hlavičky).

## Rozhodnutie
**1. Register je vytlačený dátový súbor, verejná časť nemá cestu na zápis.** `portaly/register.json` (schéma v1) je v repozitári, Wrangler ho pribalí k Workeru a ten ho pri štarte izolátu overí cez `parseRegistry()` z jadra. Neplatný register vypne všetky portály (prázdny register, chyba do logu), brána funguje ďalej. CI ho overí testom. Worker **nemá väzbu na D1, KV ani R2** – len `ASSETS` (statické súbory, len čítanie). Od M1-6 bude zdrojom pravdy D1 „platforma“ v správe a register sa bude tlačiť do R2; verejná časť ho dostane opäť len na čítanie (spôsob rozhodne M1-6).

**Schéma v1** `{ schema: 1, portals: [...] }`, portál `{ slug, status, languages, defaultLanguage, name }`: `slug` 3–32 znakov `a–z 0–9 -`, začína písmenom, bez `--` (teda bez punycode `xn--`), nie vyhradený, jedinečný; `status` zatiaľ len `preparing`; `languages` 1–3 rôzne zo `sk cs en`; `defaultLanguage` z nich; `name` má názov práve pre každý jazyk portálu (neprázdny, ≤ 80 znakov, bez okrajových medzier, riadiacich, bidi a neviditeľných znakov, NFC). Neznáme polia sa odmietnu, výsledok je zmrazený a bez prototypov, chyby majú stabilné kódy (`REGISTRY_ISSUE_CODES`). Osobné údaje schéma nemá kam uložiť. Prvý portál: `kniznica` – „Knižnica“ / „Knihovna“ / „Library“, sk/cs/en, predvolený sk, `preparing`.

**2. Smerovanie podľa hostiteľa** (`routeRequest()` v jadre, čistá funkcia; poradie platí):

| Požiadavka | Odpoveď |
|---|---|
| hostiteľ mimo `prometeum.app` a jednej úrovne subdomén, neplatný, viac úrovní | 421 Misdirected Request, prázdne telo |
| iná metóda než GET a HEAD (na hocijakom hostiteľovi platformy) | 405, `Allow: GET, HEAD` |
| `prometeum.app` | brána – dnes stránka „pripravujeme“ zo `site/` cez `ASSETS` (aj jej 404 a `security.txt`) |
| `www.prometeum.app` | 301 na `https://prometeum.app` + cesta a dotaz (len viditeľné ASCII, inak `/`) |
| `<sub>/.well-known/security.txt` | 301 na `https://prometeum.app/.well-known/security.txt` (jeden kontakt, sedí `Canonical`) |
| `<sub>/favicon.svg`, `<sub>/assets/<meno>` | spoločný statický súbor (bez `%`, `..` a lomky); chýbajúci → všeobecná 404 |
| `<slug>.prometeum.app/` portálu z registra | zástupná stránka „pripravujeme“ v jazyku návštevníka (`negotiateLanguage` z jazykov portálu, `Vary: Accept-Language`) |
| vyhradené meno, neznáme meno, iná cesta na portáli | **jedna všeobecná 404** (jazyk podľa prehliadača, `noindex`) – rovnaké telo, neprezradí, čo existuje |

**Normalizácia hostiteľa:** vstup len ASCII `A–Z a–z 0–9 . -` s nepovinným portom (kontrola *pred* zmenou na malé písmená – `toLowerCase()` mení aj znak kelvina U+212A na „k“), port sa zahodí, jedna bodka na konci sa zahodí, návestia podľa RFC 1123 (1–63 znakov), celé meno ≤ 253 znakov. IDN len ako punycode (Workers ich tak podávajú); punycode návestie nikdy nie je slug, teda 404. 421 namiesto 400/404: požiadavka nepatrí tomuto pôvodu (RFC 9110, 15.5.20) a nemieša sa s 404 pre mená platformy.

**Vyhradené mená** (`RESERVED_NAMES`, R3): (a) moduly platformy na vlastných pôvodoch – `sprava hra hry subory aktivity skuska dielna`; (b) technické – `www api admin app auth login sso cdn static assets media status dev test staging preview docs localhost`; (c) mená, ktorým klienti dôverujú len podľa názvu – `mail webmail smtp imap pop pop3 mx ns1 ns2 dns autodiscover autoconfig wpad isatap mta-sts openpgpkey` (Outlook, Thunderbird, proxy WPAD, politika MTA-STS, kľúče WKD); (d) mená vyzerajúce oficiálne (podvrh, phishing) – `prometeum prometeus security bezpecnost abuse postmaster hostmaster webmaster support podpora help pomoc account ucet prihlasenie root`. Jedno- a dvojpísmenové mená vylučuje dĺžka slugu – ostávajú pre jazykové verzie (`sk`, `cs`, `en`, `hu`, `pl`).

**3. Stránky Workera** (zástupná stránka portálu, všeobecná 404) majú obsah ako bloky a vykreslí ho náš renderer (ADR-0001, ADR-0002); pevnú kostru (`<head>`, `<h1>`, päta) skladá `pages.ts` a každú vloženú hodnotu escapuje `escapeHtml` z jadra. Štýl a ikona sú zo stránky „pripravujeme“ (`'self'`), žiadne skripty ani cudzie zdroje. Texty sú v katalógoch sk/cs/en. Akákoľvek výnimka → 500 s textom v troch jazykoch bez technických detailov (OWASP A10).

**4. Nasadenie** (`wrangler.jsonc`): názov `prometeum-pripravujeme` ostáva (Workers Builds), `main: packages/verejna/src/index.ts`, `assets` s väzbou `ASSETS`, `run_worker_first: true` (každá požiadavka ide cez kód), routes: vlastná doména `prometeum.app` a `*.prometeum.app/*` v zóne `prometeum.app`; `workers_dev`, `preview_urls` a `send_metrics` ostávajú `false`. Doména platformy je premenná `PLATFORM_DOMAIN` (nastavenie, nie kód – ADR-0007); chybná hodnota = 421 pre všetko. Žiadne tajomstvá ani ID. Subdomény potrebujú jeden proxovaný záznam DNS `*` (napr. `AAAA *` → `100::`), ktorý vlastník pridá až po nasadení.

**5. Hlavičky v kóde pre každú odpoveď** – aj statické súbory, presmerovania, 404, 405, 421 a 500: `packages/verejna/src/headers.ts` (`secure()`), rovnaká sada ako doteraz (CSP `default-src 'none'`, HSTS, `nosniff`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, COOP, CORP, `X-Permitted-Cross-Domain-Policies`, `Origin-Agent-Cluster`), takže hodnotenie ostáva A+. `security.txt` na bráne dostane `text/plain; charset=utf-8` aj v kóde. `site/_headers` zostáva (Cloudflare ho použije pre odpovede `ASSETS`) a `check-site.mjs` vyžaduje, aby pravidlo `/*` malo presne tú istú sadu ako kód – existujúce kontroly CSP a hlavičiek tak platia pre obe.

**6. Kód a testy.** Čistá logika (hostiteľ, vyhradené mená, register, smerovanie) je v `packages/jadro/src/portals/` (len ECMAScript, bez závislostí). Nový balík `packages/verejna` je tenká vrstva: `index.ts` (vstup Workera), `handler.ts`, `pages.ts`, `headers.ts`; závisí len od `@prometeum/jadro` (workspace). **Typy Workers generuje `wrangler types`** do `packages/verejna/worker-configuration.d.ts` (v repozitári, nie `@cloudflare/workers-types`). `wrangler types --check` porovná len odtlačok v hlavičke súboru, ručnú úpravu neodhalí – CI preto typy aj znova vygeneruje a `git diff --exit-code` porovná celý súbor. `handler.ts`, `pages.ts` a `headers.ts` používajú len spoločné webové API (Request, Response, Headers), takže ich testy bežia aj v Node.js s falošnou väzbou `ASSETS` (pokrytie meria Node.js); `index.ts` s typmi Workers kontroluje len `tsconfig.json` balíka.

**Integračné testy cez `createTestHarness` z Wranglera 4.167** (verejné API bez predpony `unstable_`; vo vnútri Miniflare a workerd, ktoré už sú v strome): spustí skutočný `wrangler.jsonc` vrátane `site/`, `_headers` a `run_worker_first` a absolútna adresa požiadavky určí hostiteľa. Testy bežia offline (`CLOUDFLARE_CF_FETCH_ENABLED=false` – nesťahuje sa `Request.cf`), za ~2 s, v rámci `pnpm run test`. Nová závislosť ani nový názov skriptu v `package.json` netreba (`check-policy.mjs` sa nemení).

**7. CI:** jeden nový krok „Typy Workera“ (pred kontrolou typov). Názov povinnej kontroly „Kontroly / Checks“ ani oprávnenia (`contents: read`) sa nemenia.

## Alternatívy
- **Väzba D1 (len na čítanie) vo verejnom Workeri.** Odmietnuté: väzba D1 vždy dovoľuje aj zápis; chyba v kóde alebo injekcia by mala cestu k dátam. Vytlačený súbor nemá čo zmeniť.
- **KV s registrom.** Odmietnuté: väzba vie zapisovať, oneskorená konzistencia, ďalší zdroj stavu mimo revízie.
- **Názvy a adresy portálov v kóde** alebo v premenných `vars`. Odmietnuté: sú to dáta (ADR-0007); premenné nemajú schému ani preklady.
- **Portály na cestách (`prometeum.app/kniznica/`).** Odmietnuté: spoločný pôvod by zdieľal cookies, úložisko a CSP; ADR-0007 určuje `<meno>.prometeum.app`.
- **Samostatný Worker pre každý portál.** Odmietnuté teraz: nasadenie a konfigurácia pre každý portál; jeden Worker s registrom stačí, kým portály podávajú vytlačené stránky.
- **Presmerovanie `www` pravidlom v Cloudflare (Redirect Rules).** Odmietnuté: nastavenie mimo repozitára bez revízie a testov.
- **404 z `site/404.html` aj na subdoménach.** Odmietnuté: odkazuje na jazykové verzie brány, ktoré na subdoméne neexistujú.
- **Rôzne odpovede pre vyhradené a neznáme mená (403/404).** Odmietnuté: prezrádzali by, čo existuje alebo je plánované.
- **400 alebo 404 pre cudzieho hostiteľa.** Odmietnuté: 421 presne vyjadruje „nesprávny pôvod“ a odlíši sa od mien platformy.
- **Odstrániť `site/_headers`.** Odmietnuté: Cloudflare ho uplatní na odpovede `ASSETS`; ponechaný a vynútene zhodný s kódom nič nestojí.
- **Testy cez `unstable_startWorker`** (nestabilné API), **priamo Miniflare** (nie je priamou závislosťou – musel by pribudnúť a konfigurácia by sa duplikovala), **`@cloudflare/vitest-pool-workers`** (odmietnuté v ADR-0010) a **`wrangler dev` + HTTP** (prepisuje hostiteľa na prvú route, portály by sa nedali testovať; porty, pomalšie). Odmietnuté.
- **Len `wrangler types --check` v CI.** Odmietnuté: neodhalí ručnú úpravu vygenerovaného súboru.

## Dôsledky
+ Jeden Worker podáva bránu aj portály; nový portál = záznam v registri a revízia, bez zmeny kódu. Verejná časť nevie nič zapísať.
+ Hlavičky platia pre každú odpoveď a nemôžu sa rozísť so `_headers`; smerovanie a stránky sú testované v Node.js aj vo workerd.
− Každá požiadavka (aj statický súbor) spustí kód Workera – započíta sa do limitu požiadaviek Workers (bezplatne 100 000 denne).
− Zmena registra znamená nové nasadenie, kým M1-6 neprinesie tlač do R2. Zástupná stránka portálu je zatiaľ len na `/` a jazyk sa vyberá podľa prehliadača; adresy jazykových verzií (`/cs/`, `/en/`, ADR-0008) prídu so skutočnými stránkami portálov.
− `worker-configuration.d.ts` (~640 kB) treba po zmene `wrangler.jsonc` alebo verzie Wranglera vygenerovať znova: `pnpm exec wrangler types packages/verejna/worker-configuration.d.ts`.
