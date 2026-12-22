# ADR-0022: Databázy, zverejnenie a zálohy
*English: One EU D1 database for the platform and one per portal, immutable document versions with optimistic locking, a separate read-only R2 Worker before the first production write, an Ed25519-signed numbered manifest whose key is kept away from the writer, prepare–touch–write publishing, and backups the owner can restore outside Cloudflare.*
- Stav: navrhnuté, čiastočne nahrádza [ADR-0016](0016-tlac-do-r2-a-verejne-citanie.md) (body 1, 2 a 8: register ostáva v repozitári, podpísaný súbor manifestu, čítač namiesto väzby R2), dopĺňa [ADR-0021](0021-sprava-a-prihlasenie.md) · Dátum: 2026-12-22 · Schválil: vlastník (zlúčením PR)

## Kontext
ADR-0016 určil, ako sa portál tlačí a číta; ADR-0021, kto smie do správy. Chýba, kde obsah žije pred tlačou, ako sa z konceptu stane manifest a čo robiť, keď sa niečo pokazí. Nezávislá kontrola (22. 12. 2026) k tomu povedala: **oddelený čítač R2 je podmienkou prvého ostrého zápisu**; **podpis manifestu** nasleduje najneskôr vtedy, keď v zóne pribudne druhý Worker, a má cenu, len ak súkromný kľúč neleží tam, kde sa zapisuje; treba riešiť aj vrátenie starého podpísaného manifestu a zmazanie obsahu. Trieda R3. Údaje o Cloudflare sú overené v dokumentácii 22. 12. 2026 (odkazy na konci); **(O10)** = ešte otvorené.

## Rozhodnutie
**1. Databázy D1, všetky v jurisdikcii EÚ** (volí sa v dashboarde pri vytvorení, neskôr sa nedá pridať ani zmeniť). Väzba v `wrangler.jsonc` má meno a `"jurisdiction": "eu"`, bez `database_id`: keby databáza chýbala, Wrangler ju smie vytvoriť len v EÚ. Kontrola oboje pripne. Návrh SQL: [0022-priloha-d1.sql](0022-priloha-d1.sql).

| Databáza | Tabuľky | Väzba |
|---|---|---|
| `prometeum-platforma` | `spravca`, `skupina`, `clenstvo`, `relacia`, `zverejnenie`, `audit` | správa |
| `prometeum-portal-<slug>` | `dokument`, `verzia`, `stranka`, `subor`, `verzia_subor`, `snimka` | správa |
| `prometeum-kluce` | `kluc`, `vyzva`, `kod`, `podpisane` | len `prometeum-kluce` |

Portál = vlastná databáza (pravidlo 6): obnova, export aj zmazanie jedného portálu sa iných nedotkne a chyba v dopyte neukáže cudzí obsah. `zverejnenie` a `audit` sú v platforme zámerne – obnova portálu na včerajšok ich nevráti späť. Bez čítacích replík.

**Register portálov ostáva v repozitári** (`portaly/register.json`), do D1 a R2 sa nepresúva. Nový portál aj tak potrebuje PR (väzba D1, DNS, `zona.md`) a prepnutie na `published` má byť viditeľné rozhodnutie vlastníka, nie riadok, ktorý vie zmeniť správa.

**Migrácie** sú číslované súbory SQL v balíku; spúšťa ich Wrangler v príkaze nasadenia pred `deploy` (v builde sa nepýta, chybná migrácia sa vráti celá). Smú len pridávať; čo prestal používať kód, zmaže až ďalšie vydanie – predchádzajúca verzia Workera tak vždy funguje. Správa pri štarte porovná poslednú migráciu s očakávanou, nezhoda = 503. Pred migráciou nad skutočnými dátami vlastník stiahne zálohu.

**Kto smie migrovať.** Predvolený token Workers Builds nemá D1 v zozname práv, nasadenie by sa zrejme zastavilo. Možnosti:

| Spôsob | Riziko | Rozhodnutie |
|---|---|---|
| **Vlastný token** pre `prometeum-sprava` a `prometeum-kluce`: úprava skriptov a D1, pri správe aj routes; **bez R2 a KV** | Kto ovládne build, zmení databázu. Kto však smie nasadiť skript, dostane sa k nej aj dnes – právo na D1 pridáva málo a bez R2 je token slabší než predvolený | **áno** |
| Worker migruje sám po dotyku kľúča | žiadny token, ale pred prvou migráciou niet ani kľúčov, ani relácie; vlastný kód na najcitlivejšom mieste | nie |
| Vlastník vkladá SQL do konzoly D1 | žiadny token, no ručné chyby a žiadna stopa | len núdzovo |

Token vyrobí vlastník a vloží ho len do nastavení buildu, raz ročne ho vymení. Predvolený token vie zapisovať **aj do R2**, preto podpis manifestu (bod 5) nie je zbytočný ani s čítačom.

**2. Dokumenty, verzie a súbeh.** Všetko, čo sa tlačí (stránky, články, údaje webu, téma, rubriky), je `dokument` s nemennými verziami. Obsah je JSON, ktorý pri každom zápise **aj čítaní** prejde funkciami jadra (`parsePage`, `parseWeb`…); najviac 1 MiB na verziu (D1 dovolí 2 MB na riadok).
- **Dvaja ľudia naraz:** uloženie posiela `verzia_riadku`, z ktorej človek vychádzal. Jedna dávka pridá verziu aj posunie riadok, obe s tou istou podmienkou. Nezhoda = nezapíše sa nič a správa ukáže obe verzie vedľa seba (409). Nikdy tiché prepísanie.
- **Kôš namiesto mazania:** `kos_od`; zverejnený dokument treba najprv stiahnuť. Z koša sa po 30 dňoch dá zmazať natrvalo, len ručne a jednorazovým potvrdením. Zverejnenú verziu drží `snimka` a použitý obrázok `verzia_subor` – databáza ich omylom zmazať nedovolí. Trvalé zmazanie odoberie aj snímky; k takým zverejneniam sa už nedá vrátiť (`bez_navratu`).
- **Obrázky:** prehliadač ich pred odoslaním zmenší a prekóduje, čím zmiznú údaje o mieste a zariadení; originál ostáva v počítači. Server overí podpis súboru, rozmery, ≤ 1 MiB a **odmietne súbor s metadátami** (EXIF, XMP). Uloží sa do súkromného bucketu `prometeum-subory` (EÚ). SVG nikdy.

**3. Čo sa neukladá (GDPR).** Údaje návštevníkov, IP adresy, typ prehliadača, heslá, tokeny v čistom tvare, pôvodné mená súborov, metadáta fotiek. Meno autora diela je **nepovinné**, systém ho nikdy nevyžaduje. **Fotky žiakov smú na web len vnútri PDF časopisu** ([ADR-0023](0023-casopis-na-webe.md)): pri obrázku nahrávajúci potvrdí „bez osôb“ alebo „verejne známa osoba“ (napr. spisovateľ), iný obrázok tlač odmietne. Audit nesie len id správcu, akciu a id objektu, po 2 rokoch sa maže. Odchod kolegu: riadok sa pozastaví, meno a e-mail sa po 2 rokoch nahradia zástupným textom. Natrvalo zmazaný údaj ostáva ešte v Time Travel (do 30 dní) a v stiahnutých zálohách, kým sa neprepíšu – postup to vlastníkovi pripomenie.

**4. Čítač R2 – podmienka prvého ostrého zápisu.** Worker `prometeum-citac`: vlastný balík `packages/citac` (R3), vlastné nasadenie, žiadna adresa ani iná funkcia, jediná väzba R2 a **jediná metóda `get(kluc)`** pre kľúče tvaru `<slug>/manifest.podpisany` a `<slug>/o/<sha256>.<typ>`; ostatné odmietne bez čítania. Verejná časť väzbu R2 stratí a dostane len službu `CITAC`. Kód, ktorý počúva celý internet, tak nedrží nič, čím sa dá zapisovať – hranicu robí platforma, nie kontrola zdrojového kódu. Akákoľvek výnimka z volania = chyba R2 (limit 1,5 s, záloha, 503 podľa ADR-0016).

*Prečo nie kľúč S3 „Object Read only“:* trvalé tajomstvo vo verejnom Workeri, vlastné podpisovanie požiadaviek a cesta cez verejné rozhranie. Čítač je asi 40 riadkov bez tajomstva.

**5. Podpísaný manifest.** Hash chráni objekty, manifest dosiaľ nechránilo nič: kto vie zapísať do R2 alebo do cache, podstrčí vlastný.
- **Súbor `<slug>/manifest.podpisany`:** prvý riadok `prometeum-manifest-1 <id kľúča> <číslo> <podpis>`, za ním presný text manifestu. Podpis Ed25519 (Web Crypto, vo Workeroch bez príznaku) je nad prvým riadkom bez podpisu, slugom a textom. Podpis a obsah sú jeden objekt, zapíšu sa teda naraz; schéma manifestu v1 a v2 sa nemení.
- **Verejná časť podpis overí skôr, než text prečíta ako JSON,** a to aj pri kópii z cache. Verejné kľúče sú v repozitári (`packages/verejna`), najviac dva. Neznámy kľúč, zlý podpis či cudzí slug = ako chýbajúci manifest: posledný dobrý ≤ 24 h, inak 503. Cena: 0,2 – 0,8 ms CPU (merané v Node.js, 10 – 256 KiB), najviac raz za 60 s.
- **Súkromný kľúč je len tajomstvom `prometeum-kluce`,** ktorý R2 nevidí. Nepodpisuje na požiadanie správy: žiada dotyk kľúča nad hashom presne tohto manifestu (ADR-0021, bod 3), kľúč s právom podpisu a číslo vyššie než posledné. Vlastník pár vyrobí nástrojom na svojom PC (súkromná časť vo formáte PKCS#8) a vloží ju rovno do Cloudflare; nikomu ju neposiela. Kým `prometeum-kluce` nie je, podpisuje nástroj na PC vlastníka vlastným kľúčom (ADR-0023); PR 6 ho vymení.
- **Výmena** (raz ročne, pri podozrení hneď): PR pridá nový verejný kľúč → vlastník vymení tajomstvo → zverejnia sa všetky portály → PR odoberie starý.

**Vrátenie starého podpísaného manifestu** je platný podpis so starým obsahom. Bráni mu: (a) číslo – verejná časť odmietne nižšie, než už videla (len najlepšia snaha, nové dátové centrum nevie, čo bolo); (b) **pevná spodná hranica** – najnižšie prijateľné číslo portálu v tom istom súbore ako verejné kľúče; zvýši ju PR z postupu „Stiahnuť obsah hneď“ spolu s menom cache; (c) objekty starých manifestov sa mažú, stiahnuté hneď. **Zmazanie obsahu** podpis nezastaví: beží kópia ≤ 24 h, monitoring ohlási výpadok úvodnej stránky do 5 minút a správa tlačidlom „Obnoviť vytlačené“ doplní chýbajúce objekty aj ten istý podpísaný manifest z D1 a `prometeum-subory`, bez nového podpisu.

**6. Zverejnenie: pripraviť → pozrieť → dotknúť sa → zapísať.**
1. **Pripraviť.** Snímka = to, čo je zverejnené dnes, plus vybrané verzie; cudzia rozpracovaná zmena sa teda nezverejní spolu s mojou. Správa overí práva na **každú** zmenenú položku a to, že vybrané verzie sú stále posledné. Založí `zverejnenie` s číslom o 1 vyšším než najvyššie z D1 a živého manifestu; index v databáze dovolí na portál jediné rozbehnuté. Zapamätá si ETag živého manifestu a zapíše snímku (D1 dovolí 100 parametrov na príkaz, teda po 25 riadkoch v jednej dávke).
2. **Vytlačiť.** `tlacPortal()` s bránou, čas tlače je uložený – opakovanie dá rovnaký výsledok. Chyba = zoznam kódov, nezapíše sa nič. Potom sa uložia chýbajúce objekty; kým na ne manifest neukazuje, nikto ich neuvidí.
3. **Pozrieť.** Náhľad ukáže presne tie objekty, ktoré pôjdu von, a zoznam zmenených stránok. Má CSP verejnej časti, teda bez skriptov.
4. **Dotknúť sa.** Dotyk potvrdí hash manifestu, `prometeum-kluce` vráti podpis. Príprava bez dotyku po 10 minútach zanikne a uvoľní miesto.
5. **Zapísať.** Jediný `put` manifestu s `onlyIf` na zapamätaný ETag, pri prvom zverejnení len ak objekt neexistuje **(O13)**; ak R2 takú podmienku nepozná, `head` pred zápisom a index „jedno naraz“. Nesplnená podmienka (`null`) = niekto bol rýchlejší: nič sa nezmení, treba pripraviť znova.
6. **Dokončiť.** Stav v D1. Ak Worker spadne medzi 5 a 6, pravdu má R2: správa pri ďalšom otvorení porovná hash a stav opraví.

**Návrat:** o jedno zverejnenie späť = ten istý text manifestu s novým číslom a podpisom, bez tlače, za pár sekúnd. Staršie = nová tlač zo `snimka`. Oboje sa odmietne, ak by ukázalo dokument či obrázok, ktorý je stiahnutý, v koši alebo zmazaný. **Stiahnuť obsah:** tlač bez neho, zápis a hneď zmazanie jeho objektov. **Upratovanie:** po zverejnení sa zmažú objekty staršie než 7 dní mimo posledných dvoch manifestov, najviac 1 000 naraz.

**Strop tlače:** izolát má 128 MB a slovenský text v ňom zaberá dvojnásobok, preto jedno zverejnenie ≤ 16 MiB HTML (≈ 400 stránok) a `cpu_ms` 30 000 (brána 100 – 180 ms na MiB). Obrázky do pamäte nejdú: overia sa pri nahratí, tlač dostane ich záznam a do R2 sa kopírujú prúdom s kontrolou SHA-256. Vyžaduje malú zmenu `tlacPortal()`. Skutočné čísla zmeria Laboratórium pred prvým zápisom.

**7. Audit** (`audit` v platforme) sa len pridáva, stráži to databáza. Dve databázy nemajú spoločnú transakciu, preto dva riadky: zámer pred akciou, výsledok po nej. Zámer bez výsledku správa ukáže ako nedokončený.

**8. Zálohy a obnova.**
- **Chyba človeka:** najprv kôš a staršia verzia dokumentu – stačia takmer vždy. Potom Time Travel: vráti celú databázu na zvolenú minútu do 30 dní, na mieste a bez náhľadu. **Tlačidlo v dashboarde nie je doložené (O14)** a vlastník Wrangler nemá, preto naň nestaviame: pri skúšobnej obnove v PR 5 sa ukáže, či tlačidlo je. Ak nie, cestou je obnova zo zálohy a Time Travel robí vlastník s koordinátorom podľa návodu s Wranglerom na svojom PC, po práci odhláseným. Pred obnovou sa vždy stiahne záloha a zapíše záložka – ňou sa dá obnova vrátiť. Nič sa tým nezverejní. Po obnove platformy sa zrušia relácie a vlastník prejde zoznam ľudí – odobratého kolegu aj tak nepustí Access a odobratý kľúč ostáva odobratý, lebo je v inej databáze.
- **Strata účtu či dlhý výpadok:** tlačidlo „Stiahnuť zálohu“ (jednorazové potvrdenie) pošle prúdom jeden súbor TAR na portál: tabuľky, obrázky, posledný manifest a kontrolný súčet (databáza sa číta po stránkach). Bez relácií, výziev, kódov a podpisového kľúča. Ukladá sa na šifrovaný disk PC, nikdy do repozitára. Správa ukazuje vek poslednej zálohy a po 7 dňoch upozorní.
- **Skúška obnovy raz mesačne:** nástroj na PC zálohu rozbalí do miestnej databázy, overí každý dokument jadrom, portál vytlačí a porovná hash s manifestom v zálohe. Zhoda = záloha je úplná. Ostrá obnova ide len do prázdnej databázy, nikdy cez živú.
- **Núdzový prístup:** strata oboch kľúčov – kód obnovy (ADR-0021); strata účtu Google – núdzový účet v politike Accessu; podozrenie na prienik – zablokovať `sprava.`, **v ten istý deň uložiť záznamy Accessu** (zmiznú po 24 hodinách), skontrolovať, čo útočník zanechal (ľudia, tokeny, Workery, pravidlá), a až potom meniť prístupy. Postupy: [sprava.md](../prevadzka/sprava.md).

**9. Plán: 7 malých PR (4 je rozdelené), všetky R3 (CI + Strážca + koordinátor).** PR 4 sa delí, lebo nasadenie správy s väzbou na neexistujúci `prometeum-kluce` by zlyhalo. Správa je druhým Workerom v zóne od chvíle, keď sa nasadí jej kostra. Podpis preto nie je „niekedy neskôr“: **PR 2 ide pred PR 3** a prvý ostrý zápis v PR 6 má za sebou čítač aj podpis.

| PR | Obsah | Testy navyše | Nesmie sa zlúčiť bez |
|---|---|---|---|
| **1. Čítač** | `packages/citac`, zoznam v `scripts/retazec.mjs` | len `get`; cudzí tvar kľúča, `..`, `_platforma/` = 0 čítaní; väzba R2 nikde inde (T34) | – |
| **2. Verejná časť bez R2 a s podpisom** | služba `CITAC`, formát a overenie podpisu, spodná hranica čísla; zoznam kľúčov zatiaľ prázdny = 503 (dnes sa netýka žiadneho portálu) | T20 – T22 cez čítač; výnimka čítača; zlý podpis, cudzí kľúč a slug, nižšie číslo, zmenený bajt, podvrh v cache | **nasadený** PR 1; opravený nález V-1 (prvý návštevník odíde) |
| **3. Kostra správy** | Worker, Access, JWT, hlavičky, brána `vykonaj()`, práva, WAF a `zona.md` aj s testom; `ctx.access` len do záznamov; bez databázy, každý dostane 403 | **T24**, T17; tabuľka práv; každá akcia bez každej z podmienok | O2; nasadený PR 2; Access nastavený **pred** DNS |
| **4a. Kľúče** | `prometeum-kluce` a jeho D1, WebAuthn, výzvy, kód obnovy; správa ho ešte nevolá | vektory W3C; UV = 0, BE = 1, opakovaná výzva, iná akcia, nižšie počítadlo, druhé použitie kódu | O8, O10, O11; vlastný token buildu; databáza v EÚ |
| **4b. Ľudia** | väzba `KLUCE`, D1 platformy, registrácia, relácia, CSRF, audit; `ctx.access` povinný | **T25, T26**; `ctx.access` chýba, iný `aud`, iný e-mail | **nasadený** PR 4a; O6 potvrdené v záznamoch |
| **5. Obsah portálu** | D1 portálu, dokumenty, verzie, kôš, obrázky, jednoduché formuláre | cudzí portál a skupina (IDOR), dvaja naraz, EXIF, zlý podpis súboru, nadmerné telo | skúšobná obnova databázy (O14) |
| **6. Zverejnenie a zálohy** | kroky bodu 6, návrat, stiahnutie, TAR, skúška obnovy | dve tlače naraz, pád medzi krokmi 5 a 6, návrat k stiahnutému obsahu, R2 zmazané → obnova, zlý `sha256`, meranie pamäte a CPU | O13; úspešná skúška obnovy; verejný kľúč v repozitári |

**Krátka cesta** z ADR-0023 (prvý portál a časopis zverejnené ručne) ide medzi PR 2 a PR 3; PR 6 potom prevezme živý manifest a jeho číslo. Bez nej by sa knižnica prepla na `published` až po PR 6. Kroky vlastníka: [sprava.md](../prevadzka/sprava.md).

## Alternatívy
Odmietnuté:
- **Jedna databáza so stĺpcom `portal`** – jeden zabudnutý `WHERE` ukáže cudzí obsah.
- **Register v D1 a R2 už teraz** (ADR-0016) – ďalší meniteľný a podpisovaný objekt bez úžitku, kým každý portál potrebuje PR.
- **Prepísanie riadka namiesto verzií; zámok dokumentu pri úprave** – strata histórie; zabudnutý zámok zastaví kolegov.
- **Podpis v metadátach R2 alebo vo vlastnom objekte** – metadáta sa pri stiahnutí stratia, dva objekty sa nezapíšu naraz.
- **HMAC** – kto overuje, vedel by aj podpisovať. **Kľúč v správe** – jej chyba by podpísala čokoľvek.
- **Platnosť podpisu na 30 dní** – vyriešila by starý manifest, no cez prázdniny by zhasla portály. **Zámok objektov v R2** – bránil by okamžitému stiahnutiu údajov žiaka.
- **Len Time Travel; automatická záloha do iného bucketu** – oboje zmizne s účtom.

## Dôsledky
+ Zapísať na web vie len správa, podpísať len človek s kľúčom; ani jeden Worker nevie oboje.
+ Zverejní sa presne to, čo bolo v náhľade; návrat je otázka sekúnd; dvaja ľudia si prácu neprepíšu.
+ Záloha sa pravidelne dokazuje, nie predpokladá.
− Zverejnenie je dvojkrokové a každé potrebuje dotyk. Automatická tlač „Dnes“ (ADR-0019) preto potrebuje vlastné pravidlo, pozri nižšie.
− Čítač pridá medzikrok; oneskorenie zmeria Laboratórium.
− Mesačná skúška a týždenná záloha sú na vlastníkovi. Odkazy v náhľade medzi stránkami zatiaľ nepovedú, otvárajú sa zo zoznamu.

## Na neskôr
- **„Dnes“ (ADR-0019):** plánovač nemá prst na kľúči. Návrh: `prometeum-kluce` podpíše bez dotyku len manifest, ktorý sa od posledného potvrdeného líši iba v `dni` a `vytlacene`. Rozhodne ADR k plánovaču.
- **Štúdio a PDF časopisu:** druh dokumentu a typ súboru stráži kód, nie `CHECK`, takže pribudnú bez prestavby tabuliek; typ `pdf` v manifeste potrebuje zmenu ADR-0016.
- Blokový editor má vlastný plán; prerieďovanie starých konceptov; tlač po častiach nad 16 MiB.

## Overené v dokumentácii (22. 12. 2026)
[Jurisdikcia D1](https://developers.cloudflare.com/d1/configuration/data-location/) · [limity D1](https://developers.cloudflare.com/d1/platform/limits/) · [migrácie](https://developers.cloudflare.com/d1/wrangler-commands/) · [token a nastavenia buildu](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/) · [Ed25519](https://developers.cloudflare.com/workers/runtime-apis/web-crypto/) · [podmienený zápis a mazanie v R2](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/) · [Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/). Väzba bez `database_id` je doložená len schémou Wranglera 4.167.0; overí ju `deploy --dry-run` a prvé nasadenie.

## OVERIŤ – ostáva otvorené (pokračuje z ADR-0021)
- **O10** (pred PR 4a, skúškou) Najmenší zoznam práv vlastného tokenu, s ktorým prejde migrácia aj nasadenie; migrácia s triggerom.
- **O11** (pred PR 4a a PR 5) `batch()` ako jedna transakcia, `DELETE … RETURNING`, tabuľky `STRICT`, zapnuté cudzie kľúče – stojí na nich jednorazová výzva, súbeh aj ochrana pred zmazaním.
- **O12** (PR 2, Laboratórium) Cena overenia podpisu vo workerd.
- **O13** (pred PR 6, na prázdnom buckete) Podmienka „objekt neexistuje“ (`If-None-Match: *`), správanie pri nesprávnom `sha256`, počet volaní R2 na jednu požiadavku.
- **O14** (PR 5, v dashboarde) Obnova Time Travel tlačidlom.

## Otázka pre vlastníka
3. **Kam s druhou kópiou zálohy?** Odporúčam týždenne do PC a raz mesačne na zašifrovaný USB disk mimo domu (spolu s druhým kľúčom). Ak bude kópia len v PC, jeho porucha v deň výpadku znamená stratu obsahu od posledného čísla.
