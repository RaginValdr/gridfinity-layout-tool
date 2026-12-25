import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useHalfGridModeStore } from '@/core/store';
import { useInteractionStore } from '@/core/store/interaction';
import { useLayoutStore } from '@/core/store/layout';
import { useSelectionStore } from '@/core/store/selection';
import { gridUnits, heightUnits } from '@/core/types';
import type { Bin, BinId, ResizeHandle } from '@/core/types';
import { useInteraction } from '@/features/grid-editor/hooks/useInteraction';
import { holdingFeet } from '@/shared/utils/footHold';
import { resolveMmPlacement } from '@/shared/utils/mmPlacement';
import { binMmBox } from '@/shared/utils/placedBody';
import { layoutCommands } from '@/test/layoutCommands';
import { getBinId } from '@/test/testUtils';
import { createMockGridRef, setupStores } from './useInteraction.testUtils';

vi.mock('@/shared/hooks/useResponsive', () => ({
  useResponsive: () => ({ viewportWidth: 1200, isDesktop: true, layoutMode: 'desktop' }),
}));

/** 32 px and the 1 px gap between cells make a tile. */
const TILE_PX = 33;
const GRID_PX = { width: 330, height: 264 };

type Mm = readonly [x: number, y: number, width: number, depth: number];
type Tile = readonly [x: number, y: number];
type Hook = ReturnType<typeof useInteraction>;

function addTestBin(x: number, y: number, width = 1, depth = 1): BinId {
  const { layout } = useLayoutStore.getState();
  return getBinId(
    layoutCommands.addBin({
      layerId: layout.layers[0].id,
      x: gridUnits(x),
      y: gridUnits(y),
      width: gridUnits(width),
      depth: gridUnits(depth),
      height: heightUnits(3),
      category: layout.categories[0].id,
      label: '',
      notes: '',
    })
  );
}

function allBins(): Bin[] {
  return useLayoutStore.getState().layout.bins;
}

function binById(id: BinId): Bin {
  const bin = allBins().find((b) => b.id === id);
  if (!bin) throw new Error(`no bin ${id}`);
  return bin;
}

function mmOf(id: BinId): Mm {
  const { x, y, width, depth } = binMmBox(binById(id), useLayoutStore.getState().layout);
  return [x, y, width, depth];
}

function setMm(id: BinId, [x, y, width, depth]: Mm): void {
  const { layout } = useLayoutStore.getState();
  const { placement } = resolveMmPlacement(binById(id), layout, { x, y, width, depth });
  if (!placement) throw new Error('no such size');
  layoutCommands.updateBin(id, placement);
}

/** The middle of a tile, in px. */
function middle([x, y]: Tile): { clientX: number; clientY: number } {
  return {
    clientX: 1 + (x + 0.5) * TILE_PX,
    clientY: GRID_PX.height - (y + 0.5) * TILE_PX,
  };
}

/** Starts something, moves the pointer to a tile, and lets go. */
function gesture(start: (hook: Hook) => void, to: Tile, ctrlKey = false): void {
  const { result, unmount } = renderHook(() =>
    useInteraction(createMockGridRef(GRID_PX.width, GRID_PX.height))
  );
  act(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { ctrlKey }));
    start(result.current);
  });
  act(() => {
    const move = { ...middle(to), pointerId: 1, isPrimary: true, bubbles: true };
    document.dispatchEvent(new PointerEvent('pointermove', move));
    vi.runAllTimers();
  });
  act(() => {
    document.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, bubbles: true }));
  });
  unmount();
}

function draw(from: Tile, to: Tile, ctrlKey?: boolean): BinId | undefined {
  const before = new Set(allBins().map((b) => b.id));
  const coord = { x: gridUnits(from[0]), y: gridUnits(from[1]) };
  gesture((hook) => hook.startDraw(coord, 1), to, ctrlKey);
  return allBins().find((b) => !before.has(b.id))?.id;
}

function drag(id: BinId, to: Tile, ctrlKey?: boolean): void {
  const { x, y } = binById(id);
  const { clientX, clientY } = middle([Math.floor(x), Math.floor(y)]);
  gesture((hook) => hook.startDrag(id, clientX, clientY, 1), to, ctrlKey);
}

function resize(id: BinId, handle: ResizeHandle, to: Tile): void {
  gesture((hook) => hook.startResize(id, handle, 1), to);
}

function expectHeld(id: BinId): void {
  expect(holdingFeet(binById(id), useLayoutStore.getState().layout)).not.toBeNull();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout'] });
  setupStores();
});

afterEach(() => vi.useRealTimers());

describe('beside a bin of 52.5 mm', () => {
  let wide: BinId;

  beforeEach(() => {
    wide = addTestBin(0, 0);
    setMm(wide, [0, 0, 52.5, 42]);
    useHistoryStore.getState().clear();
  });

  it('draws a bin that starts at 52.5 mm, and one undo removes it', () => {
    const id = draw([1, 0], [2, 0]);
    if (!id) throw new Error('nothing drawn');
    expect(mmOf(id)).toEqual([52.5, 0, 73.5, 42]);
    expectHeld(id);
    expect(useHistoryStore.getState().past).toHaveLength(1);
    act(() => {
      useHistoryStore.getState().undo();
    });
    expect(allBins().map((b) => b.id)).toEqual([wide]);
  });

  it('draws the same bin from right to left', () => {
    const id = draw([2, 0], [1, 0]);
    expect(id && mmOf(id)).toEqual([52.5, 0, 73.5, 42]);
  });

  it('moves a bin against the wall, and back onto the grid', () => {
    const id = addTestBin(4, 0);
    drag(id, [1, 0]);
    expect(mmOf(id)).toEqual([52.5, 0, 42, 42]);
    expectHeld(id);
    drag(id, [3, 2]);
    expect(mmOf(id)).toEqual([126, 84, 42, 42]);
  });

  it('resizes a bin up to the wall', () => {
    const id = addTestBin(2, 0);
    resize(id, 'w', [1, 0]);
    expect(mmOf(id)).toEqual([52.5, 0, 73.5, 42]);
    expectHeld(id);
  });

  it('stays on the grid while Ctrl is held', () => {
    expect(draw([1, 0], [2, 0], true)).toBeUndefined();
    const id = addTestBin(4, 0);
    drag(id, [1, 0], true);
    expect(mmOf(id)).toEqual([168, 0, 42, 42]);
  });

  it('moves more than one bin in grid units', () => {
    const ids = [addTestBin(4, 0), addTestBin(4, 1)];
    useSelectionStore.setState({ selectedBinIds: ids });
    drag(ids[0], [1, 0]);
    for (const id of ids) expect(binById(id).overhang).toBeUndefined();
  });
});

describe('beside bins without an overhang', () => {
  it.each([false, true])('ends on whole and half units as before (half units: %s)', (half) => {
    useHalfGridModeStore.setState({ halfGridMode: half });
    addTestBin(0, 0);
    const drawn = draw([1, 0], [2, 0]);
    if (!drawn) throw new Error('nothing drawn');
    expect(binById(drawn)).toMatchObject({ x: 1, y: 0, depth: half ? 0.5 : 1 });
    const moved = addTestBin(6, 3);
    drag(moved, [0, 0]);
    resize(drawn, 'n', [1, 2]);
    for (const { x, y, width, depth, overhang } of allBins()) {
      expect(overhang).toBeUndefined();
      const step = half ? 0.5 : 1;
      for (const units of [x, y, width, depth]) expect(units % step).toBe(0);
    }
    expect(useInteractionStore.getState().interaction).toBeNull();
  });
});
