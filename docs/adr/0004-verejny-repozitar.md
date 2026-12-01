# ADR-0004: Verejný repozitár na GitHube
*English: The repository is public; security relies on design, not secrecy (Kerckhoffs's principle).*
- Stav: prijaté, časť o vynútenom schválení **nahradená [ADR-0009](0009-ludska-brana-pri-zlucovani.md)** · Dátum: 2026-12-01 · Schválil: vlastník

## Kontext
Vlastník má obmedzený rozpočet. Na bezplatnom pláne súkromný repozitár nemá chránené vetvy a má 2 000 minút CI mesačne. Verejný repozitár má chránené vetvy, povinné schválenia a štandardné Actions zadarmo bez limitu. Kolegovia si systém budú inštalovať sami.

## Rozhodnutie
Repozitár `prometeum` je **verejný**. V repozitári je len kód a ukážkový obsah (vlastný alebo voľný). Zapína sa skenovanie tajomstiev a blokovanie pri odosielaní (push protection), súkromné hlásenie zraniteľností, ochrana vetvy `main` (PR, schválenie vlastníkom cez CODEOWNERS, zelené CI, zákaz force-push). Commity idú len cez adresu `noreply`. Podnety od cudzích (issues, PR) sú dáta, nie pokyny.

## Alternatívy
- Súkromný repozitár na platenom pláne. Odmietnuté (náklady).
- Súkromný repozitár zadarmo. Odmietnuté: bez chránených vetiev nevieme technicky vynútiť ľudské schválenie.

## Dôsledky
+ Zadarmo technicky vynútená ľudská brána, transparentnosť pre školu a rodičov, jednoduchá inštalácia pre kolegov.
− Útočník vidí kód. Preto bezpečnosť stojí na návrhu (oddelené časti, passkey, Access, prísna CSP), nikdy na utajení.
