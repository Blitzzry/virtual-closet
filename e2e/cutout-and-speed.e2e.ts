import { expect, fakeCutouts, garmentReply, openCloset, photoFiles, test } from './fixtures';
import type { MockBackend } from './fixtures';
import type { Page } from '@playwright/test';

const dialog = (page: Page) => page.getByRole('dialog');
const rows = (page: Page) => dialog(page).locator('.batch-list > li');
const uploads = (backend: MockBackend) =>
  backend.find('POST', '/storage/v1/object/images/').map((r) => r.path.split('.').pop());

async function upload(page: Page, count: number) {
  await openCloset(page);
  await page.getByRole('button', { name: 'Subir prenda' }).filter({ visible: true }).first().click();
  await dialog(page).locator('app-upload-zone input[type=file]').setInputFiles(photoFiles(count));
}

test.describe('Background removal', () => {
  test('a single photo is saved without its background', async ({ page, backend }) => {
    await fakeCutouts(page);
    await upload(page, 1);
    await expect(dialog(page).getByRole('button', { name: 'Usar foto original' })).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Guardar en el clóset' }).click();
    await expect(dialog(page).getByRole('heading', { name: '¡Prenda guardada en tu clóset!' })).toBeVisible();
    expect(uploads(backend)).toEqual(['webp']);
  });

  test('the user can keep the original photo', async ({ page, backend }) => {
    await fakeCutouts(page);
    await upload(page, 1);
    const image = dialog(page).locator('.review-img');
    await dialog(page).getByRole('button', { name: 'Usar foto original' }).click();
    await expect(image).toHaveAttribute('src', /^data:image\/jpeg/);
    await expect(dialog(page).getByRole('button', { name: 'Quitar el fondo' })).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Guardar en el clóset' }).click();
    await expect(dialog(page).getByRole('heading', { name: '¡Prenda guardada en tu clóset!' })).toBeVisible();
    expect(uploads(backend)).toEqual(['jpg']);
  });

  test('saving early waits for the cutout', async ({ page, backend }) => {
    await fakeCutouts(page, 1500);
    await upload(page, 1);
    await expect(dialog(page).getByText('Quitando el fondo…')).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Guardar en el clóset' }).click();
    await expect(dialog(page).getByRole('heading', { name: '¡Prenda guardada en tu clóset!' })).toBeVisible();
    expect(uploads(backend)).toEqual(['webp']);
  });

  test('without the model the original is kept and the user is told', async ({ page, backend }) => {
    await upload(page, 1);
    await expect(dialog(page).getByText('No pudimos quitar bien el fondo')).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Guardar en el clóset' }).click();
    await expect(dialog(page).getByRole('heading', { name: '¡Prenda guardada en tu clóset!' })).toBeVisible();
    expect(uploads(backend)).toEqual(['jpg']);
  });

  test('in a batch each photo chooses on its own', async ({ page, backend }) => {
    backend.aiReplies = [garmentReply('Camisa de lino blanca'), garmentReply('Pantalón chino', 'bottoms')];
    await fakeCutouts(page);
    await upload(page, 2);
    await rows(page).filter({ hasText: 'Camisa de lino blanca' }).getByRole('button').click();
    await dialog(page).getByRole('button', { name: 'Usar foto original' }).click();
    await dialog(page).getByRole('button', { name: 'Confirmar datos' }).click();
    await dialog(page).getByRole('button', { name: 'Guardar 2 en el clóset' }).click();
    await expect(dialog(page).getByRole('heading', { name: '¡Prendas guardadas!' })).toBeVisible();
    expect(uploads(backend).sort()).toEqual(['jpg', 'webp']);
  });

  test('a photo restored with undo still gets its cutout', async ({ page, backend }) => {
    backend.aiReplies = [garmentReply('Camisa de lino blanca'), garmentReply('Pantalón chino', 'bottoms')];
    await fakeCutouts(page, 5000);
    await upload(page, 2);
    await rows(page).filter({ hasText: 'Camisa de lino blanca' }).getByRole('button').click();
    await dialog(page).getByRole('button', { name: 'Descartar' }).click();
    await dialog(page).getByRole('button', { name: 'Deshacer' }).click();
    await rows(page).filter({ hasText: 'Camisa de lino blanca' }).getByRole('button').click();
    await expect(dialog(page).getByRole('button', { name: 'Usar foto original' })).toBeVisible({ timeout: 8000 });
  });
});

test.describe('Background removal runtime per device', () => {
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1';
  const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15';
  const LIGHT = { light: true, wasm: 'ort-wasm-simd-threaded.wasm' };
  const FULL = { light: false, wasm: 'ort-wasm-simd-threaded.asyncify.wasm' };

  for (const { device, userAgent, touch, expected } of [
    { device: 'iPhone', userAgent: IPHONE, touch: 5, expected: LIGHT },
    { device: 'iPad', userAgent: MAC, touch: 5, expected: LIGHT },
    { device: 'Mac', userAgent: MAC, touch: 0, expected: FULL },
  ]) {
    test(`${device} gets the ${expected.light ? 'light' : 'full'} runtime`, async ({ page, backend: _ }) => {
      await page.addInitScript(({ userAgent, touch }) => {
        Object.defineProperty(navigator, 'userAgent', { value: userAgent });
        Object.defineProperty(navigator, 'maxTouchPoints', { value: touch });
        class RecordingWorker {
          postMessage(m: { type: string }) {
            if (m.type === 'warmup') Object.assign(window, { warmup: m });
          }
          terminate() {}
        }
        Object.assign(window, { Worker: RecordingWorker });
      }, { userAgent, touch });
      await openCloset(page);
      await page.getByRole('button', { name: 'Subir prenda' }).filter({ visible: true }).first().click();

      const warmup = () => page.evaluate(() => (window as unknown as { warmup?: { light: boolean; wasmUrl: string } }).warmup);
      await expect.poll(warmup).toBeTruthy();
      const { light, wasmUrl } = (await warmup())!;
      expect({ light, wasm: wasmUrl.split('/').pop() }).toEqual(expected);
      // The file has to ship with the app: a missing one answers with index.html.
      const file = await page.request.head(wasmUrl);
      expect(file.headers()['content-type']).toBe('application/wasm');
    });
  }
});

test.describe('Analysis speed follows the Groq plan', () => {
  const limit = (tokens: number) => ({
    ...garmentReply('Prenda nueva'),
    rateLimit: { status: 200, limitTokens: tokens, remainingTokens: tokens - 2800 },
  });

  test('paid plan: the whole batch is analyzed at the same time', async ({ page, backend }) => {
    await page.addInitScript(() => localStorage.setItem('ai-tokens-per-minute', '250000'));
    backend.aiReplies = [limit(250_000)];
    backend.aiDelay = 1500;
    await upload(page, 6);
    await expect.poll(() => backend.aiMaxParallel).toBe(6);
    await expect(dialog(page).getByText('plan gratuito')).toHaveCount(0);
    await expect(rows(page).locator('.status-chip', { hasText: 'Lista' })).toHaveCount(6);
    expect(backend.aiCalls).toBe(6);
  });

  test('upgrading is noticed after the first answer, without any setting', async ({ page, backend }) => {
    backend.aiReplies = [limit(250_000)];
    await upload(page, 6);
    await expect(rows(page).locator('.status-chip', { hasText: 'Lista' })).toHaveCount(6, { timeout: 4000 });
    expect(await page.evaluate(() => localStorage.getItem('ai-tokens-per-minute'))).toBe('250000');
  });

  test('free plan: photos wait for the token budget', async ({ page, backend }) => {
    backend.aiReplies = [limit(8000)];
    await upload(page, 4);
    await expect(dialog(page).getByText('plan gratuito')).toBeVisible();
    await expect(rows(page).locator('.status-chip', { hasText: 'En espera' }).first()).toBeVisible({ timeout: 8000 });
    expect(backend.aiCalls).toBeLessThan(4);
  });
});
