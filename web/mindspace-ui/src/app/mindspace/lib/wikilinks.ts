import { wikiTableRows } from './wiki-tables';
import { basename, extname } from './paths';

export interface WikiLink {
  embed: boolean;
  /** Path or note name, without a heading or alias. Empty for same-file heading links. */
  target: string;
  heading?: string;
  block?: string;
  display?: string;
  width?: number;
  height?: number;
  index: number;
  length: number;
}

const CODE_PATTERN = /```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`/g;
const WIKI_PATTERN = /(!?)\[\[([^\[\]\n]+?)\]\]/g;
const NOTE_EXTENSIONS = ['.md', '.canvas', '.txt'];

export function codeRanges(markdown: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  for (const match of markdown.matchAll(CODE_PATTERN)) {
    const index = match.index ?? 0;
    ranges.push([index, index + match[0].length]);
  }
  return ranges;
}

export function parseWikiLinks(markdown: string): WikiLink[] {
  const ranges = codeRanges(markdown);
  const tables = wikiTableRows(markdown);
  const links: WikiLink[] = [];
  for (const match of markdown.matchAll(WIKI_PATTERN)) {
    const index = match.index ?? 0;
    if (ranges.some(([start, end]) => index >= start && index < end)) continue;
    const parsed = parseWikiInner(tables.some(([a,b]) => index >= a && index < b) ? (match[2] ?? '').replace(/\\\|/g, '|') : (match[2] ?? ''), Boolean(match[1]));
    if (!parsed) continue;
    links.push({ ...parsed, index, length: match[0].length });
  }
  return links;
}

export function parseWikiInner(inner: string, embed: boolean): Omit<WikiLink, 'index' | 'length'> | null {
  const pipe = indexOfUnescaped(inner, '|');
  let main = inner.trim();
  let display: string | undefined;
  if (pipe >= 0) {
    main = inner.slice(0, pipe).trim();
    display = inner.slice(pipe + 1).trim();
  }
  let width: number | undefined;
  let height: number | undefined;
  if (embed && display && /^\d+(?:x\d+)?$/.test(display)) {
    const [w, h] = display.split('x');
    width = Number(w);
    height = h ? Number(h) : undefined;
    display = undefined;
  }
  let target = main;
  let heading: string | undefined;
  let block: string | undefined;
  const hash = main.indexOf('#');
  if (hash >= 0) {
    target = main.slice(0, hash).trim();
    const rest = main.slice(hash + 1).trim();
    if (rest.startsWith('^')) {
      block = rest.slice(1);
    } else {
      const blockAt = rest.indexOf('#^');
      if (blockAt >= 0) {
        heading = rest.slice(0, blockAt);
        block = rest.slice(blockAt + 2);
      } else {
        heading = rest;
      }
    }
  }
  if (!target && !heading && !block) return null;
  return {
    embed,
    target,
    heading: heading || undefined,
    block: block || undefined,
    display: display || undefined,
    width,
    height
  };
}

/**
 * Resolve an Obsidian-style target against vault-relative paths.
 * A path (anything with `/`) is tried first as that exact path or suffix.
 * If nothing matches, the basename is resolved the same way as a bare name:
 * the shortest path wins, then the shorter string, then alphabetical order.
 * Matching is case-insensitive, with an exact-case basename preferred when
 * the lengths are equal.
 */
export function resolveLinkTarget(target: string, files: readonly string[]): string | null {
  const cleaned = target.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (!cleaned) return null;
  const wanted = cleaned.toLowerCase();
  const hasExt = /\.[a-z0-9]+$/i.test(cleaned);
  if (cleaned.includes('/')) {
    const suffix = files.filter((file) => isPathSuffix(file.toLowerCase(), wanted, hasExt));
    if (suffix.length) return pickShortest(suffix, cleaned);
    const base = basename(cleaned);
    if (!base || base === cleaned) return null;
    return resolveLinkTarget(base, files);
  }
  const candidates = files.filter((file) => pathMatches(file, wanted, hasExt));
  if (!candidates.length) return null;
  return pickShortest(candidates, cleaned);
}

export function isImageTarget(target: string): boolean {
  return /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(target.trim());
}

function pathMatches(file: string, wantedLower: string, hasExt: boolean): boolean {
  const lower = file.toLowerCase();
  if (hasExt) return lower === wantedLower || lower.endsWith(`/${wantedLower}`);
  if (lower === wantedLower || lower.endsWith(`/${wantedLower}`)) return true;
  return NOTE_EXTENSIONS.some((ext) => lower === wantedLower + ext || lower.endsWith(`/${wantedLower}${ext}`));
}

function isPathSuffix(fileLower: string, wantedLower: string, hasExt: boolean): boolean {
  if (fileLower === wantedLower || fileLower.endsWith(`/${wantedLower}`)) return true;
  if (hasExt) return false;
  return NOTE_EXTENSIONS.some((ext) => fileLower === wantedLower + ext || fileLower.endsWith(`/${wantedLower}${ext}`));
}

function pickShortest(paths: string[], target: string): string {
  const wantedBase = basename(target);
  return [...paths].sort((a, b) => {
    const depth = a.split('/').length - b.split('/').length;
    if (depth !== 0) return depth;
    const aCase = basename(a) === wantedBase || basename(a) === `${wantedBase}.md` ? 0 : 1;
    const bCase = basename(b) === wantedBase || basename(b) === `${wantedBase}.md` ? 0 : 1;
    if (aCase !== bCase) return aCase - bCase;
    if (a.length !== b.length) return a.length - b.length;
    return a.localeCompare(b);
  })[0]!;
}

function indexOfUnescaped(value: string, char: string): number {
  return value.indexOf(char);
}

export function extensionOfTarget(target: string): string {
  return extname(target);
}
