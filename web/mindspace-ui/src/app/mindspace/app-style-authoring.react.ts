import * as React from 'react';
import type { AppComposition, AppNode } from './lib/app-composition';
import {
  BUILTIN_DARK,
  BUILTIN_LIGHT,
  STYLE_KEYS,
  builtinStyles,
  contrastRatio,
  normalizeAppTheme,
  normalizeNodeStyle,
  normalizeVaultStyles,
  parseVaultStyles,
  type AppTheme,
  type NodeStyle,
  type Palette,
  type Scheme,
} from './lib/app-styles';
const h = React.createElement;
const SCHEMES = ['inherit', 'light', 'dark'] as const;
export function AppStyleAuthoring(p: {
  draft: AppComposition;
  hostScheme: Scheme;
  vaultSource: string;
  writable: boolean;
  locked: boolean;
  selected?: AppNode;
  applyTheme: (theme: AppTheme | undefined) => void;
  applyNode: (style: NodeStyle | undefined) => void;
  saveVault: (source: string) => Promise<void>;
}) {
  const disabled = !p.writable || p.locked;
  const [error, setError] = React.useState('');
  const [json, setJson] = React.useState('');
  const [scheme, setScheme] = React.useState(p.draft.theme?.colorScheme ?? '');
  const [useVault, setUseVault] = React.useState(!!p.draft.theme?.useVault);
  const [accent, setAccent] = React.useState<'teal' | 'blue' | 'purple'>(p.draft.theme?.accent ?? 'teal');
  const editing = scheme === 'dark' || (scheme === 'inherit' && p.hostScheme === 'dark') ? 'dark' : 'light';
  const [colors, setColors] = React.useState<Palette>({ ...(editing === 'dark' ? BUILTIN_DARK : BUILTIN_LIGHT), ...p.draft.theme?.[editing] });
  const current = React.useRef({ scheme, useVault, accent, colors, editing });
  current.current = { scheme, useVault, accent, colors, editing };
  const [vaultJson, setVaultJson] = React.useState(p.vaultSource);
  const [ink, setInk] = React.useState(p.selected?.style?.ink ?? '');
  const [background, setBackground] = React.useState(p.selected?.style?.background ?? '');
  const [nodeAccent, setNodeAccent] = React.useState(p.selected?.style?.accent ?? '');
  React.useEffect(() => {
    setInk(p.selected?.style?.ink ?? '');
    setBackground(p.selected?.style?.background ?? '');
    setNodeAccent(p.selected?.style?.accent ?? '');
  }, [p.selected?.id, p.selected?.style]);
  const ratio =
    colors.ink && colors.background
      ? (() => {
          try {
            return contrastRatio(colors.ink, colors.background).toFixed(2);
          } catch {
            return '';
          }
        })()
      : '';
  const apply = () => {
    try {
      const live = current.current;
      const theme = normalizeAppTheme({
        accent: live.accent,
        ...(live.scheme ? { colorScheme: live.scheme } : {}),
        ...(live.useVault ? { useVault: true } : {}),
        ...(live.scheme ? { [live.editing]: live.colors } : {}),
      });
      p.applyTheme(theme);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const applyJson = () => {
    try {
      const theme = normalizeAppTheme(json.trim() ? JSON.parse(json) : undefined);
      p.applyTheme(theme);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const saveVault = async () => {
    try {
      const text = normalizeVaultStyles(vaultJson || JSON.stringify(builtinStyles()));
      setVaultJson(text);
      await p.saveVault(text);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const applyNode = () => {
    try {
      const style = normalizeNodeStyle({
        ...(ink ? { ink } : {}),
        ...(background ? { background } : {}),
        ...(nodeAccent ? { accent: nodeAccent } : {}),
      });
      p.applyNode(style);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return h(
    'section',
    { 'aria-label': 'Styles', className: 'style-authoring' },
    h('h2', null, 'Styles'),
    error && h('p', { role: 'alert' }, error),
    h(
      'label',
      null,
      'Published color scheme',
      h(
        'select',
        {
          'aria-label': 'Published color scheme',
          value: scheme,
          disabled,
          onChange: (e: React.ChangeEvent<HTMLSelectElement>) => {
            const next = e.target.value as '' | Scheme | 'inherit';
            const side = next === 'dark' || (next === 'inherit' && p.hostScheme === 'dark') ? 'dark' : 'light';
            const palette = { ...(side === 'dark' ? BUILTIN_DARK : BUILTIN_LIGHT), ...p.draft.theme?.[side] };
            current.current = { ...current.current, scheme: next, editing: side, colors: palette };
            setScheme(next);
            setColors(palette);
          },
        },
        h('option', { value: '' }, 'Current light appearance'),
        ...SCHEMES.map((item) => h('option', { key: item, value: item }, item)),
      ),
    ),
    h(
      'label',
      null,
      h('input', {
        type: 'checkbox',
        checked: useVault,
        disabled,
        onChange: (e: React.ChangeEvent<HTMLInputElement>) => setUseVault(e.target.checked),
      }),
      'Use vault styles',
    ),
    h(
      'label',
      null,
      'Accent preset',
      h(
        'select',
        {
          'aria-label': 'Accent preset',
          value: accent,
          disabled,
          onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
            setAccent(e.target.value === 'blue' || e.target.value === 'purple' ? e.target.value : 'teal'),
        },
        ['teal', 'blue', 'purple'].map((item) => h('option', { key: item, value: item }, item)),
      ),
    ),
    scheme &&
      h(
        'fieldset',
        null,
        h('legend', null, `${editing} tokens`),
        ...STYLE_KEYS.map((key) =>
          h(
            'label',
            { key },
            key,
            h('input', {
              'aria-label': `Published ${key}`,
              value: colors[key],
              disabled,
              onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                setColors({ ...colors, [key]: e.target.value }),
            }),
          ),
        ),
        ratio && h('p', { className: 'quiet' }, `Text on background ${ratio}:1`),
      ),
    h(
      'div',
      { className: 'style-actions' },
      h('button', { type: 'button', disabled, onClick: apply }, 'Apply published style'),
      h(
        'button',
        {
          type: 'button',
          disabled,
          onClick: () => {
            setScheme('');
            setUseVault(false);
            p.applyTheme(normalizeAppTheme({ accent }));
            setError('');
          },
        },
        'Reset published style',
      ),
    ),
    h(
      'details',
      null,
      h('summary', null, 'Published style JSON'),
      h('textarea', {
        'aria-label': 'Published style JSON',
        value: json,
        disabled,
        placeholder: '{"colorScheme":"dark","accent":"teal"}',
        onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => setJson(e.target.value),
      }),
      h('button', { type: 'button', disabled, onClick: applyJson }, 'Apply style JSON'),
    ),
    h(
      'details',
      null,
      h('summary', null, 'Vault styles'),
      h('textarea', {
        'aria-label': 'Vault styles JSON',
        value: vaultJson,
        disabled,
        onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => setVaultJson(e.target.value),
      }),
      h(
        'button',
        {
          type: 'button',
          disabled,
          onClick: () => {
            try {
              setVaultJson(JSON.stringify(builtinStyles(), null, 2));
              setError('');
            } catch (e) {
              setError((e as Error).message);
            }
          },
        },
        'Load built-in vault styles',
      ),
      h('button', { type: 'button', className: 'primary', disabled, onClick: () => void saveVault() }, 'Save vault styles'),
    ),
    p.selected &&
      h(
        'fieldset',
        null,
        h('legend', null, `Component colors for ${p.selected.id}`),
        h(
          'label',
          null,
          'Text',
          h('input', {
            'aria-label': 'Component text color',
            value: ink,
            disabled,
            placeholder: '#152c32',
            onChange: (e: React.ChangeEvent<HTMLInputElement>) => setInk(e.target.value),
          }),
        ),
        h(
          'label',
          null,
          'Background',
          h('input', {
            'aria-label': 'Component background color',
            value: background,
            disabled,
            placeholder: '#ffffff',
            onChange: (e: React.ChangeEvent<HTMLInputElement>) => setBackground(e.target.value),
          }),
        ),
        h(
          'label',
          null,
          'Accent',
          h('input', {
            'aria-label': 'Component accent color',
            value: nodeAccent,
            disabled,
            placeholder: '#2456a8',
            onChange: (e: React.ChangeEvent<HTMLInputElement>) => setNodeAccent(e.target.value),
          }),
        ),
        h(
          'div',
          { className: 'style-actions' },
          h('button', { type: 'button', disabled, onClick: applyNode }, 'Apply component colors'),
          h(
            'button',
            {
              type: 'button',
              disabled,
              onClick: () => {
                setInk('');
                setBackground('');
                setNodeAccent('');
                p.applyNode(undefined);
              },
            },
            'Clear component colors',
          ),
        ),
      ),
    h(
      'p',
      { className: 'quiet' },
      p.vaultSource.trim() && parseSafe(p.vaultSource)
        ? 'Vault styles are stored separately from this app. Publish the app to keep its own theme.'
        : 'No vault style file is stored, so pages keep their current appearance until you save one.',
    ),
  );
}
function parseSafe(source: string) {
  try {
    parseVaultStyles(source);
    return true;
  } catch {
    return false;
  }
}
export const styleAuthoringStyles =
  '.style-authoring{display:grid;gap:10px;min-width:0}.style-authoring h2{font-size:18px}.style-authoring fieldset{min-width:0;display:grid;gap:8px;border:1px solid var(--app-line);border-radius:12px;padding:12px}.style-actions{display:flex;gap:8px;flex-wrap:wrap}.style-authoring textarea{min-height:140px}';
