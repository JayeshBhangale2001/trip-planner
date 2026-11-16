export interface SlashCommand {
  id: string;
  label: string;
  detail: string;
  insert: string;
  pageLink?: boolean;
}

export const SLASH_COMMANDS: SlashCommand[] = [
  { id: 'h1', label: 'Heading', detail: 'Large heading', insert: '# ' },
  { id: 'h2', label: 'Heading 2', detail: 'Section heading', insert: '## ' },
  { id: 'h3', label: 'Heading 3', detail: 'Small heading', insert: '### ' },
  { id: 'list', label: 'Bullet list', detail: 'List', insert: '- ' },
  { id: 'todo', label: 'To-do', detail: 'Checkbox', insert: '- [ ] ' },
  { id: 'callout', label: 'Callout', detail: 'Highlighted note', insert: '> [!note] Note\n> ' },
  { id: 'quote', label: 'Quote', detail: 'Quotation', insert: '> ' },
  { id: 'code', label: 'Code', detail: 'Code block', insert: '```\n\n```' },
  { id: 'divider', label: 'Divider', detail: 'Horizontal rule', insert: '---\n' },
  { id: 'link', label: 'Link to page', detail: 'Wikilink', insert: '[[', pageLink: true }
];

export function slashAt(textBeforeCursorOnLine: string): { query: string } | null {
  const match = /^\/([\w-]*)$/.exec(textBeforeCursorOnLine);
  if (!match) return null;
  return { query: match[1] ?? '' };
}

export function filterSlash(query: string): SlashCommand[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return SLASH_COMMANDS;
  return SLASH_COMMANDS.filter((command) => command.id.includes(needle) || command.label.toLowerCase().includes(needle) || command.detail.toLowerCase().includes(needle));
}
