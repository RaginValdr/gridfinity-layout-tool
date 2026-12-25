import type { DesignFeetFacts } from '@/core/types';
import { hasDetachableFeet, isSocketlessBase } from '@/shared/types/bin';
import type { BinParams } from '@/shared/types/bin';
import { bodyOverhang } from './bodyShape';
import { isPartialMask } from './cellMask';
import { hasOverhang, overhangBaseSides } from './overhang';
import { binFootFacts } from './splitFootCells';

/** The feet under a design, one for each pocket or part of a pocket. Undefined for a base with none. */
export function designFeetFacts(params: BinParams): DesignFeetFacts | undefined {
  const { base } = params;
  if (isSocketlessBase(base.style)) return undefined;
  // Detachable feet follow the lattice whatever the half-socket switch stores.
  const halfSockets = base.halfSockets && !hasDetachableFeet(base);
  const { latticeX, latticeY } = binFootFacts({ ...params, base: { ...base, halfSockets } });
  const overhang = bodyOverhang(params);
  const under = overhangBaseSides(overhang);
  const reaches = overhang.feet && hasOverhang({ ...overhang, ...under });
  const fixed = hasDetachableFeet(base) || isPartialMask(params.cellMask);
  return {
    halfSockets,
    latticeX,
    latticeY,
    ...(reaches ? { overhangMm: under } : {}),
    ...(fixed ? { fixed } : {}),
  };
}
