// Lýceum – vzorová téma šablóny ako dáta (ADR-0014, katalóg C3). Farby = predvolené témy ADR-0012; prejde overením
// aj kontrolou farieb bez úprav (test). / The Lyceum sample theme as plain data; passes parsing and colour checks as is.
import type { TemaSablony } from '../sablona.ts';
import { hlbokoZmraz } from '../zaznam.ts';

export const LYCEUM: TemaSablony = hlbokoZmraz<TemaSablony>({
  schema: 1,
  id: 'lyceum',
  charakter: 'vyvazena',
  akcent: { odtien: 42, sytost: 0.17, polarita: 'svetly-text' },
  neutraly: null,
  // Rubriky: oranžová, tyrkysová, modrá, jantárová, fialová, zelená. / Category hues.
  kategorie: { odtiene: [42, 195, 262, 75, 305, 135], sytost: 0.17 },
  zaoblenie: { ovladac: 'pilulka', karta: 24, sekcia: 28, obrazok: 24 },
  okraj: { hrubka: 1, farba: 'jemna' },
  ciara: { sekcie: 'tenka' },
  tien: 'makky',
  pohyb: { hover: 'zdvih' },
  hustota: 1,
  sirka: 75,
  ciel: { min: 44 },
  ikony: { hrubka: 1.6 },
  pisma: {
    nadpisy: { rodina: 'kniha', hrubka: 600, velkePismena: false, prestrkanie: 0, riadkovanie: 1.1, mierka: 'kompaktna' },
    displej: true,
    telo: { rodina: 'rozhranie', mierka: 1 },
    meta: { rodina: 'rozhranie' },
    nadtitulok: { velkePismena: true, prestrkanie: 0.08, farba: 'akcent', styl: 'text' },
    citat: { rodina: 'kniha', kurziva: true },
    tlacidla: { hrubka: 700, velkePismena: false, prestrkanie: 0 },
  },
  obrazky: { popis: 'normalny', ram: 'ziadny' },
  hlavicka: { variant: 'dva-riadky', povrch: 'stranka', lista: { povrch: 'tlmeny', den: true }, aktivna: 'podciarknutie', jazyky: 'text' },
  pata: { variant: 'stlpce', stlpce: 3, povrch: 'tmavy', dekor: 'ziadny', zaoblenieHore: false },
});
