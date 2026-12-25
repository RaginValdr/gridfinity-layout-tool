/**
 * Puts a bin against the wall of a neighbor that reaches past its cells.
 *
 * The rest of the tile beside such a wall is free, but no whole or half unit
 * starts there. These functions answer with a size and a place in mm, and only
 * where the wall of an overhang is in the way. They return null for every other
 * case, which stays with the grid.
 */

import { effectiveGridUnitMmY } from '@/core/types';
import type { Bin, BinId, LayerId, Layout, Rect, WallSnap } from '@/core/types';
import { resolveMmPlacement } from './mmPlacement';
import { closestSize } from './mmResize';
import { binMmBox, placedSides } from './placedBody';
import type { MmBox } from './placedBody';

const EPS = 1e-6;

type Side = 'left' | 'right' | 'front' | 'back';

interface Neighbor {
  /** Its cells, in mm. */
  readonly cells: MmBox;
  /** Its walls. */
  readonly box: MmBox;
  /** How far the walls stand past the cells. */
  readonly past: Readonly<Record<Side, number>>;
}

const right = (box: MmBox): number => box.x + box.width;
const back = (box: MmBox): number => box.y + box.depth;

function overlap(a: MmBox, b: MmBox): boolean {
  return a.x < right(b) - EPS && b.x < right(a) - EPS && a.y < back(b) - EPS && b.y < back(a) - EPS;
}

function reachesPast({ past }: Neighbor): boolean {
  return past.left + past.right + past.front + past.back > EPS;
}

function cellsInMm({ x, y, width, depth }: Rect, layout: Layout): MmBox {
  const unitX = layout.gridUnitMm;
  const unitY = effectiveGridUnitMmY(layout);
  return { x: x * unitX, y: y * unitY, width: width * unitX, depth: depth * unitY };
}

function neighborsOf(binId: BinId, layerId: LayerId, layout: Layout): Neighbor[] {
  return layout.bins
    .filter((bin) => bin.layerId === layerId && bin.id !== binId)
    .map((bin) => ({
      cells: cellsInMm(bin, layout),
      box: binMmBox(bin, layout),
      past: placedSides(bin, layout),
    }));
}

function settled(bin: Bin, layout: Layout, box: MmBox): WallSnap | null {
  const { placement } = resolveMmPlacement(bin, layout, box);
  return placement ? { box, placement } : null;
}

/** A side of the drawn box that gives way to the wall of a neighbor. */
interface Cut {
  readonly side: Side;
  readonly box: MmBox;
  readonly loss: number;
  readonly pastCells: boolean;
}

/** The ways to keep `box` clear of a neighbor, with the cell that it started from still in it. */
function cutsFor(box: MmBox, from: MmBox, { cells, box: walls, past }: Neighbor): Cut[] {
  const cuts: Cut[] = [];
  const add = (side: Side, loss: number, next: MmBox, reach: number): void => {
    cuts.push({ side, box: next, loss, pastCells: reach > EPS });
  };
  if (right(cells) <= from.x + EPS) {
    const loss = right(walls) - box.x;
    add('left', loss, { ...box, x: box.x + loss, width: box.width - loss }, past.right);
  }
  if (cells.x >= right(from) - EPS) {
    const loss = right(box) - walls.x;
    add('right', loss, { ...box, width: box.width - loss }, past.left);
  }
  if (back(cells) <= from.y + EPS) {
    const loss = back(walls) - box.y;
    add('front', loss, { ...box, y: box.y + loss, depth: box.depth - loss }, past.back);
  }
  if (cells.y >= back(from) - EPS) {
    const loss = back(box) - walls.y;
    add('back', loss, { ...box, depth: box.depth - loss }, past.front);
  }
  return cuts.sort((a, b) => a.loss - b.loss);
}

/**
 * A new bin on the cells `drawn`, from the walls that reach into those cells on.
 * `from` is the cell where the drawing started. Where the baseplate cannot hold
 * that size, the side across from the wall moves to the closest one that it can.
 */
export function snapDrawToWalls(
  bin: Bin,
  drawn: Rect,
  from: Rect,
  layout: Layout
): WallSnap | null {
  const neighbors = neighborsOf(bin.id, bin.layerId, layout);
  const start = cellsInMm(from, layout);
  let box = cellsInMm(drawn, layout);
  if (!neighbors.some((n) => reachesPast(n) && overlap(n.box, box))) return null;

  const cut = new Set<Side>();
  let pastCells = false;
  for (const neighbor of neighbors) {
    if (!overlap(neighbor.box, box)) continue;
    const least = cutsFor(box, start, neighbor).at(0);
    if (!least || least.box.width < EPS || least.box.depth < EPS) return null;
    box = least.box;
    cut.add(least.side);
    pastCells ||= least.pastCells;
  }
  if (!pastCells) return null;

  // The bin is not in the layout yet, and what it rests on is looked up there.
  const withBin = { ...layout, bins: [...layout.bins, bin] };
  const { x, y, width, depth } = box;
  const fromRight = cut.has('right') && !cut.has('left');
  const fromBack = cut.has('back') && !cut.has('front');
  const boxOf = (size: { readonly width: number; readonly depth: number }): MmBox => ({
    x: fromRight ? x + width - size.width : x,
    y: fromBack ? y + depth - size.depth : y,
    ...size,
  });
  const asked = { width, depth };
  const size = closestSize(bin, withBin, {
    asked,
    from: asked,
    wide: cut.has('left') || cut.has('right'),
    deep: cut.has('front') || cut.has('back'),
    boxOf,
  });
  return size && settled(bin, withBin, boxOf(size));
}
