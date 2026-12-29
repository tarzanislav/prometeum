# ADR-0020: Laboratórium Prometea
*English: A permanent, dependency-free laboratory (`packages/laboratorium`) load-tests and attacks only our own portals – for now only locally, against the real public Worker in workerd – through one scope-guarded send function; a fast suite runs in every PR, a load run (`lab`) weekly and before releases, and a baseline fails on more than 10 % growth of CPU or Worker bundle size.*
- Stav: navrhnuté · Dátum: 2026-12-04 · Schválil: vlastník (zlúčením PR) · Rozhodnutie vlastníka V8

## Kontext
Analýza v3 (kap. 5) navrhla trvalé Laboratórium, rešerš R4 katalóg T01 – T19 a model kapacity, ADR-0016 (bod 12) a ADR-0017 (T33, T35) jeho testy. Vlastník (V8, 4. 12. 2026): laboratórium áno, zatiaľ **len lokálne**; živé testy neskôr na lacnej skúšobnej doméne v samostatnom účte Cloudflare, vždy s jeho súhlasom v PR. Neoprávnený prístup či zásah do cudzieho systému a výroba nástrojov naň sú trestné (Trestný zákon SR, § 247 – 247d). Trieda R3.

## Rozhodnutie
**1. Účel.** Trvalá sada testov záťaže a útokov **výhradne pre naše alebo nami vytvorené portály**, rozširovaná po míľnikoch (bod 10). Meria v jednotkách faktúry: požiadavky, ms CPU, operácie R2, bajty.

**2. Umiestnenie.** Balík `packages/laboratorium` – súkromný, AGPL, `typecheck`, závislosti len `@prometeum/jadro` a `@prometeum/tlac` (workspace), bez skriptov životného cyklu. `src/` (poistka, cieľ, generátor, meranie, scenáre, T09, náklady, základ), `worker/` (vstup Workera len pre lokálny beh), `scripts/lab.ts`, `zaklad.json`, `test/`.

**3. Poistka rozsahu** (`src/poistka.ts`; jej testy sa rátajú do pokrytia):
1. Požiadavku pošle len `posli()` (`node:http`) alebo `posliSurovo()` (`node:net`, ľubovoľné bajty cesty); metóda len z množiny GET, HEAD, POST, PUT, DELETE, OPTIONS, PATCH (nie `CONNECT` ani `TRACE`). Statický test (`test/poistka.test.ts`, lexer `test/support/importy.ts` – komentáre, reťazce a RegExp sa nerátajú) drží biely zoznam modulov celého balíka (`src/`, `scripts/`, `test/`, `worker/`; `import`, `export … from`, `import()`, `require()`): `node:http`, `node:net`, `node:dns/promises` a `wrangler` len v `src/poistka.ts`, `node:child_process` len v `scripts/lab.ts` (`git show`), inak len vymenované moduly bez siete a vymenované súbory mimo balíka – `http`, `child_process` bez predpony `node:`, `https`, `tls`, `undici`, `cloudflare:sockets` ani `import()` bez doslovného reťazca neprejdú. Zakáže aj `globalThis[` a alias globálneho objektu (`self`, `global`), `globalThis.fetch`, holý `fetch` (okrem definície metódy vo vstupe Workera), `WebSocket`, `eval`, `Function`, `process.binding`. Zachytí omyly a známe obchádzky, nie zámerne zakrytý kód – ten stráži revízia R3.
2. Cieľ je nepriehľadný objekt (podvrhnutý či skopírovaný neprejde), ktorý vznikne len v poistke a len dvoma cestami:
   - `spustiWorkerd()` – workerd vytvorí poistka sama (`createTestHarness` Wranglera) s novým **kľúčom behu** (32 náhodných bajtov, premenná `LAB_TOKEN`; okrem poistky ho pozná len tento workerd). Cieľ zaregistruje až po overení: adresa je `http` na IP loopbacku; **na Linuxe** každý počúvajúci socket na porte (`/proc/net/tcp`, `tcp6`) patrí potomkovi tohto procesu Node.js (`/proc/<pid>/fd`; nie jemu samému – nečitateľné `/proc` = odmietnutie), a **až potom jediná požiadavka**: náhodná výzva (32 bajtov) na `laboratorium.invalid/identita` bez kľúča a prihlasovacích hlavičiek; platí len odpoveď 200 s HMAC-SHA-256(kľúč behu, výzva) – porovnanie v konštantnom čase, do 15 s, bez presmerovania, ≤ 256 B. Inak `ciel.neoverenyServer`, server sa zavrie a cieľ nevznikne. Kľúč (hlavičku riadenia) vydá poistka až po overení. Všeobecné spustenie servera z modulu nejde; podvrh servera je len v testovacom module (`test/support/podvrh.ts`, cez `overServer`, ktorý cieľ nevytvára) – kľúč nedostane a cieľ z neho nevznikne nikdy (`ciel.podvrh`); `spustiWorkerd()` podvrh neprijíma. Na meranie balíka spustí poistka workerd bez cieľa (`zostavWorkera`).
   - `spustiServerProcesu()` – server `node:http`, ktorý poistka sama vytvorí v tom istom procese (testy poistky a generátora).
   **Zaručuje:** cudzí lokálny server (proxy, tunel `ssh -L` či `cloudflared`, iná služba) cieľom nebude – na Linuxe nedostane nič, inde nanajvýš jednu výzvu. **Nezaručuje:** čo robí kód Workera v našom workerd (`worker/vstup.mjs`, `verejna`) – to je náš kód pod revíziou R3.
3. **Lokálne (predvolené):** len loopback (127.0.0.0/8, `::1`). Meno sa preloží raz, všetky adresy musia byť loopback a spojenie ide na overenú IP – nie cez meno (DNS rebinding), proxy ani globálny `fetch` (Wrangler hlási premenné proxy v prostredí). Hlavička `Host` je len vstup pre náš server.
4. Presmerovanie sa nenasleduje (vráti sa 3xx); bez tela; absolútna adresa (proxy) zakázaná; zakázané `Authorization`, `Cookie`, `CF-Access-*`, `X-Api-Key` a pod.; `User-Agent: PrometeumLaboratorium/1` sa nedá zmeniť.
5. **Živo:** zoznam `ZIVE_CIELE` je prázdny. Treba prepínač `--zivy`, súhlas `packages/laboratorium/suhlas.json` vo vetve `main` na GitHube (číta sa z `origin/main` po `git fetch`, nie z lokálnej `main` – Strážca L-I1; zlúčil vlastník: testy, ciele, od – do ≤ 7 dní, rýchlosť ≤ 50/s, počet požiadaviek) a cieľ zo zoznamu. Živé odosielanie tento krok nemá – príde s prvou skúšobnou doménou (PR so Strážcom) so stropmi analýzy v3 (≤ 50/s, ≤ 5 min, stop pri > 1 % 5xx alebo blokovaní). Výnimku T33 pre POST, dlhú adresu a podvrhnutý `Host` (ADR-0017) dá až ten ADR.
6. **Nikdy:** cudzí hostiteľ, IP okrem loopbacku, služby tretích strán, skúšanie izolácie platformy, tokeny, osobné údaje (len syntetické `ukazky/`).

**4. Nástroje – tri kruhy.** *Kruh 1:* generátor s otvorenou slučkou (pevná frekvencia, latencia od naplánovaného času – bez „coordinated omission“, strop súbežnosti, histogram s krokom 1 %), poistka, T09, model nákladov. *Kruh 2:* Node.js (`node:http`, `node:net`, `/proc`), workerd/Miniflare cez `createTestHarness` z Wranglera, ktorý už máme. *Kruh 3 len mimo repozitára:* `oha`, `autocannon` na kalibráciu, `zizmor`. Bežné nástroje nepošlú naše vstupy, nemerajú v jednotkách faktúry a pridali by závislosti.

**5. Cieľ lokálne.** Produkčný `packages/verejna/wrangler.jsonc` (väzby, assets, `run_worker_first`, Cache API) so vstupom `worker/vstup.mjs`: produkčný `vytvorWorker()` s testovacím registrom (`worker/register.json`; produkčný ostáva `preparing`) a obalom väzieb – počítadlo volaní čítača (jedno volanie = jeden `get` v R2) podľa kľúča, výpadok a oneskorenie R2 ako výnimka či pomalá odpoveď služby `CITAC`, výpadok `ASSETS`, riadiaci hostiteľ `laboratorium.invalid` s kľúčom behu (výzva identity HMAC cez Web Crypto, riadenie len s hlavičkou kľúča). R2 (Miniflare) naplní tlač `ukazky/kniznica` a testovacieho portálu v pamäti, kópie pre izolované scenáre a zámerne pokazené manifesty. Za ním beží skutočný čítač `packages/citac` so svojou produkčnou konfiguráciou – jediný s väzbou R2; kľúč behu nedostane (ADR-0016, spresnenie bodov 1 a 8). CPU a pamäť zahŕňajú oba Workery, lokálne bežia v jednom procese. Produkčný kód sa kvôli laboratóriu nemení.

**6. Metriky a kritériá.**
- **CPU** = Δ času na procesore všetkých vlákien procesu workerd s naším izolátom (`/proc/<pid>/task/*/schedstat`; proces nájde pevná práca vo Workeri, vstupný proces Miniflare sa zaznamená zvlášť) / počet odpovedí. Obsahuje aj parsovanie HTTP, vstup Miniflare a simuláciu R2 a Cache API a workerd limity CPU nevynucuje – číslo je **relatívne**. Kalibrácia T00 (prázdna požiadavka cez ten istý zásobník): **CPU Workera ≈ scenár − T00** (horná hranica produkcie), **index = scenár / T00** (rýchlosť stroja sa vykráti). `process.cpuUsage()` meria len generátor.
- Ďalej: pamäť workerd (VmRSS – rastie aj pri T00, preto len porovnaním s T00), latencie p50/p95/p99, statusy, chyby siete, bajty, operácie R2, veľkosť balíka Workera (produkčný vstup zostavený Wranglerom, bez minifikácie, aj gzip).
- **Kritériá** (R4, ADR-0016): 0 × 5xx; telo = objekt manifestu (SHA-256); 0 čítaní objektov R2 pri teplej cache, náhodnej ceste, dotaze či hostiteľovi a bez platného manifestu; 200 súbežných na studený objekt: všetky odpovede správne, ≤ 1 čítanie na požiadavku, druhá vlna 0 čítaní (ADR-0016, spresnenie V-1); limit R2 1,5 s; 503 s `Retry-After`, `no-store` a plnými hlavičkami; čas procesora t(4n)/t(n) ≤ 8 pri 4n = 10⁵ (ako časové testy jadra; rýchla sada bez absolútnych časov). Latencie (cieľ R4 p99 ≤ 50 ms) sú lokálne len informatívne – chvost určuje Miniflare aj pri T00.
- **T35:** `náklad/deň = R/10⁶ × 0,30 + R × c/10⁶ × 0,02 + R × b/10⁶ × 0,36` USD (Workers Paid a R2 trieda B, množstvá v cene vyčerpané; R požiadavky/deň, c ms CPU, b operácie R2 na požiadavku; `src/naklady.ts`). Kritérium: jedna IP na hranici rate limitu 1 500/10 s (R = 12,96 mil./deň) **≤ 4 USD/deň** – požiadavky samy stoja 3,89 USD a čítania manifestu (15 za minútu) do 0,01 USD, CPU teda smie byť ≤ 0,40 ms; roj 1 000 IP × 10/s zastaví limit výdavkov V3 (20 USD, oneskorenie ≤ 10 min), **upozornenie pri 50 %** dá čas na **ručný blok IP/ASN** pravidlom WAF 3 – 5 (ADR-0017). Do modelu ide najdrahší útok T02 – T04 s c = scenár − T00.

**7. Katalóg.** T01 – T19 z R4 platia s úpravami analýzy v3 (T02 – dotaz nikdy v kľúči; T16 len pri návrhu zapnúť Workers Cache, na skúšobnej doméne; T11 informačný; CPU relatívne k T00), T20 – T35 podľa analýzy v3. Nové: T00 kalibrácia, T01b manifest na hranici limitov tlače (Strážca L-I4), T01c manifest v2 a varianty dňa (ADR-0019).

| Skupina | Scenáre | Rýchla sada | `lab` |
|---|---|---|---|
| kalibrácia, zobrazenia | T00, T01 bežné zobrazenia (HTML, CSS témy, obrázky) | dym | 30 – 60 s |
| limity tlače | T01b manifest 1 000 ciest / 256 KiB, v1 aj v2 s variantmi dní: studená požiadavka (manifest z R2) a zobrazenia | áno (bez CPU) | + CPU studenej požiadavky ≤ 50 ms, teplé ≤ 1,2 × T01 |
| varianty dňa | T01c manifest v2 s variantom pre dnešok: Worker v kroku 1 podáva základ a varianty nečíta (ADR-0019, I11) | áno | áno |
| lacné útoky | T02 náhodné dotazy, T03 náhodné cesty, T04 náhodné mená | áno (T04 dym) | 30 – 60 s |
| vstupy | T06 obrie URL, T07 obrie hlavičky, T09 ReDoS (funkcie cesty a brány tlače, každý literál RegExp v `jadro` a `verejna`), `%`, Unicode, bodky, dlhé mená | áno | áno |
| R2 a odolnosť | T13 súbežné čítania, T15 výnimka `ASSETS`, T20 výpadok, oneskorenie, odklad, T21 dvaja hostitelia, T22 zlý manifest | áno | + záloha po novej tlači (čaká 60 s) |
| náklady | T35 | výpočet | verdikt |
| neskôr | T05, T08, T10 – T12, T14, T17, T18, T23 – T33; T19 a T34 kontroluje `check-policy` (ADR-0018) | | |

**8. CI a vydania.** Rýchla sada (`packages/laboratorium/test/`) beží v `pnpm run test` pri každom PR, ≤ 60 s, a stráži aj veľkosť balíka Workera. Záťaž `pnpm --filter @prometeum/laboratorium run lab` týždenne a pred vydaním; výsledok JSON je artefakt CI, v repozitári je len `zaklad.json` (veľkosť balíka, indexy CPU T01 – T04, informatívne latencie). Zhoršenie indexu CPU či veľkosti balíka o **> 10 %** = chyba; základ aj prah mení len PR so Strážcom (`--navrh-zakladu` vypíše návrh). Skript `lab` pribudol do `ALLOWED_SCRIPTS` v `scripts/check-policy.mjs` – ako `generuj` (ADR-0012) ho pnpm ani npm samy nespustia (nie je to skript životného cyklu), spustí ho len človek alebo CI menom. Živé testy nikdy automaticky.

*Porovnanie so základom* platí len s nastavením, akým základ vznikol (`--trvanie 45 --rychlost 150 --subeznost 128`), a bez iných úloh na stroji; iný beh je len informatívny. Prekročenie prahu v jednom behu sa potvrdzuje priemerom troch, rovnako ako vznikol základ.

*Meranie 22. 12. 2026* (po jednom behu s týmto nastavením, oproti základu zo 4. 12.):

| | bez čítača R2 | s čítačom R2 |
|---|---|---|
| T01 | +9,4 % | +11,7 % |
| T02 | +3,6 % | +2,2 % |
| T03 | +8,7 % | +7,1 % |
| T35 | 4,087 USD | 4,080 USD |

T01 s čítačom prah v tomto behu prekročil. V T01 a T02 sa však čítač nevolá, rozdiel medzi stĺpcami je rozptyl merania (medzi behmi až ±9 %) a posun oproti základu bol už predtým; jeho príčinu nepoznáme. T35 je nad 4 USD od prvého merania (4,06 – 4,11 USD). Zlúčenie neblokuje: po zverejnení sa CPU zmeria naživo (T33) a o strope potom rozhodne vlastník. Základ, prah ani kritérium sa nemenia.

**9. Etika a zákonnosť.** Len vlastné systémy – nič proti GitHubu, Google, iným zákazníkom Cloudflaru ani izolácii platformy, žiadne údaje žiakov. Poistka je technická aj právna ochrana (§ 247 – 247d TZ). Simulácia na vlastnej zóne sa Cloudflaru nehlási (R4 #13), vždy však so súhlasom vlastníka.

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
+ Laboratórium posiela požiadavky len na server, ktorý poistka sama spustila a ktorý preukázal kľúč behu (na Linuxe aj socketom svojho potomka); cudzí lokálny server dostane na Linuxe nič, inde nanajvýš jednu výzvu bez kľúča. Živé ciele sú zavreté (prázdny zoznam, súhlas vlastníka v `main`).
− Poistka nechráni pred zámerne škodlivým kódom v repozitári (Worker či scenár so zakrytým volaním siete) – to stráži revízia R3 so Strážcom; statický test zachytí omyly a známe obchádzky. Mimo Linuxu chýba kontrola `/proc`; na Linuxe bez čitateľného `/proc/net/tcp` laboratórium neštartuje (fail closed).
− Lokálne CPU a pamäť sú len relatívne (Miniflare); verdikt T35 treba overiť zo štatistík Workers po nasadení.
− Rýchla sada predĺži `pnpm run test` (workerd beží súbežne s ostatnými testami).
− Záloha po novej tlači sa overí len v dlhom behu (čerstvosť manifestu 60 s).

## Otvorené otázky
- Číslovanie: zadanie nazvalo obrie hlavičky a URL „T13“; R4 ich má ako T06 a T07 a T13 sú súbežné čítania R2 – laboratórium drží R4.
- Kde v CI uchovávať artefakty záťaže (M1-8) a kto číta týždennú správu.
- Skúšobná doména a účet (V8) – kedy a s akými stropmi.
