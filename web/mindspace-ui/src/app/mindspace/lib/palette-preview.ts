export function previewText(raw: string): string {
  const withoutFrontmatter = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
  const trimmed = withoutFrontmatter.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    // JSON-backed pages (.database.json / .mindpage.json / .canvas): show human
    // names only, never the raw stored JSON (S-05/G-08).
    return humanLinesFromJson(withoutFrontmatter).slice(0, 10).join('\n');
  }
  return withoutFrontmatter
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^#+\s*/, '')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .trim()
    )
    .filter(Boolean)
    .slice(0, 10)
    .join('\n');
}

function humanLinesFromJson(text: string): string[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  const lines: string[] = [];
  const seen = new Set<string>();
  let visited = 0;
  const push = (value: string): void => {
    const clean = value.trim();
    if (clean && !seen.has(clean) && !/[{}"]/.test(clean) && !clean.endsWith('.json')) {
      seen.add(clean);
      lines.push(clean);
    }
  };
  const walk = (node: unknown, depth: number): void => {
    if (depth > 6 || visited++ > 400 || lines.length >= 10) return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1);
      return;
    }
    if (!node || typeof node !== 'object') return;
    const record = node as Record<string, unknown>;
    for (const key of ['title', 'name', 'label']) {
      const value = record[key];
      if (typeof value === 'string') push(value);
    }
    for (const [key, value] of Object.entries(record)) {
      if (key === 'values' && value && typeof value === 'object' && !Array.isArray(value)) {
        for (const cell of Object.values(value as Record<string, unknown>)) {
          if (typeof cell === 'string') push(cell);
        }
      } else if (value && typeof value === 'object') {
        walk(value, depth + 1);
      }
    }
  };
  walk(parsed, 0);
  return lines;
}
