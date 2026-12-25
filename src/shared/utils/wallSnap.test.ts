import { afterEach, describe, expect, it } from 'vitest';
import type { Bin, Layout, Rect, WallSnap } from '@/core/types';
import { binId, gridUnits, heightUnits, layerId } from '@/core/types';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { holdingFeet } from './footHold';
import { registerLinkedSlantResolver } from './linkedDesignFacts';
import { resolveMmPlacement } from './mmPlacement';
import { binMmBox } from './placedBody';
import { snapDrawToWalls } from './wallSnap';

const LAYER = layerId('layer1');

function layoutOf(bins: Bin[], drawer = 6): Layout {
  return createTestLayout({
    drawer: { width: gridUnits(drawer), depth: gridUnits(drawer), height: heightUnits(12) },
    layers: [{ id: LAYER, name: 'Layer 1', height: heightUnits(3) }],
    bins,
  });
}

function rect(x: number, y: number, width = 1, depth = 1): Rect {
  return { x: gridUnits(x), y: gridUnits(y), width: gridUnits(width), depth: gridUnits(depth) };
}

function binAt(id: string, at: Rect, over: Partial<Bin> = {}): Bin {
  return createTestBin({ id: binId(id), layerId: LAYER, ...at, ...over });
}

/** A bin that takes up this space in mm. */
function mmBin(id: string, x: number, y: number, width: number, depth: number): Bin {
  const bin = binAt(id, rect(0, 0));
  const { placement } = resolveMmPlacement(bin, layoutOf([bin]), { x, y, width, depth });
  if (!placement) throw new Error('no such bin');
  return { ...bin, ...placement };
}

/** Checks that the placement takes up the box and is held there. */
function checked(bin: Bin, layout: Layout, snap: WallSnap | null): WallSnap['box'] | null {
  if (!snap) return null;
  const placed: Bin = { ...bin, ...snap.placement };
  const others = layout.bins.filter((b) => b.id !== bin.id);
  expect(binMmBox(placed, layout)).toEqual(snap.box);
  expect(holdingFeet(placed, { ...layout, bins: [...others, placed] })).not.toBeNull();
  return snap.box;
}

const wide = mmBin('wide', 0, 0, 52.5, 42);
const deep = mmBin('deep', 0, 0, 42, 52.5);

afterEach(() => registerLinkedSlantResolver(null));

describe('snapDrawToWalls', () => {
  const draw = (drawn: Rect, from: Rect, bins: Bin[]) => {
    const layout = layoutOf(bins);
    const fresh = binAt('new', drawn);
    return checked(fresh, layout, snapDrawToWalls(fresh, drawn, from, layout));
  };

  it('starts at 52.5 mm beside a bin of 52.5 mm', () => {
    expect(draw(rect(1, 0, 2), rect(1, 0), [wide])).toEqual({
      x: 52.5,
      y: 0,
      width: 73.5,
      depth: 42,
    });
  });

  it('starts behind a bin that is 52.5 mm deep', () => {
    expect(draw(rect(0, 1, 1, 2), rect(0, 1), [deep])).toEqual({
      x: 0,
      y: 52.5,
      width: 42,
      depth: 73.5,
    });
  });

  it('ends at a wall that reaches in from the right', () => {
    const right = mmBin('right', 115.5, 0, 52.5, 42);
    expect(draw(rect(0, 0, 3), rect(0, 0), [right])).toEqual({
      x: 0,
      y: 0,
      width: 115.5,
      depth: 42,
    });
  });

  it('fits between two walls', () => {
    const right = mmBin('right', 115.5, 0, 52.5, 42);
    expect(draw(rect(1, 0, 2), rect(1, 0), [wide, right])).toEqual({
      x: 52.5,
      y: 0,
      width: 63,
      depth: 42,
    });
  });

  it('gives one drawn tile the size closest to the rest of it that is held', () => {
    // The 31.5 mm that is left has a wall of the baseplate on one side only. A foot
    // of 8 mm in the next tile holds the other side.
    expect(draw(rect(1, 0), rect(1, 0), [wide])).toEqual({ x: 52.5, y: 0, width: 39.5, depth: 42 });
  });

  it('leaves everything else to the grid', () => {
    const plain = binAt('plain', rect(0, 0));
    expect(draw(rect(1, 0, 2), rect(1, 0), [plain])).toBeNull();
    // Over the cells of a neighbor, from a cell that no wall reaches into.
    expect(draw(rect(0, 0, 3), rect(2, 0), [plain])).toBeNull();
    // An extended bin that the drawn cells do not touch.
    expect(draw(rect(2, 0, 2), rect(2, 0), [wide])).toBeNull();
    // From inside the cells of the extended bin itself.
    expect(draw(rect(0, 0, 2), rect(0, 0), [wide])).toBeNull();
  });
});
