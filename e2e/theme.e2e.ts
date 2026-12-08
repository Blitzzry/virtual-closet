import { expect, openCloset, test } from './fixtures';
import type { Page } from '@playwright/test';

const html = (page: Page) => page.locator('html');
const bodyBackground = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.body).backgroundColor);

const LIGHT_BG = 'rgb(250, 248, 245)';
const DARK_BG = 'rgb(20, 17, 13)';

async function openAppearance(page: Page) {
  await page.getByRole('button', { name: 'Perfil' }).last().click();
  return page.getByRole('group', { name: 'Apariencia' });
}

test.describe('Dark mode', () => {
  test('follows the system setting by default', async ({ page, backend: _ }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await openCloset(page);
    await expect(html(page)).toHaveAttribute('data-theme', 'dark');
    expect(await bodyBackground(page)).toBe(DARK_BG);
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#14110D');

    // Live: the OS switching back is picked up without a reload.
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(html(page)).toHaveAttribute('data-theme', 'light');
    expect(await bodyBackground(page)).toBe(LIGHT_BG);
  });

  test('an explicit choice wins over the system and survives a reload', async ({ page, backend: _ }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await openCloset(page);

    const appearance = await openAppearance(page);
    await expect(appearance.getByRole('button', { name: 'Automático (sistema)' })).toHaveAttribute('aria-pressed', 'true');
    await appearance.getByRole('button', { name: 'Oscuro' }).click();
    await expect(appearance.getByRole('button', { name: 'Oscuro' })).toHaveAttribute('aria-pressed', 'true');
    await expect(html(page)).toHaveAttribute('data-theme', 'dark');

    await page.reload();
    // Set by the inline script in index.html, before Angular renders anything.
    await expect(html(page)).toHaveAttribute('data-theme', 'dark');
    expect(await bodyBackground(page)).toBe(DARK_BG);

    // Back to automatic: the stored choice is cleared and the system rules again.
    const again = await openAppearance(page);
    await again.getByRole('button', { name: 'Automático (sistema)' }).click();
    await expect(html(page)).toHaveAttribute('data-theme', 'light');
    expect(await page.evaluate(() => localStorage.getItem('theme'))).toBeNull();
  });
});
