import { useEffect, useState } from 'react';
import { useAccountPreferences } from '../account/PreferencesContext';

export function useReducedMotion() {
  const { preferences } = useAccountPreferences();
  const [reduced, setReduced] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  return reduced || preferences.reducedMotion;
}
