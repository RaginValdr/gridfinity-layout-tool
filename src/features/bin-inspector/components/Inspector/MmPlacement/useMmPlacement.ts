import { useState } from 'react';
import { STAGING_ID } from '@/core/constants';
import { isOk } from '@/core/result';
import type { Bin, Layout } from '@/core/types';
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
import { nearestMm, resolveMmPlacement } from '@/shared/utils/mmPlacement';
import type { MmField, MmRefusal } from '@/shared/utils/mmPlacement';
import { binMmBox, mmBounds } from '@/shared/utils/placedBody';
import type { MmBox } from '@/shared/utils/placedBody';

const { OVERHANG_STEP: STEP } = DESIGNER_CONSTRAINTS;
const EPS = 1e-6;

export const MM_FIELDS = ['width', 'depth', 'x', 'y'] as const satisfies readonly MmField[];

/** The other field on the same axis, whose change can make room for a refused value. */
const PARTNER: Record<MmField, MmField> = { x: 'width', width: 'x', y: 'depth', depth: 'y' };

interface Refused {
  readonly reason: MmRefusal;
  readonly nearest: { readonly field: MmField; readonly value: number } | null;
}

export function useMmPlacement(bin: Bin, layout: Layout) {
  const { updateBin } = useMutations();
  const kinds = useLinkedDesignKinds();
  // A design re-saved with another overhang or other feet changes nothing in the layout store.
  useLinkedRiseKey();
  const [refused, setRefused] = useState<Refused | null>(null);
  const [refusals, setRefusals] = useState(0);

  const kind = bin.linkedDesignId === undefined ? undefined : kinds.get(bin.linkedDesignId);
  const inMargin =
    explicitBinOverhang(bin) === null && resolveBinOverhang(bin, layout, kind) !== null;
  // Custom shapes stay on whole and half units, and the halves of a pair stand
  // where their partner needs them.
  const hidden =
    bin.layerId === STAGING_ID ||
    bin.pairId !== undefined ||
    isShapedFootprint(bin) ||
    !designKindExtendsToMargin(kind) ||
    inMargin;

  const box = binMmBox(bin, layout);
  const room = mmBounds(layout);
  const limits: Record<MmField, { readonly min: number; readonly max: number }> = {
    x: { min: room.x, max: room.x + room.width - box.width },
    y: { min: room.y, max: room.y + room.depth - box.depth },
    width: { min: STEP, max: room.x + room.width - box.x },
    depth: { min: STEP, max: room.y + room.depth - box.y },
  };

  const refuse = (next: MmBox, field: MmField, reason: MmRefusal): void => {
    const other = PARTNER[field];
    const own = nearestMm(bin, layout, next, field);
    const value = own ?? nearestMm(bin, layout, next, other);
    setRefused({
      reason,
      nearest: value === null ? null : { field: own === null ? other : field, value },
    });
    setRefusals((n) => n + 1);
  };

  const apply = (field: MmField, value: number): void => {
    const next = { ...box, [field]: value };
    const { placement, refusal } = resolveMmPlacement(bin, layout, next);
    if (refusal) return refuse(next, field, refusal);
    if (isOk(updateBin(bin.id, placement))) setRefused(null);
    else refuse(next, field, 'room');
  };

  const setField = (field: MmField, mm: number): void => apply(field, Math.round(mm / STEP) * STEP);

  // A step goes on to the next value that works. Few starts hold a whole bin,
  // so a button that stopped at the first refusal would seldom do anything.
  const stepField = (field: MmField, delta: number): void => {
    const steps = box[field] / STEP;
    const from = delta > 0 ? Math.floor(steps + EPS) : Math.ceil(steps - EPS);
    const value = (from + delta) * STEP;
    const next = nearestMm(bin, layout, { ...box, [field]: value }, field, delta > 0 ? 1 : -1);
    apply(field, next ?? value);
  };

  return {
    state: { hidden, box, limits, refused, refusals },
    handlers: { setField, stepField },
  };
}
