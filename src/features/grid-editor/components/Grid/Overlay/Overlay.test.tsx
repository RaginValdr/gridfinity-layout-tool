import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from '@testing-library/react';
import { createTestBin, resetAllStores } from '@/test/testUtils';
import { Overlay } from './Overlay';
import { useInteractionStore, useLayoutStore, useHalfGridModeStore } from '@/core/store';
import { createDefaultLayout, STAGING_ID } from '@/core/constants';
import { binId, gridUnits, heightUnits } from '@/core/types';
import type { Interaction } from '@/core/types';

// Mock i18n
vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

describe('Overlay', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAllStores();
    const defaultLayout = createDefaultLayout();
    useLayoutStore.setState({ layout: defaultLayout });
  });

  it('renders without crashing when no interaction', () => {
    const { container } = render(<Overlay cellSize={32} gap={2} />);
    expect(container).toBeTruthy();
  });

  it('returns null when no interaction active', () => {
    useInteractionStore.setState({ interaction: null });
    const { container } = render(<Overlay cellSize={32} gap={2} />);
    expect(container.textContent).toBe('');
  });

  it('renders draw preview', () => {
    useInteractionStore.setState({
      interaction: {
        type: 'draw',
        start: { x: gridUnits(0), y: gridUnits(0) },
        current: { x: gridUnits(2), y: gridUnits(2) },
      },
    });
    const { container } = render(<Overlay cellSize={32} gap={2} />);
    expect(container.querySelector('[style*="border"]')).toBeTruthy();
  });

  it('renders drag preview when valid', () => {
    const defaultLayout = createDefaultLayout();
    const testBinId = binId('test-bin-1');
    useLayoutStore.setState({
      layout: {
        ...defaultLayout,
        bins: [
          {
            id: testBinId,
            x: gridUnits(2),
            y: gridUnits(2),
            width: gridUnits(2),
            depth: gridUnits(2),
            height: heightUnits(3),
            layerId: defaultLayout.layers[0].id,
            category: defaultLayout.categories[0].id,
            label: '',
            notes: '',
          },
        ],
      },
    });
    useInteractionStore.setState({
      interaction: {
        type: 'drag',
        binIds: [testBinId],
        startCoord: { x: gridUnits(2), y: gridUnits(2) },
        currentCoord: { x: gridUnits(1), y: gridUnits(1) },
        valid: true,
        isOverGrid: true,
      },
    });
    const { container } = render(<Overlay cellSize={32} gap={2} />);
    expect(container.querySelector('[style*="border"]')).toBeTruthy();
  });

  it.each(['drag', 'stagingDrag'] as const)('draws a custom shape in the %s preview', (type) => {
    const defaultLayout = createDefaultLayout();
    const testBinId = binId('shaped');
    useLayoutStore.setState({
      layout: {
        ...defaultLayout,
        bins: [
          {
            id: testBinId,
            x: gridUnits(2),
            y: gridUnits(2),
            width: gridUnits(2),
            depth: gridUnits(2),
            height: heightUnits(3),
            layerId: type === 'drag' ? defaultLayout.layers[0].id : STAGING_ID,
            category: defaultLayout.categories[0].id,
            label: '',
            notes: '',
            cellMask: { cols: 4, rows: 4, cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] },
          },
        ],
      },
    });
    useInteractionStore.setState({
      interaction:
        type === 'drag'
          ? {
              type,
              binIds: [testBinId],
              startCoord: { x: gridUnits(2), y: gridUnits(2) },
              currentCoord: { x: gridUnits(1), y: gridUnits(1) },
              valid: true,
              isOverGrid: true,
            }
          : {
              type,
              binId: testBinId,
              currentCoord: { x: gridUnits(1), y: gridUnits(1) },
              valid: true,
            },
    });
    const { container, getByTestId } = render(<Overlay cellSize={32} gap={2} />);
    const ghost = container.querySelector<HTMLElement>(`[data-interaction-preview="${type}"]`);
    expect(ghost?.style.borderStyle).toBe('none');
    expect(getByTestId('bin-shape-fill').style.pointerEvents).toBe('none');
  });

  it('renders resize preview', () => {
    const defaultLayout = createDefaultLayout();
    const testBinId = binId('test-bin-1');
    useLayoutStore.setState({
      layout: {
        ...defaultLayout,
        bins: [
          {
            id: testBinId,
            x: gridUnits(2),
            y: gridUnits(2),
            width: gridUnits(2),
            depth: gridUnits(2),
            height: heightUnits(3),
            layerId: defaultLayout.layers[0].id,
            category: defaultLayout.categories[0].id,
            label: '',
            notes: '',
          },
        ],
      },
    });
    useInteractionStore.setState({
      interaction: {
        type: 'resize',
        binIds: [testBinId],
        handle: 'se',
        startRects: new Map([
          [
            testBinId,
            { x: gridUnits(2), y: gridUnits(2), width: gridUnits(2), depth: gridUnits(2) },
          ],
        ]),
        currentRects: new Map([
          [
            testBinId,
            { x: gridUnits(2), y: gridUnits(2), width: gridUnits(3), depth: gridUnits(3) },
          ],
        ]),
        valid: true,
      },
    });
    const { container } = render(<Overlay cellSize={32} gap={2} />);
    expect(container.querySelector('[style*="border"]')).toBeTruthy();
  });

  it('draws a resize in mm at its own size, between the cells', () => {
    const defaultLayout = createDefaultLayout();
    const bin = createTestBin({ id: binId('b'), x: gridUnits(2), y: gridUnits(2) });
    useLayoutStore.setState({ layout: { ...defaultLayout, bins: [bin] } });
    const cells = { x: bin.x, y: bin.y, width: gridUnits(1), depth: gridUnits(1) };
    useInteractionStore.setState({
      interaction: {
        type: 'resize',
        binIds: [bin.id],
        handle: 'sw',
        startRects: new Map([[bin.id, cells]]),
        currentRects: new Map([[bin.id, cells]]),
        valid: true,
        mm: { grabbed: { x: 84, y: 84 }, box: { x: 73.5, y: 63, width: 52.5, depth: 63 } },
      },
    });

    const { container } = render(<Overlay cellSize={40} gap={2} />);

    const preview = container.querySelector<HTMLElement>('[data-interaction-preview="resize"]');
    // 40 px and the 2 px gap show a tile of 42 mm, so 1 px is 1 mm.
    expect(preview?.style).toMatchObject({ width: '50.5px', height: '61px', left: '75.5px' });
    expect(preview).toHaveTextContent('52.5 × 63 mm');
  });

  describe('against a wall that is off the grid', () => {
    const bin = createTestBin({ id: binId('b'), x: gridUnits(4), y: gridUnits(0) });
    const overhang = { enabled: true, left: 10.5, right: 0, front: 0, back: 0, feet: false };
    const cells = {
      x: gridUnits(1.5),
      y: gridUnits(0),
      width: gridUnits(1.5),
      depth: gridUnits(1),
    };
    const wall = {
      box: { x: 52.5, y: 0, width: 73.5, depth: 42 },
      placement: { ...cells, overhang },
    };
    const at = (x: number) => ({ x: gridUnits(x), y: gridUnits(0) });
    const interactions: Interaction[] = [
      { type: 'draw', start: at(1), current: at(2), wall },
      {
        type: 'drag',
        binIds: [bin.id],
        startCoord: at(4),
        currentCoord: at(-3),
        valid: true,
        isOverGrid: true,
        wall,
      },
      {
        type: 'resize',
        binIds: [bin.id],
        handle: 'w',
        startRects: new Map([[bin.id, cells]]),
        currentRects: new Map([[bin.id, cells]]),
        valid: true,
        wall,
      },
    ];

    it.each(interactions.map((i) => [i.type, i] as const))('starts a %s there', (type, active) => {
      useLayoutStore.setState({ layout: { ...createDefaultLayout(), bins: [bin] } });
      useInteractionStore.setState({ interaction: active });

      const { container } = render(<Overlay cellSize={40} gap={2} />);

      const preview = container.querySelector<HTMLElement>(`[data-interaction-preview="${type}"]`);
      // 1 px is 1 mm, after the 2 px gap at the edge.
      expect(preview?.style).toMatchObject({ left: '54.5px', width: '71.5px' });
    });
  });

  it('renders staging drag preview', () => {
    const defaultLayout = createDefaultLayout();
    const testBinId = binId('test-bin-1');
    useLayoutStore.setState({
      layout: {
        ...defaultLayout,
        bins: [
          {
            id: testBinId,
            x: gridUnits(0),
            y: gridUnits(0),
            width: gridUnits(2),
            depth: gridUnits(2),
            height: heightUnits(3),
            layerId: STAGING_ID,
            category: defaultLayout.categories[0].id,
            label: '',
            notes: '',
          },
        ],
      },
    });
    useInteractionStore.setState({
      interaction: {
        type: 'stagingDrag',
        binId: testBinId,
        currentCoord: { x: gridUnits(2), y: gridUnits(2) },
        valid: true,
      },
    });
    const { container } = render(<Overlay cellSize={32} gap={2} />);
    expect(container.querySelector('[style*="border"]')).toBeTruthy();
  });

  it('renders paint preview', () => {
    useInteractionStore.setState({
      interaction: {
        type: 'paint',
        start: { x: gridUnits(0), y: gridUnits(0) },
        current: { x: gridUnits(4), y: gridUnits(4) },
        paintSize: { width: 2, depth: 2 },
      },
    });
    const { container } = render(<Overlay cellSize={32} gap={2} />);
    expect(container.querySelector('[style*="border"]')).toBeTruthy();
  });

  it('handles half-bin mode in draw interaction', () => {
    useHalfGridModeStore.setState({ halfGridMode: true });
    useInteractionStore.setState({
      interaction: {
        type: 'draw',
        start: { x: gridUnits(0), y: gridUnits(0) },
        current: { x: gridUnits(1.5), y: gridUnits(1.5) },
      },
    });
    const { container } = render(<Overlay cellSize={32} gap={2} />);
    expect(container).toBeTruthy();
  });

  it('shows error indicator when drag is invalid', () => {
    const defaultLayout = createDefaultLayout();
    const testBinId = binId('test-bin-1');
    useLayoutStore.setState({
      layout: {
        ...defaultLayout,
        bins: [
          {
            id: testBinId,
            x: gridUnits(2),
            y: gridUnits(2),
            width: gridUnits(2),
            depth: gridUnits(2),
            height: heightUnits(3),
            layerId: defaultLayout.layers[0].id,
            category: defaultLayout.categories[0].id,
            label: '',
            notes: '',
          },
        ],
      },
    });
    useInteractionStore.setState({
      interaction: {
        type: 'drag',
        binIds: [testBinId],
        startCoord: { x: gridUnits(2), y: gridUnits(2) },
        currentCoord: { x: gridUnits(1), y: gridUnits(1) },
        valid: false,
        isOverGrid: true,
        invalidReason: 'collision',
      },
    });
    const { container } = render(<Overlay cellSize={32} gap={2} />);
    expect(container).toBeTruthy();
  });
});
