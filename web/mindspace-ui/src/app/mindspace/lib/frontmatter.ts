export type FrontmatterValue = string | number | boolean | string[];

export interface Frontmatter {
  data: Record<string, FrontmatterValue>;
  body: string;
}

const FRONT = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

export function splitFrontmatter(text: string): { yaml: string | null; body: string } {
  const match = FRONT.exec(text);
  if (!match) return { yaml: null, body: text };
  return { yaml: match[1] ?? '', body: text.slice(match[0].length) };
}

export function parseFrontmatter(text: string): Frontmatter {
  const split = splitFrontmatter(text);
  if (split.yaml === null) return { data: {}, body: split.body };
  return { data: parseYamlSubset(split.yaml), body: split.body };
}

export function parseYamlSubset(yaml: string): Record<string, FrontmatterValue> {
  const data: Record<string, FrontmatterValue> = {};
  const lines = yaml.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const kv = /^([A-Za-z0-9_-]+):[ \t]*(.*)$/.exec(line);
    if (!kv) continue;
    const key = kv[1] ?? '';
    const rest = (kv[2] ?? '').trim();
    if (rest.startsWith('[') && rest.endsWith(']')) {
      data[key] = splitFlowList(rest.slice(1, -1));
      continue;
    }
    if (rest === '' || rest === '|' || rest === '>') {
      const items: string[] = [];
      let j = i + 1;
      for (; j < lines.length; j++) {
        const item = /^[ \t]+-[ \t]+(.*)$/.exec(lines[j] ?? '');
        if (!item) break;
        items.push(unquote(item[1] ?? ''));
      }
      if (items.length) {
        data[key] = items;
        i = j - 1;
        continue;
      }
      const block: string[] = [];
      let k = i + 1;
      for (; k < lines.length; k++) {
        const next = lines[k] ?? '';
        if (!/^[ \t]+\S/.test(next)) break;
        block.push(next.trim());
      }
      data[key] = block.join(rest === '>' ? ' ' : '\n');
      if (k > i + 1) i = k - 1;
      else data[key] = '';
      continue;
    }
    data[key] = coerceScalar(unquote(rest));
  }
  return data;
}

export function serializeFrontmatter(data: Record<string, FrontmatterValue>): string {
  const lines: string[] = [];
  for (const [key, value] of Object.entries(data)) {
    if (Array.isArray(value)) {
      if (!value.length) continue;
      lines.push(`${key}: [${value.map((item) => quoteString(item)).join(', ')}]`);
    } else if (typeof value === 'number' || typeof value === 'boolean') {
      lines.push(`${key}: ${String(value)}`);
    } else if (value !== '') {
      lines.push(`${key}: ${quoteString(value)}`);
    }
  }
  return lines.join('\n');
}

export function applyFrontmatter(text: string, data: Record<string, FrontmatterValue>): string {
  const { body } = splitFrontmatter(text);
  const yaml = serializeFrontmatter(data);
  const rest = body.replace(/^\n/, '');
  if (!yaml) return rest;
  return `---\n${yaml}\n---\n${rest}`;
}

export function frontmatterTags(data: Record<string, FrontmatterValue>): string[] {
  const tags: string[] = [];
  const push = (value: FrontmatterValue | undefined) => {
    if (Array.isArray(value)) {
      for (const item of value) tags.push(String(item));
      return;
    }
    if (typeof value === 'string' && value.trim()) {
      for (const item of value.split(/[,\s]+/)) tags.push(item);
    }
  };
  push(data['tags']);
  push(data['tag']);
  return tags.map((tag) => tag.replace(/^#/, '').trim()).filter(Boolean);
}

export function parsePropertyInput(raw: string, asList: boolean): FrontmatterValue {
  const value = raw.trim();
  if (asList) {
    return value.split(',').map((item) => item.trim()).filter(Boolean);
  }
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value);
  return raw.trim();
}

function splitFlowList(inner: string): string[] {
  if (!inner.trim()) return [];
  return inner.split(',').map((item) => unquote(item.trim())).filter((item) => item.length > 0);
}

function unquote(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).replace(/\\"/g, '"').replace(/\\n/g, '\n');
  }
  return trimmed;
}

function coerceScalar(value: string): FrontmatterValue {
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (value === 'null' || value === '~') return '';
  if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value);
  return value;
}

function quoteString(value: string): string {
  if (
    value === '' ||
    /[:#{}[\],&*!|>'"%@`]/.test(value) ||
    /^\s|\s$/.test(value) ||
    /^(true|false|null|~|-?\d+(\.\d+)?)$/.test(value)
  ) {
    return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  }
  return value;
}

/** Change one simple property without rewriting unrelated/nested YAML or the note body. */
export function patchFrontmatterProperty(text: string, key: string, value?: FrontmatterValue): string {
  if (!/^[A-Za-z0-9_-]+$/.test(key)) return text;
  const { yaml, body } = splitFrontmatter(text);
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = yaml === null ? [] : yaml.split(/\r?\n/);
  const at = lines.findIndex(line => new RegExp(`^${key}:`).test(line));
  const replacement = value === undefined ? [] : [serializeFrontmatter({[key]:value})].filter(Boolean);
  if (at >= 0) {
    let end = at + 1;
    while (end < lines.length && (lines[end] === '' || /^[ \t]/.test(lines[end]))) end++;
    lines.splice(at, end - at, ...replacement);
  } else lines.push(...replacement);
  return `---${newline}${lines.join(newline)}${newline}---${newline}${body}`;
}
