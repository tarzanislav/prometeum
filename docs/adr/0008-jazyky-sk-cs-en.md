# ADR-0008: Slovenčina, čeština a angličtina od začiatku
*English: The interface and sample content exist in Slovak (primary), Czech and English from M1; Hungarian and Polish come later.*
- Stav: prijaté · Dátum: 2026-12-01 · Schválil: vlastník (pôvodne EN „neskôr“)

## Kontext
Portál je otvorený svetu. Doplnenie jazyka dodatočne do hotového systému je drahé a chybové.

## Rozhodnutie
- Jazyky **sk** (hlavný), **cs**, **en** od začiatku: rozhranie aj ukážkový obsah od M1, dokumentácia repozitára (README, SECURITY.md, inštalácia) v angličtine aj slovenčine. Neskôr **hu**, **pl**.
- Kódy podľa ISO 639-1 / BCP 47 (čeština = `cs`, nie `cz`). Adresy: `/` = sk, `/cs/`, `/en/`, s `hreflang` a `x-default`.
- Texty rozhrania vo formáte MessageFormat 2 (správne tvary množného čísla), triedenie a dátumy cez `Intl` (kruh 2).
- Meniny, výročia a denný list sú podľa jazyka a krajiny.
- CI kontroluje úplnosť prekladov. Chýbajúci preklad blokuje zlúčenie.

## Alternatívy
- Len slovenčina, ďalšie jazyky neskôr. Odmietnuté zmenou rozhodnutia 1. 12. 2026.

## Dôsledky
+ Pripravenosť na kolegov z ČR a zahraničia, čistá architektúra textov.
− Každý text treba trikrát. Návrhy prekladov robí agent A a kontroluje ich koordinátor.
