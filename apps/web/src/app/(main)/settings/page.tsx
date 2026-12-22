'use client';

import type { SettingDefinition, SettingValue, SettingView } from '@family/shared';
import { useState } from 'react';
import { useMe } from '@/components/me';
import { ActionForm, Card, Dialog, ErrorNotice, Loading, PageTitle, SelectField, TextField } from '@/components/ui';
import { api } from '@/lib/api';
import { showDate, todayIso } from '@/lib/labels';
import { t } from '@/lib/text';
import { useAction, useApi } from '@/lib/use-api';

const monthDay = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });

function display(definition: SettingDefinition, value: SettingValue): string {
  switch (definition.type) {
    case 'money':
      return value === 0 ? t('Not set') : `KES ${(Number(value) / 100).toLocaleString('en-KE', { minimumFractionDigits: 2 })}`;
    case 'date-in-year':
      return monthDay.format(new Date(`2001-${value}T00:00:00Z`));
    case 'choice':
      return definition.choices?.find((choice) => choice.value === value)?.label ?? String(value);
    default:
      return String(value);
  }
}

export default function SettingsPage() {
  const { has } = useMe();
  const { data, error, reload } = useApi<SettingView[]>('/settings');
  const [editing, setEditing] = useState<SettingView | null>(null);
  if (error) return <ErrorNotice error={error} />;
  if (!data) return <Loading />;
  const groups = [...new Set(data.map((setting) => setting.definition.group))];

  return (
    <>
      <PageTitle title={t('Family settings')} note={t('Each change has a start date, so earlier years keep the rules they had.')} />
      <div className="space-y-4">
        {groups.map((group) => (
          <Card key={group} title={group}>
            <ul className="divide-y divide-line">
              {data
                .filter((setting) => setting.definition.group === group)
                .map((setting) => (
                  <li key={setting.definition.key} className="flex items-center justify-between gap-4 py-3">
                    <div>
                      <p className="text-soft">{setting.definition.label}</p>
                      <p className="font-semibold">{display(setting.definition, setting.value)}</p>
                      {setting.upcoming.map((next) => (
                        <p key={next.effectiveFrom} className="text-sm text-warn">
                          {t('{value} from {date}', { value: display(setting.definition, next.value), date: showDate(next.effectiveFrom) })}
                        </p>
                      ))}
                    </div>
                    {has('ADMIN') && (
                      <button type="button" className="link py-2" onClick={() => setEditing(setting)}>
                        {t('Change')}
                      </button>
                    )}
                  </li>
                ))}
            </ul>
          </Card>
        ))}
      </div>
      {editing && <SettingDialog setting={editing} onClose={() => setEditing(null)} onSaved={reload} />}
    </>
  );
}

function SettingDialog({ setting, onClose, onSaved }: { setting: SettingView; onClose: () => void; onSaved: () => void }) {
  const { definition } = setting;
  const { type } = definition;
  const [text, setText] = useState(() => {
    if (type === 'money') return String(Number(setting.value) / 100);
    if (type === 'date-in-year') return `${todayIso().slice(0, 4)}-${setting.value}`;
    return String(setting.value);
  });
  const [from, setFrom] = useState(todayIso);
  const { busy, error, setError, run } = useAction();

  const save = () => {
    let value: SettingValue = text;
    if (type === 'integer') value = Number(text);
    if (type === 'date-in-year') value = text.slice(5);
    if (type === 'money') {
      // Work on the digits themselves, so that cents are never rounded.
      const match = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(text.replaceAll(',', '').trim());
      if (!match) return setError(t('Enter an amount such as 2000 or 2000.50'));
      value = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
    }
    return run(async () => {
      await api(`/settings/${definition.key}`, 'PUT', { value, effectiveFrom: from });
      onSaved();
      onClose();
    });
  };

  return (
    <Dialog title={definition.label} onClose={onClose}>
      <ActionForm onSubmit={save} busy={busy} error={error} submit={t('Save')} onCancel={onClose}>
        {type === 'choice' ? (
          <SelectField label={t('New value')} value={text} onChange={setText} options={definition.choices ?? []} />
        ) : (
          <TextField
            label={type === 'money' ? t('Amount in KES') : t('New value')}
            hint={definition.help ?? (type === 'date-in-year' ? t('Only the day and month are used.') : undefined)}
            type={type === 'date-in-year' ? 'date' : type === 'integer' ? 'number' : 'text'}
            inputMode={type === 'money' ? 'decimal' : undefined}
            min={type === 'integer' ? definition.min : undefined}
            max={type === 'integer' ? definition.max : undefined}
            value={text}
            onChange={setText}
          />
        )}
        <TextField label={t('Starts on')} type="date" min={todayIso()} value={from} onChange={setFrom} />
      </ActionForm>
    </Dialog>
  );
}
