// Pomôcky testov tlače: portál z registra a platný manifest, ktorý testy menia po kúskoch.
// Test helpers for printing: a registry portal and a valid manifest that tests change piece by piece.
import assert from 'node:assert/strict';
import { parseManifest, parseRegistry } from '../../src/index.ts';
import type { Manifest, Portal } from '../../src/index.ts';

export const DOMENA = 'prometeum.app';
/** 64 hex číslic z jedného znaku. / A 64-digit hash made of one character. */
export const H = (znak: string): string => znak.repeat(64);

export function portal(zmena: Record<string, unknown> = {}): Portal {
  const result = parseRegistry({
    schema: 1,
    portals: [{ slug: 'kniznica', status: 'published', languages: ['sk', 'cs', 'en'], defaultLanguage: 'sk', name: { sk: 'Knižnica', cs: 'Knihovna', en: 'Library' }, ...zmena }],
  });
  assert.ok(result.ok, JSON.stringify(result));
  const [first] = result.registry.portals;
  assert.ok(first);
  return first;
}

/** Vstup manifestu (obyčajný objekt), ktorý prejde. / A manifest input that passes. */
export function vstupManifestu(): Record<string, unknown> {
  return {
    schema: 1,
    portal: 'kniznica',
    domena: DOMENA,
    vytlacene: '2026-12-04T00:00:00Z',
    jazyky: ['sk', 'cs', 'en'],
    predvolenyJazyk: 'sk',
    subory: {
      '/': { hash: H('1'), typ: 'html', velkost: 100 },
      '/cs/': { hash: H('2'), typ: 'html', velkost: 100 },
      '/en/': { hash: H('3'), typ: 'html', velkost: 100 },
      '/novinky/': { hash: H('4'), typ: 'html', velkost: 100 },
      '/cs/novinky/': { hash: H('5'), typ: 'html', velkost: 100 },
      '/novinky/strana-2/': { hash: H('6'), typ: 'html', velkost: 100 },
      [`/o/${H('c')}.css`]: { hash: H('c'), typ: 'css', velkost: 50 },
      [`/o/${H('d')}.png`]: { hash: H('d'), typ: 'png', velkost: 70 },
    },
    nenajdene: {
      sk: { hash: H('7'), typ: 'html', velkost: 100 },
      cs: { hash: H('8'), typ: 'html', velkost: 100 },
      en: { hash: H('9'), typ: 'html', velkost: 100 },
    },
  };
}

/** Manifest v2: ten istý portál tlačený 4. 12. 2026 s variantmi dneška a posledného dňa okna. / A v2 manifest input. */
export function vstupManifestuDni(): Record<string, unknown> {
  const variant = (znak: string): Record<string, unknown> => ({ hash: H(znak), typ: 'html', velkost: 100 });
  return { ...vstupManifestu(), schema: 2, dni: { '2026-12-04': { '/': variant('a'), '/cs/': variant('b') }, '2026-12-18': { '/': variant('e') } } };
}

export function manifest(vstup: Record<string, unknown> = vstupManifestu(), kontext = { portal: portal(), domena: DOMENA }): Manifest {
  const result = parseManifest(JSON.stringify(vstup), kontext);
  assert.ok(result.ok, JSON.stringify(result));
  return result.manifest;
}

/** Kódy chýb (s cestou) pre zmenený manifest. / Issues of a changed manifest. */
export function chyby(text: unknown, kontext = { portal: portal(), domena: DOMENA }): string[] {
  const result = parseManifest(text, kontext);
  assert.equal(result.ok, false, 'manifest mal byť odmietnutý / expected a rejection');
  return result.ok ? [] : result.issues.map((issue) => `${issue.path} ${issue.code}`);
}
