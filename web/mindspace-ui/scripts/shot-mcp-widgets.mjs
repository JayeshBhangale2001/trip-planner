import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const dir = '/agent/repos/trip-planner/docs/screenshots/mcp-apps';
const artifacts = '/opt/cursor/artifacts';
await mkdir(dir, { recursive: true });
await mkdir(artifacts, { recursive: true });

const cards = [
  ['log-food', 'log-food.html?sample=1'],
  ['choose', 'log-food.html?sample=choose'],
  ['search', 'search.html?sample=1'],
  ['day', 'day.html?sample=1'],
  ['goals', 'goals.html?sample=1'],
  ['weight', 'weight.html?sample=1'],
  ['water', 'water.html?sample=1'],
  ['exercise', 'exercise.html?sample=1'],
  ['undo', 'undo.html?sample=1'],
  ['generic', 'generic.html?sample=1'],
];

for (const theme of ['light', 'dark']) {
  for (const [name, src] of cards) {
    const page = await browser.newPage({ viewport: { width: 400, height: 900 }, deviceScaleFactor: 2 });
    const query = src + (theme === 'dark' ? '&theme=dark' : '');
    await page.goto('file:///agent/repos/trip-planner/tools/mcp-widgets/html/' + query, { waitUntil: 'networkidle' });
    await page.locator('#card').screenshot({ path: `${dir}/card-${name}-${theme}.png` });
    await page.close();
  }
}
for (const [name, src] of cards) {
  const page = await browser.newPage({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 1 });
  await page.goto('file:///agent/repos/trip-planner/tools/mcp-widgets/html/' + src, { waitUntil: 'networkidle' });
  await page.locator('#card').screenshot({ path: `${dir}/card-${name}-360.png` });
  await page.close();
}
await browser.close();
console.log('cards', cards.length * 2);
