// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import { richPreview, richExtensions } from './rich-field.react';
describe('inert rich field rendering', () => {
  it('renders formatting and tables but never media or executable embeds', () => {
    const html = richPreview(
      '**Strong**\n\n<script>alert(1)</script>\n\n![Photo](https://evil.test/a.png)\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n- [x] Done',
    );
    expect(html).toContain('<strong>Strong</strong>');
    expect(html).toContain('<table>');
    expect(html).toContain('☑');
    expect(html).not.toMatch(/<(script|img|input|iframe|style)\b/i);
    expect(html).toContain('&lt;script&gt;');
  });
  it('links are explicit safe user gestures with opener protection', () => {
    const html = richPreview(
      '[safe](https://example.com) [bad](javascript:alert%281%29) [Folder](<My Folder.md>)',
    );
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('href="My Folder.md"');
  });
  it('does not emit a write on editor creation or external synchronization', () => {
    let writes = 0;
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: richExtensions(),
      content: '**Read**\n',
      contentType: 'markdown',
      onUpdate: () => writes++,
    });
    expect(writes).toBe(0);
    editor.setEditable(false, false);
    editor.setEditable(true, false);
    expect(writes).toBe(0);
    editor.commands.setContent('# External\n', { contentType: 'markdown', emitUpdate: false });
    expect(writes).toBe(0);
    editor.commands.insertContent(' edit');
    expect(writes).toBe(1);
    expect(editor.getMarkdown()).toContain('edit');
    editor.destroy();
  });
});
