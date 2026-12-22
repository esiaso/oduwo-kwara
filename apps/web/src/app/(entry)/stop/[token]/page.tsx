'use client';

import { useParams } from 'next/navigation';
import { MessageChoicesForm } from '@/components/message-choices';
import { t } from '@/lib/text';

/** Opened from the link at the end of every message, without signing in. */
export default function StopPage() {
  const { token } = useParams<{ token: string }>();
  return (
    <>
      <h1 className="mb-1 text-2xl font-bold">{t('Which messages do you want?')}</h1>
      <p className="mb-5 text-soft">{t('Untick what you do not want, then save. You can come back to this link and change it.')}</p>
      <MessageChoicesForm path={`/messages/choices/link/${encodeURIComponent(token)}`} />
    </>
  );
}
