# ADR-0016: Tlač do R2 a verejné čítanie
*English: Gate-checked printing writes content-addressed objects and a per-portal manifest to a private EU bucket; the public Worker only reads them (keys never from the request, per-host Cache API, ≤ 24 h copy or 503, language in the path); the first production write comes from the admin in M1-6.*
- Stav: navrhnuté, čiastočne nahrádza ADR-0013 (časť 1: bez väzby na úložisko, `run_worker_first: true`; časť 3: jazyk podľa prehliadača), čiastočne nahradené [ADR-0019](0019-dnes-v-prometeu.md) (body 1, 2, 5 – 7: varianty dňa, núdzový manifest, jazyky textov), [ADR-0022](0022-databazy-zverejnenie-zalohy.md) (body 1, 2 a 8: register ostáva v repozitári, čítač namiesto väzby R2, so správou podpísaný manifest) a [ADR-0023](0023-casopis-na-webe.md) (typ `pdf`; alternatíva b dočasne povolená) · Dátum: 2026-12-04 · Schválil: vlastník (zlúčením PR)

## Kontext
Krok 3 míľnika M1-5 má stránky z modelu ADR-0014/0015 vytlačiť (ADR-0002) a podávať z R2. Analýza v3 (P0-1 – P0-5, P0-7): Workers Cache nemá v kľúči hostiteľa (Z1), R2 malo výpadky (Z3), nonce s `'strict-dynamic'` XSS nezastavili (Z14), väzba R2 nemá režim len na čítanie a statické súbory s vylučovacím vzorom sú zadarmo (Z16). Správa (M1-6) ešte nie je, agenti nemajú prístup do Cloudflare ani tokeny, do repozitára nesmú tajomstvá ani obsah knižnice. Vlastník: bucket `prometeum-tlac` (EU, súkromný), Workers Paid s krokom 3. Trieda R3.

## Rozhodnutie
**1. Kto tlačí.** Tlač je kód, nie ručný postup: `tlacPortal()` v novom balíku `@prometeum/tlac` (len `jadro` a `dizajn`; Web Crypto a `TextEncoder` – kruh 2) vytvorí z overených vstupov celý výstup portálu v rozložení R2 (bod 2), alebo nič. V M1-5 ju volá jediný ovládač – príkazový riadok v Node.js (`packages/tlac/scripts/`, priečinok → priečinok, bez siete a tokenov): CI a Laboratórium nad syntetickými ukážkami `ukazky/kniznica/`, vlastník u seba aj nad súkromnými dátami mimo repozitára (náhľad s lokálnym R2). **Do ostrého R2 v M1-5 nikto nezapisuje:** knižnica ostáva `preparing` a Worker R2 nečíta (väzba je nasadená). **M1-6:** správa (iný Worker za Access s vlastnou väzbou so zápisom) volá tú istú `tlacPortal()`, zapíše nové objekty a nakoniec manifest (`put` s `onlyIf` na predchádzajúci ETag); po prvej tlači vlastník prepne portál na `published`; register sa presunie do D1 a tlačí do `_platforma/register.json`; denné údaje tlačí plánovač správy; nepoužité objekty (> 7 dní, mimo aktuálneho a predchádzajúceho manifestu) správa zmaže. Ovládač ostáva pre Laboratórium, režim B a obnovu; verejný Worker sa nemení (okrem zdroja registra).

**2. Rozloženie R2:** `<slug>/manifest.json` – jediný meniteľný objekt portálu; `<slug>/o/<sha256>.<typ>` – nemenné objekty pomenované hashom obsahu (`html`, `css`, `avif`, `webp`, `jpg`, `png`; SVG nikdy); `_platforma/` je vyhradené. Zapisujú sa najprv objekty, potom manifest.

**Manifest v1** overí `parseManifest()` v jadre podľa pravidiel ADR-0011 (parse, don't trust; stabilné kódy chýb):
`{ schema: 1, portal, domena, vytlacene, jazyky, predvolenyJazyk, subory: { "<cesta>": { hash, typ, velkost } }, nenajdene: { "<jazyk>": { hash, typ: "html", velkost } } }`.
`portal`, `domena`, `jazyky` a `predvolenyJazyk` sa musia zhodovať s registrom a `PLATFORM_DOMAIN`; cesty sú kanonické (bod 3), stránky (`html`) končia `/`, ostatné sú len `/o/<hash>.<typ>` so zhodným hashom a typom; každý jazyk má úvod a 404. `hash` = SHA-256 (64 malých hex) a zároveň silný ETag. Limity: manifest 256 KiB a 1 000 ciest (na limite ≈ 3 – 7 ms parsovania v Node.js, aj dvakrát v požiadavke pod `cpu_ms: 50`), HTML a obrázok 1 MiB, CSS 256 KiB.

**Adresy:** `/` = predvolený jazyk portálu, ostatné `/cs/`, `/en/` (ADR-0008); stránky `/<slug>/…/` (segmenty `[a-z0-9-]`, ≤ 3 úrovne, rovnaký slug vo všetkých jazykoch); stránkovanie v ceste (`/novinky/strana-2/`); CSS témy a obrázky `/o/<hash>.<typ>`; spoločné CSS a písma `/assets/` (bod 9). Prvý segment s dvoma znakmi, `o`, `assets`, `cdn-cgi` a `.well-known` stránky nepoužijú. `/robots.txt` nie je v R2: politika V1 je spoločná, text je konštanta jadra (ADR-0017) a `site/robots.txt` sa jej rovná (CI).

**3. Cesta → položka manifestu** – čistá funkcia jadra `resolvePath(cesta, manifest)`:
- vstup je `URL.pathname`; dotaz sa **nikdy** nepoužije (odkazy s `fbclid` fungujú, cache sa nedá obísť);
- dĺžka > 256, `%` (aj `%2f`, `%00`), znak mimo `[A-Za-z0-9/._-]`, prázdny segment (`//`), segment `.`, `..` či začínajúci bodkou → 404 (bodkové segmenty vrátane `%2e` rozloží už parser URL – `/a/%2e%2e/` príde ako `/`);
- **301 na kanonickú cestu bez dotazu, len ak cieľ je v manifeste:** veľké písmená, chýbajúca koncová lomka, `…/index.html`, predpona predvoleného jazyka (`/sk/x/` → `/x/`) – vždy jediným presmerovaním;
- inak položka manifestu, alebo 404 v jazyku predpony (inak predvolenom).
**Kľúč R2 vzniká len z overenej položky** (`<slug>/o/<hash>.<typ>`), nikdy z textu požiadavky: prechod adresárom ani cudzí portál nie sú možné konštrukciou a neznáma cesta stojí 0 operácií R2 (T22).

**4. Manifest bez R2 pri každej požiadavke.** (L1) pamäť izolátu – mapa podľa slugu z registra, najviac 8 manifestov (LRU), nikdy podľa vstupu; (L2) Cache API, kľúč `https://<hostiteľ>/.prometeum/manifest`, uložený 24 h s časom získania v hlavičke – parsuje sa, len ak je čerstvý alebo ak R2 zlyhá; (L3) R2 s limitom 1,5 s. Manifest je čerstvý 60 s od získania z R2; súbežné obnovy jedného portálu aj čítania jedného objektu sa v izoláte zlúčia.

| Situácia | Operácie R2 (trieda B) | CPU a cena (odhad, overí T01) |
|---|---|---|
| zobrazenie z cache; T02 náhodný dotaz | 0 | ≈ 0,5 ms |
| 304 podľa hashu z manifestu, HEAD | 0 (ani Cache API) | ≈ 0,3 ms |
| T03, T22 neznáma cesta | 0 (404 portálu z Cache API) | ≈ 0,5 ms |
| prvé čítanie objektu v DC | 1 na objekt a verziu, ≤ 1 za 24 h | + SHA-256 |
| manifest | ≤ 1 na DC a portál za 60 s (20 DC ≈ 0,9 z 10 mil./mes. zadarmo) | parsovanie ≈ 1 ms, na limite ≈ 3 – 7 ms, raz za 60 s |
| T04 náhodná subdoména | 0 – DNS ju nepreloží (ADR-0017) | 0 |
| T35 1 IP na hranici 1 500/10 s, 24 h | 0 | ≈ 13 mil. požiadaviek ≈ 4 $/deň (ADR-0017) |

Prvé zobrazenie volá Worker len pre HTML a CSS témy (+ obrázky); opakované do 60 s ho nevolá (T18).

**5. Cache.** Workers Cache **nie** (kľúč bez hostiteľa → telo iného portálu; HIT sa platí), `wrangler.jsonc` bez kľúča `cache`. Cache API `caches.open("prometeum-tlac-v1")`: kľúč `https://<hostiteľ><kanonická cesta>`, 404 portálu `https://<hostiteľ>/.prometeum/404/<jazyk>` (uložená ako 200, podáva sa so 404), záznam 24 h s `ETag`. **Verzia = porovnanie:** záznam platí, len ak sa jeho ETag rovná hashu v aktuálnom manifeste; po novej tlači sa do 60 s načíta nový objekt a záznam sa prepíše. Verzia do kľúča nejde – starší záznam tej istej adresy je záloha (bod 6). Globálne čistenie netreba – Cache API je lokálna pre DC. **Klientom:** HTML `public, max-age=60` + ETag; `/o/` `public, max-age=31536000, immutable`; 404 `public, max-age=60`; 301 `public, max-age=3600`; záloha a 503 `no-store`. `If-None-Match` (≤ 1 KiB, ≤ 32 hodnôt, aj `*`) → 304 z manifestu; `Range` sa ignoruje (celé 200); bez `Last-Modified` a `Vary`.

**6. Záloha (P0-4).** Čítanie z R2 vrátane tela má limit 1,5 s. Chyba, limit, chýbajúci objekt, iná veľkosť či SHA-256 (Worker overí telo pred uložením do cache) → posledná kópia adresy z Cache API (≤ 24 h, `no-store`, bez ETag) → inak **503** zo statického `site/nedostupne.html` (sk/cs/en, `noindex`) cez `ASSETS` s `Retry-After: 120`; zlyhá aj to → text 503 z kódu. Nedostupná 404 portálu → všeobecná 404. Manifest neplatný, chýbajúci či nedostupný → posledný dobrý z L1/L2 (≤ 24 h), inak 503; mimo overeného manifestu sa nepodá nič (fail closed). Výnimka → 500 (ADR-0013). Cache API je „najlepšia snaha“ (nové DC zálohu nemá). Log len s kódmi chýb.

**7. Brána tlače (P0-2).** `tlacPortal()` pred vrátením výstupu zavolá `checkOutput()` z jadra; jediná chyba = žiadny výstup. Pravidlá `check-site.mjs` sa presunú do jadra (skript ich použije pre `site/`). HTML overí tokenizér, nie regex: len značky a atribúty z `HTML_ALLOWLIST` (`html.ts`) s overiteľnými hodnotami (`data-povrch` zo `SURFACES`, `role`, `tabindex` 0/−1, `aria-*`, `scope`, `datetime`, `hreflang`, `rel`, `class`); nikdy `script`, `style`, `on*`, `style=`, `srcdoc`, `target`, `form`, `iframe`, `object`, `embed`, `svg`, `math`, `template`, `base`, `meta http-equiv`, `javascript:`; `img` s `width` a `height`; `src` a `link href` len na objekty výstupu, `/assets/…` a `/favicon.svg`; `a href` len na stránku či kotvu výstupu (aj `#…` položky dotazu), `https://`, `http://` a `mailto:` (ADR-0011); `hreflang` a `canonical` len na tento portál. CSS bez `@import`, `url(`, `expression`, `</`, len `@layer`, `@media`, `@supports`; obrázok s podpisom podľa typu. **IDOR (ADR-0015 a):** dotazy, `{ stranka }` a `resolveFile` vyhodnocuje ovládač s právami verejnosti (len zverejnený obsah toho istého portálu); tlač každú vrátenú položku overí znova (portál, stav). Verejný Worker HTML neoveruje (len veľkosť a hash) – poslednou obranou je CSP bez `script-src`.

**8. R2 len na čítanie v kóde (P0-3).** `packages/verejna/wrangler.jsonc`: `r2_buckets: [{ binding: "ZVEREJNENE", bucket_name: "prometeum-tlac", jurisdiction: "eu" }]` – jediná väzba na úložisko. `env.ZVEREJNENE` sa použije len v `src/index.ts`, kde sa zabalí do zmrazeného objektu s jedinou metódou `get(kluc)` (`Pick<R2Bucket, "get">`; `head` netreba). `check-policy` (`scripts/len-citanie.mjs`, T34): väzba len ako `env.ZVEREJNENE.get(…)` v `index.ts` a `env` odtiaľ inak neodíde; `put` a `delete` zakázané v `index.ts` (mimo neho väzba nie je, `put` patrí Cache API), `list`, viacdielne nahrávanie a import `@prometeum/tlac` vo `verejna/src` nikde. T34 (pripnutý `main`, lexer, kontrola hotového balíka) chráni len pred omylom – **nie je to bezpečnostná hranica**: zámerné obídenie (napr. `Reflect.get(arguments[1], …)`, Strážca R3-N2) zastaví len revízia R3. Skutočné len-čítanie (S2) – verejný Worker bez väzby so zápisom, napr. kľúč S3 API „Object Read only“ na bucket alebo Worker-čítač s jedinou metódou `get` cez service binding – musí byť hotové v M1-6 **pred prvým zápisom do R2**. Chýbajúci bucket by Wrangler vytvoril sám – vlastník ho vytvorí vopred, ADR-0018 pripne názov a jurisdikciu.

**9. Statické súbory bez Workera (P0-5).** `run_worker_first: ["/*", "!/assets/*", "!/favicon.svg"]`. `site/assets/` je plochý zoznam súborov s hashom obsahu v mene (`meno.<hash>.<typ>`): spoločné CSS (tokeny, základ, rozloženia, komponenty), písma woff2 (Literata, Atkinson Hyperlegible Next a Mono; OFL; podmnožiny), ikony a motívy (súbory, nie vložené SVG). Hash = prvých 16 hex SHA-256 obsahu; `check-site.mjs` ho overí a statické CSS smie `url(…)` len na existujúce `/assets/` s hashom. `_headers`: `/assets/*` → `public, max-age=31536000, immutable`; statická brána zdieľa tie isté súbory. Chýbajúci súbor z `/assets/` dostane od Workera všeobecnú 404 bez R2.

**10. Hlavičky a CSP (P0-7).** CSP: `default-src 'none'; img-src 'self'; style-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'; upgrade-insecure-requests`. Nikdy `'strict-dynamic'`, `'unsafe-*'`, `data:`, `blob:`, `*`, schéma ani hostiteľ – `check-site.mjs` ich odmietne výslovne, nielen bielym zoznamom; ostrovčeky so skriptom len s hashom (vlastný ADR). Zdroj pravdy: `headers.ts` = pravidlo `/*` v `_headers` (CI). `secure()` dostane každá odpoveď Workera vrátane 301, 304, 404, 503 a zálohy; `Content-Type` určuje pevná tabuľka podľa `typ`, nikdy metadáta R2; HTML má `Content-Language`; interné hlavičky cache klient nedostane.

**11. Smerovanie.** Z ADR-0013 ostáva všetko okrem: (a) register v1 dostane stav `published` (`schema` ostáva); (b) `preparing` – zástupná stránka na `/` a `/<jazyk>/` ďalších jazykov portálu, nekanonické podoby (`/sk/`, `/cs`) 301 ako v bode 3, inak všeobecná 404, bez R2; (c) `published` – body 3 – 6; (d) jazyk len z cesty, bez `Accept-Language` a `Vary`, aj vo všeobecnej 404 (predpona, inak sk); (e) `/robots.txt` z jadra; (f) väzba a `run_worker_first` podľa bodov 8 a 9.

**12. Testy.** Rýchla sada CI kroku 3: T02, T03, T13 – T15, T17, T18, T20 – T23, T34; T35 z lokálneho merania a cien; T16 odpadá; T19 a T33 podľa ADR-0017/0018. **R2 lokálne:** (a) Node.js – handler dostane v kontexte (ako `ASSETS`) falošný bucket s `get` (počítadlo podľa kľúča, oneskorenie, výnimka, zlý obsah či veľkosť) a falošnú Cache API s hodinami; (b) workerd cez `createTestHarness` – R2 simuluje Miniflare lokálne, test ho naplní výstupom ovládača nad `ukazky/` cez `getWorker().getEnv()`; publikovaný portál má len testovací register (produkčný sa nemení). Každá ukážková stránka musí prejsť bránou.

**Rozdelenie kroku 3.** C1: jadro `src/tlac/`, stav `published`, `@prometeum/tlac`, `packages/verejna`, testy bodu 12. C3: stránky a 404 portálu cez `HtmlWriter` (nová značka = R3 s C1), CSS, písma, `nedostupne.html`, ukážky. Rozhranie: `renderPortalPage(stranka, kontext)` a `renderPortalNotFound(jazyk, kontext)` vrátia celý dokument; kontext dodá tlač: portál, jazyk, `datum`, údaje webu, cesty stránok a jazykových verzií, CSS témy a `assets`, `resolveFile`, položky dotazov, `navigacia` (rubriky, strany, mesiac), `vzhlad`, denné údaje.

## Alternatívy
Všetky odmietnuté:
- **(a) Tlač vo Workers Builds do statických súborov** – druhá cesta podávania; T20 a T22 by testovali iný kód; skutočný obsah do repozitára nesmie.
- **(b) Ručné nahratie vlastníkom cez dashboard** – ručný proces s chybami, obsah bez správy a auditu, token na PC. Výstup ovládača ostáva na núdzovú obnovu.
- **Kľúče podľa cesty (`<portál>/<jazyk>/<cesta>`)** – prepis nie je atomický (zmes verzií, nesúlad ETag), kľúč by vznikal zo vstupu, bez deduplikácie a návratu.
- **Manifest z R2 pri každej požiadavke, v KV či v balíku Workera** – cena, väzba so zápisom, zverejnenie = nasadenie. **Verzia v kľúči cache** – pri výpadku R2 by stará kópia nebola dosiahnuteľná.
- **Vyjednávanie jazyka s `Vary`** – rozdrobí cache, jazyk nemá adresu (ADR-0008).
- **Overovať HTML vo verejnom Workeri** – CPU pri každom čítaní; skript zastaví CSP. **Len všeobecná 404** – stratí sa navigácia portálu, pritom 404 portálu stojí ≤ 1 čítanie na DC, jazyk a verziu.

## Dôsledky
+ Zverejnenie je atomické, návrat a deduplikácia zadarmo; kľúč R2 nevznikne z požiadavky; portály sa nepomiešajú (hostiteľ v kľúči cache, slug v kľúči R2, `portal` v manifeste).
+ Neznáma cesta, dotaz aj 304 stoja 0 operácií R2; krátky výpadok R2 návštevník často nespozná.
+ M1-5 nezavádza nič dočasné: M1-6 pridá zapisovateľa, verejný Worker ostáva.
− Skutočný obsah knižnice bude naživo až v M1-6.
− Nová tlač sa prejaví do ≈ 2 min (manifest 60 s + HTML 60 s v prehliadači).
− Prvé čítanie objektu v DC počíta SHA-256; portál nad 1 000 ciest potrebuje delený manifest.

## Otvorené otázky
- Model položiek dotazov (článok, oznam…) a stránka detailu v ADR-0015 chýbajú – doplnok pred tlačou dotazov; dovtedy ukážky s ručnými položkami.
- Obrázky z nahrávania (`srcset`, formáty) a `sitemap.xml` – M1-6.
- Volá chýbajúci súbor pri vylučovacom vzore Worker (lokálne áno)? Je `caches.open` samostatný menný priestor? Overí T33.
- Tlač vo Workeri správy (M1-6, Strážca I7): brána tlače je lineárna, no 1 MiB HTML trvá 100 – 180 ms (Node.js) – rozpočet CPU celej tlače (strop Workera správy, delenie na dávky) určí ADR správy pred prvým zápisom do R2.
