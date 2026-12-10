import { describe, expect, it } from 'vitest';
import { previewText } from './palette-preview';

describe('previewText', () => {
  it('drops front matter and keeps the first lines', () => {
    expect(previewText('---\nicon: 🥗\n---\n# Welcome\n\nA note.')).toBe('Welcome\nA note.');
  });

  it('returns nothing for an empty note', () => {
    expect(previewText('---\ntitle: x\n---\n')).toBe('');
  });
});