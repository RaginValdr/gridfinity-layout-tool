import { afterEach, describe, expect, it } from 'vitest';
import type { Bin, Layout, Rect, ResizeHandle, WallSnap } from '@/core/types';
import { binId, designId, gridUnits, heightUnits, layerId } from '@/core/types';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { holdingFeet } from './footHold';
import { registerLinkedSlantResolver } from './linkedDesignFacts';
import { resolveMmPlacement } from './mmPlacement';
import { binMmBox } from './placedBody';
import { snapDrawToWalls, snapMoveToWall, snapResizeToWall } from './wallSnap';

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

describe('snapMoveToWall', () => {
  const move = (bin: Bin, bins: Bin[], x: number, y = 0, step = 1) => {
    const layout = layoutOf([...bins, bin]);
    return checked(bin, layout, snapMoveToWall(bin, layout, { x, y }, step));
  };

  it('puts a bin of 42 mm against the wall at 52.5 mm', () => {
    expect(move(binAt('b', rect(4, 0)), [wide], -3)).toEqual({
      x: 52.5,
      y: 0,
      width: 42,
      depth: 42,
    });
  });

  it('puts it behind a wall as well', () => {
    expect(move(binAt('b', rect(0, 4)), [deep], 0, -3)).toEqual({
      x: 0,
      y: 52.5,
      width: 42,
      depth: 42,
    });
  });

  it('puts it back onto the grid on the way out', () => {
    const beside = mmBin('b', 52.5, 0, 42, 42);
    expect(move(beside, [wide], 2)).toEqual({ x: 126, y: 0, width: 42, depth: 42 });
    expect(move(beside, [wide], 0, 2)).toEqual({ x: 42, y: 84, width: 42, depth: 42 });
  });

  it('leaves everything else to the grid', () => {
    const plain = binAt('plain', rect(0, 0));
    expect(move(binAt('b', rect(4, 0)), [plain], -3)).toBeNull();
    expect(move(binAt('b', rect(4, 0)), [plain], -4)).toBeNull();
    expect(move(binAt('b', rect(4, 0)), [wide], -2)).toBeNull();
    // Half a unit off, without an overhang, is on the grid.
    expect(move(binAt('b', rect(3.5, 0)), [], -1)).toBeNull();
    // A size in mm keeps its distance to the grid lines.
    expect(move(mmBin('b', 84, 84, 52.5, 42), [], 1)).toBeNull();
  });

  it('moves an expanded bin at the size of its cells', () => {
    const expanded = binAt('b', rect(4, 0), {
      overhang: { enabled: true, left: 21, right: 21, front: 0, back: 0, feet: false },
    });
    expect(move(expanded, [wide], -3)).toEqual({ x: 52.5, y: 0, width: 42, depth: 42 });
  });

  it('leaves out custom shapes and pairs', () => {
    const cells: (0 | 1)[] = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0];
    const shaped = binAt('b', rect(4, 0, 2, 2), { cellMask: { cols: 4, rows: 4, cells } });
    expect(move(shaped, [wide], -3)).toBeNull();
    expect(move(binAt('b', rect(4, 0), { pairId: 'pair' }), [wide], -3)).toBeNull();
  });
});

describe('snapResizeToWall', () => {
  const resize = (bin: Bin, bins: Bin[], handle: ResizeHandle, to: Rect) => {
    const layout = layoutOf([...bins, bin]);
    return checked(bin, layout, snapResizeToWall(bin, layout, handle, to));
  };

  it('takes the left side of a bin to the wall at 52.5 mm', () => {
    expect(resize(binAt('b', rect(2, 0)), [wide], 'w', rect(1, 0, 2))).toEqual({
      x: 52.5,
      y: 0,
      width: 73.5,
      depth: 42,
    });
  });

  it('keeps a side at the wall while another one moves', () => {
    const beside = mmBin('b', 52.5, 0, 73.5, 42);
    expect(resize(beside, [wide], 'e', rect(1.5, 0, 2.5))).toEqual({
      x: 52.5,
      y: 0,
      width: 115.5,
      depth: 42,
    });
    expect(resize(beside, [wide], 'n', rect(1.5, 0, 1.5, 2))).toEqual({
      x: 52.5,
      y: 0,
      width: 73.5,
      depth: 84,
    });
  });

  it('takes the front side of a bin to the wall at 52.5 mm', () => {
    expect(resize(binAt('b', rect(0, 2)), [deep], 's', rect(0, 1, 1, 2))).toEqual({
      x: 0,
      y: 52.5,
      width: 42,
      depth: 73.5,
    });
  });

  it('leaves everything else to the grid', () => {
    const plain = binAt('plain', rect(0, 0));
    expect(resize(binAt('b', rect(2, 0)), [plain], 'w', rect(0, 0, 3))).toBeNull();
    expect(resize(binAt('b', rect(3, 0)), [wide], 'w', rect(2, 0, 2))).toBeNull();
  });

  it('leaves a linked bin to the grid, as that resizes its design', () => {
    const linked = binAt('b', rect(2, 0), { linkedDesignId: designId('d') });
    expect(resize(linked, [wide], 'w', rect(1, 0, 2))).toBeNull();
  });
});
