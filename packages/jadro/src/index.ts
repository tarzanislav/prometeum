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
export { HTML_ALLOWLIST } from './html.ts';
export { renderPage } from './page.ts';
export type { PageOptions } from './page.ts';
export { classifyHost, normalizeHost } from './portals/host.ts';
export type { HostClass } from './portals/host.ts';
export { RESERVED_NAMES, isReservedName } from './portals/reserved.ts';
export {
  EMPTY_REGISTRY,
  PORTAL_STATUSES,
  REGISTRY_ISSUE_CODES,
  REGISTRY_LIMITS,
  REGISTRY_SCHEMA_VERSION,
  findPortal,
  parseRegistry,
  portalName,
} from './portals/registry.ts';
export type { Portal, PortalRegistry, PortalStatus, RegistryIssue, RegistryIssueCode, RegistryResult } from './portals/registry.ts';
export { ALLOWED_METHODS, SECURITY_TXT_PATH, routeRequest } from './portals/route.ts';
export type { Route, RouteRequest } from './portals/route.ts';
export {
  DAILY_SOURCES,
  ICONS,
  MOTIFS,
  PAGE_ISSUE_CODES,
  PAGE_LIMITS,
  PAGE_SCHEMA_VERSION,
  QUERY_SOURCES,
  SECTION_TYPES,
  SURFACES,
} from './stranky/model.ts';
export type {
  Button,
  CalendarSection,
  CallSection,
  ColumnSection,
  ColumnsSection,
  Contact,
  ContactSection,
  FeatureSection,
  FooterColumn,
  GridSection,
  Icon,
  IntroSection,
  Item,
  LinkItem,
  ListSection,
  Localized,
  LocalizedContent,
  LocalizedText,
  Logo,
  Motif,
  OpeningHours,
  Page,
  PageContext,
  PageImage,
  PageIssue,
  PageIssueCode,
  PageLink,
  PageResult,
  Query,
  Section,
  SectionBase,
  SectionType,
  StepsSection,
  Surface,
  TableSection,
  TextSection,
  TodaySection,
  Web,
  WebContext,
  WebResult,
} from './stranky/model.ts';
export { parsePage, parseWeb } from './stranky/parse.ts';
export { renderPortalNotFound, renderPortalPage } from './portal/kontext.ts';
export type {
  FilterZoznamu,
  JazykovaVerzia,
  NavigaciaDotazu,
  PolozkaDotazu,
  PortalRenderContext,
  SuborObrazka,
  VzhladPortalu,
} from './portal/kontext.ts';
