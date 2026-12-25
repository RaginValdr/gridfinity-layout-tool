import type { BinId } from '@gridfinity/branded-types';
import type { Coord, Rect } from './layout';
import type { ValidationReason, BlockingInfo } from './validation';
import type { OverhangConfig } from './overhang';
import type { SlantConfig } from './slant';
export type ResizeHandle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

/** Handle placement mode for resize handles */
export type HandlePlacement = 'internal' | 'external';

/** Handle variant for styling (primary vs ghost) */
export type HandleVariant = 'primary' | 'ghost';

/** Position configuration for a single handle */
export interface HandlePositionConfig {
  left?: number | string;
  right?: number | string;
  top?: number | string;
  bottom?: number | string;
  width: number | string;
  height: number | string;
  minWidth?: number;
  minHeight?: number;
  cursor: string;
  transform?: string;
}

/** Visual indicator configuration */
export interface HandleVisualConfig {
  width: number | string;
  height: number | string;
  minWidth?: number;
  minHeight?: number;
}

/**
 * Information about a potential swap target during drag.
 * Set when dragging a bin over another bin with compatible size.
 */
export interface SwapTarget {
  /** ID of the target bin that would be swapped */
  binId: BinId;
  /** True if swap requires rotating the dragged bin (e.g., 2×3 onto 3×2) */
  requiresRotation: boolean;
  /** Mobile countdown state (only set on touch devices during long-press) */
  countdown?: {
    /** When countdown started (Date.now()) */
    startTime: number;
    /** Total countdown duration in ms (1000) */
    duration: number;
  };
}

/** Where a bin stands against the wall of a neighbor, between the cells of the grid. */
export interface WallSnap {
  /** The space that the bin takes up, in mm from the front-left corner of the grid. */
  readonly box: MmResize['box'];
  /** The cells under that space, and how far it reaches past them. */
  readonly placement: Rect & { readonly overhang: OverhangConfig };
}

/** A resize that can end between the cells of the grid. In mm from its front-left corner. */
export interface MmResize {
  /** Where the pointer took hold of the handle. */
  readonly grabbed: { readonly x: number; readonly y: number };
  /** The space that the bin takes up now. */
  readonly box: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly depth: number;
  };
  /** How far the box reaches past `currentRects`. Absent while the size has not changed. */
  readonly overhang?: OverhangConfig;
}

export type Interaction =
  | {
      type: 'draw';
      start: Coord;
      current: Coord;
      /** Set while the wall of a neighbor reaches into the drawn cells. */
      wall?: WallSnap;
    }
  | {
      type: 'drag';
      binIds: BinId[];
      startCoord: Coord;
      currentCoord: Coord;
      valid: boolean;
      isOverGrid: boolean;
      clickOffset?: { x: number; y: number };
      duplicate?: boolean;
      /** True when user is holding Shift (desktop) or long-pressing (mobile) for swap mode */
      swapMode?: boolean;
      /** Target bin for swap if hovering over a compatible bin */
      swapTarget?: SwapTarget;
      /** Set while the bin would land against a wall that is off the grid. */
      wall?: WallSnap;
      /** True when position was auto-adjusted to nearest valid spot (shows amber tint) */
      isSnapped?: boolean;
      /** Why placement is invalid (for user feedback) */
      invalidReason?: ValidationReason;
      /** Details about what's blocking placement */
      blockingInfo?: BlockingInfo;
    }
  | {
      type: 'resize';
      binIds: BinId[];
      handle: ResizeHandle;
      startRects: Map<BinId, Rect>;
      currentRects: Map<BinId, Rect>;
      valid: boolean;
      /** True when size was auto-constrained to collision boundary (shows amber tint) */
      isSnapped?: boolean;
      /** Why resize is invalid (for user feedback) */
      invalidReason?: ValidationReason;
      /** Details about what's blocking the resize */
      blockingInfo?: BlockingInfo;
      /** Set while the handle stops at a wall that is off the grid. */
      wall?: WallSnap;
      /** Set while the handle follows the pointer in mm instead of in grid units. */
      mm?: MmResize;
    }
  | {
      type: 'stagingDrag';
      binId: BinId;
      currentCoord: Coord | null;
      valid: boolean;
      /** True when position was auto-adjusted to nearest valid spot (shows amber tint) */
      isSnapped?: boolean;
      /** Why placement is invalid (for user feedback) */
      invalidReason?: ValidationReason;
      /** Details about what's blocking placement */
      blockingInfo?: BlockingInfo;
    }
  | {
      type: 'paint';
      paintSize: { width: number; depth: number };
      start: Coord;
      current: Coord;
      slant?: SlantConfig;
    };
