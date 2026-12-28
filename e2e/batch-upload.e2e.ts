import { expect, garmentReply, notGarmentReply, photoFiles, rateLimitReply, test } from './fixtures';
import type { Page } from '@playwright/test';

const dialog = (page: Page) => page.getByRole('dialog');
const rows = (page: Page) => dialog(page).locator('.batch-list > li');
const row = (page: Page, text: string) => rows(page).filter({ hasText: text });

async function openUploader(page: Page) {
  await page.goto('/?view=closet');
  await expect(page.getByRole('list').locator('app-clothing-card')).toHaveCount(6);
  await page.getByRole('button', { name: 'Subir prenda' }).filter({ visible: true }).first().click();
  await expect(dialog(page).getByRole('heading', { name: 'Agrega una prenda' })).toBeVisible();
}

async function pick(page: Page, count: number) {
  await dialog(page).locator('app-upload-zone input[type=file]').setInputFiles(photoFiles(count));
}

test.describe('Multi-photo upload', () => {
  test('analyzes every photo and shows a summary row for each', async ({ page, backend }) => {
    backend.aiReplies = [
      garmentReply('Camisa de lino blanca', 'tops'),
      notGarmentReply('La imagen muestra una taza de café.'),
      garmentReply('Pantalón chino', 'bottoms'),
    ];
    await openUploader(page);
    await pick(page, 3);

    await expect(dialog(page).getByRole('heading', { name: 'Revisa tus prendas' })).toBeVisible();
    await expect(rows(page)).toHaveCount(3);
    await expect(dialog(page).locator('.summary-line')).toHaveText(
      '3 de 3 analizadas · 2 listas · 1 con problemas', // string: whitespace is normalized
    );

    const shirt = row(page, 'Camisa de lino blanca');
    await expect(shirt.locator('.status-chip')).toHaveText('Lista');
    await expect(shirt.locator('app-badge')).toHaveText('Superiores');
    await expect(shirt.locator('.row-brand')).toHaveText('Zara');
    // Photos 2 and 3 go out together, so either one can get this answer.
    await expect(row(page, 'taza de café').locator('.status-chip')).toHaveText('No es prenda');

    // Each photo is one ai-caller call, in the user's language.
    const calls = backend.find('POST', '/functions/v1/ai-caller');
    expect(calls).toHaveLength(3);
    expect(calls.every((c) => (c.body as { language: string }).language === 'es')).toBe(true);
  });

  test('a single photo keeps the one-by-one review', async ({ page, backend }) => {
    backend.aiReplies = [garmentReply('Camisa de lino blanca')];
    await openUploader(page);
    await pick(page, 1);
    await expect(dialog(page).getByText('Detectado por IA')).toBeVisible();
    await expect(dialog(page).locator('.batch-list')).toHaveCount(0);
  });

  test('more than 6 photos: the extra ones are left out with a notice', async ({ page, backend: _ }) => {
    await openUploader(page);
    await pick(page, 8);
    await expect(rows(page)).toHaveCount(6);
    await expect(dialog(page).getByText('Puedes subir hasta 6 fotos a la vez: 2 no se agregaron.')).toBeVisible();
  });

  test('a Groq rate limit pauses the photo and retries it', async ({ page, backend }) => {
    backend.aiReplies = [garmentReply('Camisa de lino blanca'), rateLimitReply(2), garmentReply('Pantalón chino', 'bottoms')];
    await openUploader(page);
    await pick(page, 2);

    const second = rows(page).nth(1);
    await expect(second.locator('.status-chip')).toContainText('En espera');
    await expect(second.locator('.status-chip')).toHaveText('Lista', { timeout: 10_000 });
    await expect(second).toContainText('Pantalón chino');
    expect(backend.aiCalls).toBe(3);
  });

  test('opening a photo lets you check and edit it, then returns to its row', async ({ page, backend }) => {
    backend.aiReplies = [garmentReply('Camisa de lino blanca'), garmentReply('Pantalón chino', 'bottoms')];
    await openUploader(page);
    await pick(page, 2);
    await expect(rows(page).locator('.status-chip', { hasText: 'Lista' })).toHaveCount(2);

    await row(page, 'Camisa de lino blanca').getByRole('button').click();
    await expect(dialog(page).getByRole('heading', { name: 'Camisa de lino blanca' })).toBeVisible();
    await expect(dialog(page).getByText('1 de 2')).toBeVisible();
    await expect(dialog(page).getByRole('button', { name: 'Resumen' })).toBeFocused();

    // Next / previous between photos.
    await dialog(page).getByRole('button', { name: 'Foto siguiente' }).click();
    await expect(dialog(page).getByRole('heading', { name: 'Pantalón chino' })).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Foto anterior' }).click();

    await dialog(page).getByLabel('Nombre').fill('Camisa de lino crema');
    await dialog(page).getByLabel('Categoría').selectOption('outerwear');
    await dialog(page).getByRole('button', { name: 'Confirmar datos' }).click();

    const edited = row(page, 'Camisa de lino crema');
    await expect(edited).toBeVisible();
    await expect(edited.locator('app-badge')).toHaveText('Chaquetas');
    await expect(edited.getByRole('button')).toBeFocused();
  });

  test('save all stores every ready garment and its photo', async ({ page, backend }) => {
    backend.aiReplies = [
      garmentReply('Camisa de lino blanca'),
      notGarmentReply('No es una prenda.'),
      garmentReply('Pantalón chino', 'bottoms'),
    ];
    await openUploader(page);
    await pick(page, 3);
    await dialog(page).getByRole('button', { name: 'Guardar 2 en el clóset' }).click();

    await expect(dialog(page).getByRole('heading', { name: '¡Prendas guardadas!' })).toBeVisible();
    await expect(rows(page).locator('.status-chip', { hasText: 'Guardada' })).toHaveCount(2);
    expect(backend.find('POST', '/storage/v1/object/images/')).toHaveLength(2);
    expect(backend.find('POST', '/rest/v1/garment')).toHaveLength(2);
    // The rejected photo is never stored.
    expect(backend.garments.map((g) => g.name)).toEqual(
      expect.arrayContaining(['Camisa de lino blanca', 'Pantalón chino']),
    );
    expect(backend.garments).toHaveLength(8);

    await dialog(page).getByRole('button', { name: 'Ver mi clóset' }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByRole('list').locator('app-clothing-card')).toHaveCount(8);
  });

  // Reported bug: photos downloaded from shops or named with emoji were
  // rejected by Storage, and «Analizar de nuevo» spent another AI call.
  test('photos with emoji or shop names are saved', async ({ page, backend }) => {
    backend.aiReplies = [garmentReply('Camiseta de fresas'), garmentReply('Sudadera azul', 'tops'), garmentReply('Trench coat', 'outerwear')];
    await openUploader(page);
    await dialog(page).locator('app-upload-zone input[type=file]').setInputFiles(
      photoFiles(3, ['Stylish RoseSeek Women’s Cherry Print Tee.jfif', 'Sudadera holgada de cuello alto con medio cierre ñ.jfif', '🦢♡🎀.jfif']),
    );
    await dialog(page).getByRole('button', { name: 'Guardar 3 en el clóset' }).click();
    await expect(dialog(page).getByRole('heading', { name: '¡Prendas guardadas!' })).toBeVisible();
    expect(backend.garments).toHaveLength(9);
  });

  test('a failed save is retried without analyzing again', async ({ page, backend }) => {
    backend.aiReplies = [garmentReply('Camisa de lino blanca'), garmentReply('Pantalón chino', 'bottoms')];
    await openUploader(page);
    await pick(page, 2);
    backend.failUploads = true;
    await dialog(page).getByRole('button', { name: 'Guardar 2 en el clóset' }).click();

    const shirt = row(page, 'Camisa de lino blanca');
    await expect(shirt.locator('.status-chip')).toHaveText('Sin guardar');
    await expect(shirt).toContainText('no hace falta analizarla otra vez');
    expect(backend.garments).toHaveLength(6);

    backend.failUploads = false;
    await dialog(page).getByRole('button', { name: 'Guardar 2 en el clóset' }).click();
    await expect(dialog(page).getByRole('heading', { name: '¡Prendas guardadas!' })).toBeVisible();
    expect(backend.garments).toHaveLength(8);
    expect(backend.find('POST', '/functions/v1/ai-caller')).toHaveLength(2);
  });

  test('a saved garment from this session deletes its own photo', async ({ page, backend }) => {
    backend.aiReplies = [garmentReply('Camisa de lino blanca'), garmentReply('Pantalón chino', 'bottoms')];
    await openUploader(page);
    await pick(page, 2);
    await dialog(page).getByRole('button', { name: 'Guardar 2 en el clóset' }).click();
    await expect(dialog(page).getByRole('heading', { name: '¡Prendas guardadas!' })).toBeVisible();
    const uploaded = backend.find('POST', '/storage/v1/object/images/').map((r) => r.path.replace('/storage/v1/object/images/', ''));
    await dialog(page).getByRole('button', { name: 'Ver mi clóset' }).click();

    // Delete the first one uploaded (not the last), without reloading.
    await page.locator('#select-toggle').click();
    await page.getByRole('button', { name: 'Seleccionar Camisa de lino blanca', exact: true }).click();
    await page.getByRole('group', { name: 'Acciones para las prendas seleccionadas' }).getByRole('button', { name: 'Eliminar' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Eliminar 1' }).click();

    await expect
      .poll(() => backend.find('DELETE', '/storage/v1/object/images').map((r) => (r.body as { prefixes: string[] }).prefixes))
      .toEqual([[decodeURIComponent(uploaded[0])]]);
  });

  test('discarding a photo can be undone', async ({ page, backend }) => {
    backend.aiReplies = [garmentReply('Camisa de lino blanca'), garmentReply('Pantalón chino', 'bottoms')];
    await openUploader(page);
    await pick(page, 2);
    await expect(rows(page).locator('.status-chip', { hasText: 'Lista' })).toHaveCount(2);

    await row(page, 'Camisa de lino blanca').getByRole('button').click();
    await dialog(page).getByRole('button', { name: 'Descartar' }).click();

    await expect(rows(page)).toHaveCount(1);
    await expect(dialog(page).getByText('Descartaste «Camisa de lino blanca»')).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Deshacer' }).click();

    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).first()).toContainText('Camisa de lino blanca');
    await expect(row(page, 'Camisa de lino blanca').getByRole('button')).toBeFocused();
    await expect(dialog(page).getByText('Descartaste')).toHaveCount(0);
  });

  test('without undo, the discard sticks after a few seconds', async ({ page, backend }) => {
    backend.aiReplies = [garmentReply('Camisa de lino blanca'), garmentReply('Pantalón chino', 'bottoms')];
    await openUploader(page);
    await pick(page, 2);
    await row(page, 'Pantalón chino').getByRole('button').click();
    await dialog(page).getByRole('button', { name: 'Descartar' }).click();

    await expect(dialog(page).getByText('Descartaste')).toHaveCount(0, { timeout: 8_000 });
    await expect(rows(page)).toHaveCount(1);
  });
});
