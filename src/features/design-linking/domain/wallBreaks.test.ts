import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { binId, designId, gridUnits } from '@/core/types';
import type { Bin, WallTaperSides } from '@/core/types';
import { registerLinkedSlantResolver } from '@/shared/utils/linkedDesignFacts';
import { wallBreaks } from './wallBreaks';

const DESIGN = designId('d1');
const right = (mm: number): WallTaperSides => ({ left: 0, right: mm, front: 0, back: 0 });
const at = (id: string, x: number, overrides: Partial<Bin> = {}): Bin =>
  createTestBin({
    id: binId(id),
    x: gridUnits(x),
    y: gridUnits(0),
    width: gridUnits(1),
    depth: gridUnits(1),
    ...overrides,
  });
const linked = (id: string, x: number): Bin => at(id, x, { linkedDesignId: DESIGN });

describe('wallBreaks', () => {
  beforeEach(() => {
    registerLinkedSlantResolver(() => ({ width: 1, depth: 1, overhangMm: right(52.5) }));
  });
  afterEach(() => registerLinkedSlantResolver(null));

  it('lists the bins that each placement of the design now reaches', () => {
    const layout = createTestLayout({
      bins: [linked('a', 0), at('b', 1), linked('c', 3), at('d', 4), at('free', 6)],
    });
    expect(wallBreaks(layout, DESIGN, undefined).map((bin) => bin.id)).toEqual(['b', 'd']);
  });

  it('leaves out a bin that the walls reached already', () => {
    const layout = createTestLayout({ bins: [linked('a', 0), at('b', 1), at('c', 2)] });
    expect(wallBreaks(layout, DESIGN, right(10.5)).map((bin) => bin.id)).toEqual(['c']);
    expect(wallBreaks(layout, DESIGN, right(52.5))).toEqual([]);
  });

  it('leaves out a placement whose own overhang replaces that of the design', () => {
    const own = { ...linked('a', 0), overhang: { enabled: true, ...right(10.5) } };
    const layout = createTestLayout({ bins: [own, at('b', 2)] });
    expect(wallBreaks(layout, DESIGN, undefined)).toEqual([]);
  });
});
