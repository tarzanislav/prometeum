# ADR-0018: Dodávateľský reťazec v2
*English: Before install, CI rejects AI-agent, IDE and Git-hook configs (dot paths are allow-listed), checks both `wrangler.jsonc` against an allow-list (no workers.dev, previews, metrics, Workers Cache, unlisted bindings) and lints workflows conservatively (triggers, read-only token, SHA pins, no cache, no expressions in `run:`) – a second layer behind GitHub settings and review.*
- Stav: navrhnuté · Dátum: 2026-12-04 · Schválil: vlastník (zlúčením PR) · Dopĺňa ADR-0003

## Kontext
Červy v npm sa v roku 2026 šírili cez CI a nastavenia nástrojov (analýza v3, Z4 – Z6). Pri TanStacku (5/2026) `pull_request_target` otrávil vyrovnávaciu pamäť CI, z pamäte runnera ukradol token OIDC a vydal balíky s platnou provenance. ChainDrop (8/2026) spúšťal kód cez `preinstall`. Oba sa usadili v `.claude/settings.json` a `.vscode/tasks.json` – v súboroch, ktoré AI agent či editor po otvorení repozitára vykoná sám – a ChainDrop commitoval s autorom „claude“ do desiatok vetiev. Cloudflare pridal Workers Cache, ktorého kľúč nepozná hostiteľa (Z1), a väzba R2 nemá režim len na čítanie (Z16). ADR-0003 chráni inštaláciu balíkov; konfigurácie nástrojov, `wrangler.jsonc` a workflowy doteraz kontroloval len človek.

## Rozhodnutie
`scripts/check-policy.mjs` (v CI pred inštaláciou, bez závislostí) volá čisté funkcie zo `scripts/retazec.mjs`. Čo kontrola nepozná, odmietne.

**1. Zakázané cesty (P0-8)** – všetky súbory z `git ls-files` (sledované aj nové); veľkosť písmen a bodky či medzery na konci mena sa nerozlišujú (Windows, macOS):
- na hocijakej úrovni: `.claude/`, `.vscode/`, `.devcontainer/`, `.devcontainer.json`, `.idea/`, `.cursor/`, `.cursorrules`, `.gemini/`, `.codex/`, `.windsurf*`, `.mcp.json`, `*.code-workspace`, `.envrc`, `.husky/`, `.pre-commit-config.yaml`, `CLAUDE.local.md`, `AGENTS.md`, `GEMINI.md`; `CLAUDE.md` len v koreni. Pokyny pre agentov sú len v koreňovom `CLAUDE.md`, preto ani koreňové `AGENTS.md` a `GEMINI.md`;
- **cesty s bodkou len z bieleho zoznamu:** `.editorconfig`, `.gitattributes`, `.gitignore` (koreň), `.github/`, `site/.well-known/`. Nové nástroje (Zed, Kiro, Cline…) pribúdajú rýchlejšie než menovitý zoznam; zachytí aj `.gitmodules` či podvrhnutý `.wrangler/`;
- v `.github/` len `CODEOWNERS`, `dependabot.yml` a `workflows/<meno>.yml|yaml` (nie pokyny pre Copilot ani lokálne akcie mimo kontroly);
- konfigurácia Wranglera len v `wrangler.jsonc` a `packages/verejna/wrangler.jsonc` – `wrangler.json` či `.toml` by Wrangler uprednostnil a kontrola by čítala iný súbor.

**2. `wrangler.jsonc` (P0-6)** – vlastný čítač JSONC: presne JSON + komentáre `//` a `/* */` (ich znaky v reťazcoch sú text). Koncová čiarka, duplicitný kľúč, `__proto__`, hĺbka nad 20 a riadiace či formátovacie znaky (bidi, nulová šírka, U+2028) sú chyba, aby kontrola a Wrangler nikdy nevideli iný obsah. Potom:
- `workers_dev`, `preview_urls`, `send_metrics` výslovne `false`;
- kľúč `cache` nikde (Workers Cache by portálom vymieňal stránky, Z1);
- kľúče najvyššej úrovne len z bieleho zoznamu podľa dnešných súborov; brána bez `main`, `vars` a `r2_buckets` (ADR-0013). Neznámy kľúč (`env`, `kv_namespaces`, `d1_databases`…) je chyba;
- väzby: `assets.binding` len `ASSETS`; `vars` len `PLATFORM_DOMAIN` (reťazec, verejný Worker); R2 len `{ "binding": "ZVEREJNENE", "bucket_name": "prometeum-tlac", "jurisdiction": "eu" }` vo verejnom Workeri – pripravené pre krok 3 (ADR-0016), nič iné;
- `run_worker_first`: brána nikdy; verejný Worker `true` (dnes) alebo `["/*", "!/assets/*", "!/favicon.svg"]` (krok 3, P0-5).

**3. Workflowy (P2-2)** – `.github/workflows/*.yml|yaml` bez knižnice YAML, riadok po riadku. Rozpozná len malú podmnožinu (mapy odsadené medzerami, položky `- `, jednoduché hodnoty, `[a, b]`, `run: |`); **všetko ostatné je chyba** – kotvy, aliasy, značky, `{}`, `---`, tabulátor, pokračovanie riadka, duplicitný kľúč, nerovnaké odsadenie, `\` v dvojitých úvodzovkách (escape `\x24` by vytvoril výraz):
- spúšťače len `pull_request`, `push` s `branches: [main]`, `schedule`, `workflow_dispatch`, bez ďalších volieb; `pull_request_target`, `workflow_run`, `issue_comment` a ostatné nie;
- `permissions` povinné pre workflow a všade presne `contents: read` – nikdy `write`, `id-token` ani `read-all`;
- `uses:` pripnuté na 40-znakové SHA alebo lokálne `./`; `actions/cache` zakázané, voľby s „cache“ v `with:` len `false`;
- kľúče jobov a krokov len zo zoznamu (bez `if`, `defaults`, `shell`, `container`, opakovaných workflowov); `runs-on` len hostované runnery GitHubu;
- výraz `${{ }}` v `run:` nikdy (hodnota ide cez `env:`), inde len `github.ref`, `github.sha`, `github.workflow`, `github.event_name` – nikdy `github.event.*`, `github.head_ref`, `inputs` ani výstupy krokov.

Je to **druhá vrstva**. Prvá: nastavenia GitHubu (PV-5 – vynútené SHA a zoznam akcií, schvaľovanie workflowov z forkov, token len na čítanie, blok `pull_request_target`) a revízia R3 Strážcom. Nástroje ako `zizmor` smie Strážca spustiť mimo repozitára (kruh 3).

**4. Vlastníctvo:** CODEOWNERS dopĺňa `/CLAUDE.md`, `/packages/verejna/wrangler.jsonc` a `/.github/CODEOWNERS`; `CLAUDE.md` a konfigurácie nástrojov sú trieda R3 (`CLAUDE.md`, kap. 3).

**5. Testy:** `test/check-policy.test.mjs` (`node:test`) – každé pravidlo má prípad „prejde“ a „zlyhá“ a dnešný repozitár prejde (T34).

## Alternatívy
- **Knižnice** (`yaml`, `jsonc-parser`, `actionlint`, `zizmor`) v CI: odmietnuté – kontrola beží pred inštaláciou a závislosť je kruh 3 (ADR-0003); úplný parser je väčšia plocha než potrebná podmnožina.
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
- `routes`, `assets.directory` a `limits.cpu_ms` (P0-6, P0-11) zatiaľ nepripnuté – s ADR-0016 a 0017.
- Lokálne akcie `./` (obsah `action.yml`) a symbolické odkazy kontrola zatiaľ neskúma – dnes žiadne nie sú.
