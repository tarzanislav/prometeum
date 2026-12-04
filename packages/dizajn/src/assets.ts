// Spoločné súbory portálov v site/assets/ (ADR-0016 bod 9). VYGENEROVANÝ SÚBOR – zdroj: scripts/assets.ts;
// nové vygenerovanie: pnpm --filter @prometeum/dizajn run generuj. Tlač ich dá do kontextu vykreslenia (`assets`).
// Generated list of the shared assets for the rendering context.
import { nemenne } from './zaznam.ts';

export const ASSETS = nemenne({
  /** štýly v poradí / stylesheets in order */
  css: ["/assets/portal.0ef88ec4ad8deaea.css"],
  /** písma na prednačítanie / fonts to preload */
  pisma: ["/assets/atkinson-next.fd157bd431cd6b57.woff2", "/assets/literata.38e3510da8ccb1db.woff2"],
} as const);
