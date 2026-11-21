import { Node } from '@tiptap/core';
import { formula, formulaClockNow, formatFormula, type FormulaValue } from './lib/formula';
export interface InlineAtomRuntime {
  property: (name: string) => FormulaValue;
  action: (id: string) => Promise<void>;
  actionState: (id: string) => { label: string; disabled: boolean; hint?: string };
}
/** DOM atom views consume callbacks only: no imported code, HTML or event attributes. */
export function inlineDocumentAtoms(runtime: () => InlineAtomRuntime, refreshers: Set<() => void>) {
  return ['inlineFormula', 'inlineButton'].map((type) =>
    Node.create({
      name: type,
      group: 'inline',
      inline: true,
      atom: true,
      selectable: true,
      addAttributes() {
        return {
          id: { default: '' },
          expression: { default: '' },
          action: { default: '' },
          label: { default: '' },
        };
      },
      parseHTML() {
        return [
          {
            tag: 'span[data-ms-inline="' + type + '"]',
            getAttrs: (element) => ({
              id: crypto.randomUUID(),
              expression: element.getAttribute('data-expression') ?? '',
              action: element.getAttribute('data-action') ?? '',
              label: element.getAttribute('data-label') ?? '',
            }),
          },
        ];
      },
      renderHTML({ node }) {
        return [
          'span',
          {
            'data-ms-inline': type,
            'data-expression': node.attrs['expression'],
            'data-action': node.attrs['action'],
            'data-label': node.attrs['label'],
          },
          type === 'inlineFormula'
            ? '{{= ' + node.attrs['expression'] + ' }}'
            : '[Action: ' + node.attrs['label'] + ']',
        ];
      },
      addNodeView() {
        return ({ node }) => {
          const dom = document.createElement(type === 'inlineButton' ? 'button' : 'span');
          dom.contentEditable = 'false';
          dom.className = 'inline-document-atom ' + type;
          dom.dataset['atomId'] = String(node.attrs['id']);
          let current = node;
          const refresh = () => {
            const state = runtime();
            if (type === 'inlineFormula') {
              try {
                const value = formula(String(current.attrs['expression']), {
                  property: state.property,
                  now: formulaClockNow(),
                });
                dom.textContent = formatFormula(value) || '∅';
                dom.title = String(current.attrs['expression']);
                dom.removeAttribute('data-error');
              } catch (e) {
                dom.textContent = 'Formula error';
                dom.title = (e as Error).message;
                dom.dataset['error'] = 'true';
              }
            } else {
              const action = state.actionState(String(current.attrs['action']));
              dom.textContent = String(current.attrs['label'] || action.label);
              (dom as HTMLButtonElement).type = 'button';
              (dom as HTMLButtonElement).disabled = action.disabled;
              dom.title = action.hint ?? action.label;
            }
          };
          const click = (event: Event) => {
            if (type !== 'inlineButton') return;
            event.preventDefault();
            event.stopPropagation();
            if (runtime().actionState(String(current.attrs['action'])).disabled) return;
            void runtime().action(String(current.attrs['action']));
          };
          dom.addEventListener('click', click);
          refreshers.add(refresh);
          refresh();
          return {
            dom,
            update(next) {
              if (next.type.name !== type) return false;
              current = next;
              refresh();
              return true;
            },
            ignoreMutation: () => true,
            stopEvent: (event) => type === 'inlineButton' && event.type === 'click',
            destroy() {
              refreshers.delete(refresh);
              dom.removeEventListener('click', click);
            },
          };
        };
      },
    }),
  );
}
