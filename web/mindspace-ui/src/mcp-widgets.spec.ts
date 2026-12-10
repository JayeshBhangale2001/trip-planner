/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';

const root = path.resolve(process.cwd(), '../../tools/mcp-widgets/html');

function render(file: string, sample = '1') {
  const html = readFileSync(path.join(root, file), 'utf8');
  const dom = new JSDOM(html, {
    url: `http://widgets.test/${file}?sample=${sample}`,
    runScripts: 'dangerously',
    pretendToBeVisual: true,
  });
  return dom.window.document;
}

describe('MCP widget cards', () => {
  it('renders the logged food card with an undo action', () => {
    const document = render('log-food.html');
    const text = document.body.textContent ?? '';
    expect(text).toContain('Paneer');
    expect(text).toContain('318');
    expect(text).toContain('Undo');
    expect(document.querySelector('button.ghost')?.textContent).toBe('Undo');
  });

  it('renders choice buttons instead of guessing', () => {
    const document = render('log-food.html', 'choose');
    const text = document.body.textContent ?? '';
    expect(text).toContain('Nothing logged yet');
    expect(text).toContain('Paneer, raw');
    expect(text).toContain('Paneer bhurji');
    expect(document.querySelectorAll('button.choice').length).toBe(2);
  });

  it('renders the day ring, meals, and exercise', () => {
    const document = render('day.html');
    const text = document.body.textContent ?? '';
    expect(text).toContain('1,240');
    expect(text).toContain('Breakfast');
    expect(text).toContain('Walk');
  });

  it('renders a weight sparkline and a generic result', () => {
    expect(render('weight.html').querySelector('svg.spark')).toBeTruthy();
    const generic = render('generic.html');
    expect(generic.body.textContent).toContain('Open in Mindspace');
    expect(generic.body.textContent).toContain('Welcome.md');
  });
});
