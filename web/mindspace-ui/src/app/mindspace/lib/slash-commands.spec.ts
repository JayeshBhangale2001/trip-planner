import { describe, expect, it } from 'vitest';
import { filterSlash, slashAt } from './slash-commands';

describe('slash commands', () => {
  it('reads a slash command at the start of a line', () => {
    expect(slashAt('/hea')).toEqual({ query: 'hea' });
    expect(slashAt('/')).toEqual({ query: '' });
    expect(slashAt('hello /')).toBeNull();
    expect(slashAt('  /list')).toBeNull();
  });

  it('offers the phone menu, including a link to a page', () => {
    const labels = filterSlash('').map((command) => command.label);
    expect(labels).toEqual(expect.arrayContaining(['Heading', 'Bullet list', 'To-do', 'Callout', 'Quote', 'Code', 'Divider', 'Link to page']));
    expect(filterSlash('todo').map((command) => command.id)).toEqual(['todo']);
  });
});
