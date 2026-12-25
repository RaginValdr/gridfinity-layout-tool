import { useSettingsStore } from '@/core/store';
import { useTranslation } from '@/i18n';
import { FeatureToggle } from '@/shared/components/FeatureToggle';

interface ResizeInMmToggleProps {
  variant?: 'desktop' | 'mobile';
}

export function ResizeInMmToggle({ variant }: ResizeInMmToggleProps) {
  const t = useTranslation();
  const resizeInMm = useSettingsStore((state) => state.settings.resizeInMm);
  const updateSetting = useSettingsStore((state) => state.updateSetting);

  return (
    <FeatureToggle
      label={t('sidebar.resizeInMm')}
      checked={resizeInMm}
      onChange={() => updateSetting('resizeInMm', !resizeInMm)}
      info={t('sidebar.resizeInMm.hint')}
      variant={variant}
    />
  );
}
