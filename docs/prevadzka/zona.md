# Zóna `prometeum.app` – želaný stav
*English: The desired state of the Cloudflare zone (ADR-0017, point 9): DNS, routes and Workers, WAF and rate limiting, AI crawlers and bots, plan and limits, alerts, monitoring and a change log. No secrets, account IDs, verification values or personal data.*

Tento súbor je zdroj pravdy pre nastavenia zóny, ktoré nie sú v kóde ([ADR-0017](../adr/0017-zona-dns-a-vydavky.md)). Trieda R3. Nastavuje len vlastník vo vlákne INŠTALÁCIA – agenti do Cloudflare nemajú prístup ani tokeny.

**Zmena:** PR so zmenou tohto súboru → zlúčenie vlastníkom → nastavenie v dashboarde → riadok v denníku (kap. 10). Dashboard sa nemení bez PR, okrem zásahu počas útoku (pravidlá 3 – 5, Under Attack Mode) – ten sa zapíše dodatočne.

**Nikdy sem:** tajomstvá, tokeny, ID účtu a zóny, hodnoty overovacích záznamov TXT, e-mailové adresy a iné osobné údaje. Test `test/zona.test.mjs` porovná tento súbor s registrom portálov, `wrangler.jsonc` a `robots.txt` a odmietne tvary ID a adries.

## 1. DNS

| Meno | Typ | Obsah | Proxy | Účel |
|---|---|---|---|---|
| `prometeum.app` | Custom Domain | Worker `prometeum-pripravujeme` (záznam spravuje Cloudflare) | áno | brána – len statické súbory zo `site/` |
| `www` | AAAA | `100::` | áno | 301 na `https://prometeum.app` (Worker `prometeum-verejna`) |
| `kniznica` | AAAA | `100::` | áno | portál Knižnica (register `portaly/register.json`) |
| `*` | – | zrušený | – | neznáme meno nemá záznam A/AAAA (podľa resolvera a bitu DO odpoveď NXDOMAIN, alebo NOERROR s prázdnou odpoveďou a NSEC s NXNAME); Worker nebeží a nič nestojí |
| MX, TXT | bez zmeny | – | – | pošta a overenia; hodnoty sa sem nepíšu |

Záznamy AAAA majú v Cloudflare komentár „ADR-0017“. Presný záznam má prednosť pred `*`.

- **Nový portál:** PR (register so stavom `preparing` + riadok v tabuľke vyššie) → zlúčenie a nasadenie → vlastník pridá `AAAA <slug> 100::` (proxované) → kontrola adresy → denník. Krátko po pridaní môže meno skrývať negatívna cache resolverov.
- **Zrušenie portálu:** opačne – najprv záznam DNS, potom PR s registrom.

## 2. Route, Workery a R2

| Worker | Pripojenie | Konfigurácia |
|---|---|---|
| `prometeum-pripravujeme` | Custom Domain `prometeum.app` | `wrangler.jsonc` – len statické súbory, bez kódu |
| `prometeum-verejna` | route `*.prometeum.app/*`, zóna `prometeum.app` | `packages/verejna/wrangler.jsonc` – `limits.cpu_ms` 50, služba `CITAC` → `prometeum-citac`; väzbu R2 nemá |
| `prometeum-citac` | žiadne – bez adresy, volá ho len `prometeum-verejna` cez väzbu služby | `packages/citac/wrangler.jsonc` – `limits.cpu_ms` 50, väzba R2 `ZVEREJNENE` |

- Všetky bez `workers.dev` a náhľadových adries, nasadenie len z `main`.
- **Inštalácia vo Workers Builds** (V1): závislosti nainštaluje Workers Builds samo, Build command je prázdny (None). Premenná buildu `npm_config_ignore_pnpmfile` = `true` (typ Variable, **Settings → Builds → Variables and secrets**) zaručí, že pnpm nespustí žiadny pnpmfile ani plugin. Musí byť nastavená pred prvým buildom. Takto je nastavený `prometeum-verejna` (build používa token `prometeum-builds`), čítač rovnako.
- **Koreňový priečinok buildu** každého Workera je koreň repozitára, nie `packages/verejna` či `packages/citac` – pnpm spustený vo vnorenom priečinku by si vzal konfiguráciu odtiaľ (K3-N3). Overiť v nastaveniach buildu.
- **Záznamy (Workers Logs):** `prometeum-verejna` a `prometeum-citac` majú v konfigurácii `observability` – ukladajú sa len hlásenia kódu (`tlac: <kód chyby>`, `citac: <kód chyby>`), záznam o každej požiadavke (`invocation_logs`) a trasovanie sú vypnuté a z adries sa odstraňuje dotaz (`redact_query_string`). Brána je bez kódu a záznamy nemá. **Overiť po nasadení:** či záznam hlásenia predsa nenesie adresu alebo IP návštevníka v údajoch, ktoré pridáva Cloudflare (ak áno, rozhodne vlastník), a koľko záznamov je v cene Workers Paid. Výsledok do denníka. **Zistené doby** (dokumentácia Cloudflare, 22. 12. 2026): hlásenia kódu (Workers Logs) sa mažú po 7 dňoch, bezpečnostné záznamy a čísla o návštevnosti zóny po 31 dňoch. Tie isté doby uvádza stránka `/ochrana-udajov/` – pri zmene uprav obe.
- Route nezahŕňa samotné `prometeum.app` a platí len pre mená so záznamom DNS – nový portál nepotrebuje nasadenie.
- Modul s vlastným Workerom (M1-6, napr. `sprava.`) dostane konkrétnejšiu route, nikdy Custom Domain.
- **R2:** bucket `prometeum-tlac`, jurisdikcia EU, súkromný (bez verejného prístupu a bez `r2.dev`). Vytvára ho vlastník vopred. Číta z neho jediný Worker, `prometeum-citac` (`get`), zapisuje len tlač ([ADR-0016](../adr/0016-tlac-do-r2-a-verejne-citanie.md)).
- **Poradie nasadenia:** `prometeum-citac` musí byť nasadený skôr než `prometeum-verejna`, inak build verejnej časti skončí chybou a ostane predchádzajúca verzia. Čítač potom **nemaž, nepremenúvaj ani nevypínaj** – portály by išli len z uložených kópií (najviac 24 hodín) a potom by hlásili nedostupnosť. Brána a zástupné stránky „pripravujeme“ čítač nepotrebujú.

### Nový Worker `prometeum-citac` (vlastník, asi 15 minút)

Čítač bude čítať úložisko za verejnú časť. Verejná časť, ktorú vidí celý internet, potom nebude držať nič, čím sa dá do úložiska zapisovať. Kým ho nikto nevolá, na webe sa nič nezmení.

**Na poradí záleží:** nasadenie Workera, ktorý čítač volá, zlyhá, ak čítač ešte neexistuje.

**Príprava**

1. Zlúč PR s čítačom (priečinok `packages/citac`). V Cloudflare sa tým ešte nič nezmení.
2. V Cloudflare otvor **R2**.
3. V zozname nájdi `prometeum-tlac` a skontroluj, že má údaj **European Union (EU)**. Ak tam nie je, nepokračuj – nasadenie by si úložisko mohlo založiť samo.

**Vytvorenie**

4. Otvor **Workers & Pages**.
5. Klikni na **Create application**.
6. Vyber **GitHub**.
7. Vyber repozitár `prometeum`.
8. Vyplň formulár presne podľa tabuľky:

   | Pole | Hodnota |
   |---|---|
   | Meno (Project name) | `prometeum-citac` – presne takto, inak build skončí chybou |
   | Vetva (Production branch) | `main` |
   | Build command | nechaj prázdne (**None**) |
   | Deploy command | `pnpm exec wrangler deploy -c packages/citac/wrangler.jsonc` |
   | Root directory | `/` |
   | API token | `prometeum-builds` – vyber ho zo zoznamu, nový nevytváraj |
   | Náhľady (buildy ostatných vetiev) | **vypnuté** |

9. Pridaj premennú buildu: typ **Variable** (nie Secret; niekde sa volá Text), meno `npm_config_ignore_pnpmfile`, hodnota `true`. Ak ju formulár neponúka, pokračuj, doplníš ju v kroku 11.
10. Potvrď vytvorenie. Prvý build sa spustí sám.
11. Len ak krok 9 nešiel: otvor **Settings → Builds → Variables and secrets** a premennú pridaj tam.
12. Len ak krok 9 nešiel: spusti build znova.

**Kontrola**

13. Otvor **Deployments** a počkaj na koniec buildu. Bežne trvá asi 1 minútu a má skončiť úspešne.
14. Len ak fáza **Installing** trvá nad 5 minút: build zruš.
15. Len po kroku 14: v **Settings → Builds** klikni na **Clear Cache**.
16. Len po kroku 15: spusti build znova.
17. Otvor **Settings → Domains & Routes**. Nesmie tam byť žiadna doména ani route; `workers.dev` aj **Preview URLs** sú vypnuté. Čítač nesmie mať žiadnu adresu.
18. Otvor **Bindings**. Je tam jediná väzba: R2 bucket `ZVEREJNENE` → `prometeum-tlac`.
19. Otvor **Settings → Builds → Variables and secrets**. Je tam `npm_config_ignore_pnpmfile` s hodnotou `true`.
20. Napíš koordinátorovi, že všetko sedí. Pripraví riadok do denníka (kap. 10) a druhý PR.
21. Až potom zlúč druhý PR, ktorý na čítač prepne verejnú časť.
22. Počkaj, kým build `prometeum-verejna` skončí úspešne.
23. Otvor `prometeum-verejna` → **Bindings**. Má tam byť služba `CITAC` → `prometeum-citac` a **žiadny R2 bucket**.
24. Otvor `https://kniznica.prometeum.app/`. Má vyzerať rovnako ako predtým. **Čítač sa tým ešte neoverí** – portál je v stave „pripravujeme“ a úložisko nečíta. Čítač sa prvý raz použije až pri prvom zverejnenom portáli a vtedy treba skontrolovať, že sa jeho stránky načítajú.

**Keď niečo nesedí v krokoch 1 – 20:** nič neopravuj ani nemaž, pošli koordinátorovi snímku obrazovky a druhý PR nezlučuj. Web beží ďalej.

**Keď nesedí krok 22 – 24** (druhý PR je už zlúčený): nič nemaž a pošli koordinátorovi snímku obrazovky.

- Ak build skončil chybou, web beží v predchádzajúcej verzii. Počkaj na koordinátora.
- Ak web nejde, vráť predchádzajúcu verziu: `prometeum-verejna` → **Deployments** → predchádzajúca verzia → **Rollback** (názov tlačidla sme neoverili). Je to len dočasné, stará verzia má znova priamy prístup k úložisku. Koordinátor pripraví PR s opravou.

**Ak robot Cloudflare otvorí v repozitári vlastný PR, nezlučuj ho.** Nastavenia máme v repozitári a mení ich len koordinátor.

**Ak sa druhý PR zlúči priskoro,** web tiež beží ďalej: build verejnej časti skončí chybou a ostane nasadená predchádzajúca verzia. Dokonči kroky 2 – 19 a build verejnej časti spusti znova.

Prečo `pnpm exec`, a nie `npx` ako pri `prometeum-verejna`: ak by inštalácia neprebehla, `npx` smie stiahnuť iný Wrangler a spustiť ho s tokenom buildu, `pnpm exec` použije len verziu z repozitára. Ten istý tvar používa CI. Na `prometeum-verejna` sa teraz nič nemení.

## 3. Vlastné pravidlá WAF

Plán Free, akcia **Block**, v tomto poradí:

| # | Názov | Výraz |
|---|---|---|
| 1 | Len čítanie | `(not http.request.method in {"GET" "HEAD"} and not starts_with(http.request.uri.path, "/cdn-cgi/"))` |
| 2 | Dlhá adresa | `(len(http.request.uri.path) > 256 or len(http.request.uri.query) > 512)` |
| 3 – 5 | voľné na incident (IP, ASN, User-Agent), potom zmazať | – |

Pravidlo 1 platí pre celú zónu; modul so zápisom dostane výnimku hostiteľa vo svojom ADR. Ak dashboard `len()` odmietne, pravidlo 2 sa vynechá (Worker dlhú cestu odmietne sám) a zapíše sa do denníka. Dotaz sa nikdy neblokuje celý (odkazy s `fbclid`).

## 4. Rate limiting

| Výraz | Počíta sa podľa | Obdobie | Akcia | Prah |
|---|---|---|---|---|
| `(http.request.uri.path contains "/")` | IP | 10 s | Block na 10 s | **600** počas Workers Free, **1 500** hneď po Workers Paid |

**Overiť po nasadení (Strážca I4):** ako rate limiting počíta adresy IPv6 – každú zvlášť, alebo podľa prefixu (/64)? Roj z jedného prefixu IPv6 by pri počítaní jednotlivých adres limit na IP obišiel. Výsledok do denníka.

## 5. AI prehľadávače a boty

- **Politiky Search, Agent aj Training:** neblokovať. Nie Block (blokuje aj Googlebot) ani Disallow s Bot Preference Sync (vkladá text Cloudflaru pred náš `robots.txt`).
- **AI Crawl Control → Crawlers → Block:** GPTBot, ClaudeBot, CCBot, Bytespider, Meta-ExternalAgent, FacebookBot, Amazonbot, Google-CloudVertexBot.
- **Povolené ostávajú:** vyhľadávače, AI vyhľadávanie (OAI-SearchBot, Claude-SearchBot, PerplexityBot, Applebot), asistenti (ChatGPT-User, Claude-User…) a náhľady odkazov.
- **Vypnuté:** spravovaný `robots.txt`, staré „Block AI bots“, AI Labyrinth.
- **`robots.txt`** je konštanta jadra `ROBOTS_TXT` (`packages/jadro/src/tlac/robots.ts`), rovnaká na bráne (`site/robots.txt`) aj na portáloch. Cloudflare doň nič nevkladá.

## 6. Vypnuté funkcie

| Funkcia | Stav | Prečo |
|---|---|---|
| Bot Fight Mode | vypnutý | vkladá skript, ktorý sa nedá vypnúť ani obísť pravidlom |
| Rocket Loader, Email Obfuscation, automatické Web Analytics | vypnuté | vkladajú do HTML skripty Cloudflaru (ADR-0003) |
| Network Error Logging (NEL) | vypnuté | prehliadač by pri chybe spojenia poslal hlásenie Cloudflaru |
| Turnstile | nepoužíva sa | skript tretej strany |
| Under Attack Mode | vypnutý | len ručne počas útoku, potom vypnúť a zapísať do denníka |

## 7. Plán, limity a upozornenia

- **Workers Paid** (5 $/mes.) – zapnúť **pred** zlúčením PR, ktorý pridáva `limits.cpu_ms` (limity CPU platia len v Paid).
- **Spend Management:** Manage Account → Billing → Spend limits → Workers – limit **20 $**, upozornenia **10 $** a **16 $** na e-mail vlastníka; ak rozhranie dovolí, aj **4 $** (20 % limitu ≈ jeden deň útoku z jednej IP – Laboratórium, T35). Meranie mešká do 10 min.
- **Pri dosiahnutí 20 $** portály stoja (brána a `/assets/` bežia). Postup: (1) v štatistikách zóny nájsť zdroj požiadaviek; (2) ak ide o útok, zablokovať IP či ASN voľným pravidlom WAF 3 – 5 (kap. 3); (3) rozhodnúť: zvýšiť limit (portály hneď bežia) alebo ich nechať stáť do konca útoku; (4) zápis do denníka, po útoku pravidlo zmazať.
- **R2** limit výdavkov nemá – chráni ho kód (ADR-0016). Upozornenie cez Notifications (účtovanie podľa využitia) na operácie R2 triedy B; prah určí vlastník a zapíše sem.

## 8. Monitoring a Search Console

Služba mimo Cloudflare, každých 5 minút, upozornenie vlastníkovi:

| Adresa | Očakáva sa |
|---|---|
| `https://prometeum.app/` | 200 a text stránky |
| `https://kniznica.prometeum.app/` | 200 a názov portálu |
| `https://www.prometeum.app/` | 301 |

Google Search Console: doménová vlastnosť overená záznamom TXT (hodnota sa sem nepíše). Kontrola URL knižnice overí, že Googlebot prechádza.

**Kontrola zvonku (T33)** – so súhlasom vlastníka, ≤ 1 požiadavka/s, ≤ 200 požiadaviek; po nasadení kroku 3 a potom štvrťročne: náhodné meno nemá A/AAAA (NXDOMAIN, alebo NOERROR s prázdnou odpoveďou a NSEC s NXNAME; záznam A/AAAA = chyba), podvrhnutý `Host` na adresu Cloudflaru zóny nespustí Worker, POST a dlhá adresa → 403 z WAF, `?fbclid=` → 200, hlavičky, `robots.txt`, žiadny vložený skript Cloudflaru; ďalej (Strážca I5) samostatný priestor `caches.open` (nie `caches.default` ani CDN), kto odpovie na chýbajúci `/assets/…` pri vylučovacom vzore a s akými hlavičkami (nie `immutable` – Strážca N3), či dashboard prijme `len()` a `starts_with()` na Free, CPU studenej požiadavky portálu s veľkým manifestom (metriky Workera, ≤ 50 ms; lokálne T01b). Výsledok do denníka.

## 9. Postup vlastníka

Poradie podľa ADR-0017, bod 11. Každý krok končí riadkom v denníku.

1. **Hneď:** AI prehľadávače a boty (kap. 5) a vypnuté funkcie (kap. 6), ≈ 10 min; Search Console, ≈ 5 min.
2. **Pred krokom 3 – DNS bez výpadku** (≈ 15 min):
   1. export záznamov DNS mimo repozitára;
   2. pridať `kniznica` a `www` (proxované; záznam `www` predtým neexistoval);
   3. skontrolovať obe adresy;
   4. zmazať `*`;
   5. overiť, že náhodné meno nemá A/AAAA (NXDOMAIN, alebo NOERROR s prázdnou odpoveďou a NSEC s NXNAME; záznam A/AAAA = chyba), a znova obe adresy.
3. **Pred krokom 3 – WAF:** pravidlá 1 a 2 (kap. 3), ≈ 10 min.
4. **Pred zlúčením kroku 3:** bucket R2 (kap. 2); Workers Paid, limit výdavkov a upozornenia (kap. 7); prah rate limitingu 1 500 (kap. 4); inštalácia vo Workers Builds s premennou `npm_config_ignore_pnpmfile` pre každý Worker (kap. 2).
5. **Monitoring** (kap. 8), ≈ 10 min.
6. **Po nasadení kroku 3:** so súhlasom T33 (kap. 8).

## 10. Denník zmien

| Dátum | Čo | Prečo | PR |
|---|---|---|---|
| 2026-12-04 | Súbor založený – želaný stav podľa ADR-0017; v dashboarde sa ním nič nemení | ADR-0017, bod 9 | – |
| 2026-12-22 | Workers Logs pre `prometeum-verejna` v konfigurácii (kap. 2) – zapne ich nasadenie, v dashboarde sa nemení nič | revízia Fable, K1-N6 | – |
| 2026-12-29 | Worker `prometeum-citac` pripojený vo Workers Builds (kap. 2): bez domény, route a `workers.dev`, jediná väzba R2 `ZVEREJNENE` → `prometeum-tlac`, náhľady vypnuté, premenná buildu nastavená. Verejná časť číta cez neho (väzba služby `CITAC`) a vlastnú väzbu na R2 už nemá | ADR-0016, bod 8; ADR-0022, bod 4 | 20, 23 |
