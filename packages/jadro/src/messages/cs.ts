import type { Catalog } from '../messages.ts';

export const cs = {
  'app.name': 'Prometeum',
  'language.name': 'čeština',
  'nav.skipToContent': 'Přeskočit na obsah',
  'error.notFound.title': 'Stránka nebyla nalezena',
  'error.notFound.text': 'Tato adresa neexistuje nebo byla přesunuta.',
  'error.notFound.pageTitle': 'Stránka nebyla nalezena – Prometeum',
  'error.server': 'Nastala chyba na naší straně. Zkuste to prosím za chvíli znovu.',
  'error.unavailable': 'Stránka je dočasně nedostupná. Zkuste to prosím za pár minut znovu.',
  'portal.preparing.title': '{$name} – připravujeme',
  'portal.preparing.status': 'Připravujeme',
  'portal.preparing.text': 'Tento portál platformy Prometeum právě připravujeme. Brzy tu najdete jeho obsah.',
  'query.filter.all': 'Vše',
  'footer.copyright': '© {$year} Prometeum',
} as const satisfies Catalog;
