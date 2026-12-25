import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { createDefaultLayout } from '@/core/constants';
import { useLayoutStore, useSettingsStore } from '@/core/store';
import { gridUnits } from '@/core/types';
import type { Bin } from '@/core/types';
import { createTestBin, resetAllStores } from '@/test/testUtils';
import { BinResizeHandles } from './BinResizeHandles';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

const wide: Bin = createTestBin({
  x: gridUnits(1),
  y: gridUnits(1),
  overhang: { enabled: true, left: 0, right: 10.5, front: 0, back: 21, feet: false },
});

/** The element that the handles are placed against. 42 px show a tile, so 1 px is 1 mm. */
function frameOf(bin: Bin): HTMLElement | null {
  useLayoutStore.setState({ layout: { ...createDefaultLayout(), bins: [bin] } });
  render(
    <div data-testid="bin">
      <BinResizeHandles
        bin={bin}
        cellSize={40}
        cellSizeY={40}
        gap={2}
        variant="primary"
        onResizePointerDown={vi.fn()}
      />
    </div>
  );
  return screen.getAllByRole('slider')[0].parentElement;
}

function setMode(resizeInMm: boolean): void {
  useSettingsStore.setState((s) => ({ settings: { ...s.settings, resizeInMm } }));
}

beforeEach(resetAllStores);
afterEach(() => {
  cleanup();
  setMode(false);
});

describe('BinResizeHandles', () => {
  it('keeps the handles on the cells for a resize in grid units', () => {
    expect(frameOf(wide)).toBe(screen.getByTestId('bin'));
  });

  it('moves the handles to the walls for a resize in mm', () => {
    setMode(true);
    expect(frameOf(wide)?.style).toMatchObject({
      left: '0px',
      right: '-10.5px',
      top: '-21px',
      bottom: '0px',
    });
  });

  it('keeps the handles of a paired bin on its cells, as that one resizes in grid units', () => {
    setMode(true);
    expect(frameOf({ ...wide, pairId: 'p' })).toBe(screen.getByTestId('bin'));
  });
});
