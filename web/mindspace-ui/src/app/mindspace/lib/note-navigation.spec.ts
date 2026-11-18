import { describe, it, expect } from 'vitest';
import { folderEntries, resolveVaultLink } from './note-navigation';
const ctx = {
  sourcePath: 'Projects/Week/Start.md',
  vaultName: 'Mindspace',
  origin: 'https://mindspace.example',
  files: [
    'Welcome.md',
    'Projects/Week/Target.md',
    'Projects/Target.md',
    'Target.md',
    'Projects/My Folder/Plan.md',
    'Assets/photo.jpg',
    'Boards/Trips.database.json',
  ],
};
describe('vault link navigation', () => {
  it.each([
    ['Target.md', 'Projects/Week/Target.md'],
    ['./Target.md', 'Projects/Week/Target.md'],
    ['../Target.md', 'Projects/Target.md'],
    ['../../Welcome.md', 'Welcome.md'],
    ['/Target.md', 'Target.md'],
    ['Target', 'Projects/Week/Target.md'],
    ['../My%20Folder/Plan.md', 'Projects/My Folder/Plan.md'],
    ['../../Assets/photo.jpg', 'Assets/photo.jpg'],
    ['/Boards/Trips.database.json', 'Boards/Trips.database.json'],
    ['/v/Mindspace/Projects/Target.md', 'Projects/Target.md'],
    ['https://mindspace.example/v/Mindspace/Welcome.md', 'Welcome.md'],
    ['/Projects/Week/', 'Projects/Week'],
  ])('%s resolves within the active vault', (href, path) =>
    expect(resolveVaultLink(href, ctx)?.path).toBe(path),
  );
  it('keeps heading and block references when decoding paths', () => {
    expect(resolveVaultLink('Target.md#My%20Heading', ctx)).toMatchObject({
      path: 'Projects/Week/Target.md',
      heading: 'My Heading',
    });
    expect(resolveVaultLink('./Target.md#%5Eblock-1', ctx)).toMatchObject({
      path: 'Projects/Week/Target.md',
      heading: '^block-1',
    });
    expect(resolveVaultLink('/v/Mindspace/Target.md?heading=My%20Heading', ctx)).toMatchObject({
      path: 'Target.md',
      heading: 'My Heading',
    });
  });
  it('does not redirect an explicit missing relative link to another folder', () =>
    expect(resolveVaultLink('./Welcome.md', ctx)).toEqual({
      target: 'Projects/Week/Welcome.md',
      heading: undefined,
    }));
  it.each([
    'https://example.com/Target.md',
    'mailto:a@example.com',
    'tel:123',
    '//example.com/Target.md',
    'https://mindspace.example/api/vault/file?path=Target.md',
    '/api/vault/file?path=Target.md',
    '/v/Other/Welcome.md',
    '#A%20heading',
    'https://mindspace.example/help',
  ])('leaves non-vault link %s alone', (href) => expect(resolveVaultLink(href, ctx)).toBeNull());
  it.each(['../../../Outside.md', 'javascript%3Aalert(1).md', '../%00.md'])(
    'rejects invalid destination %s',
    (href) => expect(resolveVaultLink(href, ctx)?.invalid).toBe(true),
  );
  it('handles encoded vault names and case insensitive files', () =>
    expect(
      resolveVaultLink('/v/My%20Vault/projects/target.md', { ...ctx, vaultName: 'My Vault' })?.path,
    ).toBe('Projects/Target.md'));
  it('builds a folder browser from implicit folders and excludes hidden entries', () =>
    expect(
      folderEntries([...ctx.files, '.obsidian/settings.json', 'Projects/.hidden/a.md'], 'Projects'),
    ).toEqual([
      { path: 'Projects/My Folder', name: 'My Folder', kind: 'folder' },
      { path: 'Projects/Week', name: 'Week', kind: 'folder' },
      { path: 'Projects/Target.md', name: 'Target.md', kind: 'file' },
    ]));
});

it('resolves the workspace root as a folder rather than leaving the app', () =>
  expect(resolveVaultLink('/', ctx)).toMatchObject({ path: '/' }));
