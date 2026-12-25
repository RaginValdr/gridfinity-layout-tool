import type { MarginSides } from '@/shared/utils/drawerMargin';

interface GridScale {
  readonly cellSize: number;
  /** Row height in px. Differs from `cellSize` only on a non-square grid. */
  readonly cellSizeY: number;
  readonly gap: number;
  readonly gridUnitMm: number;
  readonly gridUnitMmY: number;
}

/**
 * How many px each side of a bin reaches past its cells, from mm.
 *
 * One grid unit spans `cellSize + gap` px across and `cellSizeY + gap` down. The
 * two axes need separate conversions: on a non-square grid (e.g. 42×21) a depth
 * overhang in mm is a different fraction of its cell than the same mm across the
 * width.
 */
export function sidePixels(sides: MarginSides, scale: GridScale): MarginSides {
  const { cellSize, cellSizeY, gap, gridUnitMm, gridUnitMmY } = scale;
  const x = (cellSize + gap) / gridUnitMm;
  const y = (cellSizeY + gap) / gridUnitMmY;
  return {
    left: sides.left * x,
    right: sides.right * x,
    front: sides.front * y,
    back: sides.back * y,
  };
}
