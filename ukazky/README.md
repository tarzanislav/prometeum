# Ukážky – vstup tlače (ADR-0016)

*Syntetické údaje pre CI, Laboratórium a náhľady. Ovládač tlače (`packages/tlac/scripts/`) číta priečinok portálu
v tomto formáte a vytlačí ho funkciou `tlacPortal()` (priečinok → priečinok, bez siete a tokenov). Rovnaký formát
použije vlastník u seba nad súkromnými dátami mimo repozitára.*

**Pravidlá údajov:** všetko je syntetické – zástupné texty v hranatých zátvorkách (`[Autor]`), žiadne mená žiakov,
osobné údaje ani cudzie texty; obrázky sú vlastné malé rastre. Každý súbor je **nedôveryhodný vstup**: ovládač ho
overí funkciami jadra a dizajnu (`parseTemaSablony`, `parseWeb`, `parsePage`) a čokoľvek iné (položky, súbory)
prečíta „parse, don't trust“ – neznáme polia odmietne, nič nedopĺňa. Jediná chyba = žiadny výstup.

## Priečinok portálu `ukazky/<slug>/`

| Súbor | Obsah | Overenie |
|---|---|---|
| `portal.json` | `{ "slug", "jazyky", "predvolenyJazyk", "akcent" }` – `akcent` je `{ "odtien", "sytost" }` (ADR-0012) alebo `null` | zhoda s registrom (ADR-0013); slug = meno subdomény |
| `tema.json` | téma šablóny (ADR-0014) | `parseTemaSablony()`; akcent portálu cez `odvodPovrchy()` |
| `web.json` | údaje webu – hlavička a päta (ADR-0015) | `parseWeb(vstup, { languages, defaultLanguage })` |
| `stranky.json` | zoznam stránok `[{ "id", "cesta" }]`; `cesta` je slug bez lomiek (`[a-z0-9-]`), úvod `""` | id = syntax id bloku, cesty jedinečné, práve jeden úvod; vyhradené prvé segmenty (ADR-0016 bod 2) nie |
| `stranky/<id>.json` | stránka zo sekcií (ADR-0015) | `parsePage(vstup, { languages, defaultLanguage, categories })` |
| `rubriky.json` | rubriky pre filtre zoznamov `[{ "id", "nazov": { "sk"?, "cs"?, "en"? } }]` | id = syntax id bloku |
| `polozky/<zdroj>.json` | položky dotazov, `<zdroj>` z `QUERY_SOURCES` (`clanky`, `oznamy`, `udalosti`, …) | nižšie |
| `subory.json` + `subory/` | obrázky `[{ "id", "subor", "typ", "sirka", "vyska", "zverejnene" }]` | nižšie |

### Položka dotazu (`polozky/<zdroj>.json`)

```json
{
  "id": "clanok-1",
  "zverejnene": true,
  "nazov": { "sk": "[Titulok]", "en": "[Title]" },
  "popis": { "sk": "[Krátky text]" },
  "datum": "2026-11-28",
  "odkaz": { "stranka": "novinky" },
  "obrazok": { "subor": "nahlad-1", "alt": { "sk": "[Popis obrázka]" } },
  "kategoria": 1,
  "stitok": { "sk": "Súťaže" },
  "podpis": { "sk": "[Autor]" },
  "zaradenie": ["sutaze", "cislo-2026-12"],
  "material": { "predmet": { "sk": "Dejepis" }, "rocnik": { "sk": "4. ročník" }, "velkost": 524288, "format": "PDF" }
}
```

- Povinné: `id` (syntax id bloku, jedinečné v zdroji), `zverejnene` (`true` | `false`), `nazov`, `odkaz`. Ostatné
  nepovinné; `material` len v zdroji `materialy`.
- Texty sú lokalizované `{ sk?, cs?, en? }` ako na stránke: povinný predvolený jazyk portálu, len jazyky portálu,
  krátke texty bez skrytých znakov (pravidlá ADR-0015 pre názvy). `popis` je obyčajný text (≤ 200 znakov).
- `odkaz`: reťazec podľa ADR-0011 alebo `{ "stranka": "<id>" }` (stránka musí existovať a byť verejná).
  `obrazok`: id súboru zo `subory.json` a `alt` lokalizovaný, alebo `"decorative": true`.
- `datum` `YYYY-MM-DD` (skutočný dátum); `kategoria` index kategórie témy; `zaradenie` id rubrík, predmetov
  alebo čísel časopisu, podľa ktorých filtruje `dotaz.filter`.
- **`zverejnene: false` sa nikdy nesmie dostať na stránku** – ani cez dotaz, `filter`, `{ stranka }`, filtre zoznamu,
  počty, ani cez súbor (test IDOR). Ukážky preto nezverejnené položky aj súbory obsahujú.

### Súbory (`subory.json`, `subory/`)

`{ "id": "police", "subor": "police.webp", "typ": "webp", "sirka": 1040, "vyska": 760, "zverejnene": true }` –
`typ` je `jpg | png | webp | avif` a musí sedieť s podpisom súboru (magické bajty) aj s rozmermi v jeho hlavičke.
**SVG nikdy.** `subor` je meno v priečinku `subory/` (`[a-z0-9-]+\.(jpg|png|webp|avif)`), nie cesta. Tlač ho zapíše
ako `/o/<sha256>.<typ>`; `resolveFile(id)` vyhodí chybu pre neznámy alebo nezverejnený súbor.

## Denné údaje `ukazky/dnes/` (ADR-0019)

Záznamy „Dnes v Prometeu“ sú spoločné pre všetky portály, preto nie sú v priečinku portálu:

- `zaznamy.json` – `{ "zaznamy": [...], "rozpis": [] }` vo formáte `parseDnes()`, pre deň **2026-12-04**, v každom zdroji
  aspoň jedna položka. Všetko je **vymyslené a zjavne ukážkové** (mená, meniny, sviatok, pranostiky, citát aj „zdroje“) –
  skutočné záznamy do repozitára nikdy nepatria.
- `subory/silueta.webp` – vlastná kresba, nikoho nezobrazuje; odkaz na zbierku v jej popise nikam nevedie.

Je to zároveň vzor priečinka pre prepínač ovládača `--dnes <priečinok>`: jedna alebo viac dávok `*.json`
(`{ "zaznamy", "rozpis" }`, spolu ≤ 10 000 záznamov a 16 MiB; iný súbor je chyba) a obrázky `subory/<subor>.<typ>` podľa
poľa `subor` záznamu. Dávky overí naraz `parseDnes()`: neplatný záznam sa vynechá a ovládač ho ohlási, na stránku idú len
publikované záznamy. **Skutočné dávky sú vždy mimo repozitára.** S prepínačom dostanú stránky so sekciou `dnes` alebo
`pas-dnes` varianty pre deň tlače a 14 ďalších dní (manifest v2, ADR-0019); bez neho sa tlačí len základ.

`node packages/tlac/scripts/tlac.ts ukazky/kniznica <výstup> --datum 2026-12-04 --dnes ukazky/dnes`

## Kontext vykreslenia (čo z toho tlač odvodí)

`renderPortalPage(stranka, kontext)` a `renderPortalNotFound(jazyk, kontext)` (jadro, `src/portal/`) dostanú
`PortalRenderContext`:

- `portal { slug, domena }` – `domena` je doména platformy (`PLATFORM_DOMAIN`); `jazyk`, `jazyky`,
  `predvolenyJazyk` z `portal.json`; `web` z `parseWeb()`.
- `datum` – deň tlače `YYYY-MM-DD` je **parameter ovládača**, nie súčasť vstupu (ukážky a testy: `2026-12-04`,
  aby bol výstup deterministický). Určí rok v päte a predvolený mesiac kalendára.
- `cestaStranky(id, jazyk)` – `/` + (`<jazyk>/`, ak nie je predvolený) + (`<cesta>/`, ak nie je úvod); `null`
  pre neznámu stránku. `jazykoveVerzie` – táto stránka vo všetkých jazykoch portálu; pri 404 úvodné stránky.
- `cssTemy` – `/o/<sha256>.css` z `vytvorCssTemy(tema, akcent)` (dizajn); `assets` – spoločné súbory
  zo `site/assets/` (`css` v poradí, `pisma`) podľa `ASSETS` v `@prometeum/dizajn`.
- `dotaz(query)` – len `zverejnene: true` zo `polozky/<zdroj>.json`, `filter` = id v `zaradenie`, poradie
  `najnovsie` (dátum ↓), `najstarsie` (dátum ↑), `abecedne` (názov, porovnanie kódových bodov), `najblizsie`
  (dátum ≥ deň tlače ↑); bez `poradie` poradie v súbore; `pocet` z dotazu (inak limit sekcie). Texty v jazyku
  stránky; ak položka nemá `nazov` v jazyku stránky, celá položka ide v predvolenom jazyku s `lang`.
- `navigacia(query)` – pre `zoznam` s `filtre` rubriky z `rubriky.json` (len s aspoň jednou zverejnenou položkou;
  prvý filter „všetko“ vedie na samotnú stránku, rubrika na `/<cesta>/rubrika-<id>/`), pre `strankovanie` strany
  po `pocet` položkách (`/<cesta>/strana-2/`, ADR-0016), pre `kalendar` mesiac; inak `null`. Varianty sú
  samostatné vytlačené stránky (rovnaká stránka, iný výber položiek).
- `denne: null` – základný variant: sekcie `dnes` a `pas-dnes` sa nevykreslia (kotva ostane) a dátum ani meniny sa
  nevymýšľajú. `odkazDnes` – prvá stránka v poradí `stranky.json` so sekciou `dnes` (s kotvou `#s-<id>`, ak ju sekcia
  má); lišta na ňu odkazuje, ak to téma chce (`hlavicka.lista.den`).
- Variant dňa: `datum` je jeho deň (aj pre dotazy a kalendár), `denne` výsledok `vyberDna()` pre deň a jazyk a
  `suborDna(id)` obrázok „Dnes“ ako objekt portálu `/o/<sha256>.<typ>`.
- `vzhlad` z `vzhladTemy(tema)` (dizajn).
