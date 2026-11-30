# Styles

Mindspace stores optional design tokens in `Mindspace.styles.json`. Until that file exists, notes and apps that only name an accent keep the appearance they already have.

```json
{
  "version": 1,
  "kind": "mindspace-styles",
  "colorScheme": "system",
  "radius": 12,
  "space": 8,
  "fontScale": "body",
  "light": {
    "ink": "#152c32",
    "muted": "#586b70",
    "background": "#f4f6f8",
    "surface": "#ffffff",
    "line": "#dbe4e5",
    "accent": "#086d60",
    "accentInk": "#ffffff",
    "focus": "#92400e"
  },
  "dark": {
    "ink": "#e7f1f2",
    "muted": "#b7c6c8",
    "background": "#10181b",
    "surface": "#1b262a",
    "line": "#314247",
    "accent": "#3dbaa6",
    "accentInk": "#06221d",
    "focus": "#e6a640"
  },
  "pages": {
    "Welcome.md": { "colorScheme": "dark" }
  }
}
```

`colorScheme` is `system`, `light` or `dark`. `system` follows the workspace light/dark control. `fontScale` is `small`, `body` or `large`. Radius is 0–24 and space is 4–24. Colors are `#RGB` or `#RRGGBB`. Text on background, surface and accent must be at least 4.5:1. Focus rings must be at least 3:1. A vault stores at most 40 page overrides, and only for `.md` or `.mindpage.json` paths inside the vault.

Open **Settings** on desktop or phone, or the style section on a Markdown page, and edit the fields. **Style JSON** replaces the document when it is filled in. **Save styles** writes one revision-checked command. Retry uses the same key and **Undo style save** restores the previous file. A reader can open the fields but cannot save.

## Published apps and components

An app theme opts in. This stays on the existing light appearance:

```json
{ "accent": "blue" }
```

This publishes a dark theme and can reuse the vault palettes:

```json
{ "accent": "teal", "colorScheme": "dark", "useVault": true }
```

In **App builder**, **Styles** sets the scheme, vault use, accent and tokens, then **Apply published style**. **Publish app** stores it. **Preview app** shows the same tokens. A component sets text and background together; its accent must have a readable ink. Those colors cannot choose actions or queries.

`inspect_style_contract` describes the tokens. `read_vault_styles` reads the file without creating it. `prepare_vault_styles` validates and returns one create or update. Submit that operation with `submit_vault_command`. Readers may prepare and may not submit. Another account is rejected. Invalid contrast leaves the stored file unchanged.
