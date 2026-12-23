import { safeVaultPath } from './database';

export const STYLE_PATH = 'Mindspace.styles.json';
export const STYLE_KEYS = [
  'ink',
  'muted',
  'background',
  'surface',
  'line',
  'accent',
  'accentInk',
  'focus',
] as const;
export type StyleKey = (typeof STYLE_KEYS)[number];
export type Palette = Record<StyleKey, string>;
export type Scheme = 'light' | 'dark';
export type FontScale = 'small' | 'body' | 'large';
export interface PageStyle {
  colorScheme?: 'inherit' | Scheme;
  light?: Partial<Palette>;
  dark?: Partial<Palette>;
}
export interface VaultStyles {
  version: 1;
  kind: 'mindspace-styles';
  colorScheme: 'system' | Scheme;
  radius: number;
  space: number;
  fontScale: FontScale;
  light: Palette;
  dark: Palette;
  pages?: Record<string, PageStyle>;
}
export interface AppTheme {
  accent?: 'teal' | 'blue' | 'purple';
  colorScheme?: 'inherit' | Scheme;
  useVault?: boolean;
  shell?: 'mobile-cards';
  brandIcon?: string;
  light?: Partial<Palette>;
  dark?: Partial<Palette>;
}
export interface NodeStyle {
  ink?: string;
  background?: string;
  accent?: string;
}
export const BUILTIN_LIGHT: Palette = {
  ink: '#152c32',
  muted: '#586b70',
  background: '#f4f6f8',
  surface: '#ffffff',
  line: '#dbe4e5',
  accent: '#086d60',
  accentInk: '#ffffff',
  focus: '#92400e',
};
export const BUILTIN_DARK: Palette = {
  ink: '#e7f1f2',
  muted: '#b7c6c8',
  background: '#10181b',
  surface: '#1b262a',
  line: '#314247',
  accent: '#3dbaa6',
  accentInk: '#06221d',
  focus: '#e6a640',
};
const ACCENTS: Record<'teal' | 'blue' | 'purple', { light: Partial<Palette>; dark: Partial<Palette> }> = {
  teal: {
    light: { accent: '#086d60', accentInk: '#ffffff' },
    dark: { accent: '#3dbaa6', accentInk: '#06221d' },
  },
  blue: {
    light: { accent: '#2456a8', accentInk: '#ffffff' },
    dark: { accent: '#8eb4f5', accentInk: '#0c1c33' },
  },
  purple: {
    light: { accent: '#7844a6', accentInk: '#ffffff' },
    dark: { accent: '#d2b3ef', accentInk: '#241433' },
  },
};
const SCALES: Record<FontScale, number> = { small: 0.875, body: 1, large: 1.125 };
const object = (v: unknown): boolean => !!v && typeof v === 'object' && !Array.isArray(v);
const fields = (v: unknown): any => v;

export function contrastRatio(a: string, b: string): number {
  const channel = (hex: string, i: number) => {
    const n = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
  };
  const luminance = (hex: string) =>
    0.2126 * channel(hex, 0) + 0.7152 * channel(hex, 1) + 0.0722 * channel(hex, 2);
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

export function normalizeHex(value: unknown, label = 'Color'): string {
  if (typeof value !== 'string' || !/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(value))
    throw Error(`${label} must be a #RGB or #RRGGBB color.`);
  const hex = value.slice(1);
  const full = hex.length === 3 ? hex.replace(/./g, (c) => c + c) : hex;
  return '#' + full.toLowerCase();
}

export function assertPalette(palette: Palette, label: string): void {
  const pairs: [StyleKey, StyleKey, number, string][] = [
    ['ink', 'background', 4.5, 'text on page background'],
    ['ink', 'surface', 4.5, 'text on surface'],
    ['muted', 'background', 4.5, 'secondary text on page background'],
    ['muted', 'surface', 4.5, 'secondary text on surface'],
    ['accentInk', 'accent', 4.5, 'text on accent'],
    ['focus', 'background', 3, 'focus ring on page background'],
    ['focus', 'surface', 3, 'focus ring on surface'],
  ];
  for (const [fg, bg, min, name] of pairs) {
    const ratio = contrastRatio(palette[fg], palette[bg]);
    if (ratio + 1e-6 < min)
      throw Error(
        `${label} ${name} is ${ratio.toFixed(2)}:1. Use at least ${min}:1 so text and controls stay readable.`,
      );
  }
}

function palette(value: unknown, label: string, partial = false): Partial<Palette> {
  if (!object(value)) throw Error(`${label} colors must be an object.`);
  const input = fields(value);
  const extra = Object.keys(input).filter((k) => !STYLE_KEYS.includes(k as StyleKey));
  if (extra.length) throw Error(`${label} uses an unsupported color token.`);
  const out: Partial<Palette> = {};
  for (const key of STYLE_KEYS) {
    if (input[key] === undefined) {
      if (!partial) throw Error(`${label} is missing ${key}.`);
      continue;
    }
    out[key] = normalizeHex(input[key], `${label} ${key}`);
  }
  return out;
}

function fullPalette(input: unknown, label: string): Palette {
  return palette(input, label) as Palette;
}

function pagePath(path: string): boolean {
  return (
    safeVaultPath(path) &&
    path.length <= 240 &&
    !path.includes('\\') &&
    /\.(?:md|mindpage\.json)$/i.test(path)
  );
}

export function builtinStyles(): VaultStyles {
  return {
    version: 1,
    kind: 'mindspace-styles',
    colorScheme: 'system',
    radius: 12,
    space: 8,
    fontScale: 'body',
    light: { ...BUILTIN_LIGHT },
    dark: { ...BUILTIN_DARK },
  };
}

interface Raw {
  version?: unknown;
  kind?: unknown;
  colorScheme?: unknown;
  radius?: unknown;
  space?: unknown;
  fontScale?: unknown;
  light?: unknown;
  dark?: unknown;
  pages?: unknown;
  accent?: unknown;
  useVault?: unknown;
  ink?: unknown;
  background?: unknown;
}
export function parseVaultStyles(source: string): VaultStyles {
  if (source.length > 100000) throw Error('Style document exceeds 100,000 characters.');
  let raw: Raw;
  try {
    raw = JSON.parse(source) as Raw;
  } catch {
    throw Error('Style document is not valid JSON.');
  }
  if (!object(raw) || raw.version !== 1 || raw.kind !== 'mindspace-styles')
    throw Error('Use a version-1 mindspace-styles document.');
  const allowed = new Set([
    'version',
    'kind',
    'colorScheme',
    'radius',
    'space',
    'fontScale',
    'light',
    'dark',
    'pages',
  ]);
  if (Object.keys(raw).some((k) => !allowed.has(k))) throw Error('Unsupported style setting.');
  if (!['system', 'light', 'dark'].includes(String(raw.colorScheme)))
    throw Error('Choose system, light, or dark.');
  if (!Number.isInteger(raw.radius) || Number(raw.radius) < 0 || Number(raw.radius) > 24)
    throw Error('Radius must be a whole number from 0 to 24.');
  if (!Number.isInteger(raw.space) || Number(raw.space) < 4 || Number(raw.space) > 24)
    throw Error('Space must be a whole number from 4 to 24.');
  if (!['small', 'body', 'large'].includes(String(raw.fontScale)))
    throw Error('Choose a small, body, or large font scale.');
  const light = fullPalette(raw.light, 'Light');
  const dark = fullPalette(raw.dark, 'Dark');
  assertPalette(light, 'Light');
  assertPalette(dark, 'Dark');
  const styles: VaultStyles = {
    version: 1,
    kind: 'mindspace-styles',
    colorScheme: raw.colorScheme as VaultStyles['colorScheme'],
    radius: Number(raw.radius),
    space: Number(raw.space),
    fontScale: raw.fontScale as FontScale,
    light,
    dark,
  };
  if (raw.pages !== undefined) {
    if (!object(raw.pages)) throw Error('A vault can store at most 40 page style overrides.');
    const pages = fields(raw.pages);
    if (Object.keys(pages).length > 40) throw Error('A vault can store at most 40 page style overrides.');
    styles.pages = {};
    for (const [path, value] of Object.entries(pages)) {
      if (!pagePath(path)) throw Error('Page styles apply only to Markdown or native pages in this vault.');
      styles.pages[path] = pageStyle(value, styles, path);
    }
  }
  return styles;
}

function pageStyle(value: unknown, base: VaultStyles, path: string): PageStyle {
  if (!object(value)) throw Error(`Page style for ${path} must be an object.`);
  const page = fields(value);
  const allowed = new Set(['colorScheme', 'light', 'dark']);
  if (Object.keys(page).some((k) => !allowed.has(k))) throw Error('Unsupported page style setting.');
  const style: PageStyle = {};
  if (page.colorScheme !== undefined) {
    if (!['inherit', 'light', 'dark'].includes(String(page.colorScheme)))
      throw Error('A page uses inherit, light, or dark.');
    style.colorScheme = page.colorScheme as PageStyle['colorScheme'];
  }
  for (const scheme of ['light', 'dark'] as const) {
    if (page[scheme] === undefined) continue;
    const part = palette(page[scheme], `${path} ${scheme}`, true) as Partial<Palette>;
    style[scheme] = part;
    assertPalette({ ...base[scheme], ...part }, `${path} ${scheme}`);
  }
  return style;
}

export function serializeVaultStyles(styles: VaultStyles): string {
  return JSON.stringify(parseVaultStyles(JSON.stringify(styles)), null, 2);
}

export function normalizeVaultStyles(source: string): string {
  return JSON.stringify(parseVaultStyles(source), null, 2);
}

export function normalizeAppTheme(theme: unknown): AppTheme | undefined {
  if (theme === undefined) return undefined;
  if (!object(theme)) throw Error('Choose a supported accent token.');
  const raw = fields(theme);
  const allowed = new Set(['accent', 'colorScheme', 'useVault', 'shell', 'brandIcon', 'light', 'dark']);
  if (Object.keys(raw).some((k) => !allowed.has(k))) throw Error('Unsupported app style setting.');
  const next: AppTheme = {};
  if (raw.accent !== undefined) {
    if (!['teal', 'blue', 'purple'].includes(String(raw.accent)))
      throw Error('Choose a supported accent token.');
    next.accent = raw.accent as AppTheme['accent'];
  }
  if (raw.colorScheme !== undefined) {
    if (!['inherit', 'light', 'dark'].includes(String(raw.colorScheme)))
      throw Error('An app uses inherit, light, or dark.');
    next.colorScheme = raw.colorScheme as AppTheme['colorScheme'];
  }
  if (raw.useVault !== undefined) {
    if (typeof raw.useVault !== 'boolean') throw Error('Vault style use must be yes or no.');
    next.useVault = raw.useVault;
  }
  if (raw.shell !== undefined) {
    if (raw.shell !== 'mobile-cards') throw Error('Choose a supported app shell.');
    next.shell = raw.shell;
  }
  if (raw.brandIcon !== undefined) {
    if (typeof raw.brandIcon !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(raw.brandIcon))
      throw Error('Choose a supported brand icon.');
    next.brandIcon = raw.brandIcon;
  }
  for (const scheme of ['light', 'dark'] as const) {
    if (raw[scheme] === undefined) continue;
    next[scheme] = palette(raw[scheme], `App ${scheme}`, true) as Partial<Palette>;
  }
  const styled = next.colorScheme || next.useVault || next.light || next.dark;
  if (styled) {
    for (const scheme of ['light', 'dark'] as const)
      assertPalette(mergePalette(scheme, undefined, next), `App ${scheme}`);
  }
  if (!Object.keys(next).length) return undefined;
  return next;
}

export function normalizeNodeStyle(style: unknown): NodeStyle | undefined {
  if (style === undefined) return undefined;
  if (!object(style)) throw Error('Component colors must be an object.');
  const raw = fields(style);
  const allowed = new Set(['ink', 'background', 'accent']);
  if (Object.keys(raw).some((k) => !allowed.has(k))) throw Error('Unsupported component color.');
  const next: NodeStyle = {};
  for (const key of ['ink', 'background', 'accent'] as const)
    if (raw[key] !== undefined) next[key] = normalizeHex(raw[key], `Component ${key}`);
  if (!Object.keys(next).length) return undefined;
  if ((next.ink === undefined) !== (next.background === undefined))
    throw Error('Set component text and background together so their contrast can be checked.');
  if (next.ink && next.background && contrastRatio(next.ink, next.background) + 1e-6 < 4.5)
    throw Error('Component text on its background is below 4.5:1.');
  if (next.accent && !accentInk(next.accent))
    throw Error('Component accent does not have a readable text color at 4.5:1.');
  return next;
}

function accentInk(accent: string): string | undefined {
  for (const ink of ['#ffffff', '#06221d']) if (contrastRatio(ink, accent) + 1e-6 >= 4.5) return ink;
  return undefined;
}

function mergePalette(scheme: Scheme, vault: VaultStyles | undefined, theme?: AppTheme): Palette {
  const accent = theme?.accent ? ACCENTS[theme.accent][scheme] : {};
  const fromVault = theme?.useVault && vault ? vault[scheme] : {};
  return { ...(scheme === 'dark' ? BUILTIN_DARK : BUILTIN_LIGHT), ...accent, ...fromVault, ...theme?.[scheme] };
}

export interface ResolvedStyle {
  legacy: boolean;
  scheme: Scheme;
  accent: 'teal' | 'blue' | 'purple';
  vars: Record<string, string>;
}

function hostScheme(host: Scheme, choice: 'system' | 'inherit' | Scheme | undefined): Scheme {
  return !choice || choice === 'system' || choice === 'inherit' ? host : choice;
}

function vars(palette: Palette, radius: number, space: number, scale: FontScale, scheme: Scheme) {
  return {
    '--app-ink': palette.ink,
    '--app-muted': palette.muted,
    '--app-bg': palette.background,
    '--app-surface': palette.surface,
    '--app-line': palette.line,
    '--app-accent': palette.accent,
    '--app-accent-ink': palette.accentInk,
    '--app-focus': palette.focus,
    '--app-radius': radius + 'px',
    '--app-space': space + 'px',
    '--app-font-scale': String(SCALES[scale]),
    '--app-scheme': scheme,
    '--page-ink': palette.ink,
    '--page-muted': palette.muted,
    '--page-bg': palette.background,
    '--page-surface': palette.surface,
    '--page-line': palette.line,
    '--page-accent': palette.accent,
    '--page-accent-ink': palette.accentInk,
    '--page-focus': palette.focus,
    '--page-radius': radius + 'px',
    '--page-font-scale': String(SCALES[scale]),
  };
}

export function resolveAppStyle(options: {
  theme?: AppTheme;
  vaultSource?: string;
  hostScheme: Scheme;
}): ResolvedStyle {
  const theme = options.theme;
  const legacy = !theme?.colorScheme && !theme?.useVault && !theme?.light && !theme?.dark;
  const accent = theme?.accent ?? 'teal';
  if (legacy)
    return {
      legacy: true,
      scheme: 'light',
      accent,
      vars: vars(
        { ...BUILTIN_LIGHT, ...ACCENTS[accent].light },
        12,
        8,
        'body',
        'light',
      ),
    };
  const vault = theme?.useVault
    ? options.vaultSource?.trim()
      ? parseVaultStyles(options.vaultSource)
      : builtinStyles()
    : undefined;
  const scheme = hostScheme(options.hostScheme, theme?.colorScheme ?? 'light');
  const palette = mergePalette(scheme, vault, theme);
  assertPalette(palette, 'Published app');
  return {
    legacy: false,
    scheme,
    accent,
    vars: vars(palette, vault?.radius ?? 12, vault?.space ?? 8, vault?.fontScale ?? 'body', scheme),
  };
}

export function resolvePageStyle(
  source: string,
  path: string,
  host: Scheme,
): { scheme: Scheme; vars: Record<string, string> } | undefined {
  if (!source.trim() || !pagePath(path)) return undefined;
  const styles = parseVaultStyles(source);
  const page = styles.pages?.[path];
  const scheme = hostScheme(host, page?.colorScheme ?? styles.colorScheme);
  const palette = { ...styles[scheme], ...page?.[scheme] };
  assertPalette(palette, path);
  return { scheme, vars: vars(palette, styles.radius, styles.space, styles.fontScale, scheme) };
}

export function nodeStyleVars(style: NodeStyle): Record<string, string> {
  const normalized = normalizeNodeStyle(style)!;
  const vars: Record<string, string> = {};
  if (normalized.ink) vars['--node-ink'] = normalized.ink;
  if (normalized.background) vars['--node-bg'] = normalized.background;
  if (normalized.accent) {
    vars['--node-accent'] = normalized.accent;
    vars['--node-accent-ink'] = accentInk(normalized.accent)!;
  }
  return vars;
}

export function styleContract() {
  return {
    path: STYLE_PATH,
    version: 1,
    tokens: STYLE_KEYS,
    colorSchemes: ['system', 'light', 'dark'],
    pageSchemes: ['inherit', 'light', 'dark'],
    fontScales: ['small', 'body', 'large'],
    radius: { min: 0, max: 24 },
    space: { min: 4, max: 24 },
    pageOverrides: 40,
    contrast: { text: 4.5, focus: 3 },
    accents: ['teal', 'blue', 'purple'],
    componentColors: ['ink', 'background', 'accent'],
    builtin: builtinStyles(),
    notes: [
      'Missing Mindspace.styles.json keeps the current page and app appearance.',
      'An app uses these tokens only when its theme sets colorScheme, useVault, or a palette.',
      'Colors are hex only. Publication and preparation never write vault data by themselves.',
    ],
  };
}
