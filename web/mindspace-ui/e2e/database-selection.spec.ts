import { expect, test, type Page } from '@playwright/test';
import { newDatabase, newRow, serializeDatabase } from '../src/app/mindspace/lib/database';

async function openPlaces(page: Page, mobile: boolean) {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.setViewportSize(mobile ? { width: 360, height: 800 } : { width: 1440, height: 1000 });
  const db = newDatabase('Places');
  const name = db.properties[0]!.id;
  db.properties.push({ id: 'cost', name: 'Cost', type: 'number' });
  for (const [title, cost] of [['Srinagar', 100], ['Leh', 40]] as const) {
    const row = newRow(db);
    row.values = { [name]: title, cost };
    db.rows.push(row);
  }
  const original = serializeDatabase(db);
  const files = new Map([['Welcome.md', '# Welcome'], ['Places.database.json', original]]);
  const writes: string[] = [];
  await page.route('**/api/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/auth/ready') return route.fulfill({ json: { enabled: false, ready: false } });
    if (url.pathname === '/api/session') return route.fulfill({ json: { name: 'Test', isAdmin: true } });
    if (url.pathname === '/api/vaults')
      return route.fulfill({ json: [{ id: 'test', name: 'Explore', displayName: 'Explore', revision: 1, files: files.size }] });
    if (url.pathname === '/api/vault/snapshot')
      return route.fulfill({
        json: {
          id: 'test', name: 'Explore', revision: 1,
          files: [...files].map(([path, text]) => ({ path, text, revision: 1, kind: 'file', size: text.length })),
        },
      });
    if (url.pathname === '/api/vault/changes') return route.fulfill({ json: { revision: 1, reset: false, files: [] } });
    if (url.pathname === '/api/vault/file') {
      writes.push(url.searchParams.get('path') ?? '');
      return route.fulfill({ json: { path: url.searchParams.get('path'), revision: 2 } });
    }
    return route.fulfill({ json: {} });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Use a server token', exact: true }).click();
  if (mobile) {
    await page.getByTestId('server-url').fill('http://127.0.0.1:4321');
    await page.getByTestId('access-token').fill('test');
    await page.getByTestId('save-setup').click();
    await page.getByTestId('open-drawer').click();
    await page.locator('[data-testid="tree-item"][data-path="Places.database.json"]').click();
  } else {
    await page.getByPlaceholder('Server token').fill('test');
    await page.getByRole('button', { name: 'Open server vault', exact: true }).click();
    await page.locator('app-explorer [data-path="Places.database.json"]').click();
  }
  return { writes, original };
}

for (const mobile of [false, true]) {
  test(`database selection copies rows without saving ${mobile ? 'phone' : 'desktop'}`, async ({ page }) => {
    const a = await openPlaces(page, mobile);
    const table = page.getByTestId('database-table');
    await expect(table).toBeVisible();
    if (mobile) await page.getByRole('checkbox', { name: 'Select record Srinagar', exact: true }).check();
    else {
      await table.focus();
      await table.press('ArrowDown');
    }
    await expect(page.getByTestId('selection-status')).toHaveText('1 selected');
    await page.locator('summary[aria-label="Database actions"]').click();
    await page.getByTestId('copy-selected').click();
    await expect(page.getByTestId('selection-status')).toHaveText('Copied 1 records');
    await page.locator('summary[aria-label="Database actions"]').click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain('Srinagar');
    expect(copied).not.toContain('Leh');
    expect(a.writes).toEqual([]);
    await page.screenshot({
      path: `../../docs/screenshots/database-selection-${mobile ? 'mobile' : 'desktop'}.png`,
      fullPage: true,
    });
  });
}
