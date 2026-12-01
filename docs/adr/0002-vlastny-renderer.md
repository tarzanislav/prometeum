# ADR-0002: Vlastný renderer namiesto Astra
*English: Pages are rendered by our own small renderer at publish time; no site framework.*
- Stav: prijaté · Dátum: 2026-12-01 · Schválil: vlastník

## Kontext
Stránky sa „tlačia“ pri zverejnení do R2 a verejná časť ich len podáva (technický návrh, kap. 6). Generátor statických stránok, ktorý stavia pri zostavení (build), na to nepotrebujeme. Každý framework prináša stovky nepriamych závislostí (OWASP A03).

## Rozhodnutie
Napíšeme **vlastný renderer**: bloky → HTML s automatickým escapovaním, šablóny s dedením vo vetvách, ostrovy interaktivity len tam, kde treba. Beží v správe pri zverejnení.

## Alternatívy
- Astro (od 1/2026 súčasť Cloudflare, stále open source). Odmietnuté: zbytočné závislosti a renderovanie pri zostavení (build) nesedí na zverejňovanie z databázy.
- Iný framework (Next, SvelteKit). Odmietnuté z rovnakého dôvodu.

## Dôsledky
+ Malá útočná plocha, plná kontrola nad výstupom a výkonom, originalita.
− Renderer je bezpečnostne kritický kód (trieda R3): testy escapovania, fuzzing, revízia Strážcom.
