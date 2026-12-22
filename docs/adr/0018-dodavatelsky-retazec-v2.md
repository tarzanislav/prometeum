# ADR-0018: Dodávateľský reťazec v2
*English: Before install, CI rejects AI-agent, IDE and Git-hook configs (dot paths are allow-listed), symlinks and submodules, reads `wrangler.jsonc` and workflows from the git index and checks them against allow-lists, and limits `.gitattributes` to line endings – a second layer behind GitHub settings and review.*
- Stav: navrhnuté · Dátum: 2026-12-04, dodatok 2026-12-22 · Schválil: vlastník (zlúčením PR) · Dopĺňa ADR-0003

## Kontext
Červy v npm sa v roku 2026 šírili cez CI a nastavenia nástrojov (analýza v3, Z4 – Z6). Pri TanStacku (5/2026) `pull_request_target` otrávil vyrovnávaciu pamäť CI, z pamäte runnera ukradol token OIDC a vydal balíky s platnou provenance. ChainDrop (8/2026) spúšťal kód cez `preinstall`. Oba sa usadili v `.claude/settings.json` a `.vscode/tasks.json` – v súboroch, ktoré AI agent či editor po otvorení repozitára vykoná sám – a ChainDrop commitoval s autorom „claude“ do desiatok vetiev. Cloudflare pridal Workers Cache, ktorého kľúč nepozná hostiteľa (Z1), a väzba R2 nemá režim len na čítanie (Z16). ADR-0003 chráni inštaláciu balíkov; konfigurácie nástrojov, `wrangler.jsonc` a workflowy doteraz kontroloval len človek.

## Rozhodnutie
`scripts/check-policy.mjs` (v CI pred inštaláciou, bez závislostí) volá čisté funkcie zo `scripts/retazec.mjs`. Čo nepozná, odmietne; čas výpočtu je lineárny.

**1. Zakázané cesty (P0-8)** – všetky súbory z `git ls-files` (sledované aj nové); veľkosť písmen a bodky či medzery na konci mena sa nerozlišujú (Windows, macOS):
- na hocijakej úrovni: `.claude/`, `.vscode/`, `.devcontainer/`, `.devcontainer.json`, `.idea/`, `.cursor/`, `.cursorrules`, `.gemini/`, `.codex/`, `.windsurf*`, `.mcp.json`, `*.code-workspace`, `.envrc`, `.husky/`, `.pre-commit-config.yaml`, `CLAUDE.local.md`, `AGENT.md`, `AGENTS.md`, `AGENTS.override.md`, `GEMINI.md`, `QWEN.md`, `WARP.md`, `opencode.json(c)`, `crush.json`, `CRUSH.md`, `devbox.json|lock`, `mise.toml`, `action.yml|yaml`; `CLAUDE.md` len v koreni. Pokyny pre agentov sú len v ňom;
- **cesty s bodkou len z bieleho zoznamu:** `.editorconfig`, `.gitattributes`, `.gitignore` (koreň), `.github/`, `site/.well-known/`. Nové nástroje pribúdajú rýchlejšie než menovitý zoznam; zachytí aj `.gitmodules` či `.wrangler/`;
- v `.github/` len `CODEOWNERS`, `dependabot.yml` a `workflows/<meno>.yml|yaml` (nie pokyny pre Copilot ani lokálne akcie mimo kontroly);
- konfigurácia Wranglera len v `wrangler.jsonc` a `packages/verejna/wrangler.jsonc` – `wrangler.json` či `.toml` by Wrangler uprednostnil a kontrola by čítala iný súbor;
- **len bežné súbory** (režim `100644`, `100755` v indexe – `git ls-files -s` – aj podľa `lstat` na disku): symbolický odkaz (`120000`) by Wrangler pri statike nasledoval a verejne nahral cieľ (napr. `/proc/self/environ`); podmodul (`160000`) je kód mimo revízie.

**Čo sa číta:** `wrangler.jsonc`, workflowy a `.gitattributes` ako **blob z indexu gitu** (to číta GitHub a s pravidlom nižšie aj Workers Builds), a ak sa pracovná kópia líši, aj tá. Prísne UTF-8; BOM kdekoľvek, riadiace a formátovacie znaky (bidi, nulová šírka), U+0085, U+2028/2029 a medzery okrem bežnej sú chyba – YAML a JSONC ich čítajú inak (preto ani NBSP v komentároch).

**`.gitattributes`** smie mať len `text`, `-text`, `text=auto`, `binary`, `eol=lf`, `eol=crlf`. Nie `working-tree-encoding`, `filter`, `ident`, `diff`, `merge` ani makrá – pracovná kópia (číta ju Wrangler) či zobrazenie v revízii by sa líšili od blobu.

**2. `wrangler.jsonc` (P0-6)** – vlastný čítač JSONC: presne JSON + komentáre `//` a `/* */` (ich znaky v reťazcoch sú text). Koncová čiarka, duplicitný kľúč, `__proto__` a hĺbka nad 20 sú chyba, aby kontrola a Wrangler nikdy nevideli iný obsah. Potom:
- `workers_dev`, `preview_urls`, `send_metrics` výslovne `false`;
- kľúč `cache` nikde (Workers Cache by portálom vymieňal stránky, Z1);
- kľúče najvyššej úrovne, v `assets` a v položkách `routes` len z bieleho zoznamu podľa dnešných súborov; brána bez `main`, `vars`, `r2_buckets` a `limits` (ADR-0013). Neznámy kľúč (`env`, `kv_namespaces`, `d1_databases`…) je chyba;
- `name` a `assets.directory` pripnuté presne (`prometeum-pripravujeme` + `./site`, `prometeum-verejna` + `../../site`; nie `site/` ani `./.git`); `routes` len dnešné hodnoty – brána bez nich alebo `prometeum.app` (vlastná doména), verejný Worker `*.prometeum.app/*` so `zone_name`; `limits` len `{ "cpu_ms": 50 }` vo verejnom Workeri (P0-11, pripravené);
- väzby: `assets.binding` len `ASSETS`; `vars` len `PLATFORM_DOMAIN` (reťazec, verejný Worker); R2 len `{ "binding": "ZVEREJNENE", "bucket_name": "prometeum-tlac", "jurisdiction": "eu" }` vo verejnom Workeri – pripravené pre krok 3 (ADR-0016), nič iné;
- `run_worker_first`: brána nikdy; verejný Worker výslovne `true` (dnes) alebo `["/*", "!/assets/*", "!/favicon.svg"]` (krok 3, P0-5) – vynechaný je chyba.

**3. Workflowy (P2-2)** – `.github/workflows/*.yml|yaml` bez knižnice YAML, riadok po riadku. Rozpozná len malú podmnožinu (mapy odsadené medzerami, položky `- `, jednoduché hodnoty, `[a, b]`, `run: |`); **všetko ostatné je chyba** – kotvy, aliasy, značky, `{}`, `---`, tabulátor, pokračovanie riadka, duplicitný kľúč, nerovnaké odsadenie, `\` v úvodzovkách (`\x24` by vytvoril výraz):
- spúšťače len `pull_request`, `push` s `branches: [main]`, `schedule`, `workflow_dispatch`, bez ďalších volieb; `pull_request_target`, `workflow_run`, `issue_comment` a ostatné nie;
- `permissions` povinné pre workflow a všade presne `contents: read` – nikdy `write`, `id-token` ani `read-all`;
- `uses:` len pripnuté na 40-znakové SHA; lokálne akcie `./…` (a súbory `action.yml`) nie – ich kroky by táto kontrola nečítala; `actions/cache` zakázané, voľby s „cache“ v `with:` len `false`;
- kľúče jobov a krokov len zo zoznamu (napr. bez `if`, `shell`, `container`); `runs-on` len hostované runnery GitHubu;
- výraz `${{ }}` v `run:` nikdy (hodnota ide cez `env:`), inde len `github.ref`, `github.sha`, `github.workflow`, `github.event_name` – nikdy `github.event.*`, `github.head_ref`, `inputs` ani výstupy krokov.

Je to **druhá vrstva**. Prvá: nastavenia GitHubu (PV-5 – vynútené SHA a zoznam akcií, schvaľovanie workflowov z forkov, token len na čítanie, blok `pull_request_target`) a revízia R3 Strážcom. `zizmor` a pod. smie Strážca spustiť mimo repozitára (kruh 3).

**4. Vlastníctvo:** CODEOWNERS dopĺňa `/CLAUDE.md`, `/.gitattributes`, `/packages/verejna/wrangler.jsonc` a `/.github/CODEOWNERS`; `CLAUDE.md`, `.gitattributes` a konfigurácie nástrojov sú trieda R3 (`CLAUDE.md`, kap. 3).

**5. Testy:** `test/check-policy.test.mjs` (`node:test`) – každé pravidlo má prípad „prejde“ a „zlyhá“, dnešný repozitár prejde, dlhé nepriateľské vstupy skončia v časovom limite a `check-policy.mjs` nad dočasným repozitárom s podvrhmi zlyhá (T34).

## Alternatívy
- **Knižnice** (`yaml`, `jsonc-parser`, `actionlint`, `zizmor`) v CI: odmietnuté – kontrola beží pred inštaláciou a závislosť je kruh 3 (ADR-0003).
- **Len menovitý zoznam ciest:** odmietnuté – zaostane za novými nástrojmi.
- **Len nastavenia GitHubu:** nekontrolujú `wrangler.jsonc` ani súbory nástrojov a menia sa mimo revízie.

## Dôsledky
+ Podvrhnutý `.claude/settings.json`, `.vscode/tasks.json`, `pull_request_target`, `actions/cache`, `workers_dev: true`, `cache` či neznáma väzba zhodia CI.
+ Pravidlá sú čisté funkcie s testami; nový nástroj je zakázaný, kým ho niekto výslovne nepovolí.
− Nový nástroj, kľúč workflowu, spúšťač či väzba = zmena `scripts/retazec.mjs` a tohto ADR (R3).
− Nesledované súbory (napr. vlastné `.vscode/`) zhodia aj lokálny `pnpm run check` – zámerne.
− Čítač YAML pozná len podmnožinu; platný, ale neobvyklý workflow odmietne.
− Väzba R2 vie aj zapisovať (Z16): výnimku `ZVEREJNENE` použiť až so zákazom `put`, `delete` a `list` v kóde (P0-3, ADR-0016).

## Otvorené otázky
- **Týždenná kontrola všetkých vetiev (P2-3):** zakázané cesty a commity „chore: update config“ od „claude“. Naše commity majú tiež autora Claude – rozlišovať podľa správy a zmenených ciest. Riešime neskôr.
- **Záplaty do 72 h (P2-5):** výnimka zo 7-dňového `minimumReleaseAge` cez ADR a Strážcu; zvážiť lockfily workflowov GitHubu. Riešime neskôr.
- **Aktuálna vetva pred zlúčením:** Workers Builds nasadzuje `main` bez čakania na CI. Nastavenie GitHubu „vyžadovať aktuálnu vetvu pred zlúčením“ zaručí, že CI bežalo nad presne tým, čo sa nasadí – rieši vlastník.
- Prah pokrytia v `package.json` nezahŕňa `scripts/` (dnes 100 % zvlášť) – pri najbližšej zmene `package.json`.

## Dodatok 2026-12-22 – revízia Fable, krok 3
*English: Exact allow-lists replace patterns that could be bypassed: the whole `.gitattributes`, files in `site/`, root dependencies, CI actions (name and commit) and commands. The checks still cannot protect themselves from the PR that changes them.*

Revízia našla cesty, ktoré boli „mimo zoznamu“. Kde sa predtým hľadal zakázaný tvar, je teraz presný zoznam schváleného. Pri rozpore s textom vyššie platí dodatok.

**Čo kontrola nevie (N1).** Beží z vetvy PR, takže PR, ktorý zmení `scripts/`, `test/` alebo `.github/`, ju vie vypnúť. `scripts/citlive-cesty.mjs` také zmeny vypíše na začiatku behu ako upozornenie – **nie je to ochrana**, umlčí ho ten istý PR. Riešením sú nastavenia GitHubu a revízia: [docs/prevadzka/github.md](../prevadzka/github.md).

1. **`.gitattributes` (N2)** – celý súbor znak po znaku. `binary` a `-text` len pre `*.png`, `*.jpg`, `*.woff2`; pri `scripts/*.mjs` by zmenu v revízii skryli. Zakázané atribúty z bodu 1 platia ďalej.
2. **Cesty (N3, N4, N11, N15)** – `pnpm-workspace.yaml` a `pnpm-lock.yaml` len v koreni, `pnpmfile` nikde; `package.yaml` a `package.json5` nikde, každý `packages/<meno>/` má `package.json`; súbory s kľúčmi (`.pem`, `.key`, `.env`, `.p12`…) nikde; len viditeľné ASCII bez `\ : * ? " < > |`. Riadiace znaky sa vo výpise kódujú.
3. **Koreňový `package.json` a lockfile (N5)** – biely zoznam polí, presný `packageManager`, `engines` a závislosti s verziami; `resolutions`, `overrides`, `pnpm` v žiadnom `package.json`. V `pnpm-lock.yaml` len register npm s odtlačkom sha512 (nie `tarball:`, git, priečinok, adresa).
4. **Poradie v CI** – `check-policy.mjs --staticke` beží pred `pnpm/action-setup`, lebo tá podľa `packageManager` sťahuje a spúšťa pnpm. Celá politika beží potom, ešte pred inštaláciou.
5. **`site/` (N6)** – presný zoznam súborov; v `assets/` len `meno.<hash>.css|svg|woff2`. `_redirects`, `_worker.js`, `.assetsignore` nikdy. Číta sa zoznam z gitu aj disk (`check-site.mjs`), lebo Wrangler nahráva disk.
6. **Workflowy (N14)** – akcie len z `ACTIONS`: meno **a** SHA **a** voľby `with:` (`persist-credentials: false` povinné, `node-version` presná). SHA samo nestačí, GitHub podľa neho nájde aj commit z forku. `run:` len príkazy z `COMMANDS` znak po znaku – zoznam zakázaných slov (`curl`, `npx`) by sa dal obísť zápisom. `env:` len `WRANGLER_SEND_METRICS`. `dependabot.yml` presne v schválenom tvare.
7. **Kód (N10)** – `eval`, `Function`, `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `write(ln)` a `.constructor` sa hľadajú v tokenoch lexera, aj v hranatých zátvorkách, v konštantách zložených cez `+` a ako prezývky. `tsconfig*.json` cez čítač JSONC: základ presne, balíky len `extends` na základ, `include` a dve voľby.
8. **Tajomstvá (N11)** – vzory súkromných kľúčov a bežných tokenov vo všetkých súboroch. Druhá vrstva za push protection GitHubu; hodnota sa nevypisuje.
9. **R2 len na čítanie (N9, K1-N8)** – sprísňuje ADR-0016, bod 8: `put` a `delete` v celom `verejna/src` okrem Cache API a pamäte izolátu v `podavanie.ts`; importy len zo `src/`, `portaly/register.json` a `@prometeum/*`; `index.ts` nevyváža nič okrem `vytvorWorker`; meno cache `prometeum-tlac-…` smie byť v kóde balíkov (okrem testov) len v `packages/verejna/src/`, číslo verzie kontrola neobmedzuje (núdzové stiahnutie obsahu). **Naďalej to nie je bezpečnostná hranica.**
10. **`wrangler.jsonc` (K1-N6)** – `observability` vo verejnom Workeri presne: hlásenia kódu áno, `invocation_logs` a trasovanie nie, `redact_query_string` áno.
11. **CODEOWNERS (N13)** – celá trieda R3; test porovnáva zoznam so súbormi aj s `citlive-cesty.mjs`.

**Doplnenie po kontrole (O-1 až O-4).**
- **Skripty (k bodu 3)** – v každom `package.json` presne schválené mená **aj texty** (`SCRIPTS` v `scripts/baliky.mjs`); `package.json` mimo zoznamu je chyba. CI spúšťa skripty menom, preto samo meno nestačí.
- **Lockfile (k bodu 3)** – popri tvare riadkov aj SHA-256 celého súboru (`LOCKFILE_SHA256`). Každá jeho zmena je tak aj zmenou `scripts/` (R3); chyba vypíše novú hodnotu a postup.
- **Cesty (k bodu 2)** – nikde súbory iných správcov balíkov: `yarn.lock`, `package-lock.json`, `npm-shrinkwrap.json`, `bun.lock`, `bun.lockb`, `bunfig.toml`, `deno.json`, `deno.jsonc`, `deno.lock`; `.yarnrc*` a `.pnp.*` zachytí pravidlo bodky. Iný správca by `pnpm-workspace.yaml` nečítal.
- **Kód (k bodu 7)** – aj `setHTMLUnsafe`, `parseHTMLUnsafe`, `createContextualFragment`, `parseFromString`, `srcdoc` (vlastnosť, atribút), `setTimeout` a `setInterval` s textom a dynamický `import()` vo všetkých `packages/*/src`; výnimkou sú dve presné volania v laboratóriu, ktoré beží len v Node.js. Hranicou ostáva CSP.

**Čítač R2 (tretí Worker, ADR-0016, bod 8).** Zoznamy sa rozšírili, žiadne pravidlo sa neuvoľnilo.
- **Konfigurácia (k bodu 2 rozhodnutia)** – `packages/citac/wrangler.jsonc` je tretí povolený súbor: meno `prometeum-citac`, vstup `src/index.ts`, jediná väzba R2 `prometeum-tlac` (EÚ), `limits.cpu_ms` 50 a `observability` ako vo verejnom Workeri. `routes`, `assets`, `vars`, `services` a každý iný kľúč je chyba – čítač nesmie mať adresu.
- **Kód (k bodu 9)** – jediný súbor `src/index.ts`; väzba sa použije raz, presne ako `this.env.ZVEREJNENE.get(kluc)`; trieda má len metódy `fetch` a `get`, lebo každá ďalšia by sa dala zavolať cez väzbu služby (preto ani `static`, `prototype` či dekorátor); importy len `WorkerEntrypoint` a jadro.
- **CI (k bodu 6)** – typy a `deploy --dry-run` aj pre čítač, príkazy doplnené do `COMMANDS`.
- **Verejný Worker (k bodu 2 rozhodnutia a k bodu 9)** – `r2_buckets` smie mať **len čítač**, inde je chybou aj prázdny zoznam. Verejný Worker má presne `services: [{ "binding": "CITAC", "service": "prometeum-citac" }]`; v kóde len `env.CITAC.get(…)` v `src/index.ts`, meno ani typ väzby R2 nikde. Posledný „−“ v Dôsledkoch vyššie (väzba R2 vie aj zapisovať) sa ho už netýka.

**Dôsledky.** + Čo nie je v zozname, neprejde, nech je zapísané akokoľvek. − PR od Dependabota je červený, kým sa SHA nedoplní do `ACTIONS`; nová verzia Wranglera, pnpm či Node.js mení aj zoznam a odtlačok lockfile, nový skript aj `SCRIPTS`. − `write` a `Function` sú zakázané aj tam, kde by boli neškodné (`writer.write()`, typ `Function`); výnimka je zmena `scripts/kod.mjs`. − Meno poskladané až za behu zdrojová kontrola neuvidí.
