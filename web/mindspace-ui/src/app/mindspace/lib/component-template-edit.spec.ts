import { describe, expect, it } from 'vitest';
import {
  COMPONENT_CATALOG,
  COMPONENT_TAGS,
  componentTemplateElements,
  editComponentTemplate,
  parseComponentTemplate,
} from './component-template';

describe('shared component catalogue and visual source edits', () => {
  it('has valid insertion examples and typed choices for every tag', () => {
    expect(COMPONENT_CATALOG.map((item) => item.tag)).toEqual([...COMPONENT_TAGS]);
    for (const item of COMPONENT_CATALOG) {
      expect(item.example).toBeTruthy();
      expect(parseComponentTemplate(item.example!)[0].tag).toBe(item.tag);
    }
    expect(
      COMPONENT_CATALOG.find((item) => item.tag === 'Button')!.props.find(
        (prop) => prop.name === 'variant',
      )!.choices,
    ).toContain('outline');
  });
  it('edits only the selected opening tag and preserves formulas, children and surrounding text', () => {
    const source =
      'Before\n<Card><Button action="save">Save {prop("Title")}</Button><Button action="other">Other</Button></Card>\nAfter';
    const elements = componentTemplateElements(source);
    expect(elements.map((item) => item.tag)).toEqual(['Card', 'Button', 'Button']);
    const next = editComponentTemplate(source, 2, 'variant', 'outline');
    expect(next).toBe(
      source.replace('<Button action="other">', '<Button action="other" variant="outline">'),
    );
    expect(editComponentTemplate(next, 2, 'variant')).toBe(source);
  });
  it('preserves self-closing structure and safely quotes literal values', () => {
    const source = '<Image src="Assets/a.jpg" alt="Before"/>';
    const next = editComponentTemplate(source, 0, 'alt', 'A "quiet" place');
    expect(parseComponentTemplate(next)[0].attrs!['alt']).toBe('A "quiet" place');
    expect(next.endsWith('/>')).toBe(true);
    expect(() => editComponentTemplate(source, 0, 'alt', `Both " and '`)).toThrow('both quote');
  });
  it('rejects executable attributes, wrong-tag choices, invalid indices and unsupported variants', () => {
    for (const [index, property, value] of [
      [-1, 'variant', 'outline'],
      [1.5, 'variant', 'outline'],
      [0, 'onClick', 'steal()'],
      [0, 'variant', 'sparkly'],
    ] as const)
      expect(() =>
        editComponentTemplate('<Button action="save"/>', index, property, value),
      ).toThrow();
    expect(() => parseComponentTemplate('<Card variant="outline"/>')).toThrow('Unsupported');
    expect(() => parseComponentTemplate('<Button action="save" size="huge"/>')).toThrow(
      'Unsupported',
    );
    expect(() => editComponentTemplate('<Card>', 0, 'label', 'Lost')).toThrow();
  });
});
