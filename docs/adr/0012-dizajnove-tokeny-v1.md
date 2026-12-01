# ADR-0012: Dizajnové tokeny v1 – OKLCH, témy a kontrola kontrastu
*English: Design tokens live in TypeScript (`@prometeum/dizajn`, no dependencies) and are generated into CSS; colours are OKLCH with our own sRGB conversion and WCAG 2.2 contrast tests; four themes follow system preferences or `data-tema`; portals may change only the accent hue and chroma, passed as numbers.*
- Stav: navrhnuté · Dátum: 2026-12-02 · Schválil: vlastník (zlúčením PR)

## Kontext
Portál beží v triedach na projektoroch, na starých školských PC aj v mobiloch a musí spĺňať WCAG 2.2 AA (CLAUDE.md, časť 5). Každý portál (škola, knižnica) chce vlastný odtieň, ale nesmie si tým pokaziť čitateľnosť ani vložiť vlastné CSS. Dizajnový systém je kruh 1 (ADR-0003) – bez knižníc.

## Rozhodnutie
- **Jediný zdroj pravdy sú tokeny v TypeScripte** (`packages/dizajn/src`). Skript `pnpm --filter @prometeum/dizajn run generuj` z nich zapíše `css/tokeny.css`; test zlyhá, ak je súbor zastaraný. Kód je čistý ECMAScript, takže CSS vie vygenerovať aj Worker.
- **Farby v OKLCH** s vlastným prevodom do sRGB (matice OKLab B. Ottossona), kontrolou gamutu a kontrastom podľa WCAG 2.2 (relatívny jas z 8-bitovej hodnoty, ktorú displej naozaj zobrazí). Pre prehliadače bez OKLCH generátor pridá tie isté farby v sRGB (`@supports not`).
- **Identita „Prometeov oheň“:** teplá popolavá šedá (odtieň 50–75), žeravá oranžová ako akcent, jantár na zvýraznenie (`<mark>`), zameranie klávesnicou ako „modré jadro plameňa“ – v teplej palete je najviditeľnejšie. Stavové farby (úspech, varovanie, chyba) majú pevný odtieň.
- **20 sémantických farebných tokenov** `--farba-*` (pozadie, plochy, text, okraje, akcent, odkaz, zameranie, výber, stavy). Komponenty používajú len ich, nikdy priame farby.
- **Témy:** `svetla` (predvolená), `tmava` (`prefers-color-scheme: dark`), `kontrast` a `kontrast-tmava` (`prefers-contrast: more`). Atribút `data-tema` na `<html>` (nastaví ho server podľa voľby používateľa, bez JavaScriptu) má vyššiu špecifickosť a vždy vyhrá nad systémom. Pri `forced-colors: active` prevezmú tokeny systémové farby.
- **Kontrast v testoch:** každý text na každej ploche ≥ 4,5 : 1, veľký text a prvky rozhrania vrátane zamerania ≥ 3 : 1, v témach s vysokým kontrastom každá dvojica ≥ 7 : 1. Všetky farby musia byť v gamute sRGB (prehliadač ich neoreže).
- **Prispôsobenie portálu:** portál si uloží len dve čísla – odtieň (0–360°) a sýtosť (0–0,37) akcentu. `prisposobTemy()` ich overí, odvodí akcentové tokeny pre každú tému (pevná svetlosť roly, sýtosť obmedzená gamutom) a ak by niektorá dvojica nesplnila kontrast, sýtosť znižuje až po sivú. Výsledok sa vygeneruje tým istým `vytvorCss()` do súboru portálu (nie vložený štýl – CSP). Vlastné CSS ani textové hodnoty farieb portál nikdy nedodáva (žiadne vkladanie kódu do štýlov); neplatný vstup = predvolené tokeny.
- **Typografia ako hlavný prostriedok:** plynulá škála `clamp()` v `rem` (telo 17 px na mobile → 20 px na PC, pomer 1,2 → 1,25), riadkovanie 1,6, dĺžka riadka 66 znakov. Najväčší krok rastie najviac 2,5-krát, takže funguje 200 % lupa (WCAG 1.4.4). `data-mierka="velka"` / `"projektor"` zväčší koreň na 125 % / 150 % – celá stránka vrátane rozostupov.
- **Písma ako tokeny:** `--pismo-rozhranie` (Atkinson Hyperlegible Next), `--pismo-kniha` (knižný serif podľa výberu vlastníka; dovtedy systémové serify), `--pismo-kod`. Súbory písiem, `@font-face` a záložné písmo so `size-adjust` pribudnú samostatne po výbere.
- **Pohyb** má tokeny trvania; pri `prefers-reduced-motion: reduce` sú 0,01 ms. **Vrstvy** `@layer tokeny, zaklad, rozlozenie, komponenty, pomocky` udržia nízku špecifickosť – `!important` sa nepoužíva (test). `css/zaklad.css` je ručne písaný: `:focus-visible`, `text-wrap: pretty`/`balance`, `hyphens: auto` podľa `lang`, kontajnery pre container queries.

## Alternatívy
- **Knižnica farieb (culori, colorjs.io) alebo Style Dictionary:** závislosti kvôli niekoľkým desiatkam riadkov matematiky. Odmietnuté (ADR-0003).
- **Ručne písané CSS premenné bez generátora:** kontrast by sa nedal overiť automaticky. Odmietnuté.
- **`light-dark()` namiesto opakovaných blokov tém:** kratšie CSS, ale novšie prehliadače (2024) a neriešia vysoký kontrast. Odložené.
- **Portál nahrá vlastné CSS alebo hodnoty farieb ako text:** riziko vloženia kódu a nečitateľných kombinácií. Odmietnuté.

## Dôsledky
+ Kontrast a gamut stráži CI; prispôsobenie portálu nemôže znížiť prístupnosť ani vložiť kód.
+ Rovnaký generátor pre predvolené tokeny aj portály; staré prehliadače dostanú farby v sRGB.
− `tokeny.css` je dlhší (každá téma dvakrát: OKLCH a sRGB). Po gzip/brotli ide o jednotky kB.
− Výber knižného serifu a `size-adjust` záložných písiem zostáva otvorený (test písiem mimo repozitára).
