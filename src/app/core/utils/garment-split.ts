import { AiAnswer, ClothingItem } from "../models/interface";

/** Part of a photo, as fractions (0 to 1) of its width and height. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface DetectedGarment {
  item: ClothingItem;
  /** Null when the AI gave no usable position: keep the whole photo. */
  box: Box | null;
}

/** Shape of every garment photo in the closet; cards crop to it. */
const CARD_RATIO = 3 / 4;
const MAX_SIDE = 1024;
/**
 * Room added on each side of a garment. The AI often misses a hem or a sleeve
 * by 10-35% of its size, and removing the background tightens it again.
 */
const MARGIN = 0.4;
/** Room kept even where another garment is right next to it. */
const MIN_MARGIN = 0.03;
/** Boxes thinner than this are a detection mistake, not a garment. */
const MIN_SIDE = 0.03;

/** Every garment in the AI answer (`item` is the older, one-garment format). */
export function garmentsIn(answer: AiAnswer): DetectedGarment[] {
  if (!answer?.isGarment) return [];
  const items = answer.items?.length ? answer.items : [answer.item];
  return items
    .filter((i) => !!i?.name)
    .map((i) => {
      const { bbox_2d, ...item } = i!;
      return { item, box: parseBox(bbox_2d) };
    });
}

/**
 * Qwen gives [x1, y1, x2, y2] on a 0-1000 scale, but sometimes answers with
 * 0-1 fractions instead.
 */
export function parseBox(raw: unknown): Box | null {
  if (!Array.isArray(raw) || raw.length !== 4) return null;
  if (!raw.every((n) => typeof n === "number" && Number.isFinite(n))) return null;
  const scale = Math.max(...raw) <= 1 ? 1 : 1000;
  const [x1, y1, x2, y2] = raw.map((n) => Math.min(1, Math.max(0, n / scale)));
  const box = {
    left: Math.min(x1, x2),
    top: Math.min(y1, y2),
    right: Math.max(x1, x2),
    bottom: Math.max(y1, y2),
  };
  return isUsable(box) ? box : null;
}

function isUsable(box: Box): boolean {
  return box.right - box.left >= MIN_SIDE && box.bottom - box.top >= MIN_SIDE;
}

/**
 * The photo as the AI must see it: centered in a square. Qwen measures boxes
 * as if every image were square, so in tall or wide photos they landed on the
 * wrong garment.
 */
export async function toSquareDataUrl(photo: Blob): Promise<string> {
  const image = await loadImage(photo);
  const { naturalWidth: w, naturalHeight: h } = image;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = Math.max(w, h);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, (canvas.width - w) / 2, (canvas.height - h) / 2);
  return canvas.toDataURL("image/jpeg", 0.8);
}

/** From a box in that square to the same box in the photo. */
export function fromSquare(box: Box, photoWidth: number, photoHeight: number): Box {
  const side = Math.max(photoWidth, photoHeight);
  const map = (v: number, size: number) =>
    Math.min(1, Math.max(0, (v * side - (side - size) / 2) / size));
  return {
    left: map(box.left, photoWidth),
    top: map(box.top, photoHeight),
    right: map(box.right, photoWidth),
    bottom: map(box.bottom, photoHeight),
  };
}

/** Grows a box by MARGIN, at most halfway to the garments next to it. */
export function withRoom(box: Box, others: Box[]): Box {
  const w = box.right - box.left;
  const h = box.bottom - box.top;
  let [left, top, right, bottom] = [MARGIN * w, MARGIN * h, MARGIN * w, MARGIN * h];
  const half = (gap: number, size: number) => Math.max(gap / 2, MIN_MARGIN * size);
  for (const o of others) {
    const sameRow = o.top < box.bottom && o.bottom > box.top;
    const sameColumn = o.left < box.right && o.right > box.left;
    const dx = o.left + o.right - box.left - box.right;
    const dy = o.top + o.bottom - box.top - box.bottom;
    // Overlapping boxes touch on both axes: only the main direction counts.
    if (sameRow && (!sameColumn || Math.abs(dx) > Math.abs(dy))) {
      if (dx > 0) right = Math.min(right, half(o.left - box.right, w));
      else left = Math.min(left, half(box.left - o.right, w));
    } else if (sameColumn) {
      if (dy > 0) bottom = Math.min(bottom, half(o.top - box.bottom, h));
      else top = Math.min(top, half(box.top - o.bottom, h));
    }
  }
  return {
    left: Math.max(0, box.left - left),
    top: Math.max(0, box.top - top),
    right: Math.min(1, box.right + right),
    bottom: Math.min(1, box.bottom + bottom),
  };
}

/**
 * Pixels to cut from the photo, and where they go on a 3:4 canvas. The garment
 * is centered whole: cards fill a 3:4 frame, so a bare crop of some long jeans
 * would lose the waist and the hems.
 */
export function cropLayout(photoWidth: number, photoHeight: number, box: Box) {
  const sx = box.left * photoWidth;
  const sy = box.top * photoHeight;
  const sw = box.right * photoWidth - sx;
  const sh = box.bottom * photoHeight - sy;

  const fullHeight = Math.max(sh, sw / CARD_RATIO);
  const scale = Math.min(1, MAX_SIDE / fullHeight);
  const height = Math.max(1, Math.round(fullHeight * scale));
  const width = Math.max(1, Math.round(fullHeight * CARD_RATIO * scale));
  const dw = Math.min(width, Math.max(1, Math.round(sw * scale)));
  const dh = Math.min(height, Math.max(1, Math.round(sh * scale)));
  return {
    sx, sy, sw, sh, width, height, dw, dh,
    dx: Math.floor((width - dw) / 2),
    dy: Math.floor((height - dh) / 2),
  };
}

/**
 * Cuts each box (as the AI gave it, in the square) out of the photo. Null
 * where there is no usable box.
 */
export async function cropGarments(photo: Blob, squareBoxes: (Box | null)[]): Promise<(Blob | null)[]> {
  const image = await loadImage(photo);
  const boxes = squareBoxes.map((b) => {
    const box = b && fromSquare(b, image.naturalWidth, image.naturalHeight);
    return box && isUsable(box) ? box : null;
  });
  const crops: (Blob | null)[] = [];
  for (const box of boxes) {
    const others = boxes.filter((o): o is Box => o !== null && o !== box);
    crops.push(box ? await cropOne(image, withRoom(box, others)) : null);
  }
  return crops;
}

async function loadImage(photo: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(photo);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function cropOne(image: HTMLImageElement, box: Box): Promise<Blob | null> {
  const l = cropLayout(image.naturalWidth, image.naturalHeight, box);
  const canvas = document.createElement("canvas");
  canvas.width = l.width;
  canvas.height = l.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.resolve(null);
  // JPEG has no transparency: photos already cut out get a white background.
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, l.width, l.height);
  const draw = () => ctx.drawImage(image, l.sx, l.sy, l.sw, l.sh, l.dx, l.dy, l.dw, l.dh);
  draw();
  // Fill the sides with the photo's own background so the crop blends in.
  ctx.fillStyle = edgeColor(ctx.getImageData(l.dx, l.dy, l.dw, l.dh));
  ctx.fillRect(0, 0, l.width, l.height);
  draw();
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
}

/** Median color along the border: mostly background, whatever pokes out. */
export function edgeColor({ data, width, height }: Pick<ImageData, "data" | "width" | "height">): string {
  const channels: number[][] = [[], [], []];
  const add = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    channels.forEach((c, k) => c.push(data[i + k]));
  };
  for (let x = 0; x < width; x++) { add(x, 0); add(x, height - 1); }
  for (let y = 0; y < height; y++) { add(0, y); add(width - 1, y); }
  const [r, g, b] = channels.map((c) => c.sort((a, z) => a - z)[c.length >> 1]);
  return `rgb(${r}, ${g}, ${b})`;
}
