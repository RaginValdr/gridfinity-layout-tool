import type { Bin, BinId, Layout } from '@/core/types';
import { STAGING_ID } from '@/core/constants';
import { linkedExcessCacheKey } from './collision';
import { bodiesOverlap, placedBodyRects, reachesPastFootprint } from './placedBody';

/**
 * The bins whose walls each bin prints through. Placement refuses a new
 * overlap, but a saved layout can hold one, and a design that changes brings
 * its walls to bins that already stand.
 */
export function findWallOverlaps(layout: Layout): ReadonlyMap<BinId, readonly Bin[]> {
  const overlaps = new Map<BinId, Bin[]>();
  const add = (bin: Bin, other: Bin): void => {
    const known = overlaps.get(bin.id);
    if (known) known.push(other);
    else overlaps.set(bin.id, [other]);
  };

  const placed = layout.bins.filter((bin) => bin.layerId !== STAGING_ID);
  // Placement keeps footprints apart, so one bin of each pair stands past its own.
  const reaching = new Set(placed.filter((bin) => reachesPastFootprint(bin, layout)));
  if (reaching.size === 0) return overlaps;

  const bodies = placed.map((bin) => ({ bin, rects: placedBodyRects(bin, layout) }));
  for (const [i, a] of bodies.entries()) {
    for (const b of bodies.slice(i + 1)) {
      if (a.bin.layerId !== b.bin.layerId) continue;
      if (!reaching.has(a.bin) && !reaching.has(b.bin)) continue;
      if (!a.rects.some((r) => b.rects.some((s) => bodiesOverlap(r, s)))) continue;
      add(a.bin, b.bin);
      add(b.bin, a.bin);
    }
  }
  return overlaps;
}

let overlapCache: {
  layout: Layout;
  key: string;
  overlaps: ReadonlyMap<BinId, readonly Bin[]>;
} | null = null;

/** The same, cached on the layout and the linked designs, for per-bin readers. */
export function getWallOverlaps(
  layout: Layout,
  key: string = linkedExcessCacheKey()
): ReadonlyMap<BinId, readonly Bin[]> {
  if (overlapCache?.layout === layout && overlapCache.key === key) return overlapCache.overlaps;
  const overlaps = findWallOverlaps(layout);
  overlapCache = { layout, key, overlaps };
  return overlaps;
}

const MAX_NAMES = 3;

/** Bins by their label, or their size where they have none, such as "Screws, 2×1". */
export function nameBins(bins: readonly Bin[], locale: string): string {
  const names = [...new Set(bins.map((bin) => bin.label || `${bin.width}×${bin.depth}`))];
  const list = new Intl.ListFormat(locale, { type: 'conjunction', style: 'narrow' });
  return list.format(names.slice(0, MAX_NAMES)) + (names.length > MAX_NAMES ? '…' : '');
}
