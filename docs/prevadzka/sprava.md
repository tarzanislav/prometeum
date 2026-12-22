# Správa portálu – čo nastaví vlastník a kedy
*English: Step-by-step list for the owner: security keys, what to set up before and after each pull request, regular backups, and what to do in an emergency. No secrets, addresses or IDs belong here.*

Správa je miesto, kde sa bude písať obsah portálov. Dostane sa do nej len ten, kto má váš účet Google **a** fyzický kľúč s PIN-om. Dôvody sú v [ADR-0021](../adr/0021-sprava-a-prihlasenie.md) a [ADR-0022](../adr/0022-databazy-zverejnenie-zalohy.md).

**Tri pravidlá**
1. PIN, kódy obnovy a tajomstvá nikomu neposielajte – ani koordinátorovi, ani na snímke obrazovky.
2. Nikdy sa neprihlasujte cez odkaz z e-mailu. Adresu správy si uložte medzi záložky.
3. Keď vás stránka žiada dotknúť sa kľúča a vy ste práve nič nepotvrdzovali, nedotýkajte sa.

Časť názvov tlačidiel je overená v dokumentácii Cloudflare (22. 12. 2026), ostatné sú písané bez prístupu do vašich účtov a môžu sa líšiť. Keď niečo nenájdete, spýtajte sa vo vlákne POMOC.

## 1. Kľúče (23. 12., asi 45 minút)

1. Kľúče si označte: **1 – bežný**, **2 – trezor**.
2. Vo Windows otvorte **Nastavenia → Účty → Možnosti prihlásenia → Kľúč zabezpečenia** a každému kľúču nastavte PIN. Pri oboch môže byť rovnaký. Pozor: po ôsmich zlých pokusoch sa kľúč zablokuje a treba ho vymazať.
3. Zaregistrujte **oba** kľúče postupne v troch účtoch:
   1. **Cloudflare:** My Profile → Authentication → Security keys.
   2. **GitHub:** Settings → Password and authentication → Security keys.
   3. **Google:** Zabezpečenie → Prístupové kľúče a bezpečnostné kľúče.
4. V každom účte stiahnite **kódy obnovy**, vytlačte ich a dajte do trezora. Z počítača ich zmažte.
5. Vyskúšajte: v anonymnom okne sa prihláste do každého účtu najprv kľúčom 1, potom kľúčom 2.
6. Až keď oba fungujú, vypnite prihlasovanie cez SMS.
7. Kľúč 2 a kódy obnovy uložte mimo domu alebo do trezora, nie k počítaču.
8. V prehliadači založte nový profil **„Správa“** bez doplnkov, bez uložených hesiel a bez AI asistenta. Používajte ho len na správu, Cloudflare a GitHub.

## 2. Čo treba pri jednotlivých krokoch

Koordinátor vám pri každom kroku pošle odkaz na PR a napíše, že je na rade. Skôr nič z tabuľky nerobte.

| Krok | Pred zlúčením PR | Po zlúčení PR |
|---|---|---|
| 1 – čítač | nič | pripojiť nový Worker `prometeum-citac` (kap. 3) |
| 2 – verejná časť | pozrieť, že krok 1 je nasadený | otvoriť knižnicu a `www` – majú vyzerať ako predtým |
| 3 – kostra správy | nastaviť Access (kap. 4) a upraviť dve pravidlá WAF | pripojiť `prometeum-sprava`, zadať dve nastavenia, **až potom** pridať DNS |
| 4a – kľúče | vytvoriť databázu `prometeum-kluce` (kap. 5) a token (kap. 3, bod 5) | pripojiť `prometeum-kluce`; počkať na zelené nasadenie |
| 4b – ľudia | **skontrolovať, že 4a je nasadený**; vytvoriť `prometeum-platforma` | prvé prihlásenie (kap. 6) |
| 5 – obsah | vytvoriť databázu portálu a bucket `prometeum-subory` (EÚ, bez verejného prístupu) | vyskúšať napísať a uložiť článok; s koordinátorom vyskúšať obnovu databázy |
| 6 – zverejnenie | vyrobiť podpisový kľúč (kap. 7) | stiahnuť prvú zálohu a vyskúšať obnovu (kap. 8) |

Medzi krokmi 2 a 3 môže prísť ručné zverejnenie časopisu – kroky sú v [ADR-0023](../adr/0023-casopis-na-webe.md), bod 8. Poradie nemeňte: Worker, ktorý volá iný Worker, sa nasadí, len ak ten druhý už existuje. Všetko sa zmestí do dnešných 5 $ mesačne. Každú zmenu v Cloudflare zapíšte do denníka v [zona.md](zona.md).

## 3. Pripojenie nového Workera

1. Cloudflare → **Workers & Pages → Create → Import a repository** → `prometeum`.
2. Meno skopírujte presne z popisu PR. V **Settings → Build** nastavte podľa PR: **Build command**, **Deploy command**, **Git branch** = `main`.
3. Vypnite **Preview builds** (buildy ostatných vetiev).
4. Po nasadení skontrolujte v **Settings → Domains & Routes**: pri čítači a kľúčoch nesmie byť **žiadna** adresa, pri správe len `sprava.prometeum.app/*`.
5. **Len pri `prometeum-kluce` a `prometeum-sprava` – vlastný token.** Bežný token nemá právo na databázy.
   1. Cloudflare → **My Profile → API Tokens → Create Token → Custom token**. Meno napríklad „Build – kľúče“.
   2. Pridajte **len** práva zo zoznamu v popise PR (úprava skriptov a D1, pri správe aj routes). Nie R2, nie „všetko“.
   3. Token skopírujte rovno do **Settings → Build → API token** daného Workera. Nikam inam ho neukladajte a nikomu neposielajte.
   4. Ak prvé nasadenie zlyhalo ešte bez tokenu, spustite ho znova (**Retry build**). Nič sa nepokazilo.
   5. Raz ročne ho vymeňte: nový vytvoriť, vložiť, starý zmazať.

## 4. Access – dvere do správy (asi 30 minút)

1. Cloudflare → **Zero Trust**. Ak sa pýta na plán, vyberte bezplatný.
2. Pridajte prihlasovanie cez **Google**. Koordinátor pripraví návod s obrázkami na vytvorenie prístupu v Google Cloud.
3. Prihlasovanie **kódom z e-mailu (One-time PIN) vypnite.**
4. Vytvorte aplikáciu typu **Self-hosted** pre `sprava.prometeum.app`, platnosť relácie 8 hodín. Rovnaký čas nastavte aj v pravidle z bodu 5, alebo ho tam nechajte prevzatý z aplikácie – pravidlo má prednosť.
5. Pravidlo **Allow** → len presné e-maily: váš a núdzový. Žiadne „všetci z domény“, žiadny **Bypass**.
6. V nastaveniach cookies zapnite **HTTP Only** (pri novej aplikácii je vypnuté), **SameSite Lax** a **Binding Cookie**.
7. Pozrite **Access controls → Access settings → Allow multi-factor authentication (MFA)**. Ak tam voľba je, zapnite ju s bezpečnostným kľúčom a v **App Launcheri** zaregistrujte oba kľúče. Ak nie je, nič sa nedeje, kľúč si vypýta správa sama.
8. Až po pripojení Workera správy (kap. 3): dve hodnoty, ktoré koordinátor pomenuje, vložte priamo do **prometeum-sprava → Settings → Variables and Secrets** ako **Secret**. Ak aplikáciu v Accesse niekedy zmažete a vytvoríte znova, jedna z nich sa zmení.

## 5. Databázy

1. Cloudflare → **Storage & databases → D1 → Create Database**.
2. Meno skopírujte z popisu PR.
3. **Data location → Specify jurisdiction** → vyberte **European Union** → **Create**. Neskôr sa to zmeniť nedá.
4. Ak voľba jurisdikcie chýba, databázu **nevytvárajte** a napíšte koordinátorovi.

## 6. Prvé prihlásenie

1. V správcovi hesiel vygenerujte náhodný text s 40 znakmi.
2. Vložte ho do **prometeum-kluce → Settings → Variables and Secrets** ako Secret s menom `KOD_OBNOVY`.
3. V profile „Správa“ otvorte `https://sprava.prometeum.app`, prihláste sa cez Google a zadajte kód.
4. Zaregistrujte kľúč 1, potom kľúč 2.
5. Secret `KOD_OBNOVY` v Cloudflare **zmažte**. Kód aj tak platí len raz.
6. Odhláste sa a skúste sa prihlásiť kľúčom 2.

## 7. Podpisový kľúč (raz, potom raz ročne)

Ak ste už zverejnili časopis ručne, máte kľúč v zašifrovanom súbore na PC. Tu vyrobíte **nový**; starý potom zmažete.

1. Na svojom PC spustite nástroj, ktorý pošle koordinátor s krokom 6. Internet nepotrebuje.
2. Dlhší text (**súkromný**) vložte rovno do **prometeum-kluce → Secrets** ako `PODPIS_KLUC`. Nikam inam si ho neukladajte – keď sa stratí, vyrobí sa nový.
3. Kratší text (**verejný**) pošlite koordinátorovi. Ten tajný nie je.

## 8. Pravidelne

- **Raz týždenne (5 minút):** Správa → **Stiahnuť zálohu** → priečinok na šifrovanom disku PC. Správa pripomenie, keď je záloha staršia ako 7 dní.
- **Raz mesačne (15 minút):** kópia zálohy na šifrovaný USB disk mimo domu. Potom **Skúška obnovy** v nástroji na PC – musí skončiť zeleným „Záloha je úplná“. Dátum zapíšte do denníka.
- **Pred zlúčením PR, ktorý mení databázu:** najprv záloha.
- **Raz za štvrťrok:** prejsť zoznam ľudí v správe aj v Accesse a odobrať tých, čo už nepracujú.

## 9. Keď sa niečo stane

**Stratil sa jeden kľúč.** Prihláste sa druhým → Správa → Kľúče → stratený **odstrániť**. Odstráňte ho aj v Cloudflare, GitHube a Google. Kúpte náhradný a zaregistrujte ho.

**Stratili sa oba kľúče.** Do účtu Cloudflare sa dostanete kódom obnovy z trezora. Kúpte nové kľúče, zaregistrujte ich a zopakujte kap. 6 – staré sa tým zablokujú.

**Mám podozrenie, že v správe je niekto cudzí.**
1. Cloudflare → `prometeum.app` → **Security → Security rules** → nové pravidlo: **Hostname equals** `sprava.prometeum.app` → **Block**. Portály bežia ďalej.
2. **Ešte v ten deň** uložte záznamy prihlásení: Zero Trust → **Logs → Access** → stiahnuť alebo odfotiť do svojho PC. Cloudflare ich po 24 hodinách zmaže.
3. Napíšte koordinátorovi. Zatiaľ nič nemažte a záznamy s adresami mu neposielajte, len povedzte, že ich máte.
4. Spolu prejdite, čo mohol zanechať: ľudia a API tokeny v Cloudflare, zoznam Workerov, pravidlá Accessu, ľudia a kľúče v správe, posledné zverejnenia.
5. Až potom odhláste všetky relácie, vymeňte tokeny buildov (kap. 3), vymeňte podpisový kľúč (kap. 7) a prípadne vráťte staršiu verziu portálu.

**Na webe je niečo, čo tam nesmie byť.** V správe **Stiahnuť obsah** a dotyk kľúča, zmena platí do 2 minút. Pri fotografii žiaka alebo inom osobnom údaji adresu najprv zablokujte pravidlom ako v bode 1 vyššie (pole **URI Path**) a napíšte koordinátorovi „Stiahni obsah hneď“ – treba zahodiť aj uložené kópie. Povedzte to hneď aj škole.

**Omylom som niečo zmazal alebo pokazil.** Kôš → **Obnoviť**, alebo pri zverejnenej stránke **Vrátiť verziu**. Až keď to nestačí, **najprv stiahnite zálohu** a napíšte koordinátorovi. Celá databáza sa dá vrátiť do 30 dní späť, no stratí sa všetko, čo ste urobili potom, a možno na to bude treba krátky návod s príkazom na vašom PC.

**Správa sa neotvára.** Portály fungujú ďalej, neponáhľajte sa. Pozrite [cloudflarestatus.com](https://www.cloudflarestatus.com/) a skúste to o hodinu. Prihlásenie nikdy neobchádzajte vypnutím Accessu.

**Odchádza kolega.** V ten istý deň ho odoberte na dvoch miestach: v Accesse a v správe.
