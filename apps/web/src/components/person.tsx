import type { PersonBrief } from '@family/shared';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { generationLabel, memberLabel } from '@/lib/labels';
import { t } from '@/lib/text';
import { Badge } from './ui';

export function initials(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? '') + (words.length > 1 ? (words.at(-1)?.[0] ?? '') : '')).toUpperCase();
}

export function photoUrl(fileId: string, size: 'thumb' | 'full' = 'thumb'): string {
  return `/api/photos/${fileId}?size=${size}`;
}

export function Avatar({ person, large }: { person: PersonBrief; large?: boolean }) {
  const size = large ? 'size-24 text-3xl' : 'size-11 text-base';
  return person.photoFileId ? (
    // eslint-disable-next-line @next/next/no-img-element -- needs the signed-in cookie, so it cannot be optimised
    <img
      src={photoUrl(person.photoFileId, large ? 'full' : 'thumb')}
      alt=""
      loading="lazy"
      className={`${size} shrink-0 rounded-full object-cover ${person.isDeceased ? 'grayscale' : ''}`}
    />
  ) : (
    <span
      aria-hidden
      className={`${size} grid shrink-0 place-items-center rounded-full font-bold ${person.isDeceased ? 'bg-[#dfe3e0] text-soft' : 'bg-brand-tint text-brand-dark'}`}
    >
      {initials(person.fullName)}
    </span>
  );
}

export function StatusBadges({ person }: { person: PersonBrief }) {
  return (
    <>
      <Badge tone={person.membershipStatus === 'ACTIVE' ? 'good' : person.membershipStatus ? 'warn' : 'plain'}>
        {memberLabel(person)}
      </Badge>
      {person.isDeceased && <Badge>{t('Deceased')}</Badge>}
      {person.isArchived && <Badge tone="warn">{t('Archived')}</Badge>}
    </>
  );
}

/** One person in a list. The whole row opens their profile. */
export function PersonRow({ person, detail, end }: { person: PersonBrief; detail?: ReactNode; end?: ReactNode }) {
  return (
    <div className="flex items-center gap-3 py-2.5">
      <Link href={`/people/${person.id}`} className="flex min-w-0 flex-1 items-center gap-3">
        <Avatar person={person} />
        <span className="min-w-0">
          <span className="block font-semibold text-ink">{person.fullName}</span>
          <span className="block text-sm text-soft">{detail ?? generationLabel(person)}</span>
          <span className="mt-1 flex flex-wrap gap-1">
            <StatusBadges person={person} />
          </span>
        </span>
      </Link>
      {end}
    </div>
  );
}
