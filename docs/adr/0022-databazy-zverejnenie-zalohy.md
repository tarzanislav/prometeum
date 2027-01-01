# ADR-0022: Databázy, zverejnenie a zálohy
*English: One EU D1 database for the platform and one per portal, immutable versions with optimistic locking, a separate read-only R2 Worker before the first production write, prepare–look–touch–write publishing, a numbered manifest with two signatures (ADR-0024) that arrives with the key Worker before the admin's first write, and backups that are regularly proven.*
- Stav: navrhnuté, podpis v bode 5 mení [ADR-0024](0024-silnejsie-podpisy.md), čiastočne nahrádza [ADR-0013](0013-register-portalov-a-smerovanie.md) (register ostáva v repozitári aj po M1-6) a [ADR-0016](0016-tlac-do-r2-a-verejne-citanie.md) (body 1, 2 a 8: register, od PR 6b podpísaný manifest, čítač namiesto väzby R2), dopĺňa ADR-0018 (nové Workery, väzby D1 a služieb) a [ADR-0021](0021-sprava-a-prihlasenie.md) · Dátum: 2026-12-22 · Schválil: vlastník (zlúčením PR)

## Kontext
ADR-0016 určil, ako sa portál tlačí a číta; ADR-0021, kto smie do správy. Chýba, kde obsah žije pred tlačou, ako sa z konceptu stane manifest a čo robiť, keď sa niečo pokazí. Nezávislá kontrola určila **oddelený čítač R2 ako podmienku prvého ostrého zápisu**; podpis má cenu, len ak súkromný kľúč neleží tam, kde sa zapisuje. Revízia Strážcu (22. 12. 2026) opravila schému a návrh zjednodušila pre jediného správcu. Trieda R3. **(O10)** = ešte neoverený údaj o Cloudflare, zoznam na konci.

## Rozhodnutie
**1. Databázy D1, všetky v jurisdikcii EÚ** (volí sa pri vytvorení, neskôr sa nedá zmeniť). Väzba v `wrangler.jsonc` má meno a `"jurisdiction": "eu"`; kontrola oboje pripne. Návrh SQL: [0022-priloha-d1.sql](0022-priloha-d1.sql).

| Databáza | Tabuľky | Väzba |
|---|---|---|
| `prometeum-platforma` | `spravca`, `relacia`, `zverejnenie`, `stiahnute`, `audit` | správa |
| `prometeum-portal-<slug>` | `dokument`, `verzia`, `stranka`, `subor`, `verzia_subor`, `snimka` | správa |
| `prometeum-kluce` | `kluc`, `vyzva`, `kod`, `podpisane` | len `prometeum-kluce` |

Portál = vlastná databáza: obnova, export aj zmazanie jedného portálu sa iných nedotkne. `zverejnenie`, `stiahnute` a `audit` sú v platforme zámerne – obnova portálu na včerajšok ich nevráti späť.

**Pravidlá v databáze** (nemenné verzie, rastúce čísla, jeden posledný vlastník, žiadne fotky žiakov, nikdy SVG) sú `CHECK`, jedinečné indexy a spúšťače. **Chránia pred omylom, nie pred útočníkom** – kto má väzbu, spúšťač zmaže. `INSERT OR REPLACE` spúšťače `UPDATE` a `DELETE` obchádza, preto má každá nemenná tabuľka aj spúšťač pri `INSERT` a kontrola kódu `OR REPLACE` zakazuje.

**Register portálov ostáva v repozitári** (`portaly/register.json`). Nový portál aj tak potrebuje PR (väzba D1, DNS, `zona.md`) a prepnutie na `published` má byť viditeľné rozhodnutie vlastníka.

**Migrácie** sú číslované súbory SQL; spúšťa ich Wrangler v príkaze nasadenia pred `deploy`. Smú len pridávať, takže predchádzajúca verzia Workera vždy funguje. Správa pri štarte porovná poslednú migráciu s očakávanou, nezhoda = 503. Pred migráciou nad skutočnými dátami sa stiahne záloha a skúsi obnova.

**Kto smie migrovať.** Predvolený token Workers Builds nemá D1 v zozname práv. Možnosti:

| Spôsob | Riziko | Rozhodnutie |
|---|---|---|
| **Vlastný token** pre `prometeum-sprava` a `prometeum-kluce`: úprava skriptov a D1, pri správe aj routes; bez R2 a KV | kto ho má, vymení kód ktoréhokoľvek Workera – to však platí o **každom** tokene buildu, aj predvolenom | **áno** |
| Worker migruje sám po dotyku kľúča | pred prvou migráciou niet kľúčov ani relácie | nie |
| Vlastník vkladá SQL do konzoly D1 | ručné chyby, žiadna stopa | len núdzovo |

**Token buildu = práva vlastníka platformy.** Podpis manifestu pred ním nechráni: s tokenom netreba falšovať manifest, stačí nasadiť kód, ktorý podpis neoverí. Tokeny preto ležia len v nastaveniach buildu a pri podozrení sa menia **všetky**, nielen dva vlastné.

**2. Dokumenty, verzie a súbeh.** Všetko, čo sa tlačí (stránky, články, údaje webu, téma, rubriky), je `dokument` s nemennými verziami. Obsah je JSON, ktorý pri každom zápise **aj čítaní** prejde funkciami jadra; najviac 1 MiB na verziu.
- **Dve karty alebo dvaja ľudia naraz:** uloženie posiela `verzia_riadku`, z ktorej sa vychádzalo. Jedna dávka pridá verziu aj posunie riadok s tou istou podmienkou. Nezhoda = nezapíše sa nič a správa ukáže obe verzie (409).
- **Kôš namiesto mazania.** Zverejnený dokument treba najprv stiahnuť. Trvalé zmazanie len ručne a s dotykom.
- **Zmazanie jednej staršej verzie** (osobný údaj v histórii): nesmie byť aktuálna ani zverejnená; zmažú sa jej riadky v `snimka` (také zverejnenie dostane `bez_navratu`), potom verzia, a do `stiahnute` sa zapíše natrvalo.
- **Obrázky:** prehliadač ich pred odoslaním zmenší a prekóduje, originál ostáva v počítači. Server overí podpis súboru, rozmery, ≤ 1 MiB a odmietne súbor s EXIF či XMP. Bucket `prometeum-subory` je súkromný (EÚ).

**3. Čo sa neukladá (GDPR).** Údaje návštevníkov, IP adresy, typ prehliadača, heslá, tokeny v čistom tvare, pôvodné mená súborov, metadáta fotiek. Meno autora diela je nepovinné. **Fotky žiakov na Prometeum nepatria** (časopis je na webe školy, [ADR-0023](0023-casopis-na-webe.md)) – obrázok s osobami okrem verejne známych databáza neprijme. Audit nesie len id a po 2 rokoch sa maže. Natrvalo zmazaný údaj ostáva ešte v Time Travel (do 30 dní) a v stiahnutých zálohách, kým sa neprepíšu.

**4. Čítač R2 – podmienka prvého ostrého zápisu.** Worker `prometeum-citac`: vlastný balík (R3), vlastné nasadenie, žiadna adresa ani iná funkcia, jediná väzba R2 a **jediná metóda `get(kluc)`** pre kľúče tvaru `<slug>/manifest.json` (neskôr aj `manifest.podpisany`) a `<slug>/o/<sha256>.<typ>`; ostatné odmietne bez čítania. Verejná časť väzbu R2 stratí a dostane len službu `CITAC`. Kód, ktorý počúva celý internet, tak nedrží nič, čím sa dá zapisovať – hranicu robí platforma, nie kontrola zdrojového kódu. Akákoľvek výnimka z volania = chyba R2 (záloha, 503 podľa ADR-0016). Kľúč S3 „Object Read only“ odmietame: trvalé tajomstvo vo verejnom Workeri.

**5. Podpísaný manifest – príde s `prometeum-kluce`, pred prvým zápisom správy.** Chráni pred **chybou správy** (zapisuje, ale podpísať nevie) a pred cudzím zápisom do Cache API. Nechráni pred tokenom buildu ani pred napadnutým PC. Kým do R2 zapisuje len vlastník (ADR-0023), netreba ho.
- **Súbor `<slug>/manifest.podpisany`:** prvý riadok `prometeum-manifest-2 <id kľúča> <číslo> <podpis P-384> <podpis ML-DSA-65>`, za ním presný text manifestu. **Podpisuje sa správa** `prometeum-manifest-2 <id kľúča> <číslo>\n<slug>\n<text>` (dva podpisy naraz podľa ADR-0024, číslo `^[1-9][0-9]{0,8}$`). Schéma manifestu sa nemení.
- **Dotyk potvrdzuje celú túto správu,** teda aj číslo. `prometeum-kluce` ju zostaví sám z plného textu, overí, že `portal` v manifeste sa rovná slugu, a **číslo určí on: posledné + 1**. Tú istú správu (rovnaký `sprava_hash`) smie po páde podpísať znova bez zmeny čísla. Podpis bude iný, platí tiež. Správa uložený podpis nikdy neprepisuje: ak ho v `zverejnenie` má, použije ten. Totožnosť zverejnenia určuje hash textu a číslo, nie podpis ani hash celého súboru.
- **Verejná časť podpis overí skôr, než text prečíta ako JSON,** aj pri kópii z cache. Neznámy kľúč, zlý podpis či cudzí slug = ako chýbajúci manifest. Cena 0,8 – 1,6 ms CPU podľa veľkosti (merané v Node.js, ADR-0024).
- **Kľúče:** súkromný je len tajomstvom `prometeum-kluce` (PKCS#8, vyrobí ho nástroj na PC vlastníka), verejné sú v repozitári, najviac dve dvojice. `prometeum-kluce` odmietne podpisovať kľúčom, ktorý v tomto zozname nie je. **Výmena len pri podozrení,** v tomto poradí: PR s novým verejným kľúčom → nasadiť verejnú časť aj `prometeum-kluce` → vymeniť tajomstvo → zverejniť portály → PR odoberie starý.
- **Prechod bez výpadku:** podpísaný súbor má iné meno, zapíše sa vedľa `manifest.json` a až potom PR prepne verejnú časť. Obdobie, keď platí oboje, nevznikne.

**Vrátenie starého podpísaného manifestu** je platný podpis so starým obsahom a dotyk nežiada. Verejná časť odmietne číslo nižšie, než už videla (najlepšia snaha), a nižšie než **spodná hranica** v repozitári; tú zvýši PR z postupu „Stiahnuť obsah hneď“. Objekty starých manifestov sa mažú. **Zmazanie obsahu** podpis nezastaví: beží kópia ≤ 24 h a správa chýbajúce objekty aj ten istý podpísaný manifest doplní z D1 a `prometeum-subory`.

**6. Zverejnenie: pripraviť → pozrieť → dotknúť sa → zapísať.**
1. **Pripraviť.** Snímka = čo je zverejnené dnes + vybrané verzie; rozpracované zmeny sa nezverejnia. Nič zo zoznamu `stiahnute` neprejde, ani podľa hashu súboru. Ak posledná `snimka` nesedí s posledným zverejnením v platforme (databáza portálu bola obnovená), **zverejnenie sa zastaví**, kým vlastník rozdiel nepozrie. Index v databáze dovolí na portál jediné rozbehnuté.
2. **Vytlačiť.** `tlacPortal()` s bránou; chyba = nezapíše sa nič. Potom sa uložia chýbajúce objekty; kým na ne manifest neukazuje, nikto ich neuvidí.
3. **Pozrieť** presne tie objekty, ktoré pôjdu von, a zoznam zmenených stránok.
4. **Dotknúť sa.** Príprava bez dotyku po 10 minútach zanikne.
5. **Zapísať.** Jediný `put` manifestu s `onlyIf` na ETag zapamätaný pri príprave; pri prvom len ak neexistuje **(O13)**. Nesplnená podmienka = nič sa nezmení, pripraviť znova.
6. **Dokončiť** stav v D1. Po páde medzi 5 a 6 má pravdu R2; správa stav opraví podľa hashu.

**Návrat len o jedno zverejnenie:** ten istý text manifestu s novým číslom a podpisom, bez tlače. Staršie sa rieši staršou verziou dokumentu. **Stiahnuť obsah:** zápis do `stiahnute`, tlač bez neho, zápis a hneď zmazanie objektov. **Upratovanie:** objekty staršie než 7 dní mimo posledných dvoch manifestov, najviac 1 000 naraz.

**Strop tlače:** izolát má 128 MB, preto jedno zverejnenie ≤ 16 MiB HTML (≈ 400 stránok) a `cpu_ms` 30 000. Obrázky do pamäte nejdú: overia sa pri nahratí a do R2 sa kopírujú prúdom. Vyžaduje malú zmenu `tlacPortal()`; čísla zmeria Laboratórium.

**7. Audit** sa len pridáva. Dve databázy nemajú spoločnú transakciu, preto dva riadky: zámer pred akciou, výsledok po nej. Zámer bez výsledku správa ukáže ako nedokončený.

**8. Zálohy a obnova.**
- **Chyba človeka:** kôš a staršia verzia dokumentu. Až potom Time Travel: celá databáza na zvolenú minútu do 30 dní, na mieste a bez náhľadu. Tlačidlo v dashboarde nie je doložené **(O14)**, preto naň nestaviame; ukáže to skúška v PR 5, inak podľa návodu s Wranglerom. Pred obnovou sa stiahne záloha a zapíše záložka na návrat. Po obnove platformy sa zrušia relácie.
- **`prometeum-kluce` sa nikdy neobnovuje** – vrátili by sa odobraté kľúče aj nižšie čísla. Pri jeho strate: nová databáza, `KOD_OBNOVY` a PR, ktorý zvýši spodnú hranicu; od nej začne počítať.
- **Strata účtu či dlhý výpadok:** správa **po každom zverejnení ponúkne** „Stiahnuť zálohu“ – jeden súbor TAR na portál: tabuľky, obrázky, zoznam `stiahnute`, posledný manifest a kontrolný súčet. Bez relácií, výziev, kódov a podpisového kľúča. Ukladá sa na šifrovaný disk, nikdy do repozitára.
- **Skúška obnovy štvrťročne a pred každou migráciou:** nástroj – stránka bez siete v prehliadači – overí každý dokument jadrom, portál vytlačí a porovná hash s manifestom v zálohe. Ostrá obnova ide len do prázdnej databázy.
- **Podozrenie na prienik:** zablokovať `sprava.`, v ten istý deň uložiť záznamy Accessu (zmiznú po 24 hodinách), skontrolovať, čo ostalo zmenené (Workery, tokeny, pravidlá, kľúče), potom vymeniť všetky tokeny buildov a prístupy. Postupy: [sprava.md](../prevadzka/sprava.md).

**9. Plán PR,** všetky R3 (CI + Strážca + koordinátor). PR 1, 2 a prepnutie sú prvé zverejnenie knižnice ([ADR-0023](0023-casopis-na-webe.md)); správa pokračuje číslom 4 (číslo 3 malo patriť PDF, odpadlo).

| PR | Obsah | Testy navyše | Nesmie sa zlúčiť bez |
|---|---|---|---|
| **1. Čítač** | `packages/citac`, zoznamy v `scripts/retazec.mjs`; `CLAUDE.md` kap. 3 „každý `wrangler.jsonc`“ | len `get`; cudzí tvar kľúča, `..`, `_platforma/` = 0 čítaní; väzba R2 nikde inde než v čítači a (do PR 2) vo verejnej časti (T34) | – |
| **2. Verejná časť cez čítač** | služba `CITAC` namiesto R2, nálezy V-1 a V-2; `manifest.json` ostáva | T20 – T22 cez čítač; výnimka čítača; prvý návštevník odíde | nasadený PR 1 |
| **Prepnutie** | ADR-0023 | stránky platformy existujú | ADR-0023 |
| **4. Kostra správy** | Worker, Access, JWT, hlavičky, `vykonaj()`, WAF a `zona.md` aj s testom; bez databázy, každý dostane 403 | **T24**, T17; každá akcia bez každej z podmienok; CSP náhľadu | O2; Access nastavený **pred** DNS |
| **4a. Kľúče** | `prometeum-kluce` a jeho D1, WebAuthn, kód obnovy, podpis; správa ho ešte nevolá | vektory W3C; UV = 0, BE = 1, opakovaná výzva, iná akcia, nižšie počítadlo, druhé použitie kódu; iné číslo, slug či kľúč v podpise; každý z dvoch podpisov zlý zvlášť, podpisy vymenené, iná dĺžka, polovica z inej dvojice, výnimka z Web Crypto; pád po podpise pred uložením; `OR REPLACE` | **vlastná identita Clauda a 1 povinné schválenie (ADR-0009)**; O8, O10, O11, O19, **O20, O21**; vlastný token; po nasadení vypnuté automatické buildy |
| **4b. Vlastník** | väzba `KLUCE`, D1 platformy, prvý riadok s kódom, relácia, CSRF, audit | **T25, T26**; druhý „prvý“ vlastník; relácia po odobratí kľúča | nasadený PR 4a |
| **5. Obsah portálu** | D1 portálu, dokumenty, verzie, kôš, obrázky, jednoduché formuláre | cudzí portál (IDOR), dve karty naraz, EXIF, fotka s osobami, zmazanie jednej verzie | skúšobná obnova databázy (O14) |
| **6a. Zverejnenie a zálohy** | bod 6 do `manifest.podpisany` (zatiaľ ho nikto nečíta), návrat, stiahnutie, TAR | dve tlače naraz, pád medzi krokmi (aj po uložení podpisu pred zápisom do R2), stiahnutý obsah po obnove databázy, R2 zmazané → doplnenie, pamäť a CPU | O12, O13; úspešná skúška obnovy |
| **6b. Prepnutie na podpis** | verejná časť číta len `manifest.podpisany` | každý z dvoch podpisov zlý zvlášť, polovica z inej dvojice, výnimka z Web Crypto, cudzí kľúč a slug, nižšie číslo, zmenený bajt, podvrh v cache | podpísaný manifest každého živého portálu už v R2 |

Kroky vlastníka: [sprava.md](../prevadzka/sprava.md).

## Alternatívy
Odmietnuté:
- **Jedna databáza so stĺpcom `portal`** – jeden zabudnutý `WHERE` ukáže cudzí obsah.
- **Prepísanie riadka namiesto verzií; zámok pri úprave** – strata histórie; zabudnutý zámok.
- **Stiahnutie zapísané len v databáze portálu** – po jej obnove by sa fotka vrátila na web.
- **Podpis v metadátach R2 alebo vo vlastnom objekte** – stratí sa pri stiahnutí, resp. nezapíše sa naraz. **HMAC** – kto overuje, vedel by podpisovať.
- **Platnosť podpisu na 30 dní** – cez prázdniny by zhasla portály. **Zámok objektov v R2** – bránil by okamžitému stiahnutiu.
- **Len Time Travel; záloha do iného bucketu** – oboje zmizne s účtom.

## Dôsledky
+ Zapisovať vie správa, podpísať len človek s kľúčom; chyba jedného Workera nestačí na podvrhnutý obsah.
+ Zverejní sa presne to, čo bolo v náhľade. Stiahnutý obsah sa nevráti ani po obnove databázy.
− Podpis ani dotyk nechránia pred tokenom buildu, pred zlúčením cudzieho kódu a pred napadnutým PC (ADR-0021).
− Každé zverejnenie potrebuje dotyk. **„Dnes“ (ADR-0019) počíta s nočnou tlačou bez človeka – to si odporuje.** Pred PR 6a treba samostatný ADR; podpis bez dotyku nesmie dovoliť nové HTML.
− Čítač pridá medzikrok; oneskorenie zmeria Laboratórium.
− Odkazy medzi stránkami v náhľade zatiaľ nepovedú, otvárajú sa zo zoznamu.

## Na neskôr
Roly a skupiny s druhým človekom; blokový editor; prerieďovanie starých konceptov; tlač po častiach nad 16 MiB.

## Overené v dokumentácii (22. 12. 2026)
[Jurisdikcia D1](https://developers.cloudflare.com/d1/configuration/data-location/) · [limity D1](https://developers.cloudflare.com/d1/platform/limits/) (2 MB na riadok, 100 parametrov na dopyt, 1 000 dopytov na spustenie – snímky sa vkladajú po 25 riadkoch) · [migrácie](https://developers.cloudflare.com/d1/wrangler-commands/) · [token buildu](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/) · [Ed25519](https://developers.cloudflare.com/workers/runtime-apis/web-crypto/) · [podmienený zápis a mazanie v R2](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/) · [Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)

## OVERIŤ – ostáva otvorené (pokračuje z ADR-0021)
- **O10** (pred PR 4a, skúškou) Najmenší zoznam práv vlastného tokenu; migrácia so spúšťačmi; väzba bez `database_id`.
- **O11** (pred PR 4a a PR 5) `batch()` ako jedna transakcia, `DELETE … RETURNING`, tabuľky `STRICT`, zapnuté cudzie kľúče. Schéma je vyskúšaná v SQLite, nie v D1.
- **O12** (pred PR 6a, Laboratórium) Cena podpisu a jeho overenia vo workerd.
- **O13** (pred PR 6a, na prázdnom buckete) Podmienka „objekt neexistuje“ (`If-None-Match: *`; inak `head` a index „jedno naraz“), správanie pri nesprávnom `sha256`, počet volaní R2 na požiadavku.
- **O14** (PR 5, v dashboarde) Obnova Time Travel tlačidlom.

## Otázka pre vlastníka
2. **Kam s druhou kópiou zálohy?** Odporúčam po každom zverejnení do PC a raz za štvrťrok, pri skúške obnovy, na zašifrovaný USB disk mimo domu. Ak bude kópia len v PC, jeho porucha v deň výpadku znamená stratu obsahu.
