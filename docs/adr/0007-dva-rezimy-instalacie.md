# ADR-0007: Dva režimy prevádzky – hostovaný a vlastná inštalácia
*English: One codebase supports hosted portals on *.prometeum.app (mode A) and fully independent installations (mode B).*
- Stav: prijaté · Dátum: 2026-12-01 · Schválil: vlastník

## Kontext
Dve kamarátky vlastníka budú mať vlastné samostatné portály. Ďalších kolegov môže vlastník „prichýliť“ pod svoju doménu.

## Rozhodnutie
- **Režim A – hostovaný:** portál na `<meno>.prometeum.app` s vlastnou databázou. Prevádzkovateľom je vlastník projektu, s kolegom sa uzatvára zmluva podľa čl. 28 GDPR.
- **Režim B – vlastná inštalácia:** vlastný účet Cloudflare, vlastná doména a vlastný fork. Prevádzkovateľom a správcom údajov je ten, kto inštaláciu prevádzkuje. Zmluva s vlastníkom je potrebná len vtedy, ak by jej portál spravoval on.
- **Jeden kód pre oba režimy.** Názvy, adresy a moduly sú dáta v nastaveniach, nie v kóde.
- Pre režim B pribudne: sprievodca inštaláciou (ideálne tlačidlo „Deploy to Cloudflare“), kontrolný zoznam zabezpečenia účtu (2FA, passkey, heslá nikdy nikomu), číslované vydania so slovenskými poznámkami, automatické migrácie dát a aktualizácie ako PR do ich forku, ktoré schvaľujú samy.
- **Poradie:** najprv stabilný portál vlastníka, potom inštalátor.

## Alternatívy
- Len hostovanie. Odmietnuté: kamarátky chcú vlastnú kontrolu a vlastnú doménu.
- Samostatné vetvy kódu pre každú inštaláciu. Odmietnuté: neudržateľné.

## Dôsledky
+ Nezávislosť a jasná zodpovednosť za údaje.
− Treba stabilné verzovanie, migrácie a dokumentáciu v SK/EN. Náklady prevádzkovateľa v režime B: doména ~10–15 € ročne, neskôr prípadne Workers Paid (5 $ mesačne).
