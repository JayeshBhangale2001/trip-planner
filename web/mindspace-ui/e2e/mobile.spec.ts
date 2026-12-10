import { expect, test, type Page } from '@playwright/test';

const phones = [
  { width: 360, height: 800 },
  { width: 412, height: 915 }
];

async function contrast(page: Page, selector: string): Promise<number> {
  return page.locator(selector).first().evaluate((element) => {
    const style = getComputedStyle(element);
    const parse = (value: string): [number, number, number] => {
      const match = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(value);
      return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : [0, 0, 0];
    };
    const channel = (c: number) => {
      const x = c / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    };
    const lum = (rgb: [number, number, number]) => 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
    const fg = lum(parse(style.color));
    let node: Element | null = element;
    let background = 'rgba(0, 0, 0, 0)';
    while (node) {
      const color = getComputedStyle(node).backgroundColor;
      if (color && color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent') {
        background = color;
        break;
      }
      node = node.parentElement;
    }
    const bg = lum(parse(background));
    const lighter = Math.max(fg, bg);
    const darker = Math.min(fg, bg);
    return (lighter + 0.05) / (darker + 0.05);
  });
}

test.describe('phone layout', () => {
  for (const viewport of phones) {
    test(`setup, home, drawer, editor, and canvas at ${viewport.width}x${viewport.height}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto('/');
      await expect(page.getByTestId('mobile-setup')).toBeVisible();
      await expect(page.locator('.welcome')).toHaveCount(0);
      const titleSize = await page.getByTestId('setup-title').evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
      expect(titleSize).toBeGreaterThanOrEqual(26);
      await page.getByRole('button', { name: 'Use a server token', exact: true }).click();
      const urlBox = await page.getByTestId('server-url').boundingBox();
      expect(urlBox?.height ?? 0).toBeGreaterThanOrEqual(48);
      await page.getByRole('button', { name: 'Back', exact: true }).click();
      expect(await contrast(page, '[data-testid="setup-title"]')).toBeGreaterThanOrEqual(4.5);
      if (viewport.width === 360) await page.screenshot({ path: 'test-results/screenshots/setup.png' });

      await page.evaluate(() => { document.documentElement.style.fontSize = '22px'; });
      const scaled = await page.getByTestId('setup-title').evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
      expect(scaled).toBeGreaterThan(titleSize);
      await page.evaluate(() => { document.documentElement.style.fontSize = ''; });

      await page.getByTestId('try-welcome').click();
      await expect(page.getByTestId('mobile-home')).toBeVisible();
      await expect(page.getByTestId('bottom-nav')).toBeVisible();
      await expect(page.getByTestId('nav-settings')).toHaveCount(0);
      await expect(page.getByTestId('fab-new')).toHaveCount(0);
      for (const id of ['nav-home', 'nav-search', 'nav-inbox', 'nav-new']) {
        const box = await page.getByTestId(id).boundingBox();
        expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      }
      await expect(page.getByTestId('recent-list')).toContainText('Welcome');
      await expect(page.getByTestId('favourite-list')).toBeVisible();
      await expect(page.getByTestId('home-tree')).toBeVisible();
      if (viewport.width === 360) await page.screenshot({ path: '../../docs/screenshots/notion-n4-mobile.png' });
      if (viewport.width === 412) await page.screenshot({ path: 'test-results/screenshots/home.png' });

      // Open Inbox tab and return Home, then open a recent card
      await page.getByTestId('nav-inbox').click();
      await expect(page.getByTestId('mobile-inbox')).toBeVisible();
      await page.getByTestId('nav-home').click();
      await page.getByTestId('recent-card').filter({ hasText: 'Welcome' }).first().click();
      await expect(page.getByTestId('mobile-editor')).toBeVisible();
      await page.getByTestId('nav-home').click();
      await expect(page.getByTestId('mobile-home')).toBeVisible();

      // Open Settings via drawer now that Settings moved off the bottom bar
      await page.getByTestId('open-drawer').click();
      await expect(page.getByTestId('drawer-settings')).toBeVisible();
      await page.getByTestId('drawer-settings').click();
      await expect(page.getByTestId('mobile-settings')).toBeVisible();
      await page.getByTestId('nav-home').click();

      // Create new page via bottom bar New button
      await page.getByTestId('nav-new').click();
      await page.getByTestId('new-page-name').fill('N4 Quick Note');
      await page.getByRole('button', { name: 'Create', exact: true }).click();
      await expect(page.getByTestId('mobile-editor')).toBeVisible();
      await expect(page.getByTestId('page-title')).toHaveValue('N4 Quick Note');
      await page.getByTestId('nav-home').click();

      await page.getByTestId('open-drawer').click();
      await expect(page.getByTestId('page-drawer')).toBeVisible();
      const tree = await page.getByTestId('tree-item').first().boundingBox();
      expect(tree?.height ?? 0).toBeGreaterThanOrEqual(48);
      if (viewport.width === 360) await page.screenshot({ path: 'test-results/screenshots/drawer.png' });
      await page.locator('[data-testid="tree-item"][data-path="Welcome.md"]').click();
      await expect(page.getByTestId('mobile-editor')).toBeVisible();
      await expect(page.getByTestId('page-title')).toHaveValue('Welcome');
      await page.getByTestId('file-mode-edit').click();
      await expect(page.getByTestId('visual-editor')).toBeVisible();
      await page.getByTestId('visual-editor').focus();
      await page.keyboard.press('Control+End');
      await page.keyboard.press('Enter');
      await page.keyboard.type('/');
      await expect(page.getByTestId('slash-menu')).toBeVisible();
      await expect(page.getByTestId('slash-menu')).toContainText('To-do');
      await expect(page.getByRole('toolbar', { name: 'Page tools' })).toBeVisible();
      const slashRow = await page.getByTestId('slash-menu').locator('.command-option').first().boundingBox();
      expect(slashRow?.height ?? 0).toBeGreaterThanOrEqual(48);
      if (viewport.width === 412) await page.screenshot({ path: 'test-results/screenshots/editor-slash.png' });
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('slash-menu')).toHaveCount(0);

      await page.getByTestId('open-drawer').click();
      await page.locator('[data-testid="tree-item"][data-path="Maps"]').click();
      await page.locator('[data-testid="tree-item"][data-path="Maps/Welcome.canvas"]').click();
      await expect(page.getByTestId('canvas-view')).toBeVisible();
      await expect(page.getByTestId('file-mode-edit')).toHaveText('Edit');
      await page.getByTestId('file-mode-edit').click();
      await expect(page.getByTestId('canvas-add')).toBeVisible();
      await expect(page.getByTestId('canvas-fit')).toBeVisible();
      await expect(page.getByTestId('canvas-minimap')).toBeVisible();
      if (viewport.width === 360) await page.screenshot({ path: 'test-results/screenshots/canvas-edit.png' });

      await page.goBack({ waitUntil: 'commit' });
      await expect(page.getByTestId('mobile-editor')).toBeVisible();
      await page.goBack({ waitUntil: 'commit' });
      await expect(page.getByTestId('mobile-home')).toBeVisible();
    });
  }
});

test('desktop layout uses the workspace sidebar', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page.getByTestId('mobile-setup')).toHaveCount(0);
  await expect(page.locator('.welcome h1')).toHaveText('Sign in');
  await page.getByTestId('open-demo').click();
  await expect(page.getByTestId('workspace-nav')).toBeVisible();
  await expect(page.getByTestId('bottom-nav')).toHaveCount(0);
  await page.screenshot({ path: '../../docs/screenshots/notion-n4-desktop.png' });
});

test('light theme keeps readable text', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  expect(await contrast(page, '[data-testid="setup-title"]')).toBeGreaterThanOrEqual(4.5);
  await page.screenshot({ path: 'test-results/screenshots/setup-light.png' });
});
