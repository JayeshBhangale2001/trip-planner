import { isTextPath, normalizePath } from './paths';

export interface LocalFile {
  path: string;
  bytes: Uint8Array;
}

export type ConflictMode = 'skip' | 'overwrite' | 'keep';

const ALWAYS_SKIP = new Set(['.git', 'node_modules', '__MACOSX', '.DS_Store']);
const HIDDEN = new Set(['.obsidian', '.trash']);

export function isIgnoredUpload(path: string, includeHidden: boolean): boolean {
  const parts = normalizePath(path).split('/');
  if (parts.some((part) => ALWAYS_SKIP.has(part))) return true;
  if (includeHidden) return false;
  return parts.some((part) => HIDDEN.has(part));
}

export function sharedTopFolder(paths: string[]): string {
  if (!paths.length) return '';
  const split = paths.map((path) => normalizePath(path).split('/').filter(Boolean));
  const first = split[0] ?? [];
  if (first.length < 2) return '';
  const root = first[0] ?? '';
  if (!root || !split.every((parts) => parts[0] === root && parts.length > 1)) return '';
  return `${root}/`;
}

export function vaultRelativePath(path: string, top: string): string {
  const normal = normalizePath(path);
  return normalizePath(top && normal.startsWith(top) ? normal.slice(top.length) : normal);
}

export function destinationPath(folder: string, relative: string): string {
  const folderPath = normalizePath(folder);
  const filePath = normalizePath(relative);
  return normalizePath(folderPath ? `${folderPath}/${filePath}` : filePath);
}

export function prepareUpload(files: LocalFile[], includeHidden: boolean): { kept: LocalFile[]; ignored: number } {
  const top = sharedTopFolder(files.map((file) => file.path));
  const kept: LocalFile[] = [];
  let ignored = 0;
  for (const file of files) {
    const relative = vaultRelativePath(file.path, top);
    if (!relative || isIgnoredUpload(relative, includeHidden) || isIgnoredUpload(file.path, includeHidden)) {
      ignored += 1;
      continue;
    }
    kept.push({ path: relative, bytes: file.bytes });
  }
  return { kept, ignored };
}

export function collisionCount(paths: string[], existing: ReadonlySet<string>): number {
  return paths.filter((path) => existing.has(path)).length;
}

export function batchesOf(files: LocalFile[], maxFiles: number, maxBytes: number): LocalFile[][] {
  const batches: LocalFile[][] = [];
  let current: LocalFile[] = [];
  let size = 0;
  for (const file of files) {
    const next = file.bytes.byteLength;
    if (current.length && (current.length >= maxFiles || size + next > maxBytes)) {
      batches.push(current);
      current = [];
      size = 0;
    }
    current.push(file);
    size += next;
  }
  if (current.length) batches.push(current);
  return batches;
}

export function filePayload(file: LocalFile): { path: string; text?: string; base64?: string } {
  if (isTextPath(file.path) || file.path.endsWith('.svg') || file.path.endsWith('.html') || file.path.endsWith('.md')) {
    return { path: file.path, text: new TextDecoder().decode(file.bytes) };
  }
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < file.bytes.length; i += chunk) {
    binary += String.fromCharCode(...file.bytes.subarray(i, i + chunk));
  }
  return { path: file.path, base64: btoa(binary) };
}
