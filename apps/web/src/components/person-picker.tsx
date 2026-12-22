'use client';

import type { Page, PersonBrief, PersonListItem } from '@family/shared';
import { useEffect, useState } from 'react';
import { api, query } from '@/lib/api';
import { generationLabel } from '@/lib/labels';
import { t } from '@/lib/text';
import { Avatar, StatusBadges } from './person';
import { Field } from './ui';

interface Props {
  label: string;
  hint?: string;
  optional?: boolean;
  value: PersonBrief | null;
  onChange: (person: PersonBrief | null) => void;
  /** Leaves out people who cannot be chosen */
  allow?: (person: PersonListItem) => boolean;
}

/** Search for someone who is already recorded, then tap their name. */
export function PersonPicker({ label, hint, optional, value, onChange, allow }: Props) {
  const [text, setText] = useState('');
  const [results, setResults] = useState<PersonListItem[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (text.trim().length < 2) {
      setResults(null);
      return;
    }
    let current = true;
    const timer = setTimeout(() => {
      api<Page<PersonListItem>>(`/people${query({ search: text, page: 1 })}`).then(
        (page) => {
          if (!current) return;
          setFailed(false);
          setResults(page.items);
        },
        () => current && setFailed(true),
      );
    }, 300);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [text]);

  if (value) {
    return (
      <div>
        <p className="mb-1 font-semibold">{label}</p>
        <div className="flex items-center gap-3 rounded-lg border border-brand bg-brand-tint p-2">
          <Avatar person={value} />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{value.fullName}</span>
            <span className="block text-sm text-soft">{generationLabel(value)}</span>
          </span>
          <button type="button" className="btn btn-plain" onClick={() => onChange(null)}>
            {t('Change')}
          </button>
        </div>
      </div>
    );
  }

  const shown = results?.filter((person) => !allow || allow(person)).slice(0, 8);
  return (
    <div>
      <Field label={label} hint={hint} optional={optional}>
        {(props) => (
          <input
            className="input"
            type="search"
            autoComplete="off"
            placeholder={t('Type a name or number')}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
            {...props}
          />
        )}
      </Field>
      {failed && <p className="mt-2 text-bad">{t('The search did not work. Check your internet.')}</p>}
      {shown && (
        <ul className="mt-2 divide-y divide-line rounded-lg border border-line bg-white" aria-label={t('Search results')}>
          {shown.length === 0 && <li className="p-3 text-soft">{t('No one found with that name.')}</li>}
          {shown.map((person) => (
            <li key={person.id}>
              <button
                type="button"
                className="flex w-full items-center gap-3 p-2 text-left hover:bg-brand-tint"
                onClick={() => {
                  onChange(person);
                  setText('');
                }}
              >
                <Avatar person={person} />
                <span className="min-w-0">
                  <span className="block font-semibold">
                    {person.fullName}
                    {person.birthYear && <span className="font-normal text-soft"> {t('born {year}', { year: person.birthYear })}</span>}
                  </span>
                  <span className="block text-sm text-soft">
                    {person.parentNames.length > 0
                      ? t('Child of {parents}', { parents: person.parentNames.join(t(' and ')) })
                      : generationLabel(person)}
                  </span>
                  <span className="mt-1 flex flex-wrap gap-1">
                    <StatusBadges person={person} />
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
