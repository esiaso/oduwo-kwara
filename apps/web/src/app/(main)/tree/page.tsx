'use client';

import type { MembershipStatus, PersonBrief, RelationshipResult, TreeData, TreeNode } from '@family/shared';
import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useMe } from '@/components/me';
import { PersonRow } from '@/components/person';
import { PersonPicker } from '@/components/person-picker';
import { ActionForm, CheckField, Dialog, ErrorNotice, Loading, SelectField } from '@/components/ui';
import { api, query } from '@/lib/api';
import { t } from '@/lib/text';
import { useAction, useApi } from '@/lib/use-api';
import { TreeCanvas } from '@/tree/canvas';
import { savePdf, savePicture } from '@/tree/export';
import { FamilyForest } from '@/tree/layout';
import { TreeList } from '@/tree/list';

type Mode = 'ALL' | 'ANCESTORS' | 'DESCENDANTS';

const NO_FILTERS = { branch: '', generation: '', membership: '', life: '' };

function TreeScreen() {
  const { me } = useMe();
  const params = useSearchParams();
  const { data, error } = useApi<TreeData>('/tree');
  const forest = useMemo(() => data && new FamilyForest(data), [data]);
  const [asList, setAsList] = useState(false);
  const [changedClosed, setClosed] = useState<Set<string> | null>(null);
  // Worked out before the first drawing, because the drawing is centred only once.
  const startClosed = useMemo(() => forest?.initiallyClosed() ?? new Set<string>(), [forest]);
  const closed = changedClosed ?? startClosed;
  const [mode, setMode] = useState<Mode>('ALL');
  const [person, setPerson] = useState<TreeNode | null>(null);
  const [focus, setFocus] = useState<{ id: string; at: number } | null>(null);
  const [filters, setFilters] = useState(NO_FILTERS);
  const [dialog, setDialog] = useState<'find' | 'filter' | 'related' | 'save' | null>(null);
  const saving = useAction();

  const goTo = useCallback(
    (id: string) => {
      const found = forest?.people.get(id);
      if (!forest || !found) return;
      setClosed((before) => {
        const next = new Set(before ?? startClosed);
        for (const host of forest.hostsAbove(id)) next.delete(host);
        return next;
      });
      setPerson(found);
      setMode('ALL');
      setAsList(false);
      setFocus({ id, at: Date.now() });
    },
    [forest, startClosed],
  );

  useEffect(() => {
    if (!forest) return;
    const start = params.get('focus');
    if (start) goTo(start);
    // A list is easier than a drawing on a narrow screen. The button brings the drawing back.
    else setAsList(window.matchMedia('(max-width: 640px)').matches);
  }, [forest, params, goTo]);

  const layout = useMemo(() => {
    if (!forest) return null;
    if (mode === 'ANCESTORS' && person) return forest.layoutUp(person.id);
    if (mode === 'DESCENDANTS' && person) return forest.layoutDown(new Set(), person.id);
    return forest.layoutDown(closed);
  }, [forest, closed, mode, person]);

  /** Large trees are split over several pages of a PDF. */
  const parts = () => {
    if (mode === 'DESCENDANTS' && person) return forest!.partsDown(new Set(), person.id);
    return mode === 'ALL' ? forest!.partsDown(closed) : [{ rootId: null, layout: layout! }];
  };

  const filterCount = Object.values(filters).filter(Boolean).length;
  const matches = useMemo(() => {
    if (filterCount === 0) return null;
    return (candidate: TreeNode) =>
      (!filters.branch || candidate.branchIds.includes(filters.branch)) &&
      (!filters.generation || candidate.generation === Number(filters.generation)) &&
      (!filters.membership || (candidate.membershipStatus ?? 'NON_MEMBER') === (filters.membership as MembershipStatus)) &&
      (!filters.life || candidate.isDeceased === (filters.life === 'DECEASED'));
  }, [filters, filterCount]);

  if (error) return <div className="p-4"><ErrorNotice error={error} /></div>;
  if (!data || !forest || !layout) return <Loading />;
  if (forest.roots.length === 0) {
    return <p className="p-6 text-soft">{t('The tree is empty. It starts when a clerk registers the first founder.')}</p>;
  }

  const allOpen = closed.size === 0;
  const tool = 'min-h-11 shrink-0 rounded-lg border border-[#9aa89f] bg-white px-3 text-[15px] font-semibold hover:bg-brand-tint';
  const generations = [...new Set(data.people.flatMap((entry) => entry.generation ?? []))].sort((a, b) => a - b);

  return (
    <div className={asList ? '' : 'flex h-[calc(100dvh-4rem)] flex-col md:h-dvh'}>
      <div className="no-print sticky top-0 z-10 border-b border-line bg-card">
        <h1 className="sr-only">{t('Family tree')}</h1>
        <div className="flex gap-2 overflow-x-auto p-2">
          <button type="button" className={tool} onClick={() => setAsList(!asList)}>
            {asList ? t('Show drawing') : t('Show list')}
          </button>
          <button type="button" className={tool} onClick={() => setDialog('find')}>
            {t('Find')}
          </button>
          <button type="button" className={`${tool} ${filterCount ? 'border-brand bg-brand-tint' : ''}`} onClick={() => setDialog('filter')}>
            {filterCount ? t('Filters ({n})', { n: filterCount }) : t('Filter')}
          </button>
          <button type="button" className={tool} onClick={() => setDialog('related')}>
            {t('How are they related?')}
          </button>
          {!asList && mode === 'ALL' && (
            <button type="button" className={tool} onClick={() => setClosed(new Set(allOpen ? forest.hostIdsWithChildren() : []))}>
              {allOpen ? t('Close all') : t('Open all')}
            </button>
          )}
          {!asList && (
            <button type="button" className={tool} onClick={() => setDialog('save')}>
              {t('Save or print')}
            </button>
          )}
        </div>
        {person && !asList && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line bg-brand-tint px-3 py-2 text-[15px]">
            <strong>{person.fullName}</strong>
            {(['ALL', 'ANCESTORS', 'DESCENDANTS'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                className="min-h-9 font-semibold text-brand aria-pressed:text-ink aria-pressed:underline aria-pressed:decoration-2 aria-pressed:underline-offset-4"
                onClick={() => (value === 'ALL' ? goTo(person.id) : (setMode(value), setFocus({ id: person.id, at: Date.now() })))}
              >
                {{ ALL: t('Whole tree'), ANCESTORS: t('Ancestors'), DESCENDANTS: t('Descendants') }[value]}
              </button>
            ))}
          </div>
        )}
      </div>

      {asList ? (
        <TreeList forest={forest} matches={matches} />
      ) : (
        <div className="min-h-0 flex-1">
          <TreeCanvas
            layout={layout}
            focus={focus}
            matches={matches}
            onGoTo={goTo}
            onToggle={(hostId) =>
              setClosed((before) => {
                const next = new Set(before ?? startClosed);
                if (!next.delete(hostId)) next.add(hostId);
                return next;
              })
            }
          />
        </div>
      )}

      {dialog === 'find' && (
        <Dialog title={t('Find someone')} onClose={() => setDialog(null)}>
          <PersonPicker
            label={t('Name or number')}
            value={null}
            allow={(candidate) => forest.people.get(candidate.id)?.generation != null}
            onChange={(chosen) => {
              if (!chosen) return;
              goTo(chosen.id);
              setDialog(null);
            }}
          />
          {data.selfId && (
            <button
              type="button"
              className="btn btn-plain mt-4"
              onClick={() => {
                goTo(data.selfId!);
                setDialog(null);
              }}
            >
              {t('Show me')}
            </button>
          )}
        </Dialog>
      )}
      {dialog === 'filter' && (
        <Dialog title={t('Filter the tree')} onClose={() => setDialog(null)}>
          <div className="space-y-4">
            <p className="text-soft">{t('In the drawing, everyone else fades but stays in place.')}</p>
            <SelectField label={t('Branch')} value={filters.branch} onChange={(branch) => setFilters({ ...filters, branch })} options={[{ value: '', label: t('All branches') }, ...data.branches.map((branch) => ({ value: branch.id, label: branch.name }))]} />
            <SelectField label={t('Generation')} value={filters.generation} onChange={(generation) => setFilters({ ...filters, generation })} options={[{ value: '', label: t('All generations') }, ...generations.map((value) => ({ value: String(value), label: String(value) }))]} />
            <SelectField
              label={t('Membership')}
              value={filters.membership}
              onChange={(membership) => setFilters({ ...filters, membership })}
              options={[
                { value: '', label: t('Everyone') },
                { value: 'ACTIVE', label: t('Active members') },
                { value: 'SUSPENDED', label: t('Suspended members') },
                { value: 'ENDED', label: t('Ended memberships') },
                { value: 'NON_MEMBER', label: t('Non-members') },
              ]}
            />
            <SelectField label={t('Living or deceased')} value={filters.life} onChange={(life) => setFilters({ ...filters, life })} options={[{ value: '', label: t('Both') }, { value: 'LIVING', label: t('Living') }, { value: 'DECEASED', label: t('Deceased') }]} />
            <div className="flex gap-2">
              <button type="button" className="btn btn-main" onClick={() => setDialog(null)}>
                {t('Show')}
              </button>
              <button type="button" className="btn btn-plain" onClick={() => setFilters(NO_FILTERS)}>
                {t('Clear')}
              </button>
            </div>
          </div>
        </Dialog>
      )}
      {dialog === 'related' && <RelatedDialog first={person} onClose={() => setDialog(null)} />}
      {dialog === 'save' && (
        <Dialog title={t('Save or print the tree')} onClose={() => setDialog(null)}>
          <div className="space-y-4">
            <p>{t('This saves what is open now: {n} people.', { n: new Set(layout.cards.map((card) => card.person.id)).size })}</p>
            {mode === 'ALL' && (
              <CheckField label={t('Open every branch first')} checked={allOpen} disabled={allOpen} onChange={() => setClosed(new Set())} />
            )}
            <ErrorNotice error={saving.error} />
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-main" disabled={saving.busy} onClick={() => saving.run(() => savePdf(parts(), me.familyName))}>
                {saving.busy ? t('Please wait…') : t('Save as PDF')}
              </button>
              <button type="button" className="btn btn-plain" disabled={saving.busy} onClick={() => saving.run(() => savePicture(layout, me.familyName))}>
                {t('Save as picture')}
              </button>
            </div>
            <p className="text-sm text-soft">{t('A large tree is split over several pages. To print, open the PDF and choose "fit to page".')}</p>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function RelatedDialog({ first, onClose }: { first: PersonBrief | null; onClose: () => void }) {
  const [a, setA] = useState<PersonBrief | null>(first);
  const [b, setB] = useState<PersonBrief | null>(null);
  const [result, setResult] = useState<RelationshipResult | null>(null);
  const { busy, error, setError, run } = useAction();
  return (
    <Dialog title={t('How are these two people related?')} onClose={onClose}>
      <ActionForm
        busy={busy}
        error={error}
        submit={t('Show how')}
        onSubmit={() =>
          a && b
            ? run(async () => setResult(await api(`/tree/relationship${query({ a: a.id, b: b.id })}`)))
            : setError(t('Choose both people.'))
        }
      >
        <PersonPicker label={t('First person')} value={a} onChange={(value) => (setA(value), setResult(null))} />
        <PersonPicker label={t('Second person')} value={b} onChange={(value) => (setB(value), setResult(null))} />
        {result && (
          <div aria-live="polite" className="rounded-lg bg-brand-tint p-4">
            <p className="text-lg font-bold">{result.sentence ?? t('No connection between them is recorded.')}</p>
            {result.path.length > 2 && (
              <ol className="mt-3 divide-y divide-line rounded-lg bg-white px-3">
                {result.path.map((step, index) => (
                  <li key={step.person.id}>
                    <PersonRow
                      person={step.person}
                      detail={index === 0 ? t('Start here') : t('{relation} of {name}', { relation: step.step ?? '', name: result.path[index - 1]!.person.fullName })}
                    />
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}
      </ActionForm>
    </Dialog>
  );
}

export default function TreePage() {
  return (
    <Suspense fallback={<Loading />}>
      <TreeScreen />
    </Suspense>
  );
}
