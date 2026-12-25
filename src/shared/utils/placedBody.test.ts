import { afterEach, describe, expect, it } from 'vitest';
import { designId, gridUnits } from '@/core/types';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import type { LinkedSlantFacts } from './linkedDesignFacts';
import { registerLinkedSlantResolver } from './linkedDesignFacts';
import { placedSides } from './placedBody';

const NONE = { left: 0, right: 0, front: 0, back: 0 };

function design(facts: LinkedSlantFacts): void {
  registerLinkedSlantResolver(() => ({ width: 1, depth: 2, ...facts }));
}

const layout = createTestLayout();
const linked = createTestBin({
  width: gridUnits(1),
  depth: gridUnits(2),
  linkedDesignId: designId('d1'),
});

describe('placedSides', () => {
  afterEach(() => registerLinkedSlantResolver(null));

  it("takes the design's overhang when the placement has none", () => {
    design({ overhangMm: { ...NONE, right: 10.5 } });
    expect(placedSides(linked, layout)).toMatchObject({ ...NONE, right: 10.5 });
  });

  it("turns the design's overhang with the bin", () => {
    design({ overhangMm: { ...NONE, right: 10.5 } });
    const turned = { ...linked, width: gridUnits(2), depth: gridUnits(1) };
    const { left, right, front, back } = placedSides(turned, layout);
    expect([left, right]).toEqual([0, 0]);
    expect(front + back).toBe(10.5);
  });

  it("puts the placement's overhang in place of the design's", () => {
    design({ overhangMm: { ...NONE, right: 10.5 } });
    const placed = { ...linked, overhang: { enabled: true, ...NONE, left: 7 } };
    expect(placedSides(placed, layout)).toMatchObject({ ...NONE, left: 7 });
  });

  it('ignores a placement overhang on a design that exports as stored', () => {
    const placed = { ...linked, overhang: { enabled: true, ...NONE, left: 7 } };
    expect(placedSides(placed, layout, 'importedMesh')).toMatchObject(NONE);
  });

  it('clamps a negative side to zero rather than shrinking the body', () => {
    const placed = createTestBin({ overhang: { enabled: true, ...NONE, left: -5, right: 14 } });
    expect(placedSides(placed, layout)).toMatchObject({ ...NONE, right: 14 });
  });
});
