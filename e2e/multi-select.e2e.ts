import { expect, openCloset, test, USER_ID } from './fixtures';
import type { Page } from '@playwright/test';

const card = (page: Page, name: string) => page.getByRole('button', { name: `Seleccionar ${name}`, exact: true });
const bar = (page: Page) => page.getByRole('group', { name: 'Acciones para las prendas seleccionadas' });
const selectToggle = (page: Page) => page.locator('#select-toggle');

async function selectTwo(page: Page) {
  await selectToggle(page).click();
  await card(page, 'Camiseta negra').click();
  await card(page, 'Jeans rectos').click();
}

test.describe('Multi-select in the closet', () => {
  test('selecting cards shows the count and the selected state', async ({ page, backend }) => {
    await openCloset(page);
    await expect(selectToggle(page)).toHaveText(/Seleccionar/);
    await expect(bar(page)).toHaveCount(0);

    await selectTwo(page);

    await expect(card(page, 'Camiseta negra')).toHaveAttribute('aria-pressed', 'true');
    await expect(card(page, 'Jeans rectos')).toHaveAttribute('aria-pressed', 'true');
    await expect(card(page, 'Tenis blancos')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('.garment-card.is-selected')).toHaveCount(2);
    await expect(bar(page).locator('.bulk-count-num')).toHaveText('2');
    await expect(page.locator('.results-count')).toHaveText('2 seleccionadas');

    // Tapping again deselects; singular copy for one item.
    await card(page, 'Jeans rectos').click();
    await expect(page.locator('.results-count')).toHaveText('1 seleccionada');
    expect(backend.find('PATCH', '/rest/v1/garment')).toHaveLength(0);
  });

  test('tapping a card while selecting does not open its detail', async ({ page, backend: _ }) => {
    await openCloset(page);
    await selectToggle(page).click();
    await card(page, 'Camiseta negra').click();
    await expect(page.locator('app-side-bar')).toHaveCount(0);
  });

  test('select all picks every visible garment and can clear it', async ({ page, backend: _ }) => {
    await openCloset(page);
    await selectToggle(page).click();
    await page.getByRole('button', { name: 'Seleccionar todo' }).click();
    await expect(page.locator('.garment-card.is-selected')).toHaveCount(6);
    await page.getByRole('button', { name: 'Quitar selección' }).click();
    await expect(page.locator('.garment-card.is-selected')).toHaveCount(0);
  });

  test('bulk favorite sends one request and then offers to undo it', async ({ page, backend }) => {
    await openCloset(page);
    await selectTwo(page);
    await bar(page).getByRole('button', { name: 'Favoritas' }).click();

    await expect(bar(page).getByRole('button', { name: 'Quitar favoritas' })).toBeVisible();
    const patches = backend.find('PATCH', '/rest/v1/garment');
    expect(patches).toHaveLength(1);
    expect(patches[0].query).toContain('id=in.(g1,g3)');
    expect(patches[0].body).toEqual({ is_favorite: true });
    expect(backend.garments.filter((g) => g.is_favorite).map((g) => g.id)).toEqual(['g1', 'g3']);
    await expect(page.getByRole('status').filter({ hasText: '2 prendas añadidas a favoritas' })).toBeAttached();

    await bar(page).getByRole('button', { name: 'Quitar favoritas' }).click();
    await expect(bar(page).getByRole('button', { name: 'Favoritas', exact: true })).toBeVisible();
    expect(backend.garments.some((g) => g.is_favorite)).toBe(false);
  });

  test('bulk laundry marks every selected garment', async ({ page, backend }) => {
    await openCloset(page);
    await selectTwo(page);
    await bar(page).getByRole('button', { name: 'Lavandería' }).click();

    await expect(bar(page).getByRole('button', { name: 'Marcar limpias' })).toBeVisible();
    await expect(page.locator('.laundry-flag')).toHaveCount(2);
    expect(backend.find('PATCH', '/rest/v1/garment')[0].body).toEqual({ is_dirty: true });
  });

  test('a failed bulk update rolls the UI back', async ({ page, backend }) => {
    backend.failMethods.add('PATCH');
    await openCloset(page);
    await selectTwo(page);
    await bar(page).getByRole('button', { name: 'Lavandería' }).click();

    await expect(page.getByRole('status').filter({ hasText: 'No se pudo completar la acción' })).toBeAttached();
    await expect(page.locator('.laundry-flag')).toHaveCount(0);
    await expect(bar(page).getByRole('button', { name: 'Lavandería' })).toBeEnabled();
  });

  test('bulk delete asks first, cancelling keeps everything', async ({ page, backend }) => {
    await openCloset(page);
    await selectTwo(page);
    await bar(page).getByRole('button', { name: 'Eliminar' }).click();

    const dialog = page.getByRole('dialog', { name: '¿Eliminar 2 prendas?' });
    await expect(dialog).toBeVisible();
    // Safe default: focus starts on Cancel.
    await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await dialog.getByRole('button', { name: 'Cancelar' }).click();

    await expect(dialog).toHaveCount(0);
    expect(backend.find('DELETE', '/rest/v1/garment')).toHaveLength(0);
    await expect(page.locator('.garment-card.is-selected')).toHaveCount(2);
  });

  test('bulk delete removes rows and their images, then leaves selection mode', async ({ page, backend }) => {
    await openCloset(page);
    await selectTwo(page);
    await bar(page).getByRole('button', { name: 'Eliminar' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Eliminar 2' }).click();

    await expect(page.getByRole('list').locator('app-clothing-card')).toHaveCount(4);
    await expect(bar(page)).toHaveCount(0);
    await expect(selectToggle(page)).toBeFocused();

    await expect.poll(() => backend.find('DELETE', '/storage/v1/object/images').length).toBe(1);
    const del = backend.find('DELETE', '/rest/v1/garment');
    expect(del).toHaveLength(1);
    expect(del[0].query).toContain('id=in.(g1,g3)');
    const storage = backend.find('DELETE', '/storage/v1/object/images');
    expect(storage).toHaveLength(1);
    expect((storage[0].body as { prefixes: string[] }).prefixes).toEqual([
      `${USER_ID}/1000-g1.jpg`,
      `${USER_ID}/1002-g3.jpg`,
    ]);
    expect(backend.garments.map((g) => g.id)).toEqual(['g2', 'g4', 'g5', 'g6']);
  });

  test('Escape and "Cancelar" leave selection mode', async ({ page, backend: _ }) => {
    await openCloset(page);
    await selectTwo(page);
    await page.keyboard.press('Escape');
    await expect(bar(page)).toHaveCount(0);
    await expect(page.locator('.garment-card.is-selected')).toHaveCount(0);

    await selectToggle(page).click();
    await expect(selectToggle(page)).toHaveText(/Cancelar/);
    await selectToggle(page).click();
    await expect(bar(page)).toHaveCount(0);
  });

  test('long press on a card starts selecting it (touch)', async ({ page, backend: _ }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'touch gesture');
    await openCloset(page);
    // Located by card (not by name): the accessible name changes once selecting starts.
    const photo = page.locator('app-clothing-card').filter({ hasText: 'Vestido floral' }).locator('.garment-open');
    await expect(photo).toHaveAccessibleName('Ver detalles de Vestido floral');
    await photo.dispatchEvent('pointerdown', { pointerType: 'touch', isPrimary: true });
    await page.waitForTimeout(600);
    await photo.dispatchEvent('pointerup', { pointerType: 'touch', isPrimary: true });

    await expect(bar(page)).toBeVisible();
    await expect(card(page, 'Vestido floral')).toHaveAttribute('aria-pressed', 'true');
  });
});
