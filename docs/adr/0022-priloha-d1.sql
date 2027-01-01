-- Príloha ADR-0022: návrh schém D1 pre prvú verziu správy (jeden vlastník). Nie je to migrácia – tá vznikne v PR 4a, 4b a 5.
-- Annex to ADR-0022: proposed D1 schemas (three databases, a single owner). Not a migration.
--
-- Spoločné pravidlá:
--   * čas je celé číslo: sekundy od 1. 1. 1970 UTC; id tvorí server (náhodných 16 bajtov, base64url, 22 znakov);
--   * tajomstvo (relácia, token, výzva, kód) sa ukladá len ako SHA-256 v hex, nikdy v čistom tvare;
--   * CHECK stráži pravidlá, ktoré sa nikdy neuvoľnia. Zoznamy, ktoré budú rásť (druh dokumentu, akcia), stráži kód –
--     SQLite vie CHECK zmeniť len prestavbou tabuľky. CHECK s výsledkom NULL prejde, preto všade IS NOT NULL;
--   * spúšťače chránia PRED OMYLOM, nie pred útočníkom: kto má väzbu na databázu, spúšťač zmaže (DROP TRIGGER);
--   * INSERT OR REPLACE obchádza spúšťače UPDATE aj DELETE – preto „bez_prepisu“ pri INSERT a zákaz OR REPLACE v kóde;
--   * STRICT tabuľky, cudzie kľúče zapnuté, len parametrizované dopyty. Roly a skupiny pribudnú s druhým človekom.

-- =====================================================================================================================
-- DATABÁZA prometeum-platforma (EÚ) – kto smie do správy a čo sa stalo. Väzba len v správe.
-- =====================================================================================================================

-- Každý aktívny riadok je vlastník. Prvý riadok smie vzniknúť len s platným KOD_OBNOVY a keď žiadny aktívny nie je.
CREATE TABLE spravca (
  id         TEXT PRIMARY KEY CHECK (length(id) = 22),
  email      TEXT NOT NULL UNIQUE CHECK (email = lower(email) AND email NOT GLOB '*[^!-~]*' AND email LIKE '_%@_%' AND length(email) <= 254),
  meno       TEXT NOT NULL CHECK (length(meno) BETWEEN 1 AND 80),   -- zobrazované v správe, smie byť prezývka
  aktivny    INTEGER NOT NULL DEFAULT 1 CHECK (aktivny IN (0, 1)),
  vytvoreny  INTEGER NOT NULL
) STRICT;
CREATE TRIGGER spravca_posledny_ostane BEFORE UPDATE OF aktivny ON spravca
WHEN NEW.aktivny = 0 AND NOT EXISTS (SELECT 1 FROM spravca WHERE aktivny = 1 AND id <> OLD.id)
BEGIN
  SELECT RAISE(ABORT, 'admin.lastOwner');
END;
CREATE TRIGGER spravca_bez_mazania BEFORE DELETE ON spravca
BEGIN
  SELECT RAISE(ABORT, 'admin.immutable');
END;

-- Relácia správy: najviac 8 h, 1 h nečinnosti (kód), nedá sa predĺžiť. Odobratie kľúča zmaže relácie, ktoré ním vznikli.
CREATE TABLE relacia (
  id_hash    TEXT PRIMARY KEY CHECK (length(id_hash) = 64 AND id_hash NOT GLOB '*[^0-9a-f]*'),  -- hash cookie __Host-sprava
  spravca    TEXT NOT NULL REFERENCES spravca (id),
  csrf_hash  TEXT NOT NULL CHECK (length(csrf_hash) = 64 AND csrf_hash NOT GLOB '*[^0-9a-f]*'),
  kluc       TEXT NOT NULL,                                         -- id kľúča z prometeum-kluce
  vytvorena  INTEGER NOT NULL,
  aktivna    INTEGER NOT NULL,                                      -- posledná činnosť, zapisuje sa najviac raz za 5 min
  konci      INTEGER NOT NULL CHECK (konci > vytvorena AND konci <= vytvorena + 28800)
) STRICT;
CREATE INDEX relacia_konci ON relacia (konci);
CREATE TRIGGER relacia_bez_predlzenia BEFORE UPDATE OF vytvorena, konci ON relacia
BEGIN
  SELECT RAISE(ABORT, 'session.immutable');
END;

-- Pokusy o zverejnenie. Číslo dostane pokus pri príprave = posledné podpísané + 1; zrušený pokus ho uvoľní.
CREATE TABLE zverejnenie (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  portal        TEXT NOT NULL,                                      -- slug z registra, overuje kód
  cislo         INTEGER NOT NULL CHECK (cislo BETWEEN 1 AND 999999999),
  druh          TEXT NOT NULL,                                      -- obsah | navrat | stiahnutie (kód)
  stav          TEXT NOT NULL CHECK (stav IN ('pripravene', 'podpisane', 'zapisane', 'zrusene')),
  zaklad_etag   TEXT,                                               -- ETag manifestu, z ktorého sa vychádza; NULL = prvé
  manifest      TEXT,                                               -- presný text; po zapísaní pri posledných dvoch
  manifest_hash TEXT CHECK (length(manifest_hash) = 64 AND manifest_hash NOT GLOB '*[^0-9a-f]*'),
  podpis        TEXT,                                               -- prvý riadok podpísaného súboru
  autor         TEXT NOT NULL REFERENCES spravca (id),
  zacate        INTEGER NOT NULL,
  dokoncene     INTEGER,
  kod_chyby     TEXT,
  bez_navratu   INTEGER NOT NULL DEFAULT 0 CHECK (bez_navratu IN (0, 1)),  -- 1 = časť obsahu je stiahnutá či zmazaná
  CHECK (stav NOT IN ('podpisane', 'zapisane') OR (manifest_hash IS NOT NULL AND podpis IS NOT NULL)),
  CHECK (stav <> 'podpisane' OR manifest IS NOT NULL)               -- po páde musí byť čo dopísať
) STRICT;
CREATE UNIQUE INDEX zverejnenie_jedno_naraz ON zverejnenie (portal) WHERE stav IN ('pripravene', 'podpisane');
CREATE UNIQUE INDEX zverejnenie_cislo ON zverejnenie (portal, cislo) WHERE podpis IS NOT NULL;
CREATE TRIGGER zverejnenie_cislo_rastie BEFORE INSERT ON zverejnenie
WHEN NEW.cislo <= (SELECT coalesce(max(cislo), 0) FROM zverejnenie WHERE portal = NEW.portal AND podpis IS NOT NULL)
BEGIN
  SELECT RAISE(ABORT, 'publish.numberTooLow');
END;
CREATE TRIGGER zverejnenie_bez_prepisu BEFORE INSERT ON zverejnenie WHEN EXISTS (SELECT 1 FROM zverejnenie WHERE id = NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'publish.immutable');
END;
CREATE TRIGGER zverejnenie_podpis_ostava BEFORE UPDATE OF portal, cislo, manifest_hash, podpis, stav ON zverejnenie
WHEN OLD.podpis IS NOT NULL AND (NEW.portal <> OLD.portal OR NEW.cislo <> OLD.cislo OR NEW.manifest_hash IS NOT OLD.manifest_hash
  OR NEW.podpis IS NOT OLD.podpis OR (OLD.stav = 'zapisane' AND NEW.stav <> 'zapisane'))
BEGIN
  SELECT RAISE(ABORT, 'publish.immutable');
END;
CREATE TRIGGER zverejnenie_bez_mazania BEFORE DELETE ON zverejnenie
BEGIN
  SELECT RAISE(ABORT, 'publish.immutable');
END;

-- Čo sa nesmie vrátiť na web, ani keď sa databáza portálu obnoví do minulosti. Len id a hash, nikdy obsah.
CREATE TABLE stiahnute (
  portal     TEXT NOT NULL,
  druh       TEXT NOT NULL CHECK (druh IN ('dokument', 'verzia', 'subor')),
  ciel       TEXT NOT NULL,                                         -- id; pri verzii „<dokument>#<číslo>“
  hash       TEXT CHECK (length(hash) = 64 AND hash NOT GLOB '*[^0-9a-f]*'),  -- pri súbore: neprejde ani pod iným id
  natrvalo   INTEGER NOT NULL CHECK (natrvalo IN (0, 1)),           -- 1 = zmazané, 0 = stiahnuté a smie sa znova zverejniť
  cas        INTEGER NOT NULL,
  PRIMARY KEY (portal, druh, ciel),
  CHECK (druh <> 'subor' OR hash IS NOT NULL)
) STRICT;
CREATE INDEX stiahnute_hash ON stiahnute (portal, hash) WHERE hash IS NOT NULL;
CREATE TRIGGER stiahnute_natrvalo_ostava BEFORE DELETE ON stiahnute WHEN OLD.natrvalo = 1
BEGIN
  SELECT RAISE(ABORT, 'withdrawn.permanent');
END;
CREATE TRIGGER stiahnute_natrvalo_plati BEFORE UPDATE ON stiahnute WHEN OLD.natrvalo = 1
BEGIN
  SELECT RAISE(ABORT, 'withdrawn.permanent');
END;
CREATE TRIGGER stiahnute_bez_prepisu BEFORE INSERT ON stiahnute
WHEN EXISTS (SELECT 1 FROM stiahnute WHERE portal = NEW.portal AND druh = NEW.druh AND ciel = NEW.ciel)
BEGIN
  SELECT RAISE(ABORT, 'withdrawn.exists');
END;

-- Audit: zámer sa zapíše pred akciou, výsledok po nej (dva riadky s rovnakou žiadosťou). Zapisuje sa vždy bez id.
CREATE TABLE audit (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  cas        INTEGER NOT NULL,
  ziadost    TEXT NOT NULL CHECK (length(ziadost) = 22),
  spravca    TEXT,                                                  -- NULL = plánovač; bez cudzieho kľúča zámerne
  akcia      TEXT NOT NULL,
  portal     TEXT,
  ciel       TEXT,                                                  -- id objektu, nikdy jeho obsah
  faza       TEXT NOT NULL CHECK (faza IN ('zamer', 'hotovo', 'odmietnute', 'chyba')),
  kod        TEXT                                                   -- stabilný kód odmietnutia či chyby
) STRICT;
CREATE INDEX audit_cas ON audit (cas);
CREATE TRIGGER audit_bez_prepisu BEFORE INSERT ON audit WHEN EXISTS (SELECT 1 FROM audit WHERE id = NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'audit.immutable');
END;
CREATE TRIGGER audit_bez_zmeny BEFORE UPDATE ON audit
BEGIN
  SELECT RAISE(ABORT, 'audit.immutable');
END;
CREATE TRIGGER audit_bez_mazania BEFORE DELETE ON audit WHEN OLD.cas > unixepoch() - 63072000  -- 2 roky
BEGIN
  SELECT RAISE(ABORT, 'audit.immutable');
END;

-- =====================================================================================================================
-- DATABÁZA prometeum-portal-<slug> (EÚ) – obsah jedného portálu. Každý portál má vlastnú databázu aj väzbu.
-- =====================================================================================================================

-- Všetko, čo sa tlačí: stránka, položka (článok, oznam…), údaje webu, téma, rubriky, údaje portálu.
CREATE TABLE dokument (
  id            TEXT PRIMARY KEY CHECK (length(id) BETWEEN 1 AND 64 AND id NOT GLOB '*[^A-Za-z0-9_-]*'),  -- ADR-0011
  druh          TEXT NOT NULL,                                      -- stranka | polozka | web | tema | rubriky | portal
  zdroj         TEXT,                                               -- pri položke zdroj dotazu (ADR-0015)
  vytvoril      TEXT NOT NULL,                                      -- id správcu (iná databáza, bez cudzieho kľúča)
  vytvoreny     INTEGER NOT NULL,
  verzia        INTEGER,                                            -- posledná verzia; NULL = ešte bez obsahu
  verzia_riadku INTEGER NOT NULL DEFAULT 1 CHECK (verzia_riadku > 0),  -- súbežná úprava (ADR-0022, bod 2)
  kos_od        INTEGER,                                            -- NULL = nie je v koši
  CHECK ((druh = 'polozka') = (zdroj IS NOT NULL)),
  FOREIGN KEY (id, verzia) REFERENCES verzia (dokument, cislo)      -- verzia musí existovať
) STRICT;
CREATE INDEX dokument_druh ON dokument (druh, zdroj) WHERE kos_od IS NULL;
CREATE UNIQUE INDEX dokument_jediny ON dokument (druh) WHERE druh IN ('web', 'tema', 'rubriky', 'portal');

-- Adresa stránky v portáli ('' = úvod). Jedinečná aj oproti košu – obnova z koša nesmie naraziť.
CREATE TABLE stranka (
  dokument   TEXT PRIMARY KEY REFERENCES dokument (id) ON DELETE CASCADE,
  cesta      TEXT NOT NULL UNIQUE CHECK (length(cesta) <= 64 AND cesta NOT GLOB '*[^a-z0-9-]*')
) STRICT;

-- Verzie sa nemenia, len pribúdajú. Obsah je JSON overený jadrom (parsePage, parseWeb, parsePolozky…).
CREATE TABLE verzia (
  dokument   TEXT NOT NULL REFERENCES dokument (id) ON DELETE CASCADE,
  cislo      INTEGER NOT NULL CHECK (cislo > 0),
  obsah      TEXT NOT NULL CHECK (length(CAST(obsah AS BLOB)) <= 1048576),
  hash       TEXT NOT NULL CHECK (length(hash) = 64 AND hash NOT GLOB '*[^0-9a-f]*'),
  autor      TEXT NOT NULL,
  cas        INTEGER NOT NULL,
  PRIMARY KEY (dokument, cislo)
) STRICT;
CREATE TRIGGER verzia_bez_prepisu BEFORE INSERT ON verzia
WHEN EXISTS (SELECT 1 FROM verzia WHERE dokument = NEW.dokument AND cislo = NEW.cislo)
BEGIN
  SELECT RAISE(ABORT, 'version.immutable');
END;
CREATE TRIGGER verzia_bez_zmeny BEFORE UPDATE ON verzia
BEGIN
  SELECT RAISE(ABORT, 'version.immutable');
END;

-- Obrázok alebo PDF (materiál) v buckete prometeum-subory (kľúč <slug>/<hash>.<typ>). Pôvodné meno súboru sa neukladá.
-- PDF zatiaľ na web ísť nevie (manifest typ pdf nemá); povolí ho až samostatný ADR.
CREATE TABLE subor (
  id            TEXT PRIMARY KEY CHECK (length(id) = 22),
  hash          TEXT NOT NULL CHECK (length(hash) = 64 AND hash NOT GLOB '*[^0-9a-f]*'),
  typ           TEXT NOT NULL CHECK (typ <> 'svg'),                 -- jpg | png | webp | avif | pdf (kód)
  velkost       INTEGER NOT NULL CHECK (velkost > 0),
  sirka         INTEGER CHECK (sirka > 0),                          -- pri pdf NULL
  vyska         INTEGER CHECK (vyska > 0),
  popis         TEXT NOT NULL CHECK (length(popis) BETWEEN 1 AND 200),  -- na vyhľadanie v správe
  zdroj         TEXT,                                               -- zdroj a licencia
  autor_diela   TEXT,                                               -- nepovinné; systém meno nikdy nevyžaduje
  osoby         TEXT NOT NULL,                                      -- potvrdzuje nahrávajúci
  nahral        TEXT NOT NULL,
  nahraty       INTEGER NOT NULL,
  kos_od        INTEGER,
  CHECK ((typ = 'pdf') = (sirka IS NULL) AND (typ = 'pdf') = (vyska IS NULL)),
  -- Pravidlo vlastníka: fotky žiakov na Prometeum nepatria, ani v PDF (ADR-0023).
  CHECK (osoby IN ('ziadne', 'verejne-znama')),
  UNIQUE (hash, typ)
) STRICT;

-- Ktorá verzia používa ktorý súbor: kontrola pri tlači a pred zmazaním.
CREATE TABLE verzia_subor (
  dokument   TEXT NOT NULL,
  cislo      INTEGER NOT NULL,
  subor      TEXT NOT NULL REFERENCES subor (id),                   -- použitý súbor sa nedá zmazať
  PRIMARY KEY (dokument, cislo, subor),
  FOREIGN KEY (dokument, cislo) REFERENCES verzia (dokument, cislo) ON DELETE CASCADE
) STRICT;
CREATE INDEX verzia_subor_subor ON verzia_subor (subor);

-- Čo presne je v zverejnení (id z platformy). Drží sa pri posledných dvoch; staršie sa po zverejnení zmažú.
CREATE TABLE snimka (
  zverejnenie INTEGER NOT NULL CHECK (zverejnenie > 0),
  dokument    TEXT NOT NULL,
  verzia      INTEGER NOT NULL,
  cesta       TEXT,
  PRIMARY KEY (zverejnenie, dokument),
  FOREIGN KEY (dokument, verzia) REFERENCES verzia (dokument, cislo)  -- zverejnená verzia sa nezmaže omylom
) STRICT;
CREATE INDEX snimka_verzia ON snimka (dokument, verzia);

-- =====================================================================================================================
-- DATABÁZA prometeum-kluce (EÚ) – bezpečnostné kľúče a čísla podpisov. Väzba len vo Workeri prometeum-kluce;
-- správa ju nevidí. Neobsahuje e-maily ani mená. Nikdy sa neobnovuje do minulosti – použije sa KOD_OBNOVY.
-- =====================================================================================================================

CREATE TABLE kluc (
  id          TEXT PRIMARY KEY CHECK (length(id) BETWEEN 16 AND 1364 AND id NOT GLOB '*[^A-Za-z0-9_-]*'),  -- credential id
  spravca     TEXT NOT NULL CHECK (length(spravca) = 22),
  nazov       TEXT NOT NULL CHECK (length(nazov) BETWEEN 1 AND 40),  -- napr. „kľúč 2 – trezor“
  algoritmus  TEXT NOT NULL CHECK (algoritmus IN ('es384')),        -- ADR-0024; nový druh = prestavba tabuľky
  spki        BLOB NOT NULL UNIQUE CHECK (length(spki) = CASE algoritmus WHEN 'es384' THEN 120 ELSE -1 END),  -- ten istý kľúč dvakrát neprejde
  pocitadlo   INTEGER NOT NULL DEFAULT 0 CHECK (pocitadlo >= 0),
  stav        TEXT NOT NULL CHECK (stav IN ('aktivny', 'odobraty')),
  vytvoreny   INTEGER NOT NULL
) STRICT;
CREATE TRIGGER kluc_odobraty_ostava BEFORE UPDATE OF stav, spki, algoritmus, spravca ON kluc
WHEN OLD.stav = 'odobraty' OR NEW.spki <> OLD.spki OR NEW.algoritmus <> OLD.algoritmus OR NEW.spravca <> OLD.spravca
BEGIN
  SELECT RAISE(ABORT, 'key.immutable');
END;
CREATE TRIGGER kluc_bez_prepisu BEFORE INSERT ON kluc WHEN EXISTS (SELECT 1 FROM kluc WHERE id = NEW.id OR spki = NEW.spki)
BEGIN
  SELECT RAISE(ABORT, 'key.exists');
END;

-- Výzva platí 2 minúty a raz: overenie ju zmaže (DELETE … RETURNING) skôr, než overí podpis.
CREATE TABLE vyzva (
  hash       TEXT PRIMARY KEY CHECK (length(hash) = 64 AND hash NOT GLOB '*[^0-9a-f]*'),
  spravca    TEXT NOT NULL,
  ucel       TEXT NOT NULL CHECK (ucel IN ('prihlasenie', 'akcia', 'zverejnenie', 'registracia')),
  odtlacok   TEXT CHECK (length(odtlacok) = 64 AND odtlacok NOT GLOB '*[^0-9a-f]*'),
  -- akcia: SHA-256 akcie a parametrov · zverejnenie: celej podpisovanej správy · registracia: id a SPKI nového kľúča
  vydana     INTEGER NOT NULL,
  plati_do   INTEGER NOT NULL CHECK (plati_do > vydana AND plati_do <= vydana + 120),
  CHECK (ucel = 'prihlasenie' OR odtlacok IS NOT NULL)
) STRICT;

-- Použité kódy obnovy. Kód platí raz a otvorí registráciu na 15 minút.
CREATE TABLE kod (
  hash          TEXT PRIMARY KEY CHECK (length(hash) = 64 AND hash NOT GLOB '*[^0-9a-f]*'),
  pouzity       INTEGER NOT NULL,
  registracia_do INTEGER NOT NULL CHECK (registracia_do <= pouzity + 900)
) STRICT;
CREATE TRIGGER kod_bez_prepisu BEFORE INSERT ON kod WHEN EXISTS (SELECT 1 FROM kod WHERE hash = NEW.hash)
BEGIN
  SELECT RAISE(ABORT, 'code.used');
END;
CREATE TRIGGER kod_bez_zmeny BEFORE UPDATE ON kod
BEGIN
  SELECT RAISE(ABORT, 'code.used');
END;
CREATE TRIGGER kod_bez_mazania BEFORE DELETE ON kod
BEGIN
  SELECT RAISE(ABORT, 'code.used');
END;

-- Posledné podpísané číslo portálu. Ďalšie smie byť len o jedno vyššie. Prvý riadok začína od spodnej hranice v repozitári.
CREATE TABLE podpisane (
  portal        TEXT PRIMARY KEY,
  cislo         INTEGER NOT NULL CHECK (cislo BETWEEN 1 AND 999999999),
  sprava_hash   TEXT NOT NULL CHECK (length(sprava_hash) = 64 AND sprava_hash NOT GLOB '*[^0-9a-f]*'),
  cas           INTEGER NOT NULL
) STRICT;
CREATE TRIGGER podpisane_bez_prepisu BEFORE INSERT ON podpisane WHEN EXISTS (SELECT 1 FROM podpisane WHERE portal = NEW.portal)
BEGIN
  SELECT RAISE(ABORT, 'signature.exists');
END;
CREATE TRIGGER podpisane_o_jedno BEFORE UPDATE ON podpisane WHEN NEW.portal <> OLD.portal OR NEW.cislo <> OLD.cislo + 1
BEGIN
  SELECT RAISE(ABORT, 'signature.numberGap');
END;
CREATE TRIGGER podpisane_bez_mazania BEFORE DELETE ON podpisane
BEGIN
  SELECT RAISE(ABORT, 'signature.immutable');
END;
