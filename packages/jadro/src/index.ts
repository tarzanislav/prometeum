// Verejné rozhranie jadra. / Public API of the core package.
export { DEFAULT_LANGUAGE, LANGUAGES, isLanguage, negotiateLanguage } from './languages.ts';
export type { Language } from './languages.ts';
export { CATALOGS, message, placeholderNames } from './messages.ts';
export type { Catalog, MessageKey, MessageParams } from './messages.ts';
