// Stabilné kódy chýb – editor ich neskôr preloží. Kód sa nikdy nepremenúva ani znova nepoužije (ADR-0011).
// Stable issue codes for validation and rendering; the editor will translate them. Never rename or reuse a code.

export const ISSUE_CODES = Object.freeze([
  'document.unreadable',
  'document.tooLarge',
  'document.tooManyIssues',
  'document.schemaUnsupported',
  'document.languageUnsupported',
  'document.tooManyBlocks',
  'type.notObject',
  'type.notArray',
  'type.notString',
  'type.notBoolean',
  'field.missing',
  'field.unknown',
  'block.typeUnknown',
  'block.idInvalid',
  'block.idDuplicate',
  'text.empty',
  'text.tooLong',
  'text.forbiddenChar',
  'text.combiningRunTooLong',
  'content.empty',
  'inline.typeUnknown',
  'inline.tooMany',
  'inline.nestedLink',
  'mark.unknown',
  'mark.duplicate',
  'mark.conflict',
  'link.tooLong',
  'link.schemeNotAllowed',
  'link.invalid',
  'heading.levelInvalid',
  'list.empty',
  'list.tooManyItems',
  'list.tooDeep',
  'image.fileInvalid',
  'image.sizeInvalid',
  'image.altMissing',
  'image.altWithDecorative',
] as const);

export type IssueCode = (typeof ISSUE_CODES)[number];

/** Chyba overenia: miesto ako JSON Pointer (RFC 6901, koreň = '') a kód. / A validation issue: JSON Pointer path and code. */
export interface Issue {
  readonly path: string;
  readonly code: IssueCode;
}

export const RENDER_ERROR_CODES = Object.freeze([
  'document.notParsed',
  'image.fileUnresolved',
  'image.resolverFailed',
  'image.sourceInvalid',
  'link.hrefInvalid',
  // Stránka portálu (ADR-0016). / Portal pages.
  'page.notParsed',
  'context.invalid',
  'link.pageMissing',
  'query.resultInvalid',
] as const);

export type RenderErrorCode = (typeof RENDER_ERROR_CODES)[number];

/**
 * Renderer odmietol pokračovať (bezpečný stav, OWASP A10). Správa neobsahuje údaje z dokumentu.
 * Thrown when rendering cannot continue safely; the message never contains document data.
 */
export class RenderError extends Error {
  override readonly name = 'RenderError';
  readonly code: RenderErrorCode;
  readonly path: string;

  constructor(code: RenderErrorCode, path: string) {
    super(`Rendering stopped: ${code} at "${path}"`);
    this.code = code;
    this.path = path;
  }
}
