# Prometeum

**English** · [Slovensky](README.sk.md)

*A place where the fire of Prometheus keeps knowledge alight.*

Prometeum is an open, multilingual educational and cultural portal with its own content management system, built on Cloudflare. It is made for schools, libraries and everyone who is curious.

> **Status: milestone M1 (platform core) in progress.** Only a coming-soon page lives at [prometeum.app](https://prometeum.app). The platform itself is not usable yet.

## What it will offer

- A library and cultural calendar: anniversaries, name days, a poem and a quote of the day.
- One question bank for many formats: live classroom games (projector-ready), tests, homework, flashcards and printable worksheets.
- An interactive magazine, a video library and lessons packaged as units.
- A web workshop where students build and present their own websites.
- Generating quizzes with AI without any cost to the operator. Prometeum exports a prompt, the user runs it in their own AI tool and imports the result. AI proposes, a human approves.
- Languages from day one: Slovak (primary), Czech and English. Hungarian and Polish are planned.

## Principles

1. **Security by design.** The public site does not change content – its code only reads the published pages (ADR-0016). Administration runs on a separate origin behind Cloudflare Access and passkeys. Each portal has its own database. There are no passwords for readers and as little personal data as possible.
2. **Content as structured blocks, not HTML.** An own renderer escapes everything, so injected markup has no way in ([ADR-0001](docs/adr/0001-obsah-ako-bloky.md), [ADR-0002](docs/adr/0002-vlastny-renderer.md)).
3. **Original code in three circles.** Our own code comes first. Second are web standards and the platform. Third is a small, written, locked budget of vetted dependencies ([ADR-0003](docs/adr/0003-tri-kruhy-a-zavislosti.md)).
4. **Fast, accessible, mobile-first.** The target is WCAG 2.2 AA. It has to work on phones, tablets, PCs and classroom projectors.
5. **A human approves every deployment.** AI agents write and review code. The owner approves every change before it reaches production ([ADR-0005](docs/adr/0005-system-prace.md)).

## Two ways to run it (planned)

- **A – hosted:** a portal at `<name>.prometeum.app`, operated by the project owner.
- **B – own installation:** your own Cloudflare account, your own domain and your own fork. You are then the operator and data controller. A guided installer, versioned releases and automatic data migrations are planned after the core is stable ([ADR-0007](docs/adr/0007-dva-rezimy-instalacie.md)).

## Repository layout

| Path | Purpose |
|---|---|
| `site/` | the gateway’s coming-soon page and the accessibility, privacy and report-a-problem pages (Slovak, Czech, English), `security.txt`, security headers |
| `packages/jadro/` | the core (“jadro”): languages, UI messages, content blocks and the renderer, the portal registry and routing. Runs on Workers and Node.js, no dependencies |
| `packages/dizajn/` | design tokens and themes (OKLCH with contrast checks), base styles and fonts; generates `site/assets/` (`pnpm --filter @prometeum/dizajn run generuj`) ([ADR-0012](docs/adr/0012-dizajnove-tokeny-v1.md), [ADR-0014](docs/adr/0014-tema-sablony.md)) |
| `packages/tlac/` | the printer: validated portal data → pages that passed the print gate, written as content-addressed objects plus one manifest per portal (the layout of the R2 bucket); `scripts/tlac.ts` prints folder → folder, without network or tokens ([ADR-0016](docs/adr/0016-tlac-do-r2-a-verejne-citanie.md)) |
| `packages/verejna/` | the public Worker `prometeum-verejna` for `*.prometeum.app`: a portal, the `www` redirect or one generic 404, with security headers on every response. A printed portal comes from the private R2 bucket through the reader `packages/citac/` – the public Worker has no storage binding –, with a cache and a backup copy; the gateway `prometeum.app` stays static ([ADR-0013](docs/adr/0013-register-portalov-a-smerovanie.md), [ADR-0016](docs/adr/0016-tlac-do-r2-a-verejne-citanie.md)) |
| `packages/citac/` | the reader Worker `prometeum-citac`, the only one bound to the private R2 bucket `prometeum-tlac`: no address of its own, called by the public Worker over a service binding, with a single method `get(key)` for printed portals ([ADR-0016](docs/adr/0016-tlac-do-r2-a-verejne-citanie.md)) |
| `packages/laboratorium/` | the Prometheum Laboratory: load and attack tests against our own portals only – for now locally, against the real public Worker in workerd with R2 filled by the printer; one scope-guarded send function (loopback only, no redirects), its own load generator, a fast suite in `pnpm run test` and the load run `pnpm --filter @prometeum/laboratorium run lab` ([ADR-0020](docs/adr/0020-laboratorium-prometea.md)) |
| `portaly/` | the portal registry `register.json` (data, not code), checked against the schema in CI |
| `ukazky/` | synthetic sample portals (the printer's input format) for CI, tests and previews; no real content |
| `tsconfig.base.json` | shared strict TypeScript settings (type checking only) |
| `scripts/` | dependency-free checks run in CI: the coming-soon page (`check-site.mjs`) and repository policy, e.g. no install-time scripts (`check-policy.mjs`) |
| `docs/adr/` | architecture decision records |
| `CLAUDE.md` | working rules for AI agents |

Development needs Node.js 24+ and pnpm (the exact version is pinned in `package.json`): `pnpm install`, `pnpm run typecheck`, `pnpm run test`, `pnpm run check`, `pnpm run dev` (the gateway; a portal: `pnpm exec wrangler dev -c packages/verejna/wrangler.jsonc --host kniznica.prometeum.app`). Tools are described in [ADR-0010](docs/adr/0010-nastroje-m1.md). The Worker types are generated, see `CLAUDE.md`, section 6.

## Security

Please report vulnerabilities privately as described in [SECURITY.md](SECURITY.md). Do not open public issues for them.

## Licence

Code: [GNU Affero General Public License v3.0 only](LICENSE) (`AGPL-3.0-only`, [ADR-0006](docs/adr/0006-licencia-agpl.md)). If you run a modified version as a network service, you must make its source code available to its users.

The name and logo “Prometeum” are not covered by the licence; see [TRADEMARKS.md](TRADEMARKS.md).
