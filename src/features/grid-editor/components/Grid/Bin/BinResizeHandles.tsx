import type { ComponentProps } from 'react';
import { useLayoutStore, useSettingsStore } from '@/core/store';
import { effectiveGridUnitMmY } from '@/core/types';
import type { Bin } from '@/core/types';
import { sidePixels } from '@/features/grid-editor/utils/sidePixels';
import { useLinkedDesignKinds } from '@/shared/hooks/useLinkedDesignKinds';
import { takesMmPlacement } from '@/shared/utils/mmPlacement';
import { placedSides } from '@/shared/utils/placedBody';
import { ResizeHandles } from '../ResizeHandles';

interface BinResizeHandlesProps extends Pick<
  ComponentProps<typeof ResizeHandles>,
  'variant' | 'onResizePointerDown'
> {
  bin: Bin;
  cellSize: number;
  cellSizeY: number;
  gap: number;
}

/**
 * The resize handles of a bin. They sit on its cells, as those are what a resize
 * in grid units changes. A resize in mm moves the walls, which can stand a whole
 * unit further out, so then the handles sit on those.
 */
export function BinResizeHandles({
  bin,
  cellSize,
  cellSizeY,
  gap,
  ...rest
}: BinResizeHandlesProps) {
  const resizeInMm = useSettingsStore((state) => state.settings.resizeInMm);
  const layout = useLayoutStore((state) => (resizeInMm ? state.layout : null));
  const kinds = useLinkedDesignKinds();
  const handles = <ResizeHandles binWidth={bin.width} binDepth={bin.depth} {...rest} />;

  const kind = bin.linkedDesignId === undefined ? undefined : kinds.get(bin.linkedDesignId);
  if (!layout || !takesMmPlacement(bin, layout, kind)) return handles;

  const { gridUnitMm } = layout;
  const gridUnitMmY = effectiveGridUnitMmY(layout);
  const past = sidePixels(placedSides(bin, layout, kind), {
    cellSize,
    cellSizeY,
    gap,
    gridUnitMm,
    gridUnitMmY,
  });
  return (
    <div
      className="pointer-events-none absolute *:pointer-events-auto"
      style={{ left: -past.left, right: -past.right, top: -past.back, bottom: -past.front }}
    >
      {handles}
    </div>
  );
}
