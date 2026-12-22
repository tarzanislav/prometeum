# ADR-0023: Časopis na webe
*English: The school magazine is published as a streamed, never-indexed PDF object of up to 10 MiB with an accessible issue page; photos of pupils exist only inside that PDF and never leave the owner's PC except to our private EU bucket; until the admin exists, the owner publishes by hand with an offline, signing tool and two drag-and-drops.*
- Stav: navrhnuté, čiastočne nahrádza [ADR-0016](0016-tlac-do-r2-a-verejne-citanie.md) (body 2, 5 – 7 a 10: typ `pdf`; alternatíva b: ručné nahratie dočasne áno), dopĺňa ADR-0015 (odkaz na súbor) a [ADR-0022](0022-databazy-zverejnenie-zalohy.md) (krátka cesta pred správou) · Dátum: 2026-12-22 · Schválil: vlastník (zlúčením PR)

## Kontext
Vlastník 22. 12. 2026: teraz robíme web a po hardvérových kľúčoch naň dáme aj nový časopis. Správa (ADR-0021, ADR-0022) ešte nie je. **Pevné pravidlá vlastníka:** fotky žiakov smú na web **len vnútri webového PDF** časopisu (súhlasy rodičov), nikdy na stránkach mimo neho; PDF ani fotky nejdú do repozitára, do CI ani ku Claudovi, z PC vlastníka idú rovno na web; mená žiakov nie sú v názvoch súborov, v id ani v repozitári. Webové PDF má mať 2 – 5 MB, dnešný strop objektu je 1 MiB. Trieda R3. **(O15)** = overiť, zoznam pokračuje z ADR-0022.

## Rozhodnutie
**1. Typ `pdf` v manifeste.** Objekt `/o/<sha256>.pdf`, najviac **10 MiB** (dvojnásobok cieľa; väčšie staré číslo treba zmenšiť). Schéma manifestu sa nemení, pribudne typ, aj v tvare kľúča čítača.
- **Nikdy celý v pamäti.** Izolát má 128 MB a obsluhuje viac ľudí naraz, PDF preto ide vždy prúdom. Limit 1,5 s platí po prvý bajt, nie na celé telo – pomalý mobil smie sťahovať dlhšie.
- **Hash počas podávania:** pri čítaní z R2 sa počíta priebežne a posledný kus sa pustí, až keď sedí veľkosť aj SHA-256. Poškodený súbor sa tak nikdy nedoručí celý. Cena ≈ 5 ms CPU na 5 MiB a ≈ 11 ms na 10 MiB (merané v Node.js), `cpu_ms: 50` ostáva; potvrdí Laboratórium.
- **Cache:** Cache API ako pri obrázkoch (kľúč s hostiteľom, 24 h, kontrola dĺžky). Pri prvom čítaní dostane návštevník prúd rovno z R2 a cache sa naplní **druhým, samostatným čítaním**. Rozdvojenie jedného prúdu (`tee`) by pri pomalom klientovi držalo celý súbor v pamäti **(O15)**.
- **`Range` sa ďalej ignoruje** (celé 200, bez `Accept-Ranges`): časť súboru sa nedá overiť hashom a pri 5 MB prináša málo.
- **Prehliadaču `public, max-age=3600`,** nie rok ako obrázkom: po stiahnutí obsahu prestane odkaz do hodiny fungovať aj tomu, kto PDF už otvoril.

**2. Hlavičky PDF.** `Content-Type: application/pdf` z pevnej tabuľky, `nosniff` a celá sada verejnej časti vrátane CSP `default-src 'none'`, CORP a zákazu vloženia do cudzieho rámu.
- **Vyhľadávače: predvolene NIE.** Každé PDF dostane `X-Robots-Tag: noindex, noarchive, noimageindex` – natvrdo v kóde, nie ako voľba. Sú v ňom fotky a mená žiakov; nájsť sa má stránka čísla, nie žiak podľa mena. V `robots.txt` sa PDF nezakazuje: robot by hlavičku nevidel a adresu by mohol zaradiť aj tak **(O17)**.
- **Otvoriť aj stiahnuť.** Na stránke sú dve tlačidlá na tú istú adresu: „Otvoriť“ (prehliadač PDF) a „Stiahnuť“ (atribút `download` s menom typu `lopejik-2026-2027-1.pdf`). `Content-Disposition: inline` bez mena; meno nikdy nevzniká z požiadavky.
- **Bez `sandbox` v CSP:** vstavané prehliadače PDF v ňom zrejme nič nezobrazia **(O16)**. Prehliadač PDF nebeží v práve portálu, ten navyše nemá cookies ani skripty. Ak skúška ukáže, že niektorý prehliadač PDF neotvorí ani s našou bežnou CSP, prejdeme na `attachment` – CSP sa kvôli PDF nezmierni.

**3. Kontrola PDF pred zverejnením** beží na PC vlastníka (bod 5), neskôr aj v správe. Vlastný čítač rozbalí štruktúru súboru a odmietne: šifrovanie, skripty, spúšťanie programov, prílohy, formuláre, vložené médiá, odkazy iné než `https`, `http` a `mailto`, fotky s EXIF (miesto, zariadenie) a všetko, čo nevie prečítať. Ukáže názov, autora a počet strán z údajov súboru, aby tam neostalo meno žiaka. Obsah fotiek neposudzuje – to potvrdí človek dvoma vetami: „V PDF sú len fotky so súhlasom“ a „Mimo PDF nie je na žiadnom obrázku žiak ani učiteľ“. Obrázky mimo PDF majú vo vstupe povinné pole `osoby` (`ziadne` alebo `verejne-znama`), bez neho tlač zlyhá.

**4. Stránky.** Nové typy sekcií netreba.
- **Stránka čísla** (`casopis-2026-2027-1`): úvod s obálkou, **len ak na nej nie sú ľudia**, inak kresba alebo typografický úvod; dve tlačidlá; obsah čísla ako zoznam názvov, bez mien žiakov; krátke zhrnutie; prípadne výtvarné práce bez ľudí a knižné tipy. Indexuje sa.
- **Odkaz na súbor `{ subor: "<id>" }`** – nový druh odkazu popri `{ stranka }`. Tlač ho preloží s právami verejnosti a renderer **sám doplní** „PDF, 4,2 MB“ (v cs a en aj „slovensky“) z manifestu; ručne písaná veľkosť by raz nesedela. Brána pustí `a href` na `pdf` z manifestu a atribút `download` len pri ňom.
- **Prístupnosť:** PDF nie je jediná cesta k obsahu. Každé nové číslo má stránku **„Číslo ako text“** s hlavnými textami bez fotiek, s nadpismi a jazykom. Má `noindex` (nová voľba `indexovat: false` v zozname stránok), lebo texty môžu niesť mená autorov (otázka 3).
- **Archív** na stránke `casopis`: najnovšie číslo vo `zvyraznene`, ostatné v `mriezka` s obálkami alebo emblémom, jedna mriežka na obdobie (≤ 12 čísel, filter podľa zaradenia). Vystačí na desiatky čísel bez zmeny modelu.
- Časopis si nechá vlastné práva, licencia CC BY 4.0 z ADR-0019 sa naň nevzťahuje; stránka to povie.

**5. Krátka cesta: zverejniť ručne ešte pred správou.** ADR-0016 ručné nahrávanie odmietol pre chyby, token na PC a chýbajúci audit. Dočasne ho povoľujeme, lebo token netreba (vlastník sa do dashboardu prihlási hardvérovým kľúčom), chyby chytí podpis a poradie, stopu nahradí denník.

- **Nástroj „Zverejňovač“** je stránka otvorená v Edge z disku, bez inštalácie a bez siete (CSP `connect-src 'none'`). Beží v nej **tá istá `tlacPortal()` a brána** ako neskôr v správe. PowerShell by ich musel napísať druhýkrát. Priečinok sa vyberá raz, žiadny dialóg tlače.
- **Vstup:** priečinok portálu od koordinátora (stránky, téma, texty – bez fotiek a PDF) a PDF, ktoré pridá vlastník.
- **Výstup** leží mimo priečinkov pripojených ku Claudovi: `1-objekty/kniznica/o/<hash>.<typ>`, `2-manifest/kniznica/manifest.podpisany` a `kontrola.txt` (počet a veľkosti, bez obsahu).
- **Podpis áno, hneď od prvého zápisu.** Podľa nezávislej kontroly nie je jeho podmienkou, no odklad by bol drahší: kostra správy je druhý Worker v zóne, od nej je podpis povinný a prechod živého portálu z nepodpísaného manifestu by znamenal výpadok alebo obdobie, keď platí oboje. Navyše predvolený token Workers Builds vie do R2 zapisovať. Kľúč vyrobí nástroj, leží v súbore zašifrovanom heslom (PBKDF2, AES-GCM z Web Crypto) na PC – teda nie tam, kde sa zapisuje. V repozitári je len verejná časť. Strata = nový pár a PR.
- **Pred prvým nahratím musí byť hotové:** hardvérové kľúče na účte Cloudflare, nasadený čítač a verejná časť s podpisom (PR 1 a 2 ADR-0022, vrátane nálezu V-1), typ `pdf`, nástroj po revízii Strážcu.

**Čo sa môže pokaziť v dashboarde**

| Chyba | Následok | Ochrana |
|---|---|---|
| manifest skôr než objekty | stránky ukazujú na chýbajúce súbory, 503 | dva očíslované priečinky; druhý až po kontrole počtu |
| časť objektov sa nenahrá | 503 len na tých adresách | počet podľa `kontrola.txt`; nahrať znova je bezpečné, meno je hash |
| priečinok o úroveň vedľa | nič sa nezmení, čítač iný tvar kľúča nepozná | zmazať, nahrať správne |
| starý alebo upravený manifest | nižšie číslo či zlý podpis → ostáva posledný dobrý (≤ 24 h) | číslo si nástroj pamätá a pred prípravou ukáže |
| omylom iný priečinok s fotkami | leží v súkromnom úložisku, verejne nedostupný | hneď zmazať; nahráva sa len z výstupu nástroja |

Či dashboard zachová priečinky v menách, koľko súborov naraz a akú veľkosť vezme, treba overiť **(O18)**. Ak priečinky nevie, `kniznica/o` sa v ňom založí ručne a súbory sa vložia doň. Nástroj ich rozdelí na dávky podľa zisteného limitu.

**Overenie pred zverejnením – fáza „len pre mňa“.** Kým je portál `preparing`, Worker úložisko nečíta. Preto: (1) pravidlo WAF zablokuje `kniznica.` všetkým; (2) vlastník v Security Events nájde vlastnú zablokovanú návštevu a pridá do pravidla výnimku pre svoju adresu – tá ostane v dashboarde; (3) zlúči PR s `published`; (4) na PC aj mobile prejde stránky, PDF otvorí aj stiahne; (5) až potom pravidlo zmaže. Ak sa mu adresa zmení, uvidí blok – bezpečná strana.

**Návrat:** celý portál vypne pravidlo WAF za pár sekúnd. Predchádzajúci obsah vráti nástroj: podpíše starý text manifestu s novým číslom a nahrá sa jediný súbor. Odmietne to, ak by sa vrátilo stiahnuté PDF.

**6. Núdzové stiahnutie PDF** (odvolaný súhlas, chybná fotka): blok adresy `/o/<hash>.pdf` pravidlom WAF → nové PDF bez fotky a nové nahratie → zmazať starý objekt v R2 → PR so zvýšením najnižšieho čísla a mena cache → kontrola 404. Doplní sa do postupu „Stiahnuť obsah hneď“. Kto si PDF už stiahol, tomu ho nezmaže nikto; vlastník to musí vedieť **pred** zverejnením.

**7. Porovnanie a odporúčanie**

| | Krátka cesta | Čakať na správu |
|---|---|---|
| PR do zverejnenia | **5 + jedna malá zmena:** PR 1, PR 2, A, B, C, prepnutie | **9 + jedna malá zmena:** PR 1 – 6 (4 je dvojitý), A, B, prepnutie |
| Práca navyše | len C; podpis, výroba kľúča a kontrola PDF sa použijú aj v PR 6 | – |
| Riziko | ruky vlastníka: poradie, počet, správny súbor | menšie, ale až po dokončení veľkého celku |
| Kto to vie urobiť | len vlastník na svojom PC | každý s rolou a kľúčom |

**Odporúčam krátku cestu.** Verejnú časť preverí v ostrej prevádzke skôr, než pribudne správa, a väčšina práce sa nezahodí. Podmienka: ručne sa zverejňuje len zopár čísel a novinky počkajú na správu. Po PR 6 správa prevezme živý manifest s jeho číslom, priečinok portálu sa načíta ako koncepty a kľúč z PC sa z repozitára odoberie.

**8. Poradie PR** (všetky R3)

| PR | Obsah | Testy navyše | Nesmie sa zlúčiť bez |
|---|---|---|---|
| **1, 2** | čítač; verejná časť s podpisom (ADR-0022) | podľa ADR-0022 | podľa ADR-0022 |
| **A. PDF vo verejnej časti** | typ `pdf`, prúd, cache, hlavičky | 10 MiB a o bajt viac; zlý hash = useknuté; pomalý klient a 20 naraz (pamäť); `Range`; `X-Robots-Tag` aj pri 304 a HEAD; T20, T35 | O15, O17; nasadený PR 2 |
| **B. Stránka čísla** | `{ subor }`, `download`, `indexovat`, `osoby`, kontrola PDF, vymyslená ukážka | cudzí, nezverejnený a neznámy súbor; obrázok bez `osoby`; PDF so skriptom, prílohou, EXIF, zašifrované, poškodené | O16 |
| **C. Zverejňovač** | nástroj, podpis, dva priečinky, návrat | ten istý vstup = ten istý výstup ako `tlacPortal()` v CI; zlé heslo; nižšie číslo; stiahnuté PDF | O18; skúška vlastníka s vymyslenými dátami |
| **Prepnutie** | verejný kľúč, `published`, riadok v `zona.md` | – | nahraté objekty aj manifest; zapnutá fáza „len pre mňa“ |

**Kroky vlastníka** (podrobný návod príde s PR C):
1. Dokončiť hardvérové kľúče ([sprava.md](../prevadzka/sprava.md), kap. 1).
2. Po PR 1 pripojiť čítač, po PR 2 pozrieť, že web vyzerá ako predtým.
3. Vyskúšať nástroj na vymyslenom časopise. V úložisku sa ním nič nemení.
4. Vyrobiť podpisový kľúč, heslo uložiť do správcu hesiel, verejnú časť poslať koordinátorovi.
5. Vložiť skutočné PDF, spustiť kontrolu, potvrdiť dve vety o fotkách.
6. V R2 otvoriť `prometeum-tlac`, presunúť obsah `1-objekty`, porovnať počet, potom obsah `2-manifest`.
7. Zapnúť fázu „len pre mňa“, zlúčiť prepnutie, všetko prejsť na PC aj mobile.
8. Zmazať pravidlo a zapísať deň do denníka.

## Alternatívy
Odmietnuté:
- **PDF v repozitári, v `site/` alebo cez CI** – fotky žiakov by ostali v histórii navždy.
- **Verejný bucket alebo `r2.dev`** – bez hlavičiek, `noindex` a možnosti okamžitého stiahnutia.
- **Token R2 a skript, ktorý nahrá sám** – pohodlnejšie, ale na PC by ležal trvalý kľúč k úložisku.
- **Prehliadač PDF v stránke** (pdf.js) – cudzí skript, zmiernenie CSP. **Strany ako obrázky** – fotky žiakov mimo PDF.
- **PDF len po prihlásení** – škola ho aj tak zverejňuje; účty čitateľov nie sú.
- **Krátka cesta bez podpisu** – o niečo menej práce, no prechod za behu (bod 5).

## Dôsledky
+ Časopis je na webe skôr a pritom prejde tou istou bránou ako všetko neskôr.
+ Fotky žiakov sú na jedinom mieste, ktoré vieme vypnúť, a vo vyhľadávači ich nenájde slušný robot.
− `noindex` je prosba. Verejné PDF si môže ktokoľvek stiahnuť, uložiť a poslať ďalej.
− Dočasne stojí zverejnenie na jednom človeku a jednom PC; druhý správca pribudne až so správou.
− Každá oprava v čísle = nové PDF a nové nahratie. Kontrola PDF je ďalší vlastný čítač zložitého formátu; čo nepozná, odmietne.

## OVERIŤ (pokračuje z ADR-0022)
- **O15** (pred PR A) Cache API s telom 10 MiB ako prúdom; vrátenie prúdu cez väzbu služby; koľko pamäte zaberie pri pomalom klientovi.
- **O16** (PR B, skúškou) Otvorenie PDF s našou CSP v Edge, Chrome, Firefoxe a Safari, na Androide aj iPhone.
- **O17** (pred PR A, dokumentácia vyhľadávačov) `X-Robots-Tag` pri PDF a jeho hodnoty.
- **O18** (pred PR C, dokumentácia a skúška na prázdnom buckete) Nahrávanie v dashboarde R2: priečinky v menách kľúčov, najväčší súbor a počet naraz, prepísanie existujúceho, prípona `.podpisany`.

## Otázky pre vlastníka
1. **Zverejniť časopis ručne ešte pred správou?** Odporúčam áno (bod 7).
2. **Dať na web aj staré čísla?** Odporúčam začať len novým. Pri starších treba so školou najprv overiť, či vtedajšie súhlasy platia aj pre web; potom pribúdať od najnovších.
3. **Majú byť v „Čísle ako text“ mená žiakov pri ich prácach?** Odporúčam predvolene nie; meno len tam, kde s ním autor a rodič súhlasia aj na stránke, vždy bez triedy.
