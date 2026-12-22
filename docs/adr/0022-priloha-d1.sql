-- Príloha ADR-0022: návrh schém D1 pre prvú verziu správy. Nie je to migrácia – tá vznikne v PR 4a, 4b a 5.
-- Annex to ADR-0022: proposed D1 schemas (three databases). Not a migration.
--
-- Spoločné pravidlá:
--   * čas je celé číslo: sekundy od 1. 1. 1970 UTC; id tvorí server (náhodných 16 bajtov, base64url, 22 znakov);
--   * tajomstvo (relácia, token, výzva, kód) sa ukladá len ako SHA-256 v hex, nikdy v čistom tvare;
--   * CHECK stráži len to, čo sa nikdy nerozšíri. Zoznamy, ktoré budú rásť (druh dokumentu, typ súboru, akcia, rola),
--     stráži kód – SQLite vie CHECK zmeniť len prestavbou tabuľky;
--   * STRICT tabuľky, cudzie kľúče zapnuté, len parametrizované dopyty.

-- =====================================================================================================================
-- DATABÁZA prometeum-platforma (EÚ) – kto smie čo a čo sa stalo. Väzba len v správe.
-- =====================================================================================================================

CREATE TABLE spravca (
  id         TEXT PRIMARY KEY CHECK (length(id) = 22),
  email      TEXT NOT NULL UNIQUE CHECK (email = lower(email) AND length(email) BETWEEN 3 AND 254),
  meno       TEXT NOT NULL CHECK (length(meno) BETWEEN 1 AND 80),   -- zobrazované v správe, smie byť prezývka
  vlastnik   INTEGER NOT NULL DEFAULT 0 CHECK (vlastnik IN (0, 1)),
  aktivny    INTEGER NOT NULL DEFAULT 1 CHECK (aktivny IN (0, 1)),
  vytvoreny  INTEGER NOT NULL,
  verzia     INTEGER NOT NULL DEFAULT 1                             -- súbežná úprava (ADR-0022, bod 3)
) STRICT;

CREATE TABLE skupina (
  portal     TEXT NOT NULL,                                         -- slug z registra, overuje kód
  id         TEXT NOT NULL CHECK (length(id) = 22),
  nazov      TEXT NOT NULL CHECK (length(nazov) BETWEEN 1 AND 80),
  PRIMARY KEY (portal, id)
) STRICT;

-- Rola v portáli. skupina = '*' znamená celý portál. Bez riadka niet práva.
CREATE TABLE clenstvo (
  spravca    TEXT NOT NULL REFERENCES spravca (id),
  portal     TEXT NOT NULL,
  skupina    TEXT NOT NULL,
  rola       TEXT NOT NULL,                                         -- autor | redaktor | spravca-portalu (kód)
  PRIMARY KEY (spravca, portal, skupina)
) STRICT;

-- Relácia správy a jej čerstvosť. Riadok zanikne odhlásením, po 1 h nečinnosti alebo po 8 h.
CREATE TABLE relacia (
  id_hash    TEXT PRIMARY KEY CHECK (length(id_hash) = 64),         -- SHA-256 hodnoty cookie __Host-sprava
  spravca    TEXT NOT NULL REFERENCES spravca (id),
  csrf_hash  TEXT NOT NULL CHECK (length(csrf_hash) = 64),
  kluc       TEXT NOT NULL,                                         -- id kľúča, ktorým sa človek prihlásil
  vytvorena  INTEGER NOT NULL,
  aktivna    INTEGER NOT NULL,                                      -- posledná činnosť, zapisuje sa najviac raz za 5 min
  konci      INTEGER NOT NULL CHECK (konci <= vytvorena + 28800),
  cerstva_do INTEGER NOT NULL DEFAULT 0                             -- čerstvé overenie kľúčom platí do (≤ 10 min)
) STRICT;
CREATE INDEX relacia_konci ON relacia (konci);

-- Zverejnenia: číslo len rastie, súbežne beží najviac jedno na portál.
CREATE TABLE zverejnenie (
  portal        TEXT NOT NULL,
  cislo         INTEGER NOT NULL CHECK (cislo > 0),
  druh          TEXT NOT NULL,                                      -- obsah | navrat | stiahnutie (kód)
  stav          TEXT NOT NULL CHECK (stav IN ('pripravene', 'podpisane', 'zapisane', 'zrusene', 'chyba')),
  zaklad_etag   TEXT,                                               -- ETag manifestu, z ktorého sa vychádza; NULL = prvé
  manifest      TEXT,                                               -- presný text; drží sa pri posledných dvoch číslach
  manifest_hash TEXT CHECK (length(manifest_hash) = 64),
  podpis        TEXT,                                               -- prvý riadok podpísaného súboru
  autor         TEXT NOT NULL REFERENCES spravca (id),
  zacate        INTEGER NOT NULL,
  dokoncene     INTEGER,
  kod_chyby     TEXT,
  bez_navratu   INTEGER NOT NULL DEFAULT 0 CHECK (bez_navratu IN (0, 1)),  -- 1 = časť obsahu bola zmazaná natrvalo
  PRIMARY KEY (portal, cislo),
  CHECK (stav NOT IN ('podpisane', 'zapisane') OR (manifest_hash IS NOT NULL AND podpis IS NOT NULL))
) STRICT;
CREATE UNIQUE INDEX zverejnenie_jedno_naraz ON zverejnenie (portal) WHERE stav IN ('pripravene', 'podpisane');

-- Audit: len pridávať. Zámer sa zapíše pred akciou, výsledok po nej (dva riadky s rovnakou žiadosťou).
CREATE TABLE audit (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  cas        INTEGER NOT NULL,
  ziadost    TEXT NOT NULL CHECK (length(ziadost) = 22),
  spravca    TEXT,                                                  -- NULL = plánovač; bez cudzieho kľúča zámerne
  akcia      TEXT NOT NULL,
  portal     TEXT,
  ciel       TEXT,                                                  -- id objektu, nikdy jeho obsah
  faza       TEXT NOT NULL CHECK (faza IN ('zamer', 'hotovo', 'odmietnute', 'chyba')),
  kod        TEXT,                                                  -- stabilný kód odmietnutia či chyby
  pred_hash  TEXT,
  po_hash    TEXT
) STRICT;
CREATE INDEX audit_cas ON audit (cas);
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
  id            TEXT PRIMARY KEY CHECK (length(id) BETWEEN 1 AND 64),  -- syntax id bloku (ADR-0011)
  druh          TEXT NOT NULL,                                      -- stranka | polozka | web | tema | rubriky | portal
  zdroj         TEXT,                                               -- pri položke zdroj dotazu (ADR-0015)
  skupina       TEXT NOT NULL,                                      -- '*' = len celý portál
  vytvoril      TEXT NOT NULL,                                      -- id správcu (iná databáza, bez cudzieho kľúča)
  vytvoreny     INTEGER NOT NULL,
  verzia        INTEGER NOT NULL DEFAULT 0 CHECK (verzia >= 0),     -- číslo poslednej verzie obsahu
  verzia_riadku INTEGER NOT NULL DEFAULT 1 CHECK (verzia_riadku > 0),
  stiahnuty_od  INTEGER,                                            -- stiahnutý z webu; návrat ho neukáže
  kos_od        INTEGER,                                            -- NULL = nie je v koši
  CHECK ((druh = 'polozka') = (zdroj IS NOT NULL))
) STRICT;
CREATE INDEX dokument_druh ON dokument (druh, zdroj) WHERE kos_od IS NULL;

-- Adresa stránky v portáli ('' = úvod). Jedinečná aj oproti košu – obnova z koša nesmie naraziť.
CREATE TABLE stranka (
  dokument   TEXT PRIMARY KEY REFERENCES dokument (id) ON DELETE CASCADE,
  cesta      TEXT NOT NULL UNIQUE CHECK (length(cesta) <= 64)
) STRICT;

-- Verzie sa nemenia, len pribúdajú. Obsah je JSON overený jadrom (parsePage, parseWeb, parsePolozky…).
CREATE TABLE verzia (
  dokument   TEXT NOT NULL REFERENCES dokument (id) ON DELETE CASCADE,
  cislo      INTEGER NOT NULL CHECK (cislo > 0),
  obsah      TEXT NOT NULL CHECK (length(CAST(obsah AS BLOB)) <= 1048576),
  hash       TEXT NOT NULL CHECK (length(hash) = 64),
  autor      TEXT NOT NULL,
  cas        INTEGER NOT NULL,
  PRIMARY KEY (dokument, cislo)
) STRICT;
CREATE TRIGGER verzia_bez_zmeny BEFORE UPDATE ON verzia
BEGIN
  SELECT RAISE(ABORT, 'version.immutable');
END;

-- Obrázok alebo PDF v buckete prometeum-subory (kľúč <slug>/<hash>.<typ>). Pôvodné meno súboru sa neukladá.
CREATE TABLE subor (
  id            TEXT PRIMARY KEY CHECK (length(id) = 22),
  hash          TEXT NOT NULL CHECK (length(hash) = 64),
  typ           TEXT NOT NULL,                                      -- jpg | png | webp | avif | pdf (kód, ADR-0023)
  velkost       INTEGER NOT NULL CHECK (velkost > 0),
  sirka         INTEGER CHECK (sirka > 0),                          -- pri pdf NULL
  vyska         INTEGER CHECK (vyska > 0),
  skupina       TEXT NOT NULL,
  popis         TEXT NOT NULL CHECK (length(popis) BETWEEN 1 AND 200),  -- na vyhľadanie v správe
  zdroj         TEXT,                                               -- zdroj a licencia
  autor_diela   TEXT,                                               -- nepovinné; systém meno nikdy nevyžaduje
  osoby         TEXT NOT NULL,                                      -- ziadne | verejne-znama | so-suhlasom (len pdf) – kód
  nahral        TEXT NOT NULL,
  nahraty       INTEGER NOT NULL,
  verzia_riadku INTEGER NOT NULL DEFAULT 1,
  stiahnuty_od  INTEGER,
  kos_od        INTEGER,
  CHECK ((typ = 'pdf') = (sirka IS NULL) AND (typ = 'pdf') = (vyska IS NULL)),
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

-- Čo presne bolo v zverejnení č. N: verzia a adresa každého dokumentu. Z toho sa dá portál vytlačiť znova.
CREATE TABLE snimka (
  cislo      INTEGER NOT NULL CHECK (cislo > 0),
  dokument   TEXT NOT NULL,
  verzia     INTEGER NOT NULL,
  cesta      TEXT,
  PRIMARY KEY (cislo, dokument),
  FOREIGN KEY (dokument, verzia) REFERENCES verzia (dokument, cislo)  -- trvalé zmazanie musí najprv odobrať riadky snímky
) STRICT;
CREATE INDEX snimka_verzia ON snimka (dokument, verzia);

-- =====================================================================================================================
-- DATABÁZA prometeum-kluce (EÚ) – bezpečnostné kľúče a čísla podpisov. Väzba len vo Workeri prometeum-kluce;
-- správa ju nevidí. Neobsahuje e-maily ani mená.
-- =====================================================================================================================

CREATE TABLE kluc (
  id          TEXT PRIMARY KEY CHECK (length(id) BETWEEN 16 AND 1364),  -- credential id, base64url
  spravca     TEXT NOT NULL CHECK (length(spravca) = 22),
  nazov       TEXT NOT NULL CHECK (length(nazov) BETWEEN 1 AND 40),  -- napr. „kľúč 2 – trezor“
  spki        BLOB NOT NULL CHECK (length(spki) = 91),              -- verejný kľúč P-256
  pocitadlo   INTEGER NOT NULL DEFAULT 0 CHECK (pocitadlo >= 0),
  podpisuje   INTEGER NOT NULL DEFAULT 0 CHECK (podpisuje IN (0, 1)),  -- smie potvrdiť zverejnenie
  spravuje    INTEGER NOT NULL DEFAULT 0 CHECK (spravuje IN (0, 1)),   -- smie pridať a odobrať kľúče (vlastník)
  stav        TEXT NOT NULL CHECK (stav IN ('aktivny', 'zablokovany', 'odstraneny')),
  vytvoreny   INTEGER NOT NULL
) STRICT;
CREATE INDEX kluc_spravca ON kluc (spravca) WHERE stav = 'aktivny';

-- Výzva platí 2 minúty a raz: overenie ju zmaže (DELETE … RETURNING) skôr, než overí podpis.
CREATE TABLE vyzva (
  hash       TEXT PRIMARY KEY CHECK (length(hash) = 64),
  spravca    TEXT NOT NULL,
  ucel       TEXT NOT NULL CHECK (ucel IN ('prihlasenie', 'cerstvost', 'akcia', 'zverejnenie', 'registracia')),
  odtlacok   TEXT,                                                  -- SHA-256 akcie a parametrov, resp. manifestu
  plati_do   INTEGER NOT NULL,
  -- IS NOT NULL je nutné: CHECK s výsledkom NULL by v SQLite prešiel.
  CHECK (ucel NOT IN ('akcia', 'zverejnenie', 'registracia') OR (odtlacok IS NOT NULL AND length(odtlacok) = 64))
) STRICT;

-- Pozvánka na prvý kľúč (24 h) a použité kódy obnovy.
CREATE TABLE kod (
  hash       TEXT PRIMARY KEY CHECK (length(hash) = 64),
  spravca    TEXT NOT NULL,
  druh       TEXT NOT NULL CHECK (druh IN ('pozvanka', 'obnova')),
  plati_do   INTEGER NOT NULL,
  pouzity    INTEGER
) STRICT;

-- Najvyššie podpísané číslo portálu. Nikdy neklesne, ani po obnove iných databáz.
CREATE TABLE podpisane (
  portal        TEXT PRIMARY KEY,
  cislo         INTEGER NOT NULL CHECK (cislo > 0),
  manifest_hash TEXT NOT NULL CHECK (length(manifest_hash) = 64),
  cas           INTEGER NOT NULL
) STRICT;
CREATE TRIGGER podpisane_len_rastie BEFORE UPDATE ON podpisane WHEN NEW.cislo <= OLD.cislo
BEGIN
  SELECT RAISE(ABORT, 'signature.numberTooLow');
END;
