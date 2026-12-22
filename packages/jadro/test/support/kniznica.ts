// Testovacie dáta: web knižnice (téma Lýceum) – údaje webu a stránky Domov, Novinky, Maturanti a [Názov] podľa
// katalógu C3 (M1-5), len s rozloženiami v1. Krátke zástupné texty, žiadne osobné údaje ani skutočné mená.
// Test data: the library site and its four pages, v1 layouts only, placeholder texts, no personal data.

type Json = Record<string, unknown>;

/** Kontext portálu knižnice: jazyky z registra, 6 kategórií témy Lýceum. / Portal and theme context. */
export const KNIZNICA_CONTEXT = Object.freeze({ languages: Object.freeze(['sk', 'cs', 'en'] as const), defaultLanguage: 'sk' as const, categories: 6 });

export const text = (value: string): Json => ({ type: 'text', text: value });
const sk = (value: string): Json => ({ sk: value });
const skContent = (value: string): Json => ({ sk: [text(value)] });
const page = (stranka: string): Json => ({ stranka });

export const webKniznice = (): Json => ({
  schema: 1,
  nazov: { sk: 'Knižnica', cs: 'Knihovna', en: 'Library' },
  podnadpis: { sk: 'Školská knižnica na platforme Prometeum', cs: 'Školní knihovna na platformě Prometeum', en: 'A school library on Prometeum' },
  popis: sk('Knihy, odporúčania a tvorba žiakov našej školy.'),
  logo: { emblem: 'plamen-kniha' },
  ponuka: [
    { odkaz: page('domov'), text: { sk: 'Domov', cs: 'Domů', en: 'Home' } },
    { odkaz: page('novinky'), text: { sk: 'Novinky', cs: 'Novinky', en: 'News' } },
    { odkaz: page('maturanti'), text: { sk: 'Maturanti', cs: 'Maturanti', en: 'School leavers' } },
    { odkaz: page('casopis'), text: { sk: 'Časopis [Názov]', en: '[Názov] magazine' } },
    { odkaz: '/katalog/', text: sk('Katalóg') },
  ],
  kontakt: { adresa: '[Názov školy], [Ulica 1], [PSČ Mesto]', telefon: '+421 2 0000 0000', email: 'mailto:kniznica@skola.example' },
  pata: [
    { nadpis: sk('Knižnica'), odkazy: [{ odkaz: page('o-kniznici'), text: sk('O knižnici') }, { odkaz: page('vypozicny-poriadok'), text: sk('Výpožičný poriadok') }] },
    { nadpis: { sk: 'Pre žiakov', en: 'For students' }, odkazy: [{ odkaz: page('maturanti'), text: sk('Maturanti') }, { odkaz: 'https://edu.example/rozvrh', text: sk('Rozvrh') }] },
  ],
});

const domov = (): Json => ({
  schema: 1,
  sekcie: [
    {
      typ: 'uvod',
      variant: 'delene',
      obrazokStrana: 'vpravo',
      pomer: '1:1',
      nadtitulok: sk('Školská knižnica'),
      nadpis: { sk: 'Čítanie, ktoré otvára svet', cs: 'Čtení, které otevírá svět', en: 'Reading that opens the world' },
      perex: { sk: [text('Požičajte si knihu, nájdite materiály k maturite alebo si prečítajte školský časopis.')], en: [text('Borrow a book or read the school magazine.')] },
      tlacidla: [
        { odkaz: '#s-novinky', text: { sk: 'Čo je nové', en: 'What is new' }, druh: 'hlavne' },
        { odkaz: page('katalog'), text: sk('Katalóg kníh'), druh: 'vedlajsie' },
      ],
      obrazok: { subor: 'police', sirka: 1040, vyska: 760, alt: { sk: 'Police s knihami v školskej knižnici', en: 'Bookshelves in the school library' }, popis: skContent('Zástupná ilustrácia') },
    },
    { typ: 'pas-dnes', nadpis: sk('Dnes v Prometeu'), zdroje: ['otazka-dna', 'meniny', 'vyrocie-dna', 'citat-dna'] },
    {
      typ: 'mriezka',
      nadpis: sk('Čo nájdete v knižnici'),
      karta: 'ikona-hore',
      rozvrhnutie: 'rovnomerne',
      minSirka: 340,
      polozky: [
        { nazov: sk('Výročia autorov'), popis: skContent('Spisovatelia a diela, ktorých výročie si práve pripomíname.'), ikona: 'kalendar', kategoria: 0, odkaz: page('vyrocia') },
        { nazov: sk('Jazykové okienko'), popis: skContent('Krátke rady o pravopise a štylistike.'), ikona: 'jazyk', kategoria: 1, odkaz: page('jazykove-okienko') },
        { nazov: sk('Pomoc maturantom'), popis: skContent('Rozbory diel a tipy na ústnu skúšku.'), ikona: 'ciapka', kategoria: 2, odkaz: page('maturanti') },
        { nazov: sk('Tvorivosť žiakov'), popis: skContent('Básne, poviedky a ilustrácie našich žiakov.'), ikona: 'pero', kategoria: 3, odkaz: page('tvorivost') },
        { nazov: sk('Časopis [Názov]'), popis: skContent('Školský časopis – všetky čísla na čítanie online.'), ikona: 'casopis', kategoria: 4, odkaz: page('casopis') },
        { nazov: sk('Galéria'), popis: skContent('Fotografie z besied a podujatí knižnice.'), ikona: 'fotoaparat', kategoria: 5, odkaz: page('galeria') },
      ],
    },
    {
      typ: 'dvojstlpec',
      id: 'novinky',
      pomer: '2:1',
      hlavny: {
        typ: 'zoznam',
        variant: 'riadky-miniatura',
        nadpis: sk('Novinky'),
        odkazHlavicky: { odkaz: page('novinky'), text: sk('Všetky novinky') },
        dotaz: { zdroj: 'clanky', poradie: 'najnovsie', pocet: 3 },
      },
      bocny: {
        typ: 'zvyraznene',
        variant: 'panel',
        povrch: 'tlmeny',
        nadpis: sk('Kniha mesiaca'),
        dotaz: { zdroj: 'kniha-mesiaca' },
        tlacidlo: { odkaz: page('katalog'), text: sk('Pozrieť v katalógu') },
      },
    },
    {
      typ: 'mriezka',
      nadpis: sk('Čitatelia odporúčajú'),
      karta: 'obalka-vedla',
      odkazHlavicky: { odkaz: page('pridat-odporucanie'), text: sk('Pridať odporúčanie') },
      dotaz: { zdroj: 'odporucania', poradie: 'najnovsie', pocet: 3 },
    },
    {
      typ: 'kontakt',
      id: 'navsteva',
      skupina: 'navsteva',
      povrch: 'tlmeny',
      nadpis: sk('Navštívte nás'),
      hodiny: [
        { dni: sk('Pondelok – štvrtok'), cas: sk('7.30 – 15.00') },
        { dni: sk('Piatok'), cas: sk('7.30 – 13.00') },
      ],
      miesto: sk('[Poschodie a číslo miestnosti]'),
      mapa: { subor: 'planik', sirka: 960, vyska: 600, alt: sk('Plánik: cesta od vchodu do knižnice') },
    },
    {
      typ: 'cislovany-zoznam',
      variant: 'kroky-kruh',
      skupina: 'navsteva',
      nadpis: sk('Ako si požičať knihu'),
      polozky: [
        { nazov: sk('Vyberte si knihu'), popis: skContent('V katalógu alebo priamo v regáli.') },
        { nazov: sk('Ukážte preukaz'), popis: skContent('Stačí žiacky preukaz.') },
        { nazov: sk('Vráťte do mesiaca'), popis: skContent('Výpožičku vám radi predĺžime.') },
      ],
    },
    {
      typ: 'vyzva',
      povrch: 'akcent',
      sirkaPozadia: 'obsah',
      motiv: 'knihy-bublina',
      nadpis: sk('Nevieš, čo čítať? Opýtaj sa v knižnici'),
      text: skContent('Poradíme ti knihu podľa nálady.'),
      tlacidla: [
        { odkaz: page('kontakt'), text: sk('Napísať knižnici') },
        { odkaz: '#s-navsteva', text: sk('Kde nás nájdete') },
      ],
    },
  ],
});

const novinky = (): Json => ({
  schema: 1,
  sekcie: [
    {
      typ: 'uvod',
      variant: 'jednoduchy',
      nadtitulok: sk('Knižnica'),
      nadpis: { sk: 'Novinky z knižnice', en: 'Library news' },
      perex: skContent('Nové knihy, podujatia, súťaže a jazykové okienko – všetko na jednom mieste.'),
    },
    { typ: 'zoznam', variant: 'oznamy', povrch: 'varovanie', nadpis: sk('Dôležité oznamy'), dotaz: { zdroj: 'oznamy', poradie: 'najnovsie', pocet: 3 } },
    {
      typ: 'dvojstlpec',
      pomer: '2:1',
      mobilPoradie: 'hlavny-prvy',
      hlavny: {
        typ: 'zoznam',
        id: 'spravy',
        variant: 'riadky-miniatura',
        nadpis: sk('Najnovšie správy'),
        dotaz: { zdroj: 'clanky', poradie: 'najnovsie', pocet: 10 },
        filtre: true,
        strankovanie: true,
      },
      bocny: {
        typ: 'kalendar',
        id: 'kalendar',
        nadpis: sk('Kalendár podujatí'),
        odkazHlavicky: { odkaz: page('kalendar'), text: sk('Celý kalendár') },
        dotaz: { zdroj: 'udalosti', poradie: 'najblizsie', pocet: 5 },
        mesiace: 1,
        sviatky: true,
      },
    },
    {
      typ: 'vyzva',
      povrch: 'akcent',
      sirkaPozadia: 'cela',
      motiv: 'obalka-list',
      nadpis: sk('Novinky e-mailom'),
      text: skContent('Odber pripravujeme. Zatiaľ nám napíšte.'),
      tlacidla: [{ odkaz: 'mailto:kniznica@skola.example', text: sk('Napíšte nám') }],
    },
  ],
});

const maturanti = (): Json => ({
  schema: 1,
  sekcie: [
    {
      typ: 'uvod',
      variant: 'delene',
      obrazokStrana: 'vpravo',
      pomer: '3:2',
      nadtitulok: sk('Maturanti'),
      nadpis: { sk: 'Studnica materiálov k maturite', cs: 'Studnice materiálů k maturitě' },
      perex: skContent('Rozbory diel, testy a prezentácie od učiteľov aj spolužiakov.'),
      tlacidla: [{ odkaz: '#s-materialy', text: sk('Najnovšie materiály'), druh: 'hlavne' }],
      obrazok: { subor: 'zlozky', sirka: 960, vyska: 600, alt: sk('Zložky s materiálmi k maturite') },
    },
    {
      typ: 'mriezka',
      id: 'predmety',
      nadpis: sk('Predmety'),
      karta: 'ikona-vedla',
      maxStlpcov: 4,
      polozky: [
        { nazov: sk('Slovenský jazyk a literatúra'), ikona: 'kniha', kategoria: 0, odkaz: page('maturanti-sjl') },
        { nazov: sk('Dejepis'), ikona: 'svitok', kategoria: 3, odkaz: page('maturanti-dejepis') },
        { nazov: sk('Informatika'), ikona: 'pocitac', kategoria: 5, odkaz: page('maturanti-informatika') },
        { nazov: sk('Anglický jazyk'), ikona: 'zemegula', kategoria: 4, odkaz: page('maturanti-anglictina') },
      ],
    },
    {
      typ: 'tabulka',
      id: 'materialy',
      nadpis: sk('Najnovšie materiály'),
      popis: sk('Najnovšie materiály k maturite: názov, typ, predmet, veľkosť a súbor na stiahnutie'),
      stlpce: ['nazov', 'typ', 'predmet', 'velkost', 'subor'],
      vedlajsie: ['typ', 'velkost'],
      dotaz: { zdroj: 'materialy', poradie: 'najnovsie', pocet: 8 },
    },
    {
      typ: 'mriezka',
      nadpis: sk('Čítanka k maturite'),
      perex: skContent('Výber diel na čítanie pred maturitou. Zoznam dopĺňajú učitelia.'),
      karta: 'obalka',
      ram: 'okraj',
      polozky: [
        { nazov: sk('[Názov diela 1]'), stitok: sk('Novela'), podpis: sk('[Autor]'), kategoria: 5 },
        { nazov: sk('[Názov diela 2]'), stitok: sk('Epická skladba'), podpis: sk('[Autor]'), kategoria: 0 },
        { nazov: sk('[Názov diela 3]'), stitok: sk('Zbierka povestí'), podpis: sk('[Autor]'), kategoria: 1 },
      ],
    },
    {
      typ: 'cislovany-zoznam',
      variant: 'kroky-karty',
      nadpis: sk('Ako sa pripraviť na ústnu maturitu'),
      polozky: [
        { nazov: sk('Zistite, čo vás čaká'), popis: skContent('Prečítajte si zoznam tém a podmienky skúšky.'), ikona: 'otaznik', kategoria: 0 },
        { nazov: sk('Čítajte a robte si poznámky'), popis: skContent('Zapíšte si obdobie, žáner a hlavné postavy.'), ikona: 'pero', kategoria: 3 },
        { nazov: sk('Hovorte nahlas'), popis: skContent('Odpovede si precvičte nahlas.'), ikona: 'mikrofon', kategoria: 5 },
        { nazov: sk('Deň pred skúškou'), popis: skContent('Zopakujte si osnovy a choďte včas spať.'), ikona: 'hodiny', kategoria: 4 },
      ],
    },
    {
      typ: 'vyzva',
      povrch: 'akcent-plocha',
      sirkaPozadia: 'cela',
      motiv: 'ciapka-kniha',
      nadpis: sk('Pridajte materiál'),
      text: skContent('Máte dobrý rozbor alebo prezentáciu? Pošlite ju učiteľovi na kontrolu.'),
      tlacidla: [{ odkaz: page('pridat-material'), text: sk('Pridať materiál') }],
    },
  ],
});

const uvodnik = (language: string, greeting: string, body: string, link: string): Json => ({
  schema: 1,
  language,
  blocks: [
    { id: 'oslovenie', type: 'paragraph', content: [text(greeting)] },
    { id: 'obsah', type: 'heading', level: 3, content: [text('[Názov]')] },
    { id: 'telo', type: 'paragraph', content: [text(body), { type: 'link', href: '#s-cislo', content: [text(link)] }, text('.')] },
    { id: 'podpis', type: 'paragraph', content: [text('[Redakcia] · '), { type: 'link', href: '#b-obsah', content: [text('↑')] }] },
  ],
});

const casopis = (): Json => ({
  schema: 1,
  sekcie: [
    {
      typ: 'uvod',
      variant: 'periodikum',
      nadtitulok: sk('Školský časopis · [Názov školy]'),
      nadpis: { sk: '[Názov]', en: '[Názov]' },
      emblem: 'casopis',
      vydanie: sk('Ročník [X] · číslo [Y] · december 2026'),
      podponuka: [
        { odkaz: page('casopis'), text: sk('Titulka') },
        { odkaz: page('casopis-rozhovor'), text: sk('Rozhovor') },
        { odkaz: page('casopis-dielna'), text: sk('Literárna dielňa') },
        { odkaz: page('casopis-sport'), text: sk('Šport') },
        { odkaz: page('casopis-glosa'), text: sk('Glosa') },
        { odkaz: '#s-archiv', text: sk('Archív') },
      ],
    },
    {
      typ: 'zvyraznene',
      variant: 'velke',
      iniciala: true,
      nadtitulok: sk('Téma čísla'),
      polozka: {
        nazov: sk('Klasika po rokoch: čo nám hovorí dnes'),
        popis: skContent('Prečo čítať klasiku aj dnes? V ankete odpovedajú spolužiaci.'),
        podpis: sk('Text: [Meno autora] · 5 min čítania'),
        odkaz: '/casopis/tema-cisla/',
        obrazok: { subor: 'regal', sirka: 1200, vyska: 800, alt: sk('Žiaci pri regáli v knižnici'), popis: skContent('[Popis fotografie]') },
      },
      tlacidlo: { odkaz: '/casopis/tema-cisla/', text: sk('Čítať celý článok') },
    },
    { typ: 'mriezka', id: 'cislo', nadpis: sk('V tomto čísle'), karta: 'obraz-hore', rozvrhnutie: 'novinove', dotaz: { zdroj: 'clanky', filter: 'cislo-2026-12', poradie: 'najnovsie', pocet: 7 } },
    {
      typ: 'cislovany-zoznam',
      variant: 'rebricek',
      ram: 'dvojita-ciara',
      nadpis: sk('Najčítanejšie v tomto čísle'),
      polozky: [
        { nazov: sk('[Titulok článku 1]'), stitok: sk('Rozhovor'), odkaz: '/casopis/clanok-1/' },
        { nazov: sk('[Titulok článku 2]'), stitok: sk('Literárna dielňa'), odkaz: '/casopis/clanok-2/' },
        { nazov: sk('[Titulok článku 3]'), stitok: sk('Šport'), odkaz: '/casopis/clanok-3/' },
        { nazov: sk('[Titulok článku 4]'), stitok: sk('Glosa'), odkaz: '/casopis/clanok-4/' },
        { nazov: sk('[Titulok článku 5]'), stitok: sk('Rozhovor'), odkaz: '/casopis/clanok-5/' },
      ],
    },
    {
      typ: 'dvojstlpec',
      pomer: '1:2',
      hlavny: {
        typ: 'text',
        id: 'redakcia',
        nadpis: { sk: 'Z redakcie', en: 'From the editors' },
        pismo: 'kniha-kurziva',
        dokument: {
          sk: uvodnik('sk', 'Milí čitatelia,', 'decembrové číslo je o čítaní, ktoré spája generácie. ', 'Pozrite si obsah čísla'),
          en: uvodnik('en', 'Dear readers,', 'the December issue is about reading across generations. ', 'See the contents'),
        },
      },
      bocny: {
        typ: 'mriezka',
        id: 'rubriky',
        nadpis: sk('Rubriky'),
        karta: 'odkaz-s-ikonou',
        polozky: [
          { nazov: sk('Rozhovor'), popis: skContent('Otázky pre ľudí zo školy aj spoza nej.'), ikona: 'mikrofon', odkaz: page('casopis-rozhovor') },
          { nazov: sk('Literárna dielňa'), popis: skContent('Básne, poviedky a eseje našich žiakov.'), ikona: 'pero', odkaz: page('casopis-dielna') },
          { nazov: sk('Šport'), popis: skContent('Turnaje, tréningy a školské tímy.'), ikona: 'lopta', odkaz: page('casopis-sport') },
          { nazov: sk('Glosa'), popis: skContent('Krátky komentár s nadhľadom.'), ikona: 'komentar', odkaz: page('casopis-glosa') },
        ],
      },
    },
    { typ: 'mriezka', id: 'archiv', nadpis: sk('Archív čísiel'), karta: 'obalka', dotaz: { zdroj: 'cisla-casopisu', poradie: 'najnovsie', pocet: 6 } },
    {
      typ: 'vyzva',
      povrch: 'tmavy',
      motiv: 'obalka-list',
      nadpis: sk('[Názov] do schránky'),
      text: skContent('Odber pripravujeme. Príspevky a nápady posielajte redakcii.'),
      tlacidla: [{ odkaz: 'mailto:casopis@skola.example', text: sk('Napíšte redakcii') }],
    },
  ],
});

/** Vymyslená stránka s typmi a variantmi z dodatku ADR-0015 (22. 12. 2026). / An invented page with the added types. */
const svetlo = (): Json => ({
  schema: 1,
  sekcie: [
    {
      typ: 'uvod',
      variant: 'na-pozadi',
      povrch: 'tmavy',
      sirkaPozadia: 'cela',
      nadtitulok: sk('Ukážka'),
      nadpis: { sk: 'Týždeň svetla', cs: 'Týden světla', en: 'A week of light' },
      perex: skContent('Pokusy a čítanie pri lampe.'),
      tlacidla: [{ odkaz: '#s-program', text: sk('Program') }],
      obrazok: { subor: 'mesto', sirka: 1600, vyska: 900, alt: sk('Nočné mesto'), popis: skContent('Vlastná ilustrácia') },
    },
    {
      typ: 'fakty',
      variant: 'cisla',
      nadpis: sk('V číslach'),
      polozky: [{ hodnota: { sk: '1 200 +', en: '1,200+' }, nazov: sk('strán'), popis: skContent('Za týždeň.') }, { hodnota: sk('4. st. pred n. l.'), nazov: sk('prvé lampy') }],
    },
    {
      typ: 'mriezka',
      nadpis: sk('Dielne'),
      karta: 'obraz-hore',
      rozvrhnutie: 'mozaika',
      medzery: 'ciary',
      polozky: [{ nazov: sk('Hranol'), obrazok: { subor: 'hranol', sirka: 640, vyska: 480, decorative: true } }, { nazov: sk('Lampa') }],
    },
    {
      typ: 'tabulka',
      id: 'program',
      variant: 'rozvrh',
      popis: sk('Program týždňa'),
      hlavicky: [{ sk: 'Pondelok', en: 'Monday' }, sk('Utorok')],
      riadky: [
        { nazov: sk('1. hodina'), cas: sk('8.00 – 8.45'), bunky: [{ nazov: sk('Pokusy'), poznamka: sk('Dielňa'), kategoria: 1 }, null] },
        { nazov: sk('2. hodina'), bunky: [null, { nazov: sk('Beseda') }] },
      ],
    },
    { typ: 'fakty', id: 'os', variant: 'casova-os', nadpis: sk('Ako to vznikalo'), polozky: [{ hodnota: sk('2025'), nazov: sk('Nápad') }, { hodnota: sk('2026'), nazov: sk('Týždeň'), popis: skContent('Prvý ročník.') }] },
    {
      typ: 'galeria',
      nadpis: sk('Obrázky'),
      polozky: [
        { obrazok: { subor: 'lampa', sirka: 640, vyska: 480, alt: sk('Lampa'), popis: skContent('Lampa z čitárne') }, autor: sk('[Autor]'), vacsi: 'lampa-velka' },
        { obrazok: { subor: 'slnko', sirka: 640, vyska: 480, decorative: true } },
      ],
    },
    {
      typ: 'kviz',
      nadpis: sk('Kvíz'),
      otazky: [
        { otazka: sk('Čo vznikne zmiešaním červeného, zeleného a modrého svetla?'), moznosti: [sk('Tma'), { sk: 'Biele svetlo', en: 'White light' }], spravna: 1, vysvetlenie: skContent('Svetlá sa sčítavajú.') },
        { otazka: sk('Čo treba na tieň?'), moznosti: [sk('Svetlo a prekážku'), sk('Len tmu'), sk('Nič')], spravna: 0 },
      ],
    },
    {
      typ: 'dnes',
      nadpis: sk('Dnes v Prometeu'),
      zdroje: ['meniny', 'pamatny-den', 'vyrocie-dna', 'pranostika-dna', 'prislovie-dna', 'rada-dna', 'citat-dna', 'otazka-dna', 'anekdota-tyzdna'],
    },
  ],
});

/** Stránky knižnice (nové objekty pri každom volaní). / The library pages, fresh on every call. */
export const strankyKniznice = (): Record<'domov' | 'novinky' | 'maturanti' | 'casopis' | 'svetlo', Json> => ({
  domov: domov(),
  novinky: novinky(),
  maturanti: maturanti(),
  casopis: casopis(),
  svetlo: svetlo(),
});
