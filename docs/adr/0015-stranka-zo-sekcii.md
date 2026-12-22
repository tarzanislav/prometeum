# ADR-0015: Stránka zo sekcií a údaje webu
*English: A page is a validated list of typed layout sections from a registry (v1: 12 types), with one shared structure and localized texts, theme-only styling, page-checked anchors and the strict "parse, don't trust" rules of ADR-0011; site data for header and footer is validated the same way.*
- Stav: navrhnuté · Dátum: 2026-12-04 · Schválil: vlastník (zlúčením PR)

## Kontext
Šablóna webu = **téma** (farby, písma, zaoblenia, varianty hlavičky a päty – ADR-0014, `@prometeum/dizajn`) + **rozloženia sekcií** (tento ADR). Vlastník schválil web knižnice: téma Lýceum, stránky Domov, Novinky, Maturanti a Časopis (katalóg C3). Stránky budú skladať správcovia v editore, preto je stránka nedôveryhodný vstup rovnako ako bloky (ADR-0011, R3). Tento ADR určuje len model a overenie v `@prometeum/jadro` (`src/stranky/`); vykresľovanie a tlač do R2 rozhodne krok 3.

## Rozhodnutie
**API.** `parsePage(vstup, kontext)` vráti `{ ok: true, page }` alebo `{ ok: false, issues }`, `parseWeb(vstup, kontext)` `{ ok: true, web }` alebo chyby. Kontext = jazyky portálu, predvolený jazyk a pri stránke počet kategórií témy (0 – 8) – stačí `Portal` z registra a téma. Kontext sa overí tiež (obrana do hĺbky, len vlastné polia a prvky); chybný = jediná chyba `context.invalid`. Stránka `{ schema: 1, sekcie }`, web `{ schema: 1, … }`; iná verzia `schema` sa podľa v1 neoverí.

**Pravidlá ADR-0011 platia bez výnimky a kód sa znovu používa, nekopíruje:** JSON Pointer, stabilné kódy, neznáme polia (aj `__proto__` a symboly) sa odmietnu, zdedené ignorujú, každé pole sa prečíta raz, NFC a zakázané znaky, výstup je nový, hlboko zmrazený a bez prototypu, žiadny čiastočný výsledok, výnimka zo vstupu = `document.unreadable`. Texty (`asText`), vnútorný text (`parseContent`), adresy (`url.ts`) a dokumenty sekcií `text` (`readNestedDocument`; `parseDocument` sa nemení) bežia na jednom spoločnom validátore, takže limity 20 000 uzlov a 500 000 znakov (`LIMITS`) platia priebežne pre celú stránku vrátane dokumentov vo všetkých jazykoch; po 100 chybách sa overovanie zastaví. Prvky polí sa čítajú len ako vlastné (`element()`): diera v poli je chýbajúca hodnota, nie `Object.prototype[i]`. Čísla sa ukladajú kanonicky (−0 ako 0) a exportované zoznamy sú zmrazené. Kódy ADR-0011 sa používajú ďalej (aj `document.*` pre celý vstup), nové sú v `PAGE_ISSUE_CODES` (22, napr. `section.typeUnknown`, `option.invalid`, `link.anchorMissing`).

**Vzhľad určuje téma.** Spoločné polia sekcie: `typ`, `id` (syntax id bloku, jedinečné aj vo vnorených; v HTML `id="s-<id>"`, predpona `b-` ostáva blokom), `nadpis` (h2; h1 má len `uvod`), `nadtitulok`, `perex` (vnútorný text), `odkazHlavicky`, a prepínače `povrch`, `ram` (`ziadny | okraj | horna-ciara | dvojita-ciara`), `sirkaPozadia` (`obsah | cela`), `rozostup` (`maly | normalny | velky`), `pismo` (`rozhranie | kniha | kniha-kurziva`), `skupina` (súvislé sekcie v jednom ráme; rám – `povrch`, `ram`, `sirkaPozadia` – určuje prvá, nesúvislá skupina = chyba). Žiadne CSS, farby, dĺžky, triedy, `style`, SVG ani `target`. Stránka má práve jeden `uvod` (práve jeden h1).

**Typy rozložení v1** (register `SECTIONS`, hlboko zmrazený ako `BLOCKS`):

| Typ | Sloty | Varianty a čísla |
|---|---|---|
| `uvod` | povinný `nadpis`, 1 – 2 `tlacidla`; `delene`: povinný `obrazok`, `obrazokStrana`, `pomer`; `periodikum`: `emblem`, `vydanie`, `podponuka` 1 – 8 | `jednoduchy`, `delene` (`vlavo/vpravo`, `1:1/3:2`), `periodikum` |
| `pas-dnes` | `zdroje` 1 – 4 rôzne: `otazka-dna`, `meniny`, `vyrocie-dna`, `citat-dna` | poradie |
| `mriezka` | práve jedno: `polozky` 1 – 12 alebo `dotaz` (`clanky`, `odporucania`, `cisla-casopisu`, `materialy`, ≤ 12) | `karta`: `ikona-hore`, `ikona-vedla`, `obraz-hore`, `obalka`, `obalka-vedla`, `odkaz-s-ikonou`; `rozvrhnutie`: `rovnomerne`, `novinove`, `prva-velka`; `minSirka` 120 – 400; `maxStlpcov` 1 – 6 |
| `zoznam` | `dotaz` (`clanky`, `oznamy`), `filtre`, `strankovanie` | `riadky-miniatura`, `riadky`, `oznamy` |
| `zvyraznene` | práve jedno: `polozka` alebo `dotaz` (`clanky`, `kniha-mesiaca`, 1); `tlacidlo`; `iniciala` (len `velke`) | `velke`, `panel` |
| `dvojstlpec` | `hlavny`, `bocny` (`<aside>`) – po jednej sekcii z {`zoznam`, `zvyraznene`, `kalendar`, `text`, `mriezka`}, vnorenie najviac 1, bez `skupina` a `sirkaPozadia` | `pomer` `2:1`, `3:2`, `1:1`, `1:2`; `mobilPoradie` |
| `tabulka` | povinný `popis` (caption), `stlpce` 2 – 6 rôzne z `nazov`, `typ`, `predmet`, `rocnik`, `velkost`, `subor`; `vedlajsie` = podmnožina, aspoň jeden stĺpec viditeľný; `dotaz` (`materialy`) | – |
| `kalendar` | `dotaz` (`udalosti`, ≤ 10), `sviatky` | `mesiace` 0 – 3 |
| `cislovany-zoznam` | `polozky` 2 – 8 (rebríček = ručné položky) | `kroky-kruh`, `kroky-karty`, `rebricek` |
| `kontakt` | `hodiny` 1 – 7 × `{ dni, cas }`, `miesto`, `mapa` (obrázok); adresa, telefón a e-mail z údajov webu | `pomer` `1:1`, `5:7` |
| `vyzva` | `motiv`, `text`, `tlacidla` 1 – 2 (len s odkazom) | povrch z témy |
| `text` | `dokument` = dokument ADR-0011 pre každý jazyk | `ram`, `pismo` |

**Položka** (karta, krok, zvýraznená): povinný `nazov`, `popis` (vnútorný text), `stitok`, `podpis`, `odkaz`, `ikona`, `kategoria`, `obrazok`. **Tlačidlo** `{ odkaz, text, druh? }` (`hlavne | vedlajsie`). Neznámy typ alebo variant je chyba, nikdy náhrada predvoleným. Pole, ktoré k variantu či miestu nepatrí, je `section.fieldNotAllowed`.

**Zmluva s témou (ADR-0014; mení sa len dohodou).** Povrchy `stranka`, `plocha`, `tlmeny`, `akcent-plocha`, `akcent`, `tmavy`, `varovanie`, `kat-0` … `kat-7` (`SURFACES`); index kategórie (`kategoria`) a `kat-N` platia len pre N < počet kategórií témy (`category.outOfRange`). Jadro dizajn neimportuje; zhodu zoznamov overí integračný test. **Ikony a motívy** sú len enum vstavanej sady (`ICONS` – 20 mien podľa návrhov, `MOTIFS` – 4); kresby dodá vykresľovanie, používateľ nikdy nedodá SVG, cestu ani adresu.

**Jazyky: jedna štruktúra + lokalizované texty.** Každý text je `{ sk?, cs?, en? }`: povinný predvolený jazyk portálu (`language.defaultMissing`), len jazyky portálu (`language.notInPortal`), výstup v poradí `LANGUAGES`. Chýbajúci preklad nahradí tlač predvoleným jazykom s atribútom `lang`. Sekcia `text` má dokument pre každý jazyk; jeho `language` sa musí zhodovať s kľúčom. Tým sa rieši otvorená otázka ADR-0011 pre stránky: „pravdu“ o štruktúre drží stránka, preklady sú len texty; preklady jedného dokumentu zdieľajú id blokov.

**Odkazy.** Reťazec podľa gramatiky ADR-0011 alebo `{ stranka: <id> }` (syntax id; existenciu stránky overí tlač). Každý odkaz `#…` na stránke – v tlačidlách, vo vnútornom texte aj v dokumentoch – musí mieriť na kotvu tejto stránky: `#s-<id>` sekcie alebo `#b-<id>` nadpisu v sekcii `text` (`link.anchorMissing`). **Kolízia kotiev:** sekcií `text` môže byť viac, ale id nadpisov musia byť jedinečné naprieč nimi (`block.idDuplicate`); predpona v rendereri preto netreba.

**Spresnenie ADR-0011 (Strážca, M1-5)** – platí pre celé jadro, ADR-0011 sa neprepisuje: zakázané sú aj neviditeľné a nepriradené „predvolene ignorované“ znaky, ktoré by uniesli skrytý text (napr. pokyny pre AI, až 12 bitov na znak): U+2061 – U+206F, U+FFF0 – U+FFF8, U+1D173 – U+1D17A, U+1BCA0 – U+1BCA3 a celý rozsah U+E0000 – U+E0FFF (aj tagy a VS17 – 256); výber variantu len ako jeden U+FE0E/U+FE0F hneď po piktograme (`\p{Extended_Pictographic}`) alebo U+FE0F v klávesovej čiapočke (číslica, `#`, `*` + U+FE0F + U+20E3) – nie U+FE00 – U+FE0D (ani po emoji), mongolský ani druhý za sebou. Pri kontrole prázdneho povinného textu sa medzi neviditeľné počítajú aj formátovacie znaky `\p{Cf}`; mäkký rozdeľovník a ZWJ v texte ostávajú povolené. Krátke texty stránky a webu (nadpisy, štítky, `alt`, názvy, adresa) sa overujú ako názov portálu – bez skrytých a formátovacích znakov okrem ZWJ v sekvencii emoji.

**Obrázky** `{ subor, sirka, vyska, alt | decorative: true, popis? }` – pravidlá bloku `image` (id súboru, rozmery 1 – 16 384, `alt` lokalizovaný a neprázdny alebo výslovne dekoratívny).

**Dotazy** `{ zdroj, filter?, poradie?, pocet? }` (`QUERY_SOURCES`; `poradie` `najnovsie | najstarsie | abecedne | najblizsie`; `pocet` 1 – 20, podľa typu menej; `filter` = id) a **denné údaje** (`DAILY_SOURCES`) model len deklaruje; vyhodnotí ich tlač cez callback v kontexte (ako `resolveFile`), spôsob tlače denných údajov určí krok 3.

**Podmienky pre krok 3 (Strážca).** (a) Tlač vyhodnocuje `dotaz` (vrátane `filter`), `{ stranka }` aj súbory (`resolveFile`) **s právami verejnosti** – len publikovaný obsah toho istého portálu, nikdy s právami autora stránky (OWASP A01, IDOR), lebo výsledok ide verejne do R2; id v dátach sú údaje od používateľa. (b) Zameranie klávesnicou na vnorených povrchoch rieši renderer dvojfarebným obrysom (technika WCAG C40); podrobnosti v ADR-0014.

**Údaje webu** (hlavička a päta): `nazov`, `podnadpis`, `popis`, `logo` (emblém **alebo** obrázok s rozmermi a `alt`), `ponuka` 1 – 9 × `{ odkaz, text }`, `kontakt` (`adresa` bez skrytých znakov, `telefon` `+421 2 1234 5678` – číslice v skupinách, 6 – 15 číslic, `email` len `mailto:` podľa ADR-0011; verejné údaje inštitúcie, nie osoby), `pata` 0 – 4 stĺpce × 1 – 8 odkazov. Odkaz `#…` tu cieľ nemá. **Povinné odkazy** (prístupnosť, ochrana údajov, nahlásenie chyby, ©, „Beží na platforme Prometeum“) generuje platforma – v dátach nie sú a nedajú sa vypnúť.

**Limity** (`PAGE_LIMITS`): 40 sekcií, 12 položiek, vnorenie 1, dotaz ≤ 20, krátky text 80 a nadpis 200 znakov, ponuka 9, päta 4 × 8; počty sa kontrolujú pred prechodom poľa.

**Rozšíriteľnosť.** Nový typ či variant = položka v registri, typ v únii `Section` a v `SECTION_TYPES`, **bez zmeny `schema`** (staré stránky ostávajú platné). Neskôr samostatným ADR: `hladanie`, formulár odberu, akcie (`rezervovat`), „najčítanejšie“ z počítania, video a pohyblivé pozadie, kvíz, `fakty`, `galeria`. Nekompatibilná zmena = nová verzia `schema`.

## Dodatok (22. 12. 2026): fakty, galéria, kvíz a nové varianty
*English: Three more section types and new variants, without a schema change; a gallery may link a larger image of the output.*

Schválený plán z 9. 12., bod 3 (katalóg C3, časť C4). `schema` ostáva 1, staré stránky platia bez zmeny, kódy chýb nepribudli. Nahrádza zmienku o kvíze, `fakty` a `galeria` v časti Rozšíriteľnosť. Do stĺpca `dvojstlpec` nové typy zatiaľ nesmú.

| Typ, variant | Polia | Pravidlá |
|---|---|---|
| `fakty`: `cisla`, `casova-os` | `polozky` 1 – 12 (os 2 – 12) × `{ hodnota, nazov, popis? }` | `hodnota` je text do 24 znakov („1 200 +“, „4. st. pred n. l.“); os je `<ol>` v poradí autora a názvy udalostí sú nadpisy |
| `galeria` | `polozky` 1 – 12 × `{ obrazok, autor?, vacsi? }` | `obrazok` podľa pravidiel obrázka (`alt` alebo `decorative`, `popis`); `vacsi` = id väčšieho súboru, nie pri `decorative` (odkaz pomenúva `alt`); obrázok sa neoreže |
| `kviz` | `otazky` 1 – 10 × `{ otazka, moznosti 2 – 6, spravna, vysvetlenie? }` | `spravna` je index od 0; možnosti sa v žiadnom jazyku neopakujú; odpoveď v `<details>`, bez JS a bodov – v zdroji stránky je viditeľná, nie je to test |
| `uvod/na-pozadi` | povinný `obrazok` | `povrch` je povrch panela s textom (predvolene `plocha`), `sirkaPozadia` šírka obrázka; bez `ram` a `skupina` |
| `uvod/typograficky` | – | bez obrázka |
| `mriezka`: `rozvrhnutie: mozaika` | – | pevné dlaždice bez dier pre 1 – 12 kariet, poradie ako v HTML; bez `minSirka` a `maxStlpcov`, nie s obálkami |
| `mriezka`: `medzery` | `normalne`, `ciary` | čiary medzi bunkami; hrúbku a farbu určí téma |
| `tabulka`: `variant` | `materialy` (predvolený aj bez poľa), `rozvrh` | `rozvrh`: `hlavicky` 1 – 7, `riadky` 1 – 12 × `{ nazov, cas?, bunky }`; buniek presne toľko ako stĺpcov, voľno je výslovné `null`; bunka `{ nazov, poznamka?, kategoria? }` |

- **Čitateľnosť na obrázku** zaručuje nepriehľadný panel s povrchom témy, nie prekrytie: kontrast od obrázka nezávisí. Video a prekrytie v modeli nie sú.
- **Význam bez farby:** správnu odpoveď nesú slová, písmeno a značka; voľno v rozvrhu je aj slovom. Kontrast textov nových sekcií sa počíta z CSS pre každý povrch a tému (≥ 4,5 : 1, vysoký kontrast 7 : 1).
- **Rozvrh** ostáva na mobile tabuľkou (`scope` v stĺpcoch aj riadkoch): posúva sa, hlavičky riadkov ostanú na mieste. Mená vyučujúcich doň nepatria (osobné údaje).
- **Autor obrázka v galérii je nepovinný – rozhodnuté (vlastník, 22. 12. 2026).** Systém nikdy nenúti zverejniť meno žiaka; chýbajúci autor nie je chyba.
- **Možnosti kvízu** sa porovnávajú tak, ako sa v každom jazyku portálu zobrazia: aj s náhradou predvoleným jazykom a po zlúčení bielych znakov.
- **Kategória v rozvrhu** je len ozdoba; názov hodiny je vždy textom, legenda netreba.
- **Dlhé slová a čísla:** veľkosť písma typografického úvodu a hodnôt `fakty/cisla` má strop podľa šírky kontajnera a stupeň podľa dĺžky textu; čo sa nezmestí, zalomí sa. Pri texte 200 % na 390 px (obsah užší než 15 rem) sa zmenšia vnútorné okraje a riadky sa zalomia; platí pre všetky sekcie, pri texte 100 % sa staršie stránky nezmenili.
- **Papier:** nič sa neprekrýva ani neposúva, karty sa nedelia; zatvorené odpovede kvízu sa nevytlačia (pracovný list). **Mení aj staršie sekcie:** hlavné tlačidlo má na papieri obrys a tmavý text (biely text bez pozadia nebolo vidno) a obal tabuľky sa neposúva.
- **Úplnosť (audit S8):** typy aj varianty majú vykreslenie v tabuľkách `satisfies Record<…>`; položka modelu bez vykreslenia neprejde kontrolou typov.
- **Spresnenie ADR-0016, bod 7 (R3):** `a href` smie viesť aj **presne na obrázok výstupu** (`/o/<hash>.<typ>` z manifestu; bez dotazu a kotvy, nikdy CSS ani cudzí objekt). `vacsi` prekladá `resolveFile` s právami verejnosti; nezverejnený súbor = žiadny výstup. Nová značka ani atribút v `HTML_ALLOWLIST` nepribudli.
- **Oprava ADR-0014:** tokeny témy, ktoré berú farbu povrchu (napr. `--tema-nadtitulok-farba`), sa zapisujú na každý `[data-povrch]`, nielen na `:root`; nadtitulok na tmavom povrchu mal inak farbu odkazu zo stránky (kontrast pod 4,5 : 1).

## Alternatívy
- **Stránka v každom jazyku zvlášť.** Odmietnuté: štruktúra by sa rozišla (iné sekcie, kotvy, dotazy) a každá zmena rozloženia by sa robila trikrát. Vážny dôvod pre ňu sme nenašli; jazykovo odlišný obsah patrí do dokumentov.
- **Neznámy variant nahradiť predvoleným.** Odmietnuté: tichá zmena vzhľadu; ADR-0011 vstup neopravuje, ale odmieta.
- **Pevné zložené typy namiesto `dvojstlpec` a `skupina`.** Odmietnuté: viac typov a kódu; vnorenie o jednu úroveň s povolenou sadou je jednoducho overiteľné.
- **Najviac jedna sekcia `text` alebo predpona kotiev v rendereri.** Odmietnuté: jedinečné id nadpisov naprieč stránkou riešia kolíziu bez zmeny renderera ADR-0011.
- **Vlastné hodnoty od používateľa (farby, CSS, SVG ikony, URL obrázkov).** Odmietnuté: XSS a CSP; vzhľad je v téme, obrázky sú id súborov.
- **Knižnica na schému (zod).** Odmietnuté – ADR-0003.

## Dôsledky
+ Stránka nemôže priniesť HTML, CSS, skript ani cudziu adresu; vykresľovanie dostane overený, zmrazený objekt.
+ Téma sa dá vymeniť bez zmeny stránok; nové typy pribúdajú bez migrácie.
+ Testy: každý kód chyby, štyri stránky a web knižnice, čítanie raz (Proxy), znečistený `Object.prototype`, limity a vlastnostné testy.
− Stránka platná samostatne môže prestať platiť pri zmene témy (menej kategórií) alebo jazykov portálu – editor musí upozorniť a tlač stránky znova overiť.
− Dokument platný samostatne môže na stránke zlyhať (`#…` bez cieľa, rovnaké id nadpisu v inej sekcii `text`).
− Štruktúra je pre všetky jazyky rovnaká: sekcia len pre jeden jazyk sa nedá vyjadriť.

## Otvorené otázky
- Krok 3: tlač dotazov a denných údajov, overenie existencie `{ stranka }`, `resolveFile` (podmienky vyššie) a kresby ikon a motívov.
- Prísnejšie grafické pravidlá variantov (napr. `ikona-hore` bez ikony)?
- Preklad kódov chýb do textov editora – spolu s editorom.
- Rady U+200B, U+200C, U+2060, U+FEFF, U+00AD, U+034F, U+17B4–17B5, U+180E, U+FFF9–FFFB a výplne Hangul v dlhom texte (skrytý kanál) – samostatná úloha.
- Budúci pomocník AI: pred odovzdaním textu modelu odstrániť `\p{Default_Ignorable_Code_Point}` a `\p{Cf}` okrem ZWJ v emoji.
