# Písma portálov – zdroje, licencie a postup (ADR-0012, ADR-0014, ADR-0016 bod 9)

Súbory písiem ležia v `site/assets/` s hashom obsahu v mene (`meno.<prvých 16 hex SHA-256>.woff2`); podáva ich
platforma bez Workera s `immutable`. Licencie a tento záznam sú tu, nie v `site/assets/`, lebo tam smú byť len
súbory s hashom v mene (ADR-0016 bod 9). Písma sú pod **SIL Open Font License 1.1** bez vyhradeného názvu (RFN),
zmenšená verzia preto smie ponechať pôvodný názov. Licenčné texty: `OFL-*.txt` v tomto priečinku.

## Zdroje

Oficiálny repozitár `google/fonts`, commit `3be84ecb1cb6f259e6766badc72d86fcb28f5232` (pripravil koordinátor 4. 12. 2026).

| Pôvodný súbor | SHA-256 |
|---|---|
| `literata/Literata[opsz,wght].ttf` | `b41138c9373112f32abb589cc22e8674b06ed4048b0c513be922bdd26f274440` |
| `literata/Literata-Italic[opsz,wght].ttf` | `d483dfaeba9cbf4ce71d32a52ee65df82f7e35b15fff8d1011cdb242d1fcd465` |
| `atkinsonhyperlegiblenext/AtkinsonHyperlegibleNext[wght].ttf` | `5a455d1cfa099b601ab70751bb9673e8fe1854dc4500c80e1a220d0d75e31745` |
| `atkinsonhyperlegiblenext/AtkinsonHyperlegibleNext-Italic[wght].ttf` | `ce9cffed32742ad2d9238c561a93220385e5934cdc02b8eb4097a50efa957dc6` |
| `atkinsonhyperlegiblemono/AtkinsonHyperlegibleMono[wght].ttf` | `5ce8b1698d1ded7dff2178c1a3ad159470085a58ea239e8b2cb88f4fb4a6f646` |
| `OFL-literata.txt` | `8742963604cd89dc81437811a850018fc03b2bfad686d7422c8235967c87614e` |
| `OFL-atkinson-hyperlegible-next.txt` | `aca6a428580965d2297d1b718042dd427c2a9443ece3b0d02d758e161e0c4030` |
| `OFL-atkinson-hyperlegible-mono.txt` | `1ebb31cf7393164f20d10c1d48406cddb5314feff8465531cf1e4ba37e9dd740` |

## Postup (fontTools 4.67.0, brotli 1.2.1)

1. Zúženie osí (`python3 -m fontTools.varLib.instancer <zdroj> <osi> -o x.ttf`):
   Literata `wght=400:800 opsz=24`, Literata kurzíva `wght=400:700 opsz=18`, Atkinson Hyperlegible Next
   `wght=400:800`, jej kurzíva `wght=400:700`, Atkinson Hyperlegible Mono `wght=400:700`. Pevná optická veľkosť
   zmenší Literatu zo 182 kB na 66 kB (nadpisy 24 – 60 px; kurzíva 18 = citáty v texte).
2. Podmnožina (`pyftsubset x.ttf --unicodes=<rozsah> --layout-features='*' --flavor=woff2`), rozsah
   `U+0020-007E, U+00A0-017F, U+2010-2027, U+2030-203A, U+20AC, U+2122, U+2190-2193, U+2212`
   (latinka sk, cs, hu, pl, de, interpunkcia „…“ – ·, €, šípky). Rovnaký rozsah je `unicode-range` v CSS
   (`ROZSAH_PISIEM`, `src/pisma.ts`).
3. Meno `meno.<prvých 16 hex SHA-256>.woff2`, zápis do `site/assets/`; `pnpm --filter @prometeum/dizajn run generuj`
   z nich zloží `@font-face` v `portal.<hash>.css` a zoznam `ASSETS` (prednačítajú sa `atkinson-next` a `literata`).
   Instancer zapisuje čas úpravy, opakovaný beh preto dá iné bajty (a iný hash) – rovnaké písmo.

| Súbor v site/assets | Bajty | SHA-256 |
|---|---|---|
| `literata.38e3510da8ccb1db.woff2` | 66 320 | `38e3510da8ccb1db42c76793e26bb14408caf93a1eb3635a114162920f46284c` |
| `literata-kurziva.62ad25ab4d317064.woff2` | 63 972 | `62ad25ab4d317064c32042a064e58da8f6c23d430863071f85f93d7b7fc5935e` |
| `atkinson-next.fd157bd431cd6b57.woff2` | 30 896 | `fd157bd431cd6b577ff054f620aecb8b5a2383049981dcdfe333586831d209fa` |
| `atkinson-next-kurziva.5f527d043210db4f.woff2` | 25 692 | `5f527d043210db4fe651dfc1be5e1e602d29240015e178705436bc3c076f023e` |
| `atkinson-mono.011098bccf9c8031.woff2` | 18 964 | `011098bccf9c80319895f2ec022db6e24ce4b5c1ab899ce26e145eb125268e91` |

## Záložné písma (`size-adjust`)

Kým sa písmo načíta (`font-display: swap`), text sa vykreslí metricky prispôsobeným systémovým písmom, aby sa
neposúval (CLS). Hodnoty sú v `ZALOZNE_PISMA` (`src/pisma.ts`), vypočítané z písiem fontTools:

- `size-adjust` = priemerná šírka znaku písma / priemerná šírka záložného písma na slovenskej vzorke
  („Školská knižnica na platforme Prometeum. Čítanie, ktoré otvára svet: …“), šírky z `hmtx` pri predvolenej hrúbke;
- `ascent-override` a `descent-override` = `sTypoAscender` a `|sTypoDescender|` / `unitsPerEm` / `size-adjust`
  (písma majú `USE_TYPO_METRICS`), `line-gap-override: 0%`.

Záložné písma s rovnakými metrikami: Arial = Liberation Sans, Times New Roman = Liberation Serif,
Courier New = Liberation Mono (výpočet na súboroch Liberation).

| Rodina | Záloha | size-adjust | ascent | descent |
|---|---|---|---|---|
| Atkinson Hyperlegible Next | Arial | 98,64 % | 99,75 % | 32,03 % |
| Atkinson Hyperlegible Next kurzíva | Arial Italic | 98,66 % | 99,74 % | 32,03 % |
| Literata | Times New Roman | 117,76 % | 99,95 % | 26,16 % |
| Literata kurzíva | Times New Roman Italic | 112,13 % | 104,97 % | 27,47 % |
| Atkinson Hyperlegible Mono | Courier New | 105,32 % | 93,43 % | 30,00 % |
