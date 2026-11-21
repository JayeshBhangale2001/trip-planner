/** Inert presentation metadata keeps ordinary Markdown tables portable. */
export interface DocumentTableLayout {
  widths: (number[] | null)[][];
  heights: (number | null)[];
  wrap: boolean;
}
const prefix = '<!--mindspace:table-layout:';
export function readTableLayouts(source: string): { body: string; layouts: DocumentTableLayout[] } {
  if (!source.startsWith(prefix)) return { body: source, layouts: [] };
  const end = source.indexOf('-->');
  if (end < 0 || end > 100000) return { body: source, layouts: [] };
  try {
    const layouts = JSON.parse(source.slice(prefix.length, end)) as DocumentTableLayout[];
    if (
      !Array.isArray(layouts) ||
      layouts.length > 100 ||
      layouts.some(
        (t) =>
          !t ||
          typeof t.wrap !== 'boolean' ||
          !Array.isArray(t.widths) ||
          t.widths.length > 1000 ||
          !Array.isArray(t.heights) ||
          t.heights.some((h) => h !== null && (!Number.isFinite(h) || h < 32 || h > 1200)) ||
          t.widths.some(
            (row) =>
              !Array.isArray(row) ||
              row.length > 100 ||
              row.some(
                (w) =>
                  w !== null &&
                  (!Array.isArray(w) || w.some((n) => !Number.isFinite(n) || n < 70 || n > 1200)),
              ),
          ),
      )
    )
      return { body: source, layouts: [] };
    return { body: source.slice(end + 3).replace(/^\r?\n/, ''), layouts };
  } catch {
    return { body: source, layouts: [] };
  }
}
export function tableLayoutPrefix(layouts: DocumentTableLayout[]): string {
  return layouts.some(
    (t) => !t.wrap || t.heights.some(Boolean) || t.widths.some((row) => row.some(Boolean)),
  )
    ? prefix + JSON.stringify(layouts) + '-->\n'
    : '';
}
