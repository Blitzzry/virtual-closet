import { expect, fakeCutouts, garmentReply, garmentsReply, hoodieAndJeansPhoto, openCloset, photoFiles, test } from './fixtures';
import type { Locator, Page } from '@playwright/test';

const dialog = (page: Page) => page.getByRole('dialog');
const rows = (page: Page) => dialog(page).locator('.batch-list > li');
const row = (page: Page, text: string) => rows(page).filter({ hasText: text });
const cards = (page: Page) => page.getByRole('list').locator('app-clothing-card');

const HOODIE = { name: 'Buzo rojo', category: 'tops' as const, box: [200, 50, 800, 450] };
const JEANS = { name: 'Jean azul', category: 'bottoms' as const, box: [350, 500, 650, 950] };

async function pick(page: Page, files: ReturnType<typeof photoFiles>) {
  await openCloset(page);
  await page.getByRole('button', { name: 'Subir prenda' }).filter({ visible: true }).first().click();
  await dialog(page).locator('app-upload-zone input[type=file]').setInputFiles(files);
}

/** Which garments can be seen in an image, and its shape. */
function seenIn(img: Locator) {
  return img.evaluate(async (el: HTMLImageElement) => {
    await el.decode();
    const canvas = document.createElement('canvas');
    canvas.width = el.naturalWidth;
    canvas.height = el.naturalHeight;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(el, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let red = 0, blue = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] > 150 && data[i + 2] < 90) red++;
      if (data[i + 2] > 150 && data[i] < 90) blue++;
    }
    const min = data.length / 4 / 50; // ignore stray JPEG pixels
    return { hoodie: red > min, jeans: blue > min, ratio: +(canvas.width / canvas.height).toFixed(2) };
  });
}

test.describe('Several garments in one photo', () => {
  test('a single photo is split, each garment with its own crop', async ({ page, backend }) => {
    backend.aiReplies = [garmentsReply([HOODIE, JEANS])];
    await pick(page, [hoodieAndJeansPhoto()]);

    await expect(rows(page)).toHaveCount(2);
    await expect(dialog(page).getByText('Encontramos varias prendas en una misma foto')).toBeVisible();
    await expect(dialog(page).locator('.eyebrow')).toHaveText('1 foto');
    await expect(row(page, 'Jean azul')).toContainText('Separada de «buzo-y-jean.png»');
    expect(await seenIn(row(page, 'Buzo rojo').locator('img'))).toEqual({ hoodie: true, jeans: false, ratio: 0.75 });
    expect(await seenIn(row(page, 'Jean azul').locator('img'))).toEqual({ hoodie: false, jeans: true, ratio: 0.75 });

    await dialog(page).getByRole('button', { name: 'Guardar 2 en el clóset' }).click();
    await expect(dialog(page).getByRole('heading', { name: '¡Prendas guardadas!' })).toBeVisible();
    expect(new Set(backend.find('POST', '/storage/v1/object/images/').map((r) => r.path)).size).toBe(2);
    const saved = backend.find('POST', '/rest/v1/garment').map((r) => r.body as Record<string, unknown>);
    expect(saved.map((g) => [g['name'], g['category']])).toEqual([['Buzo rojo', 'tops'], ['Jean azul', 'bottoms']]);
    expect(backend.aiCalls).toBe(1);
    // Boxes are only reliable on square images.
    const sent = (backend.find('POST', '/functions/v1/ai-caller')[0].body as { image: string }).image;
    const size = await page.evaluate(async (src) => {
      const i = new Image();
      i.src = src;
      await i.decode();
      return [i.naturalWidth, i.naturalHeight];
    }, `data:image/jpeg;base64${sent}`);
    expect(size[0]).toBe(size[1]);
    await dialog(page).getByRole('button', { name: 'Ver mi clóset' }).click();
    await expect(cards(page)).toHaveCount(8);
  });

  test('inside a multi-photo upload only that photo is split', async ({ page, backend }) => {
    backend.aiReplies = [garmentsReply([HOODIE, JEANS]), garmentReply('Camisa de lino blanca'), garmentReply('Gorra', 'accessories')];
    await pick(page, [hoodieAndJeansPhoto(), ...photoFiles(2)]);
    await expect(dialog(page).locator('.summary-line')).toHaveText('3 de 3 analizadas · 4 listas');
    // Both garments take the place of their photo. The other two photos are
    // analyzed at the same time, so their answers can come in any order.
    await expect(rows(page).locator('.row-name')).toHaveText(['Buzo rojo', 'Jean azul', /Camisa|Gorra/, /Camisa|Gorra/]);
  });

  test('the whole photo can be used instead of the crop, keeping edits', async ({ page, backend }) => {
    backend.aiReplies = [garmentsReply([HOODIE, JEANS])];
    await pick(page, [hoodieAndJeansPhoto()]);
    await row(page, 'Buzo rojo').getByRole('button').click();
    await dialog(page).getByLabel('Nombre').fill('Conjunto deportivo');
    await dialog(page).getByRole('button', { name: 'Usar foto completa' }).click();
    await expect(dialog(page).getByRole('button', { name: 'Usar recorte' })).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Confirmar datos' }).click();
    expect(await seenIn(row(page, 'Conjunto deportivo').locator('img'))).toMatchObject({ hoodie: true, jeans: true });

    // The other garment is not needed any more.
    await row(page, 'Jean azul').getByRole('button').click();
    await dialog(page).getByRole('button', { name: 'Descartar' }).click();
    await dialog(page).getByRole('button', { name: 'Guardar 1 en el clóset' }).click();
    await dialog(page).getByRole('button', { name: 'Ver mi clóset' }).click();
    await expect(cards(page)).toHaveCount(7);
    // The closet shows the chosen version, not a released image.
    expect(await seenIn(cards(page).last().locator('img'))).toMatchObject({ hoodie: true, jeans: true });
  });

  test('without a usable box the garment keeps the whole photo', async ({ page, backend }) => {
    backend.aiReplies = [garmentsReply([HOODIE, { ...JEANS, box: undefined }])];
    await pick(page, [hoodieAndJeansPhoto()]);
    await expect(rows(page)).toHaveCount(2);
    expect(await seenIn(row(page, 'Jean azul').locator('img'))).toMatchObject({ hoodie: true, jeans: true });
    await row(page, 'Jean azul').getByRole('button').click();
    await expect(dialog(page).getByRole('button', { name: 'Usar foto completa' })).toHaveCount(0);
  });

  test('one garment in the new format keeps the simple review', async ({ page, backend }) => {
    backend.aiReplies = [garmentsReply([HOODIE])];
    await pick(page, [hoodieAndJeansPhoto()]);
    await expect(dialog(page).getByText('Detectado por IA')).toBeVisible();
    await expect(dialog(page).locator('.batch-list')).toHaveCount(0);
  });

  test('each separated garment also loses its background', async ({ page, backend }) => {
    await fakeCutouts(page, 300);
    backend.aiReplies = [garmentsReply([HOODIE, JEANS])];
    await pick(page, [hoodieAndJeansPhoto()]);
    await row(page, 'Buzo rojo').getByRole('button').click();
    await dialog(page).getByRole('button', { name: 'Dejar el fondo' }).click();
    await dialog(page).getByRole('button', { name: 'Confirmar datos' }).click();
    // Each cutout comes from its own crop, not from the whole photo.
    expect(await seenIn(row(page, 'Jean azul').locator('img'))).toMatchObject({ hoodie: false, jeans: true });
    await dialog(page).getByRole('button', { name: 'Guardar 2 en el clóset' }).click();
    await expect(dialog(page).getByRole('heading', { name: '¡Prendas guardadas!' })).toBeVisible();
    const types = backend.find('POST', '/storage/v1/object/images/').map((r) => r.path.split('.').pop());
    expect(types).toEqual(['jpg', 'webp']);
  });

  test('the late cutout of a crop never replaces the whole photo', async ({ page, backend }) => {
    await fakeCutouts(page, 1500);
    backend.aiReplies = [garmentsReply([HOODIE, JEANS])];
    await pick(page, [hoodieAndJeansPhoto()]);
    await row(page, 'Buzo rojo').getByRole('button').click();
    await dialog(page).getByRole('button', { name: 'Usar foto completa' }).click();
    await page.waitForTimeout(2500);
    await expect(dialog(page).getByRole('button', { name: 'Dejar el fondo' })).toBeVisible();
    expect(await seenIn(dialog(page).locator('.review-img'))).toMatchObject({ hoodie: true, jeans: true });
  });
});
