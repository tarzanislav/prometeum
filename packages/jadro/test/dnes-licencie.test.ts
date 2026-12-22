// Pevná tabuľka licencií a zbierok (ADR-0019, bod 6): názvy a adresy nikdy z dát, neznáma kombinácia nemá odkaz.
// The fixed licence and collection table: names and addresses never come from data.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseHref } from '../src/blocks/url.ts';
import { udajLicencie, zdrojObrazka } from '../src/dnes/licencie.ts';
import type { LicenciaObrazkaInfo } from '../src/dnes/model.ts';
import { plain } from './support/plain.ts';

const zaklad = { druh: 'autor-zomrel', rok: 1900 } as const;

describe('udajLicencie()', () => {
  it('names every allowed licence and links its deed', () => {
    const pripady: [LicenciaObrazkaInfo, string | null, string | null][] = [
      [{ kod: 'CC0', verzia: '1.0' }, 'CC0 1.0', 'https://creativecommons.org/publicdomain/zero/1.0/'],
      [{ kod: 'CC-BY', verzia: '4.0' }, 'CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/'],
      [{ kod: 'CC-BY-SA', verzia: '2.5' }, 'CC BY-SA 2.5', 'https://creativecommons.org/licenses/by-sa/2.5/'],
      [{ kod: 'CC-BY-SA', verzia: '3.0', port: 'cz' }, 'CC BY-SA 3.0 CZ', 'https://creativecommons.org/licenses/by-sa/3.0/cz/'],
      [{ kod: 'PDM', zaklad }, null, 'https://creativecommons.org/publicdomain/mark/1.0/'],
      [{ kod: 'PD', zaklad }, null, null],
    ];
    for (const [licencia, nazov, adresa] of pripady) assert.deepEqual(plain(udajLicencie(licencia)), { nazov, adresa });
  });

  it('has no entry for an unknown version or port, so nothing wrong is ever linked', () => {
    for (const licencia of [{ kod: 'CC-BY' }, { kod: 'CC-BY', verzia: '1.0' }, { kod: 'CC-BY', verzia: '4.0', port: 'de' }, { kod: 'CC-BY', verzia: '3.0', port: 'xx' }, { kod: 'CC-BY-SA', verzia: '2.0', port: 'cz' }]) {
      assert.equal(udajLicencie(licencia as LicenciaObrazkaInfo), undefined, JSON.stringify(licencia));
    }
  });
});

describe('zdrojObrazka()', () => {
  it('builds a canonical address of the file page from a fixed base', () => {
    for (const [id, koniec] of [
      ['File:Obraz.jpg', 'Obraz.jpg'],
      ['File:Dievča s knihou (1890).png', 'Diev%C4%8Da_s_knihou_(1890).png'],
      ['File:A&B "c" 100%.webp', 'A%26B_%22c%22_100%25.webp'],
      ["File:L'été: \\ x.tif", "L'%C3%A9t%C3%A9%3A_%5C_x.tif"],
    ] as const) {
      const { nazov, adresa } = zdrojObrazka('commons', id);
      assert.equal(nazov, 'Wikimedia Commons');
      assert.equal(adresa, `https://commons.wikimedia.org/wiki/File:${koniec}`);
      const overena = parseHref(adresa);
      assert.ok(overena.ok && overena.url === adresa, adresa);
    }
  });
});
