# ADR-0003: Tri kruhy originality a rozpočet závislostí
*English: Own code first, web platform second, a small locked budget of vetted dependencies third, enforced by pnpm policy.*
- Stav: prijaté, čiastočne nahradené [ADR-0021](0021-sprava-a-prihlasenie.md) (overenie WebAuthn vlastným kódom) · Dátum: 2026-12-01 · Schválil: vlastník

## Kontext
Vlastník chce originálny kód. Útoky na dodávateľský reťazec v roku 2025 (napr. Shai-Hulud, stovky npm balíkov) a nová kategória OWASP A03:2025 ukazujú, že každá knižnica je riziko.

## Rozhodnutie
- **Kruh 1 – náš kód:** všetko, čo beží v produkcii a robí logiku (renderer, editor, šablóny, hry, plánovač, import/export, i18n, opakovanie, dizajnový systém).
- **Kruh 2 – platforma:** webové štandardy a runtime (WebCrypto, Intl, URL, Streams, Trusted Types, `<dialog>`, popover, View Transitions) a služby Cloudflare.
- **Kruh 3 – schválené výnimky:** overovanie passkey (WebAuthn), kompilátor TypeScriptu, zostavovač, testovacie nástroje, Wrangler. Vývojové nástroje nejdú do produkcie. V produkcii je najviac ~5 knižníc, každá s ADR.
- **Politika pnpm** (`pnpm-workspace.yaml`): `minimumReleaseAge: 10080` (7 dní), `trustPolicy: no-downgrade`, `strictDepBuilds: true`, `blockExoticSubdeps: true`, `savePrefix: ''` (presné verzie), `engineStrict: true`. pnpm 12 odmietne neznáme (preklepnuté) nastavenia. Inštalačné skripty sú zakázané (`allowBuilds`, M0: esbuild a workerd = false, fungujú aj bez nich). Používajú sa presné verzie a lockfile v repozitári, CI inštaluje len `--frozen-lockfile`. pnpm je pripnutý v `package.json` aj s kontrolným súčtom v lockfile.
- **Nasadenie:** Workers Builds nasadzuje len z vetvy `main` po zlúčení PR. Buildy ostatných vetiev sú vypnuté, lebo build má prístup k nasadzovaciemu tokenu a koreňový `postinstall` (ten `allowBuilds` neblokuje) by mohol nasadiť neschválený kód. Verejné náhľady na `*.workers.dev` sú vypnuté (`workers_dev: false`, `preview_urls: false`). Náhľady k PR sa vrátia až s riešením bez prístupu k produkcii. V zóne Cloudflare sú vypnuté funkcie, ktoré vkladajú skripty do stránok (Rocket Loader, Email Obfuscation, automatické Web Analytics). Nasadzovací skript v `package.json` nie je, nasadzuje sa len cez Workers Builds.
- **GitHub Actions** sú pripnuté na SHA commitu, majú minimálne oprávnenia (`contents: read`) a `persist-credentials: false`. Dependabot ich aktualizuje s oneskorením 7 dní. npm závislosti aktualizuje agent A cez pnpm.

## Alternatívy
- Voľné používanie knižníc. Odmietnuté kvôli riziku a originalite.
- Úplne bez knižníc (vlastné WebAuthn, vlastný kompilátor). Odmietnuté: vlastná kryptografia je väčšie riziko.

## Dôsledky
+ Malá útočná plocha, odolnosť proti podvrhnutým verziám (7-dňové okno na odhalenie).
− Viac vlastného kódu. Kritické záplaty novších než 7 dní treba výnimočne schváliť (Strážca + ADR).
