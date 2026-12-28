# GitHub – želaný stav nastavení
*English: What the owner should switch on in the GitHub settings, because no check inside the repository can protect itself from the pull request that changes it. Items marked “verify” were written without access to the settings.*

**Prečo:** kontroly v repozitári (`scripts/`, `test/`, `.github/`) bežia pri PR z tej istej vetvy, ktorú majú posúdiť. PR, ktorý kontrolu vymaže alebo oslabí, má preto zelené CI (revízia Fable, krok 3, nález N1). V repozitári sa to vyriešiť nedá – len nastaveniami GitHubu a človekom, ktorý zmenu uvidí.

CI na začiatku behu vypíše upozornenie **„Zmenené citlivé cesty“**. **Je to pomôcka, nie ochrana:** píše ho skript z tej istej vetvy, takže ho zlý PR vie umlčať. Chýbajúce upozornenie nič nedokazuje.

Nastavuje len vlastník vo vlákne INŠTALÁCIA. Tento zoznam vznikol **bez prístupu k nastaveniam**: stĺpec „Overiť“ hovorí, čo treba v rozhraní potvrdiť – názvy a dostupnosť sa mohli zmeniť. Nikdy sem nepatria tokeny, ID ani e-mailové adresy.

## 1. Pred každým zlúčením (hneď, bez nastavovania)

1. Otvor **Files changed** a pozri, či sa mení `scripts/`, `test/`, `.github/`, `.gitattributes`, `package.json` alebo `pnpm-*` – priamo v zozname súborov, nie podľa upozornenia.
2. Ak áno, zlúč až po revízii Strážcu (trieda R3), aj keď je CI zelené.
3. „Binary file not shown“ pri textovom súbore = nezlučovať.
4. V zozname kontrol musí byť **Kontroly / Checks** ukončená, nie preskočená.

## 2. Nastavenia

| # | Kde | Želaný stav | Prečo | Overiť |
|---|---|---|---|---|
| 1 | Settings → Rules → Rulesets → `main` | PR povinný, zákaz force-push a mazania, bez výnimiek (bypass) | ADR-0009 | či je ruleset aktívny a zoznam výnimiek prázdny |
| 2 | tamže, povinné kontroly | „Kontroly / Checks“, zdroj **GitHub Actions**, vetva pred zlúčením aktuálna | inak by kontrolu mohla nahlásiť iná aplikácia alebo by bežala nad starým `main` | či sa dá zvoliť zdroj |
| 3 | tamže, **Require workflows to pass** | workflow z `main`, nie z vetvy PR | jediné nastavenie, ktoré rieši N1 priamo | či je dostupné pre osobný účet; podľa nás len pre organizácie |
| 4 | tamže, **Code Owners** | zapnúť 1 schválenie a schválenie Code Owners | zoznam v `.github/CODEOWNERS` dnes nič nevynucuje | **až po** vlastnej identite Clauda (ADR-0009), inak sa nedá zlúčiť nič |
| 5 | Settings → Code security | Secret scanning a **Push protection** zapnuté | zastaví tajomstvo skôr, než sa zverejní; naša kontrola beží až potom | či sú obe zapnuté |
| 6 | Settings → Actions → General | len vybrané akcie (`actions/checkout`, `actions/setup-node`, `pnpm/action-setup`) a povinné celé SHA | zoznam platí aj pre PR, ktorý zmení `scripts/retazec.mjs` | či je voľba pre SHA dostupná |
| 7 | tamže, PR z forkov | schválenie behu pre všetkých externých prispievateľov | cudzí kód sa v CI nespustí sám | presný názov voľby |
| 8 | tamže, Workflow permissions | len čítanie; Actions nesmú vytvárať ani schvaľovať PR | token bez zápisu | – |
| 9 | Settings → General | auto-merge vypnutý | zlučuje len vlastník | – |
| 10 | Settings → GitHub Apps, prepojenie Clauda | len tento repozitár, bez oprávnenia **Administration** a **Secrets** | s Administration by sa dali zmeniť tieto pravidlá | zoznam oprávnení aplikácie |

**Poradie:** 5, 6, 7 a 8 hneď (≈ 10 min) → kontrola 1, 2, 9 a 10 → vlastná identita Clauda → 4. Ak bod 3 dostupný je, má prednosť pred všetkým ostatným.

## 3. Keď sa CI zastaví na schválenom zozname

Zoznamy v `scripts/` sú presné zámerne. Nie je to porucha:

- **PR od Dependabota** s novým SHA akcie je červený, kým sa nezmení `ACTIONS` v `scripts/retazec.mjs`. Strážca porovná SHA so značkou v pôvodnom repozitári akcie – GitHub podľa SHA nájde aj commit z cudzieho forku.
- **Nová verzia nástroja** (`package.json`) mení aj `ROOT_DEPENDENCIES` či `PACKAGE_MANAGER` v `scripts/baliky.mjs`; zmena `pnpm-lock.yaml` aj `LOCKFILE_SHA256` (hodnotu vypíše chyba) a zmena skriptu aj `SCRIPTS` tamže.
- **Bezpečnostné vydanie Node.js 24:** presnú verziu v `ci.yml` treba zvýšiť ručne, Dependabot ju nemení.
