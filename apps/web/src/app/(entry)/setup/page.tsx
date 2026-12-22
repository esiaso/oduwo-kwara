'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ActionForm, ErrorNotice, Loading, Notice, TextField } from '@/components/ui';
import { api } from '@/lib/api';
import { t } from '@/lib/text';
import { useAction } from '@/lib/use-api';

export default function SetupPage() {
  const [token, setToken] = useState('');
  const [name, setName] = useState<string | null>(null);
  const [badLink, setBadLink] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [done, setDone] = useState(false);
  const { busy, error, setError, run } = useAction();

  useEffect(() => {
    const value = window.location.hash.slice(1);
    setToken(value);
    api<{ displayName: string }>('/auth/setup/check', 'POST', { token: value }).then(
      (result) => setName(result.displayName),
      (reason: Error) => setBadLink(reason.message),
    );
  }, []);

  const save = () => {
    if (password !== again) return setError(t('The two passwords are not the same.'));
    return run(async () => {
      await api('/auth/setup', 'POST', { token, password });
      window.history.replaceState(null, '', '/setup');
      setDone(true);
    });
  };

  if (badLink) return <ErrorNotice error={badLink} />;
  if (done) {
    return (
      <div className="space-y-4">
        <Notice tone="good">{t('Your password is saved.')}</Notice>
        <Link href="/login" className="btn btn-main w-full">
          {t('Sign in')}
        </Link>
      </div>
    );
  }
  if (name === null) return <Loading />;
  return (
    <>
      <h1 className="mb-1 text-2xl font-bold">{t('Welcome, {name}', { name })}</h1>
      <p className="mb-5 text-soft">{t('Choose a password to finish setting up your account.')}</p>
      <ActionForm onSubmit={save} busy={busy} error={error} submit={t('Save password')}>
        <TextField
          label={t('New password')}
          hint={t('At least 10 characters. Three or four unrelated words work well.')}
          type="password"
          minLength={10}
          value={password}
          onChange={setPassword}
          autoComplete="new-password"
        />
        <TextField
          label={t('Type it again')}
          type="password"
          value={again}
          onChange={setAgain}
          autoComplete="new-password"
        />
      </ActionForm>
    </>
  );
}
