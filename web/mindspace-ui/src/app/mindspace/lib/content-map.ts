import { parseFrontmatter } from './frontmatter';
import { databaseEvaluator, parseDatabase, visibleRows, type Database } from './database';
import { formatFormula } from './formula';
import { dirname, joinPath, stem } from './paths';

export interface MapSource {
  path: string;
  kind: string;
  line: number;
  endLine: number;
  rowId?: string;
  viewId?: string;
}
export interface ContentNode {
  id: string;
  label: string;
  kind: string;
  source: MapSource;
  body?: string;
  children: ContentNode[];
}
export interface MapDocument {
  version: 1;
  sourcePath: string;
  origin: 'local' | 'curated' | 'ai';
  sources: Record<string, { revision: number; digest: string }>;
  root: ContentNode;
  omitted: number;
  model?: string;
}
export interface MapOptions {
  maxNodes?: number;
  rowLimit?: number;
  linkDepth?: number;
  viewId?: string;
}
export function contentDigest(value: string): string {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) h = Math.imul(h ^ value.charCodeAt(i), 16777619);
  return (h >>> 0).toString(16);
}
export function plainLabel(raw: string): string {
  return raw
    .replace(/!?\[\[([^\]]+)\]\]/g, (_, x: string) =>
      x.split('|').at(-1)!.split('/').at(-1)!.replace(/\.md$/, ''),
    )
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/<[^>]*>/g, '')
    .replace(/[*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
export function resolveContentPath(
  target: string,
  from: string,
  files: Record<string, string>,
): string | null {
  const path = target.split('#')[0]!.trim();
  const candidates = [
    path,
    joinPath(dirname(from), path),
    path + '.md',
    joinPath(dirname(from), path + '.md'),
  ];
  for (const p of candidates) if (Object.hasOwn(files, p)) return p;
  const matches = Object.keys(files).filter(
    (p) => p.split('/').at(-1) === path || p.split('/').at(-1) === path + '.md',
  );
  return matches.length === 1 ? matches[0]! : null;
}
function cells(line: string): string[] {
  const slots: string[] = [];
  const protectedLine = line.replace(/\[\[[^\]]+\]\]|\\\|/g, (x) => {
    slots.push(x);
    return '\u0001' + (slots.length - 1) + '\u0001';
  });
  return protectedLine
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => c.trim().replace(/\u0001(\d+)\u0001/g, (_, i) => slots[Number(i)]!));
}
const tableCell = (v: unknown) =>
  String(v ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' · ');
export function recordMarkdown(
  path: string,
  db: Database,
  rowId: string,
  files: Record<string, string>,
  track?: (path: string) => void,
  lookup?: (path: string) => Database,
): string {
  const row = db.rows.find((r) => r.id === rowId);
  if (!row) return 'This database record is no longer available.';
  const load = lookup ?? ((p: string) => parseDatabase(files[p] ?? ''));
  const evaluate = databaseEvaluator((p) => {
    try {
      track?.(p);
      return load(p);
    } catch {
      return null;
    }
  });
  const title = db.properties.find((p) => p.type === 'title')!;
  let result =
    '# ' +
    formatFormula(evaluate(path, db, row, title.id).value) +
    '\n\n| Property | Value |\n|---|---|\n' +
    db.properties
      .map((p) => {
        const cell = evaluate(path, db, row, p.id);
        return (
          '| ' +
          tableCell(p.name) +
          ' | ' +
          tableCell(cell.error ?? formatFormula(cell.value)) +
          ' |'
        );
      })
      .join('\n');
  const linked = new Set<string>();
  if (row.page) linked.add(row.page);
  for (const prop of db.properties.filter((p) => p.type === 'relation' && p.database)) {
    try {
      const ids = Array.isArray(row.values[prop.id]) ? (row.values[prop.id] as string[]) : [];
      if (!ids.length) continue;
      const related = load(prop.database!);
      track?.(prop.database!);
      for (const r of related.rows.filter((r) => ids.includes(r.id)))
        if (r.page) linked.add(r.page);
    } catch {
      /* broken relations stay visible in the calculated cells */
    }
  }
  for (const value of Object.values(row.values))
    if (typeof value === 'string')
      for (const match of value.matchAll(/\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g)) {
        const p = resolveContentPath(match[1]!, path, files);
        if (p?.endsWith('.md')) linked.add(p);
      }
  for (const p of linked) {
    track?.(p);
    result += '\n\n## Linked instructions\n\n![[ ' + p + ' ]]\n';
  }
  return result;
}
export function buildContentMap(
  path: string,
  files: Record<string, string>,
  revisions: Record<string, number> = {},
  options: MapOptions = {},
  digests: Record<string, string> = {},
): MapDocument {
  if (!Object.hasOwn(files, path)) throw Error('Source file does not exist.');
  const max = Math.max(1, Math.min(300, options.maxNodes ?? 300)),
    rowLimit = Math.max(1, Math.min(500, options.rowLimit ?? 50));
  const sources: MapDocument['sources'] = {};
  let count = 0,
    omitted = 0;
  const track = (p: string) => {
    if (Object.hasOwn(sources, p)) return;
    if (Object.hasOwn(files, p))
      sources[p] = { revision: revisions[p] ?? 0, digest: digests[p] ?? contentDigest(files[p]!) };
  };
  const make = (label: string, kind: string, source: MapSource, body?: string): ContentNode => ({
    id:
      kind === 'root'
        ? 'root'
        : 'n-' +
          contentDigest(
            source.path + ':' + kind + ':' + (source.rowId ?? source.line) + ':' + label,
          ),
    label: plainLabel(label).slice(0, 180) || 'Untitled',
    kind,
    source,
    body,
    children: [],
  });
  const add = (parent: ContentNode, node: ContentNode) => {
    if (count >= max) {
      omitted++;
      return false;
    }
    parent.children.push(node);
    count++;
    return true;
  };
  track(path);
  const source = files[path]!,
    lines = source.split(/\r?\n/);
  const root = make(
    stem(path),
    'root',
    { path, kind: 'root', line: 1, endLine: lines.length + 1 },
    source,
  );
  count++;
  const databases = new Map<string, Database>();
  const database = (p: string) => {
    if (!databases.has(p)) {
      databases.set(p, parseDatabase(files[p] ?? ''));
    }
    track(p);
    return databases.get(p)!;
  };
  const addDatabase = (parent: ContentNode, p: string, line: number, viewId?: string) => {
    try {
      const db = database(p),
        view = viewId ? db.views.find((v) => v.id === viewId) : db.views[0];
      if (!view) throw Error('Saved view no longer exists.');
      const evaluate = databaseEvaluator((p) => {
        try {
          return database(p);
        } catch {
          return null;
        }
      });
      const rows = visibleRows(db, view, (r, id) => evaluate(p, db, r, id));
      const node = make(
        db.name + ' · ' + view.name + ' · ' + rows.length + ' records',
        'database',
        { path: p, kind: 'database', line: 1, endLine: 1, viewId: view.id },
        '![[' + p + '#view:' + view.id + ']]',
      );
      if (!add(parent, node)) return;
      const title = db.properties.find((p) => p.type === 'title')!;
      const groups = new Map<string, ContentNode>();
      for (const row of rows.slice(0, rowLimit)) {
        let target = node;
        if (view.group) {
          const group = formatFormula(evaluate(p, db, row, view.group).value) || 'Ungrouped';
          if (!groups.has(group)) {
            const g = make(group, 'group', {
              path: p,
              kind: 'group',
              line: 0,
              endLine: 0,
              viewId: view.id,
            });
            if (add(node, g)) groups.set(group, g);
          }
          target = groups.get(group) ?? node;
        }
        const label = formatFormula(evaluate(p, db, row, title.id).value) || 'Untitled record';
        const badges = db.properties
          .filter((c) => c.id !== title.id && !['relation', 'files'].includes(c.type))
          .slice(0, 3)
          .map((c) => c.name + ': ' + formatFormula(evaluate(p, db, row, c.id).value))
          .join(' · ');
        add(
          target,
          make(
            label + (badges ? ' — ' + badges : ''),
            'record',
            { path: p, kind: 'record', rowId: row.id, line: 0, endLine: 0, viewId: view.id },
            recordMarkdown(p, db, row.id, files, track, database),
          ),
        );
      }
      omitted += Math.max(0, rows.length - rowLimit);
    } catch (e) {
      add(
        parent,
        make(
          'Unavailable database',
          'database',
          { path: p, kind: 'database', line, endLine: line + 1 },
          String((e as Error).message),
        ),
      );
    }
  };
  if (path.endsWith('.database.json')) {
    addDatabase(root, path, 1, options.viewId);
    return { version: 1, sourcePath: path, origin: 'local', sources, root, omitted };
  }
  const front = parseFrontmatter(source),
    offset = lines.length - front.body.split(/\r?\n/).length;
  const stack: { level: number; node: ContentNode }[] = [{ level: 0, node: root }];
  let fence: string | null = null,
    blockStart = 0;
  for (let i = offset; i < lines.length; i++) {
    const raw = lines[i] ?? '',
      trimmed = raw.trim();
    const fenceMatch = /^\s*(`{3,}|~{3,})(\w*)/.exec(raw);
    if (fenceMatch) {
      if (!fence) {
        fence = fenceMatch[1]![0]!;
        blockStart = i;
        if (fenceMatch[2] === 'mermaid')
          add(
            stack.at(-1)!.node,
            make('Diagram', 'diagram', { path, kind: 'diagram', line: i + 1, endLine: i + 2 }, ''),
          );
      } else if (fenceMatch[1]![0] === fence) {
        const candidate = stack.at(-1)!.node.children.at(-1);
        if (candidate?.kind === 'diagram' && candidate.source.line === blockStart + 1) {
          candidate.body = lines.slice(blockStart, i + 1).join('\n');
          candidate.source.endLine = i + 2;
        }
        fence = null;
      }
      continue;
    }
    if (fence || !trimmed) continue;
    const heading =
      /^(#{1,6})\s+(.+?)(?:\s+#+)?$/.exec(raw) ??
      /^<h([1-6])\b[^>]*>(.*?)<\/h[1-6]>$/i.exec(trimmed);
    if (heading) {
      const level = heading[1]!.startsWith('#') ? heading[1]!.length : Number(heading[1]);
      while (stack.length > 1 && stack.at(-1)!.level >= level) stack.pop();
      if (level === 1 && root.children.length === 0 && stack.length === 1) {
        root.label = plainLabel(heading[2]!);
        root.source.line = i + 1;
        stack.push({ level, node: root });
        continue;
      }
      const n = make(heading[2]!, 'heading', {
        path,
        kind: 'heading',
        line: i + 1,
        endLine: lines.length + 1,
      });
      if (add(stack.at(-1)!.node, n)) stack.push({ level, node: n });
      continue;
    }
    while (stack.length > 1 && stack.at(-1)!.level >= 100 && !/^\s*(?:[-*+]|\d+[.)])\s/.test(raw))
      stack.pop();
    const parent = stack.at(-1)!.node;
    const embed = /!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g;
    let hasDatabase = false;
    for (const m of raw.matchAll(embed)) {
      const [target, anchor] = m[1]!.split('#');
      const resolved = resolveContentPath(target!, path, files);
      if (resolved?.endsWith('.database.json')) {
        addDatabase(
          parent,
          resolved,
          i + 1,
          anchor?.startsWith('view:') ? anchor.slice(5) : undefined,
        );
        hasDatabase = true;
      }
    }
    if (hasDatabase) continue;
    if (raw.includes('|') && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1] ?? '')) {
      const headers = cells(raw),
        table = make('Table · ' + headers.map(plainLabel).join(' / '), 'table', {
          path,
          kind: 'table',
          line: i + 1,
          endLine: i + 3,
        });
      if (!add(parent, table)) continue;
      let j = i + 2;
      for (; j < lines.length && lines[j]?.includes('|') && lines[j]?.trim(); j++) {
        const rowText = lines[j]!.replace(/\[\[[^\]]+\]\]/g, raw => raw.replace(/\\\|/g, '|'));
        const values = cells(rowText);
        const details =
          '| ' +
          headers.map(tableCell).join(' | ') +
          ' |\n| ' +
          headers.map(() => '---').join(' | ') +
          ' |\n| ' +
          values.map(tableCell).join(' | ') +
          ' |';
        let body = details;
        const links = [...rowText.matchAll(/\[\[([^\]|#]+)(?:[^\]]*)\]\]/g)];
        if ((options.linkDepth ?? 1) > 0)
          for (const link of links.slice(0, 5)) {
            const p = resolveContentPath(link[1]!, path, files);
            if (p?.endsWith('.md')) {
              track(p);
              body += '\n\n## Linked instructions\n\n![[ ' + p + ' ]]';
            }
          }
        const label =
          plainLabel(values[0] ?? 'Row') +
          ' — ' +
          values
            .slice(1, 4)
            .map((v, k) => plainLabel(headers[k + 1] ?? '') + ': ' + plainLabel(v))
            .join(' · ');
        add(table, make(label, 'row', { path, kind: 'row', line: j + 1, endLine: j + 2 }, body));
      }
      table.source.endLine = j + 1;
      table.body = lines.slice(i, j).join('\n');
      i = j - 1;
      continue;
    }
    const item = /^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/.exec(raw);
    if (item) {
      const level = 100 + item[1]!.length;
      while (stack.length > 1 && stack.at(-1)!.level >= level) stack.pop();
      const n = make(item[2]!, 'list', { path, kind: 'list', line: i + 1, endLine: i + 2 });
      if (add(stack.at(-1)!.node, n)) stack.push({ level, node: n });
      continue;
    }
    if (/^\s*</.test(raw) && !plainLabel(raw)) continue;
    let j = i + 1;
    while (
      j < lines.length &&
      !/^(?:#|\s*[-*+]\s|\s*\d+[.)]\s|!\[\[|\s*[`~]{3}|<h[1-6]\b)/i.test(lines[j]!) &&
      !lines[j]!.includes('|')
    )
      j++;
    const body = lines.slice(i, j).join('\n');
    const label = plainLabel(body)
      .split(/(?<=[.!?])\s/)[0]!
      .slice(0, 100);
    add(
      parent,
      make(label, 'paragraph', { path, kind: 'paragraph', line: i + 1, endLine: j + 1 }, body),
    );
    i = j - 1;
  }
  const assign = (n: ContentNode) => {
    for (let i = 0; i < n.children.length; i++) {
      const c = n.children[i]!;
      if (c.source.path === path && ['heading', 'list'].includes(c.kind)) {
        let end = lines.length + 1;
        for (let k = i + 1; k < n.children.length; k++) {
          const next = n.children[k]!;
          if (next.source.path === path && next.source.line > c.source.line) {
            end = next.source.line;
            break;
          }
        }
        c.source.endLine = Math.min(end, n.source.endLine);
        c.body = lines.slice(c.source.line - 1, c.source.endLine - 1).join('\n');
      }
      assign(c);
    }
  };
  assign(root);
  root.body = source;
  return { version: 1, sourcePath: path, origin: 'local', sources, root, omitted };
}
export function validateMapDocument(input: unknown, files?: Record<string, string>): MapDocument {
  const d = input as MapDocument;
  if (
    !d ||
    d.version !== 1 ||
    typeof d.sourcePath !== 'string' ||
    !d.root ||
    !d.sources ||
    !['local', 'curated', 'ai'].includes(d.origin)
  )
    throw Error('Unsupported mind map document.');
  const ids = new Set<string>();
  const databases = new Map<string,Database>();
  let count = 0;
  const walk = (n: ContentNode, depth: number) => {
    if (
      ++count > 300 ||
      depth > 32 ||
      !n ||
      typeof n.id !== 'string' ||
      ids.has(n.id) ||
      typeof n.label !== 'string' ||
      n.label.length > 500 ||
      !Array.isArray(n.children) ||
      !n.source ||
      typeof n.source.path !== 'string' ||
      n.source.path.split(/[\\/]/).includes('..') ||
      !Object.hasOwn(d.sources, n.source.path)
    )
      throw Error('Invalid map node or source reference.');
    ids.add(n.id);
    if (files && !Object.hasOwn(files, n.source.path))
      throw Error('Map source is unavailable: ' + n.source.path);
    if (files && n.source.rowId) {
      if(!databases.has(n.source.path))databases.set(n.source.path,parseDatabase(files[n.source.path]!));
      const db = databases.get(n.source.path)!;
      if (!db.rows.some((r) => r.id === n.source.rowId))
        throw Error('Map record no longer exists.');
    }
    if (
      !Number.isInteger(n.source.line) ||
      !Number.isInteger(n.source.endLine) ||
      n.source.line < 0 ||
      n.source.endLine < n.source.line
    )
      throw Error('Invalid source range.');
    for (const c of n.children) walk(c, depth + 1);
  };
  walk(d.root, 0);
  return d;
}
export function mapIsStale(doc: MapDocument, files: Record<string, string>): boolean {
  return Object.entries(doc.sources).some(
    ([p, s]) => !Object.hasOwn(files, p) || contentDigest(files[p]!) !== s.digest,
  );
}
export function mapForSave(doc: MapDocument): string {
  return JSON.stringify(doc, (key, value) => (key === 'body' ? undefined : value), 2);
}
export function sourceMarkdown(node: ContentNode, files: Record<string, string>): string {
  if (node.source.path.endsWith('.database.json') && !node.source.rowId) {
    const p = node.source.path,
      anchor = node.source.viewId ? '#view:' + node.source.viewId : '';
    if (node.kind !== 'group') return '![[ ' + p + anchor + ' ]]';
    try {
      const db = parseDatabase(files[p] ?? '');
      const view = db.views.find((v) => v.id === node.source.viewId) ?? db.views[0]!;
      const evaluate = databaseEvaluator((p) => {
        try {
          return parseDatabase(files[p] ?? '');
        } catch {
          return null;
        }
      });
      const rows = visibleRows(db, view, (r, id) => evaluate(p, db, r, id)).filter(
        (r) =>
          !view.group ||
          (formatFormula(evaluate(p, db, r, view.group).value) || 'Ungrouped') === node.label,
      );
      return (
        '# ' +
        node.label +
        '\n\n' +
        rows
          .slice(0, 50)
          .map((r) => recordMarkdown(p, db, r.id, files))
          .join('\n\n---\n\n')
      );
    } catch {
      return 'This database view is unavailable.';
    }
  }
  if (node.body) return node.body;
  const s = node.source;
  if (!Object.hasOwn(files, s.path)) return 'The source file is unavailable.';
  if (s.rowId) {
    try {
      return recordMarkdown(s.path, parseDatabase(files[s.path]!), s.rowId, files);
    } catch {
      return 'The source database is unavailable.';
    }
  }
  return files[s.path]!.split(/\r?\n/)
    .slice(Math.max(0, s.line - 1), s.endLine - 1)
    .join('\n');
}
