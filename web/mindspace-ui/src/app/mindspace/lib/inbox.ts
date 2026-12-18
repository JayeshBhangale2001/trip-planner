import { isImageTarget, parseWikiLinks, resolveLinkTarget } from './wikilinks';
import { isMarkdownPath } from './paths';

/**
 * Inbox mentions (NOTION-UI decision 1): wikilinks and block references that
 * point at another page in the open vault. Computed client-side from the
 * vault text already loaded in the shell; no new MCP tool and no invented
 * actor log. Embeds, same-file links, unresolved targets and image targets
 * are not mentions.
 */
export interface InboxMention {
  id: string;
  sourcePath: string;
  targetPath: string;
  heading?: string;
  block?: string;
  display?: string;
}

export interface InboxNotice {
  id: string;
  text: string;
  at: string;
  kind: string;
}

export const MAX_INBOX_NOTICES = 20;
export const MAX_SEEN_IDS = 500;

export function findMentions(
  texts: ReadonlyMap<string, string>,
  files: readonly string[],
): InboxMention[] {
  const mentions: InboxMention[] = [];
  const seen = new Set<string>();
  for (const sourcePath of [...texts.keys()].sort()) {
    if (!isMarkdownPath(sourcePath)) continue;
    const text = texts.get(sourcePath) ?? '';
    if (!text.includes('[[')) continue;
    for (const link of parseWikiLinks(text)) {
      if (link.embed || !link.target.trim() || isImageTarget(link.target)) continue;
      const targetPath = resolveLinkTarget(link.target, files);
      if (!targetPath || targetPath === sourcePath) continue;
      const id = `mention:${sourcePath}->${targetPath}#${link.heading ?? ''}^${link.block ?? ''}`;
      if (seen.has(id)) continue;
      seen.add(id);
      mentions.push({
        id,
        sourcePath,
        targetPath,
        ...(link.heading ? { heading: link.heading } : {}),
        ...(link.block ? { block: link.block } : {}),
        ...(link.display ? { display: link.display } : {}),
      });
    }
  }
  return mentions;
}

export function unseen<T extends { id: string }>(items: readonly T[], seenIds: ReadonlySet<string>): T[] {
  return items.filter((item) => !seenIds.has(item.id));
}

export function parseSeenIds(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is string => typeof item === 'string').slice(-MAX_SEEN_IDS);
  } catch {
    return [];
  }
}

export function serializeSeenIds(ids: Iterable<string>): string {
  return JSON.stringify([...ids].slice(-MAX_SEEN_IDS));
}

export function parseInboxNotices(raw: string | null): InboxNotice[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value
      .filter((item): item is InboxNotice =>
        typeof item === 'object' && item !== null &&
        typeof (item as InboxNotice).id === 'string' &&
        typeof (item as InboxNotice).text === 'string' &&
        typeof (item as InboxNotice).at === 'string')
      .map((item) => ({ id: item.id, text: item.text, at: item.at, kind: typeof item.kind === 'string' ? item.kind : 'notice' }))
      .slice(0, MAX_INBOX_NOTICES);
  } catch {
    return [];
  }
}

export function serializeInboxNotices(notices: readonly InboxNotice[]): string {
  return JSON.stringify(notices.slice(0, MAX_INBOX_NOTICES));
}
