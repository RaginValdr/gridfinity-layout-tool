import { describe, it, expect } from 'vitest';
import { binId, designId, gridUnits } from '@/core/types';
import type { Bin } from '@/core/types';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { binCopyFields, copiesTogether, copySources, placeCopies } from './binCopy';

const block = createTestBin({
  id: binId('block'),
  linkedDesignId: designId('knives'),
  pairId: 'pair',
  pairRole: 'block',
});
const rest = createTestBin({
  id: binId('rest'),
  x: gridUnits(4),
  linkedDesignId: designId('knives'),
  pairId: 'pair',
  pairRole: 'rest',
});

describe('binCopyFields', () => {
  it('keeps every field that belongs to the part', () => {
    const source: Bin = createTestBin({
      label: 'Pens',
      linkedDesignId: designId('d1'),
      halfTurned: true,
      slant: { angleDeg: 30, side: 'back' },
      extendToMargin: true,
      items: [],
    });
    const { id: _id, ...fields } = source;
    expect(binCopyFields({ ...source, locked: true })).toEqual(fields);
  });

  it('leaves the design off a lone handle rest, which would read as a block', () => {
    expect(binCopyFields(block)).toMatchObject({ linkedDesignId: 'knives' });
    const copy = binCopyFields(rest);
    expect(copy.linkedDesignId).toBeUndefined();
    expect(copy).not.toHaveProperty('pairId');
    expect(copy).not.toHaveProperty('pairRole');
  });
});

describe('copiesTogether', () => {
  it('makes a new pair of both halves', () => {
    const [blockCopy, restCopy] = copiesTogether([block, rest]);
    expect(blockCopy).toMatchObject({ linkedDesignId: 'knives', pairRole: 'block' });
    expect(restCopy).toMatchObject({ linkedDesignId: 'knives', pairRole: 'rest' });
    expect(blockCopy.pairId).toBe(restCopy.pairId);
    expect(blockCopy.pairId).not.toBe('pair');
  });

  it('pairs no half that goes down alone', () => {
    expect(copiesTogether([block])[0].pairId).toBeUndefined();
  });

  it('drops an overhang that was computed for the place of the original', () => {
    const overhang = { left: 3, right: 0, front: 0, back: 0 };
    expect(copiesTogether([createTestBin({ overhang })])[0].overhang).toBeUndefined();
  });
});

describe('placeCopies', () => {
  it('keeps the size of a bin that was sized by hand, beside its original', () => {
    const none = { left: 0, right: 0, front: 0, back: 0 };
    const overhang = { ...none, enabled: true, right: 10.5, feet: false, sizedInMm: true };
    const source = createTestBin({ id: binId('source'), x: gridUnits(2), overhang });
    const layout = createTestLayout({ bins: [source] });

    // One cell to the right starts under the wall of the original.
    expect(placeCopies([source], 1, 0, source.layerId, layout).valid).toBe(false);
    const right = placeCopies([source], 2, 0, source.layerId, layout);
    expect(right).toMatchObject({ valid: true, copies: [{ x: 4, overhang }] });
    const left = placeCopies([source], -1, 0, source.layerId, layout);
    expect(left).toMatchObject({
      valid: true,
      copies: [{ x: 1, overhang: { ...overhang, left: 10.5, right: 0 } }],
    });
  });
});

describe('copySources', () => {
  it('takes the block for its rest, once', () => {
    const other = createTestBin({ id: binId('other') });
    const bins = [block, rest, other];
    expect(copySources([rest.id], bins)).toEqual(['block']);
    expect(copySources([rest.id, other.id, block.id], bins)).toEqual(['block', 'other']);
  });

  it('keeps a rest that has no block', () => {
    expect(copySources([rest.id], [rest])).toEqual(['rest']);
  });
});
