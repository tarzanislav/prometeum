# Záznamy rozhodnutí (ADR) / Architecture Decision Records

Každé dôležité rozhodnutie má jeden krátky záznam. Zmenené rozhodnutie sa neprepisuje: vznikne nový ADR a starý dostane stav „nahradené ADR-xxxx“.
Each significant decision has one short record, written in Slovak with an English summary.

| ADR | Rozhodnutie | Stav |
|---|---|---|
| [0001](0001-obsah-ako-bloky.md) | Obsah ako štruktúrované bloky, nie HTML | prijaté |
| [0002](0002-vlastny-renderer.md) | Vlastný renderer namiesto Astra | prijaté |
| [0003](0003-tri-kruhy-a-zavislosti.md) | Tri kruhy originality a rozpočet závislostí | prijaté, čiastočne nahradené 0021 |
| [0004](0004-verejny-repozitar.md) | Verejný repozitár na GitHube | prijaté, čiastočne nahradené 0009 |
| [0005](0005-system-prace.md) | Koordinátor, agenti a rizikové triedy | prijaté |
| [0006](0006-licencia-agpl.md) | Licencia AGPL-3.0-only | prijaté |
| [0007](0007-dva-rezimy-instalacie.md) | Dva režimy prevádzky: hostovaný a vlastná inštalácia | prijaté |
| [0008](0008-jazyky-sk-cs-en.md) | Slovenčina, čeština a angličtina od začiatku | prijaté |
| [0009](0009-ludska-brana-pri-zlucovani.md) | Ľudská brána pri zlučovaní – dočasne bez povinného schválenia | prijaté |
| [0010](0010-nastroje-m1.md) | Nástroje a štruktúra kódu pre M1 (TypeScript 7, `node:test`, jadro bez závislostí) | navrhnuté |
| [0011](0011-blokovy-model-v1.md) | Blokový model obsahu v1 a renderer (schéma, overenie vstupu, escapovanie, typografia) | navrhnuté |
| [0012](0012-dizajnove-tokeny-v1.md) | Dizajnové tokeny v1 – OKLCH, témy a kontrola kontrastu | navrhnuté |
| [0013](0013-register-portalov-a-smerovanie.md) | Register portálov a smerovanie verejnej časti (statická brána + Worker pre subdomény; portál, www, 404; hlavičky v kóde) | prijaté, čiastočne nahradené 0016, 0017, 0022 |
| [0014](0014-tema-sablony.md) | Téma šablóny ako dáta (enumy a čísla v rozsahoch, povrchy, kategórie, kontrola kontrastu vo všetkých témach; vzor Lýceum) | navrhnuté |
| [0015](0015-stranka-zo-sekcii.md) | Stránka zo sekcií a údaje webu (register rozložení v1, sloty, lokalizované texty, odkazy a kotvy, hlavička a päta) | navrhnuté |
| [0016](0016-tlac-do-r2-a-verejne-citanie.md) | Tlač do R2 a verejné čítanie (objekty podľa hashu a manifest portálu, brána tlače, cesta → položka v jadre, R2 číta len oddelený čítač, Cache API podľa hostiteľa, záloha a 503, jazyk v ceste) | navrhnuté, čiastočne nahradené 0019, 0022, 0023 |
| [0017](0017-zona-dns-a-vydavky.md) | Zóna, DNS a výdavky (presné DNS záznamy, pravidlá WAF a rate limiting, AI prehľadávače a `robots.txt`, Workers Paid s limitom výdavkov, nastavenia ako dokumentácia) | navrhnuté |
| [0018](0018-dodavatelsky-retazec-v2.md) | Dodávateľský reťazec v2 (zakázané konfigurácie AI nástrojov a IDE, kontrola `wrangler.jsonc` a workflowov v CI) | navrhnuté |
| [0019](0019-dnes-v-prometeu.md) | Dnes v Prometeu – kalendárny obsah (spoločné dáta platformy v D1 mimo repozitára, dátumy s presnosťou a kalendárom, väzby pranostík, deterministický výber v jadre, varianty dňa 14 dní dopredu v manifeste v2, Worker vyberá podľa hodín, licencie a pôvod) | navrhnuté |
| [0020](0020-laboratorium-prometea.md) | Laboratórium Prometea (testy záťaže a útokov len na vlastné portály, zatiaľ lokálne vo workerd; poistka rozsahu, vlastný generátor, rýchla sada v CI, skript `lab`, základ +10 %, model nákladov T35) | navrhnuté |
| [0021](0021-sprava-a-prihlasenie.md) | Správa a prihlásenie (samostatný Worker za Accessom, vlastné overenie JWT, hardvérové kľúče v oddelenom Workeri, dotyk viazaný na akciu, nový kľúč len s kódom obnovy, same-site a CSRF, jedna rola a jedna brána práv) | navrhnuté |
| [0022](0022-databazy-zverejnenie-zalohy.md) | Databázy, zverejnenie a zálohy (D1 platformy a každého portálu, verzie a súbeh, čítač R2 pred prvým zápisom, podpísaný manifest s kľúčmi správy, stiahnutý obsah sa nevráti, zálohy a skúška obnovy, plán PR) | navrhnuté |
| [0023](0023-casopis-na-webe.md) | Prvé zverejnenie knižnice a časopis na webe (ručné zverejnenie pred správou, PDF časopisu na webe školy, u nás len odkaz, žiadne fotky ani mená žiakov) | navrhnuté |
| [0024](0024-silnejsie-podpisy.md) | Silnejšie podpisy v správe a pravidlo o krivkách (hardvérové kľúče ES384, manifest s dvoma podpismi P-384 a ML-DSA-65; mení 0021 a 0022) | navrhnuté |

## Šablóna
```
# ADR-XXXX: Názov
*English: one-sentence summary.*
- Stav: navrhnuté | prijaté | nahradené ADR-YYYY · Dátum: RRRR-MM-DD · Schválil: vlastník
## Kontext
## Rozhodnutie
## Alternatívy
## Dôsledky
```
