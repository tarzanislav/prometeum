# ADR-0024: Silnejšie podpisy v správe a pravidlo o krivkách
*English: New designs no longer rely on P-256, Ed25519 or X25519 alone. Hardware keys register with ES384 only, and the published manifest carries two signatures, ECDSA P-384 and ML-DSA-65, both of which must verify. Nothing of this is deployed yet; it changes ADR-0021 and ADR-0022 before the admin is built.*
- Stav: navrhnuté, mení [ADR-0021](0021-sprava-a-prihlasenie.md) (bod 3, registrácia kľúčov) a [ADR-0022](0022-databazy-zverejnenie-zalohy.md) (bod 5, podpis manifestu; príloha D1) · Dátum: 2027-01-01 · Schválil: vlastník (zlúčením PR)

## Kontext
[NIST 30. 12. 2026](https://csrc.nist.gov/News/2026/accelerating-cryptographic-algorithm-transition) označil eliptické krivky pod 384 bitov (menuje P-256 a Ed25519) za zastarané a po 31. 12. 2027 ich zakazuje; P-384 má skončiť neskôr. X25519 nemenuje, je však rovnako veľká, preto ju berieme rovnako. Verejný dôkaz o praktickom prelomení nie je. Správa ešte nie je naprogramovaná, zmena preto nič nestojí; po registrácii kľúčov by stála novú registráciu aj nový podpis všetkých portálov. Trieda R3. **(O20)** = ešte neoverené, zoznam na konci.

## Rozhodnutie
**1. Pravidlo pre nové návrhy.** P-256, Ed25519 ani X25519 nesmú byť jedinou ochranou. Poradie voľby: (a) spoločné tajomstvo a symetrická šifra, kde sa dá; (b) dohoda na kľúči: krivka a ML-KEM-768 naraz; (c) podpis: dva nezávislé naraz, platia len obidva. SHA-256, HMAC, HKDF a AES-256-GCM ostávajú. Čo predpisuje cudzia služba (RS256 v tokene Accessu, TLS prehliadača), nemeníme.

**2. Hardvérové kľúče: ES384.** Registrácia ponúkne jediný algoritmus, ES384 (−35). Verejný kľúč má v tvare SPKI 120 bajtov, podpis sa overuje cez Web Crypto (ECDSA P-384, SHA-384). Ostatné pravidlá ADR-0021 platia.
- **Výnimka z bodu 1 (c):** WebAuthn dáva jediný podpis. Je prijateľná, lebo výzva platí 2 minúty a len raz, takže neskoršie prelomenie staré prihlásenia nezneužije. ES384 je dočasný: prehodnotí sa, keď vlastníkove kľúče budú vedieť ML-DSA, najneskôr do 31. 12. 2028.
- Kľúče vlastníka (Security Key C NFC) ho majú vedieť [od firmvéru 5.6](https://docs.yubico.com/hardware/yubikey/yk-tech-manual/yk5-apps-fido.html); verzia oboch sa overí **pred PR 4a (O20)**. Ak ju niektorý nemá, rozhodne vlastník: nový kľúč, alebo dočasne ES256 vlastným ADR. Tichý návrat na slabší algoritmus kód neobsahuje.
- Tabuľka `kluc` si pamätá algoritmus; pri overení sa berie vždy z databázy, nikdy z požiadavky. Nový druh kľúča (ML-DSA, keď bude v predaji) znamená: migráciu, ktorá tabuľku prestaví (výnimka z pravidla „len pridávať“, stará verzia Workera ďalej funguje), vetvu overenia a novú registráciu s `KOD_OBNOVY`.

**3. Manifest: dva podpisy.** Namiesto Ed25519 **ECDSA P-384 so SHA-384 a ML-DSA-65**, oba nad tou istou správou. Platí, len ak sedia obidva; cesta s jedným podpisom neexistuje. Overia sa vždy oba. Výnimka, neznámy algoritmus alebo chýbajúci príznak = neplatný podpis, nikdy preskočená kontrola.
- Prvý riadok: `prometeum-manifest-2 <id kľúča> <číslo> <podpis P-384> <podpis ML-DSA-65>`, podpisy base64url bez výplne (96 a 3 309 bajtov). Podpisuje sa `prometeum-manifest-2 <id kľúča> <číslo>\n<slug>\n<text>`. Verzia 1 nikdy nevznikla a kód ju nepozná.
- `id kľúča` má tvar `^[a-z0-9]{1,16}$` a nikdy sa nepoužije znova. Podpisujú a overujú sa bajty UTF-8 tak, ako sú v súbore, ešte pred dekódovaním. ML-DSA je čistá (nie HashML-DSA) s kontextom `prometeum-manifest-2`. Dĺžky podpisov v base64url sú presne 128 a 4 412 znakov, iné = neplatné.
- `id kľúča` označuje **dvojicu** verejných kľúčov; menia sa vždy spolu. Tajomstvo `PODPIS_KLUC` nesie id, P-384 v PKCS#8 (185 bajtov) a ML-DSA-65 v PKCS#8 len so semienkom (54 bajtov). `prometeum-kluce` po podpise overí **obidva** podpisy verejnými kľúčmi z repozitára a až potom zapíše číslo.
- Oba algoritmy robí Web Crypto, žiadna knižnica (kruh 2). ML-DSA je [na Workers](https://developers.cloudflare.com/workers/runtime-apis/web-crypto/) za príznakom `webcrypto_modern_algorithms` **(O21)**. Kontrola v CI dovolí presne `["webcrypto_modern_algorithms"]`, a to len v `prometeum-kluce` (PR 4a) a `prometeum-verejna` (PR 6b). Ak príznak pred PR 4a nebude spoľahlivý, PR počká alebo druhý podpis nahradí iné ADR; samotná P-384 nestačí.
- Cena overenia oboch podpisov je 0,8 ms pri manifeste s 10 kB a 1,6 ms pri najväčšom (256 KiB), merané v Node.js 24; vo workerd zmeria O12. Overuje sa pri načítaní manifestu, nie pri každej požiadavke.

## Alternatívy
Odmietnuté:
- **Len P-384** – úrady ju berú ako dočasnú a proti kvantovému počítaču neodolá.
- **SLH-DSA ako druhý podpis** – Web Crypto na Workers ho nemá, museli by sme ho napísať (proti ADR-0003). Podpis má 7,9 kB a jeho vytvorenie trvá aj natívne 317 ms, kým ML-DSA 0,9 ms. Vhodné pre program na počítači, kde sa podpisuje raz pri vydaní. Ak ho Workers pridajú do Web Crypto, rozhodnutie sa prehodnotí.
- **Len ML-DSA** – nový algoritmus bez druhej poistky.
- **Ponechať ES256 a zmeniť neskôr** – každá zmena po spustení znamená kód obnovy a novú registráciu.

## Dôsledky
+ Návrh správy nečaká na ďalšiu zmenu kryptografie a nový druh hardvérového kľúča sa dá pridať.
− Pridáva sa závislosť od príznaku Workers, ktorý sa ešte môže zmeniť. Ak by prestal fungovať, portály po 24 hodinách zhasnú. Núdzový návrat je len PR, ktorý zlúči vlastník, nikdy automatika v kóde.
− Starší hardvérový kľúč s firmvérom pod 5.6 sa nedá použiť.
− Manifest narastie asi o 4,5 kB.
− Certifikáty webu a prihlásenie do Cloudflare, GitHubu a Googlu určujú tieto služby; toto ADR ich nemení.

## OVERIŤ
- **O20** (pred PR 4a) Firmvér oboch kľúčov vlastníka a registrácia ES384 v jeho prehliadači vo Windows a tvar `authenticatorData` zo skutočného kľúča.
- **O21** (pred PR 4a) `webcrypto_modern_algorithms` v produkčnom Workeri aj v miestnom workerd: import kľúčov, kontext, podpis, overenie a vzory NIST vrátane neplatných podpisov.
- **O8** z ADR-0021 platí pre ES384: [norma W3C](https://www.w3.org/TR/webauthn-3/) má vektor 16.8 (packed attestation); attestation sa ignoruje, overí sa prihlasovacia časť.
