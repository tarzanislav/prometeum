# ADR-0001: Obsah ako štruktúrované bloky, nie HTML
*English: Content is stored as typed JSON blocks, never as HTML, so injected markup is impossible by construction.*
- Stav: prijaté · Dátum: 2026-12-01 · Schválil: vlastník

## Kontext
Redakčný systém budú používať učitelia, knihovníci a neskôr žiaci a kolegovia. Uložené HTML je najčastejšou cestou útoku XSS (OWASP A05). Okrem toho sa ťažko prekladá, kontroluje a exportuje.

## Rozhodnutie
Každý obsah je postupnosť **typovaných blokov** (odsek, nadpis, obrázok, citát, video, otázka…) so schémou. Text v blokoch je čistý text s obmedzenými značkami (zvýraznenie, odkaz) ako štruktúra, nie HTML. Jedna schéma riadi editor, kontrolu, import (Webnode, AI, QTI), export aj renderer.

## Alternatívy
- Ukladať HTML a čistiť ho (sanitizer). Odmietnuté: čistenie je druhá línia obrany, nie prvá. Sanitizer API navyše chýba v Safari.
- Markdown. Odmietnuté: slabá štruktúra pre kvízy a rozloženia a nejednoznačné rozšírenia.

## Dôsledky
+ XSS je vylúčené konštrukciou, ľahké preklady, verzie a export (PDF, EPUB, QTI).
− Treba vlastný blokový editor a importér z HTML (Webnode) do blokov.
