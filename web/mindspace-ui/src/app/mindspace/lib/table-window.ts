/**
 * Pure windowing helpers for the document-table engine.
 *
 * The Community grid virtualizes its own rows. The document table renders
 * only a slice of rows plus two spacer rows whose heights come from these
 * prefix sums, so the mounted DOM stays bounded at any row count. Height
 * estimates are per-row layout overrides or the density base height; wrapped
 * rows can be taller than their estimate, which makes the scrollbar
 * approximate but never changes which rows exist in the data.
 */
export interface TableWindow {
  start: number;
  end: number;
  topSpacer: number;
  bottomSpacer: number;
  totalHeight: number;
}

function saneHeight(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** Prefix sums: prefix[i] is the estimated height of rows [0, i). */
export function buildRowPrefix(heights: readonly number[]): number[] {
  const prefix = new Array(heights.length + 1).fill(0) as number[];
  for (let i = 0; i < heights.length; i++) prefix[i + 1] = prefix[i]! + saneHeight(heights[i]!);
  return prefix;
}

export interface TableWindowInput {
  prefix: readonly number[];
  scrollTop: number;
  viewportHeight: number;
  overscan?: number;
}

/** First index i such that prefix[i] > value, searching the given range. */
function firstAbove(prefix: readonly number[], value: number, lo: number, hi: number): number {
  let a = lo;
  let b = hi;
  while (a < b) {
    const mid = (a + b) >> 1;
    if (prefix[mid]! <= value) a = mid + 1;
    else b = mid;
  }
  return a;
}

export function tableWindow(input: TableWindowInput): TableWindow {
  const count = Math.max(0, input.prefix.length - 1);
  const totalHeight = count ? saneHeight(input.prefix[count]!) : 0;
  if (!count) return { start: 0, end: 0, topSpacer: 0, bottomSpacer: 0, totalHeight: 0 };
  const viewport = Math.max(1, Math.floor(saneHeight(input.viewportHeight)) || 1);
  const overscan = Math.max(0, Math.floor(input.overscan ?? 8) || 0);
  const rawTop = Number.isFinite(input.scrollTop) ? input.scrollTop : 0;
  const top = Math.min(Math.max(0, rawTop), totalHeight);
  let start = firstAbove(input.prefix, top, 0, count + 1) - 1;
  if (start < 0) start = 0;
  if (start > count - 1) start = count - 1;
  // The row starting exactly at `top` is first visible; step back when the
  // search landed past it because equal prefix values (zero heights).
  while (start > 0 && input.prefix[start]! > top) start--;
  let end = firstAbove(input.prefix, top + viewport - 1, start, count + 1);
  if (end <= start) end = Math.min(count, start + 1);
  start = Math.max(0, start - overscan);
  end = Math.min(count, end + overscan);
  if (top + viewport >= totalHeight) end = count;
  return {
    start,
    end,
    topSpacer: input.prefix[start]!,
    bottomSpacer: totalHeight - input.prefix[end]!,
    totalHeight,
  };
}

/**
 * Smallest scrollTop change that makes `index` visible, or the current
 * scrollTop when it already is. Used by keyboard navigation so the focused
 * row is rendered before focus moves to it.
 */
export function scrollTopForIndex(
  prefix: readonly number[],
  index: number,
  viewportHeight: number,
  currentTop: number,
): number {
  const count = Math.max(0, prefix.length - 1);
  if (!count) return 0;
  const i = Math.min(count - 1, Math.max(0, Math.floor(index) || 0));
  const viewport = Math.max(1, Math.floor(saneHeight(viewportHeight)) || 1);
  const current = Math.max(0, currentTop || 0);
  const rowTop = prefix[i]!;
  const rowBottom = prefix[i + 1]!;
  if (rowTop < current) return rowTop;
  if (rowBottom > current + viewport) return Math.max(0, rowBottom - viewport);
  return current;
}

/** Stable key for the single cell that may host an editor at a time. */
export function activeCellKey(rowId: string, propertyId: string): string {
  return rowId + '\0' + propertyId;
}

/** True when `key` addresses this exact cell. */
export function isActiveCell(key: string, rowId: string, propertyId: string): boolean {
  return key === activeCellKey(rowId, propertyId);
}

/**
 * Grid preview for list values (relations, multi-selects): the first few
 * labels joined, with a "+N more" tail, so a cell linked to thousands of
 * records never renders thousands of labels. The record detail panel is
 * where the full list is shown and edited.
 */
export function capPreviewLabels(labels: readonly string[], max = 3): string {
  const limit = Math.max(1, Math.floor(max) || 1);
  if (labels.length <= limit) return labels.join(', ');
  return labels.slice(0, limit).join(', ') + ' +' + (labels.length - limit) + ' more';
}
