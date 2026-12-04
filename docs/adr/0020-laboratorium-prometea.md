# ADR-0020: Laboratórium Prometea
*English: A permanent, dependency-free laboratory (`packages/laboratorium`) load-tests and attacks only our own portals – for now only locally, against the real public Worker in workerd – through one scope-guarded send function; a fast suite runs in every PR, a load run (`lab`) weekly and before releases, and a baseline fails on more than 10 % growth of CPU or Worker bundle size.*
- Stav: navrhnuté · Dátum: 2026-12-04 · Schválil: vlastník (zlúčením PR) · Rozhodnutie vlastníka V8

## Kontext
Analýza v3 (kap. 5) navrhla trvalé Laboratórium, rešerš R4 katalóg T01 – T19 a model kapacity, ADR-0016 (bod 12) a ADR-0017 (T33, T35) jeho testy. Vlastník (V8, 4. 12. 2026): laboratórium áno, zatiaľ **len lokálne**; živé testy neskôr na lacnej skúšobnej doméne v samostatnom účte Cloudflare, vždy s jeho súhlasom v PR. Neoprávnený prístup či zásah do cudzieho systému a výroba nástrojov naň sú trestné (Trestný zákon SR, § 247 – 247d). Trieda R3.

## Rozhodnutie
**1. Účel.** Trvalá sada testov záťaže a útokov **výhradne pre naše alebo nami vytvorené portály**, rozširovaná po míľnikoch (bod 10). Meria v jednotkách faktúry: požiadavky, ms CPU, operácie R2, bajty.

**2. Umiestnenie.** Balík `packages/laboratorium` – súkromný, AGPL, `typecheck`, závislosti len `@prometeum/jadro` a `@prometeum/tlac` (workspace), bez skriptov životného cyklu. `src/` (poistka, cieľ, generátor, meranie, scenáre, T09, náklady, základ), `worker/` (vstup Workera len pre lokálny beh), `scripts/lab.ts`, `zaklad.json`, `test/`.

**3. Poistka rozsahu** (`src/poistka.ts`; jej testy sa rátajú do pokrytia):
1. Požiadavku pošle len `posli()` (`node:http`) alebo `posliSurovo()` (`node:net`, ľubovoľné bajty cesty). Statický test zakáže v balíku inde `fetch`, `node:http(s)`, `net`, `tls`, `http2`, `undici` aj `server.fetch` Wranglera.
2. Cieľ je nepriehľadný objekt, ktorý vznikne len pri spustení servera samotným laboratóriom (`spustiServer` – workerd cez `createTestHarness`; `spustiServerProcesu` – `node:http` v tom istom procese). Podvrhnutý či skopírovaný cieľ neprejde.
3. **Lokálne (predvolené):** len loopback (127.0.0.0/8, `::1`). Meno sa preloží raz, všetky adresy musia byť loopback a spojenie ide na overenú IP – nie cez meno (DNS rebinding), proxy ani globálny `fetch` (Wrangler hlási premenné proxy v prostredí). Hlavička `Host` je len vstup pre náš server.
4. Presmerovanie sa nenasleduje (vráti sa 3xx); bez tela; absolútna adresa (proxy) zakázaná; zakázané `Authorization`, `Cookie`, `CF-Access-*`, `X-Api-Key` a pod.; `User-Agent: PrometeumLaboratorium/1` sa nedá zmeniť.
5. **Živo:** zoznam `ZIVE_CIELE` je prázdny. Treba prepínač `--zivy`, súhlas `packages/laboratorium/suhlas.json` vo vetve `main` (zlúčil vlastník: testy, ciele, od – do ≤ 7 dní, rýchlosť ≤ 50/s, počet požiadaviek) a cieľ zo zoznamu. Živé odosielanie tento krok nemá – príde s prvou skúšobnou doménou (PR so Strážcom) so stropmi analýzy v3 (≤ 50/s, ≤ 5 min, stop pri > 1 % 5xx alebo blokovaní). Výnimku T33 pre POST, dlhú adresu a podvrhnutý `Host` (ADR-0017) dá až ten ADR.
6. **Nikdy:** cudzí hostiteľ, IP okrem loopbacku, služby tretích strán, skúšanie izolácie platformy, tokeny, osobné údaje (len syntetické `ukazky/`).

**4. Nástroje – tri kruhy.** *Kruh 1:* generátor s otvorenou slučkou (pevná frekvencia, latencia od naplánovaného času – bez „coordinated omission“, strop súbežnosti, histogram s krokom 1 %), poistka, T09, model nákladov. *Kruh 2:* Node.js (`node:http`, `node:net`, `/proc`), workerd/Miniflare cez `createTestHarness` z Wranglera, ktorý už máme. *Kruh 3 len mimo repozitára:* `oha`, `autocannon` na kalibráciu, `zizmor`. Vlastný kód preto, že bežné nástroje nepošlú naše nepriateľské vstupy, nemerajú v jednotkách faktúry a pridali by závislosti.

**5. Cieľ lokálne.** Produkčný `packages/verejna/wrangler.jsonc` (väzby, assets, `run_worker_first`, Cache API) so vstupom `worker/vstup.mjs`: produkčný `vytvorWorker()` s testovacím registrom (`worker/register.json`; produkčný ostáva `preparing`) a obalom väzieb – počítadlo `get` R2 podľa kľúča, výpadok a oneskorenie R2, výpadok `ASSETS`, riadiaci hostiteľ `laboratorium.invalid` s jednorazovým kľúčom behu. R2 (Miniflare) naplní tlač `ukazky/kniznica` a testovacieho portálu v pamäti, kópie pre izolované scenáre a zámerne pokazené manifesty. Produkčný kód sa kvôli laboratóriu nemení.

**6. Metriky a kritériá.**
- **CPU** = Δ času na procesore všetkých vlákien procesu workerd s naším izolátom (`/proc/<pid>/task/*/schedstat`; proces nájde pevná práca vo Workeri, vstupný proces Miniflare sa zaznamená zvlášť) / počet odpovedí. Obsahuje aj parsovanie HTTP, vstup Miniflare a simuláciu R2 a Cache API a workerd limity CPU nevynucuje – číslo je **relatívne**. Kalibrácia T00 (prázdna požiadavka cez ten istý zásobník): **CPU Workera ≈ scenár − T00** (horná hranica produkcie), **index = scenár / T00** (rýchlosť stroja sa vykráti). `process.cpuUsage()` meria len generátor.
- Ďalej: pamäť workerd (VmRSS – rastie aj pri T00, preto len porovnaním s T00), latencie p50/p95/p99, statusy, chyby siete, bajty, operácie R2, veľkosť balíka Workera (produkčný vstup zostavený Wranglerom, bez minifikácie, aj gzip).
- **Kritériá** (R4, ADR-0016): 0 × 5xx; telo = objekt manifestu (SHA-256); 0 čítaní objektov R2 pri teplej cache, náhodnej ceste, dotaze či hostiteľovi a bez platného manifestu; ≤ 2 čítania pri 200 súbežných na studený objekt; limit R2 1,5 s; 503 s `Retry-After`, `no-store` a plnými hlavičkami; t(2n)/t(n) ≤ 2,5 pri n = 10⁵. Latencie (cieľ R4 p99 ≤ 50 ms) sú lokálne len informatívne – chvost určuje Miniflare aj pri T00.
- **T35:** `náklad/deň = R/10⁶ × 0,30 + R × c/10⁶ × 0,02 + R × b/10⁶ × 0,36` USD (Workers Paid a R2 trieda B, množstvá v cene vyčerpané; R požiadavky/deň, c ms CPU, b operácie R2 na požiadavku; `src/naklady.ts`). Kritérium: jedna IP na hranici rate limitu 1 500/10 s (R = 12,96 mil./deň) **≤ 4 USD/deň** – požiadavky samy stoja 3,89 USD, CPU teda smie byť ≤ 0,43 ms; roj 1 000 IP × 10/s zastaví limit výdavkov V3 (20 USD, oneskorenie ≤ 10 min), **upozornenie pri 50 %** dá čas na **ručný blok IP/ASN** pravidlom WAF 3 – 5 (ADR-0017). Do modelu ide najdrahší útok T02 – T04 s c = scenár − T00.

**7. Katalóg.** T01 – T19 z R4 platia s úpravami analýzy v3 (T02 – dotaz nikdy v kľúči; T16 len pri návrhu zapnúť Workers Cache, na skúšobnej doméne; T11 informačný; CPU relatívne k T00), T20 – T35 podľa analýzy v3. Nové: T00 kalibrácia.

| Skupina | Scenáre | Rýchla sada | `lab` |
|---|---|---|---|
| kalibrácia, zobrazenia | T00, T01 bežné zobrazenia (HTML, CSS témy, obrázky) | dym | 30 – 60 s |
| lacné útoky | T02 náhodné dotazy, T03 náhodné cesty, T04 náhodné mená | áno (T04 dym) | 30 – 60 s |
| vstupy | T06 obrie URL, T07 obrie hlavičky, T09 ReDoS (funkcie cesty a brány tlače, každý literál RegExp v `jadro` a `verejna`), `%`, Unicode, bodky, dlhé mená | áno | áno |
| R2 a odolnosť | T13 zlúčenie čítaní, T15 výnimka `ASSETS`, T20 výpadok, oneskorenie, odklad, T21 dvaja hostitelia, T22 zlý manifest | áno | + záloha po novej tlači (čaká 60 s) |
| náklady | T35 | výpočet | verdikt |
| neskôr | T05, T08, T10 – T12, T14, T17, T18, T23 – T33; T19 a T34 kontroluje `check-policy` (ADR-0018) | | |

**8. CI a vydania.** Rýchla sada (`packages/laboratorium/test/`) beží v `pnpm run test` pri každom PR, ≤ 60 s, a stráži aj veľkosť balíka Workera. Záťaž `pnpm --filter @prometeum/laboratorium run lab` týždenne a pred vydaním; výsledok JSON je artefakt CI, v repozitári je len `zaklad.json` (veľkosť balíka, indexy CPU T01 – T04, informatívne latencie). Zhoršenie indexu CPU či veľkosti balíka o **> 10 %** = chyba; základ aj prah mení len PR so Strážcom (`--navrh-zakladu` vypíše návrh). Skript `lab` pribudol do `ALLOWED_SCRIPTS` v `scripts/check-policy.mjs` – ako `generuj` (ADR-0012) ho pnpm ani npm samy nespustia (nie je to skript životného cyklu), spustí ho len človek alebo CI menom. Živé testy nikdy automaticky.

**9. Etika a zákonnosť.** Len vlastné systémy – nič proti GitHubu, Google, iným zákazníkom Cloudflaru ani izolácii platformy, žiadne údaje žiakov. Poistka je technická aj právna ochrana (§ 247 – 247d TZ). Simulácia útoku na vlastnej zóne sa Cloudflaru nehlási (R4 #13), no vždy len so súhlasom vlastníka. Skúšobná doména zároveň preverí režim B (ADR-0007).

**10. Postupné rozširovanie.** M1-6: správa (T24 – T26) a skúšobná doména (T33, živé odosielanie); M1-8: týždenný beh v CI s artefaktmi; M2: účty a boty (T27 – T30), pomocník AI a MCP (T31, T32); hry na Durable Objects (spojenia, správy za sekundu, úložisko). Každé rozšírenie = scenár + kritérium + riadok katalógu tu (R3).

## Alternatívy
Odmietnuté:
- **k6, autocannon, oha v repozitári** – závislosti (k6 AGPL s vlastným runtime), nevedia naše vstupy ani jednotky faktúry; len mimo repozitára na kalibráciu.
- **Testy proti ostrému webu** – výdavky, limity a riziko pre návštevníkov (V8).
- **Globálny `fetch` (undici)** – berie proxy z prostredia, normalizuje `..` a `%`, nasleduje presmerovania.
- **Absolútne ms CPU v základe** – závisia od stroja; index voči T00 je prenosný.
- **Počítadlo R2 v produkčnom kóde** – produkcia sa kvôli testom nemení; obal je vo vstupe laboratória.

## Dôsledky
+ Každý PR overí na skutočnom Workeri fail closed, 0 operácií R2 pri lacných útokoch, ReDoS a veľkosť balíka; útok sa dá vyčísliť v USD.
+ Poistka a súhlas vlastníka robia z laboratória nástroj, ktorý technicky nevie zasiahnuť cudzí systém.
− Lokálne CPU a pamäť sú len relatívne (Miniflare); verdikt T35 treba overiť zo štatistík Workers po nasadení.
− Rýchla sada predĺži `pnpm run test` (workerd beží súbežne s ostatnými testami).
− Záloha po novej tlači sa overí len v dlhom behu (čerstvosť manifestu 60 s).

## Otvorené otázky
- Číslovanie: zadanie nazvalo obrie hlavičky a URL „T13“; R4 ich má ako T06 a T07 a T13 je zlúčenie čítaní R2 – laboratórium drží R4.
- Kde v CI uchovávať artefakty záťaže (M1-8) a kto číta týždennú správu.
- Skúšobná doména a účet (V8) – kedy a s akými stropmi.
