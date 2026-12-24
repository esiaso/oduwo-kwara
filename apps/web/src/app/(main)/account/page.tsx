'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useMe } from '@/components/me';
import { MessageChoicesForm } from '@/components/message-choices';
import { signOut } from '@/components/shell';
import { ActionForm, Badge, Card, Notice, PageTitle, TextField } from '@/components/ui';
import { api } from '@/lib/api';
import { roleLabels } from '@/lib/labels';
import { t } from '@/lib/text';
import { useAction } from '@/lib/use-api';

export default function AccountPage() {
  const { me } = useMe();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [saved, setSaved] = useState(false);
  const { busy, error, setError, run } = useAction();

  const save = () => {
    setSaved(false);
    if (next !== again) return setError(t('The two new passwords are not the same.'));
    return run(async () => {
      await api('/auth/password', 'POST', { currentPassword: current, newPassword: next });
      setCurrent('');
      setNext('');
      setAgain('');
      setSaved(true);
    });
  };

  return (
    <>
      <PageTitle title={t('My account')} />
      <div className="space-y-4">
        <Card title={me.displayName}>
          <p className="flex flex-wrap gap-1.5">
            {me.roles.map((role) => (
              <Badge key={role}>{roleLabels[role]}</Badge>
            ))}
          </p>
          <button type="button" className="btn btn-plain mt-4" onClick={signOut}>
            {t('Sign out')}
          </button>
        </Card>
        <Card title={t('Two-factor sign-in')}>
          {me.twoFactorEnabled ? (
            <p>{t('On. You need a code from your authenticator app each time you sign in.')}</p>
          ) : (
            <>
              <p className="mb-4">{t('Off. Turn it on to also ask for a code from your phone when you sign in.')}</p>
              <Link href="/two-factor" className="btn btn-plain">
                {t('Turn on')}
              </Link>
            </>
          )}
        </Card>
        {me.personId && (
          <Card title={t('Reminders by WhatsApp, SMS and email')}>
            <MessageChoicesForm path="/messages/choices" />
          </Card>
        )}
        <Card title={t('Change password')}>
          {saved && (
            <div className="mb-4">
              <Notice tone="good">{t('Your password is changed. Other devices have been signed out.')}</Notice>
            </div>
          )}
          <ActionForm onSubmit={save} busy={busy} error={error} submit={t('Change password')}>
            <TextField label={t('Current password')} type="password" value={current} onChange={setCurrent} autoComplete="current-password" />
            <TextField label={t('New password')} hint={t('At least 10 characters.')} type="password" minLength={10} value={next} onChange={setNext} autoComplete="new-password" />
            <TextField label={t('Type the new password again')} type="password" value={again} onChange={setAgain} autoComplete="new-password" />
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
