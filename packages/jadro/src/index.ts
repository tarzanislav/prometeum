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
export { ALLOWED_METHODS, SECURITY_TXT_PATH, languageFromPath, routeRequest } from './portals/route.ts';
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
  DailySection,
  Fact,
  FactsSection,
  FeatureSection,
  FooterColumn,
  GalleryItem,
  GallerySection,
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
  QuerySource,
  QuizQuestion,
  QuizSection,
  Section,
  SectionBase,
  SectionType,
  StepsSection,
  Surface,
  TableSection,
  TextSection,
  TimetableCell,
  TimetableRow,
  TodaySection,
  Web,
  WebContext,
  WebResult,
} from './stranky/model.ts';
export { parsePage, parseWeb } from './stranky/parse.ts';
export { PLATFORM_PAGES } from './portal/kostra.ts';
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
// Tlač do R2 a verejné čítanie (ADR-0016). / Printing to R2 and public reading.
export {
  LIMITY_TLACE,
  MANIFEST_ISSUE_CODES,
  MANIFEST_SCHEMA_DNI,
  MANIFEST_SCHEMA_VERSION,
  TYPY_OBRAZKOV,
  TYPY_OBSAHU,
  TYPY_SUBOROV,
  cestaObjektu,
  jeCestaStranky,
  jeKlucTlace,
  klucManifestu,
  klucObjektu,
  limitTypu,
  oknoTlace,
  parseManifest,
  uvodJazyka,
} from './tlac/manifest.ts';
export type {
  KontextManifestu,
  Manifest,
  ManifestIssue,
  ManifestIssueCode,
  ManifestResult,
  ManifestV1,
  ManifestV2,
  PolozkaManifestu,
  TypObrazka,
  TypSuboru,
} from './tlac/manifest.ts';
export { resolvePath } from './tlac/cesta.ts';
export type { VysledokCesty } from './tlac/cesta.ts';
export { OUTPUT_ISSUE_CODES, checkCss, checkOutput, utf8Length } from './tlac/brana.ts';
export type { KontextBrany, OutputIssue, OutputIssueCode, OutputResult, VystupTlace } from './tlac/brana.ts';
export { maPodpis, rozmeryObrazka } from './tlac/obrazky.ts';
export type { Rozmery } from './tlac/obrazky.ts';
export { ROBOTS_TXT, ROBOTS_TXT_CONTENT_TYPE, ROBOTS_TXT_PATH } from './tlac/robots.ts';
export {
  STATIC_SECURITY_HEADERS,
  checkAssetName,
  checkCsp,
  checkHeadersFile,
  checkPlaceholders,
  checkSecurityTxt,
  checkStaticCss,
  checkStaticHtml,
  forbiddenCspSource,
  hasHreflang,
  parseHeadersFile,
  structureSignature,
} from './tlac/staticke.ts';
export type { HeaderRule } from './tlac/staticke.ts';
export {
  LIMITY_VSTUPU,
  VSTUP_ISSUE_CODES,
  jeDatum,
  parsePolozky,
  parsePortalTlace,
  parseRubriky,
  parseSubory,
  parseZoznamStranok,
} from './tlac/vstup.ts';
export type {
  MaterialPolozky,
  ObrazokPolozky,
  PolozkaVstupu,
  PortalTlace,
  Rubrika,
  StrankaPortalu,
  SuborVstupu,
  VstupIssue,
  VstupIssueCode,
  VstupResult,
} from './tlac/vstup.ts';
// Dnes v Prometeu (ADR-0019): model, overenie, výber dňa a bratislavský deň. / Today in Prometeum.
export {
  DAILY_ISSUE_CODES,
  JAZYKY_TEXTOV,
  KATEGORIE,
  KATEGORIE_S_BONUSOM,
  LIMITY_DNES,
  NAHLASENIA_VYBERU,
  POLITICKE_POVOLANIA,
  PRAVIDLA_VYBERU,
  STROPY_DNES,
  TYPY_ZAZNAMOV,
} from './dnes/model.ts';
export type {
  AnekdotaDna,
  CitatDna,
  DailyIssueCode,
  DatumUdalosti,
  DenneUdaje,
  DieloDna,
  DnesData,
  DnesIssue,
  DnesResult,
  JazykTextu,
  Kategoria,
  MeninyDna,
  Nahlasenie,
  ObrazokDna,
  OtazkaDna,
  PamatnyDenDna,
  PolozkaRozpisu,
  PrekladDna,
  PranostikaDna,
  PrislovieDna,
  RadaDna,
  TextZaznamu,
  UcelDnes,
  Vazba,
  VybranyText,
  VyrocieDna,
  Zaznam,
} from './dnes/model.ts';
export { parseDnes } from './dnes/parse.ts';
export { vyberDna, vyberOkno } from './dnes/vyber.ts';
export { bratislavskyDen, pravidloDnaVyrocia } from './dnes/kalendar.ts';
