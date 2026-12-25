/**
 * The size and place of a bin in mm, for a bin that the half units do not fit.
 *
 * A size is the space allotted to the bin, as in grid units, and a start is
 * measured from the front-left corner of the grid. What the cells cannot take up
 * becomes overhang. A value that nothing holds the bin at is refused, the field
 * goes back, and the closest value that works is named.
 *
 * Only this bin changes: a linked design keeps its size, unlike with the fields
 * in grid units.
 */

import { Stepper } from '@/design-system';
import { useTranslation } from '@/i18n';
import type { Bin, Layout } from '@/core/types';
import { SubHeader } from '@/shared/components/PanelText';
import { DESIGNER_CONSTRAINTS } from '@/shared/constants/bin';
import { formatMm } from '@/shared/utils/format';
import type { MmField } from '@/shared/utils/mmPlacement';
import { MM_FIELDS, useMmPlacement } from './useMmPlacement';

interface MmPlacementProps {
  bin: Bin;
  layout: Layout;
  disabled?: boolean;
  variant?: 'desktop' | 'mobile';
}

export function MmPlacement({
  bin,
  layout,
  disabled = false,
  variant = 'desktop',
}: MmPlacementProps) {
  const t = useTranslation();
  const { state, handlers } = useMmPlacement(bin, layout);
  if (state.hidden) return null;

  const { box, limits, refused } = state;
  const labels: Record<MmField, string> = {
    width: t('common.width'),
    depth: t('common.depth'),
    x: t('inspector.mmPlacement.x'),
    y: t('inspector.mmPlacement.y'),
  };

  return (
    <div className="rounded-md border border-stroke-subtle p-2">
      <SubHeader as="p">{t('inspector.mmPlacement')}</SubHeader>
      <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1.5">
        {MM_FIELDS.map((field) => (
          <div key={field}>
            <span className="block text-micro text-content-tertiary">{labels[field]} (mm)</span>
            <Stepper
              value={box[field]}
              onChange={(mm) => handlers.setField(field, mm)}
              onStep={(delta) => handlers.stepField(field, delta)}
              min={limits[field].min}
              max={limits[field].max}
              step={DESIGNER_CONSTRAINTS.OVERHANG_STEP}
              inputDecimals={2}
              syncKey={state.refusals}
              disabled={disabled}
              size={variant === 'mobile' ? 'lg' : 'sm'}
              fullWidth
              aria-label={t('inspector.mmPlacement.fieldAria', { field: labels[field] })}
            />
          </div>
        ))}
      </div>
      {refused && (
        <p role="status" className="mt-1.5 text-micro leading-snug text-warning">
          {refused.reason === 'room'
            ? t('inspector.slant.noRoom')
            : t(`inspector.mmPlacement.refused.${refused.reason}`)}
          {refused.nearest &&
            ` ${t('inspector.mmPlacement.nearest', {
              field: labels[refused.nearest.field],
              value: formatMm(refused.nearest.value),
            })}`}
        </p>
      )}
    </div>
  );
}
