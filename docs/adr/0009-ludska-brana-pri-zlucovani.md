# ADR-0009: Ľudská brána pri zlučovaní – dočasne bez povinného schválenia
*English: Pull requests are opened under the owner's account, so GitHub cannot require an approval; only the owner merges, but this is a process rule, not a technical control, until Claude gets its own identity.*
- Stav: prijaté · Dátum: 2026-12-01 · Schválil: vlastník (zlúčením tohto PR) · Čiastočne nahrádza ADR-0004 a upresňuje ADR-0005

## Kontext
ADR-0004 počítal s tým, že schválenie vlastníkom (CODEOWNERS) bude technicky vynútené. Claude však PR vytvára cez prepojenie s GitHubom **pod účtom vlastníka**. GitHub nedovolí autorovi schváliť vlastný PR, takže pravidlo „aspoň 1 schválenie“ by zablokovalo každé zlúčenie. Zlúčenie do `main` zároveň znamená nasadenie do produkcie (Workers Builds).

## Rozhodnutie
- Ruleset `main` (aktívny, bez obchádzky): povinný PR, povinná kontrola „Kontroly / Checks“, zákaz force-push a mazania. **Povinných schválení je 0**, schválenie Code Owners je vypnuté.
- PR zlučuje **iba vlastník** (tlačidlo Merge). Koordinátor ani agenti PR nikdy nezlučujú, neschvaľujú a nezapínajú auto-merge (`CLAUDE.md`, pravidlo 9). Auto-merge je v repozitári vypnutý.
- **Toto pravidlo je dohoda, nie technická kontrola.** Claude má cez prepojenie práva účtu vlastníka a technicky by PR zlúčiť mohol. V histórii GitHubu sa navyše obaja zobrazujú ako ten istý účet.
- Čím sa riziko zmenšuje: každá zmena musí prejsť CI a pri triede R3 aj revíziou Strážcom; prepojenie s Claudom platí len pre tento repozitár; v Cloudflare sa nasadzuje len z `main` (náhľady vypnuté); vlastník vidí každý PR a dostáva o ňom upozornenia.
- **Čo najskôr:** dať Claudovi vlastnú identitu na GitHube bez zdieľania hesiel či tokenov (napríklad samostatná GitHub App alebo strojový účet, ktorý spravuje vlastník). Potom zapnúť 1 povinné schválenie a schválenie Code Owners. Tento ADR sa tým nahradí.

## Alternatívy
- 1 povinné schválenie a vlastník v zozname obchádzky. Odmietnuté: Claude koná pod tým istým účtom, takže by obchádzku mal tiež. Ochrana by bola rovnaká, ale nastavenie zložitejšie.
- Nechať pôvodný stav (1 schválenie). Nemožné: zlúčiť by sa nedalo nič.

## Dôsledky
+ Postup funguje hneď. CI a ochrany vetvy sú technicky vynútené, ak prepojenie Clauda nemá oprávnenie *Administration*, ktorým by sa dali meniť samotné pravidlá. Treba to overiť v nastaveniach prepojenia.
− Ľudská brána pri zlučovaní stojí na dodržiavaní pravidla. Zvyškové riziko je zmanipulovaný alebo chybný agent, ktorý by PR zlúčil sám. Pokrýva ho CI, revízia a kontrola histórie vlastníkom.
