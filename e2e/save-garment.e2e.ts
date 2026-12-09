import { expect, garmentReply, photoFiles, test } from './fixtures';
import type { Page } from '@playwright/test';

const dialog = (page: Page) => page.getByRole('dialog');
const cards = (page: Page) => page.getByRole('list').locator('app-clothing-card');

async function analyzeOne(page: Page, fileName: string) {
  await page.goto('/?view=closet');
  await expect(cards(page)).toHaveCount(6);
  await page.getByRole('button', { name: 'Subir prenda' }).filter({ visible: true }).first().click();
  await dialog(page).locator('app-upload-zone input[type=file]').setInputFiles(photoFiles(1, [fileName]));
  await expect(dialog(page).getByText('Detectado por IA')).toBeVisible();
}

// Reported bug: photos named with emoji or shop titles showed "¡Prenda
// guardada!", but Storage rejected the key and the garment never existed.
test.describe('Saving a single garment', () => {
  for (const fileName of ['🦢♡🎀.jfif', 'Stylish RoseSeek Women’s Cherry Print Tee.jpg']) {
    test(`saves a photo named "${fileName}"`, async ({ page, backend }) => {
      backend.aiReplies = [garmentReply('Camiseta con estampado')];
      await analyzeOne(page, fileName);
      await dialog(page).getByRole('button', { name: 'Guardar en el clóset' }).click();
      await expect(dialog(page).getByRole('heading', { name: '¡Prenda guardada en tu clóset!' })).toBeVisible();

      const [upload] = backend.find('POST', '/storage/v1/object/images/');
      expect(upload.path).toMatch(/\/images\/[0-9a-f-]+\/\d+-[0-9a-f-]{36}\.jpg$/);
      expect(backend.garments.some((g) => g.name === 'Camiseta con estampado')).toBe(true);

      // Opening and closing dialogs must not wipe the new card.
      await dialog(page).getByRole('button', { name: 'Ver mi clóset' }).click();
      await expect(cards(page)).toHaveCount(7);
      await page.reload();
      await expect(cards(page)).toHaveCount(7);
    });
  }

  test('a failed upload says so and adds nothing', async ({ page, backend }) => {
    backend.aiReplies = [garmentReply('Camiseta con estampado')];
    backend.failUploads = true;
    await analyzeOne(page, 'foto.png');
    await dialog(page).getByRole('button', { name: 'Guardar en el clóset' }).click();

    await expect(dialog(page).getByRole('alert')).toHaveText(
      'No pudimos guardar la prenda. Revisa tu conexión e inténtalo de nuevo.',
    );
    await expect(dialog(page).getByRole('heading', { name: '¡Prenda guardada en tu clóset!' })).toHaveCount(0);
    expect(backend.find('POST', '/rest/v1/garment')).toHaveLength(0);

    // Retry works once the connection is back.
    backend.failUploads = false;
    await dialog(page).getByRole('button', { name: 'Guardar en el clóset' }).click();
    await expect(dialog(page).getByRole('heading', { name: '¡Prenda guardada en tu clóset!' })).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Ver mi clóset' }).click();
    await expect(cards(page)).toHaveCount(7);
  });
});
