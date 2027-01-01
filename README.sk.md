# Prometeum

[English](README.md) · **Slovensky**

*Miesto, kde horí Prometeov oheň poznania.*

Prometeum je otvorený, viacjazyčný vzdelávací a kultúrny portál s vlastným redakčným systémom na Cloudflare. Je určený pre školy, knižnice a všetkých zvedavých.

> **Stav: prebieha míľnik M1 (jadro platformy).** Na [prometeum.app](https://prometeum.app) je zatiaľ iba stránka „pripravujeme“. Samotná platforma sa ešte nedá používať.

## Čo bude ponúkať

- Knižnicu a kultúrny kalendár: výročia, meniny, báseň a citát dňa.
- Jednu banku otázok v mnohých podobách: živé hry do triedy (aj na projektor), testy, domáce úlohy, kartičky, pracovné listy na tlač.
- Interaktívny časopis, videotéku a lekcie ako balíčky.
- Webovú dielňu, v ktorej si žiaci postavia a odprezentujú vlastný web.
- Tvorbu kvízov s pomocou AI bez nákladov pre prevádzkovateľa. Prometeum vygeneruje prompt, používateľ ho spustí vo svojej AI a výsledok naimportuje. AI navrhuje, človek schvaľuje.
- Jazyky od začiatku: slovenčina (hlavná), čeština a angličtina. Neskôr pribudne maďarčina a poľština.

## Zásady

1. **Bezpečnosť konštrukciou.** Verejná časť nemení obsah – jej kód zverejnené stránky len číta (ADR-0016). Správa beží na oddelenej adrese za Cloudflare Access a passkey. Každý portál má vlastnú databázu. Čitatelia sa prihlasujú bez hesiel a ukladá sa čo najmenej osobných údajov.
2. **Obsah ako štruktúrované bloky, nie HTML.** Vlastný renderer všetko escapuje, takže podvrhnutý kód sa na stránku nedostane ([ADR-0001](docs/adr/0001-obsah-ako-bloky.md), [ADR-0002](docs/adr/0002-vlastny-renderer.md)).
3. **Originálny kód v troch kruhoch.** Na prvom mieste je vlastný kód. Druhý kruh tvoria webové štandardy a platforma. Tretí je malý, písomne zdôvodnený a zamknutý rozpočet overených knižníc ([ADR-0003](docs/adr/0003-tri-kruhy-a-zavislosti.md)).
4. **Rýchly, prístupný, najprv pre mobil.** Cieľom je WCAG 2.2 AA. Funguje na mobile, tablete, PC aj na projektore v triede.
5. **Každé nasadenie schvaľuje človek.** Kód píšu a kontrolujú AI agenti. Každú zmenu pred nasadením schvaľuje vlastník ([ADR-0005](docs/adr/0005-system-prace.md)).

## Dva spôsoby prevádzky (plánované)

- **A – hostovaný portál:** na adrese `<meno>.prometeum.app`, prevádzkuje ho vlastník projektu.
- **B – vlastná inštalácia:** vlastný účet Cloudflare, vlastná doména a vlastná kópia (fork) repozitára. Prevádzkovateľom a správcom údajov je potom ten, kto inštaláciu prevádzkuje. Sprievodca inštaláciou, číslované vydania a automatické migrácie dát prídu, keď bude jadro stabilné ([ADR-0007](docs/adr/0007-dva-rezimy-instalacie.md)).

## Obsah repozitára

| Cesta | Účel |
|---|---|
| `site/` | stránka „pripravujeme“ brány, vyhlásenie o prístupnosti, ochrana údajov a nahlásenie chyby (SK, CS, EN), `security.txt`, bezpečnostné hlavičky |
| `packages/jadro/` | jadro: jazyky a texty rozhrania, bloky obsahu a renderer, register portálov a smerovanie. Beží vo Workers aj v Node.js, bez závislostí |
| `packages/dizajn/` | dizajnové tokeny a témy (OKLCH s kontrolou kontrastu), základné štýly a písma; generuje `site/assets/` (`pnpm --filter @prometeum/dizajn run generuj`) ([ADR-0012](docs/adr/0012-dizajnove-tokeny-v1.md), [ADR-0014](docs/adr/0014-tema-sablony.md)) |
| `packages/tlac/` | tlač: overené údaje portálu → stránky, ktoré prešli bránou tlače, zapísané ako objekty podľa hashu a jeden manifest portálu (rozloženie bucketu R2); `scripts/tlac.ts` tlačí z priečinka do priečinka, bez siete a tokenov ([ADR-0016](docs/adr/0016-tlac-do-r2-a-verejne-citanie.md)) |
| `packages/verejna/` | verejný Worker `prometeum-verejna` pre `*.prometeum.app`: portál, presmerovanie `www` alebo jedna všeobecná 404, každá odpoveď s bezpečnostnými hlavičkami. Vytlačený portál číta zo súkromného bucketu R2 cez čítač `packages/citac/` – sám väzbu na úložisko nemá –, s cache a záložnou kópiou; brána `prometeum.app` ostáva statická ([ADR-0013](docs/adr/0013-register-portalov-a-smerovanie.md), [ADR-0016](docs/adr/0016-tlac-do-r2-a-verejne-citanie.md)) |
| `packages/citac/` | čítač `prometeum-citac`, jediný Worker s väzbou na súkromný bucket R2 `prometeum-tlac`: bez vlastnej adresy, volá ho verejný Worker cez väzbu služby a vie jedinú metódu `get(kluc)` pre vytlačené portály ([ADR-0016](docs/adr/0016-tlac-do-r2-a-verejne-citanie.md)) |
| `packages/laboratorium/` | Laboratórium Prometea: testy záťaže a útokov len na vlastné portály – zatiaľ lokálne, na skutočnom verejnom Workeri vo workerd s R2 naplneným tlačou; jediná funkcia na odoslanie s poistkou rozsahu (len loopback, bez presmerovaní), vlastný generátor záťaže, rýchla sada v `pnpm run test` a záťaž `pnpm --filter @prometeum/laboratorium run lab` ([ADR-0020](docs/adr/0020-laboratorium-prometea.md)) |
| `portaly/` | register portálov `register.json` (dáta, nie kód), CI ho overí podľa schémy |
| `ukazky/` | syntetické ukážkové portály (vstupný formát tlače) pre CI, testy a náhľady; žiadny skutočný obsah |
| `tsconfig.base.json` | spoločné prísne nastavenia TypeScriptu (len kontrola typov) |
| `scripts/` | kontroly bez závislostí, spúšťajú sa v CI: dočasná stránka (`check-site.mjs`) a politika repozitára, napr. zákaz inštalačných skriptov (`check-policy.mjs`) |
| `docs/adr/` | záznamy architektonických rozhodnutí |
| `CLAUDE.md` | pravidlá práce pre AI agentov |

Na vývoj treba Node.js 24+ a pnpm (presná verzia je v `package.json`): `pnpm install`, `pnpm run typecheck`, `pnpm run test`, `pnpm run check`, `pnpm run dev` (brána; portál: `pnpm exec wrangler dev -c packages/verejna/wrangler.jsonc --host kniznica.prometeum.app`). Nástroje opisuje [ADR-0010](docs/adr/0010-nastroje-m1.md). Typy Workera sú vygenerované, pozri `CLAUDE.md`, kap. 6.

## Bezpečnosť

Zraniteľnosti hláste neverejne podľa [SECURITY.md](SECURITY.md), nie cez verejné issues.

## Licencia

Kód: [GNU Affero General Public License v3.0 only](LICENSE) (`AGPL-3.0-only`, [ADR-0006](docs/adr/0006-licencia-agpl.md)). Kto prevádzkuje upravenú verziu ako službu na sieti, musí jej používateľom sprístupniť zdrojový kód.

Názov a logo „Prometeum“ nie sú súčasťou licencie, pozri [TRADEMARKS.md](TRADEMARKS.md).
