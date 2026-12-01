import type { Catalog } from '../messages.ts';

export const en = {
  'app.name': 'Prometeum',
  'language.name': 'English',
  'nav.skipToContent': 'Skip to content',
  'error.notFound.title': 'Page not found',
  'error.notFound.text': 'This address does not exist or has moved.',
  'footer.copyright': '© {$year} Prometeum',
} as const satisfies Catalog;
