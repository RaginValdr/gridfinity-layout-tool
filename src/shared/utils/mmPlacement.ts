/**
 * Places a bin by the mm it takes up instead of by grid cells.
 *
 * The layout still stores a bin on half units. What a size in mm adds past those
 * is overhang, so nothing downstream needs to know that the size came from mm.
 * The size is the space allotted to the bin, as in grid units: the printed wall
 * stays the usual clearance inside it.
 */

import { STAGING_ID } from '@/core/constants';
import { effectiveGridUnitMmY, gridUnits } from '@/core/types';
import type { Bin, GridUnits, Layout, OverhangConfig } from '@/core/types';
import { DESIGNER_CONSTRAINTS } from '@/shared/constants/bin';
import type { ItemKind } from '@/shared/types/item';
import { isShapedFootprint } from './binShape';
import { designKindExtendsToMargin, explicitBinOverhang, resolveBinOverhang } from './drawerMargin';
import { holdingFeet } from './footHold';
import { binMmBox, insideMmBounds } from './placedBody';
import type { MmBox } from './placedBody';
import { canPlaceBin } from './validationPlacement';

const EPS = 1e-6;
const { MAX_OVERHANG, OVERHANG_STEP } = DESIGNER_CONSTRAINTS;

export type MmField = keyof MmBox;

export interface MmPlacement {
  readonly x: GridUnits;
  readonly y: GridUnits;
  readonly width: GridUnits;
  readonly depth: GridUnits;
  /** All sides are 0 where the box is on half units. */
  readonly overhang: OverhangConfig;
}

/**
 * - `room`: another bin or the edge of the drawer is in the way.
 * - `feet`: no feet that the bin can print with hold it there.
 * - `design`: the linked design cannot take that size there, as its cells keep
 *   their number and stand on half units.
 */
export type MmRefusal = 'room' | 'feet' | 'design';

export type MmResult =
  | { readonly placement: MmPlacement; readonly refusal?: undefined }
  | { readonly placement?: undefined; readonly refusal: MmRefusal };

/**
 * Whether a bin can have a size in mm at all. Custom shapes stay on whole and
 * half units, and the halves of a pair stand where their partner needs them.
 * `kind` is that of the linked design.
 */
export function takesMmPlacement(bin: Bin, layout: Layout, kind: ItemKind | undefined): boolean {
  const inMargin =
    explicitBinOverhang(bin) === null && resolveBinOverhang(bin, layout, kind) !== null;
  return (
    bin.layerId !== STAGING_ID &&
    bin.pairId === undefined &&
    !isShapedFootprint(bin) &&
    designKindExtendsToMargin(kind) &&
    !inMargin
  );
}

interface AxisFit {
  readonly at: number;
  readonly cells: number;
  readonly before: number;
  readonly after: number;
}

/**
 * The half units that a bin can stand on inside one axis of the box: as many as
 * fit, or `fixed` of them at every place where their overhang stays in range.
 */
function axisFits(start: number, size: number, unitMm: number, fixed?: number): AxisFit[] {
  const halfMm = unitMm / 2;
  // The 0 turns a -0, which would end up in the saved layout, into a plain one.
  const first = 0 + Math.ceil(start / halfMm - EPS);
  const last = Math.floor((start + size) / halfMm + EPS);
  const count = fixed === undefined ? last - first : Math.round(fixed * 2);
  if (count < 1) return [];

  const fits: AxisFit[] = [];
  for (let from = first; from + count <= last; from++) {
    const before = Math.max(0, from * halfMm - start);
    const after = Math.max(0, start + size - (from + count) * halfMm);
    if (before <= MAX_OVERHANG + EPS && after <= MAX_OVERHANG + EPS) {
      fits.push({ at: from / 2, cells: count / 2, before, after });
    }
  }
  return fits;
}

function toPlacement(x: AxisFit, y: AxisFit): MmPlacement {
  const sides = { left: x.before, right: x.after, front: y.before, back: y.after };
  return {
    x: gridUnits(x.at),
    y: gridUnits(y.at),
    width: gridUnits(x.cells),
    depth: gridUnits(y.cells),
    overhang: { enabled: true, ...sides, feet: false, sizedInMm: true },
  };
}

function sameBox(a: MmBox, b: MmBox): boolean {
  const fields: readonly MmField[] = ['x', 'y', 'width', 'depth'];
  return fields.every((field) => Math.abs(a[field] - b[field]) < 1e-3);
}

/**
 * The cells and overhang that make `bin` take up `box`, or why it cannot.
 *
 * A linked bin keeps its cells, because resizing those would resize the design
 * and every other bin that uses it. Where it can stand on more than one set of
 * cells, one that the feet of its design hold comes first.
 */
export function resolveMmPlacement(bin: Bin, layout: Layout, box: MmBox): MmResult {
  if (bin.layerId === STAGING_ID || !insideMmBounds(box, layout)) return { refusal: 'room' };

  const linked = bin.linkedDesignId !== undefined;
  const fitsX = axisFits(box.x, box.width, layout.gridUnitMm, linked ? bin.width : undefined);
  const unitY = effectiveGridUnitMmY(layout);
  const fitsY = axisFits(box.y, box.depth, unitY, linked ? bin.depth : undefined);

  const options = fitsX
    .flatMap((x) => fitsY.map((y) => toPlacement(x, y)))
    .map((placement) => ({
      placement,
      placed: { ...bin, ...placement },
    }))
    // A design with an overhang of its own is never smaller than that.
    .filter(({ placed }) => sameBox(binMmBox(placed, layout), box));
  if (options.length === 0) return { refusal: linked ? 'design' : 'feet' };

  const held = options.flatMap((option) => {
    const feet = holdingFeet(option.placed, layout);
    return feet === null ? [] : [{ ...option, feet }];
  });
  if (held.length === 0) return { refusal: 'feet' };

  const fits = [...held.filter((o) => o.feet === 'own'), ...held.filter((o) => o.feet !== 'own')];
  const free = fits.find(({ placed }) => canPlaceBin(placed, bin.layerId, layout, bin.id).valid);
  return free ? { placement: free.placement } : { refusal: 'room' };
}

/**
 * The closest value of `field` that works with the rest of `box`, within one
 * grid unit. A `direction` looks one way only, for a step up or down.
 */
export function nearestMm(
  bin: Bin,
  layout: Layout,
  box: MmBox,
  field: MmField,
  direction?: 1 | -1
): number | null {
  const steps = Math.ceil(layout.gridUnitMm / OVERHANG_STEP);
  const from = Math.round(box[field] / OVERHANG_STEP);
  for (let i = 0; i <= steps; i++) {
    for (const sign of direction ? [direction] : [1, -1]) {
      const value = (from + sign * i) * OVERHANG_STEP;
      if (resolveMmPlacement(bin, layout, { ...box, [field]: value }).placement) return value;
    }
  }
  return null;
}
