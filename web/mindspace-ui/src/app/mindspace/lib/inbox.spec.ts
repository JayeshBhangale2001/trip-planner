import { describe, expect, it } from 'vitest';
import {
  findMentions,
  parseInboxNotices,
  parseSeenIds,
  serializeInboxNotices,
  serializeSeenIds,
  unseen,
} from './inbox';

const files = ['Welcome.md', 'Trip.md', 'Places/Khajjiar.md', 'Attachments/amritsar.jpg'];

describe('findMentions', () => {
  it('collects cross-page wikilinks and block/heading references once', () => {
    const texts = new Map([
      ['Welcome.md', 'See [[Trip]] and [[Trip]] again, plus [[Places/Khajjiar#Plan|Khajjiar]] and [[Trip#^block-1]].'],
      ['Trip.md', 'Back to [[Welcome]].'],
    ]);
    const mentions = findMentions(texts, files);
    expect(mentions.map((m) => [m.sourcePath, m.targetPath])).toEqual([
      ['Trip.md', 'Welcome.md'],
      ['Welcome.md', 'Trip.md'],
      ['Welcome.md', 'Places/Khajjiar.md'],
      ['Welcome.md', 'Trip.md'],
    ]);
    expect(mentions[2]).toMatchObject({ heading: 'Plan', display: 'Khajjiar' });
    expect(mentions[3]).toMatchObject({ block: 'block-1' });
    expect(new Set(mentions.map((m) => m.id)).size).toBe(mentions.length);
  });

  it('skips embeds, same-file links, unresolved targets and images', () => {
    const texts = new Map([
      ['Welcome.md', '![[Trip]] [[#Local]] [[Missing note]] [[Attachments/amritsar.jpg]] `[[Trip]]`'],
    ]);
    expect(findMentions(texts, files)).toEqual([]);
  });

  it('ignores non-markdown sources', () => {
    const texts = new Map([['data.json', '[[Trip]]']]);
    expect(findMentions(texts, files)).toEqual([]);
  });
});

describe('inbox persistence helpers', () => {
  it('filters unseen items against the seen set', () => {
    const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    expect(unseen(items, new Set(['b']))).toEqual([{ id: 'a' }, { id: 'c' }]);
  });

  it('round-trips seen ids and notices and rejects malformed storage', () => {
    expect(parseSeenIds(serializeSeenIds(new Set(['x', 'y'])))).toEqual(['x', 'y']);
    expect(parseSeenIds('not json')).toEqual([]);
    expect(parseSeenIds('{"a":1}')).toEqual([]);
    const notices = [{ id: 'n1', text: 'Installed', at: '2026-12-18T00:00:00.000Z', kind: 'install' }];
    expect(parseInboxNotices(serializeInboxNotices(notices))).toEqual(notices);
    expect(parseInboxNotices('[{"id":1}]')).toEqual([]);
    expect(parseInboxNotices(null)).toEqual([]);
  });
});
