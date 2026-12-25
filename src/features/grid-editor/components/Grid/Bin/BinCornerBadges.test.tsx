import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BinCornerBadges } from './BinCornerBadges';

const defaults = {
  small: false,
  locked: false,
  wallsOverlap: false,
  slantSide: null,
  slantAttention: false,
} as const;

describe('BinCornerBadges', () => {
  it('renders nothing for an unlocked upright bin', () => {
    const { container } = render(<BinCornerBadges {...defaults} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the lock and the lean side by side', () => {
    render(<BinCornerBadges {...defaults} small={true} locked={true} slantSide="back" />);
    expect(screen.getByLabelText('Size locked')).toBeInTheDocument();
    expect(screen.getByLabelText('Slant (Back)')).toBeInTheDocument();
  });

  it('warns that the walls overlap another bin', () => {
    render(<BinCornerBadges {...defaults} wallsOverlap={true} />);
    expect(screen.getByLabelText('Walls overlap another bin')).toBeInTheDocument();
  });
});
