import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseWikiLinks, resolveLinkTarget } from './wikilinks';

const files = [
  'Days/Day 1.md',
  'Days/Day 2.md',
  'Places/Khajjiar.md',
  'Places/notes/Khajjiar.md',
  'Places/St John\'s Church Dalhousie.md',
  'Attachments/amritsar.jpg',
  'Attachments/canvas/amritsar.jpg',
  'Trip Board.canvas',
  '00 Trip Overview.md'
];

describe('resolveLinkTarget', () => {
  it('resolves a bare note name to the shortest path', () => {
    expect(resolveLinkTarget('Day 1', files)).toBe('Days/Day 1.md');
    expect(resolveLinkTarget('day 1', files)).toBe('Days/Day 1.md');
    expect(resolveLinkTarget('Khajjiar', files)).toBe('Places/Khajjiar.md');
  });

  it('keeps an explicit path even when a shorter basename exists', () => {
    expect(resolveLinkTarget('Places/notes/Khajjiar', files)).toBe('Places/notes/Khajjiar.md');
    expect(resolveLinkTarget('Attachments/canvas/amritsar.jpg', files)).toBe('Attachments/canvas/amritsar.jpg');
  });

  it('resolves images and canvas files by basename', () => {
    expect(resolveLinkTarget('amritsar.jpg', files)).toBe('Attachments/amritsar.jpg');
    expect(resolveLinkTarget('Trip Board.canvas', files)).toBe('Trip Board.canvas');
  });

  it('falls back to the shortest basename when a path is missing', () => {
    expect(resolveLinkTarget('Attachments/canvas/amritsar.jpg', ['Attachments/amritsar.jpg'])).toBe('Attachments/amritsar.jpg');
    expect(resolveLinkTarget('Days/notes/Day 1.md', ['Days/Day 1.md', 'Days/Day 2.md'])).toBe('Days/Day 1.md');
    expect(resolveLinkTarget('Attachments/canvas/missing.jpg', files)).toBeNull();
    expect(resolveLinkTarget('No such note', files)).toBeNull();
  });

  it('matches names that contain apostrophes', () => {
    expect(resolveLinkTarget("St John's Church Dalhousie", files)).toBe("Places/St John's Church Dalhousie.md");
  });
});

describe('parseWikiLinks', () => {
  it('reads aliases, headings, embeds, and image sizes', () => {
    const links = parseWikiLinks('See [[Day 1#Plan|Tomorrow]] and ![[amritsar.jpg|300]] plus [[Trip Board.canvas#Map|Board]].');
    expect(links.map((link) => ({ embed: link.embed, target: link.target, heading: link.heading, display: link.display, width: link.width }))).toEqual([
      { embed: false, target: 'Day 1', heading: 'Plan', display: 'Tomorrow', width: undefined },
      { embed: true, target: 'amritsar.jpg', heading: undefined, display: undefined, width: 300 },
      { embed: false, target: 'Trip Board.canvas', heading: 'Map', display: 'Board', width: undefined }
    ]);
  });

  it('ignores links inside fenced and inline code', () => {
    const markdown = '[[Real]]\n\n```\n[[Hidden]]\n```\n\nUse `[[Also hidden]]` here.';
    expect(parseWikiLinks(markdown).map((link) => link.target)).toEqual(['Real']);
  });

  it('parses the links in the sample overview', () => {
    const text = readFileSync(new URL('../../../../../../samples/demo-vault/00 Trip Overview.md', import.meta.url), 'utf8');
    const links = parseWikiLinks(text);
    expect(links.some((link) => link.target === 'Day 1')).toBe(true);
    expect(links.some((link) => link.target === 'Trip Board.canvas' && link.display === 'Trip Board')).toBe(true);
    expect(links.some((link) => link.embed && link.target === 'hero-banner-dhauladhar-alpenglow.jpg')).toBe(true);
  });
});
