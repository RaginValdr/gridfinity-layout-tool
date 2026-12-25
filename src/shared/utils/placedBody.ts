import type { Bin, Layout } from '@/core/types';
import type { ItemKind } from '@/shared/types/item';
import { effectiveGridUnitMmY } from '@/core/types';
import { footprintRects } from './binShape';
import type { Footprint } from './binShape';
import { resolveBinOverhang } from './drawerMargin';
import type { MarginSides, OverhangLayout } from './drawerMargin';
import { linkedDesignFacts } from './linkedDesignFacts';
import { overhangInPlacement } from './placementTurn';
import { resolveOverhang } from './overhang';

/** A rectangle in mm from the front-left corner of the grid. */
export interface BodyRect {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

/** The space a bin takes, in mm from the front-left corner of the grid. */
export interface MmBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly depth: number;
}

const EPS = 1e-6;

/** A footprint whose outermost walls stand out by `sides` mm. A custom shape keeps its inner walls on the grid. */
export function grownRects(
  footprint: Footprint,
  sides: MarginSides,
  pitchX: number,
  pitchY: number
): BodyRect[] {
  const rects = footprintRects(footprint);
  const left = Math.min(...rects.map((r) => r.x));
  const right = Math.max(...rects.map((r) => r.x + r.width));
  const front = Math.min(...rects.map((r) => r.y));
  const back = Math.max(...rects.map((r) => r.y + r.depth));
  return rects.map((r) => ({
    x0: r.x * pitchX - (r.x - left < EPS ? sides.left : 0),
    x1: (r.x + r.width) * pitchX + (right - r.x - r.width < EPS ? sides.right : 0),
    y0: r.y * pitchY - (r.y - front < EPS ? sides.front : 0),
    y1: (r.y + r.depth) * pitchY + (back - r.y - r.depth < EPS ? sides.back : 0),
  }));
}

/**
 * How far a placed bin prints past its footprint: the placement's overhang, else
 * its design's. Only a parametric bin is rebuilt with a placement's overhang;
 * any other kind exports as stored. A caller that knows the design's kind passes
 * it as `linkedKind`.
 */
export function placedSides(bin: Bin, layout: OverhangLayout, linkedKind?: ItemKind): MarginSides {
  const facts =
    bin.linkedDesignId === undefined ? undefined : linkedDesignFacts(bin.linkedDesignId);
  const kind = linkedKind ?? facts?.kind;
  const asStored = kind !== undefined && kind !== 'bin';
  const placement = asStored ? null : resolveBinOverhang(bin, layout, kind);
  if (placement !== null || facts?.overhangMm === undefined) {
    return resolveOverhang(placement ?? undefined);
  }
  const { width = bin.width, depth = bin.depth } = facts;
  return overhangInPlacement(facts.overhangMm, bin, { width, depth });
}

export function placedBodyRects(bin: Bin, layout: Layout): BodyRect[] {
  return grownRects(bin, placedSides(bin, layout), layout.gridUnitMm, effectiveGridUnitMmY(layout));
}

export function binMmBox(bin: Bin, layout: Layout): MmBox {
  const rects = placedBodyRects(bin, layout);
  const x = Math.min(...rects.map((r) => r.x0));
  const y = Math.min(...rects.map((r) => r.y0));
  return {
    x,
    y,
    width: Math.max(...rects.map((r) => r.x1)) - x,
    depth: Math.max(...rects.map((r) => r.y1)) - y,
  };
}

/** The room that a box has: the grid and the baseplate padding round it. */
export function mmBounds(layout: Layout): MmBox {
  const { drawer, gridUnitMm, baseplateParams: plate } = layout;
  const left = Math.max(0, plate?.paddingLeft ?? 0);
  const front = Math.max(0, plate?.paddingFront ?? 0);
  return {
    x: 0 - left,
    y: 0 - front,
    width: left + drawer.width * gridUnitMm + Math.max(0, plate?.paddingRight ?? 0),
    depth:
      front + drawer.depth * effectiveGridUnitMmY(layout) + Math.max(0, plate?.paddingBack ?? 0),
  };
}

export function insideMmBounds(box: MmBox, layout: Layout): boolean {
  const room = mmBounds(layout);
  return (
    box.x >= room.x - EPS &&
    box.y >= room.y - EPS &&
    box.x + box.width <= room.x + room.width + EPS &&
    box.y + box.depth <= room.y + room.depth + EPS
  );
}

export function bodiesOverlap(a: BodyRect, b: BodyRect): boolean {
  return a.x0 < b.x1 - EPS && b.x0 < a.x1 - EPS && a.y0 < b.y1 - EPS && b.y0 < a.y1 - EPS;
}

/** Whether a bin's walls stand past its footprint on any side. */
export function reachesPastFootprint(bin: Bin, layout: Layout): boolean {
  const { left, right, front, back } = placedSides(bin, layout);
  return left > EPS || right > EPS || front > EPS || back > EPS;
}
