import { type Page } from '@playwright/test';
import { newDatabase, newRow, serializeDatabase } from '../../src/app/mindspace/lib/database';
export async function designFixture(page: Page, mobile: boolean, dark = false) {
  await page.setViewportSize(mobile ? { width: 360, height: 800 } : { width: 1440, height: 1000 });
  await page.addInitScript((dark) => {
    localStorage.setItem('mindspace-theme', dark ? 'dark' : 'light');
  }, dark);
  const content =
    '---\nicon: "🚀"\ncover: "#e5e9df"\nstatus: "In progress"\n---\n# Product launch\n\nA shared place for the ideas, decisions, and small details that make a great launch.\n\n## This week\n\n- [x] Define the story\n- [ ] Polish the first experience\n- [ ] Share the launch checklist\n\n> [!tip] Keep it simple\n> A thoughtful experience starts with the essentials.\n\n## Useful links\n\n[[Launch projects.database.json|Launch projects]] · [[Research|Research notes]]\n';
  const db = newDatabase('Launch projects');
  db.properties.push(
    { id: 'owner', name: 'Owner', type: 'text' },
    { id: 'priority', name: 'Priority', type: 'select', options: ['High', 'Medium', 'Low'] },
    { id: 'hours', name: 'Hours', type: 'number' },
    { id: 'estimate', name: 'Estimate', type: 'formula', formula: 'prop("Hours") * 80' },
  );
  for (const [name, status, owner, priority, hours, date] of [
    ['Landing page', 'In progress', 'Alex', 'High', 12, '2026-11-20'],
    ['Customer interviews', 'Not started', 'Sam', 'Medium', 8, '2026-11-24'],
    ['Brand direction', 'Done', 'Jamie', 'High', 16, '2026-11-18'],
  ] as const) {
    const row = newRow(db);
    row.values[db.properties[0]!.id] = name;
    row.values[db.properties[1]!.id] = status;
    row.values[db.properties[2]!.id] = date;
    Object.assign(row.values, { owner, priority, hours });
    db.rows.push(row);
  }
  const files = new Map([
    ['Welcome.md', content],
    ['Research.md', '# Research notes\n\nA few useful observations.'],
    ['Launch projects.database.json', serializeDatabase(db)],
  ]);
  const writes: { path: string; text: string }[] = [];
  let revision = 1;
  await page.route('**/api/**', async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (url.pathname === '/api/session')
      return route.fulfill({ json: { name: 'Demo', isAdmin: true } });
    if (url.pathname === '/api/vaults')
      return route.fulfill({
        json: [{ id: 'design', name: 'Field Notes', revision, files: files.size }],
      });
    if (url.pathname === '/api/vault/snapshot')
      return route.fulfill({
        json: {
          id: 'design',
          name: 'Field Notes',
          revision,
          files: [...files].map(([path, text]) => ({
            path,
            text,
            revision,
            kind: 'file',
            size: text.length,
            updatedAt: '2026-11-18T00:00:00Z',
          })),
        },
      });
    if (url.pathname === '/api/vault/changes')
      return route.fulfill({ json: { revision, reset: false, files: [] } });
    if (url.pathname === '/api/vault/file' && request.method() === 'PUT') {
      const path = url.searchParams.get('path')!,
        text = request.postData() || '';
      files.set(path, text);
      writes.push({ path, text });
      revision++;
      return route.fulfill({ json: { path, revision } });
    }
    return route.fulfill({ json: {} });
  });
  page.on('pageerror', (error) => {
    throw error;
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Use a server token', exact: true }).click();
  if (mobile) {
    await page.getByTestId('server-url').fill('http://127.0.0.1:4321');
    await page.getByTestId('access-token').fill('test-token');
    await page.getByTestId('save-setup').click();
    await page.getByTestId('open-drawer').click();
    await page.locator('[data-testid="tree-item"][data-path="Welcome.md"]').click();
    await page.getByTestId('file-mode-edit').click();
  } else {
    await page.getByPlaceholder('Server token').fill('test-token');
    await page.getByRole('button', { name: 'Open server vault', exact: true }).click();
    await page.getByTestId('file-mode-edit').click();
  }
  return { files, writes };
}
export async function designDatabase(page: Page, mobile: boolean) {
  if (mobile) {
    await page.getByTestId('open-drawer').click();
    await page
      .locator('[data-testid="tree-item"][data-path="Launch projects.database.json"]')
      .click();
  } else
    await page
      .getByRole('treeitem', { name: 'Note Launch projects.database.json', exact: true })
      .click();
  await page.getByTestId('file-mode-edit').click();
}
