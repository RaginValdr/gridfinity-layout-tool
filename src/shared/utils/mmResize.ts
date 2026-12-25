import type { Bin, Layout, ResizeHandle } from '@/core/types';
import { DESIGNER_CONSTRAINTS } from '@/shared/constants/bin';
import { resolveMmPlacement } from './mmPlacement';
import type { MmPlacement } from './mmPlacement';
import { binMmBox, mmBounds } from './placedBody';
import type { MmBox } from './placedBody';

const EPS = 1e-6;
const { OVERHANG_STEP: STEP } = DESIGNER_CONSTRAINTS;

interface Size {
  readonly width: number;
  readonly depth: number;
}

export interface MmResizeResult {
  readonly box: MmBox;
  /** Null while the bin has the size that it started with. */
  readonly placement: MmPlacement | null;
  /** The pointer asks for a size that the bin cannot have, so it has the closest one. */
  readonly adjusted: boolean;
}

/** The size on one axis after `by` mm of drag, as far as the drawer goes. */
function draggedSize(size: number, by: number, max: number): number {
  if (Math.abs(by) < STEP / 2) return size;
  const most = Math.floor(max / STEP + EPS) * STEP;
  return Math.max(STEP, Math.min(most, Math.round((size + by) / STEP) * STEP));
}

interface SizeSearch {
  readonly asked: Size;
  /** A size to look back to, for one further away than a grid unit. */
  readonly from: Size;
  readonly wide: boolean;
  readonly deep: boolean;
  /** Where a bin of this size stands. */
  readonly boxOf: (size: Size) => MmBox;
}

/**
 * The size closest to `asked` that the bin can have. Only the axes that are
 * `wide` or `deep` give way. Null where nothing in reach works.
 */
export function closestSize(
  bin: Bin,
  layout: Layout,
  { asked, from, wide, deep, boxOf }: SizeSearch
): Size | null {
  const resolve = (size: Size) => resolveMmPlacement(bin, layout, boxOf(size));

  /** The size closest to `size` that works, with only its `axis` changed. */
  const closest = (size: Size, axis: keyof Size): Size | null => {
    const reach = Math.max(Math.abs(size[axis] - from[axis]), layout.gridUnitMm);
    let blocked = false;
    for (let mm = 0; mm <= reach + EPS; mm += STEP) {
      for (const value of mm === 0 ? [size[axis]] : [size[axis] - mm, size[axis] + mm]) {
        const larger = value >= size[axis];
        if (value < STEP || (larger && blocked)) continue;
        const next = { ...size, [axis]: value };
        const { placement, refusal } = resolve(next);
        if (placement) return next;
        // What is in the way of this size is in the way of every larger one.
        if (larger && refusal === 'room') blocked = true;
      }
    }
    return null;
  };

  if (resolve(asked).placement) return asked;
  const byWidth = wide ? closest(asked, 'width') : null;
  const byDepth = deep ? closest(asked, 'depth') : null;
  if (byWidth && byDepth) {
    const less = Math.abs(byWidth.width - asked.width) <= Math.abs(byDepth.depth - asked.depth);
    return less ? byWidth : byDepth;
  }
  if (byWidth ?? byDepth) return byWidth ?? byDepth;
  if (!wide || !deep) return null;
  // Neither axis alone makes the size work, so they give way one after the other.
  const first = closest({ ...asked, depth: from.depth }, 'width');
  return first && closest({ ...first, depth: asked.depth }, 'depth');
}

function same(a: Size, b: Size): boolean {
  return Math.abs(a.width - b.width) < EPS && Math.abs(a.depth - b.depth) < EPS;
}

/**
 * Resizes a bin by the mm that `handle` has moved to the right and to the back.
 * The walls that the handle leaves alone stay where they are. A size that the
 * bin cannot have gives way to the closest one that it can.
 */
export function resizeByMm(
  bin: Bin,
  layout: Layout,
  handle: ResizeHandle,
  moved: { readonly x: number; readonly y: number }
): MmResizeResult {
  const start = binMmBox(bin, layout);
  const room = mmBounds(layout);
  const right = start.x + start.width;
  const back = start.y + start.depth;
  const west = handle.includes('w');
  const south = handle.includes('s');
  const wide = west || handle.includes('e');
  const deep = south || handle.includes('n');

  const asked: Size = {
    width: wide
      ? draggedSize(
          start.width,
          west ? -moved.x : moved.x,
          west ? right - room.x : room.x + room.width - start.x
        )
      : start.width,
    depth: deep
      ? draggedSize(
          start.depth,
          south ? -moved.y : moved.y,
          south ? back - room.y : room.y + room.depth - start.y
        )
      : start.depth,
  };

  const boxOf = ({ width, depth }: Size): MmBox => ({
    x: west ? right - width : start.x,
    y: south ? back - depth : start.y,
    width,
    depth,
  });
  if (same(asked, start)) return { box: start, placement: null, adjusted: false };
  const size = closestSize(bin, layout, { asked, from: start, wide, deep, boxOf });
  if (!size || same(size, start)) return { box: start, placement: null, adjusted: true };
  return {
    box: boxOf(size),
    placement: resolveMmPlacement(bin, layout, boxOf(size)).placement ?? null,
    adjusted: !same(size, asked),
  };
}
