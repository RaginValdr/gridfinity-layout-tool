import type { Bin, Layout } from '@/core/types';
import { useLocale, useTranslation } from '@/i18n';
import { useLinkedRiseKey } from '@/shared/hooks/useLinkedRiseKey';
import { getWallOverlaps, nameBins } from '@/shared/utils/wallOverlap';

interface WallOverlapNoteProps {
  bin: Bin;
  layout: Layout;
}

/** Names the bins that this one's walls would print through; empty for a bin with room. */
export function WallOverlapNote({ bin, layout }: WallOverlapNoteProps) {
  const t = useTranslation();
  const { locale } = useLocale();
  const others = getWallOverlaps(layout, useLinkedRiseKey()).get(bin.id);
  if (!others) return null;
  return (
    <div className="text-warning">
      {t('inspector.wallsOverlap', { bins: nameBins(others, locale) })}
    </div>
  );
}
