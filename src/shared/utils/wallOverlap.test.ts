import { afterEach, describe, expect, it } from 'vitest';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { STAGING_ID } from '@/core/constants';
import { binId, designId, gridUnits, layerId } from '@/core/types';
import type { Bin, Layout } from '@/core/types';
import { registerLinkedSlantResolver } from './linkedDesignFacts';
import { findWallOverlaps, getWallOverlaps, nameBins } from './wallOverlap';

const NONE = { left: 0, right: 0, front: 0, back: 0 };
const reach = (sides: Partial<typeof NONE>) => ({ enabled: true, ...NONE, ...sides });
const at = (id: string, x: number, overrides: Partial<Bin> = {}): Bin =>
  createTestBin({
    id: binId(id),
    x: gridUnits(x),
    y: gridUnits(0),
    width: gridUnits(1),
    depth: gridUnits(1),
    ...overrides,
  });
const layoutOf = (...bins: Bin[]): Layout => createTestLayout({ bins });
const pairs = (layout: Layout): Record<string, string[]> =>
  Object.fromEntries(
    [...findWallOverlaps(layout)].map(([id, others]) => [id, others.map((b) => b.id)])
  );

describe('findWallOverlaps', () => {
  afterEach(() => registerLinkedSlantResolver(null));

  it('lists both bins of a pair', () => {
    const layout = layoutOf(at('wide', 0, { overhang: reach({ right: 10.5 }) }), at('next', 1));
    expect(pairs(layout)).toEqual({ wide: ['next'], next: ['wide'] });
  });

  it('lets walls meet, and lists half a millimeter more', () => {
    const next = (left: number) =>
      layoutOf(
        at('wide', 0, { overhang: reach({ right: 10.5 }) }),
        at('next', 2, { overhang: reach({ left }) })
      );
    expect(pairs(next(31.5))).toEqual({});
    expect(pairs(next(32))).toEqual({ wide: ['next'], next: ['wide'] });
  });

  it("counts the overhang of each bin's linked design", () => {
    registerLinkedSlantResolver(() => ({
      width: 1,
      depth: 1,
      overhangMm: { ...NONE, right: 10.5 },
    }));
    const linkedDesignId = designId('d1');
    const layout = layoutOf(
      at('a', 0, { linkedDesignId }),
      at('b', 1, { linkedDesignId }),
      at('c', 2)
    );
    expect(pairs(layout)).toEqual({ a: ['b'], b: ['a', 'c'], c: ['b'] });
  });

  it('ignores other layers and the stash', () => {
    const wide = at('wide', 0, { overhang: reach({ right: 10.5 }) });
    const layout = layoutOf(
      wide,
      at('above', 1, { layerId: layerId('layer2') }),
      at('stashed', 1, { layerId: STAGING_ID }),
      { ...wide, id: binId('stashed-wide'), layerId: STAGING_ID }
    );
    expect(pairs(layout)).toEqual({});
  });

  it('finds nothing in a layout without overhang', () => {
    expect(pairs(layoutOf(at('a', 0), at('b', 1), at('c', 2)))).toEqual({});
  });
});

describe('getWallOverlaps', () => {
  it('works each layout and set of designs out once', () => {
    const layout = layoutOf(at('wide', 0, { overhang: reach({ right: 10.5 }) }), at('next', 1));
    const first = getWallOverlaps(layout, 'a');
    expect(getWallOverlaps(layout, 'a')).toBe(first);
    expect(getWallOverlaps(layout, 'b')).not.toBe(first);
    expect(getWallOverlaps({ ...layout }, 'a')).not.toBe(first);
  });
});

describe('nameBins', () => {
  it('uses the label, or the size of a bin without one', () => {
    expect(nameBins([at('a', 0, { label: 'Screws' }), at('b', 1)], 'en')).toBe('Screws, 1×1');
  });

  it('names a size once and stops after three names', () => {
    expect(nameBins([at('a', 0), at('b', 1)], 'en')).toBe('1×1');
    const labels = ['A', 'B', 'C', 'D'].map((label, i) => at(label, i, { label }));
    expect(nameBins(labels, 'en')).toBe('A, B, C…');
  });
});
