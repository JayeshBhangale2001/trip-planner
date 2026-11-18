# Page and database interface

The interface follows Notion's neutral document style while retaining Mindspace's Markdown, local/server vaults, graph and canvas functionality. No Notion connection or account is required.

## Pages and commands

- One workspace sidebar with Pages, Search and Favorites. Graph, canvas, databases and other workspace tools remain accessible. File extensions are omitted from display labels; actual paths remain unchanged and available to assistive technology and tooltips.
- Quiet page breadcrumbs, a readable centered document column, sans-serif headings, subtle borders and a restrained blue action color. Page details are closed initially and open from the page's three-dot button.
- The page's emoji icon and cover can be changed on desktop as well as mobile. Desktop appearance edits flush pending editor text before patching the existing YAML keys. Covers use a color or existing vault image.
- Slash commands are grouped with Basic blocks first, illustrated previews, descriptions, search and keyboard selection. All existing commands remain available. Use the Text button to expose persistent formatting controls, or select text for the selection toolbar.
- Hover a block on desktop to reveal its plus and drag/menu handle. The plus inserts a block immediately below; the handle opens actions for that block. On touch devices the page toolbar supplies the same actions without hover.
- Visual and Source modes remain available. Rich Markdown, custom inline fields, formulas and existing preservation rules are unchanged.

## Databases

The database title, view tabs, blue New action, inline filters/sorts and compact property headers replace the previous form-like controls. CSV import/export and help are under the three-dot **Database actions** menu. View settings remain saved per view.

Tables have quiet editable cells and select/status labels. Boards use neutral cards and tinted status groups; **New page** inside a group applies that group's value. Gallery, list, calendar, timeline and chart layouts retain their existing data and controls. Record details open as a right-hand side peek on desktop and a full-screen sheet on mobile. Relations, rollups, formulas, templates and record pages keep their current storage and behavior.

## Themes and responsive behavior

Fresh installations use the light theme. Existing saved light/dark choices are retained. The previous shipped purple accent migrates to blue; other custom accent choices remain. Purple can still be chosen from settings. The dark theme uses charcoal surfaces, light text and muted colored labels rather than a light-only stylesheet.

The web and Capacitor app share the same styles and components. Command menus remain a bottom sheet on phones, controls retain touch target sizes, tables/boards scroll horizontally within the view, and peeks fit the screen. Existing graph/canvas gestures remain independent of document interactions.

No particular Notion release or reference screenshot was supplied. This is an implementation of its visual conventions and key editing interactions, not a claim of pixel identity with every Notion version, platform or account configuration. Mindspace branding and its existing features remain. This change does not add the remaining Notion features or expand the previously documented formula subset.

## Screenshots and checks

The `e2e/presentation.spec.ts` browser checks use synthetic fixture content in light/dark themes at 1440×1000 and 360×800. They cover command search, responsive layouts, filters, side peeks, group-specific record creation, safe appearance edits and block gutter insertion. Existing regression suites also cover 412×915 and wide Capacitor layout.

To regenerate the presentation screenshots, run `UPDATE_DESIGN_SCREENSHOTS=1 npm run test:mobile -- e2e/presentation.spec.ts` from `web/mindspace-ui`. Normal test runs do not update those screenshots. Native keyboard/IME, hardware Back and native share/print checks still require a real device or a suitable Android emulator; browser verification and APK compilation do not establish device verification.

Verification: 260 unit tests, 14 backend tests and the complete 37-test browser suite pass. The six presentation checks were repeated after the final spacing changes. Production Angular compilation and Capacitor sync pass; the PR reports the final APK workflow result separately.
