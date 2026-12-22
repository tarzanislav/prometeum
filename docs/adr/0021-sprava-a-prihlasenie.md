# ADR-0021: Správa a prihlásenie
*English: The admin is a separate Worker on `sprava.` behind Cloudflare Access with our own JWT check; hardware keys and the signing key live in a second, address-less Worker; every request passes one deny-by-default gate, and publishing needs a touch of the key bound to exactly what is being published.*
- Stav: navrhnuté, čiastočne nahrádza [ADR-0003](0003-tri-kruhy-a-zavislosti.md) (overenie WebAuthn: vlastný kód namiesto knižnice), dopĺňa ADR-0017 (výnimky WAF pre `sprava.`) · Dátum: 2026-12-22 · Schválil: vlastník (zlúčením PR)

## Kontext
Obsah portálov zatiaľ nemá kto bezpečne zapísať: ADR-0016 čaká na správu (M1-6). Správa je najcennejší cieľ – kto ju ovládne, píše v mene školy. Analýza v3 (P1-1 – P1-7) určila hranice: Access vie overiť druhý faktor len pri niektorých poskytovateľoch (nie Google ani GitHub), portály a správa sú „same-site“, väzba R2 vždy vie aj zapisovať. Vlastník má dva kľúče Yubico Security Key C NFC (FIDO2) a nie je programátor. Databázy, zverejnenie, podpis, zálohy a plán PR sú v [ADR-0022](0022-databazy-zverejnenie-zalohy.md). Trieda R3. Údaje o Cloudflare sú overené v dokumentácii 22. 12. 2026 (odkazy na konci); značka **(O2)** = ešte otvorené.

## Rozhodnutie
**1. Tri nové Workery, každý s najmenšími právami.** Vlastný balík, `wrangler.jsonc` aj prepojenie Workers Builds, nasadenie len z `main`; `workers_dev`, `preview_urls`, `send_metrics` = `false`; záznamy ako verejná časť (len kódy chýb).

| Worker | Adresa | Väzby | Čo nevie |
|---|---|---|---|
| `prometeum-sprava` | route `sprava.prometeum.app/*` | D1 platformy a každého portálu, R2 `prometeum-tlac` a `prometeum-subory`, služba `KLUCE`, `ASSETS` | podpísať manifest, pridať kľúč |
| `prometeum-kluce` | žiadna | D1 `prometeum-kluce`; tajomstvá `PODPIS_KLUC`, `KOD_OBNOVY` | R2, obsah, e-maily, sieť |
| `prometeum-citac` | žiadna | R2 `prometeum-tlac` | čokoľvek okrem `get` (ADR-0022, bod 5) |

- **Zapisuje len správa.** Von volá jedinú adresu – kľúče Accessu. Žiadne KV, fronty ani Cache API. Worker bez adresy je dostupný len cez väzbu služby; tá nič nestojí navyše. **Cieľ väzby musí byť nasadený skôr** než ten, kto ho volá, inak nasadenie zlyhá – určuje to poradie PR. Každá výnimka z volania = zlyhanie cieľa, nikdy nie súhlas.
- **Nastavenia Accessu** (`ACCESS_ISSUER`, `ACCESS_AUD`) zadá vlastník ako tajomstvá Workera: nie sú tajné, ale nepatria do verejného repozitára a nasadenie ich neprepíše **(O2)**. Chýbajú → 503 na všetko.
- **DNS** `AAAA sprava 100::` až keď je Access nastavený. Bez route by meno obslúžila verejná časť všeobecnou 404.
- **WAF (ADR-0017)** – nové znenie pravidiel; `/cdn-cgi/` patrí Cloudflaru a návrat z prihlásenia Accessu by pravidlo 2 mohlo zablokovať. Dokumentácia to nerieši, výnimka je preto opatrná: za touto cestou nie je náš kód. Na poradí WAF a Accessu nestaviame **(O3)**:
  1. `(not http.request.method in {"GET" "HEAD"} and not starts_with(http.request.uri.path, "/cdn-cgi/") and not (http.host eq "sprava.prometeum.app" and http.request.method eq "POST"))`
  2. `((len(http.request.uri.path) > 256 or len(http.request.uri.query) > 512) and not starts_with(http.request.uri.path, "/cdn-cgi/"))`

**Keď správa nejde,** verejná časť to nespozná: číta len vytlačené objekty. **Keď je napadnutá,** nevie bez dotyku kľúča podpísať nový manifest, nepodpísaný verejná časť odmietne a skript zastaví CSP. Vie však obsah zmazať (kópia ≤ 24 h, potom 503; obnova v ADR-0022, bod 8) a človeku pri dotyku ukázať niečo iné, než podpisuje. Prvá pomoc: pravidlo WAF, ktoré zablokuje `sprava.`.

**2. Prihlásenie = Access + kľúč.**
- **Access** chráni celý hostiteľ, bez výnimiek a pravidiel Bypass. Politika Allow vymenúva presné e-maily. Jediný poskytovateľ Google, **kód e-mailom vypnutý**, žiadne servisné tokeny. Relácia 8 h (v aplikácii aj v politike – politika má prednosť), cookie HttpOnly (pri novej aplikácii vypnutá, treba zapnúť), SameSite Lax, väzbová cookie; tá sa neznáša so Zaraz a Google tag gateway, na `sprava.` sa nezapnú. Bezplatný Zero Trust stačí (do 50 ľudí), **záznamy prihlásení však drží len 24 hodín**.
- **Vlastné overenie JWT** pri každej požiadavke, len z hlavičky `Cf-Access-Jwt-Assertion` (≤ 8 KiB, tri časti, prísne base64url): `alg` presne `RS256` (nikdy podľa tokenu, `crit` = odmietnuť, `jku` a `jwk` sa nečítajú), `kid` zo zoznamu kľúčov, podpis cez Web Crypto a až potom obsah: `iss` presne, `aud` obsahuje našu hodnotu, `exp` a `nbf` s odchýlkou 60 s, `sub` a `email` neprázdne texty. Token bez e-mailu (servisný) = odmietnuť.
- **Kľúče Accessu** len z adresy zloženej z nastavenia, bez presmerovaní, limit 2 s a 64 KiB; pamäť izolátu 1 h. Neznámy `kid` → najviac jedna obnova za minútu, potom 403. Adresa nedostupná → známy kľúč platí do 24 h od načítania, inak **503**. Cloudflare kľúč mení po 6 týždňoch a starý platí ešte 7 dní.
- **`ctx.access` ako druhá kontrola – najprv vyskúšať, potom vyžadovať.** `aud` je priamo v objekte, e-mail vráti až `getIdentity()`. Či je naplnený aj pri vlastnej route, dokumentácia nehovorí **(O6)** a predčasná požiadavka by zamkla každého. Preto PR 3 výsledok len zapíše do záznamov (kód, nie e-mail) a **PR 4b ho urobí povinným**: `aud` pri každej požiadavke, e-mail pri vzniku relácie; chýba, nesedí alebo volanie zlyhá → 403. Ak sa ukáže, že naplnený nie je, kontrola sa vypustí zmenou tohto ADR, nie potichu. Cez väzbu služby sa neprenáša, `prometeum-kluce` naň nespolieha.
- **Vlastný zoznam:** e-mail z tokenu musí mať aktívny riadok v `spravca`. Odobratie platí od najbližšej požiadavky.
- **Relácia správy:** až po dotyku kľúča vznikne `__Host-sprava` (32 náhodných bajtov, v D1 len hash; `Secure; HttpOnly; Path=/; SameSite=Strict`), najviac 8 h, 1 h nečinnosti. Bez nej správa ukáže len prihlásenie – ukradnutá cookie Accessu nestačí ani na čítanie konceptov.
- **Independent MFA** (Access si sám vypýta kľúč) zapneme navyše, ak ho účet ponúkne – dokumentácia plán ani vynútenie PIN-u neuvádza **(O7)**. Vlastný dotyk kľúča nenahrádza; ak ho nemáme, **nič sa nemení**.

**3. Kľúče a rizikové akcie.** WebAuthn overuje len `prometeum-kluce`. Dve úrovne potvrdenia, vždy s PIN-om (UV):
- **čerstvé** – dotyk platí 10 minút pre bežné rizikové akcie;
- **jednorazové** – výzva obsahuje SHA-256 konkrétnej akcie a jej parametrov. Pri zverejnení je to hash manifestu: dotyk nepotvrdzuje „som tu“, ale „zverejni presne toto“.

**Vlastná implementácia (kruh 1), nie knižnica.** ADR-0003 ju odmietol ako vlastnú kryptografiu. Tou však nie je: podpis overuje Web Crypto, my len čítame pevný binárny formát. Zúžením odpadne celý CBOR aj certifikáty, kvôli ktorým knižnice ťahajú ďalšie balíky. Odhad ≤ 300 riadkov. **Podmienka:** prejdú testovacie vektory normy W3C a revízia Strážcu; inak sa vraciame ku knižnici podľa ADR-0003.

- **Registrácia:** len ES256 (−7), `attestation: "none"`, `userVerification: "required"`, `authenticatorAttachment: "cross-platform"`, bez uloženia mena v kľúči. Verejný kľúč dá prehliadač hotový (`getPublicKey()`, SPKI, presne 91 bajtov) a **hneď sa vyžiada skúšobné prihlásenie** novým kľúčom – to dokáže, že kľúč existuje, patrí k SPKI a žiada PIN.
- **Pri každom overení presne:** (a) výzva 32 bajtov, platí 2 min a raz – zmaže sa skôr, než sa overuje podpis; (b) kľúč je aktívny a patrí prihlásenému človeku; (c) `clientDataJSON` ≤ 1 KiB, `type` `webauthn.get`, výzva a `origin` `https://sprava.prometeum.app` znak po znaku, `crossOrigin` nie je `true`, `topOrigin` chýba; (d) `authenticatorData` má presne 37 bajtov, hash `rpId` sedí, UP = 1, UV = 1, BE = 0 a BS = 0 (len kľúč, ktorý sa nedá kopírovať do cloudu), bez rozšírení; (e) podpis – prísny DER → r‖s – nad `authenticatorData ‖ SHA-256(clientDataJSON)`; (f) počítadlo väčšie než uložené alebo obe nula, zapisuje sa podmieneným `UPDATE`. Menšie = možná kópia: kľúč sa zablokuje a zapíše do auditu.
- **`rpId` je `sprava.prometeum.app`,** nie `prometeum.app` – inak by si podpis mohol vypýtať ktorýkoľvek portál.
- **Vlastník má aspoň dva kľúče;** bez druhého mu správa nedovolí prvé zverejnenie. Kolegovi stačí jeden – stratu vyrieši pozvánka od vlastníka. Pridať či odobrať kľúč smie len vlastník potvrdením vlastným kľúčom; `prometeum-kluce` to overí sám, správe neverí.
- **Prvý kľúč a strata oboch** idú tou istou cestou: vlastník nastaví v Cloudflare tajomstvo `KOD_OBNOVY` (≥ 32 náhodných znakov) a zadá ho v správe po prihlásení cez Access. Kód platí raz (hash použitého sa uloží) a zablokuje všetky doterajšie kľúče toho človeka. Ostatní dostanú od vlastníka pozvánku na 24 h.

**4. Same-site, CSRF a hlavičky.** Prehliadač berie `kniznica.prometeum.app` a `sprava.prometeum.app` ako jedno miesto (spoločná doména `prometeum.app`, tá nie je v Public Suffix List). Z toho plynie: cookie `SameSite` správu pred chybou na portáli **nechráni** a portál vie nastaviť cookie pre celú doménu. Preto:
- **zápis je len `POST`** s `Content-Type: application/json` (obrázok: jeho typ), `Origin` presne `https://sprava.prometeum.app`, `Sec-Fetch-Site: same-origin` a token relácie v hlavičke `X-Prometeum-Token`. Chýbajúca hlavička = 403. `GET` nikdy nič nemení; údaje (`/api/`) vydá len pre `same-origin`, z iného miesta sa smie otvoriť len celá stránka;
- **žiadne CORS**, cookies len `__Host-` (portál ich nevie podstrčiť), telo ≤ 2 MiB počítané z prijatých bajtov;
- **CSP:** `default-src 'none'; script-src <presné adresy>; style-src <presná adresa>; font-src 'self'; img-src 'self'; connect-src https://sprava.prometeum.app/api/; form-action 'none'; base-uri 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'; upgrade-insecure-requests`. Skript je povolený celou adresou súboru s hashom v mene (`/app/<meno>.<hash>.js`), nie `'self'` – funguje ako hash, no vo všetkých prehliadačoch;
- **Trusted Types bez jedinej politiky:** rozhranie skladá prvky cez `createElement` a `textContent`, HTML text nevznikne nikde. Prísnejšie než pomenovaná politika z analýzy (P1-4);
- ostatné hlavičky ako verejná časť, navyše `Cache-Control: no-store`, `X-Robots-Tag: noindex`, `publickey-credentials-get=(self)` a `-create=(self)`; `Referrer-Policy: same-origin` (pri `no-referrer` môže prehliadač poslať `Origin: null`). Odhlásenie pošle `Clear-Site-Data` a ukončí aj Access;
- `run_worker_first: true` – kontrolou prejde každý súbor správy.

Skripty na portáloch či `hra.` smú pribudnúť až po rozhodnutí o Public Suffix List alebo samostatnej doméne (P1-7).

**5. Práva: rola + skupina + portál.** Rola platí v jednom portáli, pre skupinu (časť obsahu, napr. „Časopis“) alebo pre celý portál. Bez riadka v `clenstvo` niet práva. `vlastnik` je rola platformy a aspoň jeden musí ostať.

| Akcia | autor | redaktor | správca portálu | vlastník | Kľúč |
|---|---|---|---|---|---|
| čítať obsah skupiny, náhľad | áno | áno | áno | áno | – |
| vytvoriť, upraviť koncept, nahrať obrázok | svoje | skupina | áno | áno | – |
| kôš a obnova z koša | svoje nezverejnené | skupina | áno | áno | čerstvý |
| zverejniť, vrátiť staršiu verziu, stiahnuť obsah | nie | skupina | áno | áno | jednorazový |
| údaje webu, téma, rubriky | nie | nie | áno | áno | čerstvý |
| zmazať natrvalo | nie | nie | áno | áno | jednorazový |
| skupiny a roly v portáli (nie svoje) | nie | nie | áno | áno | jednorazový |
| export portálu | nie | nie | áno | áno | jednorazový |
| ľudia, pozvánky, kľúče, audit platformy, obnova zo zálohy | nie | nie | nie | áno | jednorazový |

**Jediná brána `vykonaj()`.** Akcia je položka zmrazeného registra `AKCIE` (cesta, práva, úroveň kľúča, overenie vstupu, vykonanie). Poradie je pevné: (1) hostiteľ, metóda, veľkosť → (2) Access → (3) človek a relácia → (4) CSRF → (5) vstup cez `parse…()` → (6) objekt sa načíta z databázy a **portál a skupina sa berú z neho, nie z požiadavky** → (7) `smie(človek, akcia, objekt)` – čistá funkcia, predvolene nie → (8) kľúč → (9) audit „zámer“ → (10) vykonanie → (11) audit „výsledok“. Ak sa nedá zapísať zámer, akcia sa nevykoná. Vykonanie dostane len databázu svojho portálu, nikdy `env`. Cudzí a neexistujúci objekt majú rovnakú odpoveď 404.

**Úplnosť strážia testy, nie pozornosť:** (a) typ vynúti, že každá akcia má práva aj úroveň kľúča; (b) tabuľka vyššie je v teste zapísaná ručne a porovná sa s `smie()` pre každú rolu × akciu × vlastný a cudzí portál × vlastnú a cudziu skupinu – nová akcia bez riadka zlyhá; (c) test prejde register a každú akciu zavolá bez Accessu, relácie, tokenu, správneho `Origin` a kľúča; (d) `env.` smie byť len v `index.ts` a `prepare(` len vo vrstve databázy.

**6. AI agent správu neovláda (V7).** Žiadny servisný token, API kľúč ani konektor. Dotyk a PIN za človeka nespraví. Správa beží vo vyhradenom profile prehliadača bez doplnkov a AI panelov. Návrhy od AI a zo Štúdia vstúpia len ako súbor, ktorý nahrá prihlásený človek a ktorý prejde `parse…()` ako koncept. Automatické prepojenie Štúdia či odovzdávanie prác žiakmi bude samostatný Worker a databáza s vlastným ADR – nikdy nie účet v správe.

## Alternatívy
Odmietnuté:
- **Len Access** – jedna chyba nastavenia otvorí všetko; nepozná roly, skupiny ani čerstvosť.
- **Knižnica na WebAuthn** – viac cudzieho kódu než našich 300 riadkov, väčšina pre certifikáty, ktoré nepoužijeme. Ostáva ako záloha (bod 3).
- **WebAuthn a podpisový kľúč priamo v správe** – jej chyba by stačila na pridanie kľúča aj na podpis.
- **Synchronizované passkeys** (telefón, správca hesiel) – dajú sa ukradnúť s účtom alebo malvérom (Z17). Uvoľnenie BE = 0 = zmena ADR.
- **Správa na ceste portálu** alebo **samostatná doména** – spoločný pôvod s obsahom; druhá doména rieši same-site, no pridá náklady a zónu, ochrana z bodu 4 stačí.
- **`rpId` `prometeum.app`**, **cookie bez `__Host-`**, **`script-src 'self'`** – dôvody v bodoch 3 a 4.
- **Kontrola práv v každej akcii zvlášť** – jedna zabudnutá stačí (OWASP A01).

## Dôsledky
+ Falošná prihlasovacia stránka, ukradnuté heslo ani cookie nestačia; bez dotyku kľúča sa nič nezverejní.
+ Práva sú jedna tabuľka a jedna funkcia; nové akcie sú zakázané, kým ich niekto nepovolí.
− Tri Workery a tri prepojenia Workers Builds navyše (bez nového predplatného).
− Každý kolega potrebuje vlastný hardvérový kľúč. Zmena adresy správy = nová registrácia kľúčov.
− Výpadok Accessu či Google = správa stojí; obchádzka zámerne neexistuje, portály bežia.
− Pri strate oboch kľúčov treba prístup do účtu Cloudflare – jeho kódy obnovy musia byť v trezore.

## Overené v dokumentácii (22. 12. 2026)
[Väzby služieb](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/) (dostupnosť, cena, chýbajúci cieľ) · [Access pred Workerom a `ctx.access`](https://developers.cloudflare.com/workers/configuration/cloudflare-access/) · [cookies Accessu](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/) · [overenie JWT a výmena kľúčov](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/) · [plány a dĺžka záznamov](https://www.cloudflare.com/plans/zero-trust-services/) · [Independent MFA](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/independent-mfa/)

## OVERIŤ – ostáva otvorené
- **O2** (pred PR 3) Tajomstvá Workera prežijú `wrangler deploy`; strop `limits.cpu_ms` v Paid (správa potrebuje 30 000).
- **O3** (PR 3, v zóne) Či vlastné pravidlá WAF platia aj pre `/cdn-cgi/access/…` – prihlásiť sa a pozrieť Security Analytics.
- **O4** (PR 3, v účte) Vypnutie kódu e-mailom.
- **O5** (PR 3, na skutočnom tokene) Prítomnosť `sub` a `email`; dovtedy platí chýbajúce = odmietnuť.
- **O6** (medzi PR 3 a PR 4b, v záznamoch) `ctx.access` pri vlastnej route a aplikácii self-hosted; potrebný `compatibility_date`.
- **O7** (PR 3, v účte) Či účet ponúka Independent MFA.
- **O8** (pred PR 4a) Testovacie vektory v norme W3C WebAuthn úrovne 3 (ES256, attestation none) – rozhodujú o vlastnom kóde.

## Otázky pre vlastníka
1. **Bude druhým vlastníkom iný človek alebo váš núdzový účet?** Odporúčam zatiaľ váš druhý účet Google s tými istými kľúčmi, používaný len v núdzi. Ďalší človek pribudne, keď bude mať vlastný portál.
2. **Dostane každý kolega so správou hardvérový kľúč (asi 30 € za kus)?** Odporúčam áno, bez výnimky pre telefón: jeden kolega s heslom zhodí ochranu celého portálu. Prvý kus stačí, náhradný prístup vie obnoviť vlastník pozvánkou.
