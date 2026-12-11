// Testy poistky rozsahu (ADR-0020, bod 3): cudzí hostiteľ, IP mimo loopbacku, presmerovanie, DNS rebinding, podvrhnutý
// cieľ či server bez kľúča behu, prihlasovacie hlavičky, metódy mimo množiny a živý režim bez súhlasu sú odmietnuté;
// statický test pustí sieť len cez poistku. Servery sú len v tomto procese na 127.0.0.1 (skutočný workerd: rychla).
// Scope-guard tests: foreign hosts, non-loopback IPs, redirects, DNS rebinding, forged or unverified servers,
// credentials, methods outside the set and live mode without consent are refused; a static test keeps the network in
// the guard. Only in-process servers on 127.0.0.1 (the real workerd is tested in rychla.test.ts).
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import type { IncomingHttpHeaders, IncomingMessage, Server, ServerResponse } from 'node:http';
import { join, posix, sep } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  ChybaPoistky,
  MAX_ZIVA_RYCHLOST,
  RIADENIE,
  USER_AGENT,
  ZIVE_CIELE,
  inodyPocuvajucich,
  jeLoopback,
  overLoopback,
  overZivyRezim,
  posli,
  posliSurovo,
  spustiServerProcesu,
  suhlasZOriginMain,
  zatvorCiel,
} from '../src/poistka.ts';
import type { Ciel, Preklad } from '../src/poistka.ts';
import { rozober } from './support/importy.ts';
import { overPodvrh } from './support/podvrh.ts';
import type { PodvrhServera } from './support/podvrh.ts';

const servery: Server[] = [];
after(async () => {
  for (const server of servery) await new Promise((resolve) => server.close(resolve));
});

async function server(obsluha: (req: IncomingMessage, res: ServerResponse) => void): Promise<{ ciel: Ciel; server: Server }> {
  const vysledok = await spustiServerProcesu(obsluha);
  servery.push(vysledok.server);
  return vysledok;
}

/** Očakáva chybu poistky s kódom (synchrónnu aj v prísľube). / Expects a guard error with a code. */
async function odmietne(praca: () => unknown, kod: string): Promise<void> {
  await assert.rejects(
    async () => praca(),
    (error: unknown) => error instanceof ChybaPoistky && error.kod === kod,
    kod,
  );
}

const preklad = (adresy: readonly string[]): Preklad => () => Promise.resolve(adresy.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })));

describe('loopback', () => {
  it('pozná loopback IPv4, IPv6 a mapovanú IPv4', () => {
    for (const ip of ['127.0.0.1', '127.255.0.9', '::1', '0:0:0:0:0:0:0:1', '::ffff:127.0.0.1']) assert.equal(jeLoopback(ip), true, ip);
    for (const ip of ['10.0.0.1', '0.0.0.0', '192.168.1.1', '93.184.216.34', '::', '::ffff:10.0.0.1', 'fe80::1', 'localhost', '', '127.0.0.1.nip.io', '2130706433']) assert.equal(jeLoopback(ip), false, ip);
  });

  it('IP mimo loopbacku a zlé meno sú odmietnuté', async () => {
    assert.equal(await overLoopback('127.0.0.1'), '127.0.0.1');
    assert.equal(await overLoopback('[::1]'), '::1');
    await odmietne(() => overLoopback('93.184.216.34'), 'ciel.nieJeLoopback');
    await odmietne(() => overLoopback('[2001:db8::1]'), 'ciel.nieJeLoopback');
    await odmietne(() => overLoopback('evil.example/x'), 'ciel.zleMeno');
    await odmietne(() => overLoopback(''), 'ciel.zleMeno');
  });

  it('meno musí viesť len na loopback a preloží sa raz (ochrana pred DNS rebinding)', async () => {
    assert.equal(await overLoopback('lab.test', preklad(['127.0.0.1', '::1'])), '127.0.0.1');
    let volania = 0;
    const rebinding: Preklad = () => {
      volania += 1;
      return Promise.resolve([{ address: volania === 1 ? '127.0.0.1' : '93.184.216.34', family: 4 }]);
    };
    assert.equal(await overLoopback('rebind.test', rebinding), '127.0.0.1');
    assert.equal(volania, 1);
    await odmietne(() => overLoopback('rebind.test', preklad(['127.0.0.1', '93.184.216.34'])), 'ciel.menoMimoLoopbacku');
    await odmietne(() => overLoopback('evil.example', preklad(['93.184.216.34'])), 'ciel.menoMimoLoopbacku');
    await odmietne(() => overLoopback('prazdne.test', preklad([])), 'ciel.menoMimoLoopbacku');
    await odmietne(() => overLoopback('nic.test', () => Promise.reject(new Error('ENOTFOUND'))), 'ciel.menoSaNeprelozilo');
  });

  it('systémový preklad: localhost vedie na loopback', async () => {
    assert.equal(jeLoopback(await overLoopback('localhost')), true);
  });
});

/** Lokálny záznamník – cudzí server, ktorý len zapíše, čo prišlo (spojenia aj požiadavky). / A local recorder. */
interface Zaznamnik {
  readonly port: number;
  readonly prijate: { readonly metoda: string; readonly cesta: string; readonly hlavicky: IncomingHttpHeaders }[];
  spojenia: number;
}

async function zaznamnik(odpoved: (req: IncomingMessage, res: ServerResponse) => void): Promise<Zaznamnik> {
  const prijate: Zaznamnik['prijate'] = [];
  const { ciel, server: s } = await server((req, res) => {
    prijate.push({ metoda: req.method ?? '', cesta: req.url ?? '', hlavicky: req.headers });
    odpoved(req, res);
  });
  const vysledok: Zaznamnik = { port: ciel.port, prijate, spojenia: 0 };
  s.on('connection', () => {
    vysledok.spojenia += 1;
  });
  // Záznamník nie je cieľ laboratória – jeho cieľ sa hneď zavrie. / The recorder is not a target.
  zatvorCiel(ciel);
  return vysledok;
}

/** Podvrhnutý „harness“ s listen() na zadanú adresu; počíta zatvorenia. / A forged harness. */
function podvrh(url: string, ine: Omit<PodvrhServera, 'vytvor'> = {}): { podvrh: PodvrhServera; zatvorenia: () => number } {
  let zatvorenia = 0;
  const vytvor = () => ({
    listen: () => Promise.resolve({ url: new URL(url) }),
    close: () => {
      zatvorenia += 1;
      return Promise.resolve();
    },
  });
  return { podvrh: { ...ine, vytvor }, zatvorenia: () => zatvorenia };
}

const VYZVA = /^\/identita\?vyzva=[0-9a-f]{64}$/;

describe('ciele – len servery, ktoré poistka spustila a overila', () => {
  it('podvrh s listen() na cudzí lokálny server: ciel.neoverenyServer; na Linuxe záznamník nedostane nič', async () => {
    const z = await zaznamnik((_req, res) => res.end('0'.repeat(64)));
    const p = podvrh(`http://127.0.0.1:${z.port}/`);
    await odmietne(() => overPodvrh(p.podvrh), 'ciel.neoverenyServer');
    assert.equal(p.zatvorenia(), 1, 'neoverený server sa zavrie');
    if (process.platform === 'linux') {
      // Socket záznamníka patrí tomuto procesu, nie potomkovi – kontrola /proc ho odmietne skôr než výzvu.
      assert.equal(z.spojenia, 0);
      assert.deepEqual(z.prijate, []);
    } else {
      assert.ok(z.prijate.length <= 1 && z.prijate.every((x) => VYZVA.test(x.cesta)), JSON.stringify(z.prijate));
    }
    // Ani meno, ktoré vedie na loopback, nepomôže. / A loopback name does not help either.
    await odmietne(() => overPodvrh(podvrh(`http://localhost:${z.port}/`).podvrh), 'ciel.neoverenyServer');
  });

  it('aj keď kontrola /proc prejde, záznamník dostane len jednu výzvu bez kľúča a zlá, neskorá či presmerovaná odpoveď neprejde', async () => {
    const { ciel: inyCiel, server: iny } = await server((_req, res) => res.end('0'.repeat(64)));
    let navstevyInde = 0;
    iny.on('request', () => (navstevyInde += 1));
    const odpovede: [string, (req: IncomingMessage, res: ServerResponse) => void][] = [
      ['nesprávny HMAC', (_req, res) => res.end('0'.repeat(64))],
      ['veľké písmená', (_req, res) => res.end('A'.repeat(64))],
      ['nový riadok navyše', (_req, res) => res.end(`${'0'.repeat(64)}\n`)],
      ['priveľké telo', (_req, res) => res.end('0'.repeat(100_000))],
      ['404', (_req, res) => res.writeHead(404).end('0'.repeat(64))],
      ['presmerovanie', (req, res) => res.writeHead(302, { Location: `http://127.0.0.1:${inyCiel.port}${req.url ?? '/'}` }).end()],
      ['oneskorená odpoveď', (_req, res) => setTimeout(() => res.end('0'.repeat(64)), 1000)],
      ['bez odpovede', () => {}],
      ['zavreté spojenie', (req) => req.socket.destroy()],
    ];
    const vyzvy = new Set<string>();
    for (const [nazov, odpoved] of odpovede) {
      const z = await zaznamnik(odpoved);
      const p = podvrh(`http://127.0.0.1:${z.port}/`, { vlastnikSocketu: () => Promise.resolve(true), limitMs: 200 });
      await assert.rejects(() => overPodvrh(p.podvrh), (error: unknown) => error instanceof ChybaPoistky && error.kod === 'ciel.neoverenyServer', nazov);
      assert.equal(p.zatvorenia(), 1, nazov);
      assert.equal(z.prijate.length, 1, nazov);
      const [vyzva] = z.prijate;
      assert.equal(vyzva?.metoda, 'GET', nazov);
      assert.match(vyzva?.cesta ?? '', VYZVA, nazov);
      assert.equal(vyzva?.hlavicky['host'], RIADENIE, nazov);
      assert.equal(vyzva?.hlavicky['user-agent'], USER_AGENT, nazov);
      for (const meno of ['x-laboratorium-riadenie', 'authorization', 'cookie']) assert.equal(vyzva?.hlavicky[meno], undefined, `${nazov}: ${meno}`);
      vyzvy.add(vyzva?.cesta ?? '');
    }
    assert.equal(vyzvy.size, odpovede.length, 'každá výzva je nová');
    assert.equal(navstevyInde, 0, 'presmerovanie sa nenasleduje');
    zatvorCiel(inyCiel);
  });

  it('adresa servera: len http na loopbacku bez prihlasovacích údajov a s platným portom; inak sa server zavrie', async () => {
    const pripady: [string, string][] = [
      ['https://127.0.0.1:8443/', 'ciel.zlaAdresa'],
      ['http://user:heslo@127.0.0.1:8080/', 'ciel.zlaAdresa'],
      ['ftp://127.0.0.1/', 'ciel.zlaAdresa'],
      ['http://127.0.0.1:0/', 'ciel.zlyPort'],
      ['http://10.0.0.1:8080/', 'ciel.nieJeLoopback'],
      ['http://[2001:db8::1]:8080/', 'ciel.nieJeLoopback'],
    ];
    for (const [url, kod] of pripady) {
      const p = podvrh(url);
      await odmietne(() => overPodvrh(p.podvrh), kod);
      assert.equal(p.zatvorenia(), 1, url);
    }
    // Port, na ktorom nikto nepočúva: /proc nenájde socket, výzva sa nespojí. / Nobody listens on the port.
    const { ciel, server: s } = await spustiServerProcesu((_req, res) => res.end());
    await new Promise((resolve) => s.close(resolve));
    zatvorCiel(ciel);
    await odmietne(() => overPodvrh(podvrh(`http://127.0.0.1:${ciel.port}/`).podvrh), 'ciel.neoverenyServer');
  });

  it('server, ktorý nevie spustiť listen(), sa zavrie a cieľ nevznikne', async () => {
    let zatvoreny = false;
    const zly: PodvrhServera = {
      vytvor: () => ({
        listen: () => Promise.reject(new Error('port obsadený')),
        close: () => {
          zatvoreny = true;
          return Promise.resolve();
        },
      }),
    };
    await assert.rejects(() => overPodvrh(zly), /port obsadený/);
    assert.equal(zatvoreny, true);
  });

  it('produkčné spustiWorkerd podvrh neprijíma – podvrh je len v testovacom module (Strážca R2-I3)', async () => {
    const poistka: Record<string, unknown> = await import('../src/poistka.ts');
    assert.equal((poistka['spustiWorkerd'] as (...a: unknown[]) => unknown).length, 1);
    assert.equal(Object.hasOwn(poistka, 'PodvrhServera'), false);
    const zdroj = await readFile(fileURLToPath(new URL('../src/poistka.ts', import.meta.url)), 'utf8');
    assert.doesNotMatch(zdroj, /podvrh\??:|ciel\.podvrh/);
  });

  it('podvrhnutý či zatvorený cieľ neprejde', async () => {
    const { ciel } = await server((_req, res) => res.end('ok'));
    const podvrhCiela = { druh: 'lokalny', ip: '127.0.0.1', port: ciel.port } as const;
    await odmietne(() => posli(podvrhCiela, { hostitel: 'x.prometeum.app', cesta: '/' }), 'ciel.nespustilLaboratorium');
    await odmietne(() => posliSurovo(podvrhCiela, { hostitel: 'x.prometeum.app', cesta: '/' }), 'ciel.nespustilLaboratorium');
    await odmietne(() => posli({ ...ciel }, { hostitel: 'x.prometeum.app', cesta: '/' }), 'ciel.nespustilLaboratorium');
    zatvorCiel(ciel);
    zatvorCiel(ciel);
    zatvorCiel(podvrhCiela);
    await odmietne(() => posli(ciel, { hostitel: 'x.prometeum.app', cesta: '/' }), 'ciel.zatvoreny');
  });

  it('cieľ nesie IP – pri odosielaní sa meno neprekladá', async () => {
    const { ciel } = await server((_req, res) => res.end('ok'));
    assert.equal(ciel.ip, '127.0.0.1');
    for (let i = 0; i < 3; i += 1) assert.equal((await posli(ciel, { hostitel: 'kniznica.prometeum.app', cesta: '/' })).telo.toString(), 'ok');
  });

  it('tabuľka /proc/net/tcp a tcp6: len počúvajúce sockety na porte', () => {
    const hlavicka = '  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode';
    const tcp = [
      hlavicka,
      '   0: 0100007F:9D15 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 281854 1 0000000000000000 100 0 0 10 0',
      '   1: 0100007F:9D15 0100007F:A000 01 00000000:00000000 00:00000000 00000000  1000        0 281458 1 0000000000000000 20 4 30 10 -1',
      '   2: 00000000:0050 00000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 12345 1 0000000000000000 100 0 0 10 0',
      '   3: nezmysel',
      '',
    ].join('\n');
    const tcp6 = [hlavicka, '   0: 00000000000000000000000001000000:9D15 00000000000000000000000000000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 99999 1 0000000000000000 100 0 0 10 0'].join('\n');
    assert.deepEqual(inodyPocuvajucich(tcp, 0x9d15), ['281854']);
    assert.deepEqual(inodyPocuvajucich(tcp, 80), ['12345']);
    assert.deepEqual(inodyPocuvajucich(tcp6, 0x9d15), ['99999']);
    assert.deepEqual(inodyPocuvajucich(tcp, 1), []);
    assert.deepEqual(inodyPocuvajucich('', 80), []);
  });
});

describe('posli – jediné odoslanie', () => {
  it('posiela User-Agent laboratória, Host z požiadavky, bez prihlasovacích hlavičiek', async () => {
    let videl: IncomingMessage['headers'] = {};
    let cesta = '';
    const { ciel } = await server((req, res) => {
      videl = req.headers;
      cesta = req.url ?? '';
      res.end('ok');
    });
    const odpoved = await posli(ciel, { hostitel: 'kniznica.prometeum.app', cesta: '/%2e%2e/a?b=1', hlavicky: { 'If-None-Match': '"x"' } });
    assert.equal(odpoved.status, 200);
    assert.equal(videl['user-agent'], USER_AGENT);
    assert.equal(videl['host'], 'kniznica.prometeum.app');
    assert.equal(videl['if-none-match'], '"x"');
    assert.equal(videl['authorization'], undefined);
    assert.equal(cesta, '/%2e%2e/a?b=1', 'cesta ide na drôt bez úprav');
    assert.ok(odpoved.ms >= 0);
  });

  it('odmietne zlú metódu, absolútnu adresu (proxy), zlého hostiteľa a prihlasovacie hlavičky', async () => {
    const { ciel } = await server((_req, res) => res.end('ok'));
    const zaklad = { hostitel: 'kniznica.prometeum.app', cesta: '/' };
    for (const metoda of ['get', 'CONNECT', 'TRACE', 'PROPFIND', 'GET /x HTTP/1.1\r\n']) await odmietne(() => posli(ciel, { ...zaklad, metoda }), 'poziadavka.zlaMetoda');
    await odmietne(() => posli(ciel, { ...zaklad, cesta: 'http://evil.example/' }), 'poziadavka.zlaCesta');
    await odmietne(() => posli(ciel, { ...zaklad, cesta: '*' }), 'poziadavka.zlaCesta');
    await odmietne(() => posli(ciel, { ...zaklad, hostitel: '' }), 'poziadavka.zlyHostitel');
    await odmietne(() => posli(ciel, { ...zaklad, hostitel: 'a b' }), 'poziadavka.zlyHostitel');
    for (const meno of ['Authorization', 'proxy-authorization', 'Cookie', 'Host', 'User-Agent', 'CF-Access-Client-Secret', 'cf-access-jwt-assertion', 'X-Api-Key', 'Content-Length', 'Transfer-Encoding', 'Connection']) {
      await odmietne(() => posli(ciel, { ...zaklad, hlavicky: { [meno]: 'x' } }), 'poziadavka.zakazanaHlavicka');
    }
    await odmietne(() => posli(ciel, { ...zaklad, hlavicky: { 'X Bad': '1' } }), 'poziadavka.zakazanaHlavicka');
    await odmietne(() => posli(ciel, { ...zaklad, hlavicky: { 'X-Lab': 'a\r\nInjected: 1' } }), 'poziadavka.zlaHodnota');
    await odmietne(() => posli(ciel, { ...zaklad, hlavicky: { 'X-Lab': 'č' } }), 'poziadavka.zlaHodnota');
  });

  it('presmerovanie nenasleduje – vráti 3xx a cieľ presmerovania nikto nenavštívi', async () => {
    let navstevy = 0;
    const { ciel: druhy } = await server((_req, res) => {
      navstevy += 1;
      res.end('druhy');
    });
    const { ciel } = await server((req, res) => {
      res.writeHead(req.url === '/von' ? 302 : 301, { Location: req.url === '/von' ? 'http://evil.example/' : `http://127.0.0.1:${druhy.port}/` });
      res.end();
    });
    const lokalne = await posli(ciel, { hostitel: 'kniznica.prometeum.app', cesta: '/' });
    const von = await posli(ciel, { hostitel: 'kniznica.prometeum.app', cesta: '/von' });
    assert.equal(lokalne.status, 301);
    assert.equal(von.status, 302);
    assert.equal(von.hlavicky['location'], 'http://evil.example/');
    assert.equal(navstevy, 0);
  });

  it('časový limit a zlyhanie spojenia sú chyby poistky', async () => {
    const { ciel } = await server(() => {
      // nikdy neodpovie / never answers
    });
    await odmietne(() => posli(ciel, { hostitel: 'x.prometeum.app', cesta: '/', limitMs: 100 }), 'siet.casovyLimit');
    const { ciel: zavrety, server: s } = await spustiServerProcesu((_req, res) => res.end());
    await new Promise((resolve) => s.close(resolve));
    await odmietne(() => posli(zavrety, { hostitel: 'x.prometeum.app', cesta: '/' }), 'siet.chyba');
    const { ciel: lame } = await server((req) => req.socket.destroy());
    await odmietne(() => posli(lame, { hostitel: 'x.prometeum.app', cesta: '/' }), 'siet.chyba');
  });
});

describe('posliSurovo – ľubovoľné bajty cesty, tie isté zákazy', () => {
  it('pošle bajty UTF-8 v ceste nezmenené a vráti stav aj hlavičky', async () => {
    let surove: Buffer = Buffer.alloc(0);
    const { ciel, server: s } = await server((_req, res) => {
      res.writeHead(404, { 'X-Test': '1' });
      res.end('nie');
    });
    // Parser Node.js bajty mimo ASCII v ceste odmietne (400) – vidíme ich v surovom pakete. / Node rejects them raw.
    s.on('clientError', (error: Error & { rawPacket?: Buffer }, socket) => {
      surove = error.rawPacket ?? Buffer.alloc(0);
      socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    });
    const odpoved = await posliSurovo(ciel, { hostitel: 'kniznica.prometeum.app', cesta: new TextEncoder().encode('/čítanie/'), hlavicky: [['Accept-Language', 'sk']] });
    assert.equal(odpoved.status, 400);
    assert.ok(surove.includes(Buffer.from('GET /čítanie/ HTTP/1.1', 'utf8')), surove.toString('latin1'));
    assert.ok(surove.includes(Buffer.from(`User-Agent: ${USER_AGENT}`)));
    const ascii = await posliSurovo(ciel, { hostitel: 'kniznica.prometeum.app', cesta: '/a' });
    assert.equal(ascii.status, 404);
    assert.match(ascii.hlavicky, /x-test: 1/i);
    assert.ok(ascii.bajty > 0);
  });

  it('odmietne cestu bez „/“, medzery, riadky, prihlasovacie a duplicitné hlavičky', async () => {
    const { ciel } = await server((_req, res) => res.end());
    await odmietne(() => posliSurovo(ciel, { hostitel: 'a.prometeum.app', cesta: 'http://evil.example/' }), 'poziadavka.zlaCesta');
    await odmietne(() => posliSurovo(ciel, { hostitel: 'a.prometeum.app', cesta: '/a b' }), 'poziadavka.zlaCesta');
    await odmietne(() => posliSurovo(ciel, { hostitel: 'a.prometeum.app', cesta: '/a\r\nX: 1' }), 'poziadavka.zlaCesta');
    await odmietne(() => posliSurovo(ciel, { hostitel: 'a.prometeum.app', cesta: '/', hlavicky: [['Cookie', 'a=1']] }), 'poziadavka.zakazanaHlavicka');
    await odmietne(() => posliSurovo(ciel, { hostitel: 'a.prometeum.app', cesta: '/', hlavicky: [['X-A', '1'], ['x-a', '2']] }), 'poziadavka.duplicitnaHlavicka');
  });

  it('server bez odpovede = status 0, nikdy nevisí', async () => {
    const { ciel } = await server((req) => req.socket.destroy());
    assert.equal((await posliSurovo(ciel, { hostitel: 'a.prometeum.app', cesta: '/' })).status, 0);
    const { ciel: tichy } = await server(() => {});
    assert.equal((await posliSurovo(tichy, { hostitel: 'a.prometeum.app', cesta: '/', limitMs: 100 })).status, 0);
  });
});

describe('živý režim (V8) – bez súhlasu vlastníka sa nespustí', () => {
  const teraz = new Date('2026-12-10T12:00:00Z');
  const suhlas = (zmena: Record<string, unknown> = {}): string => JSON.stringify({ schema: 1, testy: ['T33'], ciele: ['skuska.example'], od: '2026-12-09', do: '2026-12-12', rychlost: 1, poziadavky: 200, ...zmena });

  it('zoznam živých cieľov je prázdny a zmrazený', () => {
    assert.deepEqual(ZIVE_CIELE, []);
    assert.equal(Object.isFrozen(ZIVE_CIELE), true);
  });

  it('bez prepínača, bez súhlasu v main alebo s prázdnym zoznamom cieľov odmietne', async () => {
    await odmietne(() => overZivyRezim({ zivy: false, suhlasZMain: suhlas(), teraz }), 'zivy.bezPrepinaca');
    await odmietne(() => overZivyRezim({ zivy: true, suhlasZMain: null, teraz }), 'zivy.bezSuhlasuVMain');
    await odmietne(() => overZivyRezim({ zivy: true, suhlasZMain: suhlas(), teraz }), 'zivy.ziadneCiele');
  });

  it('súhlas: formát, platnosť ≤ 7 dní, dnes v rozsahu, strop rýchlosti, ciele zo zoznamu', async () => {
    const ciele = ['skuska.example'];
    for (const zly of ['{', '[]', 'null', JSON.stringify({ schema: 1 }), suhlas({ schema: 2 }), suhlas({ testy: [] }), suhlas({ ciele: [1] }), suhlas({ od: '9.12.2026' }), suhlas({ rychlost: 0 }), suhlas({ poziadavky: 1.5 }), suhlas({ navyse: true })]) {
      await odmietne(() => overZivyRezim({ zivy: true, suhlasZMain: zly, teraz, ciele }), 'zivy.suhlasNecitatelny');
    }
    await odmietne(() => overZivyRezim({ zivy: true, suhlasZMain: suhlas({ od: '2026-12-01', do: '2026-12-12' }), teraz, ciele }), 'zivy.suhlasPridlhy');
    await odmietne(() => overZivyRezim({ zivy: true, suhlasZMain: suhlas({ od: '2026-12-12', do: '2026-12-09' }), teraz, ciele }), 'zivy.suhlasPridlhy');
    await odmietne(() => overZivyRezim({ zivy: true, suhlasZMain: suhlas({ od: '2026-12-11', do: '2026-12-12' }), teraz, ciele }), 'zivy.suhlasNeplatiDnes');
    await odmietne(() => overZivyRezim({ zivy: true, suhlasZMain: suhlas({ od: '2026-12-01', do: '2026-12-05' }), teraz, ciele }), 'zivy.suhlasNeplatiDnes');
    await odmietne(() => overZivyRezim({ zivy: true, suhlasZMain: suhlas({ rychlost: MAX_ZIVA_RYCHLOST + 1 }), teraz, ciele }), 'zivy.privelaRychlost');
    await odmietne(() => overZivyRezim({ zivy: true, suhlasZMain: suhlas({ ciele: ['kniznica.prometeum.app'] }), teraz, ciele }), 'zivy.cielMimoZoznamu');
    assert.deepEqual(overZivyRezim({ zivy: true, suhlasZMain: suhlas(), teraz, ciele }).ciele, ['skuska.example']);
  });

  it('súhlas sa číta z origin/main po fetch, nie z lokálnej main; zlyhanie = odmietnutie (Strážca L-I1)', () => {
    const volania: (readonly string[])[] = [];
    const text = suhlas();
    const git = (argumenty: readonly string[]): string => {
      volania.push(argumenty);
      return argumenty[0] === 'show' ? text : '';
    };
    assert.equal(suhlasZOriginMain(git), text);
    assert.deepEqual(volania, [
      ['fetch', '--quiet', '--no-tags', 'origin', '+refs/heads/main:refs/remotes/origin/main'],
      ['show', 'refs/remotes/origin/main:packages/laboratorium/suhlas.json'],
    ]);
    // Bez siete (fetch zlyhá) sa súhlas nečíta ani z poslednej známej kópie. / No network: no consent at all.
    const bezSiete = (argumenty: readonly string[]): string => {
      if (argumenty[0] === 'fetch') throw new Error('bez siete');
      return text;
    };
    assert.equal(suhlasZOriginMain(bezSiete), null);
    assert.equal(suhlasZOriginMain((argumenty) => (argumenty[0] === 'show' ? (() => { throw new Error('súbor chýba'); })() : '')), null);
  });
});

// Biely zoznam modulov balíka (ADR-0020, bod 3.1). Sieť a procesy len tam, kde sú vymenované; `import type` sa pri
// spustení zmaže, preto ho zoznam nerieši. Relatívne importy v rámci balíka sa kontrolujú v cieľovom súbore, mimo
// balíka len vymenované súbory (bez siete). / The package import whitelist; network and processes only where listed.
const BALIK = 'packages/laboratorium';
const VSADE: ReadonlySet<string> = new Set(['node:assert/strict', 'node:test', 'node:fs', 'node:fs/promises', 'node:path', 'node:url', 'node:zlib', 'node:crypto', '@prometeum/jadro', '@prometeum/tlac']);
const LEN_V: Readonly<Record<string, readonly string[]>> = {
  'node:http': ['src/poistka.ts'],
  'node:net': ['src/poistka.ts'],
  'node:dns/promises': ['src/poistka.ts'],
  wrangler: ['src/poistka.ts'],
  'node:child_process': ['scripts/lab.ts'],
};
const MIMO_BALIKA: ReadonlySet<string> = new Set([
  'packages/jadro/src/tlac/brana.ts',
  'packages/jadro/src/tlac/cesta.ts',
  'packages/jadro/test/support/cas.ts',
  'packages/tlac/scripts/tlac.ts',
  'packages/tlac/test/support/portal.ts',
  'packages/verejna/src/headers.ts',
  'packages/verejna/src/index.ts',
  'packages/verejna/src/podavanie.ts',
  'scripts/retazec.mjs',
]);

/** Porušenia bieleho zoznamu v súbore `subor` (cesta v balíku s „/“). / Whitelist violations of one file. */
function porusenia(subor: string, zdroj: string): string[] {
  const rozbor = rozober(zdroj);
  const vysledok = [...rozbor.porusenia];
  for (const modul of rozbor.moduly) {
    if (modul.lenTyp) continue;
    const spec = modul.specifikator;
    if (spec.startsWith('./') || spec.startsWith('../')) {
      const cesta = posix.join(BALIK, posix.dirname(subor), spec);
      if (cesta.startsWith(`${BALIK}/`) || MIMO_BALIKA.has(cesta)) continue;
    } else if (VSADE.has(spec) || LEN_V[spec]?.includes(subor)) continue;
    vysledok.push(`${modul.riadok}: modul ${spec}`);
  }
  return vysledok;
}

describe('statická kontrola – sieť len cez poistku', () => {
  it('každý súbor balíka importuje len moduly z bieleho zoznamu a nemá cestu do siete mimo poistky', async () => {
    const koren = fileURLToPath(new URL('../', import.meta.url));
    const zistene: Record<string, string[]> = {};
    let pocet = 0;
    for (const priecinok of ['src', 'scripts', 'test', 'worker']) {
      for (const meno of await readdir(join(koren, priecinok), { recursive: true })) {
        if (!/\.(?:ts|mts|mjs|js|cjs|cts)$/.test(meno)) continue;
        const subor = [priecinok, ...meno.split(sep)].join('/');
        pocet += 1;
        const zle = porusenia(subor, await readFile(join(koren, subor), 'utf8'));
        if (zle.length > 0) zistene[subor] = zle;
      }
    }
    assert.deepEqual(zistene, {});
    assert.ok(pocet >= 15, String(pocet));
  });

  it('obchádzky zo správy Strážcu a podobné neprejdú (na reťazcoch, bez súborov)', () => {
    const zle: [string, string][] = [
      ['src/x.ts', "import http from 'http';\nhttp.get('http://example.com/');"],
      ['src/x.ts', "import { request } from 'node:https';"],
      ['src/ciel.ts', "import http from 'node:http';"],
      ['src/x.ts', "import { spawn } from 'node:child_process';\nspawn('curl', ['https://example.com/']);"],
      ['test/x.test.ts', "import { execFileSync } from 'child_process';\nexecFileSync('curl', ['https://example.com/']);"],
      ['src/x.ts', "globalThis['fet' + 'ch']('https://example.com/');"],
      ['src/x.ts', "await globalThis.fetch('https://example.com/');"],
      ['src/x.ts', "const g = globalThis;\ng.fetch('https://example.com/');"],
      ['src/x.ts', 'const { fetch: f } = globalThis;'],
      ['worker/x.mjs', "self['fetch']('https://example.com/');"],
      ['src/x.ts', "await fetch('https://example.com/');"],
      ['src/x.ts', 'const f = fetch;'],
      ['src/x.ts', "\\u0066etch('https://example.com/');"],
      ['src/x.ts', "await import('node:' + 'http');"],
      ['src/x.ts', 'await import(`node:http`);'],
      ['src/x.ts', "await import('node:net');"],
      ['src/x.ts', "export { request } from 'node:http';"],
      ['src/x.ts', "export * from 'undici';"],
      ['src/x.ts', "import 'node:tls';"],
      ['src/x.ts', 'const r = require;'],
      ['src/x.ts', "require('node:http');"],
      ['src/x.ts', "new Function('return fe' + 'tch')();"],
      ['src/x.ts', "eval('fetch')('https://example.com/');"],
      ['src/x.ts', "process.binding('tcp_wrap');"],
      ['src/x.ts', "process['binding']('tcp_wrap');"],
      ['src/x.ts', "new WebSocket('wss://example.com/');"],
      ['src/x.ts', "import x from '../../../../mimo.ts';"],
      ['src/x.ts', "import x from '../../verejna/src/zapis.ts';"],
      ['worker/x.mjs', "import { connect } from 'cloudflare:sockets';"],
    ];
    for (const [subor, zdroj] of zle) assert.notDeepEqual(porusenia(subor, zdroj), [], zdroj);
  });

  it('komentáre, reťazce, šablóny, RegExp, metóda fetch Workera a vymenované moduly prejdú', () => {
    const dobre: [string, string][] = [
      ['src/poistka.ts', "import http from 'node:http';\nconst { createTestHarness } = await import('wrangler');"],
      ['scripts/lab.ts', "import { execFileSync } from 'node:child_process';"],
      ['test/x.test.ts', "import type { IncomingMessage } from 'node:http';\nexport type { Server } from 'node:http';"],
      ['src/x.ts', "// import http from 'http'\nconst a = 'globalThis.fetch'; /* fetch('x') */ const b = /fetch\\(|['\"]/u; const c = `${a}fetch${`${b}`}`;"],
      ['worker/x.mjs', 'export default {\n  fetch(request, env, ctx) {\n    return worker.fetch(request, env, ctx);\n  },\n};\nconst assets = { fetch: () => null };'],
      ['src/x.ts', "const u = new URL('./a.ts', import.meta.url); const x = a / 2 / b; process.env['X'] = '1'; globalThis.structuredClone(x);"],
      ['src/ciel.ts', "await import(String(new URL('../../../scripts/retazec.mjs', import.meta.url)));"],
      ['src/x.ts', "import { posli } from './poistka.ts';\nexport { posli };\nexport * from './ciel.ts';"],
    ];
    for (const [subor, zdroj] of dobre) assert.deepEqual(porusenia(subor, zdroj), [], zdroj);
  });
});
