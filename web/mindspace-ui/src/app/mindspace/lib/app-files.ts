import { parseDatabase } from './database';
import { validateAppComposition, type AppComposition } from './app-composition';
import { fileAllowed, appFileName, type AppFileInfo } from './app-file-policy';
export function appFileField(
  app: AppComposition,
  files: Record<string, string>,
  action: string,
  property: string,
) {
  const a = app.actions[action];
  if (!a || a.kind !== 'save-record') throw Error('Choose a save-record action.');
  const f = a.fields.find((f) => f.property === property),
    db = parseDatabase(files[app.queries[a.query].path]);
  if (!f?.folder || db.properties.find((p) => p.id === property)?.type !== 'files')
    throw Error('Choose a configured files field.');
  return f;
}
export function fileOptions(
  app: AppComposition,
  files: Record<string, string>,
  assets: AppFileInfo[],
  action: string,
  property: string,
  search = '',
  page = 0,
) {
  const field = appFileField(app, files, action, property);
  if (!Array.isArray(assets) || assets.length > 10000)
    throw Error('File selection supports up to 10,000 vault files.');
  if (
    typeof search !== 'string' ||
    search.length > 200 ||
    !Number.isInteger(page) ||
    page < 0 ||
    page > 9999
  )
    throw Error('Invalid file search or page.');
  const needle = search.toLowerCase(),
    all = assets
      .filter(
        (f) =>
          fileAllowed(field, f) &&
          (appFileName(f.path).toLowerCase().includes(needle) ||
            f.path.toLowerCase().includes(needle)),
      )
      .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const limit = 25,
    pageCount = Math.max(1, Math.ceil(all.length / limit)),
    effective = Math.min(page, pageCount - 1);
  return {
    property,
    folder: field.folder,
    maxItems: field.maxItems ?? 100,
    maxBytes: field.maxBytes ?? 4_000_000,
    extensions: field.extensions ?? [],
    required: field.required ?? false,
    count: all.length,
    page: effective,
    pageCount,
    limit,
    offset: effective * limit,
    options: all
      .slice(effective * limit, effective * limit + limit)
      .map((f) => ({ ...f, name: appFileName(f.path) })),
  };
}
export function queryFileOptions(
  source: string,
  files: Record<string, string>,
  assets: AppFileInfo[],
  action: string,
  property: string,
  search = '',
  page = 0,
) {
  return fileOptions(
    validateAppComposition(source, files),
    files,
    assets,
    action,
    property,
    search,
    page,
  );
}
