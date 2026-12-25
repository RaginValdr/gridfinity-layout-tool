import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useHalfGridModeStore, useSettingsStore } from '@/core/store';
import { useInteractionStore } from '@/core/store/interaction';
import { useLayoutStore } from '@/core/store/layout';
import { useSelectionStore } from '@/core/store/selection';
import { designId, gridUnits, heightUnits } from '@/core/types';
import type { Bin, BinId, ResizeHandle } from '@/core/types';
import { useInteraction } from '@/features/grid-editor/hooks/useInteraction';
import { emitSyncEvent } from '@/shared/events/syncEventBus';
import { holdingFeet } from '@/shared/utils/footHold';
import { registerLinkedSlantResolver } from '@/shared/utils/linkedDesignFacts';
import { binMmBox } from '@/shared/utils/placedBody';
import { layoutCommands } from '@/test/layoutCommands';
import { getBinId } from '@/test/testUtils';
import { createMockGridRef, setupStores } from './useInteraction.testUtils';

vi.mock('@/shared/events/syncEventBus', () => ({ emitSyncEvent: vi.fn() }));
vi.mock('@/shared/hooks/useResponsive', () => ({
  useResponsive: () => ({ viewportWidth: 1200, isDesktop: true, layoutMode: 'desktop' }),
}));

/** 32 px and the 1 px gap between cells make 42 mm. */
const PX_PER_MM = 33 / 42;
const GRID_PX = { width: 330, height: 264 };

function addTestBin(x: number, y: number, width = 1): BinId {
  const { layout } = useLayoutStore.getState();
  return getBinId(
    layoutCommands.addBin({
      layerId: layout.layers[0].id,
      x: gridUnits(x),
      y: gridUnits(y),
      width: gridUnits(width),
      depth: gridUnits(1),
      height: heightUnits(3),
      category: layout.categories[0].id,
      label: '',
      notes: '',
    })
  );
}

function binById(id: BinId): Bin {
  const bin = useLayoutStore.getState().layout.bins.find((b) => b.id === id);
  if (!bin) throw new Error(`no bin ${id}`);
  return bin;
}

/** Drags a handle by mm to the right and to the back, from `at`, and lets go. */
function dragHandle(id: BinId, handle: ResizeHandle, right: number, back = 0): void {
  const { x, y, width, depth } = binById(id);
  const at = {
    clientX: (x + width) * 42 * PX_PER_MM,
    clientY: GRID_PX.height - (y + depth / 2) * 42 * PX_PER_MM,
  };
  const { result, unmount } = renderHook(() =>
    useInteraction(createMockGridRef(GRID_PX.width, GRID_PX.height))
  );
  act(() => result.current.startResize(id, handle, 1, at));
  act(() => {
    document.dispatchEvent(
      new PointerEvent('pointermove', {
        clientX: at.clientX + right * PX_PER_MM,
        clientY: at.clientY - back * PX_PER_MM,
        pointerId: 1,
        isPrimary: true,
        bubbles: true,
      })
    );
    vi.runAllTimers();
  });
  act(() => {
    document.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, bubbles: true }));
  });
  unmount();
}

function setMode(resizeInMm: boolean): void {
  useSettingsStore.setState((s) => ({ settings: { ...s.settings, resizeInMm } }));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout'] });
  setupStores();
  setMode(true);
  vi.mocked(emitSyncEvent).mockClear();
});

afterEach(() => {
  vi.useRealTimers();
  setMode(false);
  registerLinkedSlantResolver(null);
});

describe('resize in mm', () => {
  it('makes a 42 mm bin 52.5 mm wide, held on four sides, and one undo restores it', () => {
    const id = addTestBin(2, 2);
    const before = binById(id);
    useHistoryStore.getState().clear();

    dragHandle(id, 'e', 10.5);

    const { layout } = useLayoutStore.getState();
    expect(binMmBox(binById(id), layout)).toEqual({ x: 84, y: 84, width: 52.5, depth: 42 });
    expect(holdingFeet(binById(id), layout)).not.toBeNull();
    expect(useHistoryStore.getState().past).toHaveLength(1);

    act(() => {
      useHistoryStore.getState().undo();
    });
    expect(binById(id)).toEqual(before);
  });

  it('goes on from a size in mm', () => {
    const id = addTestBin(2, 2);
    dragHandle(id, 'e', 10.5);
    dragHandle(id, 'ne', 0.5, 31.5);
    expect(binMmBox(binById(id), useLayoutStore.getState().layout)).toEqual({
      x: 84,
      y: 84,
      width: 53,
      depth: 73.5,
    });
  });

  it('changes nothing when the pointer ends where it started', () => {
    const id = addTestBin(2, 2);
    const before = binById(id);
    useHistoryStore.getState().clear();
    dragHandle(id, 'e', 0);
    expect(binById(id)).toEqual(before);
    expect(useHistoryStore.getState().past).toHaveLength(0);
  });

  it('leaves the design of a linked bin alone', () => {
    const feet = { halfSockets: false, latticeX: 'grid', latticeY: 'grid' } as const;
    registerLinkedSlantResolver(() => ({ kind: 'bin', width: 1, depth: 1, feet }));
    const id = addTestBin(2, 2);
    act(() => {
      layoutCommands.updateBin(id, { linkedDesignId: designId('d1') });
    });

    dragHandle(id, 'e', 31.5);

    expect(binById(id)).toMatchObject({ width: 1, overhang: { right: 31.5 } });
    expect(emitSyncEvent).not.toHaveBeenCalled();
  });

  it('resizes more than one bin in grid units', () => {
    const ids = [addTestBin(0, 0), addTestBin(0, 2)];
    useSelectionStore.setState({ selectedBinIds: ids });
    dragHandle(ids[0], 'e', 31.5);
    for (const id of ids) {
      expect(binById(id).width).toBe(2);
      expect(binById(id).overhang).toBeUndefined();
    }
  });

  it.each([
    ['whole', false, 31.5, 3],
    ['half', true, 10.5, 2.5],
  ])('stays on %s units with the mode off', (_name, halfGridMode, by, width) => {
    setMode(false);
    useHalfGridModeStore.setState({ halfGridMode });
    const id = addTestBin(2, 2, 2);
    dragHandle(id, 'e', by);
    expect(binById(id).width).toBe(width);
    expect(binById(id).overhang).toBeUndefined();
    expect(useInteractionStore.getState().interaction).toBeNull();
  });
});
