'use client';

import type { MarriageView, ParentLinkView, PersonProfile } from '@family/shared';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { type ReactNode, useRef, useState } from 'react';
import { useMe } from '@/components/me';
import { Avatar, PersonRow, StatusBadges } from '@/components/person';
import {
  ConsentDialog,
  DeathDialog,
  MarriageDialog,
  MembershipDialog,
  ParentDialog,
  ReasonDialog,
  WithdrawConsentDialog,
} from '@/components/profile-dialogs';
import { Card, ErrorNotice, Facts, Loading, Notice } from '@/components/ui';
import { api } from '@/lib/api';
import {
  consentMethodLabels,
  flagLabels,
  generationLabel,
  marriageStatusLabels,
  marriageTypeLabels,
  membershipLabels,
  parentKindLabels,
  showDate,
} from '@/lib/labels';
import { shrinkPhoto } from '@/lib/photo';
import { t } from '@/lib/text';
import { useAction, useApi } from '@/lib/use-api';

type Open =
  | { name: 'membership' | 'consent' | 'death' | 'parent' | 'archive' | 'delete' | 'undoDeath' }
  | { name: 'marriage'; marriage: MarriageView | null }
  | { name: 'removeMarriage'; marriage: MarriageView }
  | { name: 'removeParent'; link: ParentLinkView }
  | { name: 'withdraw'; consentId: string };

export default function ProfilePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { me, has, isClerk } = useMe();
  const { data: person, error, reload } = useApi<PersonProfile>(`/people/${id}`);
  const [open, setOpen] = useState<Open | null>(null);
  const { busy, error: actionError, run } = useAction();

  if (error) return <ErrorNotice error={error} />;
  if (!person) return <Loading />;

  const { details, canEdit } = person;
  const canChange = canEdit && !person.isArchived;
  const dialog = { profile: person, onClose: () => setOpen(null), onSaved: reload };
  const small = (label: string, next: Open) => (
    <button type="button" className="link py-2" onClick={() => setOpen(next)}>
      {label}
    </button>
  );

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center gap-4">
        <Photo person={person} canChange={canChange} onSaved={reload} />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold">{person.fullName}</h1>
          <p className="text-soft">
            {[
              generationLabel(person),
              person.branches.length > 0 && t('{names} branch', { names: person.branches.map((b) => b.fullName).join(t(' and ')) }),
              person.refNo,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <p className="mt-2 flex flex-wrap gap-1.5">
            <StatusBadges person={person} />
          </p>
        </div>
      </header>

      <div className="no-print flex flex-wrap gap-2">
        {person.generation !== null && (
          <Link href={`/tree?focus=${id}`} className="btn btn-plain">
            {t('Show in tree')}
          </Link>
        )}
        {person.canSeeStatement && (
          <Link href={`/money/statement/${id}`} className="btn btn-plain">
            {t('Contributions')}
          </Link>
        )}
        {person.canSeeSchool && (
          <Link href={`/school/${id}`} className="btn btn-plain">
            {t('School')}
          </Link>
        )}
        {isClerk && details?.membership && (
          <Link href={`/welfare/members/${id}`} className="btn btn-plain">
            {t('Welfare')}
          </Link>
        )}
        {(isClerk || me.personId === id) && !person.isDeceased && !person.isArchived && (person.age ?? 18) >= 18 && (
          <Link href={`/directory/${id}`} className="btn btn-plain">
            {t('Skills directory')}
          </Link>
        )}
        {canChange && (
          <>
            <Link href={`/people/${id}/edit`} className="btn btn-plain">
              {t('Edit details')}
            </Link>
            <Link href={`/people/new?childOf=${id}`} className="btn btn-plain">
              {t('Register a child')}
            </Link>
            <Link href={`/people/new?spouseOf=${id}`} className="btn btn-plain">
              {t('Register a new spouse')}
            </Link>
          </>
        )}
      </div>

      {person.isArchived && (
        <Notice>
          {t('This record is archived: {reason}', { reason: details?.archiveReason ?? '' })}{' '}
          <button
            type="button"
            className="link"
            disabled={busy}
            onClick={() => run(async () => {
              await api(`/people/${id}/restore`, 'POST');
              await reload();
            })}
          >
            {t('Bring it back')}
          </button>
        </Notice>
      )}
      <ErrorNotice error={actionError} />
      {details?.flags.map((flag) => (
        <Notice key={flag.id}>
          <strong>{flagLabels[flag.kind]}:</strong> {flag.detail}{' '}
          <Link href="/review" className="link">
            {t('Check it')}
          </Link>
        </Notice>
      ))}

      {person.isDeceased && (
        <Card title={t('In memory')} action={canChange && small(t('Change'), { name: 'death' })}>
          <Facts
            rows={[
              [t('Died'), showDate(person.deathDate)],
              [t('Buried at'), person.burialPlace],
            ]}
          />
          {person.tribute && <p className="mt-3 max-w-prose whitespace-pre-line">{person.tribute}</p>}
        </Card>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card title={t('Parents')} action={canChange && !details?.isFounder && small(t('Add a parent'), { name: 'parent' })}>
          <People
            empty={
              details?.isFounder
                ? t('A founder of the family.')
                : details?.parentUnknownNote
                  ? t('Not known: {note}', { note: details.parentUnknownNote })
                  : t('Not recorded.')
            }
          >
            {person.parents.map((link) => (
              <PersonRow
                key={link.linkId}
                person={link.person}
                detail={parentKindLabels[link.kind]}
                end={canChange && small(t('Remove'), { name: 'removeParent', link })}
              />
            ))}
          </People>
        </Card>

        <Card title={t('Marriages')} action={canChange && small(t('Add a marriage'), { name: 'marriage', marriage: null })}>
          <People empty={t('None recorded.')}>
            {person.marriages.map((marriage) => (
              <PersonRow
                key={marriage.id}
                person={marriage.spouse}
                detail={[
                  marriageStatusLabels[marriage.status],
                  marriageTypeLabels[marriage.type],
                  marriage.startDate && t('from {date}', { date: showDate(marriage.startDate) }),
                  marriage.endDate && t('to {date}', { date: showDate(marriage.endDate) }),
                ]
                  .filter(Boolean)
                  .join(' · ')}
                end={
                  canChange && (
                    <span className="flex flex-col items-end">
                      {small(t('Change'), { name: 'marriage', marriage })}
                      {small(t('Remove'), { name: 'removeMarriage', marriage })}
                    </span>
                  )
                }
              />
            ))}
          </People>
        </Card>

        <Card title={t('Children')}>
          <People empty={t('None recorded.')}>
            {person.children.map((link) => (
              <PersonRow
                key={link.linkId}
                person={link.person}
                detail={
                  link.kind === 'BIOLOGICAL'
                    ? generationLabel(link.person)
                    : { ADOPTIVE: t('Adopted'), GUARDIAN: t('Under their care'), STEP: t('Step-child') }[link.kind]
                }
              />
            ))}
          </People>
        </Card>

        {details && (
          <Card title={t('Details')}>
            <Facts
              rows={[
                [
                  t('Born'),
                  details.birthPrecision === 'YEAR'
                    ? details.birthDate?.slice(0, 4)
                    : `${showDate(details.birthDate)}${details.birthPrecision === 'ESTIMATED' ? ` ${t('(estimated)')}` : ''}`,
                ],
                [
                  person.isDeceased ? t('Age at death') : t('Age'),
                  person.age === null ? null : person.ageIsApproximate ? t('about {n}', { n: person.age }) : person.age,
                ],
                [t('Gender'), person.gender === 'MALE' ? t('Male') : t('Female')],
                [t('Other names'), details.otherNames],
                [t('Phone'), details.phone && <a className="link" href={`tel:${details.phone}`}>{details.phone}</a>],
                [t('Email'), details.email && <a className="link break-all" href={`mailto:${details.email}`}>{details.email}</a>],
                [t('ID number'), details.idNumber],
                [t('Lives in'), details.residence],
                [t('Occupation'), details.occupation],
                [t('Skills'), details.skills.join(', ')],
                ...details.nextOfKin.map(
                  (kin) => [t('Next of kin'), [kin.name, kin.relation, kin.phone].filter(Boolean).join(', ')] as [string, ReactNode],
                ),
              ]}
            />
          </Card>
        )}

        {details && !(person.isDeceased && !details.membership) && (
          <Card
            title={t('Membership')}
            action={
              canChange && !person.isDeceased && small(details.membership ? t('Change') : t('Register as a member'), { name: 'membership' })
            }
          >
            {details.membership ? (
              <>
                <Facts
                  rows={[
                    [t('Member number'), details.membership.memberNo],
                    [t('Status'), membershipLabels[details.membership.status]],
                    [t('Registered'), showDate(details.membership.registeredOn)],
                  ]}
                />
                <h3 className="mt-4 mb-1 font-semibold">{t('History')}</h3>
                <ul className="space-y-1.5 text-soft">
                  {details.membership.events.map((event, index) => (
                    <li key={index}>
                      <span className="text-ink">{showDate(event.effectiveOn)}:</span> {membershipLabels[event.toStatus]}. {event.reason}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="text-soft">{t('Not a member. Non-members do not contribute or receive support.')}</p>
            )}
          </Card>
        )}

        {details && (details.consents.length > 0 || !person.isDeceased) && (
          <Card title={t('Consent')} action={canChange && !person.isDeceased && small(t('Record consent'), { name: 'consent' })}>
            {details.consents.length === 0 && <p className="text-soft">{t('None recorded yet.')}</p>}
            <ul className="divide-y divide-line">
              {details.consents.map((consent) => (
                <li key={consent.id} className="flex items-start justify-between gap-3 py-2">
                  <span>
                    {t('Given by {name} on {date}', { name: consent.givenBy, date: showDate(consent.givenOn) })}
                    <span className="block text-sm text-soft">
                      {consentMethodLabels[consent.method]} · {consent.purpose}
                    </span>
                    {consent.withdrawnOn && (
                      <span className="block font-semibold text-bad">{t('Withdrawn on {date}', { date: showDate(consent.withdrawnOn) })}</span>
                    )}
                  </span>
                  {canChange && !consent.withdrawnOn && small(t('Withdraw'), { name: 'withdraw', consentId: consent.id })}
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>

      {canChange && (
        <Card title={t('Other changes')}>
          <div className="flex flex-wrap gap-2">
            {!person.isDeceased && (
              <button type="button" className="btn btn-plain" onClick={() => setOpen({ name: 'death' })}>
                {t('Record a death')}
              </button>
            )}
            {person.isDeceased && has('ADMIN') && (
              <button type="button" className="btn btn-plain" onClick={() => setOpen({ name: 'undoDeath' })}>
                {t('This person is living')}
              </button>
            )}
            <button type="button" className="btn btn-plain" onClick={() => setOpen({ name: 'archive' })}>
              {t('Archive this record')}
            </button>
            {has('ADMIN') && (
              <button type="button" className="btn btn-bad" onClick={() => setOpen({ name: 'delete' })}>
                {t('Delete')}
              </button>
            )}
          </div>
        </Card>
      )}

      {open?.name === 'membership' && <MembershipDialog {...dialog} />}
      {open?.name === 'consent' && <ConsentDialog {...dialog} />}
      {open?.name === 'withdraw' && <WithdrawConsentDialog {...dialog} consentId={open.consentId} />}
      {open?.name === 'death' && <DeathDialog {...dialog} />}
      {open?.name === 'parent' && <ParentDialog {...dialog} />}
      {open?.name === 'marriage' && <MarriageDialog {...dialog} marriage={open.marriage} />}
      {open?.name === 'removeMarriage' && (
        <ReasonDialog
          {...dialog}
          title={t('Remove this marriage?')}
          submit={t('Remove marriage')}
          send={(reason) => api(`/marriages/${open.marriage.id}`, 'DELETE', { reason })}
        >
          <p>{t('Only do this if the marriage was entered by mistake. If it ended, change its status instead.')}</p>
        </ReasonDialog>
      )}
      {open?.name === 'removeParent' && (
        <ReasonDialog
          {...dialog}
          title={t('Remove {name} as a parent?', { name: open.link.person.fullName })}
          submit={t('Remove parent')}
          send={(reason) => api(`/people/${id}/parents/${open.link.linkId}`, 'DELETE', { reason })}
        />
      )}
      {open?.name === 'undoDeath' && (
        <ReasonDialog
          {...dialog}
          title={t('Correct this record?')}
          submit={t('Mark as living')}
          send={(reason) => api(`/people/${id}/death`, 'DELETE', { reason })}
        >
          <p>{t('The death details are removed. Turn the membership and login back on yourself if needed.')}</p>
        </ReasonDialog>
      )}
      {open?.name === 'archive' && (
        <ReasonDialog
          {...dialog}
          title={t('Archive this record?')}
          submit={t('Archive')}
          send={(reason) => api(`/people/${id}/archive`, 'POST', { reason })}
        >
          <p>{t('It is hidden from lists, but nothing is lost and you can bring it back.')}</p>
        </ReasonDialog>
      )}
      {open?.name === 'delete' && (
        <ReasonDialog
          {...dialog}
          title={t('Delete this record for good?')}
          submit={t('Delete')}
          send={(reason) => api(`/people/${id}`, 'DELETE', { reason })}
          onSaved={() => router.replace('/people')}
        >
          <p>{t('This only works for someone entered by mistake, with no relatives, membership or login.')}</p>
        </ReasonDialog>
      )}
    </div>
  );
}

function People({ empty, children }: { empty: string; children: ReactNode[] }) {
  return children.length === 0 ? <p className="text-soft">{empty}</p> : <div className="divide-y divide-line">{children}</div>;
}

function Photo({ person, canChange, onSaved }: { person: PersonProfile; canChange: boolean; onSaved: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const { busy, error, run } = useAction();
  const send = (file: File | null) =>
    run(async () => {
      const form = new FormData();
      if (file) form.append('photo', await shrinkPhoto(file), 'photo.jpg');
      await api(`/people/${person.id}/photo`, 'PUT', form);
      onSaved();
    });
  return (
    <div className="text-center">
      <Avatar person={person} large />
      {canChange && (
        <>
          <input
            ref={input}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void send(file);
            }}
          />
          <button type="button" className="link mt-1 py-1 text-sm" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? t('Saving…') : person.photoFileId ? t('Change photo') : t('Add photo')}
          </button>
          {person.photoFileId && !busy && (
            <button type="button" className="link ml-2 py-1 text-sm" onClick={() => send(null)}>
              {t('Remove')}
            </button>
          )}
        </>
      )}
      {error && <p className="max-w-40 text-sm text-bad">{error}</p>}
    </div>
  );
}
