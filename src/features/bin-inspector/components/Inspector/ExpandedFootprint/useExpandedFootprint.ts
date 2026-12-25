import { useState } from 'react';
import { STAGING_ID } from '@/core/constants';
import { isOk } from '@/core/result';
import type { Bin, Layout, OverhangConfig, SlantSide } from '@/core/types';
import { DESIGNER_CONSTRAINTS } from '@/shared/constants/bin';
import { useMutations } from '@/shared/contexts/MutationsContext';
import { useLinkedDesignKinds } from '@/shared/hooks/useLinkedDesignKinds';
import { useLinkedRiseKey } from '@/shared/hooks/useLinkedRiseKey';
import { isShapedFootprint } from '@/shared/utils/binShape';
import {
  designKindExtendsToMargin,
  explicitBinOverhang,
  resolveBinOverhang,
} from '@/shared/utils/drawerMargin';
import type { MarginSides } from '@/shared/utils/drawerMargin';
import { placedSides } from '@/shared/utils/placedBody';

const { MIN_OVERHANG, MAX_OVERHANG, OVERHANG_STEP } = DESIGNER_CONSTRAINTS;
const EPS = 1e-6;

export const SIDES = ['left', 'right', 'front', 'back'] as const satisfies readonly SlantSide[];

const isZero = (sides: MarginSides): boolean => SIDES.every((side) => sides[side] <= EPS);

const onStep = (mm: number): number =>
  Math.min(MAX_OVERHANG, Math.max(MIN_OVERHANG, Math.round(mm / OVERHANG_STEP) * OVERHANG_STEP));

/** The next value on the 0.5 mm grid, so a step from 14.33 mm lands on 14.5 or 14. */
function stepFrom(mm: number, delta: number): number {
  const steps = mm / OVERHANG_STEP;
  return delta > 0
    ? onStep((Math.floor(steps + EPS) + delta) * OVERHANG_STEP)
    : onStep((Math.ceil(steps - EPS) + delta) * OVERHANG_STEP);
}

/**
 * Who sets how far the bin reaches past its cells. A bin in the drawer margin is
 * `ExtendToMarginToggle`'s, and a bin in the stash borders nothing.
 */
type Source = 'placement' | 'design' | 'none';

export function useExpandedFootprint(bin: Bin, layout: Layout) {
  const { updateBin } = useMutations();
  const kinds = useLinkedDesignKinds();
  // A design re-saved with a new overhang changes nothing in the layout store.
  useLinkedRiseKey();
  const [refused, setRefused] = useState(false);
  const [refusals, setRefusals] = useState(0);

  const kind = bin.linkedDesignId === undefined ? undefined : kinds.get(bin.linkedDesignId);
  const own = explicitBinOverhang(bin);
  const inMargin = own === null && resolveBinOverhang(bin, layout, kind) !== null;
  const sides: MarginSides = own ?? placedSides(bin, layout, kind);
  const source: Source = own ? 'placement' : isZero(sides) ? 'none' : 'design';
  // A custom shape stays on whole and half units, and a design that is not a
  // parametric bin prints as stored.
  const editable = !isShapedFootprint(bin) && designKindExtendsToMargin(kind);
  const hidden = bin.layerId === STAGING_ID || inMargin || (!editable && own === null);

  const write = (next: OverhangConfig | null): void => {
    const applied = isOk(updateBin(bin.id, { overhang: next }));
    setRefused(!applied);
    if (!applied) setRefusals((n) => n + 1);
  };

  // The other sides keep the finer values that Expand to fit gave them.
  const setSide = (side: SlantSide, mm: number): void => {
    const { left, right, front, back } = sides;
    const base: OverhangConfig = own ?? { left, right, front, back, feet: false };
    const next: OverhangConfig = { ...base, enabled: true, [side]: mm, sizedInMm: true };
    // At 0 all round, a bin that was sized by hand can still need the feet that hold it.
    write(isZero(next) && bin.overhang?.sizedInMm !== true ? null : next);
  };

  return {
    state: { hidden, editable, source, sides, refused, refusals },
    handlers: {
      setSide: (side: SlantSide, mm: number) => setSide(side, onStep(mm)),
      stepSide: (side: SlantSide, delta: number) => setSide(side, stepFrom(sides[side], delta)),
      reset: () => write(null),
    },
  };
}
