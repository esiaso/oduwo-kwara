'use client';

import { canCarry, MESSAGE_CHANNELS, MESSAGE_KINDS, type MessageChannel, type MessageChoices, type MessageKind } from '@family/shared';
import { useState } from 'react';
import { api } from '@/lib/api';
import { channelLabels, messageKindLabels } from '@/lib/labels';
import { t } from '@/lib/text';
import { useAction, useApi } from '@/lib/use-api';
import { ActionForm, ErrorNotice, Loading, Notice } from './ui';

/** What someone receives, and how. The same boxes serve the account page and the link in a message. */
export function MessageChoicesForm({ path, readOnly }: { path: string; readOnly?: boolean }) {
  const { data, error } = useApi<MessageChoices>(path);
  if (error) return <ErrorNotice error={error} />;
  if (!data) return <Loading />;
  return <Boxes path={path} choices={data} readOnly={readOnly} />;
}

function Boxes({ path, choices, readOnly }: { path: string; choices: MessageChoices; readOnly?: boolean }) {
  const [off, setOff] = useState(choices.off);
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();
  const address: Record<MessageChannel, string | null> = { WHATSAPP: choices.phone, SMS: choices.phone, EMAIL: choices.email };
  const channels = MESSAGE_CHANNELS.filter((channel) => address[channel]);
  const isOff = (kind: MessageKind, channel: MessageChannel) => off.some((entry) => entry.kind === kind && entry.channel === channel);
  const change = (next: typeof off) => {
    setSaved(false);
    setOff(next);
  };
  const toggle = (kind: MessageKind, channel: MessageChannel) =>
    change(isOff(kind, channel) ? off.filter((entry) => entry.kind !== kind || entry.channel !== channel) : [...off, { kind, channel }]);
  const save = () =>
    run(async () => {
      await api(path, 'PUT', { off });
      setSaved(true);
    });

  if (channels.length === 0) return <p className="text-soft">{t('No phone number or email is recorded, so no reminders are sent.')}</p>;
  const everything = MESSAGE_KINDS.flatMap((kind) => MESSAGE_CHANNELS.filter((channel) => canCarry(channel, kind)).map((channel) => ({ kind, channel })));
  const boxes = (
    <>
      <ul className="text-soft">
        {channels.map((channel) => (
          <li key={channel} className="break-all">
            {channelLabels[channel]}: {address[channel]}
          </li>
        ))}
      </ul>
      <table className="w-full">
        <thead>
          <tr className="border-b border-line text-left">
            <th className="py-2 font-semibold">{t('Send')}</th>
            {channels.map((channel) => (
              <th key={channel} className="w-20 py-2 text-center font-semibold">
                {channelLabels[channel]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {MESSAGE_KINDS.map((kind) => (
            <tr key={kind} className="border-b border-line">
              <td className="py-2">{messageKindLabels[kind]}</td>
              {channels.map((channel) => (
                <td key={channel} className="text-center">
                  {canCarry(channel, kind) && (
                    <label className="inline-grid min-h-11 min-w-11 place-items-center">
                      <input
                        type="checkbox"
                        className="size-5 accent-brand"
                        aria-label={`${messageKindLabels[kind]}, ${channelLabels[channel]}`}
                        disabled={readOnly}
                        checked={!isOff(kind, channel)}
                        onChange={() => toggle(kind, channel)}
                      />
                    </label>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
  if (readOnly) return <div className="space-y-4">{boxes}</div>;
  return (
    <ActionForm onSubmit={save} busy={busy} error={error} submit={t('Save')}>
      {boxes}
      <button type="button" className="link py-1" onClick={() => change(off.length < everything.length ? everything : [])}>
        {off.length < everything.length ? t('Turn everything off') : t('Turn everything on')}
      </button>
      {saved && <Notice tone="good">{t('Your choices are saved.')}</Notice>}
    </ActionForm>
  );
}
