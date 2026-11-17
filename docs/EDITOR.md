# Visual page editor

Mindspace uses one visual editor and one command catalog on desktop, mobile web, and Android. Notes remain `.md` files. Source mode opens the raw Markdown in CodeMirror; Reading mode remains available.

## Everyday controls

- Type `/` at the beginning of a paragraph or list item, or choose **+ Insert**. Search by name or aliases, use Up/Down and Enter, or tap a result. Escape closes the menu. Slash sequences inside URLs and code do not open it.
- Select text to format it. The toolbar and Style dialog offer bold, italic, underline, strike, highlight, inline code, sub/superscript, fixed text/background palettes, font presets, size presets, and alignment.
- **Block** inserts before/after, moves up/down, duplicates, deletes, indents/outdents lists, or opens settings. Drag the Block handle to reorder on desktop. Moving blocks is undoable.
- **Find** searches the current page and replaces one or all matches. The footer shows text word/character counts. Spellchecking uses the browser or Android WebView's available dictionaries.
- **Source** and **Visual** flush pending changes before switching. Read-only vaults disable both editing engines and insertion actions.

## Commands

The shared catalog contains 61 commands across Text, Lists, Tables, Media, Knowledge, and Advanced.

| Area | Available tools |
| --- | --- |
| Text | Paragraph, headings 1–6, inline formatting, quotes, callouts, collapsible toggles, divider |
| Lists | Nested bullets, numbers, and tasks; indent/outdent and keyboard navigation |
| Tables | Dimensions picker, Tab cell navigation, add/delete/move rows and columns, header toggle, table deletion |
| Media | Upload, paste or drop files; choose vault attachments; image URL, width and caption; PDF/audio/video preview or file link |
| Knowledge | Page/heading/block links, create-and-link a page, note embeds, tags, contents, dates/times, templates, properties |
| Advanced | Fenced code with language, inline/display math, Mermaid diagrams, two/three columns, undo/redo, find/replace, Markdown export, print/PDF |

Templates come from `Templates/*.md`; `{{date}}`, `{{time}}` and `{{title}}` are expanded at the insertion point. Link and embed pickers accept an optional `#heading` or `#^block-id`. Columns stack vertically in the phone/Capacitor layout, including WebViews reporting a wide viewport. A contents block updates from the document's headings.

Attachments use the existing vault driver and authentication. The existing 4 MB per-file limit remains; larger media can be linked by URL. Concurrent uploads reserve distinct filenames. Uploaded URLs are resolved for display; temporary blob URLs are not stored in Markdown.

## Storage and compatibility

- Ordinary content uses Markdown, including GFM tables/tasks, Obsidian wikilinks/embeds/callouts, KaTeX source, Mermaid fences and footnotes.
- Underline, font/color/alignment settings, toggle sections and columns use inert, allowlisted HTML in `.md` files. Other Markdown applications may display those layouts differently, especially columns and note links inside HTML sections. No Notion block-document database is introduced.
- Frontmatter is retained verbatim when editing the body. Editing a simple property patches that key without reserializing unrelated YAML, comments or nested fields.
- Unsupported/plugin source is retained and never executed. Source-block controls expose opaque content for editing. Opening, focusing, selecting and reading do not rewrite or save the file.
- Pasted and rendered rich HTML is sanitized. Scripts, arbitrary iframes/event handlers and arbitrary CSS are not enabled. Native media previews use resolved vault URLs; external links use safe protocols.
- The existing 500 ms save debounce, revisions, server polling and conflict choices remain. Properties flush editor buffers first. Failed saves retain a session draft for retry; this is not durable offline storage across application restarts.

## Android

The APK packages the same UI. Android Back dismisses editor menus/dialogs before leaving the page. File inputs use Capacitor's WebView picker. **Export Markdown** uses the native share sheet; **Print / PDF** uses Android's print framework. The browser uses its download and print interfaces.

The APK and native plugin compile locally. Playwright covers desktop and 360×800/412×915 browser layouts. Native interaction smoke testing is **not yet verified**: this execution workspace has no KVM and the software emulator failed its disk-space check, including after reducing its data partition. Before distributing broadly, verify keyboard/IME composition, Android Back, file selection, Markdown sharing and Save as PDF on a physical device or a suitable emulator.

Databases, collaboration, sharing permissions, arbitrary plugins, and Word-style pagination are outside this editor upgrade.
