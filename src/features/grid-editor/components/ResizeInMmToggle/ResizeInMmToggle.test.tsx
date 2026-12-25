import { afterEach, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { DEFAULT_SETTINGS, useSettingsStore } from '@/core/store/settings';
import { ResizeInMmToggle } from './ResizeInMmToggle';

afterEach(() => useSettingsStore.setState({ settings: DEFAULT_SETTINGS }));

it('starts off, and turns the setting on and off', () => {
  useSettingsStore.setState({ settings: DEFAULT_SETTINGS });
  render(<ResizeInMmToggle />);
  const toggle = screen.getByRole('switch', { name: 'Resize in mm' });
  expect(toggle).not.toBeChecked();

  fireEvent.click(toggle);
  expect(useSettingsStore.getState().settings.resizeInMm).toBe(true);
  expect(toggle).toBeChecked();

  fireEvent.click(toggle);
  expect(useSettingsStore.getState().settings.resizeInMm).toBe(false);
});
