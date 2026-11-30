import { describe, expect, it } from 'vitest';
import { addVaultApp, resolveActiveApp, switchVaultApp } from './app-registry';
describe('multiple apps', () => {
  it('keeps a vault with no registry on the original app', () => {
    expect(resolveActiveApp('', true).path).toBe('Mindspace.app.json');
  });
  it('adds and switches an app without copying the original document', () => {
    const [created, registry] = addVaultApp('', 'trips', 'Trips');
    expect(created.path).toBe('Apps/trips.app.json');
    expect(created.text).toContain('Trips');
    expect(created.text).not.toContain('Mindspace.app.json');
    const switched = JSON.parse(switchVaultApp(registry.text, 'trips', false));
    expect(switched.active).toBe('trips');
    expect(switched.apps).toHaveLength(2);
    expect(() => switchVaultApp(registry.text, 'missing', true)).toThrow(/Choose an app/);
    const limited = JSON.parse(registry.text);
    const trips = limited.apps.find((app: { id: string; access: string }) => app.id === 'trips');
    trips.access = 'write';
    expect(() => switchVaultApp(JSON.stringify(limited), 'trips', false)).toThrow(/edit the vault/);
  });
});
