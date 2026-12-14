import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

export type AuthMode = 'signin' | 'register';

/**
 * Single source of truth for auth entry mode (`signin` | `register`),
 * synchronized with `?tab=` search params so deep links and browser Back/Forward
 * switch modes without remounting the persistent AuthStage.
 */
export function useAuthMode(initialMode?: AuthMode) {
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');

  const mode: AuthMode =
    tabParam === 'register'
      ? 'register'
      : tabParam === 'signin'
        ? 'signin'
        : initialMode ?? 'signin';

  const setMode = useCallback(
    (nextMode: AuthMode) => {
      if (nextMode === mode) return;
      setSearchParams({ tab: nextMode });
    },
    [mode, setSearchParams]
  );

  return {
    mode,
    setMode,
    isRegister: mode === 'register',
  };
}
