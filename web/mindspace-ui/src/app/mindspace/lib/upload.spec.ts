import { describe, expect, it } from 'vitest';
import { collisionCount, destinationPath, isIgnoredUpload, prepareUpload, sharedTopFolder } from './upload';

const enc = (text: string) => new TextEncoder().encode(text);

describe('upload planning', () => {
  it('ignores .obsidian and .trash unless asked to include them', () => {
    expect(isIgnoredUpload('Notes/.obsidian/app.json', false)).toBe(true);
    expect(isIgnoredUpload('.trash/old.md', false)).toBe(true);
    expect(isIgnoredUpload('Notes/.obsidian/app.json', true)).toBe(false);
    expect(isIgnoredUpload('Notes/.git/config', true)).toBe(true);
    expect(isIgnoredUpload('Notes/Welcome.md', false)).toBe(false);
  });

  it('drops the shared top folder and counts collisions under the destination', () => {
    const prepared = prepareUpload(
      [
        { path: 'Notebook/Welcome.md', bytes: enc('hi') },
        { path: 'Notebook/.obsidian/core.json', bytes: enc('{}') },
        { path: 'Notebook/Maps/Board.canvas', bytes: enc('{}') }
      ],
      false
    );
    expect(prepared.ignored).toBe(1);
    expect(prepared.kept.map((file) => file.path)).toEqual(['Welcome.md', 'Maps/Board.canvas']);
    expect(sharedTopFolder(['Notebook/Welcome.md', 'Notebook/Maps/Board.canvas'])).toBe('Notebook/');
    const destinations = prepared.kept.map((file) => destinationPath('Imported', file.path));
    expect(destinations).toEqual(['Imported/Welcome.md', 'Imported/Maps/Board.canvas']);
    expect(collisionCount(destinations, new Set(['Imported/Welcome.md']))).toBe(1);
  });
});
