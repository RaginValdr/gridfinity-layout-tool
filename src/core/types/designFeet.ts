import type { WallTaperSides } from './overhang';

/**
 * What a linked design's registry entry records about its feet, so the layout
 * can check them against the baseplate without loading the design.
 */
export interface DesignFeetFacts {
  /** Uniform half-unit feet, which leave the lattice unused. */
  readonly halfSockets: boolean;
  /** Foot lattice per axis, already resolved for the design's size and mask. */
  readonly latticeX: 'grid' | 'half';
  readonly latticeY: 'grid' | 'half';
  /** How far the feet under the design's own overhang reach; absent without any. */
  readonly overhangMm?: WallTaperSides;
  /** Detachable or cut to a custom shape, so half sockets can't replace them where a bin stands. */
  readonly fixed?: true;
}
