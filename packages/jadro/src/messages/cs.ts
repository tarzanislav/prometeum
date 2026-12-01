import type { Catalog } from '../messages.ts';

export const cs = {
  'app.name': 'Prometeum',
  'language.name': 'čeština',
  'nav.skipToContent': 'Přeskočit na obsah',
  'error.notFound.title': 'Stránka nebyla nalezena',
  'error.notFound.text': 'Tato adresa neexistuje nebo byla přesunuta.',
  'footer.copyright': '© {$year} Prometeum',
} as const satisfies Catalog;
