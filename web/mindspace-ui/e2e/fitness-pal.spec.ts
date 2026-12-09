import { test, expect, type Page } from '@playwright/test';
import { fitnessPalStarter, FITNESS_FILES, prepareSetGoals } from '../src/app/mindspace/lib/fitness-pal';

async function setupFitnessVault(page: Page, mobile: boolean, dark = false) {
  await page.setViewportSize(mobile ? { width: 360, height: 800 } : { width: 1440, height: 1000 });
  const starter = fitnessPalStarter([]);
  const files = new Map<string, string>(
    starter.operations.map((o) => [o.path, o.text] as [string, string]),
  );
  // Seed a realistic daily goal so the ring and macro progress bars render immediately
  const goalOp = prepareSetGoals(
    { goals: files.get(FITNESS_FILES.goals) },
    1,
    { date: '2026-01-01', calories: 2000, protein: 120, carbs: 250, fat: 60 },
    '2026-12-07T00:00:00.000Z',
  );
  files.set(FITNESS_FILES.goals, goalOp.text);

  const revisions = new Map([...files.keys()].map((p) => [p, 1]));
  let cursor = 1;
  let pending: object[] = [];
  const receipts = new Map<string, { before: Map<string, string | undefined> }>();

  const info = (path: string) => ({
    path,
    text: files.get(path),
    revision: revisions.get(path) ?? 1,
    kind: 'file',
    size: files.get(path)?.length ?? 0,
  });

  const save = (path: string, text: string) => {
    files.set(path, text);
    revisions.set(path, (revisions.get(path) ?? 0) + 1);
    cursor++;
    pending.push(info(path));
  };

  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const p = u.pathname;
    const v = { id: 'fitness', name: 'Fitness', revision: cursor, role: 'owner' };

    if (p === '/api/auth/status') return route.fulfill({ json: { enabled: false } });
    if (p === '/api/session') return route.fulfill({ json: { name: 'Jayesh', isAdmin: true } });
    if (p === '/api/vaults') return route.fulfill({ json: [{ ...v, files: files.size }] });
    if (p === '/api/vault/snapshot') {
      return route.fulfill({ json: { ...v, files: [...files.keys()].map(info) } });
    }
    if (p === '/api/vault/changes') {
      const delta = pending;
      pending = [];
      return route.fulfill({ json: { revision: cursor, reset: false, files: delta } });
    }
    if (p === '/api/vault/file' && req.method() === 'GET') {
      const path = u.searchParams.get('path')!;
      return route.fulfill({
        body: files.get(path) ?? '',
        headers: {
          'Content-Type': 'application/json',
          'X-Revision': String(revisions.get(path) ?? 1),
        },
      });
    }
    if (p === '/api/vault/commands/undo') {
      const key = u.searchParams.get('key')!;
      const r = receipts.get(key);
      if (r) {
        for (const [path, text] of r.before) if (text !== undefined) save(path, text);
      }
      return route.fulfill({ json: { key: 'undo-' + key } });
    }
    if (p === '/api/fitness/barcode/8901058000290') {
      return route.fulfill({
        json: {
          found: true,
          barcode: '8901058000290',
          attribution: 'Open Food Facts (ODbL)',
          product: {
            name: 'Masala Oats',
            brand: 'Saffola',
            source: 'off',
            sourceId: '8901058000290',
            basis: 'per_100_g',
            calories: 385,
            protein: 11.2,
            carbs: 66.5,
            fat: 7.4,
            servingLabel: '1 packet',
            servingGrams: 39,
          },
        },
      });
    }
    if (p === '/api/fitness/usda/search') {
      return route.fulfill({ json: { available: false, results: [] } });
    }
    if (p === '/api/vault/commands' && req.method() === 'POST') {
      const b = req.postDataJSON();
      if (receipts.has(b.key)) {
        return route.fulfill({ json: { key: b.key, replayed: true } });
      }
      const before = new Map<string, string | undefined>();
      for (const op of b.operations) {
        before.set(op.path, files.get(op.path));
        save(op.path, op.text);
      }
      receipts.set(b.key, { before });
      return route.fulfill({ json: { key: b.key, replayed: false } });
    }
    return route.fulfill({ json: {} });
  });

  if (dark) {
    await page.addInitScript(() => {
      localStorage.setItem('mindspace-fitness-pal-theme', 'dark');
    });
  } else {
    await page.addInitScript(() => {
      localStorage.setItem('mindspace-fitness-pal-theme', 'light');
    });
  }

  await page.goto('/v/Fitness');
  await page.getByRole('button', { name: 'Use a server token', exact: true }).click();
  if (mobile) {
    await page.getByTestId('server-url').fill('http://127.0.0.1:4323');
    await page.getByTestId('access-token').fill('test');
    await page.getByTestId('save-setup').click();
  } else {
    await page.getByPlaceholder('Server token').fill('test');
    await page.getByRole('button', { name: 'Open server vault', exact: true }).click();
  }

  await page.locator('#fitness-pal').waitFor();
}

test('Fitness Pal Dashboard, Diary, Serving Picker, and Progress work on 360x800 without overflow', async ({
  page,
}) => {
  await setupFitnessVault(page, true, false);

  await expect(page.getByTestId('fp-calories-card')).toBeVisible();
  await expect(page.getByTestId('fp-macros-card')).toBeVisible();
  await expect(page.getByTestId('fp-water-card')).toBeVisible();
  await expect(page.getByTestId('fp-steps-card')).toBeVisible();

  // Verify no horizontal scroll or clipped shell at 360px
  const overflow = await page.evaluate(() => {
    const shell = document.querySelector('#fitness-pal .fp-shell') as HTMLElement | null;
    return (
      document.documentElement.scrollWidth > document.documentElement.clientWidth ||
      (shell ? shell.scrollWidth > 360 : false)
    );
  });
  expect(overflow).toBe(false);

  // Add 250 ml water
  await page.getByRole('button', { name: 'Add 250 ml water (glass 1)' }).click();
  await expect(page.getByTestId('fp-water-card')).toContainText('1/8 glasses');

  const shotDir = process.env['FP_SCREENSHOT_DIR'];
  if (shotDir) await page.screenshot({ path: `${shotDir}/fp-dashboard-mobile-light.png` });

  // Open Add Food sheet -> Serving Picker -> add 2 rotis to Lunch
  await page.getByRole('button', { name: 'Add food' }).click();
  await page.getByTestId('fp-add-food-sheet').waitFor();
  await page.getByLabel('Search foods').fill('roti');
  await page.getByRole('button', { name: /Roti/i }).first().click();
  await page.getByTestId('fp-serving-picker').waitFor();
  await page.getByRole('button', { name: 'Increase quantity' }).click(); // 1 -> 1.5
  await page.getByRole('button', { name: 'Increase quantity' }).click(); // 1.5 -> 2
  if (shotDir) await page.screenshot({ path: `${shotDir}/fp-serving-picker-mobile.png` });
  await page.getByRole('button', { name: 'Add to Lunch' }).click();

  // Switch to Diary and verify Roti logged
  await page.getByRole('button', { name: 'Diary' }).click();
  await expect(page.getByTestId('fp-meal-lunch')).toContainText('Roti');
  await expect(page.getByTestId('fp-meal-lunch')).toContainText('208');
  if (shotDir) await page.screenshot({ path: `${shotDir}/fp-diary-mobile-light.png` });

  // Switch to Progress and verify Goals + Weight
  await page.getByRole('button', { name: 'Progress' }).click();
  await expect(page.getByRole('heading', { name: 'Progress' })).toBeVisible();
  await page.getByRole('button', { name: 'Log weight' }).click();
  await page.getByLabel(/Weight on/i).fill('72.4');
  await page.getByRole('button', { name: 'Save weight' }).click();
  await expect(page.getByText('72.4 kg').first()).toBeVisible();

  // Barcode lookup -> Open Food Facts caches & logs
  await page.getByRole('button', { name: 'Add food' }).click();
  await page.getByTestId('fp-add-food-sheet').waitFor();
  await page.getByRole('button', { name: 'Barcode lookup' }).click();
  await page.getByTestId('fp-barcode-sheet').waitFor();
  await page.getByPlaceholder('e.g. 8901058000290').fill('8901058000290');
  await page.getByRole('button', { name: 'Look up product' }).click();
  await page.getByRole('button', { name: 'Diary' }).click();
  await expect(page.getByTestId('fp-meal-lunch')).toContainText('Masala Oats');

  // Escape hatch: More -> Vault files -> Return to Fitness Pal
  await page.getByRole('button', { name: 'More' }).click();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await page.getByRole('button', { name: 'Vault files' }).click();
  await page.getByRole('button', { name: 'Return to Fitness Pal' }).click();
  await expect(page.locator('#fitness-pal')).toBeVisible();
});

test('Fitness Pal offline queue replays once on reconnect', async ({ page, context }) => {
  await setupFitnessVault(page, true, false);
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Add food' }).click();
  await page.getByTestId('fp-add-food-sheet').waitFor();
  await page.getByRole('button', { name: 'Quick add Paneer' }).click();
  await page.getByTestId('fp-offline-banner').waitFor();
  await expect(page.getByTestId('fp-offline-banner')).toContainText('1 offline food log');

  await expect(page.getByRole('button', { name: 'Sync queued' })).toBeVisible();

  await context.setOffline(false);
  await expect(page.getByTestId('fp-offline-banner')).toBeHidden();
  await page.getByRole('button', { name: 'Diary' }).click();
  await expect(page.getByTestId('fp-meal-lunch')).toContainText('Paneer');
});

test('Fitness Pal desktop layout and dark mode render cleanly', async ({ page }) => {
  await setupFitnessVault(page, false, true);
  await expect(page.locator('#fitness-pal.dark')).toBeVisible();
  await expect(page.getByTestId('fp-ring-value')).toHaveText('2,000');
  const shotDir = process.env['FP_SCREENSHOT_DIR'];
  if (shotDir) await page.screenshot({ path: `${shotDir}/fp-dashboard-desktop-dark.png` });
});
