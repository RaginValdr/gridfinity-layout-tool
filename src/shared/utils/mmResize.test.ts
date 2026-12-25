import { afterEach, describe, expect, it } from 'vitest';
import type { Bin, Layout, ResizeHandle } from '@/core/types';
import { binId, designId, gridUnits, heightUnits, layerId } from '@/core/types';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { holdingFeet } from './footHold';
import { registerLinkedSlantResolver } from './linkedDesignFacts';
import { resizeByMm } from './mmResize';
import { binMmBox } from './placedBody';

const LAYER = layerId('layer1');
/** One tile, with room on every side. */
const bin = createTestBin({ id: binId('b'), layerId: LAYER, x: gridUnits(2), y: gridUnits(2) });

function layoutOf(bins: Bin[] = [bin], drawer = 6): Layout {
  return createTestLayout({
    drawer: { width: gridUnits(drawer), depth: gridUnits(drawer), height: heightUnits(12) },
    layers: [{ id: LAYER, name: 'Layer 1', height: heightUnits(3) }],
    bins,
  });
}

/** Resizes, and checks that the placement takes up the box and is held there. */
function resize(of: Bin, layout: Layout, handle: ResizeHandle, x: number, y = 0) {
  const result = resizeByMm(of, layout, handle, { x, y });
  if (result.placement) {
    const placed: Bin = { ...of, ...result.placement };
    expect(binMmBox(placed, layout)).toEqual(result.box);
    expect(holdingFeet(placed, layout)).not.toBeNull();
  }
  return result;
}

afterEach(() => registerLinkedSlantResolver(null));

describe('resizeByMm', () => {
  it('makes a 42 mm bin 52.5 mm wide with its right edge', () => {
    const { box, placement, adjusted } = resize(bin, layoutOf(), 'e', 10.5);
    expect(box).toEqual({ x: 84, y: 84, width: 52.5, depth: 42 });
    expect(placement).toMatchObject({ x: 2, y: 2, width: 1, depth: 1 });
    expect(placement?.overhang).toMatchObject({ left: 0, right: 10.5, sizedInMm: true });
    expect(adjusted).toBe(false);
  });

  it.each<[ResizeHandle, number, number, object]>([
    ['w', -10.5, 0, { x: 73.5, y: 84, width: 52.5, depth: 42 }],
    ['n', 0, 10.5, { x: 84, y: 84, width: 42, depth: 52.5 }],
    ['s', 0, -10.5, { x: 84, y: 73.5, width: 42, depth: 52.5 }],
    ['ne', 10.5, 31.5, { x: 84, y: 84, width: 52.5, depth: 73.5 }],
    ['sw', -10.5, -0.5, { x: 73.5, y: 83.5, width: 52.5, depth: 42.5 }],
  ])('keeps the walls that %s leaves alone', (handle, x, y, box) => {
    expect(resize(bin, layoutOf(), handle, x, y).box).toEqual(box);
  });

  it('ignores a move across the edge that is dragged', () => {
    expect(resize(bin, layoutOf(), 'e', 0, 30).placement).toBeNull();
  });

  it('goes in steps of 0.5 mm', () => {
    expect(resize(bin, layoutOf(), 'e', 0.2).placement).toBeNull();
    expect(resize(bin, layoutOf(), 'e', 0.3).box.width).toBe(42.5);
    expect(resize(bin, layoutOf(), 'e', 10.7).box.width).toBe(52.5);
  });

  it('stops at the smallest size that the baseplate holds', () => {
    // Half a tile holds one side only, so a bin that starts on the grid needs a whole one.
    const wide: Bin = { ...bin, width: gridUnits(2) };
    const { box, adjusted } = resize(wide, layoutOf([wide]), 'e', -60.5);
    expect(box).toMatchObject({ x: 84, width: 42 });
    expect(adjusted).toBe(true);
  });

  it('stops at the edge of the drawer', () => {
    const { box, placement } = resize(bin, layoutOf(), 'ne', 900, 900);
    expect(box).toEqual({ x: 84, y: 84, width: 168, depth: 168 });
    expect(placement).toMatchObject({ width: 4, depth: 4 });
  });

  it('stops at the wall of a bin with a size in mm, however far the pointer goes', () => {
    const next = resizeByMm({ ...bin, id: binId('next'), x: gridUnits(4) }, layoutOf(), 'w', {
      x: -10.5,
      y: 0,
    });
    const neighbor: Bin = { ...bin, id: binId('next'), ...next.placement };
    const { box, adjusted } = resize(bin, layoutOf([bin, neighbor]), 'e', 126);
    expect(box).toMatchObject({ x: 84, width: 73.5 });
    expect(adjusted).toBe(true);
  });

  it('lets the other axis of a corner go on when one is blocked', () => {
    const neighbor: Bin = { ...bin, id: binId('next'), x: gridUnits(3), depth: gridUnits(3) };
    const { box } = resize(bin, layoutOf([bin, neighbor]), 'ne', 31.5, 52.5);
    expect(box).toEqual({ x: 84, y: 84, width: 42, depth: 94.5 });
  });

  it('gives a corner both limits when each axis is blocked', () => {
    const right: Bin = {
      ...bin,
      id: binId('right'),
      x: gridUnits(4),
      y: gridUnits(0),
      depth: gridUnits(6),
    };
    const behind: Bin = {
      ...bin,
      id: binId('behind'),
      x: gridUnits(0),
      y: gridUnits(4),
      width: gridUnits(4),
    };
    const { box } = resize(bin, layoutOf([bin, right, behind]), 'ne', 90, 90);
    expect(box).toEqual({ x: 84, y: 84, width: 84, depth: 84 });
  });

  it('changes nothing when the pointer comes back', () => {
    const { box, placement, adjusted } = resize(bin, layoutOf(), 'ne', 0, 0);
    expect(box).toEqual(binMmBox(bin, layoutOf()));
    expect(placement).toBeNull();
    expect(adjusted).toBe(false);
  });

  it('keeps the cells of a bin with a design, and gets no smaller than those', () => {
    const feet = { halfSockets: false, latticeX: 'grid', latticeY: 'grid' } as const;
    registerLinkedSlantResolver(() => ({ kind: 'bin', width: 1, depth: 1, feet }));
    const linked: Bin = { ...bin, linkedDesignId: designId('d1') };
    const layout = layoutOf([linked]);
    expect(resize(linked, layout, 'e', 31.5).placement).toMatchObject({
      width: 1,
      overhang: { right: 31.5 },
    });
    expect(resize(linked, layout, 'e', -10.5)).toMatchObject({ placement: null, adjusted: true });
  });
});
