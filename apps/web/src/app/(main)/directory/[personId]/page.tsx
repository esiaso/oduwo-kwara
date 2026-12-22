'use client';

import { type DirectoryEntryView, HELP_KINDS } from '@family/shared';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { useMe } from '@/components/me';
import { ActionForm, Card, CheckField, ErrorNotice, Loading, Notice, PageTitle, TextAreaField, TextField } from '@/components/ui';
import { api } from '@/lib/api';
import { helpLabels } from '@/lib/labels';
import { t } from '@/lib/text';
import { useAction, useApi } from '@/lib/use-api';

export default function DirectoryEntryPage() {
  const { personId } = useParams<{ personId: string }>();
  const { me } = useMe();
  const { data, error } = useApi<DirectoryEntryView>(`/directory/${personId}`);
  if (error) return <ErrorNotice error={error} />;
  if (!data) return <Loading />;
  const isOwn = me.personId === personId;
  return (
    <>
      <PageTitle title={isOwn ? t('My place in the directory') : data.person.fullName} note={t('Relatives can find people here who are willing to help.')} />
      {data.blocked ? <Notice>{data.blocked}.</Notice> : <Entry entry={data} isOwn={isOwn} />}
    </>
  );
}

function Entry({ entry, isOwn }: { entry: DirectoryEntryView; isOwn: boolean }) {
  const router = useRouter();
  const [isListed, setListed] = useState(entry.isListed);
  const [skills, setSkills] = useState(entry.skills.join(', '));
  const [helpsWith, setHelpsWith] = useState(entry.helpsWith);
  const [about, setAbout] = useState(entry.about ?? '');
  const [showsContact, setShowsContact] = useState(entry.showsContact);
  const { busy, error, run } = useAction();
  const save = () =>
    run(async () => {
      await api(`/directory/${entry.person.id}`, 'PUT', {
        isListed,
        helpsWith,
        about: about || null,
        showsContact,
        skills: skills.split(',').map((skill) => skill.trim()).filter(Boolean),
      });
      router.push('/directory');
    });
  return (
    <Card>
      <ActionForm onSubmit={save} busy={busy} error={error} submit={t('Save')} onCancel={() => router.back()}>
        <CheckField
          label={isOwn ? t('List me in the directory') : t('They agreed to be listed')}
          help={t('Everyone who signs in will see the name, occupation, town, skills and what is written here.')}
          checked={isListed}
          onChange={setListed}
        />
        <TextField label={t('Skills')} optional hint={t('Put a comma between each one, such as: teaching, tailoring')} value={skills} onChange={setSkills} />
        {isListed && (
          <>
            <fieldset>
              <legend className="font-semibold">{t('Can help with')}</legend>
              {HELP_KINDS.map((kind) => (
                <CheckField
                  key={kind}
                  label={helpLabels[kind]}
                  checked={helpsWith.includes(kind)}
                  onChange={(checked) => setHelpsWith(checked ? [...helpsWith, kind] : helpsWith.filter((entry) => entry !== kind))}
                />
              ))}
            </fieldset>
            <TextAreaField
              label={t('More about this')}
              optional
              hint={t('For example: “I can help Form 4 leavers choose a course.”')}
              maxLength={500}
              value={about}
              onChange={setAbout}
            />
            <CheckField
              label={t('Show the phone number and email')}
              help={t('Leave this off to be reached through the family clerk.')}
              checked={showsContact}
              onChange={setShowsContact}
            />
          </>
        )}
      </ActionForm>
    </Card>
  );
}
