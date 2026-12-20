export interface PageCommand {
  id: string;
  label: string;
  category: 'Text' | 'Lists' | 'Tables' | 'Media' | 'Knowledge' | 'Advanced' | 'Mindspace';
  aliases: string;
  detail: string;
  action?: string;
  value?: string | number;
}
const c = (
  id: string,
  label: string,
  category: PageCommand['category'],
  detail: string,
  action = id,
  value?: string | number,
  aliases = '',
): PageCommand => ({ id, label, category, detail, action, value, aliases });
export const PAGE_COMMANDS: PageCommand[] = [
  c('database-link', 'Linked database', 'Knowledge', 'Embed an existing database in this page', 'database-link', undefined, 'inline database view notion'),
  c('database', 'Database', 'Mindspace', 'Create a database with views, properties and formulas', 'database', undefined, 'notion table board calendar workspace'),
  c('fitness-dashboard', 'Fitness Pal dashboard', 'Mindspace', 'Embed the Fitness Pal app page', 'mindspace-link', '![[Fitness Pal]]', 'app fitness meal diary'),
  c('trip-itinerary', 'Trip itinerary', 'Mindspace', 'Embed the Trip Planner app page', 'mindspace-link', '![[Trip Planner]]', 'trip packing list'),
  c('graph-view', 'Graph view', 'Mindspace', 'Link to a graph note', 'mindspace-link', '[[Graph view]]', 'graph links'),
  c('canvas-page', 'Canvas', 'Mindspace', 'Link to a canvas', 'mindspace-link', '[[Canvas]]', 'board whiteboard'),
  c('inline-field', 'Custom inline fields', 'Knowledge', 'Named values and calculated fields in Markdown', 'inline-field', undefined, 'property formula calculation'),
  c('inline-formula', 'Inline calculation', 'Knowledge', 'Display a formula result', 'inline-formula', undefined, 'computed expression'),
  c('paragraph', 'Text', 'Text', 'Plain paragraph', 'paragraph', undefined, 'normal paragraph'),
  ...[1, 2, 3, 4, 5, 6].map((n) =>
    c(`h${n}`, `Heading ${n}`, 'Text', `Level ${n} heading`, 'heading', n, `heading h${n}`),
  ),
  c('bold', 'Bold', 'Text', 'Emphasize selected text'),
  c('italic', 'Italic', 'Text', 'Italic text'),
  c('underline', 'Underline', 'Text', 'Underline text'),
  c('strike', 'Strikethrough', 'Text', 'Cross out text', 'strike', undefined, 'delete crossed'),
  c('highlight', 'Highlight', 'Text', 'Mark important words'),
  c('code', 'Inline code', 'Text', 'Code within a sentence'),
  c('subscript', 'Subscript', 'Text', 'Small text below baseline'),
  c('superscript', 'Superscript', 'Text', 'Small text above baseline'),
  c('clear', 'Clear formatting', 'Text', 'Remove text styling'),
  c(
    'style',
    'Colors and typography',
    'Text',
    'Color, background, font and alignment',
    'style',
    undefined,
    'font size align colour',
  ),
  c('bullet', 'Bullet list', 'Lists', 'Unordered list', 'bullet', undefined, 'list bullets'),
  c('numbered', 'Numbered list', 'Lists', 'Ordered list', 'numbered', undefined, 'ordered numbers'),
  c('task', 'To-do', 'Lists', 'Checkable tasks', 'task', undefined, 'todo checkbox checklist'),
  c('quote', 'Quote', 'Text', 'Quoted text'),
  c('callout', 'Callout', 'Text', 'Note, tip, warning or important callout'),
  c(
    'toggle',
    'Toggle',
    'Text',
    'Collapsible section',
    'toggle',
    undefined,
    'fold details collapse',
  ),
  c('divider', 'Divider', 'Text', 'Horizontal rule'),
  c('table', 'Table', 'Tables', 'Choose rows and columns'),
  c('table-layout','Table layout','Tables','Width, wrapping and row height'),
  ...[
    ['row-before', 'Add row above'],
    ['row-after', 'Add row below'],
    ['row-delete', 'Delete row'],
    ['column-before', 'Add column left'],
    ['column-after', 'Add column right'],
    ['column-delete', 'Delete column'],
    ['row-up', 'Move row up'],
    ['row-down', 'Move row down'],
    ['column-left', 'Move column left'],
    ['column-right', 'Move column right'],
    ['table-header', 'Toggle header row'],
    ['table-delete', 'Delete table'],
  ].map(([id, label]) => c(id, label, 'Tables', 'Current table')),
  c(
    'image',
    'Image',
    'Media',
    'Upload, choose a vault image, or use a URL',
    'image',
    undefined,
    'photo picture upload paste',
  ),
  c(
    'attachment',
    'File and media',
    'Media',
    'PDF, audio, video, or download link',
    'attachment',
    undefined,
    'file pdf audio video upload',
  ),
  c(
    'link',
    'Web link',
    'Knowledge',
    'Link selected text to a URL',
    'link',
    undefined,
    'url external',
  ),
  c(
    'page',
    'Link to page',
    'Knowledge',
    'Search notes and headings',
    'page',
    undefined,
    'wikilink mention reference',
  ),
  c('new-page', 'Create page', 'Knowledge', 'Create a note and insert a link'),
  c(
    'embed',
    'Embed note',
    'Knowledge',
    'Show another note or heading',
    'embed',
    undefined,
    'transclusion synced',
  ),
  c('block-ref', 'Block reference', 'Knowledge', 'Link a note block by its ^id'),
  c('tag', 'Tag', 'Knowledge', 'Insert a searchable #tag'),
  c(
    'toc',
    'Table of contents',
    'Knowledge',
    'Generated heading links',
    'toc',
    undefined,
    'outline contents',
  ),
  c('template', 'Template', 'Knowledge', 'Choose a note from Templates/'),
  c('properties', 'Page properties', 'Knowledge', 'Edit Markdown frontmatter'),
  c('date', 'Date', 'Knowledge', 'Insert today’s date'),
  c('time', 'Time', 'Knowledge', 'Insert the current time'),
  c(
    'code-block',
    'Code block',
    'Advanced',
    'Code with language selection',
    'code-block',
    undefined,
    'fence syntax',
  ),
  c(
    'math',
    'Math',
    'Advanced',
    'Display equation using LaTeX',
    'math',
    undefined,
    'latex equation katex',
  ),
  c('inline-math', 'Inline math', 'Advanced', 'Equation within a sentence'),
  c('mermaid', 'Diagram', 'Advanced', 'Mermaid diagram', 'mermaid', undefined, 'flowchart graph'),
  c('columns-2', 'Two columns', 'Advanced', 'Side-by-side blocks; stacked on phones', 'columns', 2),
  c('columns-3', 'Three columns', 'Advanced', 'Three-column layout', 'columns', 3),
  c('find', 'Find and replace', 'Advanced', 'Search within this note'),
  c('undo', 'Undo', 'Advanced', 'Undo the last edit'),
  c('redo', 'Redo', 'Advanced', 'Redo an edit'),
  c('export', 'Export Markdown', 'Advanced', 'Download this note as .md'),
  c('print', 'Print / PDF', 'Advanced', 'Print this page or save as PDF'),
];
export function filterPageCommands(query: string): PageCommand[] {
  const words = query.trim().toLowerCase().replace(/^\//, '').split(/\s+/).filter(Boolean);
  const categories = ['Text', 'Lists', 'Tables', 'Mindspace', 'Media', 'Knowledge', 'Advanced'];
  return PAGE_COMMANDS.filter((command) =>
    words.every((word) =>
      `${command.id} ${command.label} ${command.category} ${command.aliases} ${command.detail}`
        .toLowerCase()
        .includes(word),
    ),
  ).sort((a, b) => categories.indexOf(a.category) - categories.indexOf(b.category));
}
// B-05/B-06/B-07 (canonical spec A1912812): the slash menu shows working
// commands only, in context. Table row/column commands exist only inside
// a table; the empty-query top level lists block-insert commands only
// (inline marks and page actions appear once the user types a query);
// Turn Into lists only targets the current block can become in place.
export const INLINE_OR_ACTION_COMMANDS = new Set([
  'bold',
  'italic',
  'underline',
  'strike',
  'highlight',
  'code',
  'subscript',
  'superscript',
  'clear',
  'style',
  'link',
  'date',
  'time',
  'inline-math',
  'inline-field',
  'inline-formula',
  'find',
  'undo',
  'redo',
  'export',
  'print',
]);
export const TURN_INTO_COMMANDS = new Set([
  'paragraph',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'bullet',
  'numbered',
  'task',
  'quote',
  'divider',
]);
export interface PageCommandContext {
  inTable?: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  turnInto?: boolean;
}
export function contextualPageCommands(query: string, context: PageCommandContext = {}): PageCommand[] {
  const bare = query.trim().replace(/^\//, '').trim() === '';
  return filterPageCommands(query).filter((command) => {
    if (context.turnInto) return TURN_INTO_COMMANDS.has(command.id);
    if (!context.inTable && (/^(row-|column-)/.test(command.id) || ['table-header', 'table-delete', 'table-layout'].includes(command.id)))
      return false;
    if (command.id === 'undo' && context.canUndo === false) return false;
    if (command.id === 'redo' && context.canRedo === false) return false;
    if (bare && INLINE_OR_ACTION_COMMANDS.has(command.id)) return false;
    return true;
  });
}
export function pageSlashAt(
  before: string,
  code = false,
): { query: string; offset: number } | null {
  if (code) return null;
  const match = /^\s*\/([^/\n]*)$/.exec(before);
  return match ? { query: match[1], offset: before.indexOf('/') } : null;
}
