import { useCallback } from 'react';
import { useAuth } from '../hooks/useAuth';
import { accountMutation } from './service';
export function useAccountMutation() {
  const { user } = useAuth();
  return useCallback(<T,>(path: string, body?: object, method = 'POST') => {
    if (!user) return Promise.reject(new Error('Sign in to continue.'));
    return accountMutation<T>(path, body, method, user.id);
  }, [user?.id]);
}
