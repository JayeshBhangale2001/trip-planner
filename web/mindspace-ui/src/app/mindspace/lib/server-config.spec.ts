import { describe, expect, it } from 'vitest';
import { apiBaseFor, currentApiBase, normalizeServerUrl, resolveApiUrl, setApiBase, DEFAULT_SERVER_URL } from './server-config';

describe('server url', () => {
  it('keeps an https origin and drops a trailing slash', () => {
    expect(normalizeServerUrl(' https://mindspace-vault.onrender.com/ ')).toBe('https://mindspace-vault.onrender.com');
  });

  it('rejects anything that is not an http(s) address', () => {
    expect(normalizeServerUrl('javascript:alert(1)')).toBe('');
    expect(normalizeServerUrl('file:///tmp/vault')).toBe('');
    expect(normalizeServerUrl('not a url')).toBe('');
  });

  it('uses a relative API on the web until a different server is saved', () => {
    expect(apiBaseFor({ native: false, storedUrl: '', pageOrigin: 'http://localhost:8080' })).toBe('');
    expect(apiBaseFor({
      native: false,
      storedUrl: 'https://mindspace-vault.onrender.com',
      pageOrigin: 'https://mindspace-vault.onrender.com'
    })).toBe('');
  });

  it('uses an absolute base from the installed app and from a browser pointed at another host', () => {
    expect(apiBaseFor({ native: true, storedUrl: '', pageOrigin: 'https://localhost' })).toBe(DEFAULT_SERVER_URL);
    expect(apiBaseFor({
      native: false,
      storedUrl: DEFAULT_SERVER_URL,
      pageOrigin: 'http://127.0.0.1:4321'
    })).toBe(DEFAULT_SERVER_URL);
  });

  it('prefixes only API paths', () => {
    setApiBase(DEFAULT_SERVER_URL);
    expect(resolveApiUrl('/api/vaults')).toBe(`${DEFAULT_SERVER_URL}/api/vaults`);
    expect(resolveApiUrl('/welcome-vault/Welcome.md')).toBe('/welcome-vault/Welcome.md');
    setApiBase('');
    expect(currentApiBase()).toBe('');
    expect(resolveApiUrl('/api/vaults')).toBe('/api/vaults');
  });
});
