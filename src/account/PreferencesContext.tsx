import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useAuth } from '../hooks/useAuth';
import { accountService } from './service';
import { defaultAccountPreferences, type AccountPreferences } from './types';

const Context = createContext<{ preferences: AccountPreferences; save: (p: AccountPreferences) => Promise<void> }>({
  preferences: defaultAccountPreferences, save: async () => { throw new Error('Account settings unavailable.'); },
});
export const useAccountPreferences = () => useContext(Context);
export function PreferencesProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [state, setState] = useState<{ id: string; preferences: AccountPreferences } | null>(null);
  useEffect(() => {
    // A deleting account can only access the deletion and sign-out routes.
    // Avoid treating the expected settings rejection as an expired session.
    if (!user?.id || user.accountState === 'deleting') { setState(null); return; }
    const controller = new AbortController(), id = user.id;
    accountService.get(controller.signal, id).then(({ preferences }) => {
      if (!controller.signal.aborted) setState({ id, preferences });
    }).catch(() => {});
    return () => controller.abort();
  }, [user?.id, user?.accountState]);
  const save = useCallback(async (p: AccountPreferences) => {
    if (!user?.id) throw new Error('Sign in to save preferences.');
    const result = await accountService.preferences(user.id, p);
    setState({ id: user.id, preferences: result.preferences });
  }, [user?.id]);
  const preferences = state && state.id === user?.id ? state.preferences : defaultAccountPreferences;
  const value = useMemo(() => ({ preferences, save }), [preferences, save]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
