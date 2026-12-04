# ADR-0014: Téma šablóny ako dáta
*English: A template theme is data – enum choices and numbers in ranges only, validated like ADR-0011; `@prometeum/dizajn` derives the full set of 20 ADR-0012 colour tokens for every surface and category in all four themes, checks contrast and gamut, and lowers chroma towards grey instead of failing.*
- Stav: navrhnuté · Dátum: 2026-12-04 · Schválil: vlastník (zlúčením PR)

## Kontext
Návrhy šablón (katalóg C3) majú vložené štýly, farby ako text a cudzie písma. Portál si šablónu vyberie a generátor z nej vytvorí CSS (ADR-0012, CSP) – téma je nedôveryhodný vstup, ktorý končí v CSS (R3). Farby Lýcea sú svetlá téma ADR-0012; chýbajú povrchy (tmavá päta, akcentový pás) a farby rubrík. Dizajnér našiel zameranie na akcentovom páse presne 3,00 : 1.

## Rozhodnutie
**Vzhľad určuje téma, nie sekcia.** Prevzaté sekcie majú v stránke len prepínače `ram` a `pismo` (model stránky).

**Téma = voľby z enumov a čísla v rozsahoch.** Nikdy CSS, farby ako text, dĺžky s jednotkami, SVG, URL ani názvy písiem – jednotky dopĺňa generátor. Povinné sú len `schema: 1` a `id` (`[a-z][a-z0-9-]{1,31}`); ostatné polia majú predvolenú hodnotu, takže sa dá pridať pole alebo hodnota enumu bez zmeny `schema` (predvolená = doterajší vzhľad). Desatinné čísla najviac s presnosťou zápisu v CSS, px a rem celé; uložia sa kanonicky (bez šumu a −0). Odtieň 0 ≤ x < 360.

| Pole | Hodnoty | Predvolené | Lýceum |
|---|---|---|---|
| `charakter` (len metaúdaj) | vyvazena, obrazova, textova, dynamicka, umelecka | vyvazena | vyvazena |
| `akcent` odtien/sytost/polarita | 0–360 / 0–0,37 / svetly-text, tmavy-text | 42 / 0,17 / svetly-text | rovnako |
| `neutraly` | null alebo {odtien, sytost 0–0,04, odtienTextu, svetlostTextu 10–30} | null (objekt: 60, 0,008, 50, 25) | null |
| `kategorie` odtiene/sytost | 0–8 odtieňov / 0–0,37 | [] / 0,17 | [42, 195, 262, 75, 305, 135] / 0,17 |
| `zaoblenie` ovladac/karta/sekcia/obrazok (px) | 0–16 alebo pilulka / 0–48 | 8/16/16/8 | pilulka/24/28/24 |
| `okraj` hrubka/farba | 1–4 / jemna, kontrastna | 1 / jemna | rovnako |
| `ciara.sekcie` | ziadna, tenka, hruba, dvojita | ziadna | tenka |
| `tien` | ziadny, makky, tvrdy, farebny-spodny | ziadny | makky |
| `pohyb.hover` | ziadny, zdvih | ziadny | zdvih |
| `hustota` / `sirka` (rem) / `ciel.min` (px) | 0,85–1,25 / 60–90 / 44, 48, 56, 60 | 1 / 72 / 44 | 1 / 75 / 44 |
| `ikony.hrubka` | 1,5–3 | 2 | 1,6 |
| `pisma.nadpisy` | rodina kniha/rozhranie, hrubka 400/600/700/800, velkePismena, prestrkanie −0,03–0,05, riadkovanie 1–1,3, mierka kompaktna/normalna/vyrazna | rozhranie, 700, nie, 0, 1,15, normalna | kniha, 600, nie, 0, 1,1, kompaktna |
| `pisma` displej / telo / meta | áno-nie / rodina + mierka 1–1,2 / rozhranie, kod | nie / rozhranie 1 / rozhranie | áno / rovnako |
| `pisma.nadtitulok` | velkePismena, prestrkanie 0–0,25, farba akcent/tlmeny, styl text/cislo-sekcie | nie, 0, tlmeny, text | áno, 0,08, akcent, text |
| `pisma` citat / tlacidla | rodina + kurziva / hrubka 600–700, velkePismena, prestrkanie 0–0,12 | kniha áno / 700 nie 0 | rovnako |
| `obrazky` popis/ram | normalny, kurziva / ziadny, tenky | normalny / ziadny | rovnako |
| `hlavicka` | variant jeden-riadok/dva-riadky; povrch stranka/tlmeny/tmavy; lista null alebo {povrch, den}; aktivna podciarknutie/vyplna/pilulka; jazyky text/kruhy | jeden-riadok, stranka, null, podciarknutie, text | dva-riadky, stranka, {tlmeny, áno}, podciarknutie, text |
| `pata` | variant stlpce; stlpce 1–4; povrch; dekor ziadny/pruh-kategorii/zvisle-ciary; zaoblenieHore | 3, tlmeny, ziadny, nie | 3, tmavy, ziadny, nie |

**Písma:** `kniha` = Literata, `rozhranie` = Atkinson Hyperlegible Next, `kod` = Atkinson Hyperlegible Mono → tokeny `--pismo-*` (`RODINY_PISMA`); súbory písiem v kroku 3. **Denné údaje:** len `hlavicka.lista.den`. **Mimo v1:** video a pohyblivé pozadie, ostrovčeky so skriptom, formuláre, hľadanie – samostatný ADR, pridaním poľa alebo hodnoty.

**Overenie – parse, don't trust.** `parseTemaSablony(unknown)` vráti `{ ok: true, tema }` alebo `{ ok: false, issues }` s chybami `{ path, code }` ako ADR-0011 (JSON Pointer, stabilné kódy `KODY_CHYB_TEMY`, prefix `tema.`). Neznáme polia (aj `__proto__` a symboly) sú chyba, zdedené sa ignorujú, každé pole sa prečíta raz, výnimka = `tema.necitatelna`, po 50 chybách stop, čiastočný výsledok nikdy. Výstup je nový, hlboko zmrazený a bez prototypov; popisy schémy tiež, takže znečistený `Object.prototype` nezapne žiadnu voľbu. Parse overí aj farby.

**Povrchy – zmluva s modelom stránky** (`POVRCHY`, mená sa nemenia bez dohody): `stranka`, `plocha`, `tlmeny`, `akcent-plocha`, `akcent`, `tmavy`, `varovanie`, `kat-0` … `kat-7` (len N < počet kategórií). Povrch je úplná sada 20 tokenov pre podstrom `[data-povrch]`:
- `stranka` = téma; `plocha`, `tlmeny`, `akcent-plocha`, `varovanie` = téma s pozadím z príslušného tokenu;
- `tmavy` = plocha tmavej témy (svetla → tmava, kontrast → kontrast-tmava);
- `akcent` = pás: pozadie je výplň akcentu, všetko popredie vrátane zamerania a stavov má farbu textu na akcente, tlačidlo je obrátené, zvýraznenie a výber sú tón výplne o 12 % svetlosti ďalej od textu. Zameranie tu má ≥ 4,5 : 1;
- `kat-N` = povrch `akcent-plocha` témy s odtieňom kategórie (odkaz = text rubriky, akcent = výplň).

Každý povrch v každej zo 4 tém musí byť v gamute sRGB a splniť všetky dvojice ADR-0012 (text 4,5 : 1, veľký text a UI vrátane zamerania 3 : 1, vysoký kontrast 7 : 1). Polarita `tmavy-text` mení len svetlú tému (akcent L 61, text L 16): tmavé témy majú tmavý text na akcente vždy a vysoký kontrast by opačne 7 : 1 nesplnil. Neutrály: pozadia a okraje dostanú odtieň a sýtosť (v pomere Prometeovho ohňa), texty odtieň textu, svetlé témy svetlosť textu (vysoký kontrast len tmavšiu); ostatné svetlosti sú pevné.

`odvodPovrchy(tema, akcentPortalu?)` vráti `{ temy, upravy }` – tokeny každého povrchu v každej téme. Prijme len tému z `parseTemaSablony` (`WeakMap` ako `WeakSet` renderera). Akcent portálu (ADR-0012, len vlastné polia) má prednosť; neplatný sa odmietne a ostane akcent šablóny (úprava `akcent-portalu-odmietnuty`). `LYCEUM` je vzorová téma ako dáta; prejde bez úprav a jej `stranka` = `TEMY`.

**Pri chybe kontrastu (a) s poistkou (b):** sýtosť akcentu, kategórie alebo neutrálov sa v 10 krokoch znižuje až po sivú (ako `prisposobTemy`), výsledok je vždy platný a každá úprava sa zapíše (`{ tema, ciel, z, na }`), aby ju editor ukázal. Svetlosti a polarita sa nemenia nikdy – to by zmenilo zámer. Ak by nevyhovela ani sivá, téma sa odmietne (`tema.kontrast-nedosiahnutelny`).

**CSS (krok 3):** ten istý generátor ako `vytvorCss` zapíše pre tému a portál samostatný súbor: pravidlá `[data-povrch]` pre 4 témy (OKLCH aj sRGB) a tokeny typografie a tvarov z čísel. Žiadne vložené štýly ani `style`; tokeny ADR-0012 a `tokeny.css` sa nemenia.

## Alternatívy
- **CSS alebo premenné od dizajnéra:** vloženie kódu a neoverený kontrast. Odmietnuté.
- **Povrch len ako farba pozadia:** text, odkazy a zameranie na tmavom či akcentovom povrchu by nemali overený kontrast (prípad 3,00 : 1). Odmietnuté.
- **Tokeny `kat-N-plocha/-text/-plna/-na-plnej` (katalóg):** nahradené povrchom `kat-N` – jedna sada pravidiel a rovnaké odvodenie ako akcent.
- **Vždy odmietnuť pri chybe kontrastu (b):** portál by farby ladil naslepo; (a) sa správa ako `prisposobTemy`.
- **Zaokrúhliť príliš presné čísla:** tichá zmena dát (ADR-0011 odmieta, nečistí).

## Dôsledky
+ Téma nevloží CSS a nezníži prístupnosť; nový vzhľad = dáta, nie kód.
+ Text a zameranie majú overený kontrast na každom povrchu vo všetkých 4 témach.
+ Testy: každý kód chyby, nepriateľský vstup, hranice; každý povrch × téma × dvojica; vlastnostný test s deterministickým generátorom.
− Svetlé plné farby (žltá L 87 s tmavým textom z Bauhausu) v1 nedovolí: výplň kategórie musí mať ako akcent ≥ 3 : 1 voči stránke.
− Na akcentovom páse majú stavy farbu textu pásu; význam nesie text a ikona (WCAG 1.4.1).
− `data-povrch` patrí na obal, nie na zameriteľný prvok (zameranie sa kreslí na rodičovský povrch).
− Odvodenie trvá ≈ 10–25 ms; výsledok sa uchová pri overení, CSS vzniká pri uložení.

## Otvorené otázky
- Polarita pre jednotlivé kategórie (svetlé výplne len dekoratívne)?
- Video, ostrovčeky, formuláre, hľadanie – samostatný ADR.
- Súbory a licencie písiem, `size-adjust`; zmena `PISMA` – krok 3.
- Tlač denných údajov (`lista.den`) – krok 3.
- ~~Neznámy variant po zmene šablóny~~ – rozhodnuté v ADR-0015: chyba, nikdy náhrada predvoleným (editor stránku pri zmene témy znova overí).
- Priradenie rubrík k indexom kategórií – údaj portálu.
