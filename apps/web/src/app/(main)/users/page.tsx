'use client';

import { type PersonBrief, type PersonProfile, type Role, ROLES, type SetupLink, type UserView, WORKING_ROLES } from '@family/shared';
import { useEffect, useState } from 'react';
import { useMe } from '@/components/me';
import { PersonPicker } from '@/components/person-picker';
import { ActionForm, Badge, Card, CheckField, Dialog, ErrorNotice, Loading, Notice, PageTitle, TextField } from '@/components/ui';
import { api } from '@/lib/api';
import { roleHelp, roleLabels, showTime } from '@/lib/labels';
import { t } from '@/lib/text';
import { useAction, useApi } from '@/lib/use-api';

const states = {
  INVITED: { label: t('Has not signed in yet'), tone: 'warn' },
  ACTIVE: { label: t('Active'), tone: 'good' },
  LOCKED: { label: t('Locked for 15 minutes'), tone: 'bad' },
  DISABLED: { label: t('Turned off'), tone: 'plain' },
} as const;

export default function UsersPage() {
  const { me } = useMe();
  const { data, error, reload } = useApi<UserView[]>('/users');
  const [editing, setEditing] = useState<UserView | 'new' | null>(null);
  const [link, setLink] = useState<SetupLink | null>(null);
  const action = useAction();
  if (error) return <ErrorNotice error={error} />;
  if (!data) return <Loading />;

  const call = (path: string) =>
    action.run(async () => {
      await api(`/users/${path}`, 'POST');
      await reload();
    });

  return (
    <>
      <PageTitle title={t('Users and roles')} note={t('Only people listed here can sign in.')}>
        <button type="button" className="btn btn-main" onClick={() => setEditing('new')}>
          {t('Add a user')}
        </button>
      </PageTitle>
      <div className="space-y-3">
        <ErrorNotice error={action.error} />
        {data.map((user) => (
          <Card key={user.id}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold">{user.displayName}</h2>
                <p className="text-soft">{[user.phone, user.email].filter(Boolean).join(' · ')}</p>
                <p className="mt-2 flex flex-wrap gap-1.5">
                  {user.roles.map((role) => (
                    <Badge key={role}>{roleLabels[role]}</Badge>
                  ))}
                  <Badge tone={states[user.state].tone}>{states[user.state].label}</Badge>
                </p>
                <p className="mt-2 text-sm text-soft">
                  {user.lastLoginAt ? t('Last signed in {time}', { time: showTime(user.lastLoginAt) }) : t('Never signed in')}
                </p>
              </div>
              <div className="flex flex-wrap gap-x-4">
                <button type="button" className="link py-2" onClick={() => setEditing(user)}>
                  {t('Edit')}
                </button>
                {user.state !== 'DISABLED' && (
                  <button
                    type="button"
                    className="link py-2"
                    disabled={action.busy}
                    onClick={() => action.run(async () => setLink(await api<SetupLink>(`/users/${user.id}/setup-link`, 'POST')))}
                  >
                    {t('New password link')}
                  </button>
                )}
                {user.id !== me.id && user.twoFactorEnabled && (
                  <button type="button" className="link py-2" disabled={action.busy} onClick={() => call(`${user.id}/reset-two-factor`)}>
                    {t('Reset two-factor')}
                  </button>
                )}
                {user.id !== me.id && (
                  <button
                    type="button"
                    className="link py-2"
                    disabled={action.busy}
                    onClick={() => call(`${user.id}/${user.state === 'DISABLED' ? 'enable' : 'disable'}`)}
                  >
                    {user.state === 'DISABLED' ? t('Turn on') : t('Turn off')}
                  </button>
                )}
              </div>
            </div>
          </Card>
        ))}
      </div>
      {editing && (
        <UserDialog
          user={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(created) => {
            setEditing(null);
            if (created) setLink(created);
            void reload();
          }}
        />
      )}
      {link && (
        <LinkDialog
          link={link}
          onClose={() => {
            setLink(null);
            void reload();
          }}
        />
      )}
    </>
  );
}

function LinkDialog({ link, onClose }: { link: SetupLink; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Dialog title={t('Send them this link')} onClose={onClose}>
      <div className="space-y-4">
        <p>
          {t('It lets one person choose their password, once, until {time}. Send it only to them. It will not be shown again.', {
            time: showTime(link.expiresAt),
          })}
        </p>
        <input readOnly className="input" value={link.url} aria-label={t('Set-up link')} onFocus={(e) => e.target.select()} />
        <button
          type="button"
          className="btn btn-main"
          onClick={() => navigator.clipboard.writeText(link.url).then(() => setCopied(true), () => {})}
        >
          {copied ? t('Copied') : t('Copy link')}
        </button>
      </div>
    </Dialog>
  );
}

function UserDialog({ user, onClose, onSaved }: { user: UserView | null; onClose: () => void; onSaved: (link: SetupLink | null) => void }) {
  const { me } = useMe();
  const [name, setName] = useState(user?.displayName ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [roles, setRoles] = useState<Role[]>(user?.roles ?? ['MEMBER']);
  const [person, setPerson] = useState<PersonBrief | null>(null);
  const [loadingPerson, setLoadingPerson] = useState(user?.person != null);
  const { busy, error, setError, run } = useAction();
  const own = user?.id === me.id;

  useEffect(() => {
    if (!user?.person) return;
    api<PersonProfile>(`/people/${user.person.id}`).then(
      (profile) => {
        setPerson(profile);
        setLoadingPerson(false);
      },
      (reason: Error) => setError(reason.message),
    );
  }, [user, setError]);

  const choosePerson = (chosen: PersonBrief | null) => {
    setPerson(chosen);
    if (!chosen) return;
    if (!name) setName(chosen.fullName);
    if (!phone && !email) {
      api<PersonProfile>(`/people/${chosen.id}`).then((profile) => {
        setPhone(profile.details?.phone ?? '');
        setEmail(profile.details?.email ?? '');
      }, () => {});
    }
  };

  const save = () =>
    run(async () => {
      const body = { displayName: name, phone, email, personId: person?.id ?? null, roles };
      if (user) {
        await api(`/users/${user.id}`, 'PUT', body);
        onSaved(null);
      } else {
        onSaved(await api<SetupLink>('/users', 'POST', body));
      }
    });

  return (
    <Dialog title={user ? t('Edit {name}', { name: user.displayName }) : t('Add a user')} onClose={onClose}>
      <ActionForm onSubmit={save} busy={busy || loadingPerson} error={error} submit={user ? t('Save changes') : t('Add and create link')} onCancel={onClose}>
        {!loadingPerson && (
          <PersonPicker
            label={t('Their own record in the family tree')}
            hint={t('Needed for members. Leave empty for someone outside the family, such as an outside auditor.')}
            optional
            value={person}
            onChange={choosePerson}
            allow={(candidate) => !candidate.isDeceased}
          />
        )}
        <TextField label={t('Name')} value={name} onChange={setName} />
        <TextField optional label={t('Phone')} type="tel" hint={t('They sign in with this phone number or email.')} value={phone} onChange={setPhone} />
        <TextField optional label={t('Email')} type="email" value={email} onChange={setEmail} />
        <fieldset>
          <legend className="font-semibold">{t('Roles')}</legend>
          {own && <Notice>{t('You cannot change your own roles. Another administrator can.')}</Notice>}
          {ROLES.map((role) => {
            const clash = role === 'AUDITOR' ? roles.some((r) => WORKING_ROLES.includes(r)) : roles.includes('AUDITOR') && WORKING_ROLES.includes(role);
            return (
              <CheckField
                key={role}
                label={roleLabels[role]}
                help={clash ? t('An auditor cannot also do the work they check.') : roleHelp[role]}
                checked={roles.includes(role)}
                disabled={own || clash}
                onChange={(checked) => setRoles(checked ? [...roles, role] : roles.filter((r) => r !== role))}
              />
            );
          })}
        </fieldset>
      </ActionForm>
    </Dialog>
  );
}
