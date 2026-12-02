// Verejné rozhranie jadra. / Public API of the core package.
export { DEFAULT_LANGUAGE, LANGUAGES, isLanguage, negotiateLanguage } from './languages.ts';
export type { Language } from './languages.ts';
export { CATALOGS, message, placeholderNames } from './messages.ts';
export type { Catalog, MessageKey, MessageParams } from './messages.ts';
export { BLOCK_TYPES, LIMITS, MARKS, SCHEMA_VERSION } from './blocks/model.ts';
export type {
  Block,
  BlockType,
  ContentDocument,
  DividerBlock,
  HeadingBlock,
  ImageBlock,
  Inline,
  InlineContent,
  LineBreak,
  Link,
  LinkInline,
  List,
  ListBlock,
  ListItem,
  Mark,
  ParagraphBlock,
  QuoteBlock,
  TextSpan,
} from './blocks/model.ts';
export { ISSUE_CODES, RENDER_ERROR_CODES, RenderError } from './blocks/issues.ts';
export type { Issue, IssueCode, RenderErrorCode } from './blocks/issues.ts';
export { parseDocument, renderDocument } from './blocks/document.ts';
export type { ParseResult, RenderContext } from './blocks/document.ts';
