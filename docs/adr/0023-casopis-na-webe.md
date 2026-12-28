# ADR-0023: Prvé zverejnenie knižnice a časopis na webe
*English: The library portal goes online before the admin exists: the coordinator prints the pages, the owner uploads them to our private EU bucket by hand. The school magazine PDF stays on the school's own website; our issue page only describes it and links to it, so no photos or names of pupils are ever published here.*
- Stav: navrhnuté, čiastočne nahrádza [ADR-0016](0016-tlac-do-r2-a-verejne-citanie.md) (alternatíva b: ručné nahratie dočasne áno) · Dátum: 2026-12-22 · Schválil: vlastník (zlúčením PR)

## Kontext
Vlastník chce dať po hardvérových kľúčoch na web nový časopis; správa (ADR-0021, ADR-0022) ešte nie je. V PDF časopisu sú fotky žiakov. Súhlasy rodičov dostala škola, Prometeum prevádzkuje vlastník ako súkromná osoba. **Rozhodnutia vlastníka z 22. 12. 2026:** (1) prvý portál zverejníme ručne ešte pred správou; (2) **PDF časopisu bude na webe školy, na Prometeu len odkaz**; (3) zatiaľ len nové číslo; (4) mená žiakov pri textoch zatiaľ nie. Pôvodný návrh rátal s vlastným podávaním PDF; bod 2 ho nahradil. Trieda R3.

## Rozhodnutie
**1. Žiadne fotky ani mená žiakov na Prometeu.** PDF má na starosti škola: jej web, jej súhlasy, jej postup pri odvolaní súhlasu. Prometeum PDF nepodáva, neukladá ani nesťahuje. Typ `pdf` v manifeste preto nevzniká. Do databázy správy sa obrázok s osobami okrem verejne známych nedá uložiť (ADR-0022).

**2. Stránka čísla.** Úvod bez fotky (typografický alebo kresba), krátke zhrnutie, **obsah čísla** ako zoznam názvov bez mien žiakov a tlačidlo „Otvoriť časopis (PDF, 7,6 MB, web školy)“. Je to bežný odkaz `https` podľa ADR-0011; veľkosť a cieľ patria do textu odkazu, aby čitateľ vedel, že odchádza inam. Adresa PDF nesmie obsahovať meno žiaka. Archív: stránka `casopis` s najnovším číslom, ďalšie pribudnú do mriežky.

**3. Prístupnosť.** PDF na webe školy nemusí byť plne prístupné. Zhrnutie a obsah čísla sú preto na našej stránke vždy. Textová podoba vybraných článkov môže prísť neskôr, bez mien žiakov.

**4. Ručné zverejnenie.** Do R2 zapisuje len vlastník, prihlásený hardvérovým kľúčom. Stránky vytlačí koordinátor hotovým ovládačom `packages/tlac/scripts/tlac.ts` s tou istou bránou ako vždy; nič citlivé v nich nie je. Podpis manifestu teraz netreba: chráni pred chybou správy, ktorá ešte nie je (ADR-0022, bod 5).
- **Poradie nahrávania:** najprv objekty, skontrolovať počet, `manifest.json` posledný. Opačne by stránky ukazovali na chýbajúce súbory (503). Objekty sa dajú nahrať znova bez rizika, ich meno je hash.
- **Kam:** len `kniznica/o/<hash>` a `kniznica/manifest.json` v buckete `prometeum-tlac`. Koordinátor odovzdá objekty a manifest v dvoch oddelených priečinkoch a pred prepnutím skontroluje snímku úložiska – omyl by inak vyšiel najavo až naživo.
- **Návrat:** nahrať predchádzajúci `manifest.json`; koordinátor si každý odkladá. Pri prvom zverejnení predchádzajúci nie je: návrat = PR späť na `preparing`. Núdzové stiahnutie: postup „Stiahnuť obsah hneď“.

**5. Poradie**

| Krok | Obsah | Podmienka |
|---|---|---|
| **PR 1. Čítač** | ADR-0022, bod 4 | – |
| **PR 2. Verejná časť cez čítač** | služba namiesto R2; `manifest.json` ostáva | nasadený PR 1 |
| **Stránky platformy** | prístupnosť, ochrana údajov, nahlásenie chyby – vedú na ne povinné odkazy päty | údaje o prevádzkovateľovi od vlastníka |
| **Prepnutie** | `published` a riadok v `zona.md` | nasadený PR 2 a stránky platformy; potom objekty a manifest v R2; vlastník otvoril odkaz na PDF |

Objekty sa do R2 nahrávajú až po PR 2 (ADR-0016, bod 8). Meno a kontakt prevádzkovateľa sú zákonom žiadaný verejný údaj, výnimka z `CLAUDE.md` 2.1; rozsah určí vlastník.

## Alternatívy
Odmietnuté:
- **Podávať PDF z Prometea** (prvá verzia návrhu) – súhlasy rodičov má škola, nie prevádzkovateľ tohto webu; navyše overovanie 10 MB súborov, hlavičky proti indexovaniu a vlastný postup sťahovania fotiek.
- **PDF v repozitári alebo vložené do našej stránky** – história navždy; cudzí obsah v našom ráme.
- **Čakať na správu** – o šesť PR neskôr bez úžitku pre čitateľa.
- **Vlastný nástroj na zverejňovanie na PC** – ovládač už je a nahradí ho správa.

## Dôsledky
+ Na Prometeu nie je nič, čo by sa kvôli súhlasom muselo sťahovať; o PDF rozhoduje škola.
+ Dva malé PR, stránky platformy a prepnutie; všetko potrebuje aj neskoršia správa.
− Keď škola PDF presunie alebo zmaže, odkaz prestane fungovať. Skontrolovať pri každom novom čísle.
− Zverejnenie zatiaľ stojí na jednom človeku a jednom PC; stopou je denník v `zona.md`.

## OVERIŤ (pokračuje z ADR-0022)
- **O18** (pred prepnutím, skúškou) Nahrávanie v dashboarde R2: priečinky v menách, najväčší počet súborov naraz, prepísanie existujúceho.
