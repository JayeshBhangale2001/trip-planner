export const APP_FILE_MAX_BYTES = 4_000_000;
export interface AppFileInfo {
  path: string;
  size: number;
  contentType?: string | null;
  revision?: number;
}
export interface FileRule {
  folder?: string;
  extensions?: string[];
  maxBytes?: number;
  maxItems?: number;
}
export function appFilePath(path: unknown): path is string {
  return (
    typeof path === 'string' &&
    path.length > 0 &&
    path.length <= 500 &&
    !/^[\\/]|^[a-z][a-z0-9+.-]*:|[\\\x00-\x1f]/i.test(path) &&
    path
      .split('/')
      .every(
        (part) =>
          part.length > 0 &&
          part.trim() === part &&
          part !== '.' &&
          part !== '..' &&
          !['.trash', '.obsidian', '.git'].includes(part),
      )
  );
}
export function fileRule(rule: FileRule): boolean {
  return (
    appFilePath(rule.folder) &&
    rule.folder.length <= 300 &&
    (rule.extensions === undefined ||
      (Array.isArray(rule.extensions) &&
        rule.extensions.length > 0 &&
        rule.extensions.length <= 20 &&
        new Set(rule.extensions).size === rule.extensions.length &&
        rule.extensions.every((e) => typeof e === 'string' && /^\.[a-z0-9]{1,12}$/.test(e)))) &&
    (rule.maxBytes === undefined ||
      (Number.isInteger(rule.maxBytes) &&
        rule.maxBytes >= 1 &&
        rule.maxBytes <= APP_FILE_MAX_BYTES))
  );
}
export function fileAllowed(rule: FileRule, file: AppFileInfo): boolean {
  return (
    fileRule(rule) &&
    appFilePath(file.path) &&
    file.path.startsWith(rule.folder! + '/') &&
    Number.isInteger(file.size) &&
    file.size >= 0 &&
    file.size <= (rule.maxBytes ?? APP_FILE_MAX_BYTES) &&
    (!rule.extensions || rule.extensions.some((ext) => file.path.toLowerCase().endsWith(ext)))
  );
}
export function appFileName(path: string) {
  return (path.split('/').at(-1) ?? path).replace(/^[a-f0-9]{64}-/, '');
}
