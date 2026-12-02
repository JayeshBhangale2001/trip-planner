import { test, expect } from '@playwright/test';

for (const viewport of [
  { name: 'desktop', width: 1440, height: 1000 },
  { name: 'mobile', width: 360, height: 800 },
]) {
  test(`shared UI gallery themes, controls and local overlays ${viewport.name}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(viewport);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const writes: string[] = [];
    page.on('request', (r) => {
      if (!['GET', 'HEAD'].includes(r.method())) writes.push(r.url());
    });
    await page.goto('/design/components');
    await expect(page.getByRole('heading', { name: 'Made for your everyday.' })).toBeVisible();
    await page.getByRole('switch', { name: 'Dark theme' }).click();
    await expect(page.locator('.ms-gallery-surface')).toHaveAttribute('data-ui-scheme', 'dark');
    const trigger = page.getByRole('button', { name: 'Open details', exact: true });
    await trigger.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    expect(
      await dialog.evaluate((el) =>
        Boolean(el.closest('[data-slot="portal-root"]')?.closest('[data-ui-scheme="dark"]')),
      ),
    ).toBe(true);
    await page.getByRole('textbox', { name: 'Destination', exact: true }).fill('Kyoto');
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(trigger).toBeFocused();
    await page.getByRole('combobox', { name: 'Country' }).click();
    await page.getByRole('option', { name: 'Japan' }).click();
    await expect(page.getByRole('combobox', { name: 'Country' })).toHaveText('Japan');
    await page.getByRole('button', { name: 'Open sidebar sheet' }).click();
    await expect(page.getByRole('dialog')).toContainText('Your workspace');
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('button', { name: 'Actions', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: 'Delete unavailable' })).toHaveAttribute(
      'data-disabled',
      '',
    );
    await page.getByRole('menuitem', { name: 'Duplicate example' }).click();
    await page.getByRole('button', { name: 'Dismiss' }).click();
    await page.getByRole('checkbox', { name: 'Save to shortlist' }).click();
    await expect(page.getByRole('checkbox', { name: 'Save to shortlist' })).toBeChecked();
    await page.getByRole('button', { name: 'Save example', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('no vault data was changed');
    await page.getByRole('button', { name: 'Dismiss' }).click();
    await page.getByRole('switch', { name: 'Compact density' }).click();
    await expect(page.getByRole('switch', { name: 'Compact density' })).toBeChecked();
    await expect(page.locator('.ms-gallery-surface')).toHaveAttribute('data-density', 'compact');
    const height = await page
      .getByRole('button', { name: 'Create new' })
      .evaluate((el) => el.getBoundingClientRect().height);
    expect(height).toBeGreaterThanOrEqual(viewport.width < 768 ? 44 : 32);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({
      path: testInfo.outputPath(`gallery-${viewport.name}-dark.png`),
      fullPage: true,
      animations: 'disabled',
    });
    await page.getByRole('switch', { name: 'Dark theme' }).click();
    await expect(page.locator('.ms-gallery-surface')).toHaveAttribute('data-ui-scheme', 'light');
    await expect(page.getByRole('button', { name: 'Open details', exact: true })).toHaveCSS(
      'background-color',
      'rgb(255, 255, 255)',
    );
    await page.getByRole('heading', { name: 'Made for your everyday.' }).scrollIntoViewIfNeeded();
    await page.screenshot({
      path: testInfo.outputPath(`gallery-${viewport.name}-light.png`),
      fullPage: true,
      animations: 'disabled',
    });
    await page.getByRole('tab', { name: 'States', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Required title' })).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    await page.getByRole('tab', { name: 'Components', exact: true }).click();
    await page.getByRole('heading', { name: 'Thoughtful forms' }).scrollIntoViewIfNeeded();
    await page.screenshot({
      path: testInfo.outputPath(`gallery-${viewport.name}-controls.png`),
      animations: 'disabled',
    });
    await page.reload();
    await expect(page.getByRole('switch', { name: 'Compact density' })).toBeChecked();
    expect(writes).toEqual([]);
    expect(errors).toEqual([]);
  });
}
