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
  'CardHeader',
  'CardTitle',
  'CardDescription',
  'CardContent',
  'Alert',
  'Skeleton',
  'List',
  'ListItem',
  'Table',
  'TableRow',
  'TableCell',
  'TableHeaderCell',
] as const;

export interface ComponentPropSchema {
  name: string;
  kind: 'text' | 'property' | 'action' | 'url';
  required: boolean;
  choices?: readonly string[];
}

export interface ComponentCatalogEntry {
  tag: (typeof COMPONENT_TAGS)[number];
  role: string;
  props: ComponentPropSchema[];
  notes: string;
  example?: string;
}

/** Built-in catalog. Custom tags stay rejected by the restricted parser. */
export const COMPONENT_CATALOG: ComponentCatalogEntry[] = [
  {
    tag: 'Card',
    example: '<Card><Text>New card</Text></Card>',
    role: 'group',
    props: [],
    notes: 'Groups children. No event handlers.',
  },
  {
    tag: 'Heading',
    example: '<Heading level="2">Heading</Heading>',
    role: 'heading',
    props: [{ name: 'level', kind: 'text', required: false, choices: ['1', '2', '3'] }],
    notes: 'Level is 1, 2, or 3. Text is the accessible name.',
  },
  {
    tag: 'Text',
    example: '<Text>Your text</Text>',
    role: 'text',
    props: [],
    notes: 'Plain text or a formula expression. Expressions do not run JavaScript.',
  },
  {
    tag: 'Badge',
    example: '<Badge tone="neutral">Status</Badge>',
    role: 'status',
    props: [
      { name: 'tone', kind: 'text', required: false, choices: ['neutral', 'good', 'warn', 'bad'] },
    ],
    notes: 'Tone is neutral, good, warn, or bad.',
  },
  {
    tag: 'Button',
    example: '<Button action="choose-action" variant="default" size="default">Action</Button>',
    role: 'button',
    props: [
      { name: 'action', kind: 'action', required: true },
      { name: 'label', kind: 'text', required: false },
      {
        name: 'variant',
        kind: 'text',
        required: false,
        choices: ['default', 'secondary', 'outline', 'ghost', 'destructive', 'link'],
      },
      { name: 'size', kind: 'text', required: false, choices: ['default', 'sm', 'lg'] },
    ],
    notes: 'The action id is stored. Rendering the button does not run it.',
  },
  {
    tag: 'Image',
    example: '<Image src="Assets/example.jpg" alt="Describe this image"/>',
    role: 'img',
    props: [
      { name: 'src', kind: 'url', required: true },
      { name: 'alt', kind: 'text', required: true },
    ],
    notes: 'src must be an https or vault path. javascript: URLs are dropped.',
  },
  {
    tag: 'Stack',
    example: '<Stack><Text>Content</Text></Stack>',
    role: 'group',
    props: [],
    notes: 'Vertical layout of children.',
  },
  {
    tag: 'Columns',
    example: '<Columns><Text>First column</Text><Text>Second column</Text></Columns>',
    role: 'group',
    props: [],
    notes: 'Horizontal layout of children. It wraps on a narrow screen.',
  },
  {
    tag: 'Value',
    example: '<Value property="Title"/>',
    role: 'text',
    props: [{ name: 'property', kind: 'property', required: true }],
    notes: 'Reads one declared page property. It does not write.',
  },
  {
    tag: 'Divider',
    example: '<Divider/>',
    role: 'separator',
    props: [],
    notes: 'Visual separator with no text.',
  },
  {
    tag: 'Link',
    example: '<Link href="Start Here.md">Open page</Link>',
    role: 'link',
    props: [
      { name: 'href', kind: 'url', required: true },
      { name: 'label', kind: 'text', required: false },
    ],
    notes: 'href must be https or a vault path.',
  },
  {
    tag: 'CardHeader',
    example:
      '<CardHeader><CardTitle>Card title</CardTitle><CardDescription>Supporting text</CardDescription></CardHeader>',
    role: 'group',
    props: [],
    notes: 'Card heading and description container.',
  },
  {
    tag: 'CardTitle',
    example: '<CardTitle>Card title</CardTitle>',
    role: 'heading',
    props: [],
    notes: 'A level-three card heading.',
  },
  {
    tag: 'CardDescription',
    example: '<CardDescription>Supporting text</CardDescription>',
    role: 'text',
    props: [],
    notes: 'Muted supporting text for a card.',
  },
  {
    tag: 'CardContent',
    example: '<CardContent><Text>Card body</Text></CardContent>',
    role: 'group',
    props: [],
    notes: 'Card body content with shared spacing.',
  },
  {
    tag: 'Alert',
    example: '<Alert><Text>Important information</Text></Alert>',
    role: 'alert',
    props: [],
    notes: 'Important visible feedback. Does not execute actions.',
  },
  {
    tag: 'Skeleton',
    example: '<Skeleton/>',
    role: 'presentation',
    props: [],
    notes: 'Decorative loading placeholder. Hidden from assistive technology.',
  },
  {
    tag: 'List',
    example: '<List><ListItem>First item</ListItem><ListItem>Second item</ListItem></List>',
    role: 'list',
    props: [{ name: 'ordered', kind: 'text', required: false, choices: ['true', 'false'] }],
    notes:
      'Bulleted list of ListItem children by default; ordered="true" renders a numbered list. Use ListItem for each entry.',
  },
  {
    tag: 'ListItem',
    example: '<ListItem>Item text</ListItem>',
    role: 'listitem',
    props: [],
    notes: 'One entry inside a List. May contain text, values or other components.',
  },
  {
    tag: 'Table',
    example:
      '<Table><TableRow><TableHeaderCell>Name</TableHeaderCell></TableRow><TableRow><TableCell>Trip</TableCell></TableRow></Table>',
    role: 'table',
    props: [],
    notes: 'Table of TableRow children. Use TableHeaderCell for header cells and TableCell for body cells.',
  },
  {
    tag: 'TableRow',
    example: '<TableRow><TableCell>Cell text</TableCell></TableRow>',
    role: 'row',
    props: [],
    notes: 'One row inside a Table. May contain TableHeaderCell or TableCell children.',
  },
  {
    tag: 'TableCell',
    example: '<TableCell>Cell text</TableCell>',
    role: 'cell',
    props: [],
    notes: 'One body cell inside a TableRow. May contain text, values or other components.',
  },
  {
    tag: 'TableHeaderCell',
    example: '<TableHeaderCell>Column name</TableHeaderCell>',
    role: 'columnheader',
    props: [],
    notes: 'One header cell inside a TableRow. Rendered with column header scope.',
  },
];
export interface TemplateElement {
  tag: (typeof COMPONENT_TAGS)[number];
  start: number;
  openingEnd: number;
  attrs: Record<string, string>;
}
export function parseComponentTemplate(
  source: string,
  inspect?: (element: TemplateElement) => void,
): TemplateNode[] {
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
        const start = pos;
        const m = /^<([A-Za-z]+)/.exec(source.slice(pos));
        if (!m || !COMPONENT_TAGS.includes(m[1] as (typeof COMPONENT_TAGS)[number]))
          throw Error('Invalid component syntax at ' + pos);
        const tag = m[1]! as (typeof COMPONENT_TAGS)[number];
        pos += m[0].length;
        const attrs: Record<string, string> = {};
        whitespace();
        while (pos < source.length && !source.startsWith('/>', pos) && source[pos] !== '>') {
          const a = /^([A-Za-z][A-Za-z0-9-]*)\s*=\s*("([^"]*)"|'([^']*)')/.exec(source.slice(pos));
          if (
            !a ||
            ![
              'action',
              'href',
              'src',
              'alt',
              'level',
              'tone',
              'property',
              'label',
              'variant',
              'size',
              'ordered',
            ].includes(a[1]!)
          )
            throw Error('Invalid component syntax at ' + pos);
          const name = a[1]!,
            value = a[3] ?? a[4] ?? '';
          if (name === 'variant' || name === 'size') {
            const schema = COMPONENT_CATALOG.find((entry) => entry.tag === tag)?.props.find(
              (prop) => prop.name === name,
            );
            if (!schema?.choices?.includes(value))
              throw Error('Unsupported ' + name + ' for ' + tag + '.');
          }
          attrs[name] = value;
          pos += a[0].length;
          whitespace();
        }
        if (source.startsWith('/>', pos)) {
          pos += 2;
          inspect?.({ tag, start, openingEnd: pos, attrs: { ...attrs } });
          out.push({ tag, attrs, children: [] });
        } else if (source[pos] === '>') {
          pos++;
          inspect?.({ tag, start, openingEnd: pos, attrs: { ...attrs } });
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

/** Source ranges keep visual edits local: children, formulas and surrounding prose are untouched. */
export function componentTemplateElements(source: string): TemplateElement[] {
  const elements: TemplateElement[] = [];
  parseComponentTemplate(source, (element) => elements.push(element));
  return elements;
}
export function editComponentTemplate(
  source: string,
  element: number,
  property: string,
  value?: string,
): string {
  const target = componentTemplateElements(source)[element];
  if (!target || !Number.isInteger(element)) throw Error('Choose an existing JSX element.');
  const schema = COMPONENT_CATALOG.find((entry) => entry.tag === target.tag)?.props.find(
    (prop) => prop.name === property,
  );
  if (!schema) throw Error('Unsupported property for ' + target.tag + '.');
  if (value !== undefined && (typeof value !== 'string' || value.length > 10000))
    throw Error('Property value is too long.');
  if (value !== undefined && schema.choices && !schema.choices.includes(value))
    throw Error('Choose a supported ' + property + '.');
  const attrs = { ...target.attrs };
  if (value === undefined) delete attrs[property];
  else attrs[property] = value;
  const quote = (text: string) => {
    if (!text.includes('"')) return '"' + text + '"';
    if (!text.includes("'")) return "'" + text + "'";
    throw Error('Use child text for a label containing both quote styles.');
  };
  const opening =
    '<' +
    target.tag +
    Object.entries(attrs)
      .map(([name, text]) => ' ' + name + '=' + quote(text))
      .join('') +
    (source.slice(target.start, target.openingEnd).endsWith('/>') ? '/>' : '>');
  const next = source.slice(0, target.start) + opening + source.slice(target.openingEnd);
  parseComponentTemplate(next);
  return next;
}
