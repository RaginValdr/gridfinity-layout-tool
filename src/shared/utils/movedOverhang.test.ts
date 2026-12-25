import { describe, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { STAGING_ID } from '@/core/constants';
import { binId, gridUnits, heightUnits, layerId, mm } from '@/core/types';
import type { Bin, Layout, OverhangConfig } from '@/core/types';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { holdingFeet } from './footHold';
import { movedOverhangs } from './movedOverhang';
import type { BinPlace } from './movedOverhang';
import { binMmBox } from './placedBody';
import { canPlaceBin, overhangAfterMove } from './validationPlacement';

const LAYER = layerId('layer1');
const NONE = { left: 0, right: 0, front: 0, back: 0 };

const sized = (sides: Partial<OverhangConfig>): OverhangConfig => ({
  enabled: true,
  ...NONE,
  feet: false,
  sizedInMm: true,
  ...sides,
});

/** One cell across with 10.5 mm on the right, which is 52.5 mm. */
const bin = createTestBin({
  id: binId('bin'),
  layerId: LAYER,
  overhang: sized({ right: 10.5 }),
});

function layoutOf(bins: Bin[] = [bin], overrides: Partial<Layout> = {}): Layout {
  return createTestLayout({
    drawer: { width: gridUnits(6), depth: gridUnits(6), height: heightUnits(12) },
    layers: [{ id: LAYER, name: 'Layer 1', height: heightUnits(3) }],
    bins,
    ...overrides,
  });
}

const to = (x: number, y = 0, more: Partial<BinPlace> = {}): BinPlace => ({
  x: gridUnits(x),
  y: gridUnits(y),
  width: gridUnits(1),
  depth: gridUnits(1),
  layerId: LAYER,
  ...more,
});

/** The bin after the move, and the mm that it then takes across. */
function moved(place: BinPlace, layout = layoutOf()): { placed: Bin; from: number; size: number } {
  const placed = { ...bin, ...place, overhang: overhangAfterMove(bin, place, layout) };
  const { x, width } = binMmBox(placed, layout);
  return { placed, from: x, size: width };
}

describe('overhangAfterMove', () => {
  it('keeps 52.5 mm at every place in the drawer, inside it and held on four sides', () => {
    const layout = layoutOf();
    for (let x = 0; x <= 5; x += 0.5) {
      for (let y = 0; y <= 5; y += 0.5) {
        const { placed, from, size } = moved(to(x, y));
        expect(size).toBe(52.5);
        expect(from).toBeGreaterThanOrEqual(0);
        expect(from + size).toBeLessThanOrEqual(252);
        expect(holdingFeet(placed, layout)).not.toBeNull();
      }
    }
  });

  it('keeps the sides as they are where those fit', () => {
    expect(moved(to(2)).placed.overhang).toBe(bin.overhang);
  });

  it('grows the other way at the edge of the drawer, but not into padding that has room', () => {
    expect(moved(to(5)).placed.overhang).toEqual(sized({ left: 10.5 }));
    const baseplateParams = { ...DEFAULT_BASEPLATE_PARAMS, paddingRight: mm(12) };
    const padded = layoutOf([bin], { baseplateParams });
    expect(moved(to(5), padded).placed.overhang).toEqual(sized({ right: 10.5 }));
  });

  it('grows away from a neighbor', () => {
    const next = createTestBin({ id: binId('next'), layerId: LAYER, x: gridUnits(4) });
    const layout = layoutOf([bin, next]);
    expect(moved(to(3), layout).from).toBe(3 * 42 - 10.5);
    expect(canPlaceBin({ ...to(3), height: bin.height }, LAYER, layout, bin.id).valid).toBe(true);
  });

  it('has no room between two neighbors', () => {
    const at = (id: string, x: number): Bin =>
      createTestBin({ id: binId(id), layerId: LAYER, x: gridUnits(x) });
    const layout = layoutOf([bin, at('left', 2), at('right', 4)]);
    expect(canPlaceBin({ ...to(3), height: bin.height }, LAYER, layout, bin.id)).toMatchObject({
      valid: false,
      reason: 'collision',
    });
  });

  it('puts 29 mm on the side whose feet hold it', () => {
    // Half a cell with 8 mm more: held only where the 8 mm reach past a ridge.
    const narrow = {
      ...bin,
      x: gridUnits(0.5),
      width: gridUnits(0.5),
      overhang: sized({ right: 8 }),
    };
    const place = to(1, 0, { width: gridUnits(0.5) });
    const overhang = overhangAfterMove(narrow, place, layoutOf([narrow]));
    expect(overhang).toEqual(sized({ left: 8 }));
  });

  it('turns with the bin', () => {
    const long = { ...bin, width: gridUnits(2), overhang: sized({ right: 10.5, front: 3 }) };
    const place = to(1, 1, { depth: gridUnits(2) });
    expect(overhangAfterMove(long, place, layoutOf([long]))).toEqual(
      sized({ back: 10.5, right: 3 })
    );
  });

  it('keeps the sides in the stash', () => {
    expect(movedOverhangs(bin, to(0, 0, { layerId: STAGING_ID }), layoutOf())).toEqual([
      bin.overhang,
    ]);
  });

  it('keeps the sides of a taper together', () => {
    const overhang = {
      ...sized({ right: 10.5 }),
      taper: { ...NONE, right: 4, enabled: true, bandHeight: 10, profile: 'chamfer' as const },
    };
    expect(overhangAfterMove({ ...bin, overhang }, to(5), layoutOf())).toBe(overhang);
  });

  it('clears any other overhang, as before', () => {
    const { sizedInMm: _, ...fitted } = sized({ right: 14.333 });
    const expanded = { ...bin, overhang: fitted };
    expect(overhangAfterMove(expanded, to(2), layoutOf([expanded]))).toBeUndefined();
    expect(overhangAfterMove(expanded, to(0), layoutOf([expanded]))).toBe(fitted);
    const plain = { ...bin, overhang: undefined };
    expect(overhangAfterMove(plain, to(2), layoutOf([plain]))).toBeUndefined();
  });

  it('clears the overhang of a custom shape, and with a resize in grid units', () => {
    const cellMask = { cols: 4, rows: 4, cells: Array.from({ length: 16 }, (_, i) => +(i > 1)) };
    const shaped = {
      ...bin,
      width: gridUnits(2),
      depth: gridUnits(2),
      cellMask: cellMask as Bin['cellMask'],
    };
    const cells = { width: gridUnits(2), depth: gridUnits(2) };
    expect(overhangAfterMove(shaped, to(2, 0, cells), layoutOf([shaped]))).toBeUndefined();
    expect(overhangAfterMove(bin, to(0, 0, { width: gridUnits(2) }), layoutOf())).toBeUndefined();
  });
});
