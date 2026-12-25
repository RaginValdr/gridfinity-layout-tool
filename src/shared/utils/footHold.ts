import type {
  Bin,
  BinId,
  DesignFeetFacts,
  Drawer,
  FractionalEdge,
  Layout,
  OverhangConfig,
} from '@/core/types';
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
import type { OverhangLayout } from './drawerMargin';
import { linkedDesignFacts } from './linkedDesignFacts';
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

/**
 * The feet a placed bin prints with:
 * - `own`: those of its design.
 * - `half`: half sockets in place of them.
 * - `halfAndOverhang`: half sockets, and feet under the placement's overhang.
 */
export type PlacedFeet = 'own' | 'half' | 'halfAndOverhang';

/** What the feet of a placed bin depend on, apart from the bin. */
export interface FootHoldLayout extends Pick<
  Layout,
  'gridUnitMm' | 'gridUnitMmY' | 'baseplateParams'
> {
  readonly drawer: Pick<Drawer, 'width' | 'depth' | 'fractionalEdgeX' | 'fractionalEdgeY'>;
}

/** A design as far as its feet go. */
export interface FootedDesign {
  readonly width: number;
  readonly depth: number;
  readonly feet: DesignFeetFacts;
  readonly cellMask?: Bin['cellMask'];
  readonly fractionalEdgeX?: FractionalEdge;
  readonly fractionalEdgeY?: FractionalEdge;
}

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
function pocketSpans(layout: FootHoldLayout, axis: 'x' | 'y'): Span[] {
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

interface FeetPlan {
  readonly feet: DesignFeetFacts;
  /** The overhang that the feet reach under, in the design's own frame. */
  readonly overhang: ResolvedOverhang | null;
}

/** Where a placed bin's feet stand. */
function footRects(
  bin: Bin,
  layout: FootHoldLayout,
  design: FootedDesign,
  { feet, overhang }: FeetPlan
): FootRect[] {
  const { width, depth, cellMask } = design;
  const turned = isTurnedPlacement(bin, design);
  const unitX = layout.gridUnitMm;
  const unitY = effectiveGridUnitMmY(layout);
  const pitch: GridPitch = turned ? { x: unitY, y: unitX } : { x: unitX, y: unitY };
  const edge = {
    x: design.fractionalEdgeX ?? DEFAULT_FRACTIONAL_EDGE.x,
    y: design.fractionalEdgeY ?? DEFAULT_FRACTIONAL_EDGE.y,
  };
  const cells = [
    ...filledSocketCells(width, depth, cellMask, pitch, feet, edge),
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
 * Whether the baseplate holds a bin that stands on these feet. One foot against
 * each side of a pocket is enough, and it need not be the same foot or pocket.
 */
function holdIssue(feet: readonly FootRect[], layout: FootHoldLayout): FootHoldIssue | null {
  if (feet.length === 0) return null;
  const spansX = feet.map((foot) => foot.x);
  const spansY = feet.map((foot) => foot.y);
  const x = heldEnds(spansX, pocketSpans(layout, 'x'));
  const y = heldEnds(spansY, pocketSpans(layout, 'y'));
  if (!x || !y) return 'straddles';
  return x.from && x.to && y.from && y.to ? null : 'slides';
}

/**
 * Picks the feet that hold a bin where it stands. The design's own come first,
 * so a bin that they hold prints as designed. Half sockets fit a pocket at every
 * half step, and feet under the overhang can reach the ridge that they miss.
 * With `issue` set nothing holds the bin, and it keeps the feet of its design,
 * as does one in the stash or no longer of the design's size. A bin whose size
 * was not set by hand keeps them too, so an existing layout prints as before.
 *
 * `overhang` is the placement's, in the drawer; null leaves the design its own.
 */
export function choosePlacedFeet(
  bin: Bin,
  layout: FootHoldLayout,
  design: FootedDesign,
  overhang: OverhangConfig | null
): { readonly feet: PlacedFeet; readonly issue: FootHoldIssue | null } {
  const { feet: own } = design;
  if (bin.layerId === STAGING_ID || !hasDesignFootprint(bin, design)) {
    return { feet: 'own', issue: null };
  }
  const placed = overhang && resolveOverhang(overhangInDesign(overhang, bin, design));
  const reach = placed ?? resolveOverhang(own.overhangMm && { ...own.overhangMm, feet: true });
  const under = reach.feet ? reach : null;

  const issue = holdIssue(footRects(bin, layout, design, { feet: own, overhang: under }), layout);
  const halfUnitMm = Math.min(layout.gridUnitMm, effectiveGridUnitMmY(layout)) / 2;
  const free = bin.overhang?.sizedInMm === true && !own.fixed;
  if (!issue || !free || halfUnitMm < MIN_FOOT_TILE_MM) return { feet: 'own', issue };

  const feet: DesignFeetFacts = { ...own, halfSockets: true };
  const half = footRects(bin, layout, design, { feet, overhang: under });
  if (placed && !placed.feet) {
    const all = footRects(bin, layout, design, { feet, overhang: { ...placed, feet: true } });
    if (all.length > half.length && !holdIssue(all, layout)) {
      return { feet: 'halfAndOverhang', issue: null };
    }
  }
  return holdIssue(half, layout) ? { feet: 'own', issue } : { feet: 'half', issue: null };
}

/**
 * The feet of a linked bin as the registry knows its design, or null where the
 * registry has none for it.
 */
export function linkedPlacedFeet(
  bin: Bin,
  layout: FootHoldLayout & OverhangLayout
): ReturnType<typeof choosePlacedFeet> | null {
  const facts =
    bin.linkedDesignId === undefined ? undefined : linkedDesignFacts(bin.linkedDesignId);
  const { width, depth, feet } = facts ?? {};
  if (!facts || !feet || width === undefined || depth === undefined) return null;
  const overhang = resolveBinOverhang(bin, layout, facts.kind);
  return choosePlacedFeet(bin, layout, { ...facts, width, depth, feet }, overhang);
}

/** The feet that a bin with no design gets once it has one. */
const PLAIN_FEET: DesignFeetFacts = { halfSockets: false, latticeX: 'grid', latticeY: 'grid' };

/** The feet the bin prints with where it stands, or null where none of them hold it. */
export function holdingFeet(bin: Bin, layout: Layout): PlacedFeet | null {
  const { width, depth, overhang } = bin;
  const chosen =
    bin.linkedDesignId === undefined
      ? choosePlacedFeet(bin, layout, { width, depth, feet: PLAIN_FEET }, overhang ?? null)
      : linkedPlacedFeet(bin, layout);
  if (!chosen?.issue || standsOnBin(bin, layout)) return chosen?.feet ?? 'own';
  return null;
}

/** A bin on top of another one is held by its lip instead of by the baseplate. */
function standsOnBin(bin: Bin, layout: Layout): boolean {
  const { bins, layers } = layout;
  if (bin.layerId === layers[0]?.id) return false;
  const placed = bins.map((other) => (other.id === bin.id ? bin : other));
  return (getRestingStack(placed, layers).bins.get(bin.id)?.zStart ?? 0) > 0;
}

/**
 * Why the baseplate does not hold a bin on the feet that it prints with.
 *
 * Null as well for a bin whose feet are unknown: one with no design, which gets
 * feet to match its place once it has one, or one with a base that has none.
 */
export function footHoldIssue(bin: Bin, layout: Layout): FootHoldIssue | null {
  return linkedPlacedFeet(bin, layout)?.issue ?? null;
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
