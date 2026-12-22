'use client';

import type { DuplicateMatch, ParentKind, PersonBrief, PersonProfile } from '@family/shared';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { ConsentFields, looksLikeMinor, newConsent } from '@/components/consent-fields';
import { emptyMarriage, marriageBody, MarriageFields } from '@/components/marriage-fields';
import { PersonRow } from '@/components/person';
import { emptyPerson, ExtraFields, MainFields, personBody } from '@/components/person-fields';
import { PersonPicker } from '@/components/person-picker';
import { Card, CheckField, Choices, Dialog, ErrorNotice, Loading, PageTitle, SelectField, TextField } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { parentKindLabels, todayIso } from '@/lib/labels';
import { t } from '@/lib/text';
import { useAction } from '@/lib/use-api';

type Joins = 'CHILD' | 'SPOUSE' | 'FOUNDER' | 'UNKNOWN';

function RegisterForm() {
  const router = useRouter();
  const params = useSearchParams();
  const childOf = params.get('childOf');
  const spouseOf = params.get('spouseOf');

  const [joins, setJoins] = useState<Joins | ''>(childOf ? 'CHILD' : spouseOf ? 'SPOUSE' : '');
  const [person, setPerson] = useState(emptyPerson);
  const [father, setFather] = useState<PersonBrief | null>(null);
  const [mother, setMother] = useState<PersonBrief | null>(null);
  const [parentKind, setParentKind] = useState<ParentKind>('BIOLOGICAL');
  const [spouse, setSpouse] = useState<PersonBrief | null>(null);
  const [marriage, setMarriage] = useState(emptyMarriage);
  const [note, setNote] = useState('');
  const [deceased, setDeceased] = useState(false);
  const [death, setDeath] = useState({ deathDate: '', burialPlace: '', tribute: '' });
  const [hasConsent, setHasConsent] = useState(false);
  const [consent, setConsent] = useState(newConsent);
  const [member, setMember] = useState(false);
  const [registeredOn, setRegisteredOn] = useState(todayIso);
  const [duplicates, setDuplicates] = useState<DuplicateMatch[] | null>(null);
  const { busy, error, setError, run } = useAction();

  useEffect(() => {
    const start = childOf ?? spouseOf;
    if (!start) return;
    api<PersonProfile>(`/people/${start}`).then((profile) => {
      if (spouseOf) return setSpouse(profile);
      (profile.gender === 'MALE' ? setFather : setMother)(profile);
      // With one husband or wife, they are most likely the other parent.
      const partners = profile.marriages.filter((m) => m.status !== 'DIVORCED' && m.spouse.gender !== profile.gender);
      if (partners.length === 1) (profile.gender === 'MALE' ? setMother : setFather)(partners[0]!.spouse);
    }, () => {});
  }, [childOf, spouseOf]);

  const parents = joins === 'CHILD' ? [father, mother].filter((parent) => parent !== null) : [];
  const minor = !deceased && looksLikeMinor(person.birthPrecision === 'YEAR' ? `${person.birthYear}-07-01` : person.birthDate);

  const save = (duplicatesChecked: boolean) =>
    run(async () => {
      if (joins === 'CHILD' && parents.length === 0) return setError(t('Choose the father, the mother, or both.'));
      if (joins === 'SPOUSE' && !spouse) return setError(t('Choose who they are married to.'));
      if (hasConsent && minor && !consent.givenById) return setError(t('Choose the parent or guardian who agreed.'));
      try {
        const { id } = await api<{ id: string }>('/people', 'POST', {
          ...personBody(person),
          isFounder: joins === 'FOUNDER',
          parents: parents.map((parent) => ({ personId: parent.id, kind: parentKind })),
          spouse: joins === 'SPOUSE' && spouse ? { personId: spouse.id, ...marriageBody(marriage) } : null,
          parentUnknownNote: joins === 'UNKNOWN' ? note : null,
          death: deceased ? { ...death, deathDate: death.deathDate || null } : null,
          consent: hasConsent && !deceased ? { ...consent, givenById: minor ? consent.givenById : null } : null,
          registerAsMember: member && hasConsent && !deceased,
          registeredOn: member ? registeredOn : null,
          duplicatesChecked,
        });
        router.push(`/people/${id}`);
      } catch (reason) {
        if (reason instanceof ApiError && Array.isArray(reason.body.duplicates)) {
          return setDuplicates(reason.body.duplicates as DuplicateMatch[]);
        }
        setDuplicates(null);
        throw reason;
      }
    });

  return (
    <>
      <PageTitle title={t('Register a person')} note={t('One person at a time. You can add more details later.')} />
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save(false);
        }}
      >
        <Card title={t('How do they join the family?')}>
          <div className="space-y-4">
            <Choices
              label={t('This person is')}
              value={joins}
              onChange={setJoins}
              options={[
                { value: 'CHILD', label: t('A child in the family'), help: t('Father or mother is recorded') },
                { value: 'SPOUSE', label: t('A husband or wife'), help: t('Married to someone recorded') },
                { value: 'FOUNDER', label: t('A founder'), help: t('Generation 1, where the tree starts') },
                { value: 'UNKNOWN', label: t('Someone whose parents are not known') },
              ]}
            />
            {joins === 'CHILD' && (
              <>
                <PersonPicker label={t('Father')} optional value={father} onChange={setFather} allow={(p) => p.gender === 'MALE'} />
                <PersonPicker label={t('Mother')} optional value={mother} onChange={setMother} allow={(p) => p.gender === 'FEMALE'} />
                <SelectField
                  label={t('They are this person’s')}
                  value={parentKind}
                  onChange={setParentKind}
                  options={(['BIOLOGICAL', 'ADOPTIVE', 'GUARDIAN', 'STEP'] as const).map((value) => ({ value, label: parentKindLabels[value] }))}
                />
              </>
            )}
            {joins === 'SPOUSE' && (
              <>
                <PersonPicker label={t('Married to')} value={spouse} onChange={setSpouse} />
                <MarriageFields values={marriage} onChange={setMarriage} oneHasDied={deceased || (spouse?.isDeceased ?? false)} />
              </>
            )}
            {joins === 'UNKNOWN' && (
              <TextField
                label={t('Why are the parents not known?')}
                hint={t('They stay off the tree until a parent or spouse is added.')}
                value={note}
                onChange={setNote}
              />
            )}
          </div>
        </Card>

        <Card title={t('About them')}>
          <div className="space-y-4">
            <MainFields values={person} onChange={setPerson} />
            <CheckField label={t('This person has died')} checked={deceased} onChange={setDeceased} />
            {deceased && (
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField optional label={t('Date of death')} type="date" max={todayIso()} value={death.deathDate} onChange={(deathDate) => setDeath({ ...death, deathDate })} />
                <TextField optional label={t('Burial place')} value={death.burialPlace} onChange={(burialPlace) => setDeath({ ...death, burialPlace })} />
              </div>
            )}
          </div>
        </Card>

        <details className="rounded-xl border border-line bg-card">
          <summary className="px-5 py-4 text-lg font-bold">{t('More details (optional)')}</summary>
          <div className="px-5 pb-5">
            <ExtraFields values={person} onChange={setPerson} />
          </div>
        </details>

        {!deceased && (
          <Card title={t('Consent and membership')}>
            <CheckField
              label={minor ? t('A parent or guardian agreed to us keeping this record') : t('They agreed to us keeping this record')}
              help={t('Needed by Kenyan data protection law, and before anyone becomes a member.')}
              checked={hasConsent}
              onChange={setHasConsent}
            />
            {hasConsent && (
              <div className="mt-2 mb-2">
                <ConsentFields minor={minor} parents={parentKind === 'STEP' ? [] : parents} values={consent} onChange={setConsent} />
              </div>
            )}
            <CheckField
              label={t('Register them as a member')}
              help={
                hasConsent
                  ? t('Only this person. Their husband, wife and children are registered separately.')
                  : t('Record their consent first. You can also do this later.')
              }
              checked={member && hasConsent}
              disabled={!hasConsent}
              onChange={setMember}
            />
            {member && hasConsent && (
              <div className="mt-2 sm:max-w-xs">
                <TextField label={t('Member from')} type="date" max={todayIso()} value={registeredOn} onChange={setRegisteredOn} />
              </div>
            )}
          </Card>
        )}

        <ErrorNotice error={error} />
        <button className="btn btn-main w-full sm:w-auto" disabled={busy}>
          {busy ? t('Please wait…') : t('Save this person')}
        </button>
      </form>

      {duplicates && (
        <Dialog title={t('Is this the same person?')} onClose={() => setDuplicates(null)}>
          <p className="mb-2">{t('Someone very similar is already recorded. Please check before saving.')}</p>
          <ul className="mb-4 divide-y divide-line">
            {duplicates.map((match) => (
              <li key={match.person.id}>
                <PersonRow
                  person={match.person}
                  detail={[
                    match.reasons.join(', '),
                    match.person.birthYear && t('born {year}', { year: match.person.birthYear }),
                    match.parentNames.length > 0 && t('child of {parents}', { parents: match.parentNames.join(t(' and ')) }),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                />
              </li>
            ))}
          </ul>
          <ErrorNotice error={error} />
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-main" disabled={busy} onClick={() => save(true)}>
              {t('No, save as a new person')}
            </button>
            <Link href={`/people/${duplicates[0]!.person.id}`} className="btn btn-plain">
              {t('Yes, open that record')}
            </Link>
          </div>
        </Dialog>
      )}
    </>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={<Loading />}>
      <RegisterForm />
    </Suspense>
  );
}
