import { describe, expect, it } from 'vitest';
import { compositionStarter, parseAppComposition, validateAppComposition } from './app-composition';
import {
  builtinStyles,
  contrastRatio,
  normalizeAppTheme,
  normalizeNodeStyle,
  normalizeVaultStyles,
  resolveAppStyle,
  resolvePageStyle,
  styleContract,
} from './app-styles';

describe('design tokens', () => {
  it('keeps built-in light and dark palettes above the contrast floors', () => {
    const styles = builtinStyles();
    expect(contrastRatio(styles.light.ink, styles.light.background)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(styles.dark.accentInk, styles.dark.accent)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(styles.light.focus, styles.light.surface)).toBeGreaterThanOrEqual(3);
    expect(styleContract().contrast).toEqual({ text: 4.5, focus: 3 });
  });

  it('rejects low-contrast, non-hex and unsafe page paths without changing an app', () => {
    const app = compositionStarter().app;
    const source = JSON.stringify(app);
    expect(() =>
      normalizeVaultStyles(
        JSON.stringify({
          ...builtinStyles(),
          light: { ...builtinStyles().light, ink: '#ffffff' },
        }),
      ),
    ).toThrow(/4\.5:1/);
    expect(() =>
      normalizeVaultStyles(JSON.stringify({ ...builtinStyles(), light: { ...builtinStyles().light, ink: 'red' } })),
    ).toThrow(/#RGB/);
    expect(() =>
      normalizeVaultStyles(
        JSON.stringify({ ...builtinStyles(), pages: { '../Secret.md': { colorScheme: 'dark' } } }),
      ),
    ).toThrow(/Markdown or native pages/);
    expect(JSON.stringify(app)).toBe(source);
  });

  it('leaves an accent-only app on the current light appearance', () => {
    const resolved = resolveAppStyle({ theme: { accent: 'blue' }, hostScheme: 'dark' });
    expect(resolved.legacy).toBe(true);
    expect(resolved.scheme).toBe('light');
    expect(resolved.vars['--app-accent']).toBe('#2456a8');
  });

  it('publishes an explicit dark theme and vault page override', () => {
    const vault = normalizeVaultStyles(
      JSON.stringify({
        ...builtinStyles(),
        pages: { 'Welcome.md': { colorScheme: 'dark', dark: { accent: '#8eb4f5' } } },
      }),
    );
    const theme = normalizeAppTheme({ colorScheme: 'dark', useVault: true, accent: 'teal' });
    const published = resolveAppStyle({ theme, vaultSource: vault, hostScheme: 'light' });
    expect(published.legacy).toBe(false);
    expect(published.scheme).toBe('dark');
    expect(published.vars['--app-bg']).toBe('#10181b');
    const page = resolvePageStyle(vault, 'Welcome.md', 'light');
    expect(page?.scheme).toBe('dark');
    expect(page?.vars['--page-accent']).toBe('#8eb4f5');
    expect(resolvePageStyle('', 'Welcome.md', 'dark')).toBeUndefined();
  });

  it('accepts paired component colors and rejects contrast or injection', () => {
    expect(normalizeNodeStyle({ ink: '#152c32', background: '#ffffff', accent: '#2456a8' })?.accent).toBe(
      '#2456a8',
    );
    expect(() => normalizeNodeStyle({ ink: '#ffffff' })).toThrow(/together/);
    expect(() => normalizeNodeStyle({ ink: '#ffffff', background: '#ffffff' })).toThrow(/4\.5:1/);
    expect(() => normalizeNodeStyle({ background: 'url(javascript:alert(1))' })).toThrow(/#RGB/);
    const starter = compositionStarter();
    const files = Object.fromEntries(starter.files.map((file) => [file.path, file.text]));
    const app = parseAppComposition(files['Mindspace.app.json']);
    app.screens[0].root.style = { ink: '#152c32', background: '#ffffff' };
    expect(validateAppComposition(JSON.stringify(app), files).screens[0].root.style?.ink).toBe('#152c32');
  });
});
