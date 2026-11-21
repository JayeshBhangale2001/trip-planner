import { it, expect } from 'vitest';
import { rewriteConnectedReferences } from './connected-references';
it('rewrites typed document/database references during file and folder moves only', () => {
  const source = JSON.stringify({
    bindings: { places: 'India/Places.database.json' },
    actions: [{ target: 'India/Places.database.json' }],
    blocks: [
      { type: 'link', url: 'India/Leh.md' },
      { type: 'html', source: 'India/Leh.md' },
      { type: 'paragraph', text: 'India/Leh.md' },
    ],
  });
  const next = JSON.parse(
    rewriteConnectedReferences('Trip.mindpage.json', source, 'India', 'Travel'),
  );
  expect(next.bindings.places).toBe('Travel/Places.database.json');
  expect(next.actions[0].target).toBe('Travel/Places.database.json');
  expect(next.blocks[0].url).toBe('Travel/Leh.md');
  expect(next.blocks[1].source).toBe('India/Leh.md');
  expect(next.blocks[2].text).toBe('India/Leh.md');
  const db = JSON.stringify({
    properties: [
      { id: 'doc', type: 'document' },
      { id: 'button', type: 'button', action: { page: 'India/Trip.mindpage.json' } },
    ],
    rows: [{ values: { doc: 'India/Details.mindpage.json' }, page: 'India/A.md' }],
  });
  const migrated = JSON.parse(
    rewriteConnectedReferences('Places.database.json', db, 'India', 'Travel'),
  );
  expect(migrated.rows[0].values.doc).toBe('Travel/Details.mindpage.json');
  expect(migrated.properties[1].action.page).toBe('Travel/Trip.mindpage.json');
});
it('preserves malformed and unrelated legacy content', () => {
  expect(rewriteConnectedReferences('X.mindpage.json', 'broken', 'A', 'B')).toBe('broken');
  const source = '{"text":"A/B.md"}';
  expect(rewriteConnectedReferences('X.mindpage.json', source, 'A', 'C')).toBe(source);
});
