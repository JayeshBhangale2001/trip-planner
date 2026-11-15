import { stem } from './paths';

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

export function searchDocuments(docs: Array<{ path: string; text: string }>, query: string, limit = 40): SearchHit[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const hits: SearchHit[] = [];
  for (const doc of docs) {
    const lines = doc.text.split(/\r?\n/);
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
    const name = stem(doc.path).toLowerCase();
    if (terms.every((term) => name.includes(term))) score += 10;
    hits.push({ path: doc.path, line, snippet: snippet || stem(doc.path), score });
  }
  hits.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
  return hits.slice(0, limit);
}

export function fuzzyMatch(query: string, files: readonly string[], limit = 30): FuzzyHit[] {
  const q = query.trim().toLowerCase();
  const hits: FuzzyHit[] = [];
  for (const path of files) {
    const label = stem(path);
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
  const clean = line.replace(/\s+/g, ' ').trim();
  const at = clean.toLowerCase().indexOf(term);
  if (at < 0) return clean.slice(0, 180);
  const start = Math.max(0, at - 48);
  const end = Math.min(clean.length, at + term.length + 90);
  return `${start > 0 ? '…' : ''}${clean.slice(start, end)}${end < clean.length ? '…' : ''}`;
}
