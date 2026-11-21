// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { inlineDocumentAtoms, type InlineAtomRuntime } from './inline-document-atoms';
describe('inline native node views', () => {
  it('round trips clipboard attributes with a fresh identity and never runs an action on paste', () => {
    let calls = 0;
    const runtime: InlineAtomRuntime = {
      property: () => 4,
      action: async () => {
        calls++;
      },
      actionState: () => ({ label: 'Go', disabled: false }),
    };
    const make = (content: object | string) =>
      new Editor({
        element: document.createElement('div'),
        extensions: [StarterKit, ...inlineDocumentAtoms(() => runtime, new Set())],
        content,
      });
    const e = make({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'inlineFormula', attrs: { id: 'original', expression: 'prop("Price")' } },
              { type: 'inlineButton', attrs: { id: 'button', action: 'go', label: 'Go' } },
            ],
          },
        ],
      }),
      copy = make(e.getHTML());
    try {
      const nodes = copy.getJSON().content![0]!.content!;
      expect(nodes[0]!.attrs!['expression']).toBe('prop("Price")');
      expect(nodes[0]!.attrs!['id']).not.toBe('original');
      expect(nodes[1]!.attrs!['action']).toBe('go');
      expect(calls).toBe(0);
    } finally {
      e.destroy();
      copy.destroy();
    }
  });
  it('refreshes view values and action permissions without document updates', () => {
    let value = 3,
      disabled = false,
      calls = 0,
      updates = 0;
    const refreshers = new Set<() => void>(),
      runtime: InlineAtomRuntime = {
        property: () => value,
        action: async () => {
          calls++;
        },
        actionState: () => ({ label: 'Go', disabled }),
      },
      host = document.createElement('div'),
      e = new Editor({
        element: host,
        extensions: [StarterKit, ...inlineDocumentAtoms(() => runtime, refreshers)],
        content: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [
                { type: 'inlineFormula', attrs: { id: 'value', expression: 'prop("Price")' } },
                { type: 'inlineButton', attrs: { id: 'go', action: 'go', label: 'Go' } },
              ],
            },
          ],
        },
        onUpdate: () => {
          updates++;
        },
      });
    try {
      expect(host.querySelector('.inlineFormula')!.textContent).toBe('3');
      value = 9;
      disabled = true;
      for (const refresh of refreshers) refresh();
      expect(host.querySelector('.inlineFormula')!.textContent).toBe('9');
      (host.querySelector('button') as HTMLButtonElement).click();
      expect(calls).toBe(0);
      expect(updates).toBe(0);
      disabled = false;
      for (const refresh of refreshers) refresh();
      (host.querySelector('button') as HTMLButtonElement).click();
      expect(calls).toBe(1);
    } finally {
      e.destroy();
    }
    expect(refreshers.size).toBe(0);
  });
});
