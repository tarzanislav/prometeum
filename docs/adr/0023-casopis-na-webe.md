# ADR-0023: Časopis na webe
*English: The first magazine goes online before the admin exists: the coordinator prints the pages, the owner uploads them and the PDF to our private EU bucket by hand. The PDF is verified in full before a single byte is served, is never indexed, and is the only place where photos of pupils may appear.*
- Stav: navrhnuté, čiastočne nahrádza [ADR-0016](0016-tlac-do-r2-a-verejne-citanie.md) (body 2, 5 – 7 a 10: typ `pdf`; alternatíva b: ručné nahratie dočasne áno), dopĺňa ADR-0015 (odkaz na súbor) · Dátum: 2026-12-22 · Schválil: vlastník (zlúčením PR)

## Kontext
Vlastník chce po hardvérových kľúčoch dať na web nový časopis, správa (ADR-0021, ADR-0022) ešte nie je. **Pevné pravidlá:** fotky žiakov smú na web **len vnútri webového PDF** (súhlasy rodičov); PDF ani fotky nejdú do repozitára, do CI ani ku Claudovi; mená žiakov nie sú v názvoch súborov, v id ani v repozitári. **Rozhodnutia vlastníka z 22. 12. 2026:** (1) časopis zverejníme ručne ešte pred správou; (2) na web ide zatiaľ len nové číslo; (3) mená žiakov pri textoch mimo PDF zatiaľ nie. Webové PDF prvého čísla má 7,6 MB, dnešný strop objektu je 1 MiB. Návrh skrátila revízia Strážcu. Trieda R3.

## Rozhodnutie
**1. Najjednoduchšia bezpečná cesta.** Do R2 zapisuje len vlastník, prihlásený hardvérovým kľúčom. Stránky vytlačí koordinátor hotovým ovládačom `packages/tlac/scripts/tlac.ts` s tou istou bránou ako vždy; nič citlivé v nich nie je. O PDF dostane **len hash a veľkosť** – z nich sa fotka ani meno zistiť nedá. Podpis manifestu teraz netreba: chráni pred chybou správy, ktorá ešte nie je (ADR-0022, bod 5).

**2. Typ `pdf`.** Objekt `/o/<sha256>.pdf`, najviac **10 MiB**. Vo vstupe tlače má záznam id, hash a veľkosť, bajty nie; ovládač vypíše, ktorý súbor má vlastník doplniť. Brána pustí chýbajúci objekt len pri type `pdf`.
- **Najprv overiť, potom podať.** Prvé čítanie prejde prúdom cez SHA-256, nič sa neposiela. Až keď sedí veľkosť aj hash, PDF sa podá druhým čítaním. Zlý súbor = 503 so zrozumiteľnou stránkou a odklad, nie useknuté PDF. Súbor nikdy nie je celý v pamäti. Overený sa uloží do Cache API ako obrázky (24 h, kontrola dĺžky); súbežné overenia sa zlúčia.
- **Limit 10 s na celé overovacie čítanie.** Prvý návštevník v dátovom centre chvíľu počká.
- **CPU je podmienka, nie predpoklad.** Miestne meranie Strážcu: 31 – 36 ms na 5 MiB pri overení, 8 – 9 ms z cache (horný odhad). Prvé číslo je 1,5-krát väčšie a strop je `cpu_ms: 50`, preto sa pred zlúčením PR 3 zmeria 7,6 MB aj 10 MiB; ak treba, strop sa zvýši zmenou ADR-0017.
- **`Range` sa ignoruje** (celé 200): časť súboru sa hashom overiť nedá.
- **`Cache-Control: public, max-age=3600`:** po stiahnutí obsahu odkaz do hodiny prestane fungovať aj tomu, kto PDF už otvoril.

**3. Hlavičky.** `Content-Type: application/pdf` z pevnej tabuľky, `Content-Disposition: inline`, celá sada verejnej časti vrátane CSP a zákazu vloženia do cudzej stránky. **`X-Robots-Tag: noindex, noarchive, noimageindex` natvrdo v kóde** pri každom PDF, aj pri 304 a HEAD: nájsť sa má stránka čísla, nie žiak podľa mena. V `robots.txt` sa PDF nezakazuje, robot by inak hlavičku nevidel. Ak niektorý prehliadač PDF s našou CSP neotvorí **(O16)**, prejde sa na `attachment`; CSP sa nezmierni.

**4. Stránka čísla.** Úvod bez fotky (typografický alebo kresba; obálka len ak na nej nie sú ľudia), zhrnutie, **obsah čísla** ako zoznam názvov bez mien žiakov a dve tlačidlá: „Otvoriť“ a „Stiahnuť“ (atribút `download`, meno typu `lopejik-2026-2027-1.pdf`). Nový odkaz `{ subor: "<id>" }` preloží tlač s právami verejnosti a renderer sám doplní „PDF, 7,6 MB“; brána pustí `download` len pri `pdf`. Fotky na stránke nie sú žiadne. Archív: stránka `casopis` s najnovším číslom, ďalšie pribudnú do mriežky.

**Dlh v prístupnosti.** Kto nevie čítať PDF, má zatiaľ len zhrnutie a obsah. **„Číslo ako text“** – hlavné texty bez fotiek a bez mien žiakov – príde najneskôr ako **druhý PR po zverejnení**.

**5. Kontrola PDF.** Prijímame **len PDF zo Sadzača**: fotky orezáva a prekóduje ešte pred PDF, takže skrytá časť fotky v súbore neostane, a má vlastnú kontrolu. Navyše malý miestny nástroj (alebo tlačidlo v Sadzači) ukáže názov, autora a počet strán, hľadá `Exif`, vypíše hash a veľkosť a uloží kópiu s menom `<hash>.pdf`. Je to **pomôcka, nie záruka**: či majú všetci na fotkách súhlas, vie len človek. Staré čísla z InDesignu až s vlastnou kontrolou – orezaná fotka v nich môže ostať celá.

**6. Poradie**

| Krok | Obsah | Testy navyše | Podmienka |
|---|---|---|---|
| **PR 1. Čítač** | ADR-0022, bod 4 | podľa ADR-0022 | – |
| **PR 2. Verejná časť cez čítač** | služba namiesto R2, V-1, V-2; `manifest.json` ostáva | podľa ADR-0022 | nasadený PR 1 |
| **PR 3. PDF** | body 2 – 4 | zlý hash a veľkosť = 503 a 0 bajtov PDF; 10 MiB a o bajt viac; pomalí klienti (pamäť); čítanie nad 10 s; `noindex` aj pri 304 a HEAD; cudzí a nezverejnený súbor; `Range`; T20, T35 | **zmerané CPU**; O15, O17; nasadený PR 2 |
| **Prepnutie** | `published` a riadok v `zona.md` | – | v R2 sú objekty aj manifest so **skúšobným PDF** |
| **PR po zverejnení** | najneskôr druhý v poradí: „Číslo ako text“ | nadpisy, jazyk, žiadne mená | – |

**Najprv skutočné stránky s vymysleným PDF.** Vlastník si postup nacvičí a všetko prejde na PC aj mobile, vonku pritom nie je nič citlivé. Až potom nahrá skutočné PDF a nový manifest. Kroky: [sprava.md](../prevadzka/sprava.md), kap. 2.

**Poradie nahrávania:** najprv objekty, skontrolovať počet, manifest posledný. Opačne by stránky ukazovali na chýbajúce súbory (503). Objekty sa dajú nahrať znova bez rizika, ich meno je hash. Omylom nahratý iný súbor nie je verejný, kým naň manifest neukazuje, treba ho však hneď zmazať. **Návrat:** nahrať predchádzajúci `manifest.json`; koordinátor si každý odkladá.

**7. Núdzové stiahnutie** (odvolaný súhlas, chybná fotka): pravidlo WAF zablokuje `/o/<hash>.pdf` → nové PDF a nový manifest → zmazať starý objekt → zmena mena cache podľa postupu „Stiahnuť obsah hneď“ → kontrola 404.

## Alternatívy
Odmietnuté:
- **Čakať na správu** – o šesť PR neskôr, bezpečnosť PDF to nezmení.
- **Podpisovať na PC vlastníka** – kľúč navyše, ktorý v tejto fáze nechráni pred nikým a po príchode správy by jej ochranu oslabil.
- **Vlastný nástroj, ktorý tlačí a zverejňuje** – ovládač už je a nahradí ho správa.
- **Hash počas podávania** – zlý súbor sa doručí takmer celý a poctivý návštevník uvidí len zlyhané sťahovanie.
- **Vlastný čítač PDF** – veľa kódu a orezanú časť fotky aj tak nevidí. Vráti sa pred starými číslami.
- **PDF v repozitári, verejný bucket, `pdf.js`, strany ako obrázky** – história navždy, žiadne hlavičky, cudzí skript, fotky mimo PDF.

## Dôsledky
+ Tri malé PR a prepnutie; všetky tri potrebuje aj neskoršia správa.
+ Fotky žiakov sú na jedinom mieste, ktoré vieme vypnúť.
− **Verejné PDF si môže ktokoľvek uložiť a poslať ďalej;** `noindex` je prosba, nie zámok. Stiahnutú kópiu nezmaže nikto.
− Zverejnenie zatiaľ stojí na jednom človeku a jednom PC; stopou je denník v `zona.md`.
− Dlh v prístupnosti do druhého PR po zverejnení.

## OVERIŤ (pokračuje z ADR-0022)
- **O15** (pred PR 3) Cache API s telom 10 MiB ako prúdom; prúd cez väzbu služby v ostrej prevádzke (miestne funguje).
- **O16** (pri skúšobnom PDF) Otvorenie PDF s našou CSP v Edge, Chrome, Firefoxe a Safari, na Androide aj iPhone.
- **O17** (pred PR 3, dokumentácia vyhľadávačov) `X-Robots-Tag` pri PDF.
- **O18** (pred prepnutím, skúškou) Nahrávanie v dashboarde R2: priečinky v menách, najväčší súbor a počet naraz, prepísanie existujúceho.
