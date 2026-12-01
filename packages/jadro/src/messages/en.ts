import type { Catalog } from '../messages.ts';

export const en = {
  'app.name': 'Prometeum',
  'language.name': 'English',
  'nav.skipToContent': 'Skip to content',
  'error.notFound.title': 'Page not found',
  'error.notFound.text': 'The address {$path} does not exist or has moved.',
} as const satisfies Catalog;
