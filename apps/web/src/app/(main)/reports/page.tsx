'use client';

import { REPORT_KINDS, REPORT_ROLES } from '@family/shared';
import Link from 'next/link';
import { useMe } from '@/components/me';
import { Card, PageTitle } from '@/components/ui';
import { reportLabels } from '@/lib/labels';
import { t } from '@/lib/text';

export default function ReportsPage() {
  const { has } = useMe();
  return (
    <>
      <PageTitle title={t('Reports')} note={t('Open one to read it here, print it, or save it as PDF or Excel.')} />
      <Card>
        <ul className="divide-y divide-line">
          {REPORT_KINDS.filter((kind) => has(...REPORT_ROLES[kind])).map((kind) => (
            <li key={kind}>
              <Link href={`/reports/${kind.toLowerCase().replace('_', '-')}`} className="block py-3 hover:text-brand">
                <span className="block font-semibold">{reportLabels[kind].title}</span>
                <span className="block text-sm text-soft">{reportLabels[kind].help}</span>
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
