# Nexoron commercial cost and licence check

Last checked: 25 December 2026
Branch checked: `nexoron/component-editor-mvp`

## Short answer

The current codebase does not show a per-user royalty or a paid software licence that must be purchased just to sell the editor. The project declares an MIT licence. The checked npm lockfile records 69 package entries: MIT (32), Apache-2.0 (30), ISC (6), and BSD-3-Clause (1). These are permissive licences, but their notice and attribution conditions still need to be followed when distributing the product.

## What may cost money

- **Core editor:** no per-seat or per-export royalty is indicated by the current project licence or dependency lockfile.
- **AI image/design features:** the current app is configured around the Anthropic API proxy, not OpenAI. Provider API usage is billed separately and varies with model, image size and usage. If Nexoron later adds OpenAI, that would be a separate optional provider and separate API bill.
- **Hosting:** optional. A static build can be hosted separately; the AI proxy and other server features need a backend host.
- **Optional services:** PostHog analytics, Langfuse tracing, PostgreSQL/Neon storage and R2 image storage can introduce usage charges if enabled. They are not required for the basic editor.
- **Build/test tools:** npm packages are installed for development/building. There is no per-customer charge from npm itself.

## Licence checks recorded

- Root project: `MIT` in `package.json`, with a matching root `LICENSE` file.
- Three.js: `MIT` in the lockfile.
- Langfuse packages: `MIT` in the lockfile.
- OpenTelemetry packages: `Apache-2.0` in the lockfile.
- PostgreSQL client: `MIT` in the lockfile.
- Puppeteer Core: `Apache-2.0` in the lockfile.
- All 69 package entries in the checked lockfile reported one of the four permissive licence identifiers listed above. This is a metadata-based first pass, not a legal opinion or a substitute for checking each package's full licence text and bundled assets before release.

## Important ownership note

The repository's current MIT notice names `fishejon` as copyright holder, and the package metadata points to the upstream `fishejon/image-to-cad` project. Do not assume that every pre-existing line of code in this inherited project is personally owned by Nexoron. Preserve the upstream copyright and MIT notice. For a commercial release, keep a third-party notices file and record which code is original Nexoron work versus inherited or third-party work. Confirm rights to any external contributions and assets.

## Release checklist

1. Keep the MIT licence and required third-party copyright notices with distributed copies.
2. Generate and review a full dependency licence report from the exact release build.
3. Check fonts, icons, example models, images and other non-code assets separately.
4. Keep all API keys on the server; never ship provider secrets in browser code.
5. Make AI, analytics, database and image storage optional so the core editor can run without those paid services.
6. Publish clear privacy, data-retention and subscription/API usage terms before accepting customers.

**Current conclusion:** the code/dependency licence picture looks commercially workable at a first-pass level, with no per-customer code royalty identified. Hosting and AI usage are the main likely operating costs. Ownership and asset checks remain release gates.
