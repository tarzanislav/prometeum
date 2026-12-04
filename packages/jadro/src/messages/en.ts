import type { Catalog } from '../messages.ts';

export const en = {
  'app.name': 'Prometeum',
  'language.name': 'English',
  'nav.skipToContent': 'Skip to content',
  'error.notFound.title': 'Page not found',
  'error.notFound.text': 'This address does not exist or has moved.',
  'error.notFound.pageTitle': 'Page not found – Prometeum',
  'error.server': 'Something went wrong on our side. Please try again in a moment.',
  'error.unavailable': 'This page is temporarily unavailable. Please try again in a few minutes.',
  'portal.preparing.title': '{$name} – coming soon',
  'portal.preparing.status': 'Coming soon',
  'portal.preparing.text': 'This Prometeum portal is being prepared. Its content will appear here soon.',
  'query.filter.all': 'All',
  'footer.copyright': '© {$year} Prometeum',
} as const satisfies Catalog;
