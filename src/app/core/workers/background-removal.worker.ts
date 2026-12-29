/// <reference lib="webworker" />
import type * as Ort from 'onnxruntime-web/webgpu';

/**
 * Removes the background of a photo inside the browser, off the main thread.
 * Nothing is uploaded: the model is downloaded once and kept in Cache Storage.
 *
 * Both models are Apache-2.0 and pinned to a commit:
 * - ISNet (88 MB) needs WebGPU: ~0.2 s per photo.
 * - U²-Netp (4.6 MB) runs on any CPU: ~1.6 s per photo, rougher edges.
 *
 * iPhone and iPad always use the light setup: the CPU-only runtime with U²-Netp.
 * The WebGPU runtime peaks above 1 GB in WebKit, and iOS kills the page for it.
 */
interface Model {
  url: string;
  provider: 'webgpu' | 'wasm';
  size: number;
  mean: number[];
  std: number[];
}

const ISNET: Model = {
  url: 'https://huggingface.co/Ko033/isnet-general-use-onnx/resolve/5349b617911fd60c619b52f32e2b593517b78df3/onnx/model_fp16.onnx',
  provider: 'webgpu',
  size: 1024,
  mean: [0.5, 0.5, 0.5],
  std: [1, 1, 1],
};
const U2NETP: Model = {
  url: 'https://huggingface.co/BritishWerewolf/U-2-Netp/resolve/7112208dbac3a3642496c8d54e2f0f9bb3dc1dc8/onnx/model.onnx',
  provider: 'wasm',
  size: 320,
  mean: [0.485, 0.456, 0.406],
  std: [0.229, 0.224, 0.225],
};
const CACHE = 'background-removal-v1';

/** The closet shows garments in 3:4 frames. */
const FRAME_RATIO = 3 / 4;
const FRAME_MARGIN = 0.06;

export type CutoutRequest =
  | { type: 'warmup'; wasmUrl: string; light: boolean }
  | { type: 'remove'; id: number; blob: Blob };
export interface CutoutResponse {
  id: number;
  /** null: the cutout is not reliable, keep the original photo. */
  blob: Blob | null;
}

type Session = Ort.InferenceSession;
let runtime: Promise<typeof Ort>;
let light = false;
const sessions = new Map<Model, Promise<Session>>();
let gpuFailed = false;

async function loadRuntime(wasmUrl: string): Promise<typeof Ort> {
  const ort = light ? await import('onnxruntime-web/wasm') : await import('onnxruntime-web/webgpu');
  ort.env.wasm.wasmPaths = { wasm: wasmUrl };
  ort.env.wasm.numThreads = 1; // threads need cross-origin isolation headers
  return ort;
}

async function canUseIsnet(): Promise<boolean> {
  const nav = navigator as unknown as {
    connection?: { saveData?: boolean };
    gpu?: { requestAdapter(): Promise<{ features: Set<string> } | null> };
  };
  if (light || gpuFailed || nav.connection?.saveData) return false;
  const adapter = await nav.gpu?.requestAdapter().catch(() => null);
  return adapter?.features.has('shader-f16') ?? false;
}

async function fetchModel(url: string): Promise<ArrayBuffer> {
  // Cache Storage is missing on insecure origins and in some private modes.
  const cache = await globalThis.caches?.open(CACHE).catch(() => null);
  const hit = await cache?.match(url);
  if (hit) return hit.arrayBuffer();
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Model download failed: ${res.status}`);
  const copy = res.clone();
  const [buffer] = await Promise.all([res.arrayBuffer(), cache?.put(url, copy).catch(() => {})]);
  return buffer;
}

function load(model: Model): Promise<Session> {
  let session = sessions.get(model);
  if (!session) {
    session = Promise.all([runtime, fetchModel(model.url)]).then(([ort, data]) =>
      ort.InferenceSession.create(data, { executionProviders: [model.provider], logSeverityLevel: 3 }),
    );
    sessions.set(model, session);
    // A failed download must not block later photos.
    session.catch(() => sessions.delete(model));
  }
  return session;
}

/** Foreground probability per pixel, `size × size`. */
async function predict(model: Model, image: ImageBitmap): Promise<Float32Array> {
  const session = await load(model);
  const ort = await runtime;
  const { size, mean, std } = model;
  const ctx = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0, size, size);
  const { data } = ctx.getImageData(0, 0, size, size);
  const n = size * size;
  const input = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) input[c * n + i] = (data[i * 4 + c] / 255 - mean[c]) / std[c];
  }
  const tensor = new ort.Tensor('float32', input, [1, 3, size, size]);
  const outputs = await session.run({ [session.inputNames[0]]: tensor });
  const output = outputs[session.outputNames[0]];
  const mask = (await output.getData()) as Float32Array;
  output.dispose();
  return mask;
}

/**
 * Turns the probabilities into opacity and finds the garment. Returns null when
 * the model hesitates (large see-through areas), finds nothing, or finds no
 * background, because a bad cutout is worse than the original photo.
 */
function readMask(mask: Float32Array, size: number) {
  const alpha = new Uint8ClampedArray(size * size);
  let solid = 0;
  let unsure = 0;
  let [left, top, right, bottom] = [size, size, -1, -1];
  for (let i = 0; i < alpha.length; i++) {
    const p = mask[i];
    if (p > 0.9) solid++;
    else if (p > 0.1) unsure++;
    alpha[i] = ((p - 0.1) / 0.8) * 255; // clamps to 0–255 and drops faint haze
    if (p > 0.5) {
      const x = i % size;
      const y = (i / size) | 0;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  const found = solid / alpha.length;
  if (found < 0.02 || found > 0.97 || unsure / (solid + unsure) > 0.3) return null;
  return {
    alpha,
    size,
    box: { x: left / size, y: top / size, w: (right - left + 1) / size, h: (bottom - top + 1) / size },
  };
}

/** ISNet first; U²-Netp without a GPU, or as a second opinion when ISNet hesitates. */
async function findGarment(image: ImageBitmap) {
  if (await canUseIsnet()) {
    try {
      const found = readMask(await predict(ISNET, image), ISNET.size);
      if (found) return found;
    } catch (err) {
      console.warn('Background removal: falling back to the small model', err);
      gpuFailed = true;
    }
  }
  return readMask(await predict(U2NETP, image), U2NETP.size);
}

async function cutOut(blob: Blob): Promise<Blob | null> {
  const image = await createImageBitmap(blob);
  try {
    const result = await findGarment(image);
    if (!result) return null;
    const { size } = result;

    const maskCanvas = new OffscreenCanvas(size, size);
    const maskCtx = maskCanvas.getContext('2d')!;
    const pixels = maskCtx.createImageData(size, size);
    result.alpha.forEach((a, i) => (pixels.data[i * 4 + 3] = a));
    maskCtx.putImageData(pixels, 0, 0);

    // Center the garment in a 3:4 frame so the closet never crops it.
    const w = result.box.w * image.width;
    const h = result.box.h * image.height;
    const frameW = Math.ceil(Math.max(w, h * FRAME_RATIO) * (1 + FRAME_MARGIN * 2));
    const frameH = Math.ceil(frameW / FRAME_RATIO);
    const x = (frameW - w) / 2 - result.box.x * image.width;
    const y = (frameH - h) / 2 - result.box.y * image.height;
    const frame = new OffscreenCanvas(frameW, frameH);
    const ctx = frame.getContext('2d')!;
    ctx.drawImage(image, x, y);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(maskCanvas, x, y, image.width, image.height);
    // Browsers that can't write WebP (Safari) return PNG, also transparent.
    return await frame.convertToBlob({ type: 'image/webp', quality: 0.85 });
  } finally {
    image.close();
  }
}

/** One photo at a time: a session can't run two inferences at once. */
let queue: Promise<unknown> = Promise.resolve();

addEventListener('message', ({ data }: MessageEvent<CutoutRequest>) => {
  if (data.type === 'warmup') {
    light = data.light;
    runtime = loadRuntime(data.wasmUrl);
    canUseIsnet()
      .then((gpu) => load(gpu ? ISNET : U2NETP))
      .catch((err) => console.warn('Background removal: model not available', err));
    return;
  }
  queue = queue.then(async () => {
    let blob: Blob | null = null;
    try {
      blob = await cutOut(data.blob);
    } catch (err) {
      console.warn('Background removal failed, keeping the original photo', err);
    }
    postMessage({ id: data.id, blob } satisfies CutoutResponse);
  });
});
