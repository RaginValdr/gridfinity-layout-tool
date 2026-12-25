import { afterEach, describe, expect, it } from 'vitest';
import type { Bin, DesignFeetFacts, Layout } from '@/core/types';
import { binId, designId, gridUnits, heightUnits, layerId, mm } from '@/core/types';
import { STAGING_ID } from '@/core/constants';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { choosePlacedFeet, footHoldIssue, getFootHoldIssues, linkedPlacedFeet } from './footHold';
import type { LinkedSlantFacts } from './linkedDesignFacts';
import { registerLinkedSlantResolver } from './linkedDesignFacts';

const LAYER = layerId('layer1');
const NONE = { left: 0, right: 0, front: 0, back: 0 };
const FREE: DesignFeetFacts = { halfSockets: false, latticeX: 'grid', latticeY: 'grid' };
/** Fixed, so that a check reads these feet and no others. */
const GRID: DesignFeetFacts = { ...FREE, fixed: true };
const HALF_SOCKETS: DesignFeetFacts = { ...GRID, halfSockets: true };

function layoutOf(overrides: Partial<Layout> = {}): Layout {
  return createTestLayout({
    drawer: { width: gridUnits(6), depth: gridUnits(6), height: heightUnits(12) },
    layers: [{ id: LAYER, name: 'Layer 1', height: heightUnits(3) }],
    ...overrides,
  });
}

interface Place {
  readonly x: number;
  readonly y: number;
  readonly width?: number;
  readonly depth?: number;
}

function linkedBin({ x, y, width = 1, depth = 1 }: Place, overrides: Partial<Bin> = {}): Bin {
  return createTestBin({
    layerId: LAYER,
    x: gridUnits(x),
    y: gridUnits(y),
    width: gridUnits(width),
    depth: gridUnits(depth),
    linkedDesignId: designId('d1'),
    ...overrides,
  });
}

/** Sized in mm, on half units all round. */
const SIZED: Partial<Bin> = { overhang: { enabled: true, ...NONE, sizedInMm: true } };

/** Places a design of the bin's own size, unless `facts` says otherwise. */
function check(
  place: Place,
  facts: LinkedSlantFacts,
  { bin, layout }: { bin?: Partial<Bin>; layout?: Partial<Layout> } = {}
) {
  registerLinkedSlantResolver(() => ({
    width: place.width ?? 1,
    depth: place.depth ?? 1,
    ...facts,
  }));
  return footHoldIssue(linkedBin(place, bin), layoutOf(layout));
}

describe('footHoldIssue', () => {
  afterEach(() => registerLinkedSlantResolver(null));

  describe('a bin of one grid unit', () => {
    it('is held by a full foot in one pocket', () => {
      expect(check({ x: 1, y: 1 }, { feet: GRID })).toBeNull();
    });

    it('does not drop in with a full foot across a ridge', () => {
      expect(check({ x: 1.5, y: 1.5 }, { feet: GRID })).toBe('straddles');
      expect(check({ x: 1.5, y: 1 }, { feet: GRID })).toBe('straddles');
    });

    it('is held by half sockets at every half step', () => {
      expect(check({ x: 1, y: 1 }, { feet: HALF_SOCKETS })).toBeNull();
      expect(check({ x: 1.5, y: 1 }, { feet: HALF_SOCKETS })).toBeNull();
      expect(check({ x: 1.5, y: 1.5 }, { feet: HALF_SOCKETS })).toBeNull();
    });

    it('is held by a lattice that follows its place on each axis', () => {
      const feet: DesignFeetFacts = { ...GRID, latticeX: 'half' };
      expect(check({ x: 1.5, y: 1 }, { feet })).toBeNull();
      expect(check({ x: 1.5, y: 1.5 }, { feet })).toBe('straddles');
    });
  });

  describe('a bin of half a grid unit', () => {
    const half = { width: 0.5, depth: 1 };

    it('slides inside a whole pocket', () => {
      expect(check({ x: 1, y: 1, ...half }, { feet: GRID })).toBe('slides');
      expect(check({ x: 1.5, y: 1, ...half }, { feet: GRID })).toBe('slides');
    });

    it("is held in the drawer's half pocket, on either side", () => {
      const drawer = { width: gridUnits(4.5), depth: gridUnits(4), height: heightUnits(12) };
      expect(check({ x: 4, y: 1, ...half }, { feet: GRID }, { layout: { drawer } })).toBeNull();
      expect(
        check(
          { x: 0, y: 1, ...half },
          { feet: GRID },
          { layout: { drawer: { ...drawer, fractionalEdgeX: 'start' } } }
        )
      ).toBeNull();
    });

    it('is held by a foot under an overhang that reaches past the ridge', () => {
      const right = (width: number) => ({ ...NONE, right: width });
      const place = { x: 1.5, y: 1, ...half };
      expect(check(place, { feet: { ...GRID, overhangMm: right(8) } })).toBeNull();
      expect(check(place, { feet: { ...GRID, overhangMm: right(10.5) } })).toBeNull();
      // Too narrow for a foot, so nothing stands past the ridge.
      expect(check(place, { feet: { ...GRID, overhangMm: right(7.5) } })).toBe('slides');
    });

    it('slides with an overhang that has no feet', () => {
      const overhangMm = { ...NONE, right: 10.5 };
      expect(check({ x: 1.5, y: 1, ...half }, { feet: GRID, overhangMm })).toBe('slides');
    });

    it("takes the placement's overhang in place of the design's", () => {
      const place = { x: 1.5, y: 1, ...half };
      const overhang = { enabled: true, ...NONE, right: 10.5 };
      const feet: DesignFeetFacts = { ...GRID, overhangMm: { ...NONE, right: 10.5 } };
      expect(check(place, { feet: GRID }, { bin: { overhang: { ...overhang, feet: true } } })).toBe(
        null
      );
      expect(check(place, { feet }, { bin: { overhang } })).toBe('slides');
    });
  });

  it('places the half foot of a fractional bin on the side that its design has it', () => {
    const place = { x: 1, y: 1, width: 1.5, depth: 1 };
    expect(check(place, { feet: GRID, fractionalEdgeX: 'end' })).toBeNull();
    expect(check(place, { feet: GRID, fractionalEdgeX: 'start' })).toBe('straddles');
  });

  it('turns the feet with the bin, a quarter counterclockwise', () => {
    // The design's half foot is on its right, which then faces the back.
    const facts: LinkedSlantFacts = { width: 1.5, depth: 1, feet: GRID, fractionalEdgeX: 'end' };
    expect(check({ x: 1, y: 1, width: 1, depth: 1.5 }, facts)).toBeNull();
    expect(check({ x: 1, y: 1.5, width: 1, depth: 1.5 }, facts)).toBe('straddles');
  });

  it('turns the feet with a bin that stands half a turn round', () => {
    const overhangMm = { ...NONE, right: 10.5 };
    const facts: LinkedSlantFacts = { width: 1, depth: 1, feet: { ...GRID, overhangMm } };
    const layout: Partial<Layout> = {
      baseplateParams: {
        ...DEFAULT_BASEPLATE_PARAMS,
        paddingLeft: mm(10.5),
        overTile: true,
      },
    };
    expect(check({ x: 0, y: 0 }, facts, { layout, bin: { halfTurned: true } })).toBeNull();
    expect(check({ x: 5, y: 0 }, facts, { layout })).toBe('straddles');
  });

  it('compares each axis at its own pitch', () => {
    const place = { x: 1, y: 1.5, width: 1, depth: 0.5 };
    const feet = (back: number): DesignFeetFacts => ({ ...GRID, overhangMm: { ...NONE, back } });
    const layout: Partial<Layout> = { gridUnitMmY: mm(25) };
    expect(check(place, { feet: feet(8) }, { layout })).toBeNull();
    expect(check(place, { feet: feet(25.5) }, { layout })).toBe('straddles');
  });

  it('reads only the feet that a custom shape has', () => {
    // A 1.5u × 1u footprint whose right half unit is empty.
    const cellMask = { cols: 3, rows: 2, cells: [1, 1, 0, 1, 1, 0] as (0 | 1)[] };
    const place = { x: 1, y: 1, width: 1.5, depth: 1 };
    expect(check(place, { feet: GRID, cellMask })).toBeNull();
    expect(check({ ...place, x: 1.5 }, { feet: GRID, cellMask })).toBe('straddles');
  });

  describe('says nothing', () => {
    it('about a bin with no design', () => {
      const bin = linkedBin({ x: 1.5, y: 1.5 }, { linkedDesignId: undefined });
      expect(footHoldIssue(bin, layoutOf())).toBeNull();
    });

    it('about a design whose feet are unknown', () => {
      expect(check({ x: 1.5, y: 1.5 }, {})).toBeNull();
    });

    it('about a bin that no longer has the size of its design', () => {
      expect(check({ x: 1.5, y: 1.5 }, { feet: GRID, width: 2, depth: 3 })).toBeNull();
    });

    it('about a bin in the stash', () => {
      expect(check({ x: 1.5, y: 1.5 }, { feet: GRID }, { bin: { layerId: STAGING_ID } })).toBe(
        null
      );
    });
  });
});

describe('choosePlacedFeet', () => {
  /** A bin that takes `from` to `to` mm across and one grid unit deep, on the cells of its design. */
  function across(from: number, to: number, x: number, width: number, feet = FREE) {
    const sides = { ...NONE, left: x * 42 - from, right: to - (x + width) * 42 };
    const overhang = { enabled: true, ...sides, sizedInMm: true };
    const bin = linkedBin({ x, y: 1, width }, { overhang });
    return choosePlacedFeet(bin, layoutOf(), { width, depth: 1, feet }, overhang);
  }

  it("keeps the design's own feet where they hold the bin", () => {
    expect(across(42, 84, 1, 1)).toEqual({ feet: 'own', issue: null });
    expect(across(42, 94.5, 1, 1)).toEqual({ feet: 'own', issue: null });
  });

  it('takes half sockets across a ridge', () => {
    expect(across(63, 105, 1.5, 1)).toEqual({ feet: 'half', issue: null });
    // An overhang too narrow for a foot changes nothing.
    expect(across(56, 112, 1.5, 1)).toEqual({ feet: 'half', issue: null });
  });

  it('adds feet under the overhang from 8 mm', () => {
    expect(across(52.5, 126, 1.5, 1.5)).toEqual({ feet: 'halfAndOverhang', issue: null });
    expect(across(63, 92, 1.5, 0.5)).toEqual({ feet: 'halfAndOverhang', issue: null });
    expect(across(63, 91.5, 1.5, 0.5)).toEqual({ feet: 'own', issue: 'slides' });
  });

  it('holds 52 mm wherever it starts, and 45 mm not everywhere', () => {
    const holds = (from: number, size: number): boolean => {
      const x = Math.ceil(from / 21) / 2;
      const width = Math.floor((from + size) / 21) / 2 - x;
      return width > 0 && across(from, from + size, x, width).issue === null;
    };
    const starts = Array.from({ length: 84 }, (_, i) => 42 + i / 2);
    expect(starts.filter((from) => !holds(from, 52))).toEqual([]);
    expect(starts.filter((from) => !holds(from, 45)).length).toBeGreaterThan(0);
    expect(starts.filter((from) => holds(from, 28.5))).toEqual([]);
  });

  it('keeps fixed feet, and those of a grid too small for half sockets', () => {
    expect(across(63, 105, 1.5, 1, GRID)).toEqual({ feet: 'own', issue: 'straddles' });
    const layout = layoutOf({ gridUnitMm: mm(15) });
    const design = { width: 1, depth: 1, feet: FREE };
    const place = linkedBin({ x: 1.5, y: 1 }, SIZED);
    expect(choosePlacedFeet(place, layout, design, null).feet).toBe('own');
  });

  it('keeps the feet of a bin that was not sized by hand, and still reports it', () => {
    const design = { width: 1, depth: 1, feet: FREE };
    const across = linkedBin({ x: 1.5, y: 1 });
    expect(choosePlacedFeet(across, layoutOf(), design, null)).toEqual({
      feet: 'own',
      issue: 'straddles',
    });
    const fitted = { enabled: true, ...NONE, right: 14.333 };
    const expanded = linkedBin({ x: 1.5, y: 1 }, { overhang: fitted });
    expect(choosePlacedFeet(expanded, layoutOf(), design, fitted).feet).toBe('own');
  });

  it('finds the design of a linked bin in the registry', () => {
    registerLinkedSlantResolver(() => ({ width: 1, depth: 1, feet: FREE }));
    const place = linkedBin({ x: 1.5, y: 1 }, SIZED);
    expect(linkedPlacedFeet(place, layoutOf())).toEqual({ feet: 'half', issue: null });
    expect(footHoldIssue(place, layoutOf())).toBeNull();
    registerLinkedSlantResolver(null);
    expect(linkedPlacedFeet(place, layoutOf())).toBeNull();
  });
});

describe('getFootHoldIssues', () => {
  afterEach(() => registerLinkedSlantResolver(null));

  it('lists the bins on the plate, and none that rests on another bin', () => {
    registerLinkedSlantResolver(() => ({ width: 1, depth: 1, feet: GRID }));
    const upper = layerId('layer2');
    const place = { x: 1.5, y: 1.5 };
    const layout = layoutOf({
      layers: [
        { id: LAYER, name: 'Layer 1', height: heightUnits(3) },
        { id: upper, name: 'Layer 2', height: heightUnits(3) },
      ],
      bins: [
        linkedBin(place, { id: binId('low') }),
        linkedBin(place, { id: binId('high'), layerId: upper }),
        linkedBin({ x: 4, y: 4 }, { id: binId('held') }),
      ],
    });
    expect([...getFootHoldIssues(layout)]).toEqual([['low', 'straddles']]);
  });
});
