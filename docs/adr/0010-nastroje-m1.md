# ADR-0010: Nástroje a štruktúra kódu pre M1
*English: A pnpm workspace with a dependency-free core package; TypeScript 7 for type checking only; tests on the built-in `node:test` runner instead of Vitest; translation completeness enforced by types and tests.*
- Stav: navrhnuté · Dátum: 2026-12-02 · Schválil: vlastník (zlúčením PR)

## Kontext
M1 stavia jadro platformy (bloky, renderer, register portálov, zverejňovanie). Potrebujeme kontrolu typov, testy s meraním pokrytia a kontrolu úplnosti prekladov v CI – s čo najmenším počtom závislostí (ADR-0003). Stav k 2. 12. 2026: TypeScript 7.0.2 (natívny prepis, júl 2026), Vitest 5.1.2, ale `@cloudflare/vitest-pool-workers` 0.23.0 podporuje len Vitest 4 a so sebou ťahá vlastný Wrangler 4.124.0, alfa verziu Miniflare, zod a esbuild.

## Rozhodnutie
- **Monorepo cez pnpm workspaces** (`packages/*`). Prvý balík `@prometeum/jadro`: jazyky, texty rozhrania, neskôr bloky, renderer a typografia. Jadro **nemá závislosti** a pozná len ECMAScript (`lib: es2024`, bez DOM a bez Node.js), takže rovnaký kód beží vo Workers, v Node.js aj v prehliadači. Ďalšie balíky (verejná časť, správa) pribudnú s Workermi v M1.
- **TypeScript 7.0.2 len na kontrolu typov** (`noEmit`). Prísny režim a navyše `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, `noPropertyAccessFromIndexSignature` a ďalšie (`tsconfig.base.json`). Povolená je len syntax, ktorú možno vymazať (`erasableSyntaxOnly` – bez `enum`, `namespace` a parametrových vlastností). Node.js spúšťa `.ts` priamo (odstránenie typov), Workery zostavuje Wrangler. Importy majú príponu `.ts`.
- **Testy cez vstavaný `node:test`** (kruh 2 – platforma), nie Vitest. Pokrytie meria Node.js a CI zlyhá pod hranicou: riadky a funkcie ≥ 90 %, vetvy ≥ 85 % (spolu pre `packages/*/src`). Test `test/moduly.test.mjs` načíta každý modul, aby v meraní nechýbali súbory bez testov.
- **Žiadny kód pri inštalácii:** `ignoreScripts: true` v `pnpm-workspace.yaml` – `allowBuilds` a `strictDepBuilds` sa nevzťahujú na skripty balíkov workspace (nález Strážcu). `scripts/check-policy.mjs` v CI (ešte pred inštaláciou) overí politiku tak, ako ju vidí samotný pnpm (`pnpm config get`), povolí len vymenované skripty v každom `package.json` a odmietne súbory `pnpmfile` a `.npmrc`, cudzie závislosti v balíkoch (patria do koreňa), chýbajúci `typecheck` a obchádzanie izolácie jadra (`/// <reference>`, zmena `lib`/`types`, `@ts-ignore`, `@ts-expect-error`). CI inštaluje s `--config.ignore-scripts=false`, aby `strictDepBuilds` ďalej hlásil nové balíky so skriptami. Každý `package.json`, `tsconfig*.json` a `scripts/` sú trieda R3.
- **Typy Node.js** (`@types/node` 24.19.2) len pre testy a skripty. Sú to iba typy, do produkcie nejdú. Jadro ich nevidí.
- **Úplnosť prekladov:** slovenský katalóg určuje kľúče. Český a anglický katalóg musia mať presne tie isté kľúče (kontroluje TypeScript – `satisfies Catalog`) a test overí, že texty nie sú prázdne, majú rovnaké zástupné symboly `{$meno}` (tvar MessageFormat 2) a v slovenčine a češtine základnú typografiu („…“, –).
- **Neskôr, každé s vlastným rozhodnutím:** testy Workerov cez Miniflare z Wranglera (už je v strome závislostí) a typy Workers cez `wrangler types` namiesto `@cloudflare/workers-types` (M1-4); end-to-end, prístupnosť a matica prehliadačov cez Playwright + axe-core (len vývoj).

## Alternatívy
- **Vitest 5 + `@cloudflare/vitest-pool-workers`:** zatiaľ nekompatibilné (balík Cloudflare podporuje len Vitest 4), druhá kópia Wranglera a alfa Miniflare. Odmietnuté teraz, prehodnotíme pri testoch Workerov.
- **Vitest 4:** staršia línia a desiatky balíkov navyše len kvôli testom. Odmietnuté.
- **TypeScript 5.9 (JavaScriptová verzia):** výrazne pomalší, rovnaké riziko závislostí. Odmietnuté.
- **Bez kontroly typov (len JavaScript):** viac chýb v bezpečnostne citlivom kóde (renderer, oprávnenia). Odmietnuté.

## Dôsledky
+ Pribudli len 2 vývojové závislosti (TypeScript s binárkou pre platformu a typy Node.js); testovací rámec nepotrebujeme. Žiadne inštalačné skripty.
+ Rýchla kontrola typov (natívny kompilátor) aj testy, rovnaký kód v každom prostredí.
− `node:test` neemuluje prostredie Workers: jadro preto zostáva nezávislé od prostredia a Workery sa budú testovať cez Miniflare.
− Zmena verzie TypeScriptu alebo Node.js môže priniesť nové chyby typov – aktualizuje agent A podľa politiky ADR-0003.
