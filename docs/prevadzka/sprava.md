# Knižnica, časopis a správa portálu – čo urobí vlastník a kedy
*English: Step-by-step list for the owner: security keys, publishing the first portal by hand, what to set up for the admin and in which order, backups, and what to do in an emergency. No secrets, private addresses or IDs belong here.*

Najprv kľúče (kap. 1), potom knižnica a časopis (kap. 2). Správa (kap. 3 a ďalej) príde neskôr. Dôvody sú v [ADR-0021](../adr/0021-sprava-a-prihlasenie.md), [ADR-0022](../adr/0022-databazy-zverejnenie-zalohy.md) a [ADR-0023](../adr/0023-casopis-na-webe.md).

**Tri pravidlá**
1. PIN, kódy obnovy a tajomstvá nikomu neposielajte – ani koordinátorovi, ani na snímke obrazovky.
2. Nikdy sa neprihlasujte cez odkaz z e-mailu. Adresy si uložte medzi záložky.
3. Keď vás stránka žiada dotknúť sa kľúča a vy ste práve nič nepotvrdzovali, nedotýkajte sa.

Časť názvov tlačidiel je overená v dokumentácii Cloudflare (22. 12. 2026), ostatné sa môžu líšiť. Keď niečo nenájdete, spýtajte sa vo vlákne POMOC.

## 1. Kľúče a počítač

1. Kľúče si označte: **1 – bežný**, **2 – záložný**.
2. Vo Windows otvorte **Nastavenia → Účty → Možnosti prihlásenia → Kľúč zabezpečenia** a každému kľúču nastavte PIN. Po ôsmich zlých pokusoch sa kľúč zablokuje a treba ho vymazať.
3. Skontrolujte, že do **Cloudflare** a **GitHubu** sa prihlasujete vlastným heslom, **nie tlačidlom „cez Google“**. Inak by vás zablokovaný Google vymkol zo všetkého naraz. Ak nie, nastavte si tam heslo.
4. Zaregistrujte **oba** kľúče postupne v troch účtoch:
   1. **Cloudflare:** My Profile → Authentication → Security keys.
   2. **GitHub:** Settings → Password and authentication → Security keys.
   3. **Google:** Zabezpečenie → Prístupové kľúče a bezpečnostné kľúče.
5. V každom účte stiahnite **kódy obnovy**, vytlačte ich a z počítača zmažte.
6. V anonymnom okne vyskúšajte prihlásenie do každého účtu najprv kľúčom 1, potom kľúčom 2. Až potom vypnite prihlasovanie cez SMS.
7. Kľúč 2 a kódy obnovy uložte na **dve rôzne miesta**, nie k počítaču.
8. Zapnite **šifrovanie disku:** Nastavenia → Súkromie a zabezpečenie → Šifrovanie zariadenia (alebo BitLocker). Kľúč na obnovenie disku vytlačte a dajte ku kódom.
9. V prehliadači založte profil **„Správa“** bez doplnkov, bez uložených hesiel a bez AI asistenta. Používajte ho len na Cloudflare, GitHub a neskôr správu.

## 2. Knižnica a časopis na web – čo urobí vlastník

**Príprava** (koordinátor vždy napíše, že je krok na rade)
1. Dokončite kap. 1.
2. Zlúčte **PR 1** a pripojte `prometeum-citac` podľa [zona.md](zona.md), kap. 2, časť „Nový Worker `prometeum-citac`“.
3. Zlúčte **PR 2**. Otvorte knižnicu a `www` – majú vyzerať ako predtým.
4. V **Email Routing** pridajte adresu `kontakt@prometeum.app` a pošlite na ňu skúšobný e-mail.
5. Koordinátorovi napíšte, **aké meno prevádzkovateľa** má byť na webe. Zákon ho žiada. Bude natrvalo verejné, aj v histórii repozitára.
6. Zlúčte PR **Stránky platformy** (prístupnosť, ochrana údajov, nahlásenie chyby).

**Časopis na webe školy**
7. Webové PDF zo Sadzača dajte na web školy ako doteraz. V názve súboru nesmie byť meno žiaka.
8. Koordinátorovi pošlite **odkaz** na PDF a jeho **veľkosť**. Súbor samotný nikdy.

**Zverejnenie knižnice**
9. Od koordinátora dostanete náhľad. Povedzte, čo zmeniť, a skontrolujte, že nikde nie je fotka ani meno žiaka.
10. Potom dostanete dva priečinky: `1-objekty` a `2-manifest`. Prvý raz si nahrávanie s koordinátorom najprv vyskúšate na jednom súbore.
11. Cloudflare → **R2 → prometeum-tlac** (iné úložisko nie). Z `1-objekty` nahrajte priečinok `kniznica`.
12. V úložisku otvorte `kniznica` → `o`. Musia tam byť súbory s dlhými menami a ich počet musí sedieť s číslom od koordinátora. Ak je `o` inde alebo počet nesedí, nepokračujte a napíšte koordinátorovi. Na webe sa zatiaľ nič nezmenilo.
13. Až potom otvorte v úložisku priečinok `kniznica` a nahrajte doň `manifest.json` z `2-manifest`. **Vždy posledný.** Koordinátorovi pošlite snímku priečinka.
14. Keď potvrdí, zlúčte PR **Prepnutie** a počkajte na zelené nasadenie. Knižnica je na webe.
15. Na PC aj mobile prejdite všetky stránky a otvorte časopis. Čo nesedí, napíšte koordinátorovi. Zapíše aj riadok do denníka.

**Keď sa namiesto knižnice ukáže, že je dočasne nedostupná:** v úložisku nič nemažte a napíšte koordinátorovi. Pripraví PR, ktorý knižnicu vráti na „pripravujeme“. Pri ďalších zverejneniach stačí nahrať predchádzajúci `manifest.json`.

**Keď treba niečo hneď stiahnuť:** postup [Stiahnuť obsah hneď](stiahnut-obsah-hned.md). O fotkách v časopise rozhoduje škola – PDF zmaže na svojom webe a odkaz z Prometea odstránite s koordinátorom.

## 3. Správa – poradie krokov

Skôr nič z tabuľky nerobte. Worker, ktorý volá iný Worker, sa nasadí, len ak ten druhý už existuje. Všetko sa zmestí do dnešných 5 $ mesačne; každú zmenu zapíšte do denníka.

| Krok | Pred zlúčením PR | Po zlúčení PR |
|---|---|---|
| 4 – kostra správy | nastaviť Access (kap. 5), upraviť dve pravidlá WAF | pripojiť `prometeum-sprava`, zadať dve nastavenia, **až potom** pridať DNS |
| 4a – kľúče | **vlastná identita Clauda na GitHube a povinné schválenie**; skontrolovať firmvér oboch kľúčov, aspoň 5.6 (ADR-0024); databáza `prometeum-kluce` (kap. 6); token (kap. 4) | pripojiť `prometeum-kluce`, počkať na zelené nasadenie, potom mu **vypnúť automatické buildy** |
| 4b – vlastník | skontrolovať, že 4a je nasadený; databáza `prometeum-platforma` | prvé prihlásenie (kap. 7) |
| 5 – obsah | databáza portálu a bucket `prometeum-subory` (EÚ, bez verejného prístupu) | napísať a uložiť článok; s koordinátorom vyskúšať obnovu databázy |
| 6a – zverejnenie | podpisový kľúč (kap. 8) | zverejniť, stiahnuť zálohu, vyskúšať obnovu |
| 6b – prepnutie na podpis | zverejnené už správou aspoň raz | pozrieť web na PC aj mobile |

## 4. Pripojenie nového Workera

1. Cloudflare → **Workers & Pages → Create → Import a repository** → `prometeum`.
2. Meno skopírujte presne z popisu PR. V **Settings → Build** nastavte podľa PR: **Build command**, **Deploy command**, **Git branch** = `main`. **Preview builds** vypnite. Pred prvým nasadením pridajte premennú buildu `npm_config_ignore_pnpmfile` = `true`. Token vyberte `prometeum-builds`, ak bod 4 nehovorí inak.
3. Po nasadení skontrolujte **Settings → Domains & Routes**: pri čítači a kľúčoch nesmie byť **žiadna** adresa, pri správe len `sprava.prometeum.app/*`.
4. **Len `prometeum-kluce` a `prometeum-sprava`** potrebujú vlastný token, bežný nemá právo na databázy:
   1. **My Profile → API Tokens → Create Token → Custom token**, len práva z popisu PR.
   2. Token vložte rovno do **Settings → Build → API token**. Nikam inam ho neukladajte – kto ho má, vie vymeniť celý web.
   3. Ak prvé nasadenie zlyhalo ešte bez tokenu, spustite ho znova (**Retry build**).

## 5. Access – dvere do správy

1. Cloudflare → **Zero Trust**, bezplatný plán.
2. Pridajte prihlasovanie cez **Google** podľa návodu od koordinátora. Kód z e-mailu (**One-time PIN**) vypnite.
3. Vytvorte aplikáciu **Self-hosted** pre `sprava.prometeum.app`, relácia 8 hodín; rovnaký čas aj v pravidle.
4. Pravidlo **Allow** → len váš presný e-mail. Žiadne „všetci z domény“, žiadny **Bypass**.
5. Cookies: zapnite **HTTP Only**, **SameSite Lax** a **Binding Cookie**.
6. Po pripojení Workera správy vložte dve hodnoty, ktoré koordinátor pomenuje, do **prometeum-sprava → Settings → Variables and Secrets** ako **Secret**.

## 6. Databázy

1. Cloudflare → **Storage & databases → D1 → Create Database**, meno z popisu PR.
2. **Data location → Specify jurisdiction** → **European Union** → **Create**. Neskôr sa to zmeniť nedá. Ak voľba chýba, databázu nevytvárajte a napíšte koordinátorovi.

## 7. Prvé prihlásenie, nový alebo stratený kľúč

Vždy ten istý postup. **Zruší všetky doterajšie kľúče v správe**, preto majte pri sebe oba.
1. V správcovi hesiel vygenerujte náhodný text so 40 znakmi.
2. Vložte ho do **prometeum-kluce → Settings → Variables and Secrets** ako Secret `KOD_OBNOVY`.
3. V profile „Správa“ otvorte `https://sprava.prometeum.app`, prihláste sa cez Google a zadajte kód.
4. Do 15 minút zaregistrujte kľúč 1 a hneď aj kľúč 2.
5. Secret `KOD_OBNOVY` v Cloudflare **zmažte**.
6. Odhláste sa a prihláste sa kľúčom 2.

## 8. Podpisový kľúč (raz; znova len pri podozrení)

Poradie je dôležité. Opačne by portál do dňa zhasol.
1. Na PC spustite nástroj od koordinátora. Vypíše **verejný** a **súkromný** kľúč (každý je dvojica kľúčov, skopírujte ho celý; ADR-0024). Okno nechajte otvorené.
2. **Verejný** pošlite koordinátorovi. Zlúčte jeho PR.
3. Nasaďte ho: verejná časť sa nasadí sama, `prometeum-kluce` spustite ručne. Počkajte na obe zelené.
4. Až teraz vložte **súkromný** do **prometeum-kluce → Secrets** ako `PODPIS_KLUC`. Potom okno zavrite, nikam si ho neukladajte.
5. Zverejnite každý portál. Pri výmene potom zlúčte PR, ktorý odoberie starý kľúč.

## 9. Pravidelne

- **Po každom zverejnení** ponúkne správa **Stiahnuť zálohu**. Uložte ju na šifrovaný disk.
- **Raz za štvrťrok a pred každou zmenou databázy:** skúška obnovy v nástroji na PC, musí skončiť „Záloha je úplná“. Vtedy aj kópia na šifrovaný USB disk mimo domu. Dátum do denníka.

## 10. Keď sa niečo stane

**Stratil sa kľúč.** V ten istý deň ho odoberte na **štyroch miestach**: Cloudflare, GitHub, Google a správa (Kľúče → odstrániť, potvrdíte druhým). Keď kúpite náhradný, skontrolujte firmvér (aspoň 5.6) a zopakujte kap. 7.

**Stratili sa oba kľúče.** Do účtu Cloudflare sa dostanete kódom obnovy. Kúpte nové (firmvér aspoň 5.6), zaregistrujte ich (kap. 1) a zopakujte kap. 7.

**Google nejde alebo mi zablokoval účet.** Portály bežia. Ak správu súrne potrebujete, napíšte koordinátorovi: v Zero Trust dočasne zapnete prihlásenie kódom z e-mailu, potom ho vypnete. Kľúč si správa vypýta aj tak.

**Mám podozrenie, že je v správe alebo v počítači niekto cudzí.**
1. Z iného zariadenia: Cloudflare → `prometeum.app` → **Security → Security rules** → **Hostname equals** `sprava.prometeum.app` → **Block**. Portály bežia ďalej.
2. **Ešte v ten deň** uložte záznamy: Zero Trust → **Logs → Access**. Po 24 hodinách zmiznú. Koordinátorovi ich neposielajte.
3. Napíšte koordinátorovi. Zatiaľ nič nemažte.
4. Spolu prejdite Workery, API tokeny, pravidlá Accessu, kľúče, posledné zverejnenia a zlúčené PR.
5. Potom vymeňte **všetky** tokeny buildov, podpisový kľúč (kap. 8) a kľúče v správe (kap. 7) a odhláste všetky relácie.

**Na webe je niečo, čo tam nesmie byť.** V správe **Stiahnuť obsah** a dotyk kľúča. Pri fotke alebo osobnom údaji najprv zablokujte adresu podľa [Stiahnuť obsah hneď](stiahnut-obsah-hned.md), krok 1.

**Niečo som zmazal alebo pokazil.** Kôš → **Obnoviť**, alebo staršia verzia. Až keď to nestačí, stiahnite zálohu a napíšte koordinátorovi – celá databáza sa dá vrátiť do 30 dní späť.

**Správa sa neotvára.** Portály fungujú, neponáhľajte sa. Skúste to o hodinu. Access nikdy nevypínajte.
