# ADR-0019: Dnes v Prometeu – kalendárny obsah
*English: Shared calendar data live in their own D1 outside the repository; pure core functions pick each day's items, the admin prints gate-checked day variants 14 days ahead (manifest v2) and the public Worker picks today's by its own Bratislava clock.*
- Stav: navrhnuté, dopĺňa ADR-0014, ADR-0015 a ADR-0016 · Dátum: 2026-12-09 · Schválil: vlastník (zlúčením PR)

## Kontext
Vlastník (záväzné): „Dnes v Prometeu“ sú **spoločné dáta platformy**, portál si vyberie, čo zobrazí (knižnica prvá). **Výročia** v deň výročia, 3 – 5 denne, prednosť slovenským osobnostiam, dôraz na literatúru a umenie, okrúhle zvýrazniť; **meniny** podľa slovenského kalendára, v jazykových verziách aj český, maďarský, poľský; **pranostiky** aspoň 3 denne (inak najbližšia minulá + aktuálna + budúca, potom mesačné), aj iných národov s prekladom; **príslovie dňa** a ďalšie zo Zátureckého, **jazyková rada dňa**, **anekdota týždňa**. Z prevzatých textov len fakty; pod obrázkom zdroj, autor a licencia; nikdy fotografie žiakov; dáta nikdy do repozitára. Archív knižnice (fáza 0): texty takmer všetky prevzaté, dátumy s chybami (zámeny, starý štýl, neistý deň). Trieda R3.

## Rozhodnutie
**1. Model** (logický; schéma D1 v repozitári, dáta nie). *Dátum udalosti* `{ rok, mesiac?, den?, presnost: den | mesiac | rok | desatrocie | storocie, kalendar: gregoriansky | juliansky, neisty?, alternativa? }` – bez roku 0 (−1 = 1 pred Kr.), deň platný vo svojom kalendári (29. 2. len v priestupnom roku). **Deň výročia** sa uloží podľa pravidla jadra (redaktor ho smie zmeniť): juliánsky dátum po 4. 10. 1582 sa prevedie na gregoriánsky („starý štýl“ v poznámke), starší ostáva; neistý sa ukáže v zapísaný deň s poznámkou. Do výberu dňa ide len presnosť `den`.

*Väzba opakovaného dňa:* `den` (s kalendárom), `svaty` (podľa tradície národa), `pohyblivy` (`velka-noc` či `advent` ± 70 dní), `nty-den` (2. nedeľa v máji), `mesiac`, `obdobie` (od – do, aj cez Nový rok), `rocne-obdobie`; pranostika má 1 – 4 väzby.

| Entita | Hlavné polia |
|---|---|
| `osoba`, `udalost` | mená, povolania (QID), kategórie, `slovensko` (slovenská, súvis, žiadna), `vaha` 1 – 3, popis, obrázok; druh (narodenie, úmrtie, dielo, historická), dátum, deň výročia |
| `pamatny-den`, `meniny`, `meno`, `svaty` | krajina; kalendár (sk, cs, hu, pl), mená v poradí, platnosť; pôvod mena (vlastný, nikdy „povaha“) |
| `pranostika`, `prislovie`, `rada`, `anekdota` | originál a jazyk (ISO 639-1), preklady, väzby či sezóna, paralely; tvary a vysvetlenie; vlastné prerozprávanie |
| `obrazok`, `dielo` | raster s rozmermi, `alt`, autor, licencia, zdroj; prameň, autori, prekladateľ a roky ich úmrtia |
| `rozpis` | deň či ISO týždeň → záznam rotácie, pripnutie |

Každý záznam: trvalé `id`, QID, zdroje (dielo a strana, adresa, článok archívu – len v D1), stav `navrh → overene → publikovane` (+ `vyradene` s dôvodom, import ho nevráti). Každý **text** má jazyk, stav, pôvod (`vlastny`, `preklad`, `volne-dielo`, `ludova`) a metódu (`clovek`, `ai+clovek`); `overene` nastaví len človek s rolou redaktora, zmeny idú do auditu.

**2. Kde dáta žijú.** Zdroj pravdy je samostatná D1 **`prometeum-dnes`** (EÚ) viazaná len na správu (M1-6), nie D1 s registrom a oprávneniami (hromadné importy, iné zálohy). Mení ju len rola „redaktor Dnes“, portál si len vyberá zdroje (overuje server); verejný Worker ju nevidí. Zálohy (Time Travel, export) mimo repozitára.

**3. Doručenie – varianty dňa dopredu (A).** Stránka so sekciou `dnes` či `pas-dnes` sa tlačí v **základnom variante** (bez denného obsahu, ako v M1-5) a vo **variante pre každý deň okna** (dnes + 14 dní) v každom jazyku (`datum` = deň variantu); každý prejde bránou a je objekt podľa hashu. **Manifest v2** = v1 + `dni: { "<YYYY-MM-DD>": { "<cesta>": { hash, typ: "html", velkost } } }` – len stránky zo `subory`, dátumy z okna tlače, v limitoch 1 000 ciest a 256 KiB (knižnica: 2 stránky × 3 jazyky × 15 = 90; pri limite kratšie okno, aspoň 3 dni). Worker, ktorý prijme v1 aj v2, sa nasadí pred prvou tlačou v2.

Verejný Worker po `resolvePath` vezme `dni[dnes][cesta]`, inak základný variant – **nikdy iný deň**. `dnes` počíta jadro z hodín Workera (nie z požiadavky) pre `Europe/Bratislava` bez `Intl` (nezávisle od ICU, ako `texty.ts`) pravidlom EÚ: letný čas od poslednej nedele v marci do poslednej nedele v októbri, 01:00 UTC. Kľúč R2 vzniká len z položky manifestu. Variant dňa: `max-age` najviac do polnoci, 304 podľa vybranej položky, záloha z Cache API (ADR-0016, bod 6) len z toho istého dňa (interná hlavička), inak 503.

**Plánovač správy** (Cron denne, na čase v UTC nezáleží) dotlačí nový deň okna a odoberie minulé; pri okne pod 7 dní upozorní vlastníka. **Oprava** spustí pretlač okna (zmeny sa zlúčia, nezmenený variant má rovnaký hash) a platí do ≈ 2 min (manifest 60 s + HTML 60 s) v ten istý deň. Pohyblivé sviatky a okrúhlosť sa počítajú pre dátum s rokom. T35 sa nemení.

| | (A) varianty dopredu | (B) výber vo Workeri | (C) len denná tlač |
|---|---|---|---|
| bezpečnosť | každý deň prešiel bránou, Worker len vyberá | Worker skladá HTML z dát mimo brány | ako (A) |
| polnoc, letný čas | presne podľa hodín Workera | presne | podľa behu plánovača a cache |
| výpadok správy | 14 dní neviditeľný, potom bez denného obsahu | podľa rozsahu JSON | zlý deň alebo nič |
| cena | 16 objektov na cestu, 1 čítanie R2 na DC a cestu za deň, CPU + µs | CPU na vykreslenie | najnižšia |

**4. Výber v jadre** (`jadro/src/dnes/`, čistý ECMAScript) pre deň D (rok R) a jazyk: rovnaký vstup = rovnaký výstup bez ohľadu na poradie, zhody rozhodne `fnv1a(id + D)`.
- **Výročia:** udalosti s dňom výročia D (29. 2. v neprestupnom roku 28. 2.), n = R − rok (pred Kr. o 1 menej): skóre = okrúhlosť (n násobok 100 → 8, 50 → 6, 25 → 4, 10 → 3, 5 → 1) + Slovensko (4 / 2 / 0) + váha (0 / 2 / 4) + literatúra či umenie 2; najviac 2 z jednej hlavnej kategórie, kým sú iné; vždy 3 najlepšie, 4. a 5. len so skóre ≥ 6; násobok 10 či 25 je **zvýraznený** („200. výročie narodenia“); pri menej ako 3 doplnok z D ± 3 dni s ich dátumom.
- **Meniny a pamätné dni** podľa kalendára jazyka (sk a en → sk, cs → cs; hu, pl neskôr) platného k D, k tomu medzinárodné dni; deň bez mena → názov sviatku.
- **Pranostiky:** (a) väzby na D (deň, svätý, pohyblivý, n-tý deň), najviac 6; (b) pri menej ako 3 pribudne najbližšia minulá a budúca denná s ich dňom („pred 3 dňami“); (c) potom obdobie, mesiac a ročné obdobie do 3. Prednosť má národ jazyka stránky, ostatné po jednej a len s prekladom; väzby sa riešia pre R − 1 … R + 1.
- **Rotácia** (príslovie a rada dňa, anekdota týždňa; `rozpis`): nový deň dostane najdlhšie nezobrazený záznam (sezónny má prednosť, ak sa 30 dní neukázal); začatý deň či týždeň sa nemení (len vyradený záznam nahradí ďalší), budúce sa pri tlači prepočítajú, pripnutie má prednosť.
- **Veľká noc:** gregoriánsky computus (Meeus/Jones/Butcher, 1583 – 9999); advent = prvá nedeľa od 27. 11.
- **Prázdne:** blok bez dát sa vynechá, prázdna sekcia sa nevykreslí (kotva ostane).

**5. Vstupy a vykreslenie.** Import (JSON zo skriptu) overí `parseDnes()` podľa ADR-0011 a spresnenia ADR-0015 bez výnimky (aj skryté znaky v popiskoch z Wikidata) s kódmi `DAILY_ISSUE_CODES` (napr. `date.yearZero`, `binding.offsetRange`, `license.notAllowed`). Limity: 5 000 záznamov a 8 MiB na import (API obmedzí telo pred `JSON.parse`), meno 200, popis 600, pranostika 300, rada 2 000, anekdota 3 000 znakov. Popisy sú vnútorný text ADR-0011. Renderer prijme len `DenneUdaje` z `vyberDna()` (`WeakSet`), kontext ich overí namiesto `denne: null`; HTML len cez `HtmlWriter`, odkazy podľa ADR-0011, obrázky len súbory „Dnes“ s rozmermi.

**Sekcie (ADR-0015, bez zmeny `schema`):** `DAILY_SOURCES` + `pamatny-den`, `pranostika-dna`, `prislovie-dna`, `rada-dna`, `anekdota-tyzdna`; `pas-dnes` ostáva (1 – 4 zdroje, prvá položka). Nová sekcia **`dnes`**: `zdroje` 1 – 9 v poradí, plné zoznamy, obrázok len pri prvom výročí. `otazka-dna` a `citat-dna` zatiaľ dáta nemajú. **`lista.den`** (ADR-0014): dátum a meniny len na stránkach s variantmi dňa, inde odkaz „Dnes v Prometeu“ na prvú stránku so sekciou `dnes`.

**6. Licencie a pôvod.** Fakty z Wikidata (CC0) a vlastného overenia; cudzie databázy len na kontrolu jednotlivostí (podstatnú časť chráni právo zhotoviteľa databázy). Texty len vlastné, ľudové alebo **voľné dielo** – autori aj prekladateľ zomreli najneskôr v roku R − 71 (tlač overí z `dielo`). Nikdy: texty Wikipédie (CC BY-SA), tlač, „povaha mena“, chránené knihy doslovne, moderné spracovania s vlastnými podmienkami. **Obrázky** len raster (nie SVG) s licenciou z `LICENCIE_OBRAZKOV` – PD, PDM, CC0, CC BY, CC BY-SA – s autorom (pri PD aj „neznámy“) a zdrojom, len zmenšené; nie NC, ND, len GFDL, „fair use“, neznáma licencia, súkromné osoby. **Popis pod obrázkom** „autor · licencia · zdroj“ s odkazmi skladá renderer z polí a nedá sa vypnúť; neúplný záznam = bez obrázka. Obrázky „Dnes“ prichádzajú len s importom z otvorených zbierok, nie bežným nahrávaním – fotografia žiaka sa sem nedostane; archív školského časopisu v PDF (výnimka) do „Dnes“ nepatrí.

**7. Proces.** (1) **Čistenie** – agent mimo repozitára, bez siete: z archívu len fakty, rozpory na kontrolu, duplicity zlúčené, osobné údaje preč. (2) **Wikidata** – skript na PC vlastníka: SPARQL dávkovo a slušne (popisný User-Agent, postupne, `Retry-After`), presnosť a model kalendára, QID, mená, povolania, P18 s licenciou a autorom z Commons; výstup s časom a SHA-256; overený údaj neprepíše (rozdiel = návrh); obnova štvrťročne. (3) **Vlastné texty** – AI píše len z faktov (prevzaté texty nevidí), človek overí vecnosť, jazyk a primeranosť veku. (4) **Preklady a cudzie pranostiky** – prepis zo skenu, preklad AI → človek. (5) **Import** cez správu: nové, zmenené, konflikty, všetko `navrh`. Výroky so stereotypmi sa nezverejnia.

**8. Jazyky, prístupnosť, súkromie.** Výber beží pre každý jazyk zvlášť. Riadok osoby (meno, roky, druh výročia, povolania) skladá renderer zo štruktúry a katalógov; udalosť a voľný text potrebujú publikovaný preklad, inak sa v tom jazyku preskočia – nikdy zmes jazykov. Pranostika: originál s `lang` + preklad; jazyková rada na cs a en len s vysvetlením v tom jazyku. `<time datetime>` len po Kr., zvýraznenie aj textom, povinný `alt`, relatívny čas s dátumom; hu a pl bez zmeny modelu. Len historické a verejné osoby, žiadne údaje žiakov ani návštevníkov, rovnaká stránka pre všetkých.

**9. Testy.** Ako ADR-0011, navyše **vlastnostné testy** s vlastným generátorom a vymyslenými dátami: determinizmus, poradie vstupu, počty, len publikované, 29. 2., pred Kr., kalendáre, stabilita rotácie, rok bez prázdneho dňa. Veľká noc 2019 – 2028 (2028: Popolcová streda 1. 3.), krajné 2285-03-22 a 2038-04-25, vždy nedeľa. Pásmo proti tz databáze Node.js po pol hodinách 1996 – 2100. Laboratórium (ADR-0020): polnoc, prechody času, chýbajúci deň, R2 cez polnoc → 503, CPU v základe + 10 %.

## Alternatívy
- **(B) a (C)** – tabuľka v bode 3; (B) aj vkladaním fragmentu cez HTMLRewriter: HTML mimo brány, renderer či parser vo verejnom Workeri (ADR-0002, ADR-0016). (C) ostáva ako údržba okna.
- **Okno 400 dní** – prekročí limit manifestu; každá zmena stránky (novinka, ponuka, téma) = stovky vykreslení a zápisov.
- **Dátum v lište každej stránky** – každá stránka × okno × jazyky.
- **Dáta v repozitári, KV či D1 registra** – CLAUDE.md, pravidlo 1; KV bez schémy; iný životný cyklus.
- **Živé dopyty na Wikidata** – súkromie, CSP, limity cudzej služby.
- **Rotácia „index mod N“** – nový záznam posunie všetky dni aj dnešok.

## Dôsledky
+ Worker len vyberá podľa dátumu, každý zobrazený deň prešiel bránou; polnoc aj letný čas sú presné.
+ Výpadok správy do 14 dní je neviditeľný, potom zmizne len denný obsah; oprava do ≈ 2 min.
+ Jedny dáta pre všetky portály, bez novej závislosti, s pôvodom a licenciou každého textu a obrázka.
− Denná stránka sa tlačí 16-krát na jazyk; pribudne manifest v2 a `rozpis`.
− Bez prekladov majú cs a en len riadky osôb.
− Výpadok R2 cez polnoc = 503 na denných stránkach (nikdy včerajšok).
− Deň sa mení podľa Bratislavy pre všetkých; zmena letného času v EÚ = zmena kódu.
− Brána `prometeum.app` denný obsah zatiaľ nemá – jej súbory sú z repozitára (ADR-0013 rátal so statickou tlačou).

## Otvorené otázky
- Výročia narodenia žijúcich osobností? Návrh: len okrúhle a verejne známe; dovtedy sa osoba bez dátumu úmrtia mladšia ako 120 rokov nezobrazí.
- Licencia našich textov a prekladov (CC BY-SA 4.0, CC BY 4.0, CC0) – určí aj, či dáta dostane režim B (ADR-0007).
- Záväzné kalendáre menín sk, cs, hu, pl a ich zdroje.
- Otázka dňa a citát dňa (`pas-dnes`) – zdroj a pravidlá.
