import { describe, expect, it } from 'vitest';
import { compositionStarter } from './app-composition';
import { parsePreviewSnapshot, previewPublication, previewSnapshot } from './app-preview';

describe('publication previews', () => {
  it('describes desktop and phone frames without copying or sharing the app', () => {
    const starter = compositionStarter();
    const source = starter.files[1].text;
    const preview = previewPublication({
      target: 'app',
      source,
      files: { 'App/Records.database.json': starter.files[0].text },
      hostScheme: 'light',
    });
    expect(preview.shared).toBe(false);
    expect(preview.readOnly).toBe(true);
    expect(preview.frames.map((frame) => frame.id)).toEqual(['desktop', 'phone']);
    expect(preview.frames[1]).toMatchObject({ width: 360, height: 800 });
    expect(preview.dependencies).toContain('App/Records.database.json');
    expect(starter.files[1].text).toBe(source);
    expect(() =>
      previewSnapshot({
        id: 'app-preview1',
        now: '2026-11-30T03:00:00Z',
        target: 'app',
        source,
        files: { 'App/Records.database.json': starter.files[0].text },
        hostScheme: 'light',
      }),
    ).toThrow(/explicit intent/);
  });

  it('shares only a frozen snapshot and rejects credentials', () => {
    const starter = compositionStarter();
    const text = previewSnapshot({
      id: 'app-preview1',
      now: '2026-11-30T03:00:00.000Z',
      share: true,
      target: 'app',
      source: starter.files[1].text,
      files: { 'App/Records.database.json': starter.files[0].text },
      hostScheme: 'dark',
    });
    const snapshot = parsePreviewSnapshot(text);
    expect(snapshot.sources['Mindspace.app.json']).toContain('Personal hub');
    expect(text).not.toContain('accessToken');
    expect(() =>
      previewSnapshot({
        id: 'app-preview1',
        now: '2026-11-30T03:00:00Z',
        share: true,
        target: 'page',
        path: 'Welcome.md',
        source: '{"accessToken":"secret"}',
        hostScheme: 'light',
      }),
    ).toThrow(/credentials/);
  });
});
