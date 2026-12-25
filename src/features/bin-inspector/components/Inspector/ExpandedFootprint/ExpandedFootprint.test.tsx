import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ExpandedFootprint } from './ExpandedFootprint';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { STAGING_ID } from '@/core/constants';
import { commandBus, createCqrsMutations } from '@/core/cqrs';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { ok } from '@/core/result';
import { useLayoutStore } from '@/core/store/layout';
import { binId, designId, gridUnits, mm } from '@/core/types';
import type { Bin, Layout, OverhangConfig } from '@/core/types';
import type { CustomBinRef } from '@/features/bin-designer';
import * as UseCustomBins from '@/features/bin-designer/hooks/useCustomBins';
import { registerLinkedSlantResolver } from '@/shared/utils/linkedDesignFacts';

const updateBin = vi.fn();
vi.mock('@/shared/contexts/MutationsContext', () => ({
  useMutations: () => ({ updateBin }),
}));

function layout(overrides: Partial<Layout> = {}): Layout {
  return createTestLayout({ gridUnitMm: mm(42), ...overrides });
}

function bin(overhang?: OverhangConfig): Bin {
  return createTestBin({
    x: gridUnits(0),
    y: gridUnits(0),
    width: gridUnits(2),
    depth: gridUnits(12),
    overhang,
  });
}

describe('ExpandedFootprint', () => {
  beforeEach(() => {
    updateBin.mockReset();
    updateBin.mockReturnValue(ok(undefined));
  });

  const DESIGN = designId('d1');
  /** A 1u bin, alone or linked to a design, in a store that commands reach. */
  const small = (id: string, x: number, overrides: Partial<Bin> = {}): Bin =>
    createTestBin({
      id: binId(id),
      x: gridUnits(x),
      y: gridUnits(0),
      width: gridUnits(1),
      depth: gridUnits(1),
      ...overrides,
    });
  const designHas = (ref: Partial<CustomBinRef>): void => {
    const design = { id: DESIGN, name: 'Tray', width: 1, depth: 1, height: 3, updatedAt: '' };
    vi.spyOn(UseCustomBins, 'useCustomBins').mockReturnValue([{ ...design, ...ref }]);
    registerLinkedSlantResolver(() => ({ width: 1, depth: 1, ...ref }));
  };
  const right = (value: number): OverhangConfig => ({
    enabled: true,
    left: 0,
    right: value,
    front: 0,
    back: 0,
  });
  const field = (side: string): HTMLElement =>
    screen.getByRole('spinbutton', { name: `${side}, overhang in mm` });
  const type = (side: string, value: string): void => {
    fireEvent.change(field(side), { target: { value } });
    fireEvent.blur(field(side));
  };

  afterEach(() => {
    vi.restoreAllMocks();
    registerLinkedSlantResolver(null);
  });

  it('offers four empty sides for a bin that stays on its cells', () => {
    render(<ExpandedFootprint bin={small('a', 0)} layout={layout()} />);
    for (const side of ['Left', 'Right', 'Front', 'Back']) expect(field(side)).toHaveValue(0);
    expect(screen.queryByText(/×/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reset' })).not.toBeInTheDocument();
  });

  it('writes a typed side to half a millimeter and keeps the finer value of the others', () => {
    const b = small('a', 0, { overhang: { ...right(0), left: 14.333, feet: true } });
    render(<ExpandedFootprint bin={b} layout={layout()} />);
    expect(field('Left')).toHaveValue(14.33);

    type('Right', '10.6');

    expect(updateBin).toHaveBeenCalledTimes(1);
    expect(updateBin).toHaveBeenCalledWith(b.id, {
      overhang: {
        enabled: true,
        left: 14.333,
        right: 10.5,
        front: 0,
        back: 0,
        feet: true,
        sizedInMm: true,
      },
    });
  });

  it.each([
    ['Increase', 14.5],
    ['Decrease', 14],
  ])('%s takes a finer value to the next half millimeter', (action, value) => {
    const b = small('a', 0, { overhang: right(14.333) });
    render(<ExpandedFootprint bin={b} layout={layout()} />);
    fireEvent.click(screen.getByRole('button', { name: `${action} Right, overhang in mm` }));
    expect(updateBin).toHaveBeenCalledWith(b.id, {
      overhang: expect.objectContaining({ right: value }),
    });
  });

  it('stops at 42 mm', () => {
    const b = small('a', 0);
    render(<ExpandedFootprint bin={b} layout={layout()} />);
    type('Back', '60');
    expect(updateBin).toHaveBeenCalledWith(b.id, {
      overhang: expect.objectContaining({ back: 42 }),
    });
  });

  it('clears the overhang with its last side', () => {
    const b = small('a', 0, { overhang: right(10.5) });
    render(<ExpandedFootprint bin={b} layout={layout()} />);
    type('Right', '0');
    expect(updateBin).toHaveBeenCalledWith(b.id, { overhang: null });
  });

  it('still marks a bin that was sized by hand once its last side is 0', () => {
    const b = small('a', 1.5, { overhang: { ...right(10.5), sizedInMm: true } });
    render(<ExpandedFootprint bin={b} layout={layout()} />);
    type('Right', '0');
    expect(updateBin).toHaveBeenCalledWith(b.id, {
      overhang: { ...right(0), sizedInMm: true },
    });
  });

  it("starts from the design's overhang, as it stands turned in the drawer", () => {
    designHas({ width: 2, overhangMm: { left: 0, right: 10.5, front: 0, back: 0 } });
    // The 2 x 1 design stands in a 1 x 2 place, so its right side faces the back.
    const b = small('a', 0, { depth: gridUnits(2), linkedDesignId: DESIGN });
    render(<ExpandedFootprint bin={b} layout={layout()} />);
    expect(field('Back')).toHaveValue(10.5);
    expect(screen.getByText('42 × 94.5 mm')).toBeInTheDocument();
    expect(screen.getByText(/^From its design/)).toBeInTheDocument();

    type('Right', '5');

    expect(updateBin).toHaveBeenCalledWith(b.id, {
      overhang: {
        enabled: true,
        left: 0,
        right: 5,
        front: 0,
        back: 10.5,
        feet: false,
        sizedInMm: true,
      },
    });
  });

  it('refuses a side that runs into a neighbor, says so, and puts the field back', () => {
    const { updateBin: run } = createCqrsMutations(commandBus);
    updateBin.mockImplementation(run);
    const a = small('a', 0);
    const store = layout({ bins: [a, small('b', 2, { overhang: { ...right(0), left: 31.5 } })] });
    useLayoutStore.setState({ layout: store });
    useHistoryStore.getState().clear();
    const placed = (): Bin => useLayoutStore.getState().layout.bins[0];
    const view = render(<ExpandedFootprint bin={a} layout={store} />);
    const refresh = (): void =>
      view.rerender(<ExpandedFootprint bin={placed()} layout={useLayoutStore.getState().layout} />);

    type('Right', '11');
    refresh();
    expect(placed().overhang).toBeUndefined();
    expect(screen.getByRole('status')).toHaveTextContent('No room for that here.');
    expect(field('Right')).toHaveValue(0);

    type('Right', '10.5');
    refresh();
    expect(placed().overhang?.right).toBe(10.5);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByText('52.5 × 42 mm')).toBeInTheDocument();

    useHistoryStore.getState().undo();
    expect(placed().overhang).toBeUndefined();
  });

  it('only reads out the sides of a custom shape', () => {
    const shaped = createTestBin({
      ...bin(right(14)),
      depth: gridUnits(2),
      cellMask: { cols: 4, rows: 4, cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] },
    });
    render(<ExpandedFootprint bin={shaped} layout={layout()} />);
    expect(screen.getByText('+0 left · +14 right · +0 front · +0 back')).toBeInTheDocument();
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument();
  });

  it('renders nothing for a design that prints as stored', () => {
    designHas({ kind: 'importedMesh' });
    const { container } = render(
      <ExpandedFootprint bin={small('a', 0, { linkedDesignId: DESIGN })} layout={layout()} />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing in the stash or while the bin fills the drawer margin', () => {
    const stashed = render(
      <ExpandedFootprint bin={small('a', 0, { layerId: STAGING_ID })} layout={layout()} />
    );
    expect(stashed.container).toBeEmptyDOMElement();

    const padded = layout({
      baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, paddingLeft: mm(10) },
    });
    const inMargin = render(
      <ExpandedFootprint bin={small('a', 0, { extendToMargin: true })} layout={padded} />
    );
    expect(inMargin.container).toBeEmptyDOMElement();
  });

  // The number the whole feature exists for: a 2u bin reading as 98mm wide.
  it('leads with the true outer size in mm', () => {
    render(
      <ExpandedFootprint
        bin={bin({ enabled: true, left: 0, right: 14, front: 0, back: 0 })}
        layout={layout()}
      />
    );
    expect(screen.getByText('98 × 504 mm')).toBeInTheDocument();
  });

  it('uses the Y grid pitch for depth on a non-square grid', () => {
    render(
      <ExpandedFootprint
        bin={bin({ enabled: true, left: 0, right: 14, front: 0, back: 0 })}
        layout={layout({ gridUnitMmY: mm(21) })}
      />
    );
    expect(screen.getByText('98 × 252 mm')).toBeInTheDocument();
  });

  it('clears the overhang via Reset rather than relying on undo', () => {
    const b = bin({ enabled: true, left: 0, right: 14, front: 0, back: 0 });
    render(<ExpandedFootprint bin={b} layout={layout()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(updateBin).toHaveBeenCalledWith(b.id, { overhang: null });
  });
});
