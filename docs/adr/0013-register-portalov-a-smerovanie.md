# ADR-0013: Register portálov a smerovanie verejnej časti
*English: The apex stays a free, static-only Worker; a second Worker serves *.prometeum.app by host – www redirect, registered portals, one generic 404 – from a printed, schema-checked registry file, with no storage binding and security headers set in code on every response.*
- Stav: navrhnuté · Dátum: 2026-12-02 · Schválil: vlastník (zlúčením PR)

## Kontext
V M0 podáva Worker `prometeum-pripravujeme` len statické súbory zo `site/` na `prometeum.app`. Režim A (ADR-0007) potrebuje portály na `<meno>.prometeum.app` – prvý je knižnica. Verejná časť nesmie vedieť nič zapísať (README, zásada 1), názvy a adresy sú dáta, nie kód (ADR-0007). Súbor `_headers` platí len pre statické súbory, nie pre odpovede kódu Workera. Trieda rizika R3 (nasadenie, smerovanie, hlavičky).

**Nález Strážcu S2 – denný limit.** Na pláne Workers Free má účet limit 100 000 požiadaviek denne (spolu pre všetky Workery, obnova o polnoci UTC); po prekročení Cloudflare vráti chybu 1027, resp. 429 pre Worker so statickými súbormi. Požiadavky na statické súbory sú zadarmo a bez limitu – ale len vtedy, keď ich nepredchádza kód. S `run_worker_first: true` by sa do limitu rátala každá požiadavka a záplava by zhodila aj dnes nezničiteľnú bránu.

## Rozhodnutie
**1. Dva Workery.**
- **Brána `prometeum-pripravujeme`** (koreňový `wrangler.jsonc`) ostáva presne ako v M0: len statické súbory zo `site/`, vlastná doména `prometeum.app`, bez kódu, bez `run_worker_first`, bez wildcard route. Hlavičky (hodnotenie A+) dáva `site/_headers`. Je zadarmo a bez denného limitu. Budúca dynamika brány (denný list, výročia) sa bude **tlačiť do statických súborov**, nie počítať kódom pri každej požiadavke.
- **Verejný Worker `prometeum-verejna`** (`packages/verejna/wrangler.jsonc`): `main: src/index.ts`, `assets` (`../../site`, väzba `ASSETS` len na čítanie, `run_worker_first: true`), premenná `PLATFORM_DOMAIN` (nastavenie, nie kód – ADR-0007), route `*.prometeum.app/*` (zóna `prometeum.app`); `workers_dev`, `preview_urls`, `send_metrics` = `false`; **žiadna väzba na D1, KV ani R2**. Obsluhuje `www`, portály, vyhradené a neznáme mená. Vetva pre `prometeum.app` v kóde zostáva pre lokálne testy, v produkcii tam požiadavky nechodia (wildcard nezahŕňa samotnú doménu).
- Nasadenie oboch cez Workers Builds len z `main`; druhý Worker má vlastné prepojenie s príkazom `npx wrangler deploy -c packages/verejna/wrangler.jsonc` a **výslovne vypnutými buildmi ostatných vetiev aj náhľadmi** (ADR-0003). Subdomény potrebujú jeden proxovaný záznam DNS `*` (`AAAA *` → `100::`).

**2. Register je vytlačený dátový súbor.** `portaly/register.json` (schéma v1) je v repozitári, Wrangler ho pribalí k Workeru a ten ho pri štarte izolátu overí cez `parseRegistry()` z jadra; neplatný register vypne všetky portály (chyba do logu). CI ho overí testom. Od M1-6 bude zdrojom pravdy D1 „platforma“ v správe a register sa bude tlačiť do R2; verejná časť ho dostane opäť len na čítanie (spôsob rozhodne M1-6).

**Schéma v1** `{ schema: 1, portals: [...] }`, portál `{ slug, status, languages, defaultLanguage, name }`: `slug` 3–32 znakov `a–z 0–9 -`, začína písmenom, bez `--` (teda bez punycode `xn--`), nie vyhradený, jedinečný; `status` zatiaľ len `preparing`; `languages` 1–3 rôzne zo `sk cs en`; `defaultLanguage` z nich; `name` má názov práve pre každý jazyk portálu: neprázdny, ≤ 80 znakov, bez okrajových medzier, normalizovaný na NFC a **bez akéhokoľvek** riadiaceho, bidi a tag znaku (`FORBIDDEN_TEXT`) či formátovacieho a neviditeľného znaku (`HIDDEN_CHARACTER`: `\p{Cf}` – U+00AD, U+200B–U+200F, U+2060, U+FEFF… –, „predvolene ignorované“ znaky a U+2800). Obe pravidlá sú v `blocks/unicode.ts` a zdieľa ich overenie blokov, nie kópia. Neznáme polia sa odmietnu, výsledok je zmrazený a bez prototypov, chyby majú stabilné kódy (`REGISTRY_ISSUE_CODES`). Osobné údaje schéma nemá kam uložiť. Prvý portál: `kniznica` – „Knižnica“ / „Knihovna“ / „Library“, sk/cs/en, predvolený sk, `preparing`.

**3. Smerovanie podľa hostiteľa** (`routeRequest()` v jadre, čistá funkcia; poradie platí):

| Požiadavka | Odpoveď |
|---|---|
| hostiteľ mimo `prometeum.app` a jednej úrovne subdomén, neplatný, viac úrovní | 421 Misdirected Request, prázdne telo |
| iná metóda než GET a HEAD (na hocijakom hostiteľovi platformy) | 405, `Allow: GET, HEAD` |
| `prometeum.app` (len lokálne; v produkcii statická brána) | statické súbory zo `site/` cez `ASSETS` |
| `www.prometeum.app` | 301 na `https://prometeum.app` + cesta a dotaz (len viditeľné ASCII, inak `/`) |
| `<sub>/.well-known/security.txt` | 301 na `https://prometeum.app/.well-known/security.txt` (jeden kontakt, sedí `Canonical`) |
| `<sub>/favicon.svg`, `<sub>/assets/<meno>` | spoločný statický súbor (bez `%`, `..` a lomky); chýbajúci → všeobecná 404 |
| `<slug>.prometeum.app/` portálu z registra | zástupná stránka „pripravujeme“ v jazyku návštevníka (`negotiateLanguage` z jazykov portálu, `Vary: Accept-Language`) |
| vyhradené meno, neznáme meno, iná cesta na portáli | **jedna všeobecná 404** (jazyk podľa prehliadača, `noindex`) – rovnaké telo, neprezradí, čo existuje |

**Normalizácia hostiteľa:** vstup len ASCII `A–Z a–z 0–9 . -` s nepovinným portom (kontrola *pred* zmenou na malé písmená – `toLowerCase()` mení aj znak kelvina U+212A na „k“), port sa zahodí, jedna bodka na konci sa zahodí, návestia podľa RFC 1123 (1–63 znakov), celé meno ≤ 253 znakov. IDN len ako punycode (Workers ich tak podávajú); punycode návestie nikdy nie je slug, teda 404. 421 namiesto 400/404: požiadavka nepatrí tomuto pôvodu (RFC 9110, 15.5.20) a nemieša sa s 404 pre mená platformy.

**Vyhradené mená** (`RESERVED_NAMES`, R3): (a) moduly platformy na vlastných pôvodoch – `sprava hra hry subory aktivity skuska dielna`; (b) technické – `www api admin app auth login sso cdn static assets media status dev test staging preview docs localhost`; (c) mená, ktorým klienti dôverujú len podľa názvu – `mail webmail smtp imap pop pop3 mx ns1 ns2 dns autodiscover autoconfig wpad isatap mta-sts openpgpkey` (Outlook, Thunderbird, proxy WPAD, politika MTA-STS, kľúče WKD); (d) mená vyzerajúce oficiálne (podvrh, phishing) – `prometeum prometeus security bezpecnost abuse postmaster hostmaster webmaster support podpora help pomoc account ucet prihlasenie root`. Jedno- a dvojpísmenové mená vylučuje dĺžka slugu – ostávajú pre jazykové verzie (`sk`, `cs`, `en`, `hu`, `pl`).

**Wildcard route a iné služby (nález N1).** Route `*.prometeum.app/*` sa uplatní pred R2 doménou na tom istom hostiteľovi (potvrdené aj prípadmi z praxe) a podľa dokumentácie Cloudflare (Routes) má route prednosť aj pred vlastnou doménou (custom domain) iného Workera na tom istom hostiteľovi; overíme to pri prvom takom hostiteľovi. Budúce `sprava.`, `subory.` a podobné budú potrebovať vlastné, konkrétnejšie routes (pre R2 vylučovaciu route bez Workera). **Pred pridaním proxovaného záznamu `*` treba skontrolovať existujúce záznamy DNS** – explicitný záznam (napr. `www`) má prednosť pred `*` a musí byť tiež proxovaný.

**4. Stránky Workera** (zástupná stránka portálu, všeobecná 404): obsah je blokový dokument z `parseDocument()`, kostru vykreslí **šablóna stránky v jadre** `renderPage()` (`src/page.ts`) **celú cez `HtmlWriter`** (nález N3). `HtmlWriter.page()` začne `<!doctype html>` a navyše k fragmentu povolí len `html head title body nav main footer h1 meta link` a atribúty `lang charset name content type class`; fragmenty blokov ich nesmú použiť (kontrola pri kompilácii aj za behu). Vykreslené bloky sa pripoja metódou `append()`, ktorá číta len vnútorné časti iného uzavretého fragmentu – metóda na surové HTML stále neexistuje (ADR-0011). Výstup `renderDocument()` sa nezmenil. `escapeHtml` nie je vo verejnom API jadra. Štýl a ikona sú zo stránky „pripravujeme“ (`'self'`), žiadne skripty ani cudzie zdroje; texty sú v katalógoch sk/cs/en. Akákoľvek výnimka → 500 s textom v troch jazykoch bez technických detailov (OWASP A10).

**5. Hlavičky v kóde pre každú odpoveď Workera `prometeum-verejna`** – aj statické súbory, presmerovania, 404, 405, 421 a 500: `packages/verejna/src/headers.ts` (`secure()`), rovnaká sada ako v `site/_headers` (CSP `default-src 'none'`, HSTS, `nosniff`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, COOP, CORP, `X-Permitted-Cross-Domain-Policies`, `Origin-Agent-Cluster`). `check-site.mjs` vyžaduje, aby pravidlo `/*` v `_headers` malo presne tú istú sadu ako kód – existujúce kontroly CSP a hlavičiek tak platia pre oba Workery.

**6. Kód a testy.** Čistá logika (hostiteľ, vyhradené mená, register, smerovanie, šablóna stránky) je v jadre (`src/portals/`, `src/page.ts`; len ECMAScript, bez závislostí). Balík `packages/verejna` je tenká vrstva (`index.ts`, `handler.ts`, `pages.ts`, `headers.ts`), závisí len od `@prometeum/jadro`. **Typy Workers generuje `wrangler types`** z `packages/verejna/wrangler.jsonc` do `packages/verejna/worker-configuration.d.ts` (v repozitári, nie `@cloudflare/workers-types`). **CI súbor najprv zmaže, vygeneruje znova a celý porovná s commitom** (`git diff --exit-code`) – odhalí zastarané typy aj ručnú úpravu (nález S1; `wrangler types --check` porovná len odtlačok v hlavičke). `handler.ts`, `pages.ts` a `headers.ts` používajú len spoločné webové API, takže ich testy bežia aj v Node.js s falošnou väzbou `ASSETS` (pokrytie meria Node.js).

**Integračné testy cez `createTestHarness` z Wranglera 4.167** (verejné API bez predpony `unstable_`; vo vnútri Miniflare a workerd, ktoré už sú v strome): spustí skutočný `packages/verejna/wrangler.jsonc` vrátane `site/`, `_headers` a `run_worker_first`; absolútna adresa požiadavky určí hostiteľa. Bežia offline (`CLOUDFLARE_CF_FETCH_ENABLED=false`), za ~2 s, v rámci `pnpm run test`. Statickú bránu harness spoľahlivo nespustí (Worker bez kódu vracia na `/` chybu harnessu), overuje ju `check-site.mjs` a `wrangler deploy --dry-run`. Nová závislosť ani nový názov skriptu netreba.

**7. CI:** krok „Typy Workera“ (zmazať, vygenerovať, porovnať) a `wrangler deploy --dry-run` pre obe konfigurácie. Názov povinnej kontroly „Kontroly / Checks“ ani oprávnenia (`contents: read`) sa nemenia.

**8. Zvyškové riziko a zmiernenie.** Záplava náhodných subdomén (aj z mnohých adries) vyčerpá denný limit pre portály a pre všetky budúce Workery účtu (správa, API) až do polnoci UTC; brána ostáva dostupná. Zmiernenie:
- **Jedno pravidlo rate limiting** (Free plán: jedno pravidlo, vo výraze len cesta a overený bot, počíta sa podľa IP, obdobie aj blokovanie 10 s; počítajú sa aj odpovede z cache): výraz `(http.request.uri.path contains "/")`, **600 požiadaviek za 10 s z jednej IP → Block na 10 s**. Free plán neumožňuje obmedziť pravidlo na subdomény, platí teda pre celú zónu. Pôvodný návrh 100 rátal s ~3 požiadavkami na zobrazenie; s písmami (M1-5) a obrázkami má prvé zobrazenie ~10 požiadaviek, takže trieda za jednou školskou adresou (NAT, ~30 žiakov) by hranicu prekročila a na 10 s by ju zablokovalo. 600 pokryje aj dve triedy naraz. Jednej adrese zároveň trvá ≥ 28 min nepretržitej záplavy (60 požiadaviek/s), kým vyčerpá denný limit Workers Free; s Workers Paid stojí taká záplava ~1,6 USD denne a strop výdavkov ju ohraničí. Proti záplave z mnohých adries nepomôže (tú rieši ochrana DDoS Cloudflare a strop výdavkov). Hodnota sa dá kedykoľvek zmeniť v dashboarde; mení sa spolu s týmto ADR.
- **Workers Paid (5 USD mesačne, bez denného limitu, platí sa za použitie) pred zverejnením portálov s používateľmi – rozhodne vlastník.** Dovtedy sú portály len zástupné stránky a výpadok do polnoci UTC je prijateľný. **Vlastník 2. 12. 2026 súhlasil.** Spolu s plánom sa nastaví **limit výdavkov** (Spend Management) pre Workers: po jeho dosiahnutí Cloudflare odmieta nové spustenia Workerov (chyba 1103, statická brána beží ďalej); nie je to tvrdý strop – oneskorené meranie môže limit mierne prekročiť.

## Alternatívy
- **Jeden Worker s `run_worker_first` aj pre bránu.** Odmietnuté (S2): brána by spadla pod denný limit; dnes je statická, zadarmo a bez limitu.
- **`run_worker_first` len pre vybrané cesty, `_redirects` pre www.** Odmietnuté: smerovanie podľa hostiteľa statické súbory nevedia; každá požiadavka subdomény aj tak potrebuje kód.
- **Väzba D1 (len na čítanie) vo verejnom Workeri.** Odmietnuté: väzba D1 vždy dovoľuje aj zápis. Vytlačený súbor nemá čo zmeniť.
- **KV s registrom.** Odmietnuté: väzba vie zapisovať, oneskorená konzistencia, stav mimo revízie.
- **Názvy a adresy portálov v kóde alebo v `vars`.** Odmietnuté: sú to dáta (ADR-0007); premenné nemajú schému ani preklady.
- **Portály na cestách (`prometeum.app/kniznica/`).** Odmietnuté: spoločný pôvod by zdieľal cookies, úložisko a CSP; ADR-0007 určuje `<meno>.prometeum.app`.
- **Samostatný Worker pre každý portál.** Odmietnuté teraz: nasadenie a konfigurácia pre každý portál.
- **Presmerovanie `www` pravidlom v Cloudflare (Redirect Rules).** Odmietnuté: nastavenie mimo repozitára bez revízie a testov.
- **Rôzne odpovede pre vyhradené a neznáme mená (403/404).** Odmietnuté: prezrádzali by, čo existuje alebo je plánované.
- **400 alebo 404 pre cudzieho hostiteľa.** Odmietnuté: 421 presne vyjadruje „nesprávny pôvod“.
- **Kostra stránky spájaním reťazcov s `escapeHtml`** (prvá verzia). Odmietnuté (N3): HTML má vznikať len cez `HtmlWriter`.
- **Testy cez `unstable_startWorker`** (nestabilné API), **priamo Miniflare** (nie je priamou závislosťou), **`@cloudflare/vitest-pool-workers`** (ADR-0010) a **`wrangler dev` + HTTP** (prepisuje hostiteľa na prvú route). Odmietnuté.

## Dôsledky
+ Brána ostáva statická, zadarmo a bez limitu; nový portál = záznam v registri a revízia, bez zmeny kódu. Verejná časť nevie nič zapísať.
+ Hlavičky platia pre každú odpoveď a nemôžu sa rozísť so `_headers`; celé HTML vzniká cez `HtmlWriter`.
− Dva Workery = dve prepojenia Workers Builds a dve konfigurácie (CI overí obe).
− Do zakúpenia Workers Paid môže záplava subdomén vypnúť portály a budúce Workery účtu do polnoci UTC.
− Zmena registra znamená nové nasadenie, kým M1-6 neprinesie tlač do R2. Zástupná stránka portálu je len na `/` a jazyk sa vyberá podľa prehliadača; adresy jazykových verzií (`/cs/`, `/en/`, ADR-0008) prídu so skutočnými stránkami portálov.
− `worker-configuration.d.ts` (~640 kB) treba po zmene `packages/verejna/wrangler.jsonc` alebo verzie Wranglera vygenerovať znova (postup v CLAUDE.md, kap. 6).
