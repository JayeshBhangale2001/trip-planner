import { formula, formulaClockNow, formatFormula, type FormulaValue } from './formula';
/** Restricted JSX: no JavaScript execution, imports, loops, event code or DOM access. */
export interface TemplateNode {
  tag?: string;
  text?: string;
  expression?: string;
  attrs?: Record<string, string>;
  children?: TemplateNode[];
}
export const COMPONENT_TAGS = [
  'Card',
  'Heading',
  'Text',
  'Badge',
  'Button',
  'Image',
  'Stack',
  'Columns',
  'Value',
  'Divider',
  'Link',
] as const;

export interface ComponentPropSchema {
  name: string;
  kind: 'text' | 'property' | 'action' | 'url';
  required: boolean;
}

export interface ComponentCatalogEntry {
  tag: (typeof COMPONENT_TAGS)[number];
  role: string;
  props: ComponentPropSchema[];
  notes: string;
}

/** Built-in catalog. Custom tags stay rejected by the restricted parser. */
export const COMPONENT_CATALOG: ComponentCatalogEntry[] = [
  { tag: 'Card', role: 'group', props: [], notes: 'Groups children. No event handlers.' },
  { tag: 'Heading', role: 'heading', props: [{ name: 'level', kind: 'text', required: false }], notes: 'Level is 1, 2, or 3. Text is the accessible name.' },
  { tag: 'Text', role: 'text', props: [], notes: 'Plain text or a formula expression. Expressions do not run JavaScript.' },
  { tag: 'Badge', role: 'status', props: [{ name: 'tone', kind: 'text', required: false }], notes: 'Tone is neutral, good, warn, or bad.' },
  { tag: 'Button', role: 'button', props: [{ name: 'action', kind: 'action', required: true }, { name: 'label', kind: 'text', required: false }], notes: 'The action id is stored. Rendering the button does not run it.' },
  { tag: 'Image', role: 'img', props: [{ name: 'src', kind: 'url', required: true }, { name: 'alt', kind: 'text', required: true }], notes: 'src must be an https or vault path. javascript: URLs are dropped.' },
  { tag: 'Stack', role: 'group', props: [], notes: 'Vertical layout of children.' },
  { tag: 'Columns', role: 'group', props: [], notes: 'Horizontal layout of children. It wraps on a narrow screen.' },
  { tag: 'Value', role: 'text', props: [{ name: 'property', kind: 'property', required: true }], notes: 'Reads one declared page property. It does not write.' },
  { tag: 'Divider', role: 'separator', props: [], notes: 'Visual separator with no text.' },
  { tag: 'Link', role: 'link', props: [{ name: 'href', kind: 'url', required: true }, { name: 'label', kind: 'text', required: false }], notes: 'href must be https or a vault path.' },
];
export function parseComponentTemplate(source: string): TemplateNode[] {
  if (source.length > 100000) throw Error('Component source exceeds 100 KB.');
  let pos = 0,
    count = 0;
  const fail = (): never => {
    throw Error(
      'Invalid component near character ' +
        (pos + 1) +
        '. Use the supported JSX tags and formula expressions.',
    );
  };
  const whitespace = () => {
    while (/\s/.test(source[pos] ?? '') && pos < source.length) pos++;
  };
  const nodes = (end?: string, depth = 0): TemplateNode[] => {
    if (depth > 12) throw Error('Invalid component syntax at ' + pos);
    const out: TemplateNode[] = [];
    while (pos < source.length) {
      if (++count > 2000) throw Error('Component node limit exceeded.');
      if (source.startsWith('</', pos)) {
        if (!end) throw Error('Invalid component syntax at ' + pos);
        const match = /^<\/([A-Za-z]+)\s*>/.exec(source.slice(pos));
        if (!match || match[1] !== end) throw Error('Invalid component syntax at ' + pos);
        pos += match[0].length;
        return out;
      }
      if (source[pos] === '<') {
        const m = /^<([A-Za-z]+)/.exec(source.slice(pos));
        if (!m || !COMPONENT_TAGS.includes(m[1] as (typeof COMPONENT_TAGS)[number]))
          throw Error('Invalid component syntax at ' + pos);
        const tag = m[1]!;
        pos += m[0].length;
        const attrs: Record<string, string> = {};
        whitespace();
        while (pos < source.length && !source.startsWith('/>', pos) && source[pos] !== '>') {
          const a = /^([A-Za-z][A-Za-z0-9-]*)\s*=\s*("([^"]*)"|'([^']*)')/.exec(source.slice(pos));
          if (
            !a ||
            !['action', 'href', 'src', 'alt', 'level', 'tone', 'property', 'label'].includes(a[1]!)
          )
            throw Error('Invalid component syntax at ' + pos);
          attrs[a[1]!] = a[3] ?? a[4] ?? '';
          pos += a[0].length;
          whitespace();
        }
        if (source.startsWith('/>', pos)) {
          pos += 2;
          out.push({ tag, attrs, children: [] });
        } else if (source[pos] === '>') {
          pos++;
          out.push({ tag, attrs, children: nodes(tag, depth + 1) });
        } else fail();
      } else if (source[pos] === '{') {
        pos++;
        const start = pos;
        let quote = '',
          escaped = false;
        while (pos < source.length) {
          const c = source[pos]!;
          if (escaped) {
            escaped = false;
            pos++;
            continue;
          }
          if (c === '\\' && quote) {
            escaped = true;
            pos++;
            continue;
          }
          if (quote) {
            if (c === quote) quote = '';
            pos++;
            continue;
          }
          if (c === '"' || c === "'") {
            quote = c;
            pos++;
            continue;
          }
          if (c === '}') break;
          if (c === '{') throw Error('Invalid component syntax at ' + pos);
          pos++;
        }
        if (source[pos] !== '}') throw Error('Invalid component syntax at ' + pos);
        out.push({ expression: source.slice(start, pos).trim() });
        pos++;
      } else {
        const start = pos;
        while (pos < source.length && source[pos] !== '<' && source[pos] !== '{') pos++;
        out.push({ text: source.slice(start, pos) });
      }
    }
    if (end) throw Error('Invalid component syntax at ' + pos);
    return out;
  };
  return nodes();
}
export function templateValue(
  expression: string,
  property: (name: string) => FormulaValue,
): string {
  return formatFormula(formula(expression, { property, now: formulaClockNow() }));
}
export function componentUrl(value: string, image = false): string {
  return /^(https?:\/\/)/i.test(value) || (image && /^blob:/i.test(value)) ? value : '';
}
