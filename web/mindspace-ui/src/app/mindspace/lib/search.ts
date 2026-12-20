import { basename } from './paths';

export interface SearchHit {
  path: string;
  line: number;
  snippet: string;
  score: number;
}

export interface FuzzyHit {
  path: string;
  label: string;
  score: number;
}

/** Human, extension-free name for search results (G-08): `Places.database.json` shows as `Places`. */
export function displaySearchName(path: string): string {
  const base = basename(path);
  return base.replace(/\.(?:mindpage\.json|database\.json|mindpage|database|md|canvas|json|txt|html?|excalidraw)$/i, '') || base;
}

/** Paths whose stored text is JSON: body lines must never surface as snippets (S-05). */
export function isJsonBackedPath(path: string): boolean {
  return /\.(?:mindpage\.json|database\.json|json|canvas|excalidraw)$/i.test(path);
}

/** One line of human-readable snippet text: markdown markers/links removed, JSON-looking lines dropped. */
export function humanSnippetLine(line: string): string {
  const trimmed = line.trim();
  if (
    !trimmed ||
    trimmed.startsWith('{') ||
    trimmed.startsWith('[') ||
    /^"[^"]+"\s*:/.test(trimmed)
  )
    return '';
  return trimmed
    .replace(/^#{1,6}\s+/, '')
    .replace(/^>\s?/, '')
    .replace(/^[-*+]\s+/, '')
    .replace(/^\d+[.)]\s+/, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function jsonTitle(text: string): string {
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    for (const key of ['title', 'name', 'label']) {
      const value = parsed[key];
      if (typeof value === 'string' && value.trim()) return value.trim();
    }
  } catch {
    /* Not JSON after all; the caller falls back to the file name. */
  }
  return '';
}

export function searchDocuments(docs: Array<{ path: string; text: string }>, query: string, limit = 40): SearchHit[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const hits: SearchHit[] = [];
  for (const doc of docs) {
    const jsonBacked = isJsonBackedPath(doc.path);
    const lines = jsonBacked ? [] : doc.text.split(/\r?\n/);
    const pathLower = doc.path.toLowerCase();
    let score = 0;
    let snippet = '';
    let line = 1;
    let matched = true;
    for (const term of terms) {
      const inPath = pathLower.includes(term);
      if (inPath) score += 6;
      const lineIndex = lines.findIndex((row) => row.toLowerCase().includes(term));
      if (lineIndex < 0 && !inPath) {
        matched = false;
        break;
      }
      if (lineIndex >= 0) {
        score += 4 + Math.max(0, 3 - lineIndex * 0.01);
        if (!snippet) {
          line = lineIndex + 1;
          snippet = clipLine(lines[lineIndex] ?? '', term);
        }
      }
    }
    if (!matched) continue;
    const name = displaySearchName(doc.path).toLowerCase();
    if (terms.every((term) => name.includes(term))) score += 10;
    hits.push({
      path: doc.path,
      line,
      snippet: snippet || (jsonBacked ? jsonTitle(doc.text) : '') || displaySearchName(doc.path),
      score
    });
  }
  hits.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
  return hits.slice(0, limit);
}

export function fuzzyMatch(query: string, files: readonly string[], limit = 30): FuzzyHit[] {
  const q = query.trim().toLowerCase();
  const hits: FuzzyHit[] = [];
  for (const path of files) {
    const label = displaySearchName(path);
    const score = q ? Math.max(fuzzyScore(q, label.toLowerCase()), fuzzyScore(q, path.toLowerCase()) * 0.85) : 1;
    if (!q || score > 0) hits.push({ path, label, score });
  }
  hits.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
  return hits.slice(0, limit);
}

export function fuzzyScore(query: string, text: string): number {
  if (!query) return 1;
  let qi = 0;
  let score = 0;
  let previous = -2;
  for (let i = 0; i < text.length && qi < query.length; i++) {
    if (text[i] !== query[qi]) continue;
    score += 2;
    if (previous === i - 1) score += 4;
    if (i === 0 || /[\s/_.-]/.test(text[i - 1] ?? '')) score += 3;
    previous = i;
    qi += 1;
  }
  if (qi < query.length) return 0;
  return score - Math.max(0, text.length - query.length) * 0.02;
}

function clipLine(line: string, term: string): string {
  const clean = humanSnippetLine(line);
  if (!clean) return '';
  const at = clean.toLowerCase().indexOf(term);
  if (at < 0) return clean.slice(0, 180);
  const start = Math.max(0, at - 48);
  const end = Math.min(clean.length, at + term.length + 90);
  return `${start > 0 ? '…' : ''}${clean.slice(start, end)}${end < clean.length ? '…' : ''}`;
}

