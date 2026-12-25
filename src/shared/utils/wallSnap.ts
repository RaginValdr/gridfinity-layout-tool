/**
 * Puts a bin against the wall of a neighbor that reaches past its cells.
 *
 * The rest of the tile beside such a wall is free, but no whole or half unit
 * starts there. These functions answer with a size and a place in mm, and only
 * where the wall of an overhang is in the way. They return null for every other
 * case, which stays with the grid.
 */

import { effectiveGridUnitMmY } from '@/core/types';
import type { Bin, BinId, LayerId, Layout, Rect, ResizeHandle, WallSnap } from '@/core/types';
import { linkedDesignFacts } from './linkedDesignFacts';
import { resolveMmPlacement, takesMmPlacement } from './mmPlacement';
import { closestSize, resizeByMm } from './mmResize';
import { lastingOverhang } from './movedOverhang';
import { binMmBox, placedSides } from './placedBody';
import type { MmBox } from './placedBody';

const EPS = 1e-6;
/** Sizes go in steps of 0.5 mm, and a wall can stand between two of those. */
const SNAPPED_MM = 0.5;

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

function sizeable(bin: Bin, layout: Layout): boolean {
  const linkedId = bin.linkedDesignId;
  const kind = linkedId === undefined ? undefined : linkedDesignFacts(linkedId)?.kind;
  return takesMmPlacement(bin, layout, kind);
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

/** Whether a wall of `box` stands right against a wall that reaches past the cells of a neighbor. */
function touches(box: MmBox, { box: walls, past }: Neighbor): boolean {
  const near = (a: number, b: number): boolean => Math.abs(a - b) < SNAPPED_MM;
  const beside = box.y < back(walls) - EPS && walls.y < back(box) - EPS;
  const inLine = box.x < right(walls) - EPS && walls.x < right(box) - EPS;
  return (
    (beside && past.right > EPS && near(box.x, right(walls))) ||
    (beside && past.left > EPS && near(right(box), walls.x)) ||
    (inLine && past.back > EPS && near(box.y, back(walls))) ||
    (inLine && past.front > EPS && near(back(box), walls.y))
  );
}

/**
 * A bin that a resize in grid units would push into the wall of a neighbor, up to
 * that wall. A side that stands against such a wall already stays there while the
 * handle moves another one. `asked` is the cells that the handle asks for.
 */
export function snapResizeToWall(
  bin: Bin,
  layout: Layout,
  handle: ResizeHandle,
  asked: Rect
): WallSnap | null {
  // A resize in grid units resizes a linked design as well, which has no size in mm.
  if (bin.linkedDesignId !== undefined || !sizeable(bin, layout)) return null;
  const sized = { ...bin, overhang: lastingOverhang(bin) };
  const start = binMmBox(sized, layout);
  const to = cellsInMm(asked, layout);
  const walls = neighborsOf(bin.id, bin.layerId, layout).filter(
    (n) => reachesPast(n) && (overlap(n.box, to) || touches(start, n))
  );
  if (walls.length === 0) return null;

  const { box, placement } = resizeByMm(sized, layout, handle, {
    x: handle.includes('w') ? to.x - start.x : right(to) - right(start),
    y: handle.includes('s') ? to.y - start.y : back(to) - back(start),
  });
  return placement && walls.some((n) => touches(box, n)) ? { box, placement } : null;
}

/**
 * Where a bin lands along one axis. One of whole or half units that stands off
 * the grid, as beside a wall, goes back onto the grid in steps of `step`.
 */
function landing(at: number, size: number, by: number, unitMm: number, step: number): number {
  const offHalves = (mm: number): boolean => {
    const halves = (mm * 2) / unitMm;
    return Math.abs(halves - Math.round(halves)) > EPS;
  };
  const next = at + by * unitMm;
  if (!offHalves(at) || offHalves(size)) return next;
  return Math.round(next / (unitMm * step)) * unitMm * step;
}

/**
 * A bin that moves by `delta` grid units and lands where the wall of a neighbor
 * reaches in, against that wall. It keeps its size, and shifts by less than one
 * grid unit along one axis. A bin that such a wall had put off the grid goes
 * back onto it. Null where the bin just moves by whole steps.
 */
export function snapMoveToWall(
  bin: Bin,
  layout: Layout,
  delta: { readonly x: number; readonly y: number },
  step: number
): WallSnap | null {
  if (!sizeable(bin, layout)) return null;
  const unitX = layout.gridUnitMm;
  const unitY = effectiveGridUnitMmY(layout);
  // Any other overhang is gone after a move.
  const from = binMmBox({ ...bin, overhang: lastingOverhang(bin) }, layout);
  const to: MmBox = {
    ...from,
    x: landing(from.x, from.width, delta.x, unitX, step),
    y: landing(from.y, from.depth, delta.y, unitY, step),
  };
  const inTheWay = neighborsOf(bin.id, bin.layerId, layout).filter((n) => overlap(n.box, to));
  if (inTheWay.length === 0) {
    const plain =
      Math.abs(to.x - from.x - delta.x * unitX) < EPS &&
      Math.abs(to.y - from.y - delta.y * unitY) < EPS;
    return plain ? null : settled(bin, layout, to);
  }

  const shifts = inTheWay
    .flatMap(({ box: walls, past }) => [
      { reach: past.right, x: right(walls), y: to.y },
      { reach: past.left, x: walls.x - to.width, y: to.y },
      { reach: past.back, x: to.x, y: back(walls) },
      { reach: past.front, x: to.x, y: walls.y - to.depth },
    ])
    .map(({ reach, x, y }) => ({
      reach,
      box: { ...to, x, y },
      units: Math.abs(x - to.x) / unitX + Math.abs(y - to.y) / unitY,
    }))
    .filter(({ reach, units }) => reach > EPS && units < 1 - EPS)
    .sort((a, b) => a.units - b.units);

  for (const { box } of shifts) {
    const snap = settled(bin, layout, box);
    if (snap) return snap;
  }
  return null;
}
