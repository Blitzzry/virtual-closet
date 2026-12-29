import { AiAnswer, AiItem } from '../models/interface';
import { cropLayout, edgeColor, fromSquare, garmentsIn, parseBox, withRoom } from './garment-split';

const item = (name: string, bbox_2d?: unknown) => ({ name, category: 'tops', bbox_2d }) as AiItem;

describe('parseBox', () => {
  it('reads the 0-1000 scale and 0-1 fractions the same way', () => {
    const box = { left: 0.1, top: 0.2, right: 0.9, bottom: 0.5 };
    expect(parseBox([100, 200, 900, 500])).toEqual(box);
    expect(parseBox([0.1, 0.2, 0.9, 0.5])).toEqual(box);
  });

  it('fixes swapped corners and clamps to the photo', () => {
    expect(parseBox([900, 500, -20, 1040])).toEqual({ left: 0, top: 0.5, right: 0.9, bottom: 1 });
  });

  it('rejects anything that is not a usable box', () => {
    for (const bad of [undefined, null, 'x', [1, 2, 3], [1, 2, '3', 4], [NaN, 0, 1, 1], [500, 0, 510, 900]]) {
      expect(parseBox(bad)).toBeNull();
    }
  });
});

describe('garmentsIn', () => {
  it('returns every garment, without the box inside the item', () => {
    const found = garmentsIn({
      isGarment: true, item: null, reason: null,
      items: [item('Buzo', [0, 0, 1000, 500]), item('Jean')],
    });
    expect(found.map((g) => g.item.name)).toEqual(['Buzo', 'Jean']);
    expect(found[0].box).toEqual({ left: 0, top: 0, right: 1, bottom: 0.5 });
    expect(found[1].box).toBeNull();
    expect('bbox_2d' in found[0].item).toBe(false);
  });

  it('still understands the one-garment answer', () => {
    expect(garmentsIn({ isGarment: true, item: item('Buzo'), reason: null })).toHaveLength(1);
  });

  it('is empty when there is no garment', () => {
    expect(garmentsIn({ isGarment: false, item: null, reason: 'Una taza' })).toEqual([]);
    expect(garmentsIn({ isGarment: true, items: [], item: null, reason: null })).toEqual([]);
    expect(garmentsIn({} as AiAnswer)).toEqual([]);
  });
});

describe('fromSquare', () => {
  it('takes out the bars added to a tall or wide photo', () => {
    const full = { left: 0, top: 0, right: 1, bottom: 1 };
    expect(fromSquare({ left: 0.25, top: 0, right: 0.75, bottom: 1 }, 500, 1000)).toEqual(full);
    expect(fromSquare({ left: 0, top: 0.25, right: 1, bottom: 0.75 }, 1000, 500)).toEqual(full);
    expect(fromSquare(full, 500, 1000)).toEqual(full); // bars are clamped away
  });
});

describe('withRoom', () => {
  const top = { left: 0.3, top: 0.2, right: 0.7, bottom: 0.4 };
  const under = { left: 0.3, top: 0.5, right: 0.7, bottom: 0.9 };

  it('adds room, but stops halfway to the garment below', () => {
    const r = withRoom(top, [under]);
    expect(r.bottom).toBeCloseTo(0.45);
    expect(r.top).toBeCloseTo(0.12);
    expect(r.left).toBeCloseTo(0.14);
    expect(withRoom(under, [top]).top).toBeCloseTo(0.45);
  });

  it('barely grows toward a garment it overlaps, and stays in the photo', () => {
    const r = withRoom(top, [{ ...under, top: 0.35 }]);
    expect(r.bottom).toBeCloseTo(0.406, 3);
    expect(withRoom({ left: 0, top: 0, right: 1, bottom: 1 }, [])).toEqual({ left: 0, top: 0, right: 1, bottom: 1 });
  });
});

describe('cropLayout', () => {
  it('fits tall and wide garments whole inside a 3:4 frame', () => {
    const boxes = [
      { left: 0.4, top: 0, right: 0.6, bottom: 1 },
      { left: 0, top: 0.4, right: 1, bottom: 0.6 },
    ];
    for (const box of boxes) {
      const l = cropLayout(3000, 4000, box);
      expect(l.width / l.height).toBeCloseTo(3 / 4, 2);
      expect(l.height).toBeLessThanOrEqual(1024);
      expect(l.dw / l.dh).toBeCloseTo(l.sw / l.sh, 1);
      expect(l.dx).toBeGreaterThanOrEqual(0);
      expect(l.dy).toBeGreaterThanOrEqual(0);
      expect(l.dx + l.dw).toBeLessThanOrEqual(l.width);
      expect(l.dy + l.dh).toBeLessThanOrEqual(l.height);
    }
  });

  it('never reads outside the photo nor enlarges it', () => {
    const l = cropLayout(300, 400, { left: 0, top: 0, right: 1, bottom: 1 });
    expect([l.sx, l.sy, l.sw, l.sh]).toEqual([0, 0, 300, 400]);
    expect([l.width, l.height]).toEqual([300, 400]);
  });
});

describe('edgeColor', () => {
  it('uses the background even if the garment touches a side', () => {
    const data = new Uint8ClampedArray(5 * 5 * 4).fill(250);
    for (let y = 0; y < 5; y++) data.set([10, 20, 30, 255], (y * 5 + 2) * 4);
    expect(edgeColor({ data, width: 5, height: 5 })).toBe('rgb(250, 250, 250)');
  });
});
