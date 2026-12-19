import { useCallback } from 'react';
import { displayDate } from '../writing/entry';
import { useAccountPreferences } from './PreferencesContext';
export function useDisplayDate() {
  const { preferences } = useAccountPreferences();
  return useCallback((value: string) => displayDate(value, preferences.dateFormat, preferences.language),
    [preferences.dateFormat, preferences.language]);
}
