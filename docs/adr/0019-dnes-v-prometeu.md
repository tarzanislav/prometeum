# ADR-0019: Dnes v Prometeu – kalendárny obsah
*English: Shared calendar data live in their own D1 outside the repository; pure core functions pick each day's items, the admin prints gate-checked day variants 14 days ahead (manifest v2) and the public Worker picks today's by its own Bratislava clock.*
- Stav: navrhnuté, čiastočne nahrádza ADR-0016 (body 1, 2, 5 – 7), dopĺňa ADR-0014 a ADR-0015 · Dátum: 2026-12-09 · Schválil: vlastník (zlúčením PR)

## Kontext
Vlastník (záväzné): „Dnes v Prometeu“ sú **spoločné dáta platformy**, portál si vyberie, čo zobrazí (knižnica prvá). **Výročia** v deň výročia, 3 – 5 denne, prednosť slovenským osobnostiam, dôraz na literatúru a umenie, okrúhle zvýrazniť; **meniny** podľa slovenského kalendára, v jazykových verziách aj český, maďarský, poľský; **pranostiky** aspoň 3 denne (inak najbližšia minulá + aktuálna + budúca, potom mesačné), aj iných národov s prekladom; **príslovie dňa** a ďalšie zo Zátureckého, **jazyková rada dňa**, **anekdota týždňa**. Z prevzatých textov len fakty; pod obrázkom zdroj, autor a licencia; nikdy fotografie žiakov; dáta nikdy do repozitára. Archív knižnice (fáza 0) má prevzaté texty a chybné dátumy (zámeny, starý štýl, neistý deň). Trieda R3.

## Rozhodnutie
**1. Model** (logický; schéma D1 v repozitári, dáta nie). *Dátum udalosti* `{ rok, mesiac?, den?, presnost: den | mesiac | rok | desatrocie | storocie, kalendar: gregoriansky | juliansky, neisty?, alternativa? }` – bez roku 0 (−1 = 1 pred Kr.), deň platný vo svojom kalendári (29. 2. len v priestupnom roku). **Deň výročia** sa uloží podľa pravidla jadra (redaktor ho smie zmeniť): juliánsky dátum po 4. 10. 1582 sa prevedie na gregoriánsky („starý štýl“ v poznámke), starší ostáva; neistý sa ukáže v zapísaný deň s poznámkou. Do výberu dňa ide len presnosť `den`.

*Väzba opakovaného dňa:* `den` (s kalendárom), `svaty` (podľa tradície národa), `pohyblivy` (`velka-noc` či `advent` ± 70 dní), `nty-den` (2. nedeľa v máji), `mesiac`, `obdobie` (od – do, aj cez Nový rok), `rocne-obdobie`; pranostika má 1 – 4 väzby.

| Entita | Hlavné polia |
|---|---|
| `osoba`, `udalost` | mená, povolania (QID), kategórie, `slovensko` (slovenská, súvis, žiadna), `vaha` 1 – 3, popis, obrázok; druh (narodenie, úmrtie, dielo, historická), dátum, deň výročia |
| `pamatny-den`, `meniny`, `meno`, `svaty` | krajina; kalendár (sk, cs, hu, pl), mená v poradí, platnosť; pôvod mena (vlastný, nikdy „povaha“) |
| `pranostika`, `prislovie`, `rada`, `anekdota` | originál a jazyk (`JAZYKY_TEXTOV`), preklady, väzby či sezóna, paralely; tvary a vysvetlenie; vlastné prerozprávanie |
| `obrazok`, `dielo` | raster s rozmermi, `alt`, autor, licencia s verziou a základom, zbierka a id súboru; prameň, autori, prekladateľ a roky ich úmrtia |
| `rozpis` | deň či ISO týždeň → záznam rotácie, pripnutie |

Každý záznam: trvalé `id`, QID, zdroje (dielo a strana, adresa, článok archívu – len v D1), stav `navrh → overene → publikovane` (+ `vyradene` s dôvodom, import ho nevráti). Každý **text** má jazyk, stav, pôvod (`vlastny`, `preklad`, `volne-dielo`, `ludova`) a metódu (`clovek`, `ai+clovek`).

**2. Kde dáta žijú a kto ich mení.** Zdroj pravdy je samostatná D1 **`prometeum-dnes`** (EÚ) len pre správu (M1-6), nie D1 s registrom a oprávneniami; verejný Worker ju nevidí. **„Redaktor Dnes“** je rola platformy: prideľuje ju len vlastník osobe prihlásenej cez Access, nikdy servisnému tokenu. Import cez token vytvorí len `navrh`; `overene`, `publikovane`, `vyradene` a pripnutie nastaví len interaktívne prihlásený redaktor (overí server). **Audit** (kto, čo, kedy, stav pred a po, SHA-256 importu) sa len pridáva do D1 platformy – Time Travel `prometeum-dnes` ho nemení. Portál len vyberá zdroje, výber overí server pri tlači. Zálohy (Time Travel, export) mimo repozitára.

**3. Doručenie – varianty dňa dopredu (A).** Stránka so sekciou `dnes` či `pas-dnes` sa tlačí v **základnom variante** (bez denného obsahu) a vo **variante pre každý deň okna** (dnes + 14 dní) v každom jazyku (`datum` = deň variantu); každý prejde bránou a je objekt podľa hashu. **Manifest v2** = v1 + `dni: { "<YYYY-MM-DD>": { "<cesta>": { hash, typ: "html", velkost } } }`: 256 KiB pre celý text, najviac 1 000 ciest v `subory` a 2 000 položiek v `dni` (počty pred prechodom); deň v okne [D0, D0 + 14], D0 = bratislavský deň času `vytlacene`; cesta je stránka zo `subory` (nie 404 ani `/o/`), položka `html` ≤ 1 MiB, len vlastné kľúče, bez prototypov (knižnica: 2 stránky × 3 jazyky × 15 = 90). Ak sa nezmestia ani 3 dni, tlač prebehne bez `dni` s upozornením. `schema: 2` vyžaduje `dni` (aj prázdne), `schema: 1` ho zakazuje; portál bez denných stránok sa tlačí ako v1.

Verejný Worker po `resolvePath` vezme `dni[dnes][cesta]`, inak základný variant – **nikdy iný deň**. `dnes` počíta jadro z hodín Workera (nie z požiadavky) pre `Europe/Bratislava` bez `Intl` (ako `packages/jadro/src/portal/texty.ts`) pravidlom EÚ: letný čas od poslednej nedele v marci do poslednej nedele v októbri, 01:00 UTC. Variant dňa má `max-age` ≤ 60 s a najviac do polnoci, 304 podľa vybranej položky a **vlastný kľúč Cache API** `https://<hostiteľ>/.prometeum/den/<YYYY-MM-DD><cesta>` (segment s bodkou nie je cesta stránky); základný variant ostáva na kľúči ADR-0016. Záloha je tak vždy ten istý variant (staršia verzia toho istého dňa smie), inak 503. Kľúč R2 vzniká len z položky manifestu.

**Nasadenie v troch krokoch:** (1) Worker prijme v1 aj v2 a `dni` ignoruje; (2) po overení na ostrom webe vlastník v správe povolí tlač v2; (3) Worker vyberá z `dni`. Návrat z (3) do (1) je bezpečný, pod (1) len po pretlači portálov na v1 (postup v `docs/prevadzka/`).

**Chyba pri variante dňa D** (výber, vykreslenie, brána) vyradí len `dni[D]` – deň ostane v základnom variante – a zapíše kód chyby; tlač základných stránok nikdy nezastaví (výnimka z ADR-0016, bod 7). Vyradia sa všetky dni, ktorých varianty chybný objekt používajú, a objekty, ktoré potom nepoužíva nič; výsledný výstup prejde bránou znova celý, chyba mimo variantov dňa = žiadny výstup (ADR-0016). **Núdzové vypnutie:** správa smie zapísať manifest, ktorý z aktuálneho len odoberie položky `dni` (ostane `dni: {}`; nový objekt nevznikne). Manifest vytvorí funkcia `@prometeum/tlac`, overí ho `parseManifest` a zapíše sa s `onlyIf`. Vypnutie spustí vlastník alebo redaktor Dnes (interaktívne) a platí, kým ho nevypne; plánovač ani pretlač dovtedy `dni` nepridajú. **Plánovač správy** (Cron denne) dotlačí nový deň okna a odoberie minulé; pri okne pod 7 dní upozorní vlastníka. **Oprava či vyradenie** záznamu „Dnes“ pretlačí všetky portály, ktoré ho majú v okne, dnešok prvý; platí do ≈ 2 min (manifest 60 s + HTML 60 s). Pohyblivé sviatky a okrúhlosť sa počítajú pre dátum s rokom. T35 sa nemení.

**4. Výber v jadre** (`packages/jadro/src/dnes/`, čistý ECMAScript) pre deň D (rok R) a jazyk: rovnaký vstup = rovnaký výstup bez ohľadu na poradie vstupu, zhody rozhodne `fnv1a(id + D)`.
- **Výročia:** udalosti s dňom výročia D (29. 2. v neprestupnom roku 28. 2.), n = R − rok (pred Kr. o 1 menej), len n ≥ 1 (rok ≥ R sa vynechá a nahlási). Skóre = okrúhlosť ako najvyššia zhoda, nie súčet (n násobok 100 → 8, 50 → 6, 25 → 4, 10 → 3, 5 → 1) + Slovensko (4 / 2 / 0) + váha (0 / 2 / 4) + literatúra či umenie 2; najviac 2 z jednej hlavnej kategórie, kým sú iné; vždy 3 najlepšie, 4. a 5. len so skóre ≥ 6; násobok 10 či 25 je **zvýraznený** („200. výročie narodenia“); pri menej ako 3 doplnok z D ± 3 dni s ich dátumom.
- **Meniny a pamätné dni** podľa kalendára jazyka (sk a en → sk, cs → cs; hu, pl s jazykovými verziami) platného k D – kalendáre sk, cs, hu a pl schválil vlastník 9. 12.; zdroj každého kalendára sa pred importom overí a uloží v `meniny.zdroj`, k tomu medzinárodné dni; deň bez mena → názov sviatku.
- **Pranostiky:** (a) väzby na D (deň, svätý, pohyblivý, n-tý deň), najviac 6; (b) pri menej ako 3 pribudne najbližšia minulá a budúca denná s ich dňom („pred 3 dňami“); (c) potom obdobie, mesiac a ročné obdobie do 3. Prednosť má národ jazyka stránky, ostatné po jednej a len s prekladom; väzby sa riešia pre R − 1 … R + 1.
- **Rotácia** (príslovie a rada dňa, anekdota týždňa; `rozpis`): nový deň dostane najdlhšie nezobrazený záznam (sezónny má prednosť, ak sa 30 dní neukázal); začatý deň či týždeň sa nemení (len vyradený záznam nahradí ďalší), budúce sa pri tlači prepočítajú, pripnutie má prednosť.
- **Veľká noc:** gregoriánsky computus (Meeus/Jones/Butcher, 1583 – 9999); advent = prvá nedeľa od 27. 11.
- **Prázdne:** blok bez dát sa vynechá, prázdna sekcia sa nevykreslí (kotva ostane).

**5. Vstupy a vykreslenie.** Záznam z D1 je nedôveryhodný vstup: každý zápis (import, editor, API, migrácia) aj každé čítanie pre tlač prejde cez `parseDnes()` podľa ADR-0011 a spresnenia ADR-0015 bez výnimky (aj skryté znaky v popiskoch z Wikidata), kódy `DAILY_ISSUE_CODES` (napr. `date.yearZero`, `binding.offsetRange`, `license.notAllowed`); neplatný záznam sa z výberu vynechá a nahlási, tlač nezastaví. Limity: 5 000 záznamov a 8 MiB na import (API obmedzí telo pred `JSON.parse`), meno 200, popis 600, pranostika 300, rada 2 000, anekdota 3 000 znakov; popisy sú vnútorný text ADR-0011. `vyberDna(D, jazyk, …)` prijme len výstup `parseDnes()` (`WeakSet`) a vráti `DenneUdaje { datum: D, jazyk, … }`; `checkContext` prijme `denne` len `null` alebo objekt z `vyberDna()` (`WeakSet`) so zhodným `datum` a `jazyk`, inak `context.invalid`. HTML len cez `HtmlWriter`, odkazy podľa ADR-0011, obrázky len súbory „Dnes“ s rozmermi.

**Sekcie (ADR-0015, bez zmeny `schema`):** `DAILY_SOURCES` + `pamatny-den`, `pranostika-dna`, `prislovie-dna`, `rada-dna`, `anekdota-tyzdna`; `pas-dnes` ostáva 1 – 4 zdroje (pevné číslo, nie dĺžka `DAILY_SOURCES`), prvá položka každého. Nová sekcia **`dnes`**: `zdroje` 1 – 9 v poradí, plné zoznamy, obrázok len pri prvom výročí. **`citat-dna`** (vlastník 9. 12.: áno – citáty pekné, duchaplné a poučné): entita `citat` (text v origináli s `lang`, preklad, autor s QID, dielo, rok, **overený prameň** – vydanie a strana alebo spoľahlivé digitálne vydanie, nie zbierky citátov z internetu), len autori voľných diel (pravidlo bodu 6, vlastný preklad alebo voľný preklad) a ľudová slovesnosť; každý citát vyberá a schvaľuje človek (`overene` aj za obsah a primeranosť veku), rotácia ako príslovie dňa. `otazka-dna` zatiaľ dáta nemá. **`lista.den`** (ADR-0014): dátum a meniny len vo variantoch dňa; v základnom variante a na ostatných stránkach odkaz „Dnes v Prometeu“ na prvú stránku so sekciou `dnes`, ak ju portál má, inak nič.

**6. Licencie a pôvod** (technické posúdenie podľa zákona č. 185/2015 Z. z., nie právny posudok). **Naše licencie (vlastník 9. 12.):** vlastné texty a preklady **CC BY 4.0** (uvedenie „Prometeum“ s odkazom), štruktúrované dáta (dátumy, mená, väzby, výbery) **CC0 1.0**; cudzie obrázky si nechávajú licenciu autora, voľné diela a ľudová slovesnosť ostávajú voľné bez nových obmedzení, archív časopisu Lopejík bez novej licencie. Fakty z Wikidata (CC0) a vlastného overenia; z cudzích databáz len kontrola jednotlivostí – nie podstatná časť ani opakované a systematické preberanie nepodstatných častí. Ľudová slovesnosť nie je predmetom autorského práva, jej moderný zápis, výber či preklad môže byť – pranostiky a príslovia len zo zápisu vo voľnom diele. Texty len vlastné alebo **voľné dielo** (autori aj prekladateľ zomreli najneskôr v roku R − 71; tlač overí z `dielo`). **Anekdota** len z voľného diela, z viacerých nezávislých prameňov ako historický fakt, alebo so súhlasom (prerozprávanie chránenej knihy môže byť spracovaním). Nikdy: texty Wikipédie (CC BY-SA), tlač, „povaha mena“, moderné spracovania s vlastnými podmienkami.

**Obrázky** len raster (nie SVG) zo zbierky na bielom zozname (dnes Wikimedia Commons; ďalšia = zmena ADR) s id súboru: skript ho stiahne len z hostiteľa zbierky a overí SHA-1 podľa jej API, zmenšenie a prevod na PC vlastníka odstránia metadáta (EXIF, XMP), podpis a rozmery overí import aj brána; pred `overene` ho skontroluje človek (historická či verejná osoba alebo dielo, nikdy dieťa či súkromná osoba). Licencia s verziou: CC0, CC BY, CC BY-SA 2.0 – 4.0 (aj porty); **PD** a PDM len so základom platným v SR uloženým pri obrázku (autor zomrel, resp. anonymné dielo bolo zverejnené najneskôr v roku R − 71; úradné dielo), ktorý tlač overí ako pri `dielo` – `PD-US*` ani `PD-ineligible` nie bez overenia; nie NC, ND, len GFDL, „fair use“. **Popis pod obrázkom** „autor · licencia · zdroj“ skladá renderer z polí a nedá sa vypnúť: text uvedenia zo zbierky má prednosť, pri 2.0 – 3.0 aj názov diela, odkaz na licenciu z pevnej tabuľky jadra, nikdy z dát; orezanie = „upravené“ (tá istá licencia). Neúplný záznam obrázka odmietne `parseDnes()` už pri zápise. Úložisko: súkromný bucket R2 (EÚ) len pre správu; tlač obrázok skopíruje ako objekt portálu (`<slug>/o/<hash>`), bežné nahrávanie do „Dnes“ nevedie. Archív školského časopisu v PDF (výnimka) do „Dnes“ nepatrí.

**7. Proces.** (1) **Čistenie** – agent mimo repozitára, bez siete: z archívu len fakty, rozpory na kontrolu, duplicity zlúčené, osobné údaje preč. (2) **Wikidata** – skript na PC vlastníka: SPARQL dávkovo a slušne (popisný User-Agent, postupne, `Retry-After`), presnosť a model kalendára, QID, mená, povolania, obrázok P18; výstup s časom a SHA-256; overený údaj neprepíše (rozdiel = návrh); obnova štvrťročne. (3) **Vlastné texty** – AI píše len z faktov (prevzaté texty nevidí), človek overí vecnosť, jazyk a primeranosť veku. (4) **Preklady a cudzie pranostiky** – prepis zo skenu, preklad AI → človek. (5) **Import** cez správu: nové, zmenené, konflikty, všetko `navrh`. Výroky so stereotypmi sa nezverejnia.

**8. Jazyky, prístupnosť, súkromie.** Výber beží pre každý jazyk zvlášť. Riadok osoby (meno, roky, druh výročia, povolania) skladá renderer zo štruktúry a katalógov; udalosť a voľný text potrebujú publikovaný preklad, inak sa v tom jazyku preskočia – nikdy zmes jazykov (výnimka z náhrady predvoleným jazykom v ADR-0015). Jazyk textu je z uzavretého zoznamu jadra `JAZYKY_TEXTOV` (primárne podznačky BCP 47: sk, cs, en, hu, pl, de, fr, la, uk, ru, rue…; rozšírenie = R3); brána prijme vnútorný `lang` len z neho, koreňový `lang` a `Content-Language` ostávajú jazykom portálu, názvy jazykov sú v katalógoch. Pranostika: originál s `lang` + preklad; jazyková rada na cs a en len s vysvetlením v tom jazyku. `<time datetime>` len po Kr., zvýraznenie aj textom, povinný `alt`, relatívny čas s dátumom; hu a pl bez zmeny modelu. Len historické a verejne známe osoby; **výročia žijúcich áno** (vlastník 9. 12.), dátum narodenia len z verejného zdroja. **Politici** (povolanie či funkcia z Wikidata) **sa automaticky nezobrazia**: žijúci politik ide do výberu len po výslovnom schválení vlastníkom (`schvalenie: vlastnik` pri zázname, inak ostane `navrh`); `parseDnes()` takýto záznam bez schválenia z výberu vynechá. Žiadne údaje žiakov ani návštevníkov, rovnaká stránka pre všetkých.

**9. Testy.** Ako ADR-0011, navyše **vlastnostné testy** s vlastným generátorom a vymyslenými dátami: determinizmus, poradie vstupu, počty, len publikované, n ≥ 1, 29. 2., pred Kr., kalendáre, stabilita rotácie, rok bez prázdneho dňa. Veľká noc 2019 – 2028 (2028: Popolcová streda 1. 3.), krajné 2285-03-22 a 2038-04-25, vždy nedeľa. Pásmo proti tz databáze Node.js po pol hodinách 1996 – 2100. Manifest v2: každý kód chyby, T01b na strope; obrázok dňa D zlyhá v bráne → D ostane bez variantu aj bez obrázka, zvyšok sa zapíše a celý prešiel bránou. Laboratórium (ADR-0020): polnoc a prechody času, chýbajúci deň → základ, iný variant v cache pri výpadku R2 → nikdy 200 s iným dňom, CPU v základe + 10 %.

## Alternatívy
- **(B) Výber vo Workeri** z vytlačeného JSON či vložením fragmentu (HTMLRewriter) – HTML vzniká mimo brány, renderer či parser HTML vo verejnom Workeri (ADR-0002, ADR-0016), CPU pri prvom čítaní dňa.
- **(C) Len denná tlač cez Cron** – prepnutie závisí od behu plánovača a cache, zlyhanie = včerajší deň alebo nič; ostáva ako údržba okna (A).
- **Okno 400 dní** – prekročí limit manifestu; každá zmena stránky (novinka, ponuka, téma) = stovky vykreslení a zápisov.
- **Jeden kľúč cache pre všetky varianty** – záloha by podala iný deň.
- **Dátum v lište každej stránky** – každá stránka × okno × jazyky.
- **Dáta v repozitári, KV či D1 registra** – CLAUDE.md, pravidlo 1; KV bez schémy; iný životný cyklus.
- **Živé dopyty na Wikidata** – súkromie, CSP, limity cudzej služby.
- **Rotácia „index mod N“** – nový záznam posunie všetky dni aj dnešok.

## Dôsledky
+ Worker len vyberá podľa dátumu, každý zobrazený deň prešiel bránou; polnoc aj letný čas sú presné.
+ Výpadok správy do 14 dní je neviditeľný, zlý záznam vyradí len svoj deň, oprava platí do ≈ 2 min; cena: 16 objektov na cestu, ≤ 1 čítanie R2 na DC, cestu a deň.
+ Jedny dáta pre všetky portály, bez novej závislosti, s pôvodom a licenciou každého textu a obrázka.
− Denná stránka sa tlačí 16-krát na jazyk; pribudne manifest v2 a `rozpis`; návrat Workera pod krok 1 len s pretlačou.
− Bez prekladov majú cs a en len riadky osôb.
− Výpadok R2 cez polnoc: bez dnešnej zálohy 503 (nikdy včerajšok).
− Deň podľa Bratislavy pre všetkých; zmena letného času v EÚ = zmena kódu.
− Brána `prometeum.app` denný obsah zatiaľ nemá – jej súbory sú z repozitára (ADR-0013 rátal so statickou tlačou).

## Otvorené otázky
- Otázka dňa (`pas-dnes`) – zdroj a pravidlá.

## Na neskôr
Ostatné nálezy Strážcu – nízke vyriešiť pred kódom príslušnej časti, info zvážiť:
- **N2** – Variant dňa ponesie `<time class="den-variantu">` zhodný s kľúčom v `dni` a brána to overí.
- **N3** – Čas raz na požiadavku, `max-age` aj pre 304 a HEAD, polnoc so skutočným posunom, `datum` základu = bratislavský deň.
- **N5** – Osoby, ktoré nie sú verejne známe (prekladatelia, autori zbierok, účastníci udalostí): ich dátumy narodenia neimportovať; pri nepresnom roku narodenia žijúcej osoby vek nezobrazovať.
- **N6** – `rozpis` jeden pre platformu (druh, jazyk, deň), zmrazené D a D + 1, potvrdenie až po zápise manifestov.
- **N7** – Prísnejšie skryté znaky v dlhých textoch, písma sprava doľava až s `<bdi>`.
- **N8** – Kanál upozornení (ADR v M1-6), upozornenie po dvoch zlyhaniach plánovača, pretlač portálov cez frontu.
- **N10** – Import počíta prijaté bajty, zapíše jednou dávkou `batch()`, limituje počty polí; pamäť zmeria Laboratórium.
- **N11** – `datetime` so štvorciferným rokom a juliánsky dátum prepočítaný na gregoriánsky.
- **I1** – Pásmo v rýchlej sade husto okolo prechodov, celý rozsah týždenne.
- **I2** – Čas 0 vedie k základnému variantu; zalogovať.
- **I3** – Jurisdikcia D1 len pri vytvorení; export s auditom obsahuje osobné údaje.
- **I4** – Náklady potvrdené, T35 bez vplyvu.
- **I5** – `id` generuje server, len ASCII.
- **I6** – AI dostane len štruktúrované fakty bez neviditeľných znakov; SPARQL len s overenými QID; skript zreviduje Strážca.
- **I7** – Obsahová politika pri totalitných zločinoch a nedávnych úmrtiach – rozhodne vlastník.
- **I8** – `alt` vlastný, nie popis z Commons (CC BY-SA).
- **I9** – Pracovné súbory fázy 0 s osobnými údajmi zmazať po fáze 1.
- **I10** – Bez variantu dňa aj zálohy podať pred 503 základný variant.
- **I11** – Laboratórium aj pre podvrh dňa, Worker v kroku 1 s manifestom v2 a variant so zlým dňom.
