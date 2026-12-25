/**
 * How far a placed bin reaches past its cells, in mm per side.
 *
 * Leads with the outer size in mm because that is the number the user was
 * chasing — a bin exists at 98mm because 84mm won't take a sleeved card.
 *
 * Each side is editable: placement checks the real walls, so a value that runs
 * into a neighbor is refused and the field goes back. The sides of a design
 * show until the first edit, which gives this one bin an overhang of its own.
 * Reset is the escape hatch, and it exists so clearing doesn't depend on undo
 * still being in range.
 *
 * Renders nothing for a bin whose extension comes from the drawer margin — that
 * is derived live from baseplate padding and owned by `ExtendToMarginToggle`.
 */

import { Button, Stepper } from '@/design-system';
import { useTranslation } from '@/i18n';
import { SubHeader } from '@/shared/components/PanelText';
import { DESIGNER_CONSTRAINTS } from '@/shared/constants/bin';
import { effectiveGridUnitMmY } from '@/core/types';
import type { Bin, Layout } from '@/core/types';
import { formatMm } from '@/shared/utils/format';
import { SIDES, useExpandedFootprint } from './useExpandedFootprint';

interface ExpandedFootprintProps {
  bin: Bin;
  layout: Layout;
  variant?: 'desktop' | 'mobile';
}

/** Signed mm for a per-side value, so `+0` reads as "not extended here". */
function formatSide(value: number): string {
  return `+${formatMm(value)}`;
}

export function ExpandedFootprint({ bin, layout, variant = 'desktop' }: ExpandedFootprintProps) {
  const t = useTranslation();
  const { state, handlers } = useExpandedFootprint(bin, layout);
  if (state.hidden) return null;

  const { sides, source } = state;
  const { left, right, front, back } = sides;
  const outerW = bin.width * layout.gridUnitMm + left + right;
  const outerD = bin.depth * effectiveGridUnitMmY(layout) + front + back;

  return (
    <div className="rounded-md border border-stroke-subtle p-2">
      <div className="flex items-start justify-between gap-2">
        <div>
          <SubHeader as="p">{t('inspector.expandedFootprint')}</SubHeader>
          {source !== 'none' && (
            <p className="text-sm text-content">
              {formatMm(outerW)} × {formatMm(outerD)} mm
            </p>
          )}
        </div>
        {source === 'placement' && (
          <Button type="button" variant="ghost" size="sm" onClick={handlers.reset}>
            {t('common.reset')}
          </Button>
        )}
      </div>
      {state.editable ? (
        <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1.5">
          {SIDES.map((side) => {
            const label = t(`binDesigner.overhang.side.${side}`);
            return (
              <div key={side}>
                <span className="block text-micro text-content-tertiary">{label} (mm)</span>
                <Stepper
                  value={sides[side]}
                  onChange={(mm) => handlers.setSide(side, mm)}
                  onStep={(delta) => handlers.stepSide(side, delta)}
                  min={DESIGNER_CONSTRAINTS.MIN_OVERHANG}
                  max={DESIGNER_CONSTRAINTS.MAX_OVERHANG}
                  step={DESIGNER_CONSTRAINTS.OVERHANG_STEP}
                  inputDecimals={2}
                  syncKey={state.refusals}
                  size={variant === 'mobile' ? 'lg' : 'sm'}
                  fullWidth
                  aria-label={t('inspector.expandedFootprint.sideAria', { side: label })}
                />
              </div>
            );
          })}
        </div>
      ) : (
        <p className="mt-1 text-micro leading-snug text-content-tertiary">
          {t('inspector.expandedFootprint.sides', {
            left: formatSide(left),
            right: formatSide(right),
            front: formatSide(front),
            back: formatSide(back),
          })}
        </p>
      )}
      {state.refused && (
        <p role="status" className="mt-1.5 text-micro leading-snug text-warning">
          {t('inspector.slant.noRoom')}
        </p>
      )}
      {source === 'design' && (
        <p className="mt-1.5 text-micro leading-snug text-content-tertiary">
          {t('inspector.expandedFootprint.fromDesign')}
        </p>
      )}
    </div>
  );
}
