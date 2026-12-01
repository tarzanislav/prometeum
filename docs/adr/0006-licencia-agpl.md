# ADR-0006: Licencia AGPL-3.0-only
*English: The code is licensed under AGPL-3.0-only; the name and logo are not licensed.*
- Stav: prijaté · Dátum: 2026-12-01 · Schválil: vlastník (EUPL-1.2 vlastník vylúčil)

## Kontext
Kód bez licencie nesmie nikto legálne použiť, a to ani kolegovia. Systém beží ako služba na webe, preto by bežná GPL nevyžadovala zverejniť zmeny prevádzkovateľov.

## Rozhodnutie
Licencia **GNU AGPL-3.0-only**. Kto prevádzkuje upravenú verziu ako sieťovú službu, musí jej používateľom sprístupniť zdrojový kód. Názov a logo „Prometeum“ nie sú súčasťou licencie (`TRADEMARKS.md`). Príspevky prichádzajú pod tou istou licenciou.

## Alternatívy
- EUPL-1.2. Vylúčil vlastník.
- MIT/Apache-2.0. Odmietnuté: dovoľujú uzavreté úpravy bez vrátenia komunite.
- „Všetky práva vyhradené“. Odmietnuté: kolegovia by systém nemohli používať.

## Dôsledky
+ Úpravy zostávajú otvorené, aj keď ide o službu. Kamarátky môžu legálne prevádzkovať vlastné inštalácie.
− Knižnice v kruhu 3 musia mať licenciu kompatibilnú s AGPL (kontrola pri každom ADR o závislosti). Claude nie je právnik. Pri sporných otázkach treba overiť u odborníka.
