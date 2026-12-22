'use client';

import type { Me, Role } from '@family/shared';
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { ErrorNotice, Loading } from './ui';

const MeContext = createContext<Me | null>(null);

/** Loads the signed-in user, or sends the visitor to sign in. */
export function MeProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    api<Me>('/auth/me').then(
      (user) => (user.stage === 'FULL' ? setMe(user) : window.location.replace('/two-factor')),
      (reason: unknown) => {
        if (reason instanceof ApiError && reason.status === 401) window.location.replace('/login');
        else setError(reason as Error);
      },
    );
  }, []);

  if (error) return <ErrorNotice error={error} />;
  return me ? <MeContext value={me}>{children}</MeContext> : <Loading />;
}

export function useMe() {
  const me = useContext(MeContext);
  if (!me) throw new Error('useMe needs MeProvider');
  const has = (...roles: Role[]) => roles.some((role) => me.roles.includes(role));
  return { me, has, isClerk: has('ADMIN', 'CLERK') };
}
