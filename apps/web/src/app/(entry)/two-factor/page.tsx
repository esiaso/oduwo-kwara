'use client';

import type { Me } from '@family/shared';
import { useEffect, useRef, useState } from 'react';
import { ActionForm, ErrorNotice, Loading, TextField } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { t } from '@/lib/text';
import { useAction } from '@/lib/use-api';

export default function TwoFactorPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [setup, setSetup] = useState<{ secret: string; qrCode: string } | null>(null);
  const [failure, setFailure] = useState<Error | null>(null);
  const [code, setCode] = useState('');
  const { busy, error, run } = useAction();
  const started = useRef(false);

  useEffect(() => {
    // Asking twice would replace the QR code with a new one.
    if (started.current) return;
    started.current = true;
    (async () => {
      const user = await api<Me>('/auth/me');
      if (!user.twoFactorEnabled) setSetup(await api('/auth/two-factor/begin', 'POST'));
      else if (user.stage === 'FULL') return window.location.assign('/');
      setMe(user);
    })().catch((reason: unknown) => {
      if (reason instanceof ApiError && reason.status === 401) window.location.assign('/login');
      else setFailure(reason as Error);
    });
  }, []);

  if (failure) return <ErrorNotice error={failure} />;
  if (!me) return <Loading />;

  const confirm = () =>
    run(async () => {
      await api('/auth/two-factor/code', 'POST', { code: code.replace(/\s/g, '') });
      window.location.assign('/');
    });

  return (
    <>
      <h1 className="mb-3 text-2xl font-bold">{setup ? t('Protect your account') : t('Enter your code')}</h1>
      {setup ? (
        <div className="mb-5 space-y-3">
          <p>
            {t(
              'Your role can change important records, so signing in also needs a code from your phone. Install an authenticator app, such as Google Authenticator, then scan this picture with it.',
            )}
          </p>
          <img src={setup.qrCode} alt={t('QR code for your authenticator app')} className="mx-auto" width={220} height={220} />
          <p className="text-sm text-soft">
            {t('Using this phone? Choose "Enter a setup key" in the app and type:')}{' '}
            <code className="font-semibold break-all text-ink select-all">{setup.secret}</code>
          </p>
        </div>
      ) : (
        <p className="mb-5 text-soft">{t('Open your authenticator app and type the 6 numbers it shows.')}</p>
      )}
      <ActionForm onSubmit={confirm} busy={busy} error={error} submit={t('Continue')}>
        <TextField
          label={t('6-digit code')}
          value={code}
          onChange={setCode}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={7}
        />
      </ActionForm>
      {!setup && (
        <p className="mt-5 text-sm text-soft">{t('Lost your phone? Another administrator can reset this for you.')}</p>
      )}
    </>
  );
}
