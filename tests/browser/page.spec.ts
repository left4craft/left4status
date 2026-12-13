import { readFile } from 'node:fs/promises';
import { test, expect, type Page } from '@playwright/test';
import { fixture } from '../../apps/web/src/lib/demo';
import {
  services,
  type History,
  type Notice,
  type Snapshot,
  type State,
} from '../../packages/contracts';

// Vite's SPA fallback would otherwise mask missing files in the Amplify ZIP.
test('the build contains a static entry point for every service', async () => {
  for (const service of services) {
    const html = await readFile(`apps/web/build/services/${service.id}/index.html`, 'utf8');
    expect(html).toMatch(/src="\/_app\/[^"]+\.js"/);
  }
});

async function mockMonitor(page: Page) {
  const data = {
    state: 'online' as State,
    stale: false,
    historyError: false,
    requests: [] as string[],
    errors: [] as string[],
  };
  page.on('pageerror', (e) => data.errors.push(e.message));
  await page.route('**/status-config.json', (r) =>
    r.fulfill({ json: { api: 'https://left4status.invalid/' } }),
  );
  await page.route('https://left4status.invalid/v1/**', async (route) => {
    const path = route.request().url().split('/v1/')[1];
    data.requests.push(path);
    const value = fixture(path);
    if (path === 'status') {
      const snapshot = value as Snapshot;
      if (data.stale) snapshot.at -= 300000;
      snapshot.services[0].state = data.state;
    }
    await route.fulfill({
      status: data.historyError && path === 'history' ? 503 : 200,
      json: value,
      headers: { 'access-control-allow-origin': '*' },
    });
  });
  return data;
}

test('overview, service history and mobile theme work from the static build', async ({ page }) => {
  const monitor = await mockMonitor(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'All systems operational' })).toBeVisible();
  await expect(page.getByText('24 online')).toBeVisible();
  await expect(page.getByRole('slider', { name: /daily availability/ })).toHaveCount(services.length);
  for (const { id } of services) {
    await expect(page.locator(`[data-service="${id}"]`)).toHaveCSS('background-image', /^url\(/);
  }
  await expect(page.getByText(/Simulated data/i)).toHaveCount(0);
  await page.screenshot({ path: 'test-results/overview.png', fullPage: true });
  await page.getByRole('link', { name: /Survival/ }).click();
  await expect(page).toHaveURL(/\/services\/survival\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Survival');
  await page.getByRole('button', { name: '7d' }).click();
  await page.getByRole('combobox', { name: 'Metric' }).selectOption({ label: 'TPS' });
  const chart = page.getByRole('img', { name: /TPS · UTC/ });
  await expect(chart).toBeVisible();
  await expect(chart.locator('path[vector-effect]')).toHaveAttribute('d', /^M.*L/);
  const scrubber = page.getByRole('slider', { name: 'TPS history' });
  await expect(scrubber).toHaveAttribute('aria-valuetext', /UTC · [\d.]+ TPS/);
  expect(monitor.requests).toContain('metrics/survival?days=7');
  await page.setViewportSize({ width: 375, height: 800 });
  await page.getByRole('button', { name: 'Toggle color theme' }).click();
  await expect(page.locator('.l4c-theme').first()).toHaveAttribute('data-theme', 'light');
  await page.screenshot({ path: 'test-results/service.png', fullPage: true });
  await page.getByRole('link', { name: /All services/ }).click();
  await expect(page.getByText('24 online')).toBeVisible();
  await expect(page.locator('.l4c-theme').first()).toHaveAttribute('data-theme', 'light');
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(375);
  expect(monitor.errors).toEqual([]);
});

test('health controls the landscape and stale data hides player counts', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const monitor = await mockMonitor(page);
  await page.goto('/');
  const scene = page.locator('canvas[data-scene]');
  const refresh = page.getByRole('button', { name: 'Refresh', exact: true });
  await expect(scene).toHaveAttribute('data-scene', 'online');
  await expect(page.getByRole('button', { name: /play|pause/i })).toHaveCount(0);
  for (const state of ['degraded', 'severe', 'maintenance', 'unknown', 'offline'] as const) {
    monitor.state = state;
    await refresh.click();
    await expect(scene).toHaveAttribute('data-scene', state);
  }
  await expect(page.getByRole('heading', { name: 'Network outage' })).toBeVisible();
  monitor.stale = true;
  await refresh.click();
  await expect(page.getByRole('heading', { name: 'Status unavailable' })).toBeVisible();
  await expect(scene).toHaveAttribute('data-scene', 'unknown');
  await expect(page.getByText('24 online')).toHaveCount(0);
  monitor.state = 'online';
  monitor.stale = false;
  monitor.historyError = true;
  await refresh.click();
  await expect(page.getByText('24 online')).toBeVisible();
  await expect(page.getByText(/Some history or notices could not be refreshed/)).toBeVisible();
  expect(monitor.errors).toEqual([]);
});

test('web service deep links omit game metrics and unrelated notices', async ({ page }) => {
  const monitor = await mockMonitor(page);
  await page.goto('/services/wiki/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Wiki');
  await expect(page.getByRole('slider', { name: /Wiki daily availability/ })).toBeVisible();
  await expect(page.locator('main a[href="https://wiki.left4craft.org/"]')).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Metric' })).toHaveCount(0);
  await expect(page.getByText('Survival — Operational')).toHaveCount(0);
  expect(monitor.requests.some((path) => path.startsWith('metrics/'))).toBe(false);
  expect(monitor.errors).toEqual([]);
});

// Supply the same rendered document that Amplify proxies, keeping all data local.
async function serverPage(page: Page) {
  const { renderPage } = await import('../../apps/web/src/server');
  const template = await readFile('apps/web/build/index.html', 'utf8');
  await page.route(/\/(?:services\/[^/]+\/)?$/, async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const path = new URL(route.request().url()).pathname;
    const selected = services.find((s) => path === '/services/' + s.id + '/');
    const data = {
      now: Date.now(),
      snapshot: fixture('status') as Snapshot,
      history: fixture('history') as History,
      events: fixture('incidents') as Notice[],
      planned: [],
    };
    await route.fulfill({ contentType: 'text/html', body: renderPage(template, data, selected) });
  });
}

test('the overview and detail pages show current health without JavaScript', async ({ browser }) => {
  const page = await browser.newPage({ javaScriptEnabled: false });
  await serverPage(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'All systems operational' })).toBeVisible();
  await expect(page.locator('.l4c-state')).toHaveCount(services.length);
  await expect(page.getByText('24 online')).toBeVisible();
  await expect(page.getByText(/Updated .* UTC/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Refresh' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Toggle color theme' })).toBeHidden();
  await page.screenshot({ path: 'test-results/no-script.png', fullPage: true });
  await page.getByRole('link', { name: /Survival/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Survival');
  await expect(page.locator('.l4c-state')).toHaveText('Operational');
  await expect(page.getByText(/12 players/)).toBeVisible();
  await expect(page.getByText(/Loading/)).toHaveCount(0);
  await page.close();
});

test('hydration keeps the server heading and refresh still updates the dashboard', async ({ page }) => {
  const monitor = await mockMonitor(page);
  await serverPage(page);
  page.on('console', (msg) => {
    if (msg.type() === 'error') monitor.errors.push(msg.text());
  });
  await page.addInitScript(() => {
    localStorage.setItem('theme', 'light');
    new MutationObserver(() => {
      if (document.querySelector('h1')?.textContent?.includes('Checking'))
        throw new Error('Loading flash');
    }).observe(document, { childList: true, subtree: true, characterData: true });
  });
  await page.goto('/');
  const refresh = page.getByRole('button', { name: 'Refresh', exact: true });
  await expect(refresh).toBeVisible();
  await expect(page.getByRole('heading', { name: 'All systems operational' })).toBeVisible();
  expect(monitor.requests).toEqual([]);
  monitor.state = 'offline';
  await refresh.click();
  await expect(page.getByRole('heading', { name: 'Network outage' })).toBeVisible();
  expect(monitor.errors).toEqual([]);
});
