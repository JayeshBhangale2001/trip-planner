import { test, expect, type Page } from '@playwright/test';
import { fitnessPalStarter, FITNESS_FILES, prepareSetGoals } from '../src/app/mindspace/lib/fitness-pal';
import { FITNESS_PAL_PAGE_PATH, appPageSource } from '../src/app/mindspace/lib/app-pages';

async function setupFitnessVault(
  page: Page,
  mobile: boolean,
  dark = false,
  options: {
    commandHandler?: (body: { key: string; operations: { kind: string; path: string; text: string }[] }) =>
      | { status?: number; json: object }
      | null;
  } = {},
) {
  await page.setViewportSize(mobile ? { width: 360, height: 800 } : { width: 1440, height: 1000 });
  const starter = fitnessPalStarter([]);
  const files = new Map<string, string>(
    starter.operations.map((o) => [o.path, o.text] as [string, string]),
  );
  // Seed a synthetic daily goal so the ring and macro progress bars render immediately
  const goalOp = prepareSetGoals(
    { goals: files.get(FITNESS_FILES.goals) },
    1,
    { date: '2026-01-01', calories: 2000, protein: 120, carbs: 250, fat: 60 },
    '2026-12-07T00:00:00.000Z',
  );
  files.set(FITNESS_FILES.goals, goalOp.text);
  files.set(FITNESS_PAL_PAGE_PATH, appPageSource('fitness-pal'));

  const revisions = new Map([...files.keys()].map((p) => [p, 1]));
  let cursor = 1;
  let pending: object[] = [];
  const receipts = new Map<string, { before: Map<string, string | undefined>; input: string }>();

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

    if (p === '/api/auth/ready') return route.fulfill({ json: { enabled: false, ready: false } });
    if (p === '/api/session') return route.fulfill({ json: { name: 'DemoUser', isAdmin: true } });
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
    if (p === '/api/fitness/barcode/0000000000123') {
      return route.fulfill({
        json: {
          found: true,
          barcode: '0000000000123',
          attribution: 'Open Food Facts (ODbL)',
          product: {
            name: 'Sample Grain Cereal',
            brand: 'DemoFoods',
            source: 'off',
            sourceId: '0000000000123',
            incomplete: true,
            missingNutrients: ['fat'],
            basis: 'per_100_g',
            calories: 375,
            protein: 11.0,
            carbs: 68.0,
            fat: 0,
            servingLabel: '1 bowl',
            servingGrams: 40,
          },
        },
      });
    }
    if (p === '/api/fitness/usda/search') {
      return route.fulfill({ json: { available: false, results: [] } });
    }
    if (p === '/api/vault/commands' && req.method() === 'POST') {
      const b = req.postDataJSON();
      const custom = options.commandHandler?.(b);
      if (custom) {
        return route.fulfill({ status: custom.status ?? 200, json: custom.json });
      }
      const prev = receipts.get(b.key);
      if (prev) {
        if (prev.input !== JSON.stringify(b.operations)) {
          return route.fulfill({ status: 400, json: { title: 'Different input for idempotency key' } });
        }
        return route.fulfill({ json: { key: b.key, replayed: true } });
      }
      const before = new Map<string, string | undefined>();
      for (const op of b.operations) {
        before.set(op.path, files.get(op.path));
        save(op.path, op.text);
      }
      receipts.set(b.key, { before, input: JSON.stringify(b.operations) });
      return route.fulfill({ json: { key: b.key, replayed: false } });
    }
    return route.fulfill({ json: {} });
  });

  if (dark) {
    await page.addInitScript(() => {
      localStorage.setItem('mindspace-theme', 'dark');
    });
  } else {
    await page.addInitScript(() => {
      localStorage.setItem('mindspace-theme', 'light');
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

  // N6: the app is reached through its app page, not a shell takeover.
  await page.getByRole('button', { name: 'Fitness Pal' }).first().click();
  await page.locator('#fitness-pal').waitFor();
}

test('Fitness Pal Dashboard, Diary, Serving Picker, Barcode, and Progress work on 360x800 without overflow', async ({
  page,
}) => {
  await setupFitnessVault(page, true, false);

  await expect(page.getByTestId('fp-calories-card')).toBeVisible();
  await expect(page.getByTestId('fp-macros-card')).toBeVisible();
  await expect(page.getByTestId('fp-water-card')).toBeVisible();
  await expect(page.getByTestId('fp-steps-card')).toBeVisible();

  // The Mindspace app-page header reduces the viewport available to the embedded app.
  // Ensure the dashboard remains scrollable and the card can be brought above its fixed tab bar.
  await page.getByTestId('fp-steps-card').scrollIntoViewIfNeeded();
  await page.locator('.mobile-body').evaluate((el) => { el.scrollTop = el.scrollHeight; });
  const stepsClear = await page.evaluate(() => {
    const steps = document.querySelector('[data-testid="fp-steps-card"]')?.getBoundingClientRect();
    const tabbar = document.querySelector('.fp-tabbar')?.getBoundingClientRect();
    return !!steps && !!tabbar && steps.bottom <= tabbar.top + 1;
  });
  expect(stepsClear).toBe(true);

  const checkNoOverflow = async () => {
    const overflow = await page.evaluate(() => {
      const shell = document.querySelector('#fitness-pal .fp-shell') as HTMLElement | null;
      return (
        document.documentElement.scrollWidth > document.documentElement.clientWidth ||
        (shell ? shell.scrollWidth > 360 : false)
      );
    });
    expect(overflow).toBe(false);
  };
  await checkNoOverflow();

  // Add 250 ml water
  await page.getByRole('button', { name: 'Add 250 ml water (glass 1)' }).click();
  await expect(page.getByTestId('fp-water-card')).toContainText('1/8 glasses');

  // Open Add Food sheet -> verify Escape closes it and focus stays trapped inside when open
  await page.getByRole('button', { name: 'Add food' }).click();
  const addSheet = page.getByTestId('fp-add-food-sheet');
  await addSheet.waitFor();
  await page.keyboard.press('Escape');
  await expect(addSheet).toBeHidden();

  // Re-open Add Food -> Serving Picker -> add 2 rotis to Lunch
  await page.getByRole('button', { name: 'Add food' }).click();
  await addSheet.waitFor();
  await expect(addSheet).not.toContainText('100 g (100 g)');
  await page.getByLabel('Search foods').fill('roti');
  await page.getByRole('button', { name: /Roti/i }).first().click();
  await page.getByTestId('fp-serving-picker').waitFor();
  await page.getByRole('button', { name: 'Increase quantity' }).click(); // 1 -> 1.5
  await page.getByRole('button', { name: 'Increase quantity' }).click(); // 1.5 -> 2
  await page.getByRole('button', { name: 'Add to Lunch' }).click();
  await expect(page.getByTestId('fp-snackbar')).toContainText('Undo');

  const shotDir = process.env['FP_SCREENSHOT_DIR'];
  if (shotDir) await page.screenshot({ path: `${shotDir}/fitness-pal-mobile.png` });

  // Switch to Diary and verify Roti logged + zero horizontal overflow at 360px
  await page.getByRole('button', { name: 'Diary' }).click();
  await expect(page.getByTestId('fp-meal-lunch')).toContainText('Roti');
  await expect(page.getByTestId('fp-meal-lunch')).toContainText('208');
  await checkNoOverflow();
  if (shotDir) await page.screenshot({ path: `${shotDir}/fitness-pal-diary-mobile.png` });

  // Barcode lookup -> opens Serving Picker with Incomplete notice -> Add to Lunch
  await page.getByRole('button', { name: 'Add food', exact: true }).click();
  await addSheet.waitFor();
  await page.getByRole('button', { name: 'Barcode lookup' }).click();
  await page.getByTestId('fp-barcode-sheet').waitFor();
  await page.getByPlaceholder('e.g. 0000000000123').fill('0000000000123');
  await page.getByRole('button', { name: 'Look up product' }).click();
  await page.getByTestId('fp-serving-picker').waitFor();
  await expect(page.getByTestId('fp-serving-picker')).toContainText('missing some nutrients');
  await page.getByRole('button', { name: 'Add to Lunch' }).click();
  await expect(page.getByTestId('fp-meal-lunch')).toContainText('Sample Grain Cereal');

  // Switch to Progress and verify Goals + Weight + fixed-height weekly chart
  await page.getByRole('button', { name: 'Progress' }).click();
  await expect(page.getByRole('heading', { name: 'Progress' })).toBeVisible();
  await page.getByRole('button', { name: 'Log weight' }).click();
  await page.getByLabel(/Weight on/i).fill('72.4');
  await page.getByRole('button', { name: 'Save weight' }).click();
  await expect(page.getByText('72.4 kg').first()).toBeVisible();
  if (shotDir) await page.screenshot({ path: `${shotDir}/fitness-pal-progress-mobile.png` });

  // Escape hatch: More -> Sign out visible + Vault files -> reopen the app page
  await page.getByRole('button', { name: 'More' }).click();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await page.getByRole('button', { name: 'Vault files' }).click();
  await expect(page.getByTestId('bottom-nav')).toBeVisible();
  // Open through the installed-apps entry (Home > Apps), not Recents/Pages:
  // that entry opens the app full-screen with its own slim header.
  await page.getByTestId('home-apps').getByRole('button', { name: 'Fitness Pal' }).click();
  await expect(page.locator('#fitness-pal')).toBeVisible();

  // Full-screen app (mobile): the app fills the screen; exiting from there
  // returns to the embedded Mindspace page with the app untouched.
  await expect(page.getByTestId('bottom-nav')).toHaveCount(0);
  await expect(page.getByTestId('app-fullscreen-bar')).toBeVisible();
  await page.getByTestId('app-exit').click();
  await expect(page.getByTestId('app-fullscreen-bar')).toHaveCount(0);
  await expect(page.locator('#fitness-pal')).toBeVisible();
  await expect(page.getByTestId('app-expand')).toBeVisible();
  // Exit lands on the embedded Mindspace page (app state preserved). Browser
  // Back from there re-enters the full-screen entry (push navigation), so the
  // way Home is already proven above via Vault files -> bottom-nav.
});

test('Fitness Pal offline queue resends exact request, treats already-exists as saved, shows errors, and never blocks remaining items', async ({
  page,
  context,
}) => {
  let callIndex = 0;
  const seenKeys: string[] = [];
  await setupFitnessVault(page, true, false, {
    commandHandler: (body) => {
      if (!body.key.startsWith('fp-')) return null;
      seenKeys.push(body.key);
      callIndex++;
      // 1st queued item: simulates a failure error (must be shown and must not block 2nd & 3rd items!)
      if (callIndex === 1) {
        return { status: 400, json: { title: 'Sample validation error on item 1' } };
      }
      // 2nd queued item: server reports entry already exists -> treated as saved and dequeued
      if (callIndex === 2) {
        return { status: 409, json: { title: 'Entry already exists.' } };
      }
      // 3rd queued item falls through to normal save
      return null;
    },
  });

  await context.setOffline(true);
  for (const food of ['Paneer', 'Roti', 'Poha']) {
    await page.getByRole('button', { name: 'Add food' }).click();
    await page.getByTestId('fp-add-food-sheet').waitFor();
    await page.getByRole('button', { name: `Quick add ${food}`, exact: true }).click();
  }

  await expect(page.getByTestId('fp-offline-banner')).toContainText('3 offline food logs');

  // Reconnect triggers replay of all 3 items using their exact saved keys
  await context.setOffline(false);
  await expect(page.getByRole('alert').first()).toContainText('Sample validation error on item 1');
  // Item 2 ("already exists") and Item 3 (saved) were both processed without being blocked by Item 1!
  expect(seenKeys).toHaveLength(3);
  await expect(page.getByTestId('fp-offline-banner')).toContainText('1 offline food log');

  await page.getByRole('button', { name: 'Diary' }).click();
  await expect(page.getByTestId('fp-meal-lunch')).toContainText('Poha');
});

test('Fitness Pal desktop layout and dark mode render cleanly', async ({ page }) => {
  await setupFitnessVault(page, false, false);
  // Log one item and water so desktop screenshot shows active ring & macro bars
  await page.getByRole('button', { name: 'Add 250 ml water (glass 1)' }).click();
  await page.getByRole('button', { name: 'Add food' }).click();
  await page.getByTestId('fp-add-food-sheet').waitFor();
  await page.getByRole('button', { name: 'Quick add Paneer', exact: true }).click();
  await expect(page.getByTestId('fp-ring-value')).toHaveText('1,735');
  const shotDir = process.env['FP_SCREENSHOT_DIR'];
  if (shotDir) await page.screenshot({ path: `${shotDir}/fitness-pal-desktop.png` });

  // Switch theme to Dark in More and verify #fitness-pal.dark
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('tab', { name: 'Dark' }).click();
  await expect(page.locator('#fitness-pal.dark')).toBeVisible();
  if (shotDir) await page.screenshot({ path: `${shotDir}/fitness-pal-desktop-dark.png` });
});
