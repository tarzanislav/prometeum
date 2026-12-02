# ADR-0011: Blokový model obsahu v1 a renderer
*English: Content schema v1 – typed blocks with structured inline text, strict validation of untrusted input with stable issue codes and limits, and a safe-by-construction HTML renderer with Slovak/Czech typography.*
- Stav: navrhnuté · Dátum: 2026-12-02 · Schválil: vlastník (zlúčením PR)

## Kontext
ADR-0001 určil, že obsah sú bloky, nie HTML, a ADR-0002, že ich do HTML prevádza náš renderer. Teraz treba presnú schému v1, overenie vstupu z editora, importu alebo API (nikdy mu neveríme) a renderer, ktorý konštrukciou nepustí do stránky surové HTML (OWASP A05, A10). Kód je v `packages/jadro` (len ECMAScript, ADR-0010), trieda rizika R3.

## Rozhodnutie
**Dokument** `{ schema: 1, language, blocks }` – `language` je `sk | cs | en`. Každý blok má `id` (1–64 znakov `A–Z a–z 0–9 _ -`, začína písmenom alebo číslicou), jedinečné v dokumente; je podkladom pre verzie blokov, preklady a kotvy.

**Typy blokov v1:** `paragraph`, `heading` (`level` 2–4; h1 patrí šablóne), `list` (`ordered`, `items`; položka `{ content, list? }`, najviac 4 úrovne), `quote` (`content`, nepovinný `source`), `image` (`file` = id súboru, povinné `width`/`height`, `alt` povinný a neprázdny, alebo výslovne `decorative: true` bez `alt`, nepovinný `caption`), `divider`.

**Vnútorný text** je pole uzlov, nikdy HTML: `{ type: 'text', text, marks? }` so značkami `bold`, `italic`, `sub`, `sup`, `code` (jedinečné, `sub` a `sup` nie naraz, ukladajú sa v kanonickom poradí), `{ type: 'break' }` a `{ type: 'link', href, content }` (odkaz sa nevnára). Značky ako množina na úseku (nie strom) – jednoduché overenie, žiadna rekurzia, ľahké úpravy v editore.

**Odkazy** overuje vlastná prísna gramatika (podmnožina RFC 3986), nie WHATWG `URL`: ten je zámerne zhovievavý (odstraňuje tabulátory a nové riadky, mení `\` na `/`) a v jadre ani nie je k dispozícii. Povolené sú len `https://`, `http://`, `mailto:` (jedna adresa, bez parametrov), `/…` (nie `//`) a `#…`. Odmieta sa každý biely, riadiaci a formátovací znak (aj bidi a nulovej šírky), `\`, `"`, `<`, `>`, `` ` ``, meno a heslo v adrese, IPv6, porty mimo 1–65 535 a všetky ostatné schémy v akejkoľvek veľkosti písmen. Entity sa nedekódujú – v JSON sú to obyčajné znaky. Schéma a server sa prevedú na malé písmená, znaky mimo ASCII v ceste sa zakódujú (UTF-8, `%XX`). Server musí byť ASCII (IDN len ako `xn--`) – ochrana pred zameniteľnými znakmi. Externé odkazy (`http(s)://`) dostanú `rel="external noopener noreferrer"`.

**Overenie – parse, don't trust.** `parseDocument(unknown)` vráti `{ ok: true, document }` alebo `{ ok: false, issues }`, kde chyba je `{ path, code }`: `path` je JSON Pointer (RFC 6901) a `code` stabilný kód zo zoznamu `ISSUE_CODES` (editor ho preloží; kód sa nikdy nepremenúva ani nepoužije znova). Neznáme typy aj polia (aj `__proto__` a symboly) sa odmietnu, zdedené vlastnosti sa ignorujú, každé pole sa prečíta raz (ochrana pred getterom či Proxy, ktoré by vrátili inú hodnotu) a výsledok je nový, hlboko zmrazený objekt. Texty sa normalizujú na NFC; odmietnu sa neplatné UTF-16, riadiace znaky, znaky obrátenia smeru (Trojan Source), nečíselné kódy a U+2028/U+2029. Povolené zostávajú napr. ZWJ (emoji), mäkký rozdeľovník a nezlomiteľná medzera. Limity (`LIMITS`): 1 000 blokov, 1 000 uzlov v texte, 10 000 znakov v úseku, 1 000 v `alt`, 2 048 v adrese, 500 položiek zoznamu, 4 úrovne, 20 000 uzlov a 500 000 znakov na dokument, po 100 chybách sa overovanie zastaví. Akákoľvek výnimka zo vstupu = `document.unreadable`. Pri chybe sa nikdy nevráti časť dokumentu.

**Renderer.** `renderDocument(document, context)` vráti deterministický fragment HTML (bloky oddelené `\n`). Prijme len dokument vytvorený funkciou `parseDocument` (evidencia vo `WeakSet`); kópia, ručne zostavený alebo neoverený objekt skončí výnimkou `RenderError` (`document.notParsed`). HTML sa skladá len cez `HtmlWriter` so zoznamom povolených značiek a atribútov; text aj hodnoty atribútov sa vždy escapujú (`& < > " '`), atribúty sú vždy v úvodzovkách a vnorenie sa kontroluje. Metóda na zápis surového HTML neexistuje. Obrázok: `context.resolveFile(id)` vráti adresu, renderer ju znova overí (len `https://` a `/…`) a pri chybe vyhodí `RenderError` (`image.fileUnresolved`, `image.sourceInvalid`) – radšej nezverejniť stránku než zverejniť zlý odkaz. Obrázky majú `width`, `height`, `loading="lazy" decoding="async"`; s `prioritizeFirstImage` dostane prvý obrázok `loading="eager" fetchpriority="high"`. `<figure>` sa použije len s popisom (obrázok) alebo zdrojom (citát). Nadpisy dostanú `id="b-<id bloku>"` ako cieľ kotiev; predpona bráni kolízii s id šablóny a „DOM clobbering“.

**Typografia** pri vykreslení (uložený text sa nemení): pre `sk` a `cs` nezlomiteľná medzera po jednopísmenových predložkách a spojkách `k s v z o u a i` (aj veľkými písmenami) na začiatku textu, po medzere alebo otváracej zátvorke či úvodzovke, ak nasleduje práve jedna medzera a ďalšie slovo. Funguje cez hranice značiek a odkazov, nie v značke `code` ani cez zalomenie riadka. Pre `en` sa nič nemení. Do `alt` sa nezasahuje.

**Rozšíriteľnosť:** register `BLOCKS` (`src/blocks/registry.ts`) má pre každý typ zoznam polí, overenie a vykreslenie. Nový typ = nová položka v registri, typ v `Block` a názov v `BLOCK_TYPES`; TypeScript vynúti úplnosť. Register je zmrazený, za behu sa nedá meniť. Nová, nekompatibilná schéma dostane novú verziu `schema`; v1 inú verziu ďalej neoveruje.

## Alternatívy
- **Strom značiek (ako HTML) namiesto množiny značiek na úseku.** Odmietnuté: hlbšia rekurzia, viac spôsobov zápisu toho istého, ťažšie overenie.
- **WHATWG `URL` na overenie odkazov.** Odmietnuté: nie je v ECMAScripte (jadro by záviselo od prostredia) a je zámerne zhovievavý k obchádzkam.
- **Čistenie neplatného vstupu namiesto odmietnutia** (vyhodiť neznáme polia, orezať texty). Odmietnuté: tichá strata obsahu a chyby importu by ostali skryté; editor vstup upraví sám a uloží len platný dokument.
- **Vynechať nevyriešený obrázok bez chyby.** Odmietnuté: tichá strata obsahu; zverejnenie má zlyhať viditeľne.
- **Knižnica na schému a sanitizer (napr. zod, DOMPurify).** Odmietnuté podľa ADR-0003 (kruh 1) a ADR-0001 (čistenie je až druhá línia).

## Dôsledky
+ XSS cez obsah je vylúčené konštrukciou: do HTML vedie jediná cesta (`HtmlWriter`) a renderer prijme len overený, zmrazený dokument.
+ Stabilné kódy chýb a cesty JSON Pointer umožnia editoru presné hlásenia v sk, cs aj en.
+ Testy: každý kód chyby, každá známa obchádzka odkazov, limity, typografia a vlastnostné testy s vlastným deterministickým generátorom.
− Prísnosť stojí pohodlie: editor musí pred uložením orezať medzery v adrese, previesť IDN na punycode a zakódovať znaky ako `[ ] | { }`.
− Všetky absolútne odkazy (aj na vlastný portál) sú zatiaľ „externé“; vlastné stránky odkazujte cez `/…`.

## Otvorené otázky
- **Varianty prekladov blokov, šablóny a dedenie** (ADR-0002) – mimo v1. Návrh: preklad = dokument v inom jazyku s rovnakými `id` blokov; treba rozhodnúť o chýbajúcich a nadbytočných blokoch a o tom, kto drží „pravdu“ o štruktúre.
- Má renderer poznať vlastnú doménu portálu (`https://prometeum.app/…` nie ako externý odkaz)?
- `rel="ugc"` pre obsah žiakov (keď začnú písať) – rozhodnúť s rolami.
- Responzívne obrázky (`srcset`, `sizes`) a formáty – s úložiskom R2 a nahrávaním.
- Ďalšie typy (video po kliknutí, otázka, tabuľka, blok kódu, poznámka) a `start` pre číslovaný zoznam – každý s rozšírením registra.
- Preklad kódov chýb do textov editora (katalógy sk/cs/en) – spolu s editorom.
- Vstupná vrstva API musí obmedziť veľkosť tela požiadavky ešte pred `JSON.parse` (limity v1 platia až pre rozparsovaný objekt).
