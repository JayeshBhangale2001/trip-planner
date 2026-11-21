// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
const mocks = vi.hoisted(() => ({ native: vi.fn(), exportFile: vi.fn() }));
vi.mock('./platform', () => ({ isNativeApp: mocks.native }));
vi.mock('@capacitor/core', () => ({ registerPlugin: () => ({ exportFile: mocks.exportFile }) }));
import { exportFile, MAX_NATIVE_EXPORT_BYTES } from './file-export';
beforeEach(() => {
  mocks.native.mockReturnValue(true);
  mocks.exportFile.mockReset().mockResolvedValue(undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
describe('cross-platform file exports', () => {
  it('hands exact binary ZIP bytes and MIME type to the native bridge', async () => {
    await exportFile(
      new Blob([new Uint8Array([0, 255, 128, 1])], { type: 'application/zip' }),
      'Trip.zip',
    );
    expect(mocks.exportFile).toHaveBeenCalledWith({
      name: 'Trip.zip',
      mimeType: 'application/zip',
      base64: 'AP+AAQ==',
    });
  });
  it('preserves Unicode recovery text and strips MIME parameters', async () => {
    const text = 'भारत 🌏\r\nOriginal';
    await exportFile(new Blob([text], { type: 'text/markdown;charset=utf-8' }), 'Original.md');
    const args = mocks.exportFile.mock.calls[0]![0];
    expect(args.mimeType).toBe('text/markdown');
    expect(
      new TextDecoder().decode(Uint8Array.from(atob(args.base64), (c) => c.charCodeAt(0))),
    ).toBe(text);
  });
  it('supports empty exports and reports native failures to the caller', async () => {
    await exportFile(new Blob([], { type: 'application/json' }), 'Empty.json');
    expect(mocks.exportFile.mock.calls[0]![0].base64).toBe('');
    mocks.exportFile.mockRejectedValueOnce(Error('No export activity'));
    await expect(exportFile(new Blob(['{}']), 'Page.json')).rejects.toThrow('No export activity');
  });
  it('rejects oversized native hand-offs before encoding or calling Android', async () => {
    await expect(
      exportFile(new Blob([new Uint8Array(MAX_NATIVE_EXPORT_BYTES + 1)]), 'Large.zip'),
    ).rejects.toThrow('16 MB');
    expect(mocks.exportFile).not.toHaveBeenCalled();
  });
  it('keeps normal browser downloads and revokes their object URLs after hand-off', async () => {
    mocks.native.mockReturnValue(false);
    vi.useFakeTimers();
    const create = vi.fn().mockReturnValue('blob:download'),
      revoke = vi.fn();
    vi.stubGlobal('URL', { createObjectURL: create, revokeObjectURL: revoke });
    let filename = '';
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
      filename = this.download;
    });
    const blob = new Blob(['csv'], { type: 'text/csv' });
    await exportFile(blob, 'Table.csv');
    expect(filename).toBe('Table.csv');
    expect(create).toHaveBeenCalledWith(blob);
    expect(mocks.exportFile).not.toHaveBeenCalled();
    expect(revoke).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(revoke).toHaveBeenCalledWith('blob:download');
  });
});
