import { test, expect } from '@playwright/test';
import { fixture } from '../../apps/web/src/lib/demo';
test('renders production pages, charts, responsive theme and stale status', async ({ page }) => {
  let stale = false;
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/status-config.json', (r) =>
    r.fulfill({ json: { api: 'https://left4status.invalid/' } }),
  );
  await page.route('**/v1/**', async (route) => {
    const path = route.request().url().split('/v1/')[1];
    const value = fixture(path);
    if (stale && path === 'status') Object.assign(value, { at: Date.now() - 300000 });
    await route.fulfill({ json: value, headers: { 'access-control-allow-origin': '*' } });
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'All systems operational' })).toBeVisible();
  await expect(page.getByText('24 online')).toBeVisible();
  await expect(page.locator('.service')).toHaveCount(7);
  await page.screenshot({ path: 'test-results/overview.png', fullPage: true });
  await page.getByRole('link', { name: /Survival/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Survival');
  await page.getByRole('button', { name: '7d' }).click();
  await page.getByLabel('Metric', { exact: true }).selectOption({ label: 'TPS' });
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', 'TPS history');
  await expect
    .poll(() =>
      page.locator('canvas').evaluate((canvas) => {
        if (!(canvas instanceof HTMLCanvasElement)) return false;
        const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
        for (let i = 0; i < pixels.length; i += 4)
          if (pixels[i + 1] - pixels[i] > 50 && pixels[i + 3] > 100) return true;
        return false;
      }),
    )
    .toBe(true);
  await page.setViewportSize({ width: 375, height: 800 });
  await page.getByRole('button', { name: 'Toggle color theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.screenshot({ path: 'test-results/service.png', fullPage: true });
  await page.getByText('All services').click();
  await expect(page.getByText('24 online')).toBeVisible();
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(375);
  stale = true;
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByRole('heading', { name: 'Status unavailable' })).toBeVisible();
  await expect(page.getByText('24 online')).toHaveCount(0);
  expect(errors).toEqual([]);
});
