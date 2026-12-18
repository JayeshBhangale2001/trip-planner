import { test, expect, type Page } from '@playwright/test';
import { setup } from './helpers/composition';
import type { AppComposition } from '../src/app/mindspace/lib/app-composition';
const source = 'Apps/Expenses/Transactions.database.json';
function configure(app: AppComposition, db: any) {
  db.properties.find((p: any) => p.id === 'notes').contentFormat = 'markdown';
  if (app.actions.save.kind === 'save-record')
    app.actions.save.fields.find((f) => f.property === 'notes')!.required = true;
  const walk = (n: any) => {
    if (n.id === 'entries') n.props.fields += ',notes';
    Object.values(n.slots ?? {})
      .flat()
      .forEach(walk);
  };
  app.screens.forEach((s) => walk(s.root));
}
async function fill(page: Page) {
  await page.getByLabel('Description', { exact: true }).fill('Training notes');
  await page.getByLabel('Amount', { exact: true }).fill('20');
  await page.getByLabel('Category', { exact: true }).selectOption('Health');
}
for (const mobile of [false, true]) {
  const device = mobile ? 'mobile' : 'desktop';
  test(`rich native fields visual/source/save/detail/undo ${device}`, async ({ page }) => {
    const s = await setup(page, mobile, false, true, 'expenses', configure);
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await fill(page);
    const field = page.getByRole('region', { name: 'Notes', exact: true });
    const editor = page.getByRole('textbox', { name: 'Notes rich text', exact: true });
    await editor.fill('Steady progress');
    await editor.selectText();
    await field.getByRole('button', { name: 'Bold', exact: true }).click();
    await expect(editor.locator('strong')).toHaveText('Steady progress');
    await field.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `../../docs/screenshots/app-rich-editor-${device}.png` });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await field.getByRole('button', { name: 'Source', exact: true }).click();
    const markdown = page.getByLabel('Notes Markdown', { exact: true });
    await expect(markdown).toHaveValue('**Steady progress**');
    const exact =
      '# Training\n\n**Steady progress**\n\n- [x] Walk\n\n[Example](https://example.com)\n';
    await markdown.fill(exact);
    await field.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(field.locator('.rich-value strong')).toHaveText('Steady progress');
    await field.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `../../docs/screenshots/app-rich-field-${device}.png` });
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(page.getByLabel('Description', { exact: true })).toHaveValue('');
    expect(JSON.parse(s.files.get(source)!).rows[0].values.notes).toBe(exact);
    await expect(page.locator('[data-app-node="entries"] strong')).toHaveText('Steady progress');
    await page.getByRole('button', { name: 'Details', exact: true }).click();
    await page
      .getByLabel('Transaction', { exact: true })
      .selectOption(JSON.parse(s.files.get(source)!).rows[0].id);
    await expect(page.locator('[data-app-node="detail"] strong')).toHaveText('Steady progress');
    await page.screenshot({ path: `../../docs/screenshots/app-rich-detail-${device}.png` });
    await page.getByRole('button', { name: 'Undo last change', exact: true }).click();
    await expect.poll(() => JSON.parse(s.files.get(source)!).rows.length).toBe(0);
  });
  test(`rich fields preserve advanced source, reject empty/oversize, and render inertly ${device}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile, false, true, 'expenses', configure);
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await fill(page);
    const field = page.getByRole('region', { name: 'Notes', exact: true });
    await field.getByRole('button', { name: 'Source', exact: true }).click();
    const input = page.getByLabel('Notes Markdown', { exact: true });
    await input.fill('** **');
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(page.getByText('Notes is required.', { exact: true })).toBeVisible();
    await input.fill('x'.repeat(10001));
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(
      page.getByText('Notes: enter text up to 10,000 characters.', { exact: true }),
    ).toBeVisible();
    const advanced =
      '<script>window.richRan=true</script>\n\n![Photo](https://invalid.example/photo.jpg)\n\n[[Target]]\n\n| A | B |\n|---|---|\n| 1 | 2 |\n';
    await input.fill(advanced);
    await expect(field.getByRole('button', { name: 'Visual', exact: true })).toBeDisabled();
    await field.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(field.locator('table')).toHaveCount(1);
    await expect(field.locator('img,script,iframe')).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).richRan)).toBeUndefined();
    await field.getByRole('button', { name: 'Source', exact: true }).click();
    await expect(input).toHaveValue(advanced);
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(page.getByLabel('Description', { exact: true })).toHaveValue('');
    expect(JSON.parse(s.files.get(source)!).rows[0].values.notes).toBe(advanced);
  });
  test(`rich drafts survive reload and stale source ${device}`, async ({ page }) => {
    const s = await setup(page, mobile, false, true, 'expenses', configure);
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await fill(page);
    const field = page.getByRole('region', { name: 'Notes', exact: true });
    await field.getByRole('button', { name: 'Source', exact: true }).click();
    const value = '**Keep exactly**\n\n[[Advanced]]\n';
    await page.getByLabel('Notes Markdown', { exact: true }).fill(value);
    await page.reload();
    await expect(page.getByLabel('Notes Markdown', { exact: true })).toHaveValue(value);
    s.save(source, s.files.get(source)!);
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(page.getByRole('alert').last()).toContainText('Database changed');
    await expect(page.getByLabel('Notes Markdown', { exact: true })).toHaveValue(value);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Notes rich text', exact: true })).toBeEmpty();
    expect(JSON.parse(s.files.get(source)!).rows).toHaveLength(0);
  });
  test(`read-only rich fields cannot edit or save ${device}`, async ({ page }) => {
    const s = await setup(page, mobile, true, true, 'expenses', configure);
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    const field = page.getByRole('region', { name: 'Notes', exact: true });
    await expect(field.getByRole('button', { name: 'Bold', exact: true })).toBeDisabled();
    await expect(
      page.getByRole('textbox', { name: 'Notes rich text', exact: true }),
    ).toHaveAttribute('contenteditable', 'false');
    await field.getByRole('button', { name: 'Source', exact: true }).click();
    await expect(page.getByLabel('Notes Markdown', { exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Save record', exact: true })).toBeDisabled();
    expect(s.writes).toEqual([]);
  });
  test(`saved rich links resolve vault destinations without browser-relative navigation ${device}`, async ({
    page,
  }) => {
    await setup(page, mobile, false, true, 'expenses', (app, db) => {
      configure(app, db);
      db.rows = [
        {
          id: 'linked',
          created: '2026-11-28',
          updated: '2026-11-28',
          values: {
            name: 'Links',
            currency: 'INR',
            notes: '[Missing](missing.md) [Welcome](<../../My Note.md>)',
          },
        },
      ];
      return [{ path: 'My Note.md', text: '# A note with spaces' }];
    });
    await page.getByRole('button', { name: 'Details', exact: true }).click();
    await page.getByLabel('Transaction', { exact: true }).selectOption('linked');
    await page.getByRole('link', { name: 'Missing', exact: true }).click();
    await expect(
      page.getByText('Open this link from a saved view with an available vault destination.', {
        exact: true,
      }),
    ).toBeVisible();
    await page.getByRole('link', { name: 'Welcome', exact: true }).click();
    await expect(page).toHaveURL(/\/My%20Note\.md$/);
  });
}
