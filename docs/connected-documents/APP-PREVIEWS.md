# Publication previews

A publication preview shows the desktop frame and a 360×800 phone frame for an app or a page. It does not run record actions, publish the app, or write the vault. It is not shared.

In an app, **Publication preview** opens the frames. **Desktop frame** and **Phone frame** switch the frame. **Create share snapshot** is the only action that stores a file, at `Previews/{id}.preview.json`. That file is a frozen copy of the app or page and the style and data files it reads. It has no account token. **Undo last change** removes it, and deleting the file revokes the share.

On a Markdown page, the style panel shows the same two frames and **Create page share snapshot**.

`preview_publication` is read-only and always reports `shared: false`. `prepare_preview_snapshot` prepares a create operation only when `share` is true. Submit that operation with `submit_vault_command`. A reader can prepare and cannot submit. A contrast error is shown and is not repaired by a write.
