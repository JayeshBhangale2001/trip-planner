# Reading and editing files

Existing files open in **Read** by default on desktop, mobile web and Capacitor. Restored tabs start in Read too. New documents created through the New commands open ready to author.

- Markdown: **Read / Visual / Source**, placed directly above the document. Source can be inspected in a read-only vault; editing still requires write permission.
- Databases, JSON Canvas, Excalidraw and saved content maps: **Read / Edit**. Browsing, following links and pan/zoom remain available without enabling content edits.
- Images, interactive HTML and other attachments retain their native viewers. The HTML sandbox remains unchanged; local interaction does not grant access to write vault files.

Tapping note text does not enter editing on mobile. Use the visible mode control. Metadata editors follow the file mode too. A mode change flushes pending edits; a failed write or conflict retains the editor and draft rather than hiding unsaved work.

Table aliases such as `[[Places/Leh.md|Leh]]` are protected before the visual editor's GFM lexer splits columns. Escaped aliases are supported in reading, link indexing and content maps. Code examples are preserved. Normal Markdown links also work in table cells.

The Explore World destination tables were repaired through revision-checked section edits: 42 pages, 168 internal destination links. Distances, route URLs and the surrounding prose were retained.

Native connected pages (`.mindpage.json`) also open in Read and expose Edit. Read protects structural editing, but explicit controls, forms and buttons may perform their declared actions when the vault is writable. Database button columns follow the same rule. Read-time table sizing/wrapping changes are personal device preferences; editing the shared view remains an Edit action. See [connected documents](connected-documents/README.md).
