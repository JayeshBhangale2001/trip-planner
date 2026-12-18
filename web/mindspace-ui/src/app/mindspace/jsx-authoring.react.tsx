import * as React from 'react';
import {
  COMPONENT_CATALOG,
  componentTemplateElements,
  editComponentTemplate,
  type TemplateElement,
} from './lib/component-template';
import { Button, Input, Surface } from './ui';

export function JsxAuthoring({
  source,
  disabled,
  properties,
  actions,
  change,
}: {
  source: string;
  disabled: boolean;
  properties: string[];
  actions: { id: string; label: string }[];
  change: (source: string) => void;
}) {
  const [selected, setSelected] = React.useState(0);
  const [insert, setInsert] = React.useState('Card');
  const [error, setError] = React.useState('');
  const scope = React.useId();
  let elements: TemplateElement[] = [],
    parseError = '';
  try {
    elements = componentTemplateElements(source);
  } catch (e) {
    parseError = (e as Error).message;
  }
  const index = Math.max(0, Math.min(selected, elements.length - 1));
  const element = elements[index];
  const entry = COMPONENT_CATALOG.find((item) => item.tag === element?.tag);
  const update = (property: string, value?: string) => {
    try {
      change(editComponentTemplate(source, index, property, value));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <Surface className="ms-stack">
      <details>
        <summary>Component palette and visual properties</summary>
        <div className="ms-stack" style={{ paddingTop: 12 }}>
          <p className="ms-muted">
            These controls edit your JSX draft. Publishing still uses the existing version and
            revision checks. Inserted examples may need property, action or asset paths adjusted.
          </p>
          <label className="ms-field">
            Insert component type
            <select
              className="ms-input"
              aria-label="Insert component type"
              value={insert}
              disabled={disabled}
              onChange={(e) => setInsert(e.target.value)}
            >
              {COMPONENT_CATALOG.map((item) => (
                <option key={item.tag} value={item.tag}>
                  {item.tag}
                </option>
              ))}
            </select>
          </label>
          <Button
            variant="outline"
            disabled={disabled || !!parseError}
            onClick={() => {
              const snippet = COMPONENT_CATALOG.find((item) => item.tag === insert)?.example;
              if (!snippet) return;
              change(source + (source.endsWith('\n') || !source ? '' : '\n') + snippet);
              setSelected(elements.length);
              setError('');
            }}
          >
            Insert JSX component
          </Button>
          {parseError && (
            <p role="note" className="ms-muted">
              Fix the JSX source to use visual editing. Your draft is unchanged. {parseError}
            </p>
          )}
          {!!elements.length && (
            <>
              <label className="ms-field">
                JSX element
                <select
                  className="ms-input"
                  aria-label="JSX element"
                  value={index}
                  disabled={disabled}
                  onChange={(e) => {
                    setSelected(Number(e.target.value));
                    setError('');
                  }}
                >
                  {elements.map((item, i) => (
                    <option key={i} value={i}>
                      {i + 1} · {item.tag}
                    </option>
                  ))}
                </select>
              </label>
              <p className="ms-muted">{entry?.notes}</p>
              {entry?.props.map((prop) => {
                const choices =
                  prop.choices ??
                  (prop.kind === 'property'
                    ? properties
                    : prop.kind === 'action' && actions.length
                      ? actions.map((action) => action.id)
                      : undefined);
                const value = element.attrs[prop.name] ?? '';
                return (
                  <div key={prop.name} className="ms-field">
                    <label className="ms-label" htmlFor={scope + '-jsx-prop-' + prop.name}>
                      {prop.name}
                      {prop.required ? ' (required)' : ''}
                    </label>
                    {choices ? (
                      <select
                        id={scope + '-jsx-prop-' + prop.name}
                        className="ms-input"
                        aria-label={'JSX ' + prop.name}
                        value={value}
                        disabled={disabled}
                        onChange={(e) => update(prop.name, e.target.value || undefined)}
                      >
                        <option value="">Default / unset</option>
                        {value && !choices.includes(value) && (
                          <option value={value}>{value} (current)</option>
                        )}
                        {choices.map((choice) => (
                          <option key={choice} value={choice}>
                            {prop.kind === 'action'
                              ? (actions.find((action) => action.id === choice)?.label ?? choice)
                              : choice}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <Input
                        id={scope + '-jsx-prop-' + prop.name}
                        aria-label={'JSX ' + prop.name}
                        value={value}
                        disabled={disabled}
                        onChange={(e) => update(prop.name, e.target.value || undefined)}
                      />
                    )}
                  </div>
                );
              })}
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
      </details>
    </Surface>
  );
}
