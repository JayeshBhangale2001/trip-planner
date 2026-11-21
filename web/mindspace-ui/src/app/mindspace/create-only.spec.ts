import { ServerDriver } from './server-driver';
import type { VaultApi } from './vault-api';
import { describe, it, expect } from 'vitest';
import { MemoryDriver } from './drivers';
describe('local create-only promotion writes', () => {
  it('never replaces an existing file and preserves the original bytes', async () => {
    const bytes = new TextEncoder().encode('Original'),
      files = new Map([['Original.md', bytes]]),
      driver = new MemoryDriver('Local', files, true);
    await expect(driver.create('Original.md', new Uint8Array([1]))).rejects.toThrow(
      /already exists/,
    );
    expect(files.get('Original.md')).toBe(bytes);
    await driver.create('Copy.mindpage.json', new TextEncoder().encode('{}'));
    expect(files.size).toBe(2);
  });
  it('two concurrent attempts cannot create the same destination twice', async () => {
    const files = new Map<string, Uint8Array>(),
      driver = new MemoryDriver('Local', files, true),
      results = await Promise.allSettled([
        driver.create('Copy.mindpage.json', new Uint8Array([1])),
        driver.create('Copy.mindpage.json', new Uint8Array([2])),
      ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(files.get('Copy.mindpage.json')).toEqual(new Uint8Array([1]));
  });
  it('read-only imports reject creation', async () => {
    const driver = new MemoryDriver('Zip', new Map(), false);
    await expect(driver.create('Copy.mindpage.json', new Uint8Array([1]))).rejects.toThrow();
  });
});

describe('registered server copies', () => {
  it('stay listed after file-only acceptance without recreating the vault', async () => {
    const driver = new ServerDriver({} as VaultApi, 'Vault', {
      id: 'vault',
      name: 'Vault',
      revision: 1,
      files: [],
    });
    driver.accept('Copy.mindpage.json', 2, '{}');
    expect(await driver.list()).toContainEqual({
      path: 'Copy.mindpage.json',
      kind: 'file',
      size: 2,
    });
    expect(new TextDecoder().decode(await driver.read('Copy.mindpage.json'))).toBe('{}');
    expect(driver.revision('Copy.mindpage.json')).toBe(2);
  });
});
