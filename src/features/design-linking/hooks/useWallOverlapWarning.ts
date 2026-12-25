import { useEffect } from 'react';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { useLayoutStore, useToastStore } from '@/core/store';
import { pulseBins } from '@/core/store/binPulse';
import type { WallTaperSides } from '@/core/types';
import { useLocale, useTranslation } from '@/i18n';
import { useLatestRef } from '@/shared/hooks';
import { nameBins } from '@/shared/utils/wallOverlap';
import { useCustomBins } from '@/features/bin-designer';
import { wallBreaks } from '../domain';
import { useLinkingStore } from '../store';

const sameSides = (a: WallTaperSides | undefined, b: WallTaperSides | undefined): boolean =>
  a?.left === b?.left && a?.right === b?.right && a?.front === b?.front && a?.back === b?.back;

/**
 * Says which bins a design runs into once its overhang changes. The design is
 * the user's to change, and one design can stand in many places, so nothing is
 * refused or moved: the toast names the bins, and the grid marks them.
 *
 * The overhangs seen last are kept in the store, because the layout unmounts
 * while the designer is open and has to compare on the way back.
 */
export function useWallOverlapWarning(): void {
  const t = useTranslation();
  const { locale } = useLocale();
  const registry = useCustomBins();
  const tRef = useLatestRef(t);
  const localeRef = useLatestRef(locale);

  useEffect(() => {
    const { seenOverhangs, setSeenOverhangs } = useLinkingStore.getState();
    setSeenOverhangs(new Map(registry.map((ref) => [ref.id, ref.overhangMm])));
    const { layout, activeLayoutId } = useLayoutStore.getState();
    if (activeLayoutId === SHARED_PREVIEW_ID) return;

    for (const { id, name, overhangMm } of registry) {
      if (!seenOverhangs?.has(id)) continue;
      const before = seenOverhangs.get(id);
      if (sameSides(before, overhangMm)) continue;
      const hit = wallBreaks(layout, id, before);
      if (hit.length === 0) continue;
      pulseBins(hit.map((bin) => bin.id));
      useToastStore.getState().addToast({
        message: tRef.current('designLinking.toast.wallsOverlap', {
          name,
          bins: nameBins(hit, localeRef.current),
        }),
        type: 'info',
        duration: 6000,
      });
    }
  }, [registry, tRef, localeRef]);
}
