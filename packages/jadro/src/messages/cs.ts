import type { Catalog } from '../messages.ts';

export const cs = {
  'app.name': 'Prometeum',
  'language.name': 'čeština',
  'nav.skipToContent': 'Přeskočit na obsah',
  'error.notFound.title': 'Stránka nebyla nalezena',
  'error.notFound.text': 'Adresa {$path} neexistuje nebo byla přesunuta.',
} as const satisfies Catalog;
