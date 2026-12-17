import { test, expect, type Page } from '@playwright/test';
import { setup } from './helpers/composition';
import type { AppComposition } from '../src/app/mindspace/lib/app-composition';
const source = 'Apps/Expenses/Transactions.database.json';
function configure(app: AppComposition, db: any, seed = false) {
  db.properties.push({ id: 'receipts', name: 'Receipts', type: 'files' });
  if (app.actions.save.kind !== 'save-record') throw Error('fixture');
  app.actions.save.fields.push({
    property: 'receipts',
    folder: 'Assets/Receipts',
    extensions: ['.pdf', '.txt'],
    maxBytes: 1024,
    maxItems: 2,
    required: true,
  });
  const walk = (n: any) => {
    if (n.id === 'entries') n.props.fields += ',receipts';
    Object.values(n.slots ?? {})
      .flat()
      .forEach(walk);
  };
  app.screens.forEach((s) => walk(s.root));
  if (seed)
    db.rows = [
      {
        id: 'existing',
        created: '2026-11-28',
        updated: '2026-11-28',
        values: {
          name: 'Existing receipt',
          date: '2026-11-28',
          amount: 20,
          fee: 0,
          currency: 'INR',
          category: 'Food',
          paid: false,
          notes: '',
          receipts: ['Assets/Receipts/train.pdf'],
        },
      },
    ];
  return [
    { path: 'Assets/Receipts/train.pdf', text: 'PDF fixture' },
    { path: 'Assets/Receipts/note.txt', text: 'Note fixture' },
    { path: 'Assets/Receipts/bad.exe', text: 'Wrong type' },
    { path: 'Assets/Other/private.pdf', text: 'Wrong folder' },
  ];
}
async function fill(page: Page) {
  await page.getByLabel('Description', { exact: true }).fill('Lunch');
  await page.getByLabel('Amount', { exact: true }).fill('20');
  await page.getByLabel('Category', { exact: true }).selectOption('Food');
}
for (const mobile of [false, true]) {
  const device = mobile ? 'mobile' : 'desktop';
  test(`files field selects native paths and saved views download with undo ${device}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile, false, true, 'expenses', configure);
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await fill(page);
    await expect(page.getByRole('checkbox', { name: 'Select bad.exe', exact: true })).toHaveCount(
      0,
    );
    await page.getByLabel('Search Receipts', { exact: true }).fill('TRAIN');
    await page.getByRole('checkbox', { name: 'Select train.pdf', exact: true }).check();
    await page
      .getByRole('region', { name: 'Receipts files', exact: true })
      .scrollIntoViewIfNeeded();
    await page.screenshot({ path: `../../docs/screenshots/app-files-picker-${device}.png` });
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(page.getByLabel('Description', { exact: true })).toHaveValue('');
    expect(JSON.parse(s.files.get(source)!).rows[0].values.receipts).toEqual([
      'Assets/Receipts/train.pdf',
    ]);
    await page.getByRole('button', { name: 'Details', exact: true }).click();
    await page
      .getByLabel('Transaction', { exact: true })
      .selectOption(JSON.parse(s.files.get(source)!).rows[0].id);
    const downloaded = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download train.pdf', exact: true }).click();
    expect((await downloaded).suggestedFilename()).toBe('train.pdf');
    await page.locator('app-composition header').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `../../docs/screenshots/app-files-detail-${device}.png` });
    await page.getByRole('button', { name: 'Undo last change', exact: true }).click();
    await expect(page.locator('[data-app-node="detail"]')).toContainText(
      'Choose an available record.',
    );
    expect(s.files.has('Assets/Receipts/train.pdf')).toBe(true);
  });
  test(`upload retries reuse one file and guard cancellation ${device}`, async ({ page }) => {
    const s = await setup(page, mobile, false, true, 'expenses', configure);
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await fill(page);
    const release = s.holdUpload();
    s.loseUpload();
    await page
      .getByLabel('Upload Receipts', { exact: true })
      .setInputFiles({
        name: 'uploaded.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('Uploaded PDF fixture'),
      });
    await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeDisabled();
    release();
    await page.getByRole('button', { name: 'Retry file upload', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Clear Receipts', exact: true })).toBeVisible();
    const uploaded = [...s.files.keys()].filter((path) => path.endsWith('-uploaded.pdf'));
    expect(uploaded).toHaveLength(1);
    expect(s.uploads()).toBe(2);
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(page.getByLabel('Description', { exact: true })).toHaveValue('');
    expect(JSON.parse(s.files.get(source)!).rows[0].values.receipts).toEqual(uploaded);
    await page.getByRole('button', { name: 'Undo last change', exact: true }).click();
    await expect(page.locator('[data-app-node="entries"]')).toContainText('No records');
    expect(s.files.has(uploaded[0])).toBe(true);
  });
  test(`file drafts survive reload and missing files preserve inputs ${device}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile, false, true, 'expenses', configure);
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await fill(page);
    await page.getByRole('checkbox', { name: 'Select train.pdf', exact: true }).check();
    await expect
      .poll(() =>
        page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('-form-')).length),
      )
      .toBe(1);
    await page.reload();
    await expect(
      page.getByRole('checkbox', { name: 'Select train.pdf', exact: true }),
    ).toBeChecked();
    s.files.delete('Assets/Receipts/train.pdf');
    await page.reload();
    await expect(page.getByText('train.pdf (unavailable)', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(page.getByRole('alert').last()).toContainText('unavailable');
    await expect(page.getByLabel('Description', { exact: true })).toHaveValue('Lunch');
    await page.getByRole('button', { name: 'Clear Receipts', exact: true }).click();
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(page.getByRole('alert').last()).toContainText('required');
    await page.getByRole('checkbox', { name: 'Select note.txt', exact: true }).check();
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(page.getByLabel('Description', { exact: true })).toHaveValue('');
  });
  test(`readers download existing file links but cannot upload ${device}`, async ({ page }) => {
    const s = await setup(page, mobile, true, true, 'expenses', (a, d) => configure(a, d, true));
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await expect(page.getByLabel('Upload Receipts', { exact: true })).toBeDisabled();
    await expect(page.getByLabel('Search Receipts', { exact: true })).toBeDisabled();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download train.pdf', exact: true }).click();
    expect((await download).suggestedFilename()).toBe('train.pdf');
    expect(s.writes).toEqual([]);
  });
}
