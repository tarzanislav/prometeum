# ADR-0005: Koordinátor, agenti a rizikové triedy
*English: One coordinator talks to the owner and directs AI agents; every change goes through a PR, CI, risk-based review and the owner's approval.*
- Stav: prijaté, technické vynútenie ľudskej brány upresňuje **[ADR-0009](0009-ludska-brana-pri-zlucovani.md)** · Dátum: 2026-12-01 · Schválil: vlastník

## Kontext
Vlastník chce komunikovať s jediným partnerom, šetriť kredity a mať istotu, že nič nejde do produkcie bez kontroly.

## Rozhodnutie
- Vlastník komunikuje **iba s koordinátorom**. Ten rozkladá prácu medzi agentov: A – prevádzka (medium), B – pokročilá (high), C1/C2/C3 – experti (jadro a bezpečnosť, učenie a hry, dizajn), S – Strážca (nezávislá revízia), R – rešerš. Naraz pracujú najviac dvaja experti.
- Každá zmena: úloha → vetva → PR → CI → revízia podľa triedy R1/R2/R3 (R3 vždy Strážca, ktorý nevidel vznik práce) → náhľad (v M0 vypnutý, ADR-0003, vlastník posudzuje zmeny a výsledok CI) → **schválenie vlastníkom** → nasadenie z `main`.
- Pamäť projektu je v dokumentoch (kniha projektu, stav, ADR, `CLAUDE.md`), nie v hlavách agentov.
- Agenti nemajú prístup ku Cloudflare ani k heslám. Do GitHubu pristupujú len do vetiev.

## Alternatívy
- Samostatné chatové vlákna pre každú rolu. Odmietnuté: vlastník by musel prenášať texty, vznikalo by viac chýb a vyššie náklady.

## Dôsledky
+ Oddelenie povinností, revízia úmerná riziku, ľudská brána vynútená technicky (ADR-0004).
− Úzkym hrdlom je kvalitná revízia, preto je počet paralelných expertov obmedzený.
