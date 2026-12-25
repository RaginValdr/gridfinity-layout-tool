import { afterEach, describe, expect, it } from 'vitest';
import type { Bin, DesignFeetFacts, Layout } from '@/core/types';
import { binId, designId, gridUnits, heightUnits, layerId, mm } from '@/core/types';
import { STAGING_ID } from '@/core/constants';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { linkedPlacedFeet } from './footHold';
import type { LinkedSlantFacts } from './linkedDesignFacts';
import { registerLinkedSlantResolver } from './linkedDesignFacts';
import { nearestMm, resolveMmPlacement, takesMmPlacement } from './mmPlacement';
import type { MmPlacement } from './mmPlacement';
import { binMmBox, mmBounds } from './placedBody';
import type { MmBox } from './placedBody';

const LAYER = layerId('layer1');
const UPPER = layerId('layer2');
const NONE = { left: 0, right: 0, front: 0, back: 0 };
const GRID: DesignFeetFacts = { halfSockets: false, latticeX: 'grid', latticeY: 'grid' };

const bin = createTestBin({ id: binId('b'), layerId: LAYER });
const linked: Bin = { ...bin, linkedDesignId: designId('d1') };

function layoutOf(bins: Bin[] = [bin], overrides: Partial<Layout> = {}): Layout {
  return createTestLayout({
    drawer: { width: gridUnits(6), depth: gridUnits(6), height: heightUnits(12) },
    layers: [
      { id: LAYER, name: 'Layer 1', height: heightUnits(3) },
      { id: UPPER, name: 'Layer 2', height: heightUnits(3) },
    ],
    bins,
    ...overrides,
  });
}

function register(facts: LinkedSlantFacts = {}): void {
  registerLinkedSlantResolver(() => ({ width: 1, depth: 1, feet: GRID, ...facts }));
}

const box = (x: number, width: number, rest: Partial<MmBox> = {}): MmBox => ({
  x,
  width,
  y: 0,
  depth: 42,
  ...rest,
});

const apply = (to: Bin, { overhang, ...place }: MmPlacement): Bin => ({
  ...to,
  ...place,
  overhang: overhang ?? undefined,
});

/** The bin where the box puts it. Throws where it is refused. */
function placed(to: Bin, layout: Layout, at: MmBox): Bin {
  const { placement, refusal } = resolveMmPlacement(to, layout, at);
  if (!placement) throw new Error(refusal);
  return apply(to, placement);
}

afterEach(() => registerLinkedSlantResolver(null));

describe('binMmBox', () => {
  it('spans every part of a custom shape', () => {
    const cells: (0 | 1)[] = [1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1];
    const shape = {
      width: gridUnits(2),
      depth: gridUnits(2),
      cellMask: { cols: 4, rows: 4, cells },
    };
    expect(binMmBox({ ...bin, ...shape }, layoutOf())).toEqual(box(0, 84, { depth: 84 }));
  });
});

describe('resolveMmPlacement', () => {
  it('marks a size on the grid as well, with no overhang on any side', () => {
    expect(resolveMmPlacement(bin, layoutOf(), box(42, 84)).placement).toEqual({
      x: 1,
      y: 0,
      width: 2,
      depth: 1,
      overhang: {
        enabled: true,
        left: 0,
        right: 0,
        front: 0,
        back: 0,
        feet: false,
        sizedInMm: true,
      },
    });
  });

  it('fills three tiles with 52.5 mm and 73.5 mm, next to each other', () => {
    const next = { ...bin, id: binId('next'), x: gridUnits(4) };
    const layout = layoutOf([bin, next]);
    const first = placed(bin, layout, box(0, 52.5));
    expect(first).toMatchObject({ x: 0, width: 1, overhang: { ...NONE, right: 10.5 } });

    const second = placed(next, layoutOf([first, next]), box(52.5, 73.5));
    expect(second).toMatchObject({ x: 1.5, width: 1.5, overhang: { ...NONE, left: 10.5 } });
    expect(binMmBox(second, layout)).toEqual(box(52.5, 73.5));
  });

  it.each([
    [0, 52.5],
    [10.5, 42.5],
    [21, 29],
    [29, 60.5],
    [52.5, 73.5],
  ])('takes up %d to %d mm exactly', (x, width) => {
    const layout = layoutOf();
    const at = box(x, width, { y: 52.5, depth: 52.5 });
    expect(binMmBox(placed(bin, layout, at), layout)).toEqual(at);
  });

  it('refuses a place where the bin would slide, or have no foot at all', () => {
    expect(resolveMmPlacement(bin, layoutOf(), box(0.5, 42)).refusal).toBe('feet');
    expect(resolveMmPlacement(bin, layoutOf(), box(10, 21)).refusal).toBe('feet');
  });

  it('skips the baseplate check for a bin that rests on another one', () => {
    const under = { ...bin, id: binId('under'), width: gridUnits(3) };
    const upper = { ...bin, layerId: UPPER };
    const at = box(0.5, 42);
    expect(resolveMmPlacement(upper, layoutOf([under, upper]), at).placement).toBeDefined();
    expect(resolveMmPlacement(upper, layoutOf([upper]), at).refusal).toBe('feet');
  });

  it('refuses a box that runs into another bin or past the drawer', () => {
    const next = { ...bin, id: binId('next'), x: gridUnits(1) };
    expect(resolveMmPlacement(bin, layoutOf([bin, next]), box(0, 52.5)).refusal).toBe('room');
    expect(resolveMmPlacement(bin, layoutOf(), box(210, 52.5)).refusal).toBe('room');
    const stashed = { ...bin, layerId: STAGING_ID };
    expect(resolveMmPlacement(stashed, layoutOf([stashed]), box(0, 42)).refusal).toBe('room');
  });

  it('reaches into the padding round the grid', () => {
    const baseplateParams = {
      ...DEFAULT_BASEPLATE_PARAMS,
      paddingLeft: mm(5.5),
      paddingRight: mm(0),
      paddingFront: mm(0),
      paddingBack: mm(0),
    };
    const layout = layoutOf([bin], { baseplateParams });
    expect(mmBounds(layout)).toEqual({ x: -5.5, y: 0, width: 257.5, depth: 252 });
    expect(resolveMmPlacement(bin, layout, box(-5.5, 47.5)).placement).toMatchObject({
      x: 0,
      width: 1,
      overhang: { left: 5.5 },
    });
    expect(resolveMmPlacement(bin, layout, box(-6, 48)).refusal).toBe('room');
  });

  it('counts the depth in its own grid unit', () => {
    const layout = layoutOf([bin], { gridUnitMmY: mm(50) });
    expect(resolveMmPlacement(bin, layout, box(0, 42, { depth: 60 })).placement).toMatchObject({
      depth: 1,
      overhang: { back: 10 },
    });
  });

  describe('a linked bin', () => {
    it('keeps the cells of its design whatever the size', () => {
      register();
      const layout = layoutOf([linked]);
      expect(placed(linked, layout, box(0, 84))).toMatchObject({
        x: 0,
        width: 1,
        overhang: { right: 42 },
      });
    });

    it('stands where the feet of its design hold it, over an earlier half unit', () => {
      register();
      const at = placed(linked, layoutOf([linked]), box(21, 63));
      expect(at).toMatchObject({ x: 1, overhang: { ...NONE, left: 21 } });
      expect(linkedPlacedFeet(at, layoutOf([at]))).toEqual({ feet: 'own', issue: null });
    });

    it('gets other feet where only those hold it', () => {
      register();
      const at = placed(linked, layoutOf([linked]), box(10.5, 52.5));
      expect(linkedPlacedFeet(at, layoutOf([at]))?.feet).toBe('halfAndOverhang');
    });

    it('is refused there when its feet are fixed', () => {
      register({ feet: { ...GRID, fixed: true } });
      expect(resolveMmPlacement(linked, layoutOf([linked]), box(10.5, 52.5)).refusal).toBe('feet');
    });

    it('refuses a size that its cells do not fit in, or that they cannot reach', () => {
      register();
      const layout = layoutOf([linked]);
      expect(resolveMmPlacement(linked, layout, box(0, 41.5)).refusal).toBe('design');
      expect(resolveMmPlacement(linked, layout, box(10.5, 42)).refusal).toBe('design');
      expect(resolveMmPlacement(linked, layout, box(0, 130)).refusal).toBe('design');
    });

    it('cannot be smaller than its design with the overhang of that', () => {
      register({ overhangMm: { ...NONE, right: 10 } });
      const layout = layoutOf([linked]);
      expect(resolveMmPlacement(linked, layout, box(0, 42)).refusal).toBe('design');
      expect(placed(linked, layout, box(0, 47)).overhang).toMatchObject({ right: 5 });
    });
  });
});

describe('nearestMm', () => {
  it('finds the closest size or start that holds the bin', () => {
    expect(nearestMm(bin, layoutOf(), box(0.5, 42), 'x')).toBe(0);
    expect(nearestMm(bin, layoutOf(), box(0, 20), 'width')).toBe(42);
  });

  it('looks one way for a step', () => {
    const up = nearestMm(bin, layoutOf(), box(0.5, 42), 'x', 1);
    expect(up).toBeGreaterThan(0.5);
    expect(resolveMmPlacement(bin, layoutOf(), box(up ?? 0, 42)).placement).toBeDefined();
    expect(nearestMm(bin, layoutOf(), box(-0.5, 42), 'x', -1)).toBeNull();
  });

  it('skips values that another bin is in the way of', () => {
    const next = { ...bin, id: binId('next'), x: gridUnits(1) };
    expect(nearestMm(bin, layoutOf([bin, next]), box(0, 52.5), 'width')).toBe(42);
  });
});

describe('takesMmPlacement', () => {
  const cells: (0 | 1)[] = [1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1];
  const lShape: Partial<Bin> = {
    width: gridUnits(2),
    depth: gridUnits(2),
    cellMask: { cols: 4, rows: 4, cells },
  };

  it('allows a plain bin and a bin with a parametric design', () => {
    expect(takesMmPlacement(bin, layoutOf(), undefined)).toBe(true);
    expect(takesMmPlacement(linked, layoutOf(), 'bin')).toBe(true);
  });

  it.each([
    ['in the stash', { layerId: STAGING_ID }],
    ['in a pair', { pairId: 'p' }],
    ['with a custom shape', lShape],
  ])('leaves out a bin %s', (_name, rest: Partial<Bin>) => {
    expect(takesMmPlacement({ ...bin, ...rest }, layoutOf(), undefined)).toBe(false);
  });

  it('leaves out an imported model, which cannot be rebuilt in another size', () => {
    expect(takesMmPlacement(linked, layoutOf(), 'importedMesh')).toBe(false);
  });

  it('leaves out a bin that the layout extends into the drawer margin', () => {
    const padded = layoutOf([bin], {
      baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, paddingLeft: mm(5) },
    });
    const extended: Bin = { ...bin, extendToMargin: true };
    expect(takesMmPlacement(extended, padded, undefined)).toBe(false);
  });
});
