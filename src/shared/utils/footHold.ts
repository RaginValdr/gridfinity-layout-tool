import type { Bin, BinId, Layout } from '@/core/types';
import { effectiveGridUnitMmY } from '@/core/types';
import { STAGING_ID } from '@/core/constants';
import { decomposeAxis, frameCells, type CellInfo } from '@/shared/generation/cellDecomposition';
import {
  DEFAULT_FRACTIONAL_EDGE,
  filledSocketCells,
  MIN_FOOT_TILE_MM,
  overhangFootCells,
} from '@/shared/generation/socketCellPlan';
import type { GridPitch } from '@/shared/generation/gridPitch';
import { linkedExcessCacheKey } from './collision';
import { resolveBinOverhang } from './drawerMargin';
import { linkedDesignFacts, type LinkedSlantFacts } from './linkedDesignFacts';
import { resolveOverhang, type ResolvedOverhang } from './overhang';
import { hasDesignFootprint, isTurnedPlacement, overhangInDesign } from './placementTurn';
import { getRestingStack } from './restingStack';

/**
 * Why a bin does not stay where the layout puts it:
 * - `straddles`: a foot lands on a ridge between two pockets, so the bin does
 *   not drop into the baseplate.
 * - `slides`: every foot drops in, but none reaches one of the four sides.
 */
export type FootHoldIssue = 'straddles' | 'slides';

/** From and to along one axis, in mm from the drawer grid's left front corner. */
type Span = readonly [from: number, to: number];

interface FootRect {
  readonly x: Span;
  readonly y: Span;
}

/** Below any real step, and above what a sum of cell widths rounds off. */
const EPS_MM = 1e-3;

const spanAround = (center: number, size: number): Span => [center - size / 2, center + size / 2];

/** The baseplate's pockets along one axis, those in an over-tiled margin included. */
function pocketSpans(layout: Layout, axis: 'x' | 'y'): Span[] {
  const { drawer, baseplateParams: plate } = layout;
  const x = axis === 'x';
  const units = x ? drawer.width : drawer.depth;
  const unitMm = x ? layout.gridUnitMm : effectiveGridUnitMmY(layout);
  const fractionalEdge = x ? drawer.fractionalEdgeX : drawer.fractionalEdgeY;

  const spans: Span[] = [];
  let at = 0;
  for (const cell of decomposeAxis(units, { fractionalEdge })) {
    spans.push([at, at + cell * unitMm]);
    at += cell * unitMm;
  }
  if (plate?.overTile !== true) return spans;

  const margins = {
    left: x ? plate.paddingLeft : plate.paddingFront,
    right: x ? plate.paddingRight : plate.paddingBack,
    front: 0,
    back: 0,
  };
  const halfGrid = plate.overTileHalfGrid === true;
  const solidLeftover = plate.overTileHalfGridSolidLeftover === true;
  // One row deep, so the frame holds the margin pockets of this axis alone.
  for (const cell of frameCells(
    units,
    1,
    margins,
    unitMm,
    MIN_FOOT_TILE_MM,
    halfGrid,
    solidLeftover
  )) {
    spans.push(spanAround(cell.centerX + (units * unitMm) / 2, cell.widthUnits * unitMm));
  }
  return spans;
}

/** The overhang that the feet reach under, in the design's own frame. */
function footOverhang(
  bin: Bin,
  layout: Layout,
  design: { readonly width: number; readonly depth: number },
  facts: LinkedSlantFacts
): ResolvedOverhang | null {
  const placed = resolveBinOverhang(bin, layout, facts.kind);
  const own = facts.feet?.overhangMm;
  const overhang = placed
    ? resolveOverhang(overhangInDesign(placed, bin, design))
    : resolveOverhang(own && { ...own, feet: true });
  return overhang.feet ? overhang : null;
}

/** Where a placed bin's feet stand, or null where the registry does not know them. */
function placedFeet(bin: Bin, layout: Layout): FootRect[] | null {
  const facts =
    bin.linkedDesignId === undefined ? undefined : linkedDesignFacts(bin.linkedDesignId);
  const { width, depth, feet } = facts ?? {};
  if (!facts || !feet || width === undefined || depth === undefined) return null;
  if (!hasDesignFootprint(bin, { width, depth })) return null;

  const design = { width, depth };
  const turned = isTurnedPlacement(bin, design);
  const unitX = layout.gridUnitMm;
  const unitY = effectiveGridUnitMmY(layout);
  const pitch: GridPitch = turned ? { x: unitY, y: unitX } : { x: unitX, y: unitY };
  const edge = {
    x: facts.fractionalEdgeX ?? DEFAULT_FRACTIONAL_EDGE.x,
    y: facts.fractionalEdgeY ?? DEFAULT_FRACTIONAL_EDGE.y,
  };
  const overhang = footOverhang(bin, layout, design, facts);
  const cells = [
    ...filledSocketCells(width, depth, facts.cellMask, pitch, feet, edge),
    ...(overhang ? overhangFootCells(width, depth, overhang, pitch, feet, edge) : []),
  ];

  const centerX = (bin.x + bin.width / 2) * unitX;
  const centerY = (bin.y + bin.depth / 2) * unitY;
  const half = bin.halfTurned === true ? -1 : 1;
  return cells.map((cell: CellInfo) => {
    const w = cell.widthUnits * pitch.x;
    const d = cell.depthUnits * pitch.y;
    // A quarter turn is counterclockwise: the design's right faces the back.
    const [dx, dy] = turned ? [-cell.centerY, cell.centerX] : [cell.centerX, cell.centerY];
    return {
      x: spanAround(centerX + half * dx, turned ? d : w),
      y: spanAround(centerY + half * dy, turned ? w : d),
    };
  });
}

/** What `spans` meet of the pockets on one axis: null when one stands on a ridge. */
function heldEnds(
  spans: readonly Span[],
  pockets: readonly Span[]
): { from: boolean; to: boolean } | null {
  let from = false;
  let to = false;
  for (const span of spans) {
    const pocket = pockets.find((p) => span[0] >= p[0] - EPS_MM && span[1] <= p[1] + EPS_MM);
    if (!pocket) return null;
    from ||= span[0] - pocket[0] <= EPS_MM;
    to ||= pocket[1] - span[1] <= EPS_MM;
  }
  return { from, to };
}

/**
 * Whether the baseplate holds a bin that stands on it. One foot against each
 * side of a pocket is enough, and it need not be the same foot or pocket.
 *
 * Null as well for a bin whose feet are unknown: one with no design, which gets
 * feet to match its place once it has one, or one with a base that has none.
 */
export function footHoldIssue(bin: Bin, layout: Layout): FootHoldIssue | null {
  if (bin.layerId === STAGING_ID) return null;
  const feet = placedFeet(bin, layout);
  if (!feet || feet.length === 0) return null;
  const spansX = feet.map((foot) => foot.x);
  const spansY = feet.map((foot) => foot.y);
  const x = heldEnds(spansX, pocketSpans(layout, 'x'));
  const y = heldEnds(spansY, pocketSpans(layout, 'y'));
  if (!x || !y) return 'straddles';
  return x.from && x.to && y.from && y.to ? null : 'slides';
}

let issueCache: {
  layout: Layout;
  key: string;
  issues: ReadonlyMap<BinId, FootHoldIssue>;
} | null = null;

/**
 * Every bin's issue at once, cached on the layout and the linked designs, for
 * per-bin readers. A bin that rests on another one stands on its lip instead.
 */
export function getFootHoldIssues(
  layout: Layout,
  key: string = linkedExcessCacheKey()
): ReadonlyMap<BinId, FootHoldIssue> {
  if (issueCache?.layout === layout && issueCache.key === key) return issueCache.issues;
  const stack = getRestingStack(layout.bins, layout.layers, key);
  const issues = new Map<BinId, FootHoldIssue>();
  for (const bin of layout.bins) {
    if ((stack.bins.get(bin.id)?.zStart ?? 0) > 0) continue;
    const issue = footHoldIssue(bin, layout);
    if (issue) issues.set(bin.id, issue);
  }
  issueCache = { layout, key, issues };
  return issues;
}
