import { expect, test } from '@playwright/test';

for (const mobile of [false, true]) {
  test(`PNG/JPG previews and retry ${mobile ? '360x800' : 'desktop'}`, async ({ page }) => {
    await page.setViewportSize(mobile ? { width: 360, height: 800 } : { width: 1440, height: 900 });
    await page.goto('/');
    const images = await page.evaluate(() => {
      const c = document.createElement('canvas'); c.width = 320; c.height = 200;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#7c6aef'; ctx.fillRect(0, 0, 320, 200);
      ctx.fillStyle = '#fff'; ctx.font = '26px sans-serif'; ctx.fillText('Image preview', 65, 105);
      return { png: c.toDataURL('image/png').split(',')[1], jpg: c.toDataURL('image/jpeg').split(',')[1] };
    });
    let readFails = true;
    const reads: string[] = [];
    const paths = ['Photo One.PNG', 'Photo Two.jpg', 'Unavailable.png', 'Damaged.jpg'];
    const files = [
      { path: 'Welcome.md', kind: 'file', revision: 1, size: 30, text: '# Welcome\nNotes still open.' },
      ...paths.map(path => ({ path, kind: 'file', revision: 1, size: 1000 }))
    ];
    await page.route('**/api/**', async route => {
      const u = new URL(route.request().url());
      if (u.pathname === '/api/auth/status') return route.fulfill({ json: { enabled: false } });
      expect(route.request().headers()['authorization']).toBe('Bearer image-test-token');
      if (u.pathname === '/api/session') return route.fulfill({ json: { name: 'Test', isAdmin: true } });
      if (u.pathname === '/api/vaults') return route.fulfill({ json: [{ id: 'test', name: 'Mindspace', revision: 1, files: files.length }] });
      if (u.pathname === '/api/vault/snapshot') return route.fulfill({ json: { id: 'test', name: 'Mindspace', revision: 1, files } });
      if (u.pathname === '/api/vault/changes') return route.fulfill({ json: { revision: 1, reset: false, files: [] } });
      if (u.pathname === '/api/vault/file') {
        const path = u.searchParams.get('path')!; reads.push(path);
        if (path === 'Unavailable.png' && readFails) return route.fulfill({ status: 503, json: { title: 'Temporarily unavailable' } });
        const jpeg = path.endsWith('.jpg');
        return route.fulfill({ contentType: jpeg ? 'image/jpeg' : 'image/png', headers: { 'X-Revision': '1' }, body: path === 'Damaged.jpg' ? Buffer.from('not an image') : Buffer.from(jpeg ? images.jpg : images.png, 'base64') });
      }
      throw new Error(`Unexpected API request: ${u.pathname}`);
    });
    await page.getByRole('button', { name: 'Use a server token', exact: true }).click();
    if (mobile) {
      await page.getByTestId('server-url').fill('http://127.0.0.1:4321');
      await page.getByTestId('access-token').fill('image-test-token');
      await page.getByTestId('save-setup').click();
      await expect(page.getByTestId('mobile-home')).toBeVisible();
    } else {
      await page.getByPlaceholder('Server token').fill('image-test-token');
      await page.getByRole('button', { name: 'Open server vault', exact: true }).click();
      await expect(page.locator('.ribbon')).toBeVisible();
    }
    const open = async (path: string) => {
      if (mobile) await page.getByTestId('open-drawer').click();
      const prefix = mobile ? '[data-testid="tree-item"]' : 'app-explorer [data-path]';
      await page.locator(`${prefix}[data-path="${path}"]`).click();
    };
    for (const path of paths.slice(0, 2)) {
      await open(path);
      const image = page.getByTestId('attachment-image');
      await expect(image).toBeVisible();
      await expect(image).toHaveAttribute('alt', path);
      await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(320);
      await expect(page.getByTestId('image-preview')).toHaveAttribute('aria-busy', 'false');
      await expect(page.locator('app-editor')).toHaveCount(0);
      expect(reads).toContain(path);
      expect((await image.boundingBox())!.width).toBeLessThanOrEqual(mobile ? 360 : 1440);
    }
    const screenshot = test.info().outputPath(`image-${mobile ? 'mobile' : 'desktop'}.png`);
    await page.screenshot({ path: screenshot });
    await test.info().attach('Image preview', { path: screenshot, contentType: 'image/png' });
    await open('Damaged.jpg');
    await expect(page.getByRole('alert')).toContainText('Could not load Damaged.jpg');
    await page.getByRole('button', { name: 'Retry image' }).click();
    await expect(page.getByRole('alert')).toContainText('Could not load Damaged.jpg');
    await expect(page.getByTestId('image-preview')).toHaveAttribute('aria-busy', 'false');
    await open('Unavailable.png');
    await expect(page.getByRole('alert')).toContainText('Could not load Unavailable.png');
    readFails = false;
    await page.getByRole('button', { name: 'Retry image' }).click();
    await expect(page.getByTestId('attachment-image')).toBeVisible();
    await open('Welcome.md');
    await expect(page.getByTestId('image-preview')).toHaveCount(0);
    await expect(page.locator(mobile ? '[data-testid="note-view"]' : '[data-testid="visual-editor"]')).toContainText('Notes still open.');
  });
}
