'use client';

import {
  type MarriageView,
  type MembershipStatus,
  PARENT_KINDS,
  type ParentKind,
  type PersonBrief,
  type PersonProfile,
} from '@family/shared';
import { type ReactNode, useState } from 'react';
import { api } from '@/lib/api';
import { membershipLabels, parentKindLabels, todayIso } from '@/lib/labels';
import { t } from '@/lib/text';
import { useAction } from '@/lib/use-api';
import { ConsentFields, newConsent } from './consent-fields';
import { emptyMarriage, marriageBody, MarriageFields } from './marriage-fields';
import { PersonPicker } from './person-picker';
import { ActionForm, Dialog, Field, SelectField, TextField } from './ui';

interface DialogProps {
  profile: PersonProfile;
  onClose: () => void;
  onSaved: () => void;
}

/** Runs one call, then refreshes the profile and closes. */
function useSave({ onClose, onSaved }: DialogProps) {
  const action = useAction();
  return {
    ...action,
    save: (work: () => Promise<unknown>) =>
      action.run(async () => {
        await work();
        onSaved();
        onClose();
      }),
  };
}

export function MembershipDialog(props: DialogProps) {
  const { profile, onClose } = props;
  const membership = profile.details!.membership;
  const { busy, error, save } = useSave(props);
  const choices = (['ACTIVE', 'SUSPENDED', 'ENDED'] as const).filter(
    (status) => membership && status !== membership.status && !(membership.status === 'ENDED' && status === 'SUSPENDED'),
  );
  const [status, setStatus] = useState<MembershipStatus>(choices[0] ?? 'ACTIVE');
  const [date, setDate] = useState(todayIso);
  const [reason, setReason] = useState('');
  const path = `/people/${profile.id}/membership`;

  return membership ? (
    <Dialog title={t('Change membership')} onClose={onClose}>
      <ActionForm
        busy={busy}
        error={error}
        submit={t('Save change')}
        onCancel={onClose}
        onSubmit={() => save(() => api(`${path}/status`, 'POST', { status, effectiveOn: date, reason }))}
      >
        <SelectField
          label={t('Change to')}
          value={status}
          onChange={setStatus}
          options={choices.map((value) => ({ value, label: membershipLabels[value] }))}
        />
        <TextField label={t('From')} type="date" max={todayIso()} value={date} onChange={setDate} />
        <TextField label={t('Reason')} value={reason} onChange={setReason} />
      </ActionForm>
    </Dialog>
  ) : (
    <Dialog title={t('Register as a member')} onClose={onClose}>
      <ActionForm
        busy={busy}
        error={error}
        submit={t('Register {name}', { name: profile.fullName })}
        onCancel={onClose}
        onSubmit={() => save(() => api(path, 'POST', { registeredOn: date }))}
      >
        <p>{t('They get their own member number. Their husband, wife and children are registered separately.')}</p>
        <TextField label={t('Member from')} type="date" max={todayIso()} value={date} onChange={setDate} />
      </ActionForm>
    </Dialog>
  );
}

export function ConsentDialog(props: DialogProps) {
  const { profile, onClose } = props;
  const [consent, setConsent] = useState(newConsent);
  const { busy, error, save } = useSave(props);
  return (
    <Dialog title={t('Record consent')} onClose={onClose}>
      <ActionForm
        busy={busy}
        error={error}
        submit={t('Save consent')}
        onCancel={onClose}
        onSubmit={() =>
          save(() =>
            api(`/people/${profile.id}/consents`, 'POST', { ...consent, givenById: profile.isMinor ? consent.givenById || null : null }),
          )
        }
      >
        <ConsentFields
          minor={profile.isMinor}
          parents={profile.parents.filter((parent) => parent.kind !== 'STEP').map((parent) => parent.person)}
          values={consent}
          onChange={setConsent}
        />
      </ActionForm>
    </Dialog>
  );
}

export function WithdrawConsentDialog(props: DialogProps & { consentId: string }) {
  const { profile, consentId, onClose } = props;
  const [date, setDate] = useState(todayIso);
  const { busy, error, save } = useSave(props);
  return (
    <Dialog title={t('Consent withdrawn')} onClose={onClose}>
      <ActionForm
        busy={busy}
        error={error}
        danger
        submit={t('Record withdrawal')}
        onCancel={onClose}
        onSubmit={() => save(() => api(`/people/${profile.id}/consents/${consentId}/withdraw`, 'POST', { withdrawnOn: date }))}
      >
        <TextField label={t('Withdrawn on')} type="date" max={todayIso()} value={date} onChange={setDate} />
      </ActionForm>
    </Dialog>
  );
}

export function DeathDialog(props: DialogProps) {
  const { profile, onClose } = props;
  const [deathDate, setDeathDate] = useState(profile.deathDate ?? '');
  const [burialPlace, setBurialPlace] = useState(profile.burialPlace ?? '');
  const [tribute, setTribute] = useState(profile.tribute ?? '');
  const { busy, error, save } = useSave(props);
  return (
    <Dialog title={profile.isDeceased ? t('Change the record of death') : t('Record a death')} onClose={onClose}>
      <ActionForm
        busy={busy}
        error={error}
        submit={t('Save')}
        onCancel={onClose}
        onSubmit={() => save(() => api(`/people/${profile.id}/death`, 'PUT', { deathDate: deathDate || null, burialPlace, tribute }))}
      >
        {!profile.isDeceased && (
          <p>
            {t(
              '{name} stays in the family tree with their full history. Their membership ends, their login closes, and any open marriage is marked as widowed.',
              { name: profile.fullName },
            )}
          </p>
        )}
        <TextField optional label={t('Date of death')} type="date" max={todayIso()} value={deathDate} onChange={setDeathDate} />
        <TextField optional label={t('Burial place')} value={burialPlace} onChange={setBurialPlace} />
        <Field label={t('Tribute')} optional hint={t('A few words the whole family can read')}>
          {(field) => <textarea className="input" rows={4} maxLength={2000} value={tribute} onChange={(e) => setTribute(e.target.value)} {...field} />}
        </Field>
      </ActionForm>
    </Dialog>
  );
}

export function MarriageDialog(props: DialogProps & { marriage: MarriageView | null }) {
  const { profile, marriage, onClose } = props;
  const [spouse, setSpouse] = useState<PersonBrief | null>(marriage?.spouse ?? null);
  const [values, setValues] = useState(
    marriage
      ? { type: marriage.type, status: marriage.status, startDate: marriage.startDate ?? '', endDate: marriage.endDate ?? '' }
      : emptyMarriage,
  );
  const { busy, error, setError, save } = useSave(props);
  return (
    <Dialog title={marriage ? t('Change marriage to {name}', { name: marriage.spouse.fullName }) : t('Add a marriage')} onClose={onClose}>
      <ActionForm
        busy={busy}
        error={error}
        submit={t('Save marriage')}
        onCancel={onClose}
        onSubmit={() => {
          if (!spouse) return setError(t('Choose the husband or wife.'));
          return save(() =>
            marriage
              ? api(`/marriages/${marriage.id}`, 'PUT', marriageBody(values))
              : api('/marriages', 'POST', { partnerAId: profile.id, partnerBId: spouse.id, ...marriageBody(values) }),
          );
        }}
      >
        {!marriage && (
          <PersonPicker
            label={t('Husband or wife')}
            hint={t('Someone already recorded. To add someone new, use "Register a new spouse".')}
            value={spouse}
            onChange={setSpouse}
            allow={(person) => person.id !== profile.id}
          />
        )}
        <MarriageFields values={values} onChange={setValues} oneHasDied={profile.isDeceased || (spouse?.isDeceased ?? false)} />
      </ActionForm>
    </Dialog>
  );
}

export function ParentDialog(props: DialogProps) {
  const { profile, onClose } = props;
  const [parent, setParent] = useState<PersonBrief | null>(null);
  const [kind, setKind] = useState<ParentKind>('BIOLOGICAL');
  const { busy, error, setError, save } = useSave(props);
  return (
    <Dialog title={t('Add a parent of {name}', { name: profile.fullName })} onClose={onClose}>
      <ActionForm
        busy={busy}
        error={error}
        submit={t('Save parent')}
        onCancel={onClose}
        onSubmit={() =>
          parent
            ? save(() => api(`/people/${profile.id}/parents`, 'POST', { personId: parent.id, kind }))
            : setError(t('Choose the parent.'))
        }
      >
        <PersonPicker label={t('Parent')} value={parent} onChange={setParent} allow={(person) => person.id !== profile.id} />
        <SelectField
          label={t('They are the')}
          value={kind}
          onChange={setKind}
          options={PARENT_KINDS.map((value) => ({ value, label: parentKindLabels[value] }))}
        />
      </ActionForm>
    </Dialog>
  );
}

/** For steps that only need a reason. */
export function ReasonDialog({
  title,
  submit,
  children,
  send,
  onClose,
  onSaved,
}: {
  title: string;
  submit: string;
  children?: ReactNode;
  send: (reason: string) => Promise<unknown>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [reason, setReason] = useState('');
  const { busy, error, run } = useAction();
  return (
    <Dialog title={title} onClose={onClose}>
      <ActionForm
        busy={busy}
        error={error}
        danger
        submit={submit}
        onCancel={onClose}
        onSubmit={() =>
          run(async () => {
            await send(reason);
            onSaved();
            onClose();
          })
        }
      >
        {children}
        <TextField label={t('Reason')} value={reason} onChange={setReason} />
      </ActionForm>
    </Dialog>
  );
}
