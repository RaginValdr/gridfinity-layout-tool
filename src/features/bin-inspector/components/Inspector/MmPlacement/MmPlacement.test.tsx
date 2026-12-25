import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { STAGING_ID } from '@/core/constants';
import { commandBus, createCqrsMutations } from '@/core/cqrs';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore } from '@/core/store/layout';
import { binId, designId, gridUnits, heightUnits, layerId, mm } from '@/core/types';
import type { Bin, Layout } from '@/core/types';
import { registerLinkedSlantResolver } from '@/shared/utils/linkedDesignFacts';
import { MmPlacement } from './MmPlacement';

const updateBin = vi.fn();
vi.mock('@/shared/contexts/MutationsContext', () => ({
  useMutations: () => ({ updateBin }),
}));

const LAYER = layerId('layer1');
const NONE = { left: 0, right: 0, front: 0, back: 0 };

const small = (id: string, x: number, overrides: Partial<Bin> = {}): Bin =>
  createTestBin({ id: binId(id), layerId: LAYER, x: gridUnits(x), ...overrides });

const stored = (index = 0): Bin => useLayoutStore.getState().layout.bins[index];

function Inspected({ index = 0, disabled }: { index?: number; disabled?: boolean }): ReactElement {
  const layout = useLayoutStore((s) => s.layout);
  return <MmPlacement bin={layout.bins[index]} layout={layout} disabled={disabled} />;
}

function show(bins: Bin[], overrides: Partial<Layout> = {}): void {
  const layout = createTestLayout({
    drawer: { width: gridUnits(6), depth: gridUnits(6), height: heightUnits(12) },
    layers: [{ id: LAYER, name: 'Layer 1', height: heightUnits(3) }],
    bins,
    ...overrides,
  });
  useLayoutStore.setState({ layout });
}

const field = (name: string): HTMLElement =>
  screen.getByRole('spinbutton', { name: `${name} in mm` });
const type = (name: string, value: string): void => {
  fireEvent.change(field(name), { target: { value } });
  fireEvent.blur(field(name));
};
const press = (name: string): boolean => fireEvent.click(screen.getByRole('button', { name }));

describe('MmPlacement', () => {
  const initial = useLayoutStore.getState().layout;

  beforeEach(() => {
    updateBin.mockReset();
    updateBin.mockImplementation(createCqrsMutations(commandBus).updateBin);
    useHistoryStore.getState().clear();
  });

  afterEach(() => {
    cleanup();
    registerLinkedSlantResolver(null);
    useLayoutStore.setState({ layout: initial });
  });

  it('fills three tiles with a bin of 52.5 mm and one of 73.5 mm', () => {
    show([small('a', 0), small('b', 4)]);
    const first = render(<Inspected />);
    type('Width', '52.5');
    expect(field('Width')).toHaveValue(52.5);
    first.unmount();

    render(<Inspected index={1} />);
    type('Width', '73.5');
    type('From left', '52.5');

    expect(stored()).toMatchObject({ x: 0, width: 1, overhang: { ...NONE, right: 10.5 } });
    expect(stored(1)).toMatchObject({ x: 1.5, width: 1.5, overhang: { ...NONE, left: 10.5 } });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('is one step to undo', () => {
    show([small('a', 0)]);
    render(<Inspected />);
    type('Width', '94.5');
    expect(stored()).toMatchObject({ width: 2, overhang: { right: 10.5 } });
    useHistoryStore.getState().undo();
    expect(stored()).toMatchObject({ width: 1 });
    expect(stored().overhang).toBeUndefined();
  });

  it('keeps the size when the bin moves, and an undo takes back both', () => {
    show([small('a', 0)]);
    render(<Inspected />);
    type('Width', '52.5');
    act(() => void updateBin(stored().id, { x: gridUnits(5) }));
    expect(stored()).toMatchObject({ x: 5, overhang: { ...NONE, left: 10.5 } });
    expect(field('Width')).toHaveValue(52.5);
    expect(field('From left')).toHaveValue(199.5);

    act(() => void useHistoryStore.getState().undo());
    expect(stored()).toMatchObject({ x: 0, overhang: { ...NONE, right: 10.5 } });
  });

  it('refuses a place that does not hold the bin, and names the closest that does', () => {
    show([small('a', 0)]);
    render(<Inspected />);
    type('From left', '1');
    expect(updateBin).not.toHaveBeenCalled();
    expect(field('From left')).toHaveValue(0);
    expect(screen.getByRole('status')).toHaveTextContent(
      "The baseplate can't hold it there. Closest that works: From left 0 mm."
    );
  });

  it('refuses a size that runs into a neighbor', () => {
    show([small('a', 0), small('b', 1)]);
    render(<Inspected />);
    type('Width', '52.5');
    expect(updateBin).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent(
      'No room for that here. Closest that works: Width 42 mm.'
    );
  });

  it('steps to the next value that works', () => {
    show([small('a', 0)]);
    render(<Inspected />);
    press('Increase From left in mm');
    const start = Number(field('From left').getAttribute('value'));
    expect(start).toBeGreaterThan(0.5);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    press('Decrease From left in mm');
    expect(field('From left')).toHaveValue(0);
  });

  it('leaves the size of a linked design alone', () => {
    registerLinkedSlantResolver(() => ({
      width: 1,
      depth: 1,
      feet: { halfSockets: false, latticeX: 'grid', latticeY: 'grid' },
    }));
    show([small('a', 0, { linkedDesignId: designId('d1') })]);
    render(<Inspected />);
    type('Width', '63');
    expect(stored()).toMatchObject({ width: 1, overhang: { right: 21 } });
    type('Width', '41');
    expect(screen.getByRole('status')).toHaveTextContent(
      "Its design can't take that size there. Closest that works: Width 42 mm."
    );
  });

  it('is off while the size is locked', () => {
    show([small('a', 0)]);
    render(<Inspected disabled />);
    expect(field('Width')).toBeDisabled();
    expect(field('From front')).toBeDisabled();
  });

  it.each<[string, Partial<Bin>]>([
    ['in the stash', { layerId: STAGING_ID }],
    ['of a pair', { pairId: 'p1' }],
    ['that extends into the margin', { extendToMargin: true }],
    [
      'with a custom shape',
      {
        width: gridUnits(2),
        cellMask: { cols: 4, rows: 2, cells: [1, 1, 1, 1, 1, 1, 0, 0] },
      },
    ],
  ])('shows nothing for a bin %s', (_, overrides) => {
    show([small('a', 0, overrides)], {
      baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, paddingLeft: mm(10) },
    });
    const { container } = render(<Inspected />);
    expect(container).toBeEmptyDOMElement();
  });
});
