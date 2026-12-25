import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { WallOverlapNote } from './WallOverlapNote';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { binId, gridUnits } from '@/core/types';
import type { Bin } from '@/core/types';

const at = (id: string, x: number, overrides: Partial<Bin> = {}): Bin =>
  createTestBin({
    id: binId(id),
    x: gridUnits(x),
    y: gridUnits(0),
    width: gridUnits(1),
    depth: gridUnits(1),
    ...overrides,
  });

describe('WallOverlapNote', () => {
  const wide = at('wide', 0, {
    overhang: { enabled: true, left: 0, right: 10.5, front: 0, back: 0 },
  });

  it('names the bin that the walls run into', () => {
    const layout = createTestLayout({ bins: [wide, at('screws', 1, { label: 'Screws' })] });
    render(<WallOverlapNote bin={wide} layout={layout} />);
    expect(screen.getByText('Its walls overlap another bin: Screws')).toBeInTheDocument();
  });

  it('renders nothing for a bin with room', () => {
    const layout = createTestLayout({ bins: [wide, at('screws', 2)] });
    const { container } = render(<WallOverlapNote bin={wide} layout={layout} />);
    expect(container).toBeEmptyDOMElement();
  });
});
