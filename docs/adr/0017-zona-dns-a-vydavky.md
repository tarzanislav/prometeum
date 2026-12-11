# ADR-0017: Zóna, DNS a výdavky
*English: Exact proxied DNS records instead of a wildcard, the wildcard Worker route kept, two Free-plan WAF rules, a per-IP rate limit (600 → 1,500 per 10 s with Workers Paid), AI training refused by robots.txt Content Signals and per-crawler blocks, Bot Fight Mode off, Workers Paid with a 20 USD spend limit and external monitoring; the desired zone state lives in the repository.*
- Stav: navrhnuté, čiastočne nahrádza ADR-0013 (záznam DNS `*`; rate limiting a Workers Paid v časti 8) · Dátum: 2026-12-04 · Schválil: vlastník (zlúčením PR)

## Kontext
Proxovaný záznam `*` z ADR-0013 posiela do Workera každé meno pod `prometeum.app` – náhodné subdomény stoja požiadavky (R4 #10, T04). Nastavenia zóny sú len v dashboarde, bez revízie. Analýza v3: P0-9 – P0-11, PV-1 – PV-8, Z2, Z7, Z15; rozhodnutia vlastníka V1, V2, V3, V5, V8 (4. 12. 2026). Agenti do Cloudflare nemajú prístup – nastavuje vlastník vo vlákne INŠTALÁCIA. Dokumentácia Cloudflare (4. 12. 2026): Free má 5 vlastných pravidiel bez regexu, pri `len()` a `starts_with()` obmedzenie plánu neuvádza (pri `matches` áno); Worker bez DNS záznamu nebeží, konkrétnejšia route vyhráva a na tom istom hostiteľovi má route prednosť pred Custom Domain; AI roboty sa dajú blokovať jednotlivo na každom pláne; spravovaný `robots.txt` sa vkladá pred vlastný; AI Labyrinth vkladá do HTML skryté odkazy; limity CPU platia len vo Workers Paid; prahy Spend Management sú sumy. Trieda R3.

## Rozhodnutie
**1. DNS (V2).** Proxovaný záznam len pre existujúce meno: `AAAA www 100::`, `AAAA kniznica 100::` (komentár „ADR-0017“); `prometeum.app` drží Custom Domain brány; MX a TXT sa nemenia. Záznam `*` sa ruší – neznáme meno nemá záznam A/AAAA (podľa resolvera a bitu DO odpoveď NXDOMAIN, alebo NOERROR s prázdnou odpoveďou a NSEC s NXNAME); Worker nebeží a nič nestojí. **Poradie bez výpadku:** (1) export záznamov mimo repozitára; (2) pridať `kniznica` a `www` (záznam `www` predtým neexistoval); (3) skontrolovať obe adresy; (4) zmazať `*`; (5) overiť, že náhodné meno nemá A/AAAA (NXDOMAIN, alebo NOERROR s prázdnou odpoveďou a NSEC s NXNAME; záznam A/AAAA = chyba), a znova obe adresy. Presný záznam má prednosť pred `*`, kroky 2 – 3 teda nič nezmenia. **Nový portál:** PR (register `preparing` + riadok v `zona.md`) → zlúčenie a nasadenie → vlastník pridá `AAAA <slug> 100::` → kontrola; zrušenie opačne (najprv DNS).

**2. Route** ostáva `*.prometeum.app/*` (nezahŕňa `prometeum.app`, T19): platí len pre mená so záznamom, nový portál nepotrebuje nasadenie. Modul s vlastným Workerom (M1-6 `sprava.`) dostane konkrétnejšiu route, nikdy Custom Domain – route by ju prebila.

**3. Vlastné pravidlá WAF** (Free, akcia Block, v tomto poradí):

| # | Názov | Výraz |
|---|---|---|
| 1 | Len čítanie | `(not http.request.method in {"GET" "HEAD"} and not starts_with(http.request.uri.path, "/cdn-cgi/"))` |
| 2 | Dlhá adresa | `(len(http.request.uri.path) > 256 or len(http.request.uri.query) > 512)` |
| 3 – 5 | voľné na incident (IP, ASN, User-Agent), potom zmazať | – |

Pravidlo 1 platí pre celú zónu (dnes všetko len číta); modul so zápisom dostane výnimku hostiteľa vo svojom ADR. `/cdn-cgi/` patrí Cloudflaru (výzvy pri Under Attack). Ak dashboard `len()` odmietne, pravidlo 2 sa vynechá – Worker dlhú cestu odmietne sám a dotaz ignoruje (ADR-0016). Dotaz sa nikdy neblokuje celý (odkazy s `fbclid`).

**4. Rate limiting** (jediné pravidlo Free): `(http.request.uri.path contains "/")`, podľa IP, 10 s, blok 10 s; **600** počas Workers Free, **1 500** hneď po Workers Paid (V3). Jedna IP potom pošle až ≈ 13 mil. požiadaviek denne ≈ 4 $/deň (po vyčerpaní 10 mil. v cene) – kritérium T35 „≤ 2 $/deň“ s V3 nesedí, navrhujem ≤ 4 $/deň. Upozornenia (bod 7) dajú čas IP zablokovať pravidlom 3.

**5. AI prehľadávače (V1).** Politiky Search, Agent aj Training = neblokovať; **nie** Block (blokuje aj Googlebot) ani Disallow s Bot Preference Sync (vkladá text Cloudflaru pred náš `robots.txt`). Vypnuté: spravovaný `robots.txt`, staré „Block AI bots“, AI Labyrinth. AI Crawl Control → Crawlers → **Block**: GPTBot, ClaudeBot, CCBot, Bytespider, Meta-ExternalAgent, FacebookBot, Amazonbot, Google-CloudVertexBot (kategória AI Crawler). Vyhľadávače, AI vyhľadávanie (OAI-SearchBot, Claude-SearchBot, PerplexityBot, Applebot), asistenti (ChatGPT-User, Claude-User…) a náhľady odkazov ostávajú povolené. `robots.txt` je konštanta jadra, rovnaká na bráne aj portáloch (ADR-0016):
```
# Prometeum: search and AI answers yes, AI training no (ADR-0017)
User-agent: *
Content-Signal: search=yes, ai-input=yes, ai-train=no
Allow: /

User-agent: Amazonbot
User-agent: Applebot-Extended
User-agent: Bytespider
User-agent: CCBot
User-agent: ClaudeBot
User-agent: FacebookBot
User-agent: Google-CloudVertexBot
User-agent: Google-Extended
User-agent: GPTBot
User-agent: Meta-ExternalAgent
Disallow: /
```
Robot, ktorý signál ignoruje, si verejný text vezme aj tak (V1); Bing tréningový signál z `robots.txt` zatiaľ nečíta.

**6. Bot Fight Mode vypnutý** – vkladá skript, ktorý sa nedá vypnúť ani obísť pravidlom, a platí pre celú doménu (Z15). Vypnuté ostávajú Rocket Loader, Email Obfuscation a automatické Web Analytics (ADR-0003); Turnstile nie (V5); Under Attack Mode len ručne počas útoku.

**7. Výdavky (V3).** Workers Paid (5 $/mes.) s krokom 3 – **pred** zlúčením PR, ktorý pridá `limits: { cpu_ms: 50 }` do `packages/verejna/wrangler.jsonc` (limity platia len v Paid). Spend Management (beta): Manage Account → Billing → Spend limits → Workers, limit **20 $**, upozornenia **10 $ a 16 $** (50 a 80 %) na e-mail vlastníka. Po limite Cloudflare odmieta nové spustenia Workerov (portály stoja, statická brána a `/assets/` bežia), meranie mešká do 10 min, obnova = zvýšiť limit. R2 limit nemá – chráni ho kód (ADR-0016) a upozornenie na využitie R2.

**8. Monitoring a vyhľadávanie.** Služba mimo Cloudflare, každých 5 min: `https://prometeum.app/` (200 + text), `https://kniznica.prometeum.app/` (200 + názov), `https://www.prometeum.app/` (301); upozornenie vlastníkovi. Google Search Console: doménová vlastnosť cez TXT; kontrola URL knižnice overí, že Googlebot prechádza (V1).

**9. Nastavenia ako dokumentácia.** `docs/prevadzka/zona.md` (R3) je želaný stav zóny: DNS (meno, typ, obsah, proxy, účel), route a Workery, pravidlá WAF s presnými výrazmi, rate limiting, AI a boty, vypnuté funkcie, plán a limity, upozornenia, monitoring, Search Console a denník zmien (dátum, čo, prečo, PR). Bez tajomstiev, ID účtu, hodnôt overovacích TXT a osobných údajov. Zmena = PR → zlúčenie vlastníkom → nastavenie v dashboarde → zápis do denníka. **T33** (so súhlasom, ≤ 1 požiadavka/s, ≤ 200) po nasadení kroku 3 a štvrťročne overí zvonku: náhodné meno nemá A/AAAA (NXDOMAIN, alebo NOERROR s prázdnou odpoveďou a NSEC s NXNAME; záznam A/AAAA = chyba), podvrhnutý `Host` na adresu Cloudflaru zóny nespustí Worker, POST a dlhá adresa → 403 z WAF, `?fbclid=` → 200, hlavičky, `robots.txt`, žiadny vložený skript Cloudflaru; ďalej (Strážca I5) samostatný priestor `caches.open` (nie `caches.default` ani CDN), kto odpovie na chýbajúci `/assets/…` pri vylučovacom vzore a s akými hlavičkami (nie `immutable` – Strážca N3), či dashboard prijme `len()` a `starts_with()` na Free, CPU studenej požiadavky portálu s veľkým manifestom (metriky Workera, ≤ 50 ms; lokálne T01b).

**10. Z ADR-0013 sa ruší** proxovaný záznam `*` a pokyny k nemu (časť 1 a nález N1 – nahrádzajú ich body 1 a 2) a text o rate limitingu a Workers Paid v časti 8 (hodnoty platia, zdrojom je tento ADR).

**11. Postup vlastníka (vlákno INŠTALÁCIA):**
1. Dnes: body 5 a 6 (≈ 10 min), Search Console (≈ 5 min).
2. Pred krokom 3: DNS podľa bodu 1 (≈ 15 min), pravidlá WAF 1 a 2 (≈ 10 min).
3. Pred zlúčením kroku 3: bucket `prometeum-tlac` (EU, súkromný); Workers Paid, limit a upozornenia; rate limit 1 500.
4. Monitoring (≈ 10 min).
5. Po nasadení so súhlasom T33, výsledok do denníka.

## Alternatívy
Odmietnuté:
- **`*` + pravidlo „hostiteľ mimo zoznamu“** – tri miesta na údržbu a jedno pravidlo WAF; presné DNS stačí.
- **Route pre každý portál** – nový portál by potreboval nasadenie; Custom Domain modulov rieši bod 2.
- **Training = Block alebo Disallow** – blokuje Googlebot, resp. mení náš `robots.txt` mimo repozitára a testov.
- **Bot Fight Mode, Turnstile** – skript tretej strany (CSP, V5).
- **600/10 s aj v Paid** – blokovalo by triedy za NAT (ADR-0013).
- **Bez limitu výdavkov** – roj by účet zaťažil bez hranice.
- **Nastavenia cez API či Terraform z CI** – token v CI (Z4).

## Dôsledky
+ Náhodné subdomény nestoja nič; zóna má revidovaný želaný stav a pravidelnú kontrolu.
+ Knižnica ostáva vo vyhľadávaní, tréning odmietame signálom aj blokom známych robotov.
+ Workers majú strop 20 $ (+ predplatné a oneskorenie merania).
− Nový portál = DNS záznam navyše; krátko po pridaní ho môže skrývať negatívna cache resolverov.
− Zoznam tréningových robotov udržiavame sami (kontrola pri T33).
− Po dosiahnutí limitu portály stoja, kým vlastník limit nezvýši.

## Otvorené otázky
- Prijme dashboard `len()` a `starts_with()` na Free? (T33)
- Ráta sa do limitu 20 $ aj predplatné?
- Kritérium T35 ≤ 4 $/deň (bod 4) – rozhodne vlastník s koordinátorom.
- Poistka Laboratória (analýza v3, kap. 5) pustí na ostrý web len GET a nikdy nie adresu IP – T33 potrebuje výslovnú výnimku pre POST, dlhú adresu a podvrhnutý `Host` (ADR-0020).
