/** In-memory row marks. Copying them does not write the database. */
export function moveRowSelection(
  ids: readonly string[],
  selected: readonly string[],
  anchor: string,
  key: 'ArrowDown' | 'ArrowUp',
  extend: boolean,
): { ids: string[]; anchor: string } {
  if (!ids.length) return { ids: [], anchor: '' };
  if (!anchor && !selected.length) {
    const id = key === 'ArrowUp' ? ids.at(-1)! : ids[0]!;
    return { ids: [id], anchor: id };
  }
  const origin = ids.includes(anchor) ? anchor : selected.find((id) => ids.includes(id)) || ids[0]!;
  const index = ids.indexOf(origin);
  const next = ids[Math.min(ids.length - 1, Math.max(0, index + (key === 'ArrowDown' ? 1 : -1)))]!;
  if (!extend) return { ids: [next], anchor: next };
  const start = ids.indexOf(origin);
  const end = ids.indexOf(next);
  const [from, to] = start < end ? [start, end] : [end, start];
  return { ids: ids.slice(from, to + 1), anchor: origin };
}

export function toggleRowSelection(selected: readonly string[], id: string): string[] {
  return selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id];
}

export function selectionText(headers: readonly string[], rows: readonly (readonly string[])[]): string {
  return [headers, ...rows].map((row) => row.map(selectionCell).join('\t')).join('\n');
}

function selectionCell(value: string): string {
  return value.replaceAll('\t', ' ').replaceAll('\n', ' ').replaceAll('\r', ' ');
}
