import { test, expect, _electron as electron } from '@playwright/test';
import { resolve } from 'node:path';

test('workspace pages fit laptop and wide desktop windows', async () => {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({
    args: [resolve('apps/desktop')],
    env: {
      ...env,
      AGRIPOS_TEST_USER_DATA: test.info().outputPath('profile'),
      AGRIPOS_API_URL: 'http://127.0.0.1:4201',
    },
  });
  try {
    const page = await app.firstWindow();
    await page.getByLabel('Username').fill('admin');
    await page.getByLabel('Password', { exact: true }).fill('Local-test-only-2026');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.locator('.page-heading')).toBeVisible();
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('release:check');
      ipcMain.handle('release:check', () => null);
    });
    const routes = await page
      .locator('nav a')
      .evaluateAll((links) => links.map((l) => l.getAttribute('href')!));
    for (const [width, height] of [
      [1000, 700],
      [1680, 950],
    ]) {
      await page.setViewportSize({ width: width!, height: height! });
      for (const route of routes) {
        await page.locator('nav').locator(`a[href="${route}"]`).click();
        await expect(page.locator('.page-heading')).toBeVisible();
        await expect(page.getByText(/^Loading your shop data/)).toHaveCount(0);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect.soft(overflow, route + ' at ' + width).toBeLessThanOrEqual(1);
        if (route === '#/updates') {
          const status = page.getByText('No published release is available yet.');
          await expect(status).toBeVisible();
          const inset = await status.evaluate(
            (el) =>
              el.getBoundingClientRect().left - el.parentElement!.getBoundingClientRect().left,
          );
          expect(inset).toBeGreaterThanOrEqual(16);
        }
      }
    }
  } finally {
    await app.close();
  }
});
