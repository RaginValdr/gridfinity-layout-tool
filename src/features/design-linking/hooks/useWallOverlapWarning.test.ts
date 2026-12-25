import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { useLayoutStore } from '@/core/store/layout';
import { useToastStore } from '@/core/store/toast';
import { binId, designId, gridUnits, layoutId } from '@/core/types';
import type { Bin } from '@/core/types';
import type { CustomBinRef } from '@/features/bin-designer';
import * as UseCustomBins from '@/features/bin-designer/hooks/useCustomBins';
import { registerLinkedSlantResolver } from '@/shared/utils/linkedDesignFacts';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { useLinkingStore } from '../store';
import { useWallOverlapWarning } from './useWallOverlapWarning';

vi.mock('@/features/bin-designer/hooks/useCustomBins', () => ({ useCustomBins: vi.fn() }));

const DESIGN = designId('d1');
const addToast = vi.fn();
const at = (id: string, x: number, overrides: Partial<Bin> = {}): Bin =>
  createTestBin({
    id: binId(id),
    x: gridUnits(x),
    y: gridUnits(0),
    width: gridUnits(1),
    depth: gridUnits(1),
    ...overrides,
  });

function registryHas(rightMm: number): void {
  const ref: CustomBinRef = {
    id: DESIGN,
    name: 'Tray',
    width: 1,
    depth: 1,
    height: 3,
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...(rightMm > 0 ? { overhangMm: { left: 0, right: rightMm, front: 0, back: 0 } } : {}),
  };
  registerLinkedSlantResolver((id) => (id === DESIGN ? ref : undefined));
  vi.mocked(UseCustomBins.useCustomBins).mockReturnValue([ref]);
}

describe('useWallOverlapWarning', () => {
  beforeEach(() => {
    addToast.mockReset();
    useToastStore.setState({ addToast, toasts: [] });
    useLinkingStore.setState({ seenOverhangs: null });
    useLayoutStore.setState({
      activeLayoutId: layoutId('mine'),
      layout: createTestLayout({
        bins: [
          at('a', 0, { linkedDesignId: DESIGN }),
          at('b', 1, { label: 'Screws' }),
          at('c', 3, { linkedDesignId: DESIGN }),
          at('d', 4, { label: 'Nuts' }),
        ],
      }),
    });
  });
  afterEach(() => registerLinkedSlantResolver(null));

  const message = 'The walls of "Tray" overlap another bin: Screws, Nuts';

  it('names every bin that a wider design runs into, one time', () => {
    registryHas(0);
    const { rerender } = renderHook(() => useWallOverlapWarning());
    expect(addToast).not.toHaveBeenCalled();

    registryHas(10.5);
    rerender();
    registryHas(10.5);
    rerender();
    expect(addToast).toHaveBeenCalledTimes(1);
    expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ type: 'info', message }));
  });

  it('catches a change that was made while the layout was closed', () => {
    registryHas(0);
    renderHook(() => useWallOverlapWarning()).unmount();
    registryHas(10.5);
    renderHook(() => useWallOverlapWarning());
    expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ message }));
  });

  it('says nothing about overlaps that a layout opens with', () => {
    registryHas(10.5);
    renderHook(() => useWallOverlapWarning());
    expect(addToast).not.toHaveBeenCalled();
  });

  it('says nothing over a shared layout, which is not the reader’s to fix', () => {
    useLayoutStore.setState({ activeLayoutId: SHARED_PREVIEW_ID });
    registryHas(0);
    const { rerender } = renderHook(() => useWallOverlapWarning());
    registryHas(10.5);
    rerender();
    expect(addToast).not.toHaveBeenCalled();
  });
});
