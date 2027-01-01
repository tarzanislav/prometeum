# ADR-0021: Správa a prihlásenie
*English: The admin is a separate Worker on `sprava.` behind Cloudflare Access with our own JWT check; hardware keys and the signing key live in a second, address-less Worker; there is one role (owner), every action passes one deny-by-default gate, and publishing needs a key touch bound to exactly what is published. Whoever can deploy code or controls the owner's PC is outside this protection, and we say so.*
- Stav: navrhnuté, bod 3 mení [ADR-0024](0024-silnejsie-podpisy.md) (ES384 namiesto ES256), čiastočne nahrádza [ADR-0003](0003-tri-kruhy-a-zavislosti.md) (overenie WebAuthn: vlastný kód namiesto knižnice), dopĺňa ADR-0009 (kedy je povinné schválenie), ADR-0017 (výnimky WAF pre `sprava.`) a ADR-0018 (nové Workery, väzby a `wrangler.jsonc`) · Dátum: 2026-12-22 · Schválil: vlastník (zlúčením PR)

## Kontext
Obsah portálov zatiaľ nemá kto bezpečne zapisovať: ADR-0016 čaká na správu (M1-6). Kto ju ovládne, píše v mene portálu. Analýza v3 (P1-1 – P1-7) určila hranice: Access nevie overiť druhý faktor pri prihlásení cez Google či GitHub, portály a správa sú „same-site“, väzba R2 vždy vie aj zapisovať. Správcom je zatiaľ **jediný človek** – vlastník, nie programátor, s dvoma kľúčmi Yubico Security Key C NFC (FIDO2). Návrh zjednodušila revízia Strážcu (22. 12. 2026). Databázy, zverejnenie, podpis, zálohy a plán PR sú v [ADR-0022](0022-databazy-zverejnenie-zalohy.md). Prvé zverejnenie ju nepotrebuje ([ADR-0023](0023-casopis-na-webe.md)). Trieda R3. **(O2)** = ešte neoverený údaj o Cloudflare, zoznam na konci.

## Rozhodnutie
**1. Tri nové Workery, každý s najmenšími právami.** Vlastný balík, `wrangler.jsonc` aj prepojenie Workers Builds, nasadenie len z `main`; `workers_dev`, `preview_urls`, `send_metrics` = `false`; do záznamov len kódy chýb.

| Worker | Adresa | Väzby | Čo nemá |
|---|---|---|---|
| `prometeum-sprava` | route `sprava.prometeum.app/*` | D1 platformy a každého portálu, R2 `prometeum-tlac` a `prometeum-subory`, služba `KLUCE`, `ASSETS` | podpisový kľúč, databázu kľúčov |
| `prometeum-kluce` | žiadna | D1 `prometeum-kluce`; tajomstvá `PODPIS_KLUC`, `KOD_OBNOVY` | R2, databázy obsahu, e-maily. Text manifestu vidí, lebo ho podpisuje; von nevolá – to zaručuje kód, nie platforma |
| `prometeum-citac` | žiadna | R2 `prometeum-tlac` | čokoľvek okrem `get` (ADR-0022, bod 4) |

- **Zapisuje len správa.** Von volá jedinú adresu – kľúče Accessu. Žiadne KV, fronty ani Cache API. Worker bez adresy je dostupný len cez väzbu služby. Cieľ väzby musí byť nasadený skôr než volajúci, inak nasadenie zlyhá. Výnimka z volania = odmietnuť.
- **`prometeum-kluce` sa po nasadení odpojí od automatických buildov.** Mení sa zriedka; ďalšie nasadenie spustí vlastník ručne po revízii.
- **Nastavenia Accessu** (`ACCESS_ISSUER`, `ACCESS_AUD`) zadá vlastník ako tajomstvá Workera, do verejného repozitára nepatria **(O2)**. Chýbajú → 503 na všetko.
- **DNS** `AAAA sprava 100::` až po nastavení Accessu.
- **WAF (ADR-0017)** – nové znenie. `/cdn-cgi/` patrí Cloudflaru; výnimka je opatrná, za touto cestou nie je náš kód. Na poradí WAF a Accessu nestaviame **(O3)**:
  1. `(not http.request.method in {"GET" "HEAD"} and not starts_with(http.request.uri.path, "/cdn-cgi/") and not (http.host eq "sprava.prometeum.app" and http.request.method eq "POST"))`
  2. `((len(http.request.uri.path) > 256 or len(http.request.uri.query) > 512) and not starts_with(http.request.uri.path, "/cdn-cgi/"))`

**2. Prihlásenie = Access + kľúč.**
- **Access** chráni celý hostiteľ, bez pravidiel Bypass. Politika Allow vymenúva presný e-mail, poskytovateľ Google, **kód e-mailom vypnutý**, žiadne servisné tokeny. Relácia 8 h (aj v politike, tá má prednosť), cookie HttpOnly (pri novej aplikácii vypnutá), SameSite Lax, väzbová. Bezplatný Zero Trust stačí, záznamy prihlásení však drží len 24 hodín.
- **Vlastné overenie JWT** pri každej požiadavke, len z hlavičky `Cf-Access-Jwt-Assertion` (≤ 8 KiB, tri časti, prísne base64url): `alg` presne `RS256` (nikdy podľa tokenu, `crit` = odmietnuť, `jku` a `jwk` sa nečítajú), `kid` zo zoznamu kľúčov, podpis cez Web Crypto a až potom obsah: `iss` presne, `aud` obsahuje našu hodnotu, `exp` a `nbf` s odchýlkou 60 s, `sub` a `email` neprázdne texty. Chyba → 403 bez detailov.
- **Kľúče Accessu** len z adresy zloženej z nastavenia, bez presmerovaní, limit 2 s a 64 KiB; pamäť 1 h. Neznámy `kid` → najviac jedna obnova za minútu, potom 403. Adresa nedostupná → známy kľúč platí do 24 h od načítania, inak **503**. Cloudflare kľúč mení po 6 týždňoch, starý platí ešte 7 dní.
- **`ctx.access` len do záznamov** (rozhodnutie koordinátora, zmena oproti P1-2). Je to ten istý zdroj, ktorý už overujeme podpisom; ako povinná kontrola by pridal neoverené správanie **(O6)** a možnosť zamknúť sa.
- **Vlastný zoznam:** e-mail z tokenu musí mať aktívny riadok v `spravca`; odobratie platí od najbližšej požiadavky. **Prvý riadok** vznikne len s platným `KOD_OBNOVY` a len keď žiadny aktívny vlastník nie je.
- **Relácia správy:** až po dotyku kľúča vznikne `__Host-sprava` (32 náhodných bajtov, v D1 len hash; `Secure; HttpOnly; Path=/; SameSite=Strict`), najviac 8 h, 1 h nečinnosti. Ukradnutá cookie Accessu tak nestačí ani na čítanie konceptov. Odobratie kľúča ukončí relácie, ktoré ním vznikli.
- **Independent MFA sa nezapína** – vlastný dotyk ho nahrádza a pribudol by ďalší spôsob, ako sa zamknúť.
- **Keď Google nejde alebo zablokuje účet:** vlastník v Cloudflare dočasne zapne iný spôsob prihlásenia do Accessu (napríklad kód e-mailom) a potom ho vypne. Správu ďalej chráni kľúč. Druhý, núdzový účet Google netreba – mohol by padnúť spolu s hlavným. Predpoklad: do Cloudflare a GitHubu sa vlastník prihlasuje vlastným heslom a kľúčom, **nie tlačidlom „cez Google“**.

**3. Kľúče.** WebAuthn overuje len `prometeum-kluce`. **Jediná úroveň potvrdenia:** dotyk s PIN-om, viazaný na konkrétnu akciu – výzva obsahuje SHA-256 akcie a jej parametrov. Vyžaduje ho prihlásenie, zverejnenie, návrat, stiahnutie obsahu, trvalé zmazanie, záloha, obnova a odobratie kľúča. Kôš, téma či rubriky menia len koncept a na web sa dostanú až zverejnením, preto dotyk nežiadajú.

**Vlastná implementácia (kruh 1), nie knižnica.** ADR-0003 ju odmietol ako vlastnú kryptografiu. Tou však nie je: podpis overuje Web Crypto, my čítame pevný binárny formát. Zúžením odpadne CBOR aj certifikáty. Odhad ≤ 300 riadkov. **Podmienka:** prejdú testovacie vektory normy W3C **(O8)** a revízia Strážcu; inak knižnica podľa ADR-0003.
- **Registrácia:** ES384 (−35, ADR-0024), `attestation: "none"`, `userVerification: "required"`, `authenticatorAttachment: "cross-platform"`, `excludeCredentials` so všetkými aktívnymi kľúčmi. Verejný kľúč číta `prometeum-kluce` z `getAuthenticatorData()`, lebo `getPublicKey()` norma pre ES384 nezaručuje. Po id kľúča musí nasledovať presne 110 bajtov `A5 01 02 03 38 22 20 02 21 58 30 ‖ x (48) ‖ 22 58 30 ‖ y (48)` a nič ďalšie; iný tvar = odmietnuť. Čítačku CBOR netreba. SPKI (120 bajtov, v databáze jedinečný) = pevná hlavička 24 bajtov ‖ x ‖ y, platnosť bodu overí Web Crypto pri importe. Potom sa hneď vyžiada skúšobné prihlásenie; jeho výzva obsahuje id aj verejný kľúč nového kľúča.
- **Pri každom overení presne:** (a) výzva 32 bajtov, platí 2 min a raz – zmaže sa skôr, než sa overuje podpis; (b) kľúč je aktívny a patrí prihlásenému; (c) `clientDataJSON` ≤ 1 KiB, `type` `webauthn.get`, výzva a `origin` `https://sprava.prometeum.app` znak po znaku, `crossOrigin` nie je `true`, `topOrigin` chýba; (d) `authenticatorData` má presne 37 bajtov, hash `rpId` sedí, UP = 1, UV = 1, BE = 0, BS = 0; (e) podpis – prísny DER → r‖s – nad `authenticatorData ‖ SHA-256(clientDataJSON)`; (f) počítadlo väčšie než uložené alebo obe nula, podmieneným `UPDATE`. Menšie = odmietnuť, zapísať a upozorniť, **nie blokovať**: dve karty s odpoveďami v opačnom poradí by vlastníkovi zamkli bežný kľúč.
- **`rpId` je `sprava.prometeum.app`,** nie `prometeum.app` – inak by si podpis mohol vypýtať ktorýkoľvek portál.
- **Každý nový kľúč len s kódom `KOD_OBNOVY`.** Nikdy nie dotykom: oklamaný dotyk by inak pridal kľúč útočníka natrvalo. Vlastník nastaví v Cloudflare tajomstvo (≥ 32 náhodných znakov) a zadá ho v správe po prihlásení cez Access. Kód platí raz, **odoberie všetky doterajšie kľúče v databáze** a na 15 minút dovolí zaregistrovať nové (najviac 4). Je to jediná cesta pre prvé spustenie, náhradný kľúč aj stratu oboch. Počas týchto minút správe veríme; preto sa kód po použití hneď zmaže.
- **Aspoň dva kľúče** pred prvým zverejnením.

**4. Same-site, CSRF a hlavičky.** Prehliadač berie portály a `sprava.` ako jedno miesto (spoločná doména `prometeum.app`). Cookie `SameSite` teda správu pred chybou na portáli **nechráni** a portál vie nastaviť cookie pre celú doménu. Preto:
- **zápis je len `POST`** s `Content-Type: application/json` (obrázok: jeho typ), `Origin` presne `https://sprava.prometeum.app`, `Sec-Fetch-Site: same-origin` a token relácie v hlavičke `X-Prometeum-Token`. Chýbajúca hlavička = 403. `GET` nikdy nič nemení; údaje (`/api/`) vydá len pre `same-origin`;
- **žiadne CORS**, cookies len `__Host-`, telo ≤ 2 MiB počítané z prijatých bajtov;
- **CSP:** `default-src 'none'; script-src <presné adresy>; style-src <presná adresa>; font-src 'self'; img-src 'self'; connect-src https://sprava.prometeum.app/api/; form-action 'none'; base-uri 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'; upgrade-insecure-requests`. Skript je povolený celou adresou (`/app/<meno>.<hash>.js`), nie `'self'`; že obsah naozaj sedí s hashom, overí prehliadač podľa povinného atribútu `integrity`;
- **Trusted Types bez jedinej politiky:** rozhranie skladá prvky cez `createElement` a `textContent`;
- ostatné hlavičky ako verejná časť, navyše `Cache-Control: no-store`, `X-Robots-Tag: noindex`, `publickey-credentials-get=(self)` a `-create=(self)`; `Referrer-Policy: same-origin` (pri `no-referrer` môže prehliadač poslať `Origin: null`). Odhlásenie pošle `Clear-Site-Data` a ukončí aj Access;
- `run_worker_first: true` – kontrolou prejde každý súbor správy.

**Náhľad** vykresľuje obsah portálu na adrese správy. Spoločný pôvod inak odmietame, tu ho priznávame: stránka prešla bránou a má CSP verejnej časti bez skriptov; test to overí. Skripty na portáloch či `hra.` smú pribudnúť až po rozhodnutí o Public Suffix List alebo samostatnej doméne (P1-7).

**5. Práva: jedna rola, všetko zakázané.** Existuje len rola **vlastník**. Skupiny, ďalšie roly a pozvánky prídu s druhým človekom vlastným ADR; databázu treba len rozšíriť. Zásada z `CLAUDE.md` ostáva: čo nie je výslovne povolené, je zakázané.

**Jediná brána `vykonaj()`.** Akcia je položka zmrazeného registra `AKCIE` (cesta, kto smie, či treba dotyk, overenie vstupu, vykonanie). Poradie je pevné: (1) hostiteľ, metóda, veľkosť → (2) Access → (3) človek a relácia → (4) CSRF → (5) vstup cez `parse…()` → (6) objekt sa načíta z databázy a **portál sa berie z neho, nie z požiadavky** → (7) `smie(človek, akcia, objekt)` – čistá funkcia, predvolene nie → (8) dotyk → (9) audit „zámer“ → (10) vykonanie → (11) audit „výsledok“. Ak sa nedá zapísať zámer, akcia sa nevykoná. Vykonanie dostane len databázu svojho portálu, nikdy `env`. Cudzí a neexistujúci objekt majú rovnakú odpoveď 404.

**Úplnosť strážia testy:** (a) typ vynúti, že každá akcia má práva aj rozhodnutie o dotyku; (b) zoznam akcií s dotykom je v teste zapísaný ručne – nová akcia bez riadka zlyhá; (c) test prejde register a každú akciu zavolá bez Accessu, relácie, tokenu, správneho `Origin`, dotyku a s cudzím portálom; (d) `env.` smie byť len v `index.ts`, `prepare(` len vo vrstve databázy, `OR REPLACE` nikde.

**6. AI agent správu neovláda (V7).** Žiadny servisný token, API kľúč ani konektor. Správa beží vo vyhradenom profile prehliadača bez doplnkov a AI panelov. Návrhy od AI a zo Štúdia vstúpia len ako súbor, ktorý nahrá prihlásený človek a ktorý prejde `parse…()` ako koncept. Automatické prepojenie Štúdia či odovzdávanie prác žiakmi bude samostatný Worker a databáza s vlastným ADR.

## Alternatívy
Odmietnuté:
- **Len Access** – jedna chyba nastavenia otvorí všetko.
- **WebAuthn a podpisový kľúč priamo v správe** – jej chyba by stačila na pridanie kľúča aj na podpis.
- **Čerstvé overenie na 10 minút** (P1-3) – druhá úroveň navyše; dotyk viazaný na akciu je prísnejší aj jednoduchší.
- **Skupiny, roly a pozvánky už teraz** – kód a testy pre ľudí, ktorí nie sú.
- **Synchronizované passkeys** – dajú sa ukradnúť s účtom alebo malvérom (Z17).
- **Správa na ceste portálu** – spoločný pôvod s obsahom. **Samostatná doména** – ďalšia zóna a náklady, ochrana z bodu 4 stačí.

## Dôsledky
+ Falošná prihlasovacia stránka, ukradnuté heslo ani cookie nestačia. Nový obsah správa bez dotyku kľúča nezverejní.
+ Jedna rola, jedna úroveň dotyku, jedna cesta k novému kľúču. Nová akcia je zakázaná, kým ju niekto nepovolí.
− **Kto vie zlúčiť PR do `main`, obíde kľúč, podpis aj správu** – nasadí iný kód. Claude dnes koná pod účtom vlastníka (ADR-0009). Preto sú **vlastná identita Clauda a 1 povinné schválenie podmienkou PR 4a**.
− **Token Workers Builds má práva vlastníka platformy:** vymení kód ktoréhokoľvek Workera. Nechráni pred ním dotyk ani podpis, len to, že token nikde inde neleží.
− **Napadnuté PC vlastníka** má jeho práva vrátane Cloudflare. Nezabráni tomu nič z tohto návrhu; pomáha len čistý profil, aktualizácie a rýchla reakcia.
− **Napadnutá správa** vie zmazať obsah, prečítať koncepty, vrátiť starší podpísaný manifest a pri dotyku ukázať niečo iné, než človek podpisuje. Pridať si kľúč nevie.
− `BE = 0` hlási samo zariadenie; bez attestation to nie je dôkaz, že kľúč je hardvérový.
− Výpadok Accessu = správa stojí, portály bežia. Zmena adresy správy = nová registrácia kľúčov.

## Overené v dokumentácii (22. 12. 2026)
[Väzby služieb](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/) · [Access pred Workerom a `ctx.access`](https://developers.cloudflare.com/workers/configuration/cloudflare-access/) · [cookies Accessu](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/) · [overenie JWT a výmena kľúčov](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/) · [plány a dĺžka záznamov](https://www.cloudflare.com/plans/zero-trust-services/)

## OVERIŤ – ostáva otvorené
- **O2** (pred PR 4) Tajomstvá Workera prežijú `wrangler deploy`; strop `limits.cpu_ms` v Paid (správa potrebuje 30 000).
- **O3** (PR 4, v zóne) Či vlastné pravidlá WAF platia aj pre `/cdn-cgi/access/…` – prihlásiť sa a pozrieť Security Analytics.
- **O4** (PR 4, v účte) Vypnutie kódu e-mailom a jeho dočasné zapnutie v núdzi.
- **O5** (PR 4, na skutočnom tokene) Prítomnosť `sub` a `email`; dovtedy chýbajúce = odmietnuť.
- **O6** (po PR 4, v záznamoch, nič neblokuje) `ctx.access` pri vlastnej route.
- **O8** (pred PR 4a) Testovacie vektory v norme W3C WebAuthn úrovne 3 (ES384: vektor 16.8, overí sa prihlasovacia časť; ADR-0024).
- **O19** (pred PR 4a) Či sa token buildu dá obmedziť na jeden Worker.

## Otázka pre vlastníka
1. **Kedy dať Claudovi vlastnú identitu na GitHube?** Bez nej by zmanipulovaný agent vedel zmeny zlúčiť sám. Odporúčam hneď po zverejnení knižnice, najneskôr pred PR 4a; koordinátor pripraví kroky. Potom každý PR schválite vy a zlúčiť ho bez vás nepôjde.
