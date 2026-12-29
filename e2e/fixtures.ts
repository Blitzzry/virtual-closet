import { test as base, expect, type Page, type Route } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

/**
 * In-memory stand-in for Supabase (auth, REST, storage, edge functions) and
 * the Groq answers returned by `ai-caller`. Every request to *.supabase.co is
 * answered here, so tests never reach the real project.
 */

const envFile = readFileSync(join(__dirname, '../src/environments/environment.ts'), 'utf8');
const SUPABASE_URL = envFile.match(/SUPABASE_URL:\s*'([^']+)'/)![1];
const PROJECT_REF = new URL(SUPABASE_URL).hostname.split('.')[0];
export const USER_ID = '00000000-0000-4000-8000-00000000e2e0';

/** 1×1 beige PNG used for every garment photo. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP4/+/fGwAJYAPq0DcBwAAAAABJRU5ErkJggg==',
  'base64',
);

export interface GarmentRow {
  id: string;
  user_id: string;
  name: string;
  category: 'tops' | 'bottoms' | 'dresses' | 'outerwear' | 'shoes' | 'accessories';
  colors: string[];
  tags: string[];
  brand: string;
  material: string;
  notes: string;
  is_favorite: boolean;
  is_dirty: boolean;
  bucket_path: string;
  created_at: string;
}

export interface RecordedRequest {
  method: string;
  path: string;
  query: string;
  body: unknown;
}

type AiReply = { aiAnswer: unknown; rateLimit?: unknown };

const seedNames: [string, GarmentRow['category']][] = [
  ['Camiseta negra', 'tops'],
  ['Camisa de lino', 'tops'],
  ['Jeans rectos', 'bottoms'],
  ['Chaqueta de cuero', 'outerwear'],
  ['Tenis blancos', 'shoes'],
  ['Vestido floral', 'dresses'],
];

export function seedGarments(): GarmentRow[] {
  return seedNames.map(([name, category], i) => ({
    id: `g${i + 1}`,
    user_id: USER_ID,
    name,
    category,
    colors: ['#1F1B14', '#F5F0E8'],
    tags: ['casual'],
    brand: 'Marca',
    material: 'Algodón',
    notes: '',
    is_favorite: false,
    is_dirty: false,
    bucket_path: `${USER_ID}/${1000 + i}-g${i + 1}.jpg`,
    created_at: new Date(Date.UTC(2026, 0, 1 + i)).toISOString(),
  }));
}

/** Groq answer for a photo that is a garment. */
export function garmentReply(name: string, category: GarmentRow['category'] = 'tops'): AiReply {
  const item = { name, category, colors: ['#F5F0E8', '#8A6A2B'], tags: ['casual'], brand: 'Zara', material: 'Lino', notes: 'Prenda de prueba.' };
  return {
    aiAnswer: {
      usage: { total_tokens: 2800 },
      choices: [{ message: { content: JSON.stringify({ isGarment: true, item, reason: null }) } }],
    },
    // A generous limit so the queue never pauses unless a test asks for it.
    rateLimit: { status: 200, limitTokens: 1_000_000, remainingTokens: 1_000_000 },
  };
}

/** Groq answer for a photo with several garments, each with its box (0-1000). */
export function garmentsReply(garments: { name: string; category: GarmentRow['category']; box?: number[] }[]): AiReply {
  const items = garments.map(({ name, category, box }) => ({
    bbox_2d: box, name, category, colors: ['#F5F0E8'], tags: ['casual'], brand: 'Zara', material: 'Algodón', notes: '',
  }));
  return {
    aiAnswer: {
      usage: { total_tokens: 3200 },
      choices: [{ message: { content: JSON.stringify({ isGarment: true, items, item: items[0], reason: null }) } }],
    },
    rateLimit: { status: 200, limitTokens: 1_000_000, remainingTokens: 1_000_000 },
  };
}

/** Groq answer for a photo that is not a garment. */
export function notGarmentReply(reason: string): AiReply {
  return {
    aiAnswer: {
      usage: { total_tokens: 2700 },
      choices: [{ message: { content: JSON.stringify({ isGarment: false, item: null, reason }) } }],
    },
    rateLimit: { status: 200, limitTokens: 1_000_000, remainingTokens: 1_000_000 },
  };
}

/** Groq 429 forwarded by ai-caller, asking to retry after `seconds`. */
export function rateLimitReply(seconds: number): AiReply {
  return {
    aiAnswer: {
      error: {
        code: 'rate_limit_exceeded',
        message: `Rate limit reached for model. Please try again in ${seconds}s. Need more tokens?`,
      },
    },
    rateLimit: { status: 429, retryAfter: seconds },
  };
}

export class MockBackend {
  garments: GarmentRow[] = seedGarments();
  requests: RecordedRequest[] = [];
  /** Answers for successive ai-caller calls; the last one repeats. */
  aiReplies: AiReply[] = [garmentReply('Prenda nueva')];
  aiCalls = 0;
  /** How long each analysis takes, and the most that ran at the same time. */
  aiDelay = 0;
  aiMaxParallel = 0;
  private aiRunning = 0;
  /** Methods on the garment table that should fail with 500 (e.g. 'PATCH'). */
  failMethods = new Set<string>();
  /** Makes every image upload fail, like a dropped connection. */
  failUploads = false;

  find(method: string, pathPart: string) {
    return this.requests.filter((r) => r.method === method && r.path.includes(pathPart));
  }

  async install(page: Page) {
    // Offline-friendly: skip web fonts.
    await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
    // No real model download: without it the app keeps the original photo.
    // Tests about the cutout use `fakeCutouts` instead.
    await page.route(/huggingface\.co/, (r) => r.abort());
    await page.route((url) => url.hostname.endsWith('.supabase.co'), (route) => this.handle(route));
  }

  private async handle(route: Route) {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    let body: unknown = null;
    try {
      body = req.postDataJSON();
    } catch {
      body = req.postData();
    }
    this.requests.push({ method, path: url.pathname, query: decodeURIComponent(url.search), body });
    const p = url.pathname;

    // ---- REST: garment table ------------------------------------------------
    if (p === '/rest/v1/garment') {
      if (this.failMethods.has(method)) {
        return route.fulfill({ status: 500, headers: cors, contentType: 'application/json', body: '{"message":"e2e failure"}' });
      }
      const ids = idsFromQuery(url.searchParams.get('id'));
      if (method === 'GET') {
        const rows = [...this.garments].sort((a, b) => a.created_at.localeCompare(b.created_at));
        return json(route, rows);
      }
      if (method === 'POST') {
        const rows = (Array.isArray(body) ? body : [body]) as Partial<GarmentRow>[];
        for (const r of rows) {
          this.garments.push({ ...(r as GarmentRow), created_at: new Date().toISOString() });
        }
        return route.fulfill({ status: 201, headers: cors, body: '' });
      }
      if (method === 'PATCH') {
        this.garments = this.garments.map((g) =>
          ids.includes(g.id) ? { ...g, ...(body as Partial<GarmentRow>) } : g,
        );
        return route.fulfill({ status: 204, headers: cors, body: '' });
      }
      if (method === 'DELETE') {
        this.garments = this.garments.filter((g) => !ids.includes(g.id));
        return route.fulfill({ status: 204, headers: cors, body: '' });
      }
    }

    // ---- Storage --------------------------------------------------------------
    if (p === '/storage/v1/object/sign/images' && method === 'POST') {
      const { paths } = body as { paths: string[] };
      return json(
        route,
        paths.map((path) => ({ path, error: null, signedURL: `/object/sign/images/${path}?token=e2e` })),
      );
    }
    if (p.startsWith('/storage/v1/object/sign/images/')) {
      return route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
    }
    if (p.startsWith('/storage/v1/object/images/') && method === 'POST') {
      const key = p.replace('/storage/v1/object/', '');
      // Same key rule as Supabase Storage: emoji, accents or ’ are rejected.
      const name = decodeURIComponent(key.replace('images/', ''));
      if (this.failUploads || !/^(\w|\/|!|-|\.|\*|'|\(|\)| |&|\$|@|=|;|:|\+|,|\?)*$/.test(name)) {
        return route.fulfill({
          status: 400,
          headers: cors,
          contentType: 'application/json',
          body: JSON.stringify({ statusCode: '400', error: 'InvalidKey', message: `Invalid key: ${name}` }),
        });
      }
      return json(route, { Key: key, Id: key });
    }
    if (p === '/storage/v1/object/images' && method === 'DELETE') {
      return json(route, []);
    }

    // ---- Edge functions -------------------------------------------------------
    if (p === '/functions/v1/ai-caller') {
      const reply = this.aiReplies[Math.min(this.aiCalls, this.aiReplies.length - 1)];
      this.aiCalls++;
      this.aiMaxParallel = Math.max(this.aiMaxParallel, ++this.aiRunning);
      await new Promise((r) => setTimeout(r, this.aiDelay));
      this.aiRunning--;
      return json(route, reply);
    }

    // ---- Auth (sign-out, refresh…) and anything else -------------------------
    return json(route, {});
  }
}

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': '*',
};

function json(route: Route, data: unknown) {
  return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(data) });
}

/** `in.(a,b)` or `eq.a` → ['a', 'b'] */
function idsFromQuery(value: string | null): string[] {
  if (!value) return [];
  if (value.startsWith('in.(')) return value.slice(4, -1).split(',').map((s) => s.replace(/"/g, ''));
  if (value.startsWith('eq.')) return [value.slice(3)];
  return [];
}

function base64url(data: object) {
  return Buffer.from(JSON.stringify(data)).toString('base64url');
}

/** Stores a signed-in session the way supabase-js expects to find it. */
async function signIn(page: Page) {
  const now = Math.floor(Date.now() / 1000);
  const user = {
    id: USER_ID,
    aud: 'authenticated',
    role: 'authenticated',
    email: 'e2e@example.test',
    app_metadata: { provider: 'email' },
    user_metadata: { name: 'Ana' },
    created_at: new Date().toISOString(),
  };
  const accessToken = [
    base64url({ alg: 'HS256', typ: 'JWT' }),
    base64url({ sub: USER_ID, exp: now + 3600, role: 'authenticated', aud: 'authenticated' }),
    'e2e-signature',
  ].join('.');
  const session = {
    access_token: accessToken,
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: now + 3600,
    refresh_token: 'e2e-refresh',
    user,
  };
  await page.addInitScript(
    ([key, value]) => {
      localStorage.setItem(key, value);
      localStorage.setItem('language', 'es');
    },
    [`sb-${PROJECT_REF}-auth-token`, JSON.stringify(session)] as const,
  );
}

/** Replaces the background-removal worker: every photo gets a cutout after `ms`. */
export async function fakeCutouts(page: Page, ms = 0) {
  await page.addInitScript((delay) => {
    class FakeWorker {
      onmessage: ((e: { data: unknown }) => void) | null = null;
      postMessage(m: { type: string; id: number; blob: Blob }) {
        if (m.type !== 'remove') return;
        const blob = new Blob([m.blob], { type: 'image/webp' });
        setTimeout(() => this.onmessage?.({ data: { id: m.id, blob } }), delay);
      }
      terminate() {}
    }
    Object.assign(window, { Worker: FakeWorker });
  }, ms);
}

export const test = base.extend<{ backend: MockBackend }>({
  backend: async ({ page }, use) => {
    const backend = new MockBackend();
    await backend.install(page);
    await signIn(page);
    await use(backend);
  },
});

export { expect };

/** Opens the closet with the seeded garments loaded. */
export async function openCloset(page: Page) {
  await page.goto('/?view=closet');
  await expect(page.getByRole('list').locator('app-clothing-card')).toHaveCount(6);
}

/** PNG files for the multi-photo picker. */
export function photoFiles(count: number, names: string[] = []) {
  return Array.from({ length: count }, (_, i) => ({
    name: names[i] ?? `foto-${i + 1}.png`,
    mimeType: 'image/png',
    buffer: PNG,
  }));
}

/**
 * 300×400 photo with a red "hoodie" on top and blue "jeans" below, on white.
 * The AI gets it centered in a 400×400 square, so its boxes are
 * hoodie [200, 50, 800, 450] and jeans [350, 500, 650, 950].
 */
export function hoodieAndJeansPhoto(name = 'buzo-y-jean.png') {
  const [w, h] = [300, 400];
  const raw = Buffer.alloc((w * 3 + 1) * h, 255);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0; // PNG row filter: none
    for (let x = 0; x < w; x++) {
      const hoodie = x >= 30 && x < 270 && y >= 20 && y < 180;
      const jeans = x >= 90 && x < 210 && y >= 200 && y < 380;
      if (hoodie || jeans) raw.set(hoodie ? [200, 30, 30] : [30, 30, 200], y * (w * 3 + 1) + 1 + x * 3);
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  const buffer = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
  return { name, mimeType: 'image/png', buffer };
}
