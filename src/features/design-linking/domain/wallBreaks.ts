import type { Bin, DesignId, Layout, WallTaperSides } from '@/core/types';
import { withLinkedSlantFacts } from '@/shared/utils/linkedDesignFacts';
import { findWallOverlaps } from '@/shared/utils/wallOverlap';

/**
 * The bins that a design's walls newly overlap now that its overhang is no
 * longer `before`. An overlap that stood under the old overhang is left out,
 * so a change never gets the blame for it.
 */
export function wallBreaks(
  layout: Layout,
  linkedDesignId: DesignId,
  before: WallTaperSides | undefined
): Bin[] {
  const was = withLinkedSlantFacts(
    linkedDesignId,
    (facts) => facts && { ...facts, overhangMm: before },
    () => findWallOverlaps(layout)
  );
  const hit = new Set<Bin>();
  const now = findWallOverlaps(layout);
  for (const bin of layout.bins) {
    if (bin.linkedDesignId !== linkedDesignId) continue;
    for (const other of now.get(bin.id) ?? []) {
      if (!was.get(bin.id)?.some((known) => known.id === other.id)) hit.add(other);
    }
  }
  return [...hit];
}
