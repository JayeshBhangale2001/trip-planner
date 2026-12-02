# shadcn/ui and React application platform

Approved direction: all Mindspace experiences; clean neutral foundations, expressive app content and compact productivity surfaces. Open-source shadcn/ui/Radix only. Existing Markdown, canvas, HTML, native pages and app records coexist; this is not a content migration.

## Delivery sequence

1. **Foundation (this branch):** source-owned React primitives, Radix accessibility, isolated Tailwind without preflight, light/dark surfaces with local portals, responsive density, shared patterns, interactive gallery, existing JSX/app-renderer integration. Implemented and locally validated; Android CI is the remaining release check.
2. **Component contracts and builder:** extend the single existing catalogue with typed variants and field bindings; visual insertion, property editing and MCP parity. Preserve old runtime and component identities.
3. **Custom React runtime:** a separately versioned component type with TSX/local modules, worker compilation and an explicit bundled import allowlist. Opaque-origin iframe, restrictive CSP, no direct network/storage/token access, typed host bridge, capability approval, host-side permission and revision checks, error boundaries and reset. No arbitrary-code execution is enabled by the foundation.
4. **Platform surfaces:** navigation/sidebar/breadcrumb/search/settings; native page and Markdown toolbars; database, canvas and drawing controls. Keep existing engines and file formats.
5. **Explore and Gym:** compose app-specific dashboards/forms/details using the same small components. Update starter templates; revision-check and back up owner definitions before any live update. Never fabricate activity.
6. **Release:** compatibility, accessibility, desktop/360×800, light/dark, native CRUD and MCP parity; npm/dotnet/production-browser/Android CI. Sequential reviewable PRs, no automatic merge/deployment.

## Foundation interfaces

- `@mindspace/ui` exposes source-owned controls and reusable PageHeader, Field, MetricCard and EmptyState patterns. Components accept ordinary React props and refs.
- `Surface` bridges app/page tokens and establishes local portal ownership and inherited appearance. Tailwind utilities use the `ms:` prefix; no global preflight/reset is installed.
- `/design/components` is a lazy-loaded, account-free interactive gallery. Its values are explicitly illustrative; it has no vault services and never writes vault data.
- Existing restricted component JSX still uses its unchanged parser, properties, formulas and named-action dispatcher. Visual implementation changes do not enable imports, hooks or arbitrary JavaScript in stored files.
- Comfortable/compact is a browser preference, synchronized across mounted React surfaces. Mobile retains comfortable control heights.

## Acceptance and remaining work

Foundation acceptance: production TSX build, existing tests, keyboard/dialog focus recovery, local portal theming, density persistence and desktop/mobile screenshots; existing app workflows still pass. Record actual check results in PR.

Steps 2–6 remain planned until delivered and tested. In particular the gallery is not a full React authoring runtime, a complete platform redesign, or a live vault update. No paid components or licence-restricted template source may enter the repository.

## Validation evidence — foundation

- Production Angular/TSX build passed. The gallery remains lazy-loaded.
- Frontend: 805 tests passed. Backend: 191 tests passed.
- Broad production browser run: 243/244 passed; one existing immediate assertion raced asynchronous undo. It now polls for the same expected database result.
- Final affected-workflow rerun: 60/60 passed, including the corrected undo, JSX actions across native/Markdown/canvas, permissions, forms, themes and gallery. Expanded gallery checks passed again with focused control screenshots.
- Screenshots: docs/screenshots/shadcn (desktop/mobile, light/dark, focused controls).
- Android SDK is not installed on the task computer. The unchanged APK workflow will validate Capacitor/Gradle on the PR; do not claim an APK build until that job passes.
