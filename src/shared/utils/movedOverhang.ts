/**
 * The overhang of a bin with a size in mm once the bin moves.
 *
 * A bin that was sized by hand keeps its size, but the sides that made it can be
 * wrong at the new place: the edge of the drawer, a neighbor or the ridges of
 * the baseplate can need them the other way round. Every other overhang fits
 * one place only, as "Expand to Fit" makes them, so a move clears it.
 */

import { STAGING_ID } from '@/core/constants';
import type { Bin, Layout, OverhangConfig } from '@/core/types';
import { DESIGNER_CONSTRAINTS } from '@/shared/constants/bin';
import { isShapedFootprint } from './binShape';
import { holdingFeet } from './footHold';
import { binMmBox, insideMmBounds } from './placedBody';
import { overhangAfterTurn } from './placementTurn';

const { MAX_OVERHANG } = DESIGNER_CONSTRAINTS;

/** The overhang that a bin takes along when it moves: only the one of a bin that was sized by hand. */
export function lastingOverhang(bin: Pick<Bin, 'overhang'>): Bin['overhang'] {
  return bin.overhang?.sizedInMm === true ? bin.overhang : undefined;
}

/** Where a bin stands, and on which cells. */
export type BinPlace = Pick<Bin, 'x' | 'y' | 'width' | 'depth' | 'layerId'>;

export function samePlace(a: BinPlace, b: BinPlace): boolean {
  return a.layerId === b.layerId && a.x === b.x && a.y === b.y && sameCells(a, b);
}

function sameCells(a: BinPlace, b: BinPlace): boolean {
  return a.width === b.width && a.depth === b.depth;
}

/** The ways to split a size over the two sides of an axis, the present one first. */
function splits(before: number, after: number): (readonly [number, number])[] {
  const total = before + after;
  if (before === after && total === 0) return [[0, 0]];
  const all = [
    [before, after],
    [after, before],
    [0, total],
    [total, 0],
  ] as const;
  return all.filter(
    ([a, b], i) =>
      (i === 0 || Math.max(a, b) <= MAX_OVERHANG) &&
      all.findIndex(([c, d]) => a === c && b === d) === i
  );
}

/**
 * The overhangs that keep the size of `bin` at `to`, the best one first. Empty
 * where the move clears the overhang: a bin that was not sized by hand, a custom
 * shape, and a resize in grid units, which sets a new size.
 */
export function movedOverhangs(bin: Bin, to: BinPlace, layout: Layout): OverhangConfig[] {
  const overhang = lastingOverhang(bin);
  if (!overhang || isShapedFootprint(bin)) return [];
  const turned = !sameCells(bin, to) && bin.width === to.depth && bin.depth === to.width;
  if (!turned && !sameCells(bin, to)) return [];

  return overhangsOfSize(
    { ...bin, ...to },
    turned ? overhangAfterTurn(overhang) : overhang,
    layout
  );
}

/**
 * The overhangs that add up to the size of `kept` on the cells of `bin`, the best
 * one first: inside the drawer, held by the baseplate, and `kept` before others.
 */
export function overhangsOfSize(bin: Bin, kept: OverhangConfig, layout: Layout): OverhangConfig[] {
  // Each side of a taper leans by its own amount, which another split would not match.
  if (kept.taper || bin.layerId === STAGING_ID) return [kept];

  const options = splits(kept.left, kept.right)
    .flatMap(([left, right]) =>
      splits(kept.front, kept.back).map(([front, back]) => ({ ...kept, left, right, front, back }))
    )
    // The very same object, so that a move that keeps the sides writes no overhang.
    .map((next, i) => (i === 0 ? kept : next))
    .map((next) => ({ next, placed: { ...bin, overhang: next } }))
    .filter(({ placed }) => insideMmBounds(binMmBox(placed, layout), layout));
  if (options.length < 2) return [options.at(0)?.next ?? kept];

  const held = new Set(options.filter(({ placed }) => holdingFeet(placed, layout) !== null));
  return [...held, ...options.filter((option) => !held.has(option))].map(({ next }) => next);
}
