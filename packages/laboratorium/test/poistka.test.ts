// Testy poistky rozsahu (ADR-0020, bod 3): cudzí hostiteľ, IP mimo loopbacku, presmerovanie, DNS rebinding, podvrhnutý
// cieľ, prihlasovacie hlavičky a živý režim bez súhlasu sú odmietnuté. Servery sú len v tomto procese na 127.0.0.1.
// Scope-guard tests: foreign hosts, non-loopback IPs, redirects, DNS rebinding, forged targets, credentials and live
// mode without consent are refused. Only in-process servers on 127.0.0.1.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  ChybaPoistky,
  MAX_ZIVA_RYCHLOST,
  USER_AGENT,
  ZIVE_CIELE,
  jeLoopback,
  overLoopback,
  overZivyRezim,
  posli,
  posliSurovo,
  spustiServer,
  spustiServerProcesu,
  zatvorCiel,
} from '../src/poistka.ts';
import type { Ciel, Preklad } from '../src/poistka.ts';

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

  it('meno musí viesť len na loopback (ochrana pred DNS rebinding)', async () => {
    assert.equal(await overLoopback('lab.test', preklad(['127.0.0.1', '::1'])), '127.0.0.1');
    await odmietne(() => overLoopback('rebind.test', preklad(['127.0.0.1', '93.184.216.34'])), 'ciel.menoMimoLoopbacku');
    await odmietne(() => overLoopback('evil.example', preklad(['93.184.216.34'])), 'ciel.menoMimoLoopbacku');
    await odmietne(() => overLoopback('prazdne.test', preklad([])), 'ciel.menoMimoLoopbacku');
    await odmietne(() => overLoopback('nic.test', () => Promise.reject(new Error('ENOTFOUND'))), 'ciel.menoSaNeprelozilo');
  });

  it('systémový preklad: localhost vedie na loopback', async () => {
    assert.equal(jeLoopback(await overLoopback('localhost')), true);
  });
});

describe('ciele – len servery spustené laboratóriom', () => {
  it('meno sa preloží raz – druhá odpoveď DNS (von) sa už nepoužije', async () => {
    const { ciel: skutocny } = await server((_req, res) => res.end('ok'));
    let volania = 0;
    const rebinding: Preklad = () => {
      volania += 1;
      return Promise.resolve([{ address: volania === 1 ? '127.0.0.1' : '93.184.216.34', family: 4 }]);
    };
    let zatvoreny = false;
    const { ciel } = await spustiServer(() => ({ listen: () => Promise.resolve({ url: new URL(`http://rebind.test:${skutocny.port}/`) }), close: () => Promise.resolve() }), rebinding);
    assert.equal(ciel.ip, '127.0.0.1');
    for (let i = 0; i < 3; i += 1) assert.equal((await posli(ciel, { hostitel: 'kniznica.prometeum.app', cesta: '/' })).telo.toString(), 'ok');
    assert.equal(volania, 1);
    await odmietne(
      () =>
        spustiServer(() => ({
          listen: () => Promise.resolve({ url: new URL('http://10.0.0.1:8080/') }),
          close: () => {
            zatvoreny = true;
            return Promise.resolve();
          },
        })),
      'ciel.nieJeLoopback',
    );
    assert.equal(zatvoreny, true, 'server s cudzou adresou sa hneď zavrie');
    zatvorCiel(ciel);
  });

  it('adresa servera len http bez prihlasovacích údajov a s platným portom', async () => {
    const harness = (url: string) => () => ({ listen: () => Promise.resolve({ url: new URL(url) }), close: () => Promise.resolve() });
    await odmietne(() => spustiServer(harness('https://127.0.0.1:8443/')), 'ciel.zlaAdresa');
    await odmietne(() => spustiServer(harness('http://user:heslo@127.0.0.1:8080/')), 'ciel.zlaAdresa');
    await odmietne(() => spustiServer(harness('ftp://127.0.0.1/')), 'ciel.zlaAdresa');
    const bezPortu = await spustiServer(harness('http://127.0.0.1/'));
    assert.equal(bezPortu.ciel.port, 80);
    zatvorCiel(bezPortu.ciel);
  });

  it('podvrhnutý či zatvorený cieľ neprejde', async () => {
    const { ciel } = await server((_req, res) => res.end('ok'));
    const podvrh = { druh: 'lokalny', ip: '127.0.0.1', port: ciel.port } as const;
    await odmietne(() => posli(podvrh, { hostitel: 'x.prometeum.app', cesta: '/' }), 'ciel.nespustilLaboratorium');
    await odmietne(() => posliSurovo(podvrh, { hostitel: 'x.prometeum.app', cesta: '/' }), 'ciel.nespustilLaboratorium');
    await odmietne(() => posli({ ...ciel }, { hostitel: 'x.prometeum.app', cesta: '/' }), 'ciel.nespustilLaboratorium');
    zatvorCiel(ciel);
    zatvorCiel(ciel);
    zatvorCiel(podvrh);
    await odmietne(() => posli(ciel, { hostitel: 'x.prometeum.app', cesta: '/' }), 'ciel.zatvoreny');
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
    await odmietne(() => posli(ciel, { ...zaklad, metoda: 'get' }), 'poziadavka.zlaMetoda');
    await odmietne(() => posli(ciel, { ...zaklad, metoda: 'GET /x HTTP/1.1\r\n' }), 'poziadavka.zlaMetoda');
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
});

describe('statická kontrola – sieť len cez poistku', () => {
  it('mimo src/poistka.ts nikto nevolá fetch, http(s), net, tls, dgram ani http2', async () => {
    const balik = fileURLToPath(new URL('../', import.meta.url));
    const subory: string[] = [];
    for (const priecinok of ['src', 'scripts', 'test', 'worker']) {
      for (const meno of await readdir(join(balik, priecinok), { recursive: true })) if (/\.(?:ts|mjs)$/.test(meno)) subory.push(join(priecinok, meno));
    }
    // Volanie globálneho fetch (nie definícia metódy „fetch(request, env, ctx) {“ vo vstupe Workera). / A global fetch call.
    const ZAKAZANE = /(?<![.\w])fetch\s*\((?![^)]*\)\s*\{)|node:(?:https?|https|http2|net|tls|dgram)['"]|\bundici\b|\bWebSocket\b|\bEventSource\b|\.(?:dispatchFetch|getPlatformProxy)\b/;
    // Harness (Wrangler) a vstup Workera nesmú posielať požiadavky mimo poistky: server.fetch je zakázané.
    const HARNESS = /\bserver\.fetch\b|\bharness\.fetch\b|getWorker\(\)\.fetch/;
    const porusenia = [];
    for (const subor of subory) {
      if (subor === join('src', 'poistka.ts') || subor === join('test', 'poistka.test.ts')) continue;
      const text = (await readFile(join(balik, subor), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
      if (ZAKAZANE.test(text) || HARNESS.test(text)) porusenia.push(subor);
    }
    assert.deepEqual(porusenia, []);
    assert.ok(subory.length >= 8, String(subory.length));
  });
});
