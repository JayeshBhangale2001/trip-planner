import { test, expect, type Page } from '@playwright/test';
import { setup } from './helpers/composition';
import type { AppComposition, AppNode } from '../src/app/mindspace/lib/app-composition';
import type { RecordLayout } from '../src/app/mindspace/lib/app-record-layout';
const source = 'Apps/Expenses/Transactions.database.json';
const formLayout: RecordLayout = {
  columns: 3,
  sections: [
    {
      id: 'about',
      title: 'About this entry',
      description: 'A reusable form, arranged for your workflow.',
      fields: [
        {
          property: 'name',
          label: 'Entry title',
          span: 2,
          help: 'Describe what you want to remember.',
        },
        { property: 'date', label: 'Recorded on' },
      ],
    },
    {
      id: 'money',
      title: 'Amounts and category',
      fields: [
        {
          property: 'amount',
          label: 'Cost',
          help: 'Totals are calculated by the native database.',
        },
        { property: 'fee' },
        { property: 'currency' },
        { property: 'category' },
        { property: 'paid' },
      ],
    },
    {
      id: 'notes',
      title: 'Your notes',
      fields: [{ property: 'notes', label: 'Journal', span: 3 }],
    },
  ],
};
const viewLayout: RecordLayout = {
  columns: 2,
  sections: [
    {
      id: 'summary',
      title: 'At a glance',
      fields: [
        { property: 'name', label: 'Entry' },
        { property: 'total', label: 'Calculated total', help: 'Amount plus fee.' },
      ],
    },
    {
      id: 'journal',
      title: 'Journal detail',
      fields: [{ property: 'notes', label: 'Notes to keep', span: 2 }],
    },
  ],
};
function configure(app: AppComposition, db: any) {
  db.properties.find((p: any) => p.id === 'notes').contentFormat = 'markdown';
  app.variants['entry-layout'] = {
    base: 'ui.record-form',
    props: { action: 'save' },
    recordLayout: structuredClone(formLayout),
  };
  const walk = (n: AppNode) => {
    if (n.id === 'entry-form') n.component = 'entry-layout';
    if (n.id === 'entries') {
      n.props!.fields = '';
      n.recordLayout = structuredClone(viewLayout);
    }
    if (n.id === 'detail' || n.id === 'recent') n.recordLayout = structuredClone(viewLayout);
    Object.values(n.slots ?? {})
      .flat()
      .forEach(walk);
  };
  app.screens.forEach((s) => walk(s.root));
}
async function fill(page: Page) {
  await page.getByLabel('Entry title', { exact: true }).fill('Recovery walk');
  await page.getByLabel('Cost', { exact: true }).fill('20');
  await page.getByLabel('Fee', { exact: true }).fill('2');
  await page.getByLabel('Category', { exact: true }).selectOption('Health');
  await page
    .getByRole('region', { name: 'Journal', exact: true })
    .getByRole('button', { name: 'Source', exact: true })
    .click();
  await page
    .getByLabel('Journal Markdown', { exact: true })
    .fill('**Felt better**\n\n- A gentle pace\n');
}
for (const mobile of [false, true]) {
  const device = mobile ? 'mobile' : 'desktop';
  test(`native form sections render responsive slots and save table/detail/list layouts ${device}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile, false, true, 'expenses', configure);
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await expect(page.getByRole('group', { name: 'About this entry', exact: true })).toBeVisible();
    await expect(
      page.getByText('Describe what you want to remember.', { exact: true }),
    ).toBeVisible();
    const grid = page
      .getByRole('group', { name: 'About this entry', exact: true })
      .locator('.record-slot-grid');
    expect(
      (await grid.evaluate((e) => getComputedStyle(e).gridTemplateColumns)).split(' ').length,
    ).toBe(mobile ? 1 : 3);
    await fill(page);
    await page
      .getByRole('group', { name: 'Amounts and category', exact: true })
      .scrollIntoViewIfNeeded();
    await page.screenshot({ path: `../../docs/screenshots/app-record-layout-form-${device}.png` });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(page.getByLabel('Entry title', { exact: true })).toHaveValue('');
    const row = JSON.parse(s.files.get(source)!).rows[0];
    expect(row.values).toMatchObject({
      name: 'Recovery walk',
      amount: 20,
      fee: 2,
      notes: '**Felt better**\n\n- A gentle pace\n',
    });
    const table = page.locator('[data-app-node="entries"]');
    await expect(
      table.getByRole('columnheader', { name: 'At a glance', exact: true }),
    ).toHaveAttribute('colspan', '2');
    await expect(
      table.getByRole('columnheader', { name: 'Calculated total Amount plus fee.', exact: true }),
    ).toBeVisible();
    await expect(table.locator('strong')).toHaveText('Felt better');
    await page.getByRole('button', { name: 'Details', exact: true }).click();
    await page.getByLabel('Transaction', { exact: true }).selectOption(row.id);
    const detail = page.locator('[data-app-node="detail"]');
    await expect(detail.getByRole('heading', { name: 'At a glance', exact: true })).toBeVisible();
    await expect(detail.locator('[data-record-field="total"]')).toContainText('22');
    await expect(detail.locator('[data-record-field="notes"] strong')).toHaveText('Felt better');
    await page.locator('app-composition header').scrollIntoViewIfNeeded();
    await page.screenshot({
      path: `../../docs/screenshots/app-record-layout-detail-${device}.png`,
    });
    await page.getByRole('button', { name: 'Overview', exact: true }).click();
    await expect(
      page.locator('[data-app-node="recent"] [data-record-field="total"]'),
    ).toContainText('22');
    await page.getByRole('button', { name: 'Undo last change', exact: true }).click();
    await expect.poll(() => JSON.parse(s.files.get(source)!).rows.length).toBe(0);
  });
  test(`layout inspector validates, publishes independent overrides and resets inheritance ${device}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile, false, true, 'expenses', configure);
    await page.getByRole('button', { name: 'App builder', exact: true }).click();
    await page
      .getByRole('combobox', { name: 'Component instance', exact: true })
      .selectOption('entry-form');
    const input = page.getByLabel('Record layout (JSON)', { exact: true });
    await input.fill(
      JSON.stringify({ columns: 1, sections: [{ id: 'bad', fields: [{ property: 'name' }] }] }),
    );
    await page.getByRole('button', { name: 'Apply instance overrides', exact: true }).click();
    await expect(page.getByRole('alert').last()).toContainText('every declared action field');
    expect(s.writes).toHaveLength(0);
    const override = structuredClone(formLayout);
    override.columns = 2;
    override.sections[0].title = 'My personal entry';
    override.sections[2].fields[0].span = 2;
    await input.fill(JSON.stringify(override));
    await page.getByRole('button', { name: 'Apply instance overrides', exact: true }).click();
    await page.getByRole('button', { name: 'Publish app', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Publish app', exact: true })).toBeDisabled();
    const stored = JSON.parse(s.files.get('Mindspace.app.json')!);
    expect(stored.variants['entry-layout'].recordLayout).toEqual(formLayout);
    expect(JSON.stringify(stored)).toContain('My personal entry');
    await input.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: `../../docs/screenshots/app-record-layout-builder-${device}.png`,
    });
    await page.getByRole('button', { name: 'Reset properties and JSX', exact: true }).click();
    await expect(input).toHaveValue('');
    await page.getByRole('button', { name: 'Publish app', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Publish app', exact: true })).toBeDisabled();
    expect(JSON.stringify(JSON.parse(s.files.get('Mindspace.app.json')!))).not.toContain(
      'My personal entry',
    );
  });
  test(`layout forms retain native drafts and protect changed sources ${device}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile, false, true, 'expenses', configure);
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await fill(page);
    await page.reload();
    await expect(page.getByLabel('Entry title', { exact: true })).toHaveValue('Recovery walk');
    await page
      .getByRole('region', { name: 'Journal', exact: true })
      .getByRole('button', { name: 'Source', exact: true })
      .click();
    await expect(page.getByLabel('Journal Markdown', { exact: true })).toHaveValue(
      '**Felt better**\n\n- A gentle pace\n',
    );
    s.save(source, s.files.get(source)!);
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(page.getByRole('alert').last()).toContainText('Database changed');
    await expect(page.getByLabel('Entry title', { exact: true })).toHaveValue('Recovery walk');
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect.poll(() => JSON.parse(s.files.get(source)!).rows.length).toBe(0);
  });
  test(`readers can inspect layout metadata without changing source or records ${device}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile, true, true, 'expenses', configure);
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await expect(page.getByLabel('Entry title', { exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Save record', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'App builder', exact: true }).click();
    await page
      .getByRole('combobox', { name: 'Component instance', exact: true })
      .selectOption('entry-form');
    await expect(page.getByLabel('Record layout (JSON)', { exact: true })).toBeDisabled();
    expect(s.writes).toHaveLength(0);
  });
  test(`native relation and file editors keep their capabilities inside field slots ${device}`, async ({
    page,
  }) => {
    const target = 'App/People.database.json';
    const s = await setup(page, mobile, false, true, 'expenses', (app, db) => {
      configure(app, db);
      db.properties.push(
        { id: 'people', name: 'People', type: 'relation', database: target },
        { id: 'evidence', name: 'Evidence', type: 'files' },
      );
      app.queries.people = { path: target, limit: 25 };
      if (app.actions.save.kind !== 'save-record') throw Error('fixture');
      app.actions.save.fields.push(
        { property: 'people', query: 'people', maxItems: 1, required: true },
        {
          property: 'evidence',
          folder: 'Assets',
          extensions: ['.txt'],
          maxItems: 1,
          required: true,
        },
      );
      app.variants['entry-layout'].recordLayout!.sections.push({
        id: 'context',
        title: 'Supporting context',
        fields: [
          { property: 'people', label: 'Contacts', span: 3 },
          { property: 'evidence', label: 'Attachments', span: 3 },
        ],
      });
      return [
        {
          path: target,
          text: JSON.stringify({
            version: 1,
            name: 'People',
            properties: [{ id: 'name', name: 'Name', type: 'title' }],
            rows: [
              { id: 'ada', values: { name: 'Ada' }, created: '2026-11-29', updated: '2026-11-29' },
            ],
            views: [
              { id: 'all', name: 'All', type: 'table', filters: [], filterMode: 'and', sorts: [] },
            ],
            templates: [],
          }),
        },
        { path: 'Assets/evidence.txt', text: 'Supporting context' },
      ];
    });
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await fill(page);
    await page.getByRole('checkbox', { name: 'Select Ada', exact: true }).check();
    await page.getByRole('checkbox', { name: 'Select evidence.txt', exact: true }).check();
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(page.getByLabel('Entry title', { exact: true })).toHaveValue('');
    expect(JSON.parse(s.files.get(source)!).rows[0].values).toMatchObject({
      people: ['ada'],
      evidence: ['Assets/evidence.txt'],
    });
    await page.getByRole('button', { name: 'Undo last change', exact: true }).click();
    await expect.poll(() => JSON.parse(s.files.get(source)!).rows.length).toBe(0);
    expect(s.files.has('Assets/evidence.txt')).toBe(true);
  });
}
