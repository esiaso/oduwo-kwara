'use client';

import type { Me } from '@family/shared';
import { useState } from 'react';
import { ActionForm, TextField } from '@/components/ui';
import { api } from '@/lib/api';
import { t } from '@/lib/text';
import { useAction } from '@/lib/use-api';

export default function LoginPage() {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, run } = useAction();

  const signIn = () =>
    run(async () => {
      await api('/auth/login', 'POST', { identifier, password });
      const me = await api<Me>('/auth/me');
      window.location.assign(me.stage === 'FULL' ? '/' : '/two-factor');
    });

  return (
    <>
      <h1 className="mb-1 text-2xl font-bold">{t('Sign in')}</h1>
      <p className="mb-5 text-soft">{t('Private family records. For invited people only.')}</p>
      <ActionForm onSubmit={signIn} busy={busy} error={error} submit={t('Sign in')}>
        <TextField
          label={t('Phone number or email')}
          value={identifier}
          onChange={setIdentifier}
          autoComplete="username"
          autoCapitalize="none"
        />
        <TextField
          label={t('Password')}
          type="password"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
        />
      </ActionForm>
      <p className="mt-5 text-sm text-soft">
        {t('Forgotten your password? Ask a family administrator for a new link.')}
      </p>
    </>
  );
}
